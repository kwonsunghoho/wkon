-- 소재 발굴 테스트의 저장 키만 별도로 둔다. 반, 수강, 일일 과제는 생성하지 않는다.
-- 기존 소재가 생겼다면 경로 전환 전에 보존 방법부터 확인한다.
do $guard$
begin
  if exists (
    select 1 from wonder_private.applications a join wonder_private.programs g on g.id=a.program_id
    where g.slug='wonder-qa-missions' and (
      exists(select 1 from public.experience_cards c where c.wonder_app_id=a.id)
      or exists(select 1 from wonder_private.sojae_analysis x where x.app_id=a.id)
      or exists(select 1 from wonder_private.sojae_ai_jobs j where j.app_id=a.id)
    )
  ) then raise exception '이전 관리자 소재 기록 확인 필요'; end if;
end $guard$;

insert into wonder_private.programs(slug,name,phase,policy)
values ('wonder-qa-sojae','관리자 소재 발굴 테스트','draft','{"course":"sojae-preview"}');

-- 수강자와 동일한 소재 저장·코칭 함수를 사용하되, 테스트 기록은 관리자 본인에게만 연다.
create or replace view wonder_private.sojae_students with (security_invoker=true) as
  select a.id,a.program_id,a.member_id,e.display_name,a.class_id
  from wonder_private.applications a
  join wonder_private.sojae_programs g on g.id=a.program_id
  join academy_private.enrollments e on e.id=a.enrollment_id and e.member_id=a.member_id
  join wonder_private.groups c on c.id=a.class_id and c.program_id=a.program_id and c.kind='class' and c.course_id=e.course_id
  join public.members m on m.id=a.member_id and m.agreed_at is not null
  where e.status in ('active','completed') and g.slug not in ('wonder-qa-missions','wonder-qa-sojae')
  union all
  select a.id,a.program_id,a.member_id,coalesce(nullif(trim(m.name),''),'관리자'),a.class_id
  from wonder_private.applications a
  join wonder_private.programs g on g.id=a.program_id
  join public.members m on m.id=a.member_id and m.agreed_at is not null and m.role='admin'
  where g.slug='wonder-qa-sojae' and g.phase='draft' and a.class_id is null and a.enrollment_id is null;

create or replace function wonder_private.sojae_can_read(app uuid) returns boolean
language sql stable security definer set search_path='' as $$
  select exists (
    select 1 from wonder_private.sojae_students s
    where s.id=app
      and exists(select 1 from public.members m where m.id=auth.uid() and m.agreed_at is not null)
      and (s.member_id=auth.uid() or (s.class_id is not null and (
        (select public.is_admin()) or exists (
          select 1 from wonder_private.sojae_teachers t where t.class_id=s.class_id and t.member_id=auth.uid()
        )
      )))
  );
$$;

-- 기존 공개 함수 안에서 로그인·동의를 검사한 다음 본인 전용 소재 키를 발급한다.
do $patch$
declare
  f text:=pg_get_functiondef('wonder_private.sojae_dispatch(text,jsonb)'::regprocedure);
  marker text:=$m$if p_action='boot' then$m$;
begin
  if cardinality(string_to_array(f,marker))<>2 then raise exception '소재 발굴 진입 함수 확인 필요'; end if;
  execute replace(f,marker,$new$if p_action='practice' then
    if adm is not true or not exists(select 1 from public.members where id=u and role='admin' and agreed_at is not null for share)
      then raise exception '관리자만 소재 발굴을 테스트할 수 있습니다.' using errcode='42501'; end if;
    select g.id into strict program from wonder_private.programs g
      where g.slug='wonder-qa-sojae' and g.phase='draft';
    insert into wonder_private.applications(program_id,member_id) values(program,u)
      on conflict(program_id,member_id) do nothing;
    select s.id into strict app from wonder_private.sojae_students s
      where s.program_id=program and s.member_id=u;
    return jsonb_build_object('app',app);
  end if;

  $new$||marker);
  -- 모집·반 관리·내 지원 목록에 테스트용 저장 키를 표시하지 않는다.
  f:=pg_get_functiondef('wonder_private.dispatch(text,jsonb)'::regprocedure);
  marker:=$m$where slug<>'wonder-qa-missions') g$m$;
  if cardinality(string_to_array(f,marker))<>4 then raise exception '기수 목록 확인 필요'; end if;
  execute replace(f,marker,$new$where slug not in ('wonder-qa-missions','wonder-qa-sojae')) g$new$);
end $patch$;
