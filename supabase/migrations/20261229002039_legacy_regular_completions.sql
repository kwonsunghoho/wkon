-- 기존 정규수업 수료 이력을 별도 기록한다. 과거 수강·결제·과제를 복제하지 않는다.
create table academy_private.legacy_regular_completions (
  member_id uuid primary key references public.members(id) on delete cascade,
  sessions integer not null default 8 check (sessions = 8),
  completed_on date,
  recorded_at timestamptz not null default now(),
  verification_source text not null check (verification_source = 'owner_confirmed_legacy'),
  revoked_at timestamptz
);
alter table academy_private.legacy_regular_completions enable row level security;
revoke all on table academy_private.legacy_regular_completions from public, anon, authenticated;
comment on table academy_private.legacy_regular_completions is
  '운영자 확인 기존 정규 8주 수료 이력. 실제 수료일 미확인은 NULL; 등록 시각과 구별한다. 수강, 출석, 결제, 매출 기록 아님.';
comment on column academy_private.legacy_regular_completions.completed_on is
  '증빙된 실제 수료일만 기록한다. 미확인일은 NULL.';

create or replace function monc_community.monstudy_access(p_user uuid, p_kind text)
returns text
language sql
stable security definer
set search_path to ''
as $function$
  select case
    when p_kind is null then null
    when p_user is null then 'login'
    when not exists (
      select 1 from public.members m
      join public.academy_students s on s.phone_norm=public.monc_norm_phone(m.phone)
      where m.id=p_user and m.verified_at is not null and m.archived_at is null and m.agreed_at is not null
        and (s.member_id is null or s.member_id=m.id) and s.status='approved'
        and s.valid_until >= (now() at time zone 'Asia/Seoul')::date
    ) then 'student'
    when p_kind='mock' and not (
      exists (
        select 1 from academy_private.enrollments e
        join academy_private.terms t on t.course_id=e.course_id
        where e.member_id=p_user and e.status='completed' and t.track='regular' and t.sessions=8
      ) or exists (
        select 1 from academy_private.legacy_regular_completions l
        where l.member_id=p_user and l.sessions=8 and l.revoked_at is null
      )
    ) then 'completion'
    else 'ok' end
$function$;
revoke all on function monc_community.monstudy_access(uuid,text) from public, anon, authenticated;
