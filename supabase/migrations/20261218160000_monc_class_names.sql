-- 반 관리에서만 명단을 요청한다. 연락처·회원 번호·개인 과제 내용은 가져오지 않는다.
begin;
create function academy_private.class_names(cid uuid,regular boolean) returns jsonb
language sql stable set search_path='' as $$
 select case
  when regular and academy_private.manage_roster() then
    (select coalesce(jsonb_agg(e.display_name order by e.display_name,e.id),'[]'::jsonb)
     from academy_private.enrollments e where e.course_id=cid and e.status<>'revoked')
  when academy_private.can_teach(cid) then
    (select coalesce(jsonb_agg(e.display_name order by e.display_name,e.id),'[]'::jsonb)
     from academy_private.enrollments e where e.course_id=cid and e.status<>'revoked'
      and (monc_access.can_review(cid,e.id) or (regular and academy_private.can_open_book(cid,e.id))))
 end
$$;
revoke all on function academy_private.class_names(uuid,boolean) from public,anon,authenticated,service_role;

-- 기존 반 목록의 순서와 접근 범위를 유지한다.
do $patch$
declare old text; updated text;
begin
 old:=pg_get_functiondef('academy_private.regular_board(uuid,jsonb)'::regprocedure);
 updated:=replace(old,$a$jsonb_agg(case when item->>'track'='regular' then$a$,
 $b$jsonb_agg(case when p->>'show_names'='true' then
   jsonb_strip_nulls(jsonb_build_object('roster_names',academy_private.class_names(
    (item->>'course_id')::uuid,item->>'track'='regular')))
  else '{}'::jsonb end || case when item->>'track'='regular' then$b$);
 if updated=old then raise exception '반 목록 조회 함수 확인 필요';end if;
 execute updated;
end $patch$;
commit;
