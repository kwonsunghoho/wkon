-- 명단에 표시할 수 있는 학생 중 기존 로그북 열람 대상에게만 수강 번호를 붙인다.
begin;
create function academy_private.class_roster(cid uuid,regular boolean) returns jsonb
language sql stable set search_path='' as $$
 with rights as (
  select regular and academy_private.manage_roster() as manager, academy_private.can_teach(cid) as teacher
 )
 select case when manager or teacher then (
  select coalesce(jsonb_agg(jsonb_build_object('name',e.display_name) ||
     case when teacher and regular and academy_private.can_open_book(cid,e.id)
      then jsonb_build_object('id',e.id,'starts',e.starts_on,'ends',e.ends_on)
      else '{}'::jsonb end order by e.display_name,e.id),'[]'::jsonb)
  from academy_private.enrollments e
  where e.course_id=cid and e.status<>'revoked'
    and (manager or (teacher and (monc_access.can_review(cid,e.id)
         or (regular and academy_private.can_open_book(cid,e.id)))))
 ) end from rights
$$;
revoke all on function academy_private.class_roster(uuid,boolean) from public,anon,authenticated,service_role;

-- 이전 화면이 요청한 이름 목록도 같은 기준에서 만든다.
create or replace function academy_private.class_names(cid uuid,regular boolean) returns jsonb
language sql stable set search_path='' as $$
 select jsonb_path_query_array(academy_private.class_roster(cid,regular),'$[*].name')
$$;
do $patch$
declare old text; updated text;
begin
 old:=pg_get_functiondef('academy_private.regular_board(uuid,jsonb)'::regprocedure);
 updated:=replace(old,$a$case when p->>'show_names'='true' then$a$,
 $b$case when p->>'show_names'='true' and p->>'direct_books'='true' then
   jsonb_strip_nulls(jsonb_build_object('roster',academy_private.class_roster(
     (item->>'course_id')::uuid,item->>'track'='regular')))
  when p->>'show_names'='true' then$b$);
 if updated=old then raise exception '반 명단 조회 함수 확인 필요';end if;
 execute updated;
end $patch$;
commit;
