-- 재학생 자격은 유지하고, 반 배정이 필요한 명단에서만 정규 8주 수료자를 제외한다.
-- 기존 학생카드의 직접 배정은 동일한 등록 권한이 있는 관리자에게만 남긴다.
do $migration$
declare
 f text := pg_get_functiondef('academy_private.student_center()'::regprocedure);
 anchor text := $old$'unplaced',coalesce((select jsonb_agg(jsonb_build_object('member',a.id,'name',a.name,'tail',a.tail,'until',a.valid_until)
    order by a.name,a.id) from approved a where not exists(select 1 from available e where e.member_id=a.id)),'[]')$old$;
begin
 if strpos(f,anchor)=0 then raise exception 'student_center unplaced query changed'; end if;
 f := replace(f,anchor,$new$'unplaced',coalesce((select jsonb_agg(r.item order by r.name,r.id) from classless r where not r.completed),'[]'),
  'reassignable',case when reg and monc_access.management() is true and public.is_admin()
    then coalesce((select jsonb_agg(r.item order by r.name,r.id) from classless r where r.completed),'[]')
    else '[]'::jsonb end$new$);
 anchor := $old$select jsonb_build_object('today',today,'register',reg,$old$;
 if strpos(f,anchor)=0 then raise exception 'student_center result changed'; end if;
 execute replace(f,anchor,$new$, classless as materialized (
   select a.id,a.name,jsonb_build_object('member',a.id,'name',a.name,'tail',a.tail,'until',a.valid_until) item,
    (exists (
      select 1 from academy_private.enrollments e join academy_private.terms t on t.course_id=e.course_id
      where e.member_id=a.id and e.status='completed' and t.track='regular' and t.sessions=8
    ) or exists (
      select 1 from academy_private.legacy_regular_completions l
      where l.member_id=a.id and l.sessions=8 and l.revoked_at is null
    )) completed
   from approved a where not exists(select 1 from available e where e.member_id=a.id)
 )
 $new$||anchor);
end $migration$;
