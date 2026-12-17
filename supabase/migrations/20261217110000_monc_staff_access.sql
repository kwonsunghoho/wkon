-- 몬크 계정 기준 사전 검증. 공개 RPC를 교체하지 않고 기존 권한과 나란히 검사한다.
-- 실제 직원, 수강생, 이전 명부 데이터를 여기서 추가하지 않는다.
begin;
create schema monc_access;
revoke all on schema monc_access from public, anon, authenticated, service_role;

-- 직원과 회원의 조합을 고정한다. 같은 직원 번호에 다른 로그인을 연결해도 권한은 넘어가지 않는다.
create table monc_access.grants (
  id uuid primary key default gen_random_uuid(),
  staff_id uuid not null references operations_private.staff(id) on delete cascade,
  member_id uuid not null references public.members(id) on delete cascade,
  capability text not null check (capability in (
    'assign_all','assign_one','mvp','finance','personnel','plan_class','teach',
    'consult','register','card','transfer','refund'
  )),
  target_staff_id uuid references operations_private.staff(id) on delete cascade,
  target_member_id uuid references public.members(id) on delete cascade,
  granted_at timestamptz not null default now(),
  expires_at timestamptz,
  revoked_at timestamptz,
  trained_at timestamptz,
  trained_by uuid references operations_private.staff(id),
  check ((target_staff_id is not null) = (capability='assign_one')),
  check ((target_member_id is not null) = (capability='assign_one')),
  check (target_staff_id <> staff_id),
  check (expires_at > granted_at),
  check ((trained_at is null) = (trained_by is null)),
  check (trained_by <> staff_id)
);
create index monc_access_by_member on monc_access.grants(member_id,staff_id,capability)
  where revoked_at is null;
alter table monc_access.grants enable row level security;
revoke all on monc_access.grants from public, anon, authenticated, service_role;

-- 로그인 주체를 인자로 받지 않는다. 권한이 없으면 기본 거절한다.
create view monc_access.active_staff as
  select s.id, s.member_id, s.work, s.schedule
    from operations_private.staff s join public.members m on m.id=s.member_id
   where s.active and m.archived_at is null and m.agreed_at is not null;
revoke all on monc_access.active_staff from public, anon, authenticated, service_role;

create function monc_access.allowed(action text, target uuid default null)
returns boolean language sql stable security invoker set search_path='' as $$
  select exists(
    select 1 from monc_access.active_staff a
    left join monc_access.active_staff b on b.id=target
    where a.member_id=auth.uid() and case
      when action='schedule' then a.schedule and target is null
      when action='work' then a.work and target is null
      when action='assign' then a.work and b.work and (
        a.id=b.id or exists(
          select 1 from monc_access.grants g
          where g.staff_id=a.id and g.member_id=a.member_id
            and g.revoked_at is null and g.granted_at<=now() and (g.expires_at is null or g.expires_at>now())
            and (g.capability='assign_all' or
              (g.capability='assign_one' and g.target_staff_id=b.id and g.target_member_id=b.member_id))
        ))
      when action in ('mvp','finance','personnel','plan_class','teach','consult','register','card','transfer','refund')
        and target is null then exists(
          select 1 from monc_access.grants g
          where g.staff_id=a.id and g.member_id=a.member_id and g.capability=action
            and g.revoked_at is null and g.granted_at<=now() and (g.expires_at is null or g.expires_at>now())
            and (action not in ('consult','card','transfer','refund') or g.trained_at<=now())
        )
      else false
    end
  )
$$;

-- 일반반 담당 강사에게만 해당 수강 기록을 허용한다. 기존 혜택과 홈페이지 관리자 여부는 무관하다.
create function monc_access.can_review(p_course uuid, p_enrollment uuid)
returns boolean language sql stable security invoker set search_path='' as $$
  select monc_access.allowed('teach') and exists (
    select 1 from academy_private.staff t
    join academy_private.enrollments e on e.course_id=t.course_id
    join public.members m on m.id=e.member_id
    where t.member_id=auth.uid() and t.course_id=p_course and e.id=p_enrollment
      and m.archived_at is null and m.agreed_at is not null and e.status='active'
      and (now() at time zone 'Asia/Seoul')::date between e.starts_on and e.ends_on
  )
$$;

-- 확인한 반·회원·기간으로만 등록한다. 동일 요청은 기존 번호를 반환하며 상태나 기간을 덮어쓰지 않는다.
create function monc_access.enroll(p_course uuid, p_member uuid, p_start date, p_end date)
returns uuid language plpgsql security invoker set search_path='' as $$
declare
  student_name text;
  enrollment uuid;
begin
  if not monc_access.allowed('register') then
    raise exception 'registration_denied' using errcode='42501';
  end if;
  if p_start is null or p_end is null or p_start>p_end or not isfinite(p_start) or not isfinite(p_end) then
    raise exception 'invalid_period' using errcode='22023';
  end if;
  select nullif(trim(m.name),'') into student_name from public.members m
   where m.id=p_member and m.archived_at is null and m.agreed_at is not null for share;
  if student_name is null then raise exception 'member_unavailable' using errcode='22023'; end if;
  insert into academy_private.enrollments(course_id,member_id,display_name,starts_on,ends_on)
  values(p_course,p_member,student_name,p_start,p_end)
  on conflict (course_id,member_id,starts_on) where member_id is not null do nothing
  returning id into enrollment;
  if enrollment is null then
    select id into enrollment from academy_private.enrollments
     where course_id=p_course and member_id=p_member and starts_on=p_start
       and ends_on=p_end and status='active' for share;
    if enrollment is null then raise exception 'existing_enrollment_conflict' using errcode='23505'; end if;
  end if;
  return enrollment;
end
$$;
revoke all on all functions in schema monc_access from public, anon, authenticated, service_role;
commit;
