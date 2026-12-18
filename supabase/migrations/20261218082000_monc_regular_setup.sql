-- 정규반 간편 등록. 실제 결제나 기존 상담 내역을 수정하지 않는다.
begin;

-- 교육 이력과 부여된 직무는 보존한다. 교육 승인을 권한 조건에서만 분리한다.
do $patch$
declare f text; old text;
begin
 old:=pg_get_functiondef('monc_access.allowed(text,uuid)'::regprocedure);
 f:=replace(old,$gate$and (action not in ('consult','card','transfer','refund') or g.trained_at<=now())$gate$,'');
 if f=old then raise exception '교육 조건 확인 필요';end if;
 execute f;
end $patch$;

create or replace view operations_private.required_guides as
 select s.id staff_id,s.member_id,g.id guide_id,g.version,g.audience,
   coalesce(r.id,'00000000-0000-0000-0000-000000000000'::uuid) grant_key,
   false critical,r.trained_at
 from monc_access.active_staff s cross join operations_private.guides g
 left join monc_access.grants r on r.staff_id=s.id and r.member_id=s.member_id and r.capability=g.audience
    and r.granted_at<=now() and r.revoked_at is null and (r.expires_at is null or r.expires_at>now())
 where s.work and (g.audience='all' or r.id is not null);
revoke all on operations_private.required_guides from public,anon,authenticated,service_role;

-- 공통 과제는 과목별 안내와 제출 형식만 보관한다. 학생의 제출물은 포함하지 않는다.
create table academy_private.regular_homework(
 singleton boolean primary key default true check(singleton),
 weeks jsonb not null check(jsonb_typeof(weeks)='array' and jsonb_array_length(weeks)=7),
 revision int not null default 1, saved_by uuid references operations_private.staff on delete set null,
 saved_at timestamptz not null default now()
);
alter table academy_private.regular_homework enable row level security;
revoke all on academy_private.regular_homework from public,anon,authenticated,service_role;

-- 일괄 등록 시 반, 등록 담당자, 수강 번호만 기록한다. 결제 정보와 실적은 만들지 않는다.
create table academy_private.prepaid_seats(
 enrollment_id uuid primary key references academy_private.enrollments on delete cascade,
 event_id uuid not null references academy_private.admission_events,
 months int not null check(months in(6,12))
);
create index prepaid_seats_event on academy_private.prepaid_seats(event_id);
alter table academy_private.prepaid_seats enable row level security;
revoke all on academy_private.prepaid_seats from public,anon,authenticated,service_role;

create function academy_private.regular_board(actor uuid,p jsonb) returns jsonb
language plpgsql stable set search_path='' as $$
declare base jsonb:=academy_private.admission_board(actor,p);
begin
 return base||jsonb_build_object('pending','[]'::jsonb,'simple',true,'terms',
  coalesce((select jsonb_agg(case when item->>'track'='regular' then item||jsonb_build_object(
    'teach',academy_private.can_teach((item->>'course_id')::uuid),
    'enrolled',(select count(*) from academy_private.enrollments e where e.course_id=(item->>'course_id')::uuid and e.status<>'revoked'),
    'tasks',(select count(*) from academy_private.daily_tasks d where d.course_id=(item->>'course_id')::uuid))
   else item end order by ord) from jsonb_array_elements(base->'terms') with ordinality a(item,ord)),'[]'::jsonb));
end $$;

create function academy_private.add_prepaid(p jsonb) returns jsonb language plpgsql set search_path='' as $$
declare cid uuid:=(p->>'course_id')::uuid; req uuid:=(p->>'request_id')::uuid;
 actor_id uuid; student uuid; duration int; student_name text; eid uuid; starts date; last_day date;
 row_data jsonb; response jsonb; packet text; old_event academy_private.admission_events;
begin
 if not monc_access.allowed('register') then raise exception 'forbidden';end if;
 perform pg_advisory_xact_lock(hashtextextended('monc-operations-write',0));
 select s.id into actor_id from monc_access.active_staff s where s.member_id=auth.uid() and s.work;
 if actor_id is null or not monc_access.allowed('register') then raise exception 'forbidden';end if;
 if req is null or (p->'confirmed') is distinct from 'true'::jsonb or jsonb_typeof(p->'students') is distinct from 'array'
    or jsonb_array_length(p->'students') not between 1 and 100 then raise exception 'check_students';end if;
 packet:=md5((p->'students')::text);
 select * into old_event from academy_private.admission_events where id=req;
 if found then
  if old_event.actor is distinct from actor_id or old_event.action<>'prepaid' or old_event.course_id is distinct from cid
      or old_event.result->>'packet' is distinct from packet then raise exception 'request_conflict';end if;
  return old_event.result-'packet';
 end if;
 select t.starts,e.date into starts,last_day from academy_private.terms t
 join academy_private.lessons l on l.course_id=t.course_id and l.seq=8
 join operations_private.schedule e on e.id=l.event_id
 where t.course_id=cid and t.track='regular' and e.archived_at is null;
 if not found or last_day<(now() at time zone 'Asia/Seoul')::date then raise exception 'invalid_term';end if;
 response:=jsonb_build_object('count',jsonb_array_length(p->'students'),'course_id',cid);
 insert into academy_private.admission_events(id,actor,action,course_id,result)
 values(req,actor_id,'prepaid',cid,response||jsonb_build_object('packet',packet));
 for row_data in select value from jsonb_array_elements(p->'students') loop
  student:=(row_data->>'member_id')::uuid; duration:=(row_data->>'months')::int;
  if duration is null or duration not in (6,12) or (starts+make_interval(months=>duration))::date<=(now() at time zone 'Asia/Seoul')::date then raise exception 'check_students';end if;
  select nullif(trim(m.name),'') into student_name from public.members m
   where m.id=student and m.archived_at is null and m.agreed_at is not null for share;
  if student_name is null then raise exception 'member_unavailable';end if;
  if exists(select 1 from academy_private.admissions a where a.course_id=cid and a.member_id=student and not a.closed)
     or exists(select 1 from academy_private.enrollments e where e.course_id=cid and e.member_id=student)
     then raise exception 'already_assigned';end if;
  insert into academy_private.enrollments(course_id,member_id,display_name,starts_on,ends_on)
   values(cid,student,student_name,starts,(starts+make_interval(months=>duration))::date-1) returning id into eid;
  insert into academy_private.prepaid_seats(enrollment_id,event_id,months) values(eid,req,duration);
 end loop;
 return response;
