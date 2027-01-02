-- 원더몬크 출석부가 원본이다. 일정 행과 수업 권한을 별도로 만들지 않는다.
begin;
set local lock_timeout = '3s';

create or replace function operations_private.wonder_calendar(first_day date,last_day date)
returns jsonb language sql stable security invoker set search_path='' as $$
 with me as (
   select member_id,public.is_admin() as admin
   from monc_access.active_staff where member_id=auth.uid() and schedule
 ), lessons as (
   select c.id,g.id as class_id,p.id as program_id,
     c.starts_at at time zone 'Asia/Seoul' as starts,
     p.name||' · '||g.name as title,
     substring(c.title from '[0-9]+[ ]*(?:주차|회차)') as period,
     teachers.ids,me.admin or teachers.mine as can_open
   from wonder_private.class_sessions c
   join wonder_private.groups g on g.id=c.group_id and g.kind='class'
   join wonder_private.programs p on p.id=g.program_id
   cross join me
   cross join lateral (
     select coalesce(array_agg(distinct s.id order by s.id),'{}'::uuid[]) as ids,
       coalesce(bool_or(t.member_id=me.member_id),false) as mine
     from wonder_private.class_teachers t
     join monc_access.active_staff s on s.member_id=t.member_id and s.schedule
     where t.group_id=g.id
   ) teachers
   where not c.cancelled and p.phase<>'draft' and p.slug !~ '^wonder-(qa-|attendance-verification$)'
     and c.starts_at >= (first_day::timestamp at time zone 'Asia/Seoul')
     and c.starts_at < ((last_day+1)::timestamp at time zone 'Asia/Seoul')
 )
 select coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
   'id',id,'title',title,'period',period,'category','수업','staff_ids',ids,
   'date',starts::date,'start_time',starts::time,'end_time',(starts+interval '2 hours')::time,
   'program',case when can_open then program_id end,'group',case when can_open then class_id end
 )) order by starts,id),'[]'::jsonb) from lessons
$$;
revoke all on function operations_private.wonder_calendar(date,date) from public,anon,authenticated,service_role;

-- 기존 조회 권한과 기간 검사를 통과한 요청에만 추가한다. 상담 예약과 일반 일정은 유지한다.
do $calendar$
declare
 f text:=replace(pg_get_functiondef('operations_private.dispatch(text,jsonb)'::regprocedure),chr(13),'');
 part text; anchor text:='return jsonb_build_object(';
begin
 part:=substring(f from 'elsif a=''schedule_list'' then.*?return jsonb_build_object\(');
 if part is null or strpos(part,'date_range')=0 or strpos(part,'elsif a=''schedule_series''')<>0
 then raise exception '일정 조회 함수 확인 필요'; end if;
 if strpos(f,'operations_private.wonder_calendar(')=0 then
  execute replace(f,part,replace(part,anchor,$new$return jsonb_build_object(
   'wonder_sessions',case when p->'wonder_sessions'='true'::jsonb
     then operations_private.wonder_calendar((p->>'start')::date,(p->>'end')::date) else '[]'::jsonb end,
   $new$));
 end if;
end $calendar$;
commit;
