-- 정규반 시간표의 공통 과목명. 교재 원문 및 선생님 배정은 포함하지 않는다.
begin;
create function academy_private.regular_subjects() returns text[]
language sql immutable set search_path='' as $$
 select array['보이스·스피치','필수답변 경험 정리','필수답변 10개 완성·피드백','중간 모의면접',
              '항공사 분석','항공사별 답변 작성','항공사 롤플레이','최종 모의면접']::text[]
$$;
revoke all on function academy_private.regular_subjects() from public,anon,authenticated,service_role;

do $patch$
declare f text; prior text; a int; b int;
begin
 prior:=pg_get_functiondef('academy_private.regular_board(uuid,jsonb)'::regprocedure);
 f:=replace(prior,$old$'simple',true,'terms'$old$,$new$'simple',true,'regular_subjects',academy_private.regular_subjects(),'terms'$new$);
 if f=prior then raise exception 'regular_board_changed';end if;
 execute f;
 -- 기존 반과 휴강 처리는 당시 과목을 유지하고 신규 편성부터 공통 과목을 검사한다.
 prior:=pg_get_functiondef('academy_private.build_term(jsonb,uuid,boolean)'::regprocedure);
 a:=strpos(prior,$old$if kind='regular' and skip is null and exists($old$);
 b:=strpos(prior,$old$then raise exception 'common_curriculum';end if;$old$);
 if a=0 or b<=a or b-a>500 then raise exception 'regular_guard_changed';end if;
 f:=left(prior,a-1)||$new$if kind='regular' and skip is null and subject is distinct from (academy_private.regular_subjects())[idx+1]
  $new$||substr(prior,b);
 execute f;
end $patch$;
commit;
