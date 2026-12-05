-- 수업 회차는 반에, 출결은 기존 원더몬크 수강 기록에 연결한다.
begin;
set local lock_timeout = '3s';

create table wonder_private.class_sessions (
  id uuid primary key,
  group_id uuid not null references wonder_private.groups on delete cascade,
  starts_at timestamptz not null,
  title text not null check(length(btrim(title)) between 1 and 100),
  cancelled boolean not null default false,
  revision int not null default 1,
  unique(group_id, starts_at)
);
create table wonder_private.session_attendance (
  session_id uuid not null references wonder_private.class_sessions on delete cascade,
  app_id uuid not null references wonder_private.applications on delete cascade,
  status text not null check(status in ('present','absent','excused')),
  reason text check(length(reason)<=500),
  primary key(session_id,app_id),
  check(status<>'excused' or nullif(btrim(reason),'') is not null)
);
create index wonder_session_attendance_app on wonder_private.session_attendance(app_id,session_id);
alter table wonder_private.class_sessions enable row level security;
alter table wonder_private.session_attendance enable row level security;
revoke all on wonder_private.class_sessions,wonder_private.session_attendance from public,anon,authenticated;

create function wonder_private.session_applies(a wonder_private.applications, s wonder_private.class_sessions)
returns boolean language sql stable set search_path='' as $$
  select exists (
    select 1 from wonder_private.groups gr
    join wonder_private.class_periods(a) en on en.course_id=gr.course_id
    where gr.id=s.group_id and gr.program_id=a.program_id
      and (s.starts_at at time zone 'Asia/Seoul')::date between en.starts_on and en.ends_on
  ) or exists(select 1 from wonder_private.session_attendance m where m.session_id=s.id and m.app_id=a.id)
$$;

create function wonder_private.mission_progress(a wonder_private.applications,g wonder_private.programs)
returns table(id uuid,course_id uuid,title text,due_at timestamptz,submitted_at timestamptz,
  ok boolean,reason text,required boolean,status text)
language sql stable set search_path='' as $$
  with tasks as (
    select t.id,t.course_id,t.title,t.due_at,min(v.submitted_at) submitted_at,e.reason,e.task_id is not null excused,
      not exists(select 1 from wonder_private.optional_tasks o where o.program_id=g.id and o.task_id=t.id) required
    from wonder_private.class_periods(a) en
    join academy_private.tasks t on t.course_id=en.course_id
    left join academy_private.work w on w.task_id=t.id and w.enrollment_id=en.enrollment_id
    left join academy_private.versions v on v.work_id=w.id
    left join wonder_private.task_exceptions e on e.app_id=a.id and e.task_id=t.id
    where (t.due_at at time zone 'Asia/Seoul')::date between en.starts_on and en.ends_on
      or v.id is not null or e.task_id is not null
    group by t.id,e.reason,e.task_id
  )
  select t.id,t.course_id,t.title,t.due_at,t.submitted_at, t.excused or coalesce(t.submitted_at<=t.due_at,false),
    t.reason,t.required,case when t.excused then 'excused'
      when t.submitted_at<=t.due_at then 'submitted' when t.submitted_at is not null then 'late'
      when t.due_at>now() then 'upcoming' else 'missing' end
  from tasks t
$$;

