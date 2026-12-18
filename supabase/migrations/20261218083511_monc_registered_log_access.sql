-- 정규반 등록 즉시 담당 강사에게 로그북만 개방한다. 과제 검수와 아카이브 권한은 그대로 둔다.
begin;
create function academy_private.can_open_book(cid uuid,eid uuid) returns boolean
language sql stable set search_path='' as $$
 select monc_access.allowed('teach') and exists(
   select 1 from academy_private.enrollments e
   join academy_private.terms t on t.course_id=e.course_id and t.track='regular'
   join academy_private.staff s on s.course_id=t.course_id and s.member_id=auth.uid()
   join public.members m on m.id=e.member_id and m.archived_at is null and m.agreed_at is not null
   where e.id=eid and e.course_id=cid and e.status='active'
    and e.ends_on>=(now() at time zone 'Asia/Seoul')::date)
$$;
create function academy_private.book_students(cid uuid) returns jsonb language sql stable set search_path='' as $$
 select coalesce(jsonb_agg(jsonb_build_object('id',e.id,'name',e.display_name) order by e.display_name,e.id),'[]'::jsonb)
 from academy_private.enrollments e where e.course_id=cid and academy_private.can_open_book(cid,e.id)
$$;
revoke all on function academy_private.can_open_book(uuid,uuid),academy_private.book_students(uuid)
 from public,anon,authenticated,service_role;
do $patch$
declare f text; prior text;
begin
 prior:=pg_get_functiondef('academy_private.logbook(jsonb,boolean)'::regprocedure);
 f:=replace(prior,'monc_access.can_review(e.course_id,e.id)','academy_private.can_open_book(e.course_id,e.id)');
 if f=prior then raise exception '로그북 권한 경로 확인 필요';end if;
 execute f;
 prior:=pg_get_functiondef('academy_private.class_learning(uuid)'::regprocedure);
 f:=replace(prior,$old$'students',coalesce($old$,$new$'book_students',academy_private.book_students(cid),'students',coalesce($new$);
 if f=prior then raise exception '피드백 명단 경로 확인 필요';end if;
 execute f;
 prior:=pg_get_functiondef('academy_private.regular_board(uuid,jsonb)'::regprocedure);
 f:=replace(prior,$old$'teach',academy_private.can_teach$old$,$new$'book_count',jsonb_array_length(academy_private.book_students((item->>'course_id')::uuid)),
    'teach',academy_private.can_teach$new$);
 if f=prior then raise exception '정규반 목록 경로 확인 필요';end if;
 execute f;
end $patch$;
commit;
