-- 반복을 저장할 때 수업 원장에 회차별 과제를 확정한다. 반복 묶음과 개별 예외만 따로 기록한다.
begin;
set local lock_timeout = '3s';
create table wonder_private.mission_slots (
  group_id uuid not null references wonder_private.groups,
  series uuid not null,
  planned_on date not null,
  task_id uuid unique references academy_private.tasks on delete set null,
  single_edit boolean not null,
  primary key(group_id,series,planned_on)
);
alter table wonder_private.mission_slots enable row level security;
revoke all on wonder_private.mission_slots from public,anon,authenticated;

create function wonder_private.week_plan(p_action text,p jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare
  actor_id uuid := wonder_private.user_id();
  prog wonder_private.programs;
  grp wonder_private.groups;
  first_day date;
  span int;
  items jsonb;
  rev text;
  entry jsonb;
  old_item jsonb;
  planned date;
  stamp timestamptz;
  tid uuid;
  series_id uuid;
  caption text;
  is_single boolean;
  seen text[] := '{}';
  slot_key text;
begin
  if public.is_admin() is not true then raise exception '관리자만 미션을 관리할 수 있습니다.' using errcode='42501'; end if;
  if p_action is null or p_action not in ('list','save') then raise exception '지원하지 않는 요청입니다.'; end if;
  select * into strict prog from wonder_private.programs where id=(p->>'program')::uuid for share;
  select * into grp from wonder_private.groups where id=(p->>'class')::uuid
    and program_id=prog.id and kind='class' for update;
  if not found then raise exception '기수와 반을 확인해 주세요.' using errcode='42501'; end if;
  first_day := nullif(prog.policy->>'training_start','')::date;
  span := (prog.policy->>'weeks')::int;
  if first_day is null or span is null or span not between 1 and 52 then
    raise exception '모집 설정에서 교육 시작일과 교육 주수를 먼저 정해 주세요.';
  end if;
  if p_action='save' then
    if jsonb_typeof(p->'changes') is distinct from 'array' or jsonb_array_length(p->'changes')=0 then
      raise exception '저장할 변경이 없습니다.';
    end if;
    -- 수정 중 다른 요청의 작업 시작과 제출을 막는다. 기존 작업이 있으면 아래에서 수정 자체를 거절한다.
    perform 1 from academy_private.tasks t where t.course_id=grp.course_id
      and t.id in (select (j->>'id')::uuid from jsonb_array_elements(p->'changes') j)
      order by t.id for update;
  end if;

  with live as (
    select t.id,coalesce(s.series,t.id) series,coalesce(s.planned_on,(t.due_at at time zone 'Asia/Seoul')::date) as "day",
      t.title,t.prompt,t.kind,to_char(t.due_at at time zone 'Asia/Seoul','HH24:MI') as "time",
      coalesce(s.single_edit,false) as single,s.task_id is not null managed,
      t.due_at,case when t.due_at<=clock_timestamp() then '마감'
        when exists(select 1 from academy_private.work w where w.task_id=t.id) then '작업 시작'
        when exists(select 1 from wonder_private.task_exceptions x where x.task_id=t.id) then '예외 인정'
        when exists(select 1 from wonder_private.optional_tasks o where o.task_id=t.id) then '선택 미션'
        end as locked
    from academy_private.tasks t left join wonder_private.mission_slots s on s.task_id=t.id and s.group_id=grp.id
    where t.course_id=grp.course_id and (t.due_at at time zone 'Asia/Seoul')::date between first_day and first_day+span*7-1
  ), slots as (
    select to_jsonb(l) item from live l union all
    select jsonb_build_object('series',s.series,'day',s.planned_on,'cancelled',true,'single',true)
      from wonder_private.mission_slots s where s.group_id=grp.id and s.task_id is null
  )
  select coalesce(jsonb_agg(item order by item->>'day',item->>'time',item->>'series'),'[]') into items from slots;
  rev := md5(jsonb_build_array(grp.id,grp.course_id,first_day,span,items)::text);
  if p_action='list' then
    return jsonb_build_object('start',first_day,'weeks',span,'today',(now() at time zone 'Asia/Seoul')::date,
      'revision',rev,'items',items);
  end if;
  if p->>'revision' is distinct from rev then
    raise exception '일정이나 작업 상태가 바뀌었습니다. 새로고침 후 확인해 주세요.' using errcode='40001';
  end if;
  if exists(select 1 from wonder_private.applications a where a.class_id=grp.id
      and (a.refund_state is not null or a.completed_at is not null)) then
    raise exception '완주 또는 환급 승인 기록이 있는 반은 일정을 변경할 수 없습니다.';
  end if;
  -- 첫 수강생 배정 전에도 동일한 반 수업을 한 번만 만든다.
  if grp.course_id is null then
    insert into academy_private.courses(title) values(left(prog.name||' · '||grp.name,120)) returning id into grp.course_id;
    update wonder_private.groups set course_id=grp.course_id where id=grp.id;
    if grp.teacher is not null then insert into academy_private.staff values(grp.course_id,grp.teacher) on conflict do nothing; end if;
  end if;
  for entry in select value from jsonb_array_elements(p->'changes') loop
    planned := (entry->>'day')::date;
    series_id := (entry->>'series')::uuid;
    tid := (entry->>'id')::uuid;
    is_single := coalesce((entry->>'single')::boolean,false);
    if planned is null or planned<first_day or planned>=first_day+span*7 or series_id is null or extract(isodow from planned)>5 then
      raise exception '교육 기간 안의 평일을 선택해 주세요.';
    end if;
    slot_key := series_id::text||'/'||planned::text;
    if slot_key=any(seen) then raise exception '같은 일정을 두 번 요청했습니다.'; end if;
    seen := array_append(seen,slot_key);
    select j into old_item from jsonb_array_elements(items) j where j->>'series'=series_id::text and j->>'day'=planned::text;
    if (old_item->>'id')::uuid is distinct from tid or old_item->>'locked' is not null or old_item->>'cancelled'='true'
      or (old_item->>'due_at')::timestamptz<=clock_timestamp() then
      raise exception '마감, 작업 시작 또는 예외 처리된 미션은 바꿀 수 없습니다.';
    end if;
    if entry->>'remove'='true' then
      if tid is null then raise exception '취소할 미션이 없습니다.'; end if;
      delete from academy_private.tasks where id=tid and course_id=grp.course_id;
      if not found then raise exception '취소할 미션을 다시 확인해 주세요.'; end if;
      continue;
    end if;
    if coalesce(entry->>'time','') !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' then raise exception '마감 시간을 확인해 주세요.'; end if;
    stamp := (planned+(entry->>'time')::time) at time zone 'Asia/Seoul';
    if old_item->>'time'=entry->>'time' then stamp := (old_item->>'due_at')::timestamptz; end if;
    if stamp<=clock_timestamp() then raise exception '이미 지난 시각을 새 마감으로 지정할 수 없습니다.'; end if;
    caption := btrim(entry->>'title');
    if coalesce(length(caption),0)=0 or length(caption)>160 or length(entry->>'prompt')>12000
      or coalesce(entry->>'kind','') not in ('text','video','audio') then raise exception '제목, 안내, 제출 방식을 확인해 주세요.'; end if;
    if exists(select 1 from academy_private.tasks t where t.course_id=grp.course_id and t.id is distinct from tid
      and t.title=caption and (t.due_at at time zone 'Asia/Seoul')::date=planned) then
      raise exception '% 미션이 같은 마감일에 이미 있습니다. 제목을 구분해 주세요.',caption;
    end if;
    if tid is null then
      insert into academy_private.tasks(course_id,title,prompt,kind,due_at,created_by)
        values(grp.course_id,caption,coalesce(entry->>'prompt',''),entry->>'kind',stamp,actor_id) returning id into tid;
    else
      update academy_private.tasks set title=caption,prompt=coalesce(entry->>'prompt',''),kind=entry->>'kind',due_at=stamp
        where id=tid and course_id=grp.course_id;
      if not found then raise exception '수정할 미션을 다시 확인해 주세요.'; end if;
    end if;
    insert into wonder_private.mission_slots(group_id,series,planned_on,task_id,single_edit)
      values(grp.id,series_id,planned,tid,is_single)
      on conflict(group_id,series,planned_on) do update set single_edit=excluded.single_edit;
  end loop;
  insert into wonder_private.events(program_id,actor,action,detail)
    values(prog.id,actor_id,'mission_plan',jsonb_build_object('class',grp.id,'count',cardinality(seen)));
  return wonder_private.week_plan('list',p);
end $$;

create function public.wonder_week_plan(p_action text,p jsonb) returns jsonb
language sql security invoker set search_path='' as $$ select wonder_private.week_plan(p_action,p) $$;
revoke all on function wonder_private.week_plan(text,jsonb),public.wonder_week_plan(text,jsonb) from public,anon,authenticated;
grant execute on function wonder_private.week_plan(text,jsonb),public.wonder_week_plan(text,jsonb) to authenticated;
commit;
