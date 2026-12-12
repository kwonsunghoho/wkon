begin;
set local lock_timeout = '3s';

-- 지원자 명단을 내려받는 관리자에게만 현재 제출본의 연락처를 일괄 제공한다.
create function wonder_private.applicant_contacts(target_program uuid,requested uuid[])
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare
  actor uuid:=wonder_private.user_id();
begin
  if not public.is_admin() then
    raise exception '관리자만 지원자 연락처를 내려받을 수 있습니다.' using errcode='42501';
  end if;
  return (
    select coalesce(jsonb_object_agg(a.id::text,nullif(btrim(v.answers->>'phone'),'')),'{}'::jsonb)
    from wonder_private.applications a
    join wonder_private.versions v on v.app_id=a.id and v.version=a.version
    where a.program_id=target_program and a.id=any(requested) and a.version>0
  );
end $$;

revoke all on function wonder_private.applicant_contacts(uuid,uuid[]) from public,anon,authenticated;
grant execute on function wonder_private.applicant_contacts(uuid,uuid[]) to authenticated;

create or replace function public.wonder_api(p_action text,p jsonb default '{}')
returns jsonb language sql security invoker set search_path='' as $$
  select case when p_action='delete_test_application'
    then wonder_private.delete_test_application((p->>'program')::uuid,(p->>'app')::uuid)
    when p_action in ('training_classes','training_class','training_session_save','training_attendance_save')
    then wonder_private.class_training(p_action,p)
    when p_action in ('application_settings','scoring_settings')
    then wonder_private.save_form_settings(p_action,p)
    when p_action='home' then wonder_private.review_home(p)
    when p_action='review_totals' then wonder_private.review_totals((p->>'program')::uuid)
    when p_action='review_first_result' then wonder_private.save_video_first_result(p)
    when p_action='reviewer_remove' then wonder_private.remove_reviewer((p->>'program')::uuid,(p->>'member')::uuid)
    when p_action='applicant_contacts'
    then wonder_private.applicant_contacts((p->>'program')::uuid,array(select jsonb_array_elements_text(p->'apps')::uuid))
    when p_action='applicant_contact' then wonder_private.applicant_contact((p->>'program')::uuid,(p->>'app')::uuid)
    else wonder_private.dispatch(p_action,p)
  end
$$;
commit;
