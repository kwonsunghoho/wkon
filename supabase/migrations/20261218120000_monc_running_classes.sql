-- 진행 중인 반은 원래 개강일과 시간표를 보존하고 마감된 일일 과제는 생성하지 않는다.
begin;
do $patch$
declare f text; prior text;
begin
 prior:=pg_get_functiondef('academy_private.build_term(jsonb,uuid,boolean)'::regprocedure);
 f:=replace(prior,$old$d<today or d+tm<=now() at time zone 'Asia/Seoul'$old$,$new$d<date '2026-01-01'$new$);
 if f=prior then raise exception 'start_guard';end if;
 prior:=f;
 f:=replace(f,$old$return (case when kind='regular' and skip is null then$old$,
 $new$if skip is null and (d-7)+tm+span<=now() at time zone 'Asia/Seoul' then raise exception 'class_finished';end if;
 return (case when kind='regular' and skip is null then$new$);
 if f=prior then raise exception 'end_guard';end if;
 execute f;
 prior:=pg_get_functiondef('academy_private.book_practice_plan(jsonb,uuid,integer)'::regprocedure);
 f:=replace(prior,'selected:=array_append(selected,k);','');
 if f=prior then raise exception 'week_selection';end if;
 prior:=f;
 f:=replace(f,'if extract(isodow from d)>5 then continue;end if;',
 $new$if d<(now() at time zone 'Asia/Seoul')::date or extract(isodow from d)>5 then continue;end if;
    if not k=any(selected) then selected:=array_append(selected,k);end if;$new$);
 if f=prior then raise exception 'past_tasks';end if;
 execute f;
end $patch$;
commit;
