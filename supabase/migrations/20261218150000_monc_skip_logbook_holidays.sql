-- 시간표에 포함된 휴강은 회차가 없으므로 로그북 과제 검증·배정 대상에서 제외한다.
begin;
do $patch$
declare prior text; revised text;
begin
 prior:=pg_get_functiondef('academy_private.book_practice_plan(jsonb,uuid,integer)'::regprocedure);
 revised:=replace(prior,'if k not between 1 and 7 then continue;end if;',
   $new$if l ? 'pause' or k is null or k not between 1 and 7 then continue;end if;$new$);
 if prior=revised then raise exception 'book_practice_plan_changed';end if;
 execute revised;
end $patch$;
commit;
