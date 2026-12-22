-- 관리자 확정 수강생도 내 훈련 기록에서 반을 확인한다. 발표·등록 응답·수강료 공개 조건은 변경하지 않는다.
begin;
set local lock_timeout='3s';
do $$
declare
  src text := pg_get_functiondef('wonder_private.mine(wonder_private.applications)'::regprocedure);
  needle text := $a$'class',case when a.final_at<=now() then$a$;
begin
  if array_length(string_to_array(src,needle),1) is distinct from 2 then raise exception '내 반 조회 조건 확인 필요'; end if;
  execute replace(src,needle,$b$'class',case when a.enrollment_id is not null or a.final_at<=now() then$b$);
end $$;
commit;
