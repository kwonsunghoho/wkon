-- 수강생에게 보내는 과제만 주차별로 공개한다. 완주·환급을 계산하는 원장은 그대로 둔다.
begin;
set local lock_timeout = '3s';

create function wonder_private.mission_week_start(first_day date, due_day date)
returns date language sql immutable set search_path='' as $$
  select case when first_day is null then due_day
    else first_day + 7 * greatest(0,(due_day - first_day) / 7) end
$$;

-- 반 이동일이 아닌 기수 개강일에 맞춘다. 일반 수업에는 적용하지 않는다.
create function wonder_private.mission_released(course uuid, due_day date)
returns boolean language sql stable set search_path='' as $$
  select not exists(
    select 1 from wonder_private.groups gr join wonder_private.programs g on g.id=gr.program_id
    where gr.kind='class' and gr.course_id=course
      and wonder_private.mission_week_start(nullif(g.policy->>'training_start','')::date,due_day)
        > (now() at time zone 'Asia/Seoul')::date
  )
$$;
revoke all on function wonder_private.mission_week_start(date,date),wonder_private.mission_released(uuid,date)
  from public,anon,authenticated,service_role;

-- 내부 판정과 변경 액션은 기존 함수에 위임하고 본인 조회의 응답만 걸러 낸다.
alter function wonder_private.training(text,jsonb,uuid) rename to training_records;
revoke all on function wonder_private.training_records(text,jsonb,uuid) from public,anon,authenticated,service_role;
create function wonder_private.training(act text,p jsonb,u uuid) returns jsonb
language plpgsql set search_path='' as $$
declare
  result jsonb := wonder_private.training_records(act,p,u);
  first_day date;
  visible_tasks jsonb;
  videos jsonb;
begin
  if act='training' and (result->>'own')::boolean then
    select nullif(g.policy->>'training_start','')::date into first_day
      from wonder_private.applications a join wonder_private.programs g on g.id=a.program_id
      where a.id=(p->>'app')::uuid;
    select coalesce(jsonb_agg(t order by pos),'[]') into visible_tasks
      from jsonb_array_elements(result->'tasks') with ordinality x(t,pos)
      where wonder_private.mission_released((t->>'course_id')::uuid,
        ((t->>'due_at')::timestamptz at time zone 'Asia/Seoul')::date);
    select coalesce(jsonb_agg(v order by pos),'[]') into videos
      from jsonb_array_elements(result->'training_videos') with ordinality x(v,pos)
      where exists (select 1 from academy_private.media m join academy_private.work w on m.work_id=w.id
        join academy_private.tasks t on t.id=w.task_id
        where m.id=(v->>'id')::uuid and wonder_private.mission_released(t.course_id,(t.due_at at time zone 'Asia/Seoul')::date));
    result := result || jsonb_build_object('tasks',visible_tasks,'training_videos',videos,
      'mission_start',first_day,'mission_now',now());
  end if;
  return result;
end $$;
revoke all on function wonder_private.training(text,jsonb,uuid) from public,anon,authenticated,service_role;

-- 긴 공용 함수의 권한·저장·미디어 처리는 보존한다. 교체 지점이 바뀌었으면 전체 적용을 중단한다.
do $migration$
declare
  definition text;
  anchor text;
begin
  definition := replace(pg_get_functiondef('academy_private.dispatch(text,jsonb)'::regprocedure),E'\r\n',E'\n');
  anchor := $src$where a.course_id=e.course_id$src$;
  if strpos(definition,anchor)=0 then raise exception '내 수업 과제 목록 확인 필요'; end if;
  -- 페이지를 자르기 전에 비공개 과제를 제외해야 앞쪽 30개가 모두 미래여도 이전 주가 보인다.
  definition := replace(definition,anchor,anchor||$src$
        and wonder_private.mission_released(a.course_id,(a.due_at at time zone 'Asia/Seoul')::date)$src$);

  -- 운영에 설치된 함수와 저장소의 반환문 사이에는 줄바꿈 차이가 있다.
  anchor := substring(definition from $src$order by a\.due_at desc,a\.id limit 30 offset offn\s+\) x;\s+return jsonb_build_object\('items',result\)$src$);
  if anchor is null then raise exception '내 수업 목록 반환 확인 필요'; end if;
  definition := replace(definition,anchor,anchor||$src$ || case when exists(
      select 1 from wonder_private.groups gr where gr.kind='class' and gr.course_id=e.course_id
    ) then jsonb_build_object('mission_now',stamp) else '{}'::jsonb end$src$);

  anchor := 'insert into academy_private.work(task_id,enrollment_id)';
  if strpos(definition,anchor)=0 then raise exception '과제 열기 확인 필요'; end if;
  definition := replace(definition,anchor,$src$if academy_private.can_teach(t.course_id) is not true
       and not wonder_private.mission_released(t.course_id,(t.due_at at time zone 'Asia/Seoul')::date)
    then raise exception 'mission_unreleased' using errcode='42501'; end if;
    $src$||anchor);

  anchor := 'writable:=e.member_id=uid and e.status=';
  if strpos(definition,anchor)=0 then raise exception '과제 작업 권한 확인 필요'; end if;
  -- 예전에 열어 둔 과제의 작업·파일 번호로 초안이나 제출 요청을 해도 같은 기준으로 확인한다.
  definition := replace(definition,anchor,$src$if teach is not true and not wonder_private.mission_released(t.course_id,(t.due_at at time zone 'Asia/Seoul')::date)
  then raise exception 'mission_unreleased' using errcode='42501'; end if;
  $src$||anchor);
  execute definition;

  definition := pg_get_functiondef('wonder_private.daily_feed(text,jsonb)'::regprocedure);
  anchor := 'grp:=me.class_id;';
  if strpos(definition,anchor)=0 then raise exception '반 피드 권한 확인 필요'; end if;
  -- 공지 편집과 운영자 집계는 앞에서 권한을 확인한다. 비공개 기간에도 본인의 공유 철회는 허용한다.
  definition := replace(definition,anchor,anchor||$src$
  if p_action is distinct from 'withdraw' and not wonder_private.mission_released(me.course_id,d) then
    raise exception 'mission_unreleased' using errcode='42501';
  end if;$src$);
  execute definition;
end $migration$;

create or replace function public.wonder_feed_media(p_user uuid,p_share uuid) returns jsonb
language sql stable security definer set search_path='' as $$
  select jsonb_build_object('path',s.object_path,'bytes',s.bytes)
    from wonder_private.feed_visible s
    where s.id=p_share and s.object_path is not null
      and exists(select 1 from wonder_private.feed_active a where a.member_id=p_user and a.class_id=s.class_id
        and wonder_private.mission_released(a.course_id,s.day))
$$;
revoke all on function public.wonder_feed_media(uuid,uuid) from public,anon,authenticated;
grant execute on function public.wonder_feed_media(uuid,uuid) to service_role;
commit;
