-- 정규반 기결제자 추가만 등록 담당자와 마스터에게 개방한다. 신규 상담, 결제, 실적 권한은 유지한다.
begin;
create function academy_private.manage_roster() returns boolean language sql stable set search_path='' as $$
 select monc_access.allowed('work') is true and
    (monc_access.allowed('register') is true or monc_access.owner_staff() is true)
$$;
revoke all on function academy_private.manage_roster() from public,anon,authenticated,service_role;
-- 유효한 승인 명단과 본인인증한 몬크 계정만 연결한다.
create function academy_private.current_students() returns table(id uuid,name text,tail text,valid_until date)
 language sql stable set search_path='' as $$
 select m.id,m.name,right(s.phone_norm,4),s.valid_until
 from public.members m join public.academy_students s on s.phone_norm=public.monc_norm_phone(m.phone)
 where m.archived_at is null and m.verified_at is not null and m.agreed_at is not null
  and s.status='approved' and s.valid_until>=current_date and (s.member_id is null or s.member_id=m.id)
$$;
revoke all on function academy_private.current_students() from public,anon,authenticated,service_role;
do $patch$
declare f text; g text; target regprocedure;
begin
 foreach target in array array['academy_private.regular_roster(uuid)'::regprocedure,'academy_private.add_prepaid(jsonb)'::regprocedure] loop
  f:=pg_get_functiondef(target);
  g:=replace(f,$a$monc_access.allowed('register')$a$,'academy_private.manage_roster()');
  if f=g then raise exception 'roster_access';end if;
  execute g;
 end loop;
 f:=pg_get_functiondef('academy_private.regular_board(uuid,jsonb)'::regprocedure);
 g:=replace(f,$a$'simple',true$a$,$b$'simple',true,'manage_roster',academy_private.manage_roster()$b$);
 if f=g then raise exception 'roster_board';end if;
 execute g;
 f:=pg_get_functiondef('academy_private.regular_roster(uuid)'::regprocedure);
 g:=replace(f,$a$return jsonb_build_object('items',$a$,$b$return jsonb_build_object(
    'search_members',monc_access.allowed('register'),
    'candidates',case when (academy_private.final_class(cid) at time zone 'Asia/Seoul')::date>=(now() at time zone 'Asia/Seoul')::date
     then coalesce((select jsonb_agg(to_jsonb(x) order by x.name,x.id) from academy_private.current_students() x),'[]'::jsonb)
     else '[]'::jsonb end,'items',$b$);
 if f=g then raise exception 'roster_candidates';end if;
 execute g;
 f:=pg_get_functiondef('academy_private.add_prepaid(jsonb)'::regprocedure);
 g:=replace(f,$a$if student_name is null then$a$,$b$if not monc_access.allowed('register') and not exists(
     select 1 from academy_private.current_students() x where x.id=student) then raise exception 'student_not_active';end if;
  if student_name is null then$b$);
 if f=g then raise exception 'roster_active';end if;
 execute g;
 f:=pg_get_functiondef('academy_private.book_students(uuid)'::regprocedure);
 g:=replace(f,$a$'name',e.display_name$a$,$b$'name',e.display_name,'starts',e.starts_on,'ends',e.ends_on$b$);
 if f=g then raise exception 'roster_lessons';end if;
 execute g;
end $patch$;

-- 기존 일반반 관리 목록에서만 제외한다. 시간표, 원더몬크, 수강생 기록은 바꾸지 않는다.
create table academy_private.course_list_removed(
 course_id uuid primary key references academy_private.courses,
 removed_at timestamptz not null default now(), removed_by uuid not null
);
alter table academy_private.course_list_removed enable row level security;
revoke all on academy_private.course_list_removed from public,anon,authenticated,service_role;
create function academy_private.set_list_removed(p jsonb) returns jsonb language plpgsql set search_path='' as $$
declare cid uuid:=(p->>'course_id')::uuid;
begin
 if not monc_access.owner_staff() or not monc_access.allowed('plan_class') or not monc_access.allowed('work')
    or jsonb_typeof(p->'removed') is distinct from 'boolean' then raise exception 'forbidden';end if;
 perform 1 from academy_private.courses c where c.id=cid for update;
 if not found or exists(select 1 from wonder_private.groups where course_id=cid)
  or exists(select 1 from academy_private.terms where course_id=cid) then raise exception 'forbidden';end if;
 if (p->>'removed')::boolean then
  insert into academy_private.course_list_removed(course_id,removed_by) values(cid,auth.uid()) on conflict do nothing;
 else
  delete from academy_private.course_list_removed where course_id=cid;
 end if;
 return jsonb_build_object('id',cid);
end $$;
revoke all on function academy_private.set_list_removed(jsonb) from public,anon,authenticated,service_role;
do $patch$
declare f text;g text;
begin
 f:=pg_get_functiondef('monc_access.desk(text,jsonb)'::regprocedure);
 g:=replace(f,$a$'id',x.id,'title',x.title) order by x.title,x.id$a$,$b$'id',x.id,'title',x.title,
   'scheduled',exists(select 1 from academy_private.terms t where t.course_id=x.id),
   'protected',exists(select 1 from wonder_private.groups w where w.course_id=x.id),
   'removed',exists(select 1 from academy_private.course_list_removed z where z.course_id=x.id)) order by x.title,x.id$b$);
 if g=f then raise exception 'management_courses';end if;
 execute g;
 f:=pg_get_functiondef('academy_private.dispatch(text,jsonb)'::regprocedure);
 g:=replace(f,$a$elsif p_action='term_roster' then$a$,$b$elsif p_action='legacy_course_list' then return academy_private.set_list_removed(p);
  elsif p_action='term_roster' then$b$);
 if g=f then raise exception 'course_list_dispatch';end if;
 execute g;
end $patch$;
commit;
