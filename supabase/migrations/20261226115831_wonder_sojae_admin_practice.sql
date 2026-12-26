-- 정규 기수 목록은 유지하고, 작성 및 코치 호출에는 활성 관리자 본인의 테스트반 수강 기록도 허용한다.
create or replace view wonder_private.sojae_students with (security_invoker=true) as
  select a.id,a.program_id,a.member_id,e.display_name,a.class_id
  from wonder_private.applications a
  join wonder_private.programs g on g.id=a.program_id
  join academy_private.enrollments e on e.id=a.enrollment_id and e.member_id=a.member_id
  join wonder_private.groups c on c.id=a.class_id and c.program_id=a.program_id and c.kind='class' and c.course_id=e.course_id
  join public.members m on m.id=a.member_id and m.agreed_at is not null
  where (g.slug='wonder-qa-missions' and g.phase='draft' and m.role='admin' and e.status='active')
    or (g.slug<>'wonder-qa-missions' and e.status in ('active','completed')
        and exists(select 1 from wonder_private.sojae_programs real_program where real_program.id=g.id));

-- 테스트 기록은 다른 관리자에게도 공개하지 않는다. 학생 아카이브와 실시간 알림이 같은 검사를 사용한다.
create or replace function wonder_private.sojae_can_read(app uuid) returns boolean
language sql stable security definer set search_path='' as $$
  select exists (
    select 1 from wonder_private.sojae_students s
    join wonder_private.programs g on g.id=s.program_id
    where s.id=app
      and exists(select 1 from public.members m where m.id=auth.uid() and m.agreed_at is not null)
      and (s.member_id=auth.uid() or (g.slug<>'wonder-qa-missions' and (
        (select public.is_admin()) or exists (
          select 1 from wonder_private.sojae_teachers t where t.class_id=s.class_id and t.member_id=auth.uid()
        )
      )))
  );
$$;