end $$;

create function academy_private.regular_roster(cid uuid) returns jsonb language plpgsql stable set search_path='' as $$
begin
 if not monc_access.allowed('register') or not monc_access.allowed('work') or not exists(
    select 1 from academy_private.terms where course_id=cid and track='regular') then raise exception 'forbidden';end if;
 return jsonb_build_object('items',coalesce((select jsonb_agg(jsonb_build_object(
  'id',e.member_id,'name',e.display_name,'ends',e.ends_on,'direct',s.enrollment_id is not null) order by e.display_name)
  from academy_private.enrollments e left join academy_private.prepaid_seats s on s.enrollment_id=e.id
  where e.course_id=cid and e.status<>'revoked'),'[]'::jsonb),
  'reserved',coalesce((select jsonb_agg(a.member_id) from academy_private.admissions a
   where a.course_id=cid and a.member_id is not null and not a.closed and a.enrollment_id is null),'[]'::jsonb));
end $$;

create function academy_private.regular_template(cid uuid) returns jsonb language plpgsql stable set search_path='' as $$
begin
 if not academy_private.can_teach(cid) or not exists(select 1 from academy_private.terms
    where course_id=cid and track='regular') then raise exception 'forbidden';end if;
 return coalesce((select jsonb_build_object('weeks',weeks,'revision',revision) from academy_private.regular_homework),
    '{"weeks":[],"revision":0}'::jsonb);
end $$;

-- 기존 과제 배정과 같은 검증 및 잠금을 사용한다. 저장한 공통 과제를 바꿔도 이전 반은 바뀌지 않는다.
create function academy_private.start_regular(p jsonb) returns jsonb language plpgsql set search_path='' as $$
declare res jsonb; author uuid; clean jsonb;
begin
 res:=academy_private.assign_daily(p);
 if p->'save_template'='true'::jsonb then
  select s.id into author from monc_access.active_staff s where s.member_id=auth.uid() and s.work;
  if author is null then raise exception 'forbidden';end if;
  if coalesce((select revision from academy_private.regular_homework),0) is distinct from (p->>'revision')::int
     then raise exception 'template_changed';end if;
  select jsonb_agg(jsonb_build_object('kind',w->>'kind','prompt',trim(w->>'prompt')) order by n)
   into clean from jsonb_array_elements(p->'weeks') with ordinality a(w,n);
  insert into academy_private.regular_homework as h(weeks,saved_by) values(clean,author)
    on conflict(singleton) do update set weeks=excluded.weeks,saved_by=author,revision=h.revision+1,saved_at=now();
 end if;
 return res;
end $$;

revoke all on function academy_private.regular_board(uuid,jsonb),academy_private.add_prepaid(jsonb),
 academy_private.regular_roster(uuid),academy_private.regular_template(uuid),academy_private.start_regular(jsonb)
 from public,anon,authenticated,service_role;
do $patch$
declare f text; prior text;
begin
 prior:=pg_get_functiondef('academy_private.intake_action(text,jsonb)'::regprocedure);
 f:=replace(prior,'return academy_private.admission_board(actor,p);','return academy_private.regular_board(actor,p);');
 if prior=f then raise exception '기존 시간표 확인 필요';end if;
 execute f;
 prior:=pg_get_functiondef('academy_private.dispatch(text,jsonb)'::regprocedure);
 f:=replace(prior,$old$elsif p_action='learn_start' then return academy_private.assign_daily(p);$old$,
  $new$elsif p_action='learn_start' then return academy_private.start_regular(p);
  elsif p_action='term_prepaid' then return academy_private.add_prepaid(p);
  elsif p_action='term_roster' then return academy_private.regular_roster((p->>'course_id')::uuid);
  elsif p_action='term_template' then return academy_private.regular_template((p->>'course_id')::uuid);$new$);
 if prior=f then raise exception '기존 과제 배정 확인 필요';end if;
 prior:=f;
 f:=replace(f,'return academy_private.class_learning((p->>''course_id'')::uuid);',
    'return academy_private.class_learning((p->>''course_id'')::uuid)||jsonb_build_object(''simple'',true);');
 if prior=f then raise exception '기존 담당반 조회 확인 필요';end if;
 execute f;
end $patch$;
commit;
