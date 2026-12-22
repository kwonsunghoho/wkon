begin;
set local lock_timeout='3s';
-- 한 주 휴강해도 교육 주수는 유지한다. 날짜는 한국 시간의 기수 주차 첫날이다.
alter table wonder_private.groups add column break_start date;
create function wonder_private.lesson_day(actual_day date, pause_day date) returns date
language sql immutable set search_path='' as $f$
 select case when pause_day is null or actual_day<pause_day then actual_day
             when actual_day>=pause_day+7 then actual_day-7 end
$f$;
create function wonder_private.extra_days(gid uuid) returns integer
language sql stable set search_path='' as $f$
 select case when exists(select 1 from wonder_private.groups where program_id=gid and kind='class' and break_start is not null) then 7 else 0 end
$f$;
revoke all on function wonder_private.lesson_day(date,date),wonder_private.extra_days(uuid) from public,anon,authenticated,service_role;

-- 기존 함수의 권한, 출결 및 환급 조건을 유지하고 주차 계산 부분만 교체한다.
do $migration$
declare r record; def text;
begin
 for r in select * from (values
 ('class_training(text,jsonb)', $a$'current_session',s.id,$a$, $b$'break_start',gr.break_start,'current_session',s.id,$b$,1),
 ('class_training(text,jsonb)', $a$or schedule_date>=training_start+7*$a$,
   $b$or wonder_private.lesson_day(schedule_date,gr.break_start) is null
      or wonder_private.lesson_day(schedule_date,gr.break_start)>=training_start+7*$b$,1),
 ('progress(wonder_private.applications,wonder_private.programs)', $a$1+((s.starts_at at time zone 'Asia/Seoul')::date-$a$,
   $b$1+(wonder_private.lesson_day((s.starts_at at time zone 'Asia/Seoul')::date,gr.break_start)-$b$,1),
 ('progress(wonder_private.applications,wonder_private.programs)', $a$+7*week_count::int-1$a$, $b$+7*week_count::int-1+wonder_private.extra_days(g.id)$b$,1),
 ('progress(wonder_private.applications,wonder_private.programs)', $a$ + 7*i - 1 then 1$a$,
   $b$ + 7*i - 1 + case when (g.policy->>'training_start')::date+7*(i-1)>=(select x.break_start from wonder_private.groups x where x.id=a.class_id) then 7 else 0 end then 1$b$,2),
 ('guard_weekly_attendance()', $a$(s.starts_at at time zone 'Asia/Seoul')::date$a$,
   $b$wonder_private.lesson_day((s.starts_at at time zone 'Asia/Seoul')::date,gr.break_start)$b$,2),
 ('log_api(text,jsonb)', $a$(cs.starts_at at time zone 'Asia/Seoul')::date-(pg.policy$a$,
   $b$wonder_private.lesson_day((cs.starts_at at time zone 'Asia/Seoul')::date,(select x.break_start from wonder_private.groups x where x.id=cs.group_id))-(pg.policy$b$,2),
 ('training_records(text,jsonb,uuid)', $a$+7*(g.policy->>'weeks')::int-1 then$a$,
   $b$+7*(g.policy->>'weeks')::int-1+wonder_private.extra_days(g.id) then$b$,1),
 ('expired_records(uuid,boolean,text,uuid)', $a$+7*(g.policy->>'weeks')::int)::timestamp$a$,
   $b$+7*(g.policy->>'weeks')::int+wonder_private.extra_days(g.id))::timestamp$b$,1),
 ('decision(text,jsonb,uuid)', $a$last_day:=dt+7*(g.policy->>'weeks')::int-1;$a$,
   $b$last_day:=dt+7*(g.policy->>'weeks')::int-1+wonder_private.extra_days(g.id);$b$,1),
 ('decision(text,jsonb,uuid)', $a$dt,dt+((g.policy->>'weeks')::int*7-1),$a$, $b$dt,last_day,$b$,1),
 ('training(text,jsonb,uuid)', $a$'mission_start',first_day,$a$,
   $b$'mission_start',first_day,'break_start',(select x.break_start from wonder_private.applications z join wonder_private.groups x on x.id=z.class_id where z.id=(p->>'app')::uuid),$b$,1),
 ('week_plan(text,jsonb)', $a$between first_day and first_day+span*7-1$a$,
   $b$between first_day and first_day+span*7-1+case when grp.break_start is null then 0 else 7 end$b$,1),
 ('week_plan(text,jsonb)', $a$grp.course_id,first_day,span,items$a$, $b$grp.course_id,first_day,span,grp.break_start,items$b$,1),
 ('week_plan(text,jsonb)', $a$'start',first_day,'weeks',span,$a$, $b$'start',first_day,'weeks',span,'break_start',grp.break_start,$b$,1),
 ('week_plan(text,jsonb)', $a$or planned>=first_day+span*7$a$,
   $b$or wonder_private.lesson_day(planned,grp.break_start) is null or wonder_private.lesson_day(planned,grp.break_start)>=first_day+span*7$b$,1)
 ) as patch(signature,needle,replacement,n)
 loop
   def:=pg_get_functiondef(('wonder_private.'||r.signature)::regprocedure);
   if cardinality(string_to_array(def,r.needle))<>r.n+1 then raise exception '원본 확인 필요: % %',r.signature,r.needle; end if;
   execute replace(def,r.needle,r.replacement);
 end loop;
end $migration$;
commit;