create or replace function wonder_private.progress(a wonder_private.applications,g wonder_private.programs)
returns jsonb language sql stable set search_path='' as $$
  with session_rows as (
    select s.id,s.title,s.starts_at,s.cancelled,m.status,m.reason,
      1+((s.starts_at at time zone 'Asia/Seoul')::date-(g.policy->>'training_start')::date)/7 week
    from wonder_private.groups gr join wonder_private.class_sessions s on s.group_id=gr.id
    left join wonder_private.session_attendance m on m.session_id=s.id and m.app_id=a.id
    where gr.program_id=g.id and wonder_private.session_applies(a,s)
  ), weekly_sessions as (
    select s.week,count(*) session_count,
      count(*) filter(where not s.cancelled) required_sessions,
      count(*) filter(where not s.cancelled and s.starts_at<=now()) elapsed_sessions,
      count(*) filter(where not s.cancelled and s.status in ('present','excused')) recognized,
      count(*) filter(where not s.cancelled and s.starts_at<=now() and s.status is null) unrecorded
    from session_rows s group by s.week
  ), week_rows as (
    select i week,w.attendance,w.report,w.report_at,w.consent_at,w.exception_note,w.correction,
      nullif(g.policy->'report_deadlines'->>(i-1),'')::timestamptz deadline,
      coalesce(s.session_count,0) session_count,
      coalesce(s.required_sessions,1) required_sessions,
      coalesce(s.elapsed_sessions,case when w.attendance is not null or
        (now() at time zone 'Asia/Seoul')::date >= (g.policy->>'training_start')::date + 7*i - 1 then 1 else 0 end) elapsed_sessions,
      coalesce(s.recognized,case when w.attendance in ('present','excused') then 1 else 0 end) recognized,
      coalesce(s.unrecorded,case when w.attendance is null and
        (now() at time zone 'Asia/Seoul')::date >= (g.policy->>'training_start')::date + 7*i - 1 then 1 else 0 end) unrecorded
    from generate_series(1,(g.policy->>'weeks')::int) i
    left join wonder_private.weeks w on w.app_id=a.id and w.week=i
    left join weekly_sessions s on s.week=i
  ), tasks as (
    select * from wonder_private.mission_progress(a,g)
  ), totals as (
    select coalesce(sum(w.recognized),0)::int present,coalesce(sum(w.required_sessions),0)::int attendance_total,
      coalesce(sum(w.elapsed_sessions),0)::int attendance_elapsed,coalesce(sum(w.unrecorded),0)::int attendance_unrecorded,
      count(*) filter(where w.report_at is not null and (w.report_at<=w.deadline or w.exception_note is not null)) reports,
      (select count(*) from tasks where required and ok) tasks_done,
      (select count(*) from tasks where required) tasks_total,count(*) week_count
    from week_rows w
  )
  select to_jsonb(totals)||jsonb_build_object(
    'weeks',coalesce((select jsonb_agg(to_jsonb(w) order by week) from week_rows w),'[]'),
    'sessions',coalesce((select jsonb_agg(to_jsonb(s) order by starts_at) from session_rows s),'[]'),
    'tasks',coalesce((select jsonb_agg(to_jsonb(t) order by due_at,id) from tasks t),'[]'),
    'eligible',a.enrollment_id is not null and a.tuition_pay='confirmed' and present=attendance_total
      and reports=week_count and tasks_done=tasks_total and tasks_total>0 and g.policy->>'refund' is not null
      and (now() at time zone 'Asia/Seoul')::date>=(g.policy->>'training_start')::date+7*week_count::int-1)
  from totals
$$;

-- 기존 주차 출결은 아직 회차가 없는 주에만 사용한다.
create function wonder_private.guard_weekly_attendance() returns trigger
language plpgsql security definer set search_path='' as $$
declare a wonder_private.applications; g wonder_private.programs;
begin
  if new.attendance is null and tg_op='INSERT' then return new; end if;
  if tg_op='UPDATE' and new.attendance is not distinct from old.attendance then return new; end if;
  select * into a from wonder_private.applications where id=new.app_id;
  select * into g from wonder_private.programs where id=a.program_id;
  if a.refund_state is not null then raise exception '환급 승인 후에는 출결 기록을 수정할 수 없습니다.'; end if;
  if exists (
    select 1 from wonder_private.class_sessions s join wonder_private.groups gr on gr.id=s.group_id
    where gr.program_id=g.id and wonder_private.session_applies(a,s)
      and (s.starts_at at time zone 'Asia/Seoul')::date >= (g.policy->>'training_start')::date+7*(new.week-1)
      and (s.starts_at at time zone 'Asia/Seoul')::date < (g.policy->>'training_start')::date+7*new.week
  ) then raise exception '이 주차의 출석은 원더몬크 반별 회차 화면에서 처리해 주세요.'; end if;
  return new;
end $$;
create trigger wonder_weekly_attendance_guard before insert or update of attendance on wonder_private.weeks
  for each row execute function wonder_private.guard_weekly_attendance();

