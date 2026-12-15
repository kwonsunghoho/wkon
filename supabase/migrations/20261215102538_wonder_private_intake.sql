begin;
set local lock_timeout='3s';

create table wonder_private.intake_invites (
  id uuid primary key default gen_random_uuid(),
  program_id uuid not null references wonder_private.programs(id) on delete cascade,
  starts_at timestamptz not null default now(),
  closes_at timestamptz not null check (closes_at>starts_at)
);
alter table wonder_private.intake_invites enable row level security;
revoke all on wonder_private.intake_invites from public,anon,authenticated;

alter table wonder_private.applications add column intake_invite_id uuid
  references wonder_private.intake_invites(id) on delete set null;
create index wonder_applications_intake_invite on wonder_private.applications(intake_invite_id)
  where intake_invite_id is not null;

create function wonder_private.public_intake_open(g wonder_private.programs)
returns boolean language sql stable set search_path='' as $$
  select coalesce(g.phase='open' and now()>=g.starts_at and now()<g.closes_at,false)
$$;

-- 공개 공고와 공유 링크의 접수 가능 여부를 분리한다.
create or replace function wonder_private.is_open(g wonder_private.programs)
returns boolean language sql stable set search_path='' as $$
  select wonder_private.public_intake_open(g) or (
    g.phase in ('open','closed','reviewing') and exists (
      select 1 from wonder_private.applications a
      join wonder_private.intake_invites i on i.id=a.intake_invite_id and i.program_id=a.program_id
      where a.program_id=g.id and a.member_id=auth.uid()
        and now()>=i.starts_at and now()<i.closes_at
    )
  )
$$;

create or replace function wonder_private.public_program(g wonder_private.programs) returns jsonb
language sql stable set search_path='' as $$
  select jsonb_build_object('id',g.id,'slug',g.slug,'name',g.name,'phase',g.phase,'starts_at',g.starts_at,'closes_at',g.closes_at,
    'open',wonder_private.public_intake_open(g),
    'policy',g.policy - array['rubric','care_course','care_services','reviewers','share_preview']
      - case when wonder_private.has_private_tryout(g) then array['coach','seats'] else array[]::text[] end,
    'classes',coalesce((select jsonb_agg(jsonb_build_object('id',id,'name',name,'capacity',capacity) order by name)
      from wonder_private.groups where program_id=g.id and kind='class' and capacity>0),'[]'))
$$;

create function wonder_private.intake_invite_catalog(requested text,invite uuid)
returns jsonb language sql stable security definer set search_path='' as $$
  select coalesce(jsonb_agg(wonder_private.public_program(g)||jsonb_build_object(
    'name',g.name||' 추가 지원','phase','open','open',true,'starts_at',i.starts_at,'closes_at',i.closes_at
  )),'[]')
  from wonder_private.intake_invites i join wonder_private.programs g on g.id=i.program_id
  where i.id=invite and g.slug=requested and g.phase in ('open','closed','reviewing')
    and now()>=i.starts_at and now()<i.closes_at
$$;

create function public.wonder_invite_catalog(p_slug text,p_invite uuid)
returns jsonb language sql stable security invoker set search_path='' as $$
  select wonder_private.intake_invite_catalog(p_slug,p_invite)
$$;

create function wonder_private.start_intake_invite(p jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  actor uuid:=wonder_private.user_id();
  target uuid:=(p->>'program')::uuid;
  invite uuid:=(p->>'invite')::uuid;
begin
  perform 1 from wonder_private.programs g where g.id=target and g.phase in ('open','closed','reviewing') for share;
  if not found then raise exception '현재 추가 지원을 받을 수 없습니다.'; end if;
  perform 1 from wonder_private.intake_invites i where i.id=invite and i.program_id=target
    and now()>=i.starts_at and now()<i.closes_at for share;
  if not found then raise exception '추가 지원 링크의 접수 기간이 지났거나 주소가 올바르지 않습니다.'; end if;
  insert into wonder_private.applications as a(program_id,member_id,intake_invite_id)
    values(target,actor,invite)
    on conflict(program_id,member_id) do update set intake_invite_id=excluded.intake_invite_id
    where a.version=0 and a.intake_invite_id is distinct from excluded.intake_invite_id;
  return wonder_private.application('start',jsonb_build_object('program',target),actor);
end $$;

revoke all on function wonder_private.public_intake_open(wonder_private.programs),
  wonder_private.intake_invite_catalog(text,uuid),public.wonder_invite_catalog(text,uuid),
  wonder_private.start_intake_invite(jsonb) from public,anon,authenticated;
grant execute on function wonder_private.intake_invite_catalog(text,uuid),public.wonder_invite_catalog(text,uuid) to anon,authenticated;
grant execute on function wonder_private.start_intake_invite(jsonb) to authenticated;

create or replace function public.wonder_api(p_action text,p jsonb default '{}')
returns jsonb language sql security invoker set search_path='' as $$
  select case when p_action='delete_test_application'
    then wonder_private.delete_test_application((p->>'program')::uuid,(p->>'app')::uuid)
    when p_action in ('training_classes','training_class','training_session_save','training_attendance_save')
    then wonder_private.class_training(p_action,p)
    when p_action in ('application_settings','scoring_settings')
    then wonder_private.save_form_settings(p_action,p)
    when p_action='home' then wonder_private.review_home(p)
    when p_action='start_intake_invite' then wonder_private.start_intake_invite(p)
    when p_action='review_totals' then wonder_private.review_totals((p->>'program')::uuid)
    when p_action='review_first_result' then wonder_private.save_video_first_result(p)
    when p_action='review_final_result' then wonder_private.save_interview_final_result(p)
    when p_action='reviewer_remove' then wonder_private.remove_reviewer((p->>'program')::uuid,(p->>'member')::uuid)
    when p_action='applicant_contacts'
    then wonder_private.applicant_contacts((p->>'program')::uuid,array(select jsonb_array_elements_text(p->'apps')::uuid))
    when p_action='applicant_contact' then wonder_private.applicant_contact((p->>'program')::uuid,(p->>'app')::uuid)
    else wonder_private.dispatch(p_action,p)
  end
$$;
notify pgrst,'reload schema';
commit;
