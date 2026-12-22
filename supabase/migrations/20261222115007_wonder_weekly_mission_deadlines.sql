begin;
set local lock_timeout='3s';
-- 1기는 반별 출석부의 실제 수업 순서가 기준이다. 수강권 종료일과 주간 미션 마감일은 독립이다.
create function wonder_private.weekly_window(gid uuid, n integer, total integer)
returns table(opens_at timestamptz, due_at timestamptz)
language sql stable set search_path='' as $$
  with schedule as (
    select array_agg(s.starts_at order by s.starts_at) as dates
    from wonder_private.class_sessions s where s.group_id=gid and not s.cancelled
  )
  select dates[n], ((case when n=total then (dates[n] at time zone 'Asia/Seoul')::date+7
                     else (dates[n+1] at time zone 'Asia/Seoul')::date end)::timestamp
                     at time zone 'Asia/Seoul') - interval '1 microsecond'
  from schedule where n between 1 and total and cardinality(dates)=total
$$;
revoke all on function wonder_private.weekly_window(uuid,integer,integer) from public,anon,authenticated,service_role;

-- 기존 리포트 한 건만 집계한다. 다른 기수의 마감일·기존 예외 인정·수강료 조건을 보존한다.
do $migration$
declare r record; def text;
begin
 for r in select * from (values
 ('progress(wonder_private.applications,wonder_private.programs)',
   $a$nullif(g.policy->'report_deadlines'->>(i-1),'')::timestamptz deadline,$a$,
   $b$case when g.slug='wonder-1' then (select due_at from wonder_private.weekly_window(a.class_id,i,(g.policy->>'weeks')::int))
            else nullif(g.policy->'report_deadlines'->>(i-1),'')::timestamptz end deadline,
      case when g.slug='wonder-1' then (select opens_at from wonder_private.weekly_window(a.class_id,i,(g.policy->>'weeks')::int)) end report_opens_at,$b$),
 ('progress(wonder_private.applications,wonder_private.programs)',
   $a$and reports=week_count and tasks_done=tasks_total$a$,
   $b$and (g.slug<>'wonder-1' or (attendance_total=week_count and now()>(select due_at from wonder_private.weekly_window(a.class_id,week_count::int,week_count::int))))
      and reports=week_count and tasks_done=tasks_total$b$),
 ('training_records(text,jsonb,uuid)',
   $a$v:=p->'report';$a$,
   $b$if g.slug='wonder-1' then
      if not exists(select 1 from wonder_private.weekly_window(a.class_id,w,(g.policy->>'weeks')::int) win where win.opens_at<=now()) then
        raise exception '해당 주차 수업이 시작된 뒤 주간 미션을 제출해 주세요.';
      end if;
      if exists(select 1 from wonder_private.weeks r cross join wonder_private.weekly_window(a.class_id,w,(g.policy->>'weeks')::int) win
        where r.app_id=a.id and r.week=w and r.report_at is not null and now()>win.due_at) then
        raise exception '마감이 지난 주간 미션은 다시 제출할 수 없습니다.';
      end if;
    end if;
    v:=p->'report';$b$),
 ('training_records(text,jsonb,uuid)', $a$주간 리포트 네 문항$a$, $b$주간 미션 네 문항$b$)
 ) as patch(signature,needle,replacement)
 loop
   def:=pg_get_functiondef(('wonder_private.'||r.signature)::regprocedure);
   if cardinality(string_to_array(def,r.needle))<>2 then raise exception '주간 미션 원본 확인 필요 %',r.signature; end if;
   execute replace(def,r.needle,r.replacement);
 end loop;
end $migration$;
commit;
