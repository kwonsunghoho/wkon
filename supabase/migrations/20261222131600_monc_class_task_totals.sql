-- 자동 배정 여부와 별개로 실제 제출 과제 건수를 표시한다.
begin;
do $patch$
declare prior text; updated text;
begin
 prior:=pg_get_functiondef('academy_private.regular_board(uuid,jsonb)'::regprocedure);
 updated:=replace(prior,$a$'tasks',(select count(*) from academy_private.daily_tasks$a$,
 $b$'task_total',(select count(*) from academy_private.tasks a where a.course_id=(item->>'course_id')::uuid),
    'tasks',(select count(*) from academy_private.daily_tasks$b$);
 if updated=prior then raise exception '반별 과제 집계 경로 확인 필요';end if;
 execute updated;
end $patch$;
commit;