create function wonder_private.class_training(act text,p jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare
  u uuid:=wonder_private.user_id();
  adm boolean:=public.is_admin();
  g wonder_private.programs;
  gr wonder_private.groups;
  s wonder_private.class_sessions;
  planned wonder_private.class_sessions;
  a wonder_private.applications;
  m record;
  changes jsonb:=p->'changes';
  affected int:=0;
  schedule_date date;
  training_start date;
begin
  select * into g from wonder_private.programs where id=(p->>'program')::uuid;
  if not found then raise exception '모집 기수를 확인해 주세요.'; end if;
  if act='training_classes' then
    return coalesce((select jsonb_agg(jsonb_build_object('id',x.id,'name',x.name) order by x.name,x.id)
      from wonder_private.groups x where x.program_id=g.id and x.kind='class' and (adm or x.teacher=u)),'[]');
  end if;
  if act in ('training_session_save','training_attendance_save') then
    -- 환급 승인과 회차·출결 변경이 서로 다른 결과를 확정하지 않도록 기수를 잠근다.
    select * into g from wonder_private.programs where id=g.id for update;
  end if;
  select * into gr from wonder_private.groups where id=(p->>'class')::uuid and program_id=g.id and kind='class';
  if not found or not (coalesce(adm,false) or gr.teacher is not distinct from u) then
    raise exception '담당 클래스의 기록만 관리할 수 있습니다.' using errcode='42501';
  end if;
  training_start:=(g.policy->>'training_start')::date;
  if act='training_class' then
    if p->>'session' is not null then
      select * into s from wonder_private.class_sessions where id=(p->>'session')::uuid and group_id=gr.id;
      if not found then raise exception '이 클래스의 회차를 선택해 주세요.'; end if;
    else
      select * into s from wonder_private.class_sessions where group_id=gr.id
      order by cancelled, starts_at>now(),
        case when starts_at<=now() then starts_at end desc nulls last, starts_at
      limit 1;
    end if;
    return jsonb_build_object('admin',adm,'name',gr.name,'current_session',s.id,
      'sessions',coalesce((select jsonb_agg(to_jsonb(x) order by x.starts_at) from wonder_private.class_sessions x where x.group_id=gr.id),'[]'),
      'attendance',coalesce((select jsonb_agg(jsonb_build_object(
        'app',x.id,'name',x.draft->>'name','number',x.number,'status',r.status,'reason',r.reason,'locked',x.refund_state is not null)
        order by x.number,x.id)
        from wonder_private.applications x
        left join wonder_private.session_attendance r on r.app_id=x.id and r.session_id=s.id
        where s.id is not null and x.program_id=g.id and x.enrollment_id is not null and wonder_private.session_applies(x,s)),'[]'),
      'students',coalesce((with learners as materialized (
          select x.id,x.draft->>'name' name,x.number,wonder_private.progress(x,g) progress
          from wonder_private.applications x where x.program_id=g.id and x.class_id=gr.id and x.enrollment_id is not null
        )
        select jsonb_agg(jsonb_build_object('app',x.id,'name',x.name,'number',x.number,
          'present',x.progress->'present','elapsed',x.progress->'attendance_elapsed','tasks',items.tasks) order by x.number,x.id)
        from learners x
        cross join lateral (select coalesce(jsonb_agg(t-'course_id' order by t->>'due_at',t->>'id'),'[]') tasks
          from jsonb_array_elements(x.progress->'tasks') t where t->>'course_id'=gr.course_id::text) items),'[]'));
  end if;

  select * into s from wonder_private.class_sessions where id=(p->>'session')::uuid and group_id=gr.id for update;
  if act='training_session_save' then
    if not coalesce(adm,false) then raise exception '회차 등록은 관리자만 할 수 있습니다.' using errcode='42501'; end if;
    if p->>'session' is null then raise exception '저장할 회차를 확인해 주세요.'; end if;
    planned.id:=(p->>'session')::uuid;
    planned.group_id:=gr.id;
    planned.starts_at:=(p->>'starts_at')::timestamptz;
    planned.title:=btrim(coalesce(p->>'title',''));
    planned.cancelled:=coalesce((p->>'cancelled')::boolean,false);
    schedule_date:=(planned.starts_at at time zone 'Asia/Seoul')::date;
    if schedule_date is null or training_start is null or schedule_date<training_start
      or schedule_date>=training_start+7*(g.policy->>'weeks')::int then
      raise exception '교육 기간 안의 회차 일정을 입력해 주세요.';
    end if;
    if length(planned.title) not between 1 and 100 then raise exception '회차명을 100자 이내로 입력해 주세요.'; end if;
    if s.id is not null and (p->>'revision')::int is distinct from s.revision then
      raise exception 'conflict' using errcode='40001';
    end if;
    if s.id is not null and planned.starts_at is distinct from s.starts_at
      and exists(select 1 from wonder_private.session_attendance where session_id=s.id) then
      raise exception '출결이 있는 회차의 시간을 수정하려면 기존 회차를 취소하고 새 회차를 등록해 주세요.';
    end if;
    if (s.id is null or planned.starts_at is distinct from s.starts_at or planned.cancelled is distinct from s.cancelled)
      and exists(select 1 from wonder_private.applications x where x.program_id=g.id and x.refund_state is not null
        and (wonder_private.session_applies(x,planned) or wonder_private.session_applies(x,s))) then
      raise exception '환급이 승인된 수강생에게 적용되는 회차는 변경할 수 없습니다.';
    end if;
    if s.id is null then
      insert into wonder_private.class_sessions(id,group_id,starts_at,title,cancelled)
        values(planned.id,gr.id,planned.starts_at,planned.title,planned.cancelled) on conflict do nothing returning * into s;
      if not found then raise exception '이 시간에 등록된 회차가 있습니다. 목록을 다시 확인해 주세요.'; end if;
    else
      update wonder_private.class_sessions set starts_at=planned.starts_at,title=planned.title,cancelled=planned.cancelled,revision=revision+1
        where id=s.id returning * into s;
    end if;
    insert into wonder_private.events(program_id,actor,action,detail)
      values(g.id,u,act,jsonb_build_object('class',gr.id,'session',s.id,'starts_at',s.starts_at,'cancelled',s.cancelled));
    return to_jsonb(s);
  end if;

  if act<>'training_attendance_save' then raise exception '알 수 없는 교육 관리 요청입니다.'; end if;
  if s.id is null or s.cancelled or s.starts_at>now() then raise exception '진행한 회차의 출석을 선택해 주세요.'; end if;
  if (p->>'revision')::int is distinct from s.revision then raise exception 'conflict' using errcode='40001'; end if;
  if jsonb_typeof(changes) is distinct from 'array' then raise exception '출결 기록을 확인해 주세요.'; end if;
  if jsonb_array_length(changes) not between 1 and 1000 or (select count(distinct x->>'app') from jsonb_array_elements(changes) x)<>jsonb_array_length(changes) then
    raise exception '수강생을 한 번씩 선택해 주세요.';
  end if;
  for m in select x.app,x.status,nullif(btrim(x.reason),'') reason
    from jsonb_to_recordset(changes) x(app uuid,status text,reason text) order by x.app
  loop
    if m.status='excused' and m.reason is null then raise exception '예외 인정 사유를 입력해 주세요.'; end if;
    if (m.status is not null and m.status not in ('present','absent','excused')) or length(m.reason)>500 then
      raise exception '출결 상태와 예외 사유를 확인해 주세요.';
    end if;
    select * into a from wonder_private.applications where id=m.app and program_id=g.id and enrollment_id is not null for update;
    if not found or not wonder_private.session_applies(a,s) then raise exception '이 회차의 수강생 명단을 새로고침해 주세요.'; end if;
    if a.refund_state is not null then raise exception '환급 승인 후에는 출결 기록을 수정할 수 없습니다.'; end if;
    if m.status is null then
      delete from wonder_private.session_attendance where session_id=s.id and app_id=a.id;
    else
      insert into wonder_private.session_attendance(session_id,app_id,status,reason) values(s.id,a.id,m.status,m.reason)
        on conflict(session_id,app_id) do update set status=excluded.status,reason=excluded.reason
        where (session_attendance.status,session_attendance.reason) is distinct from (excluded.status,excluded.reason);
    end if;
    if found then
      affected:=affected+1;
      insert into wonder_private.events(program_id,app_id,actor,action,detail)
        values(g.id,a.id,u,act,jsonb_build_object('session',s.id,'status',m.status,'reason',m.reason));
    end if;
  end loop;
  if affected>0 then update wonder_private.class_sessions set revision=revision+1 where id=s.id; end if;
  return jsonb_build_object('count',affected);
end $$;

revoke all on function wonder_private.session_applies(wonder_private.applications,wonder_private.class_sessions),
  wonder_private.mission_progress(wonder_private.applications,wonder_private.programs),
  wonder_private.guard_weekly_attendance(),wonder_private.class_training(text,jsonb) from public,anon,authenticated;
grant execute on function wonder_private.class_training(text,jsonb) to authenticated;

create or replace function public.wonder_api(p_action text,p jsonb default '{}')
returns jsonb language sql security invoker set search_path='' as $$
  select case when p_action='delete_test_application'
    then wonder_private.delete_test_application((p->>'program')::uuid,(p->>'app')::uuid)
    when p_action in ('training_classes','training_class','training_session_save','training_attendance_save')
    then wonder_private.class_training(p_action,p)
    else wonder_private.dispatch(p_action,p)
  end
$$;
commit;
