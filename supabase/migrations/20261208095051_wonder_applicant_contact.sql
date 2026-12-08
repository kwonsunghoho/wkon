begin;
set local lock_timeout = '3s';

-- 심사위원 조회와 분리해 관리자에게 해당 지원서의 제출 연락처만 제공한다.
create function wonder_private.applicant_contact(target_program uuid,target_app uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare
  u uuid:=wonder_private.user_id();
  phone text;
begin
  if not public.is_admin() then raise exception '관리자만 지원서 연락처를 조회할 수 있습니다.' using errcode='42501'; end if;
  select nullif(trim(v.answers->>'phone'),'') into phone
  from wonder_private.applications a
  join wonder_private.versions v on v.app_id=a.id and v.version=a.version
  where a.program_id=target_program and a.id=target_app and a.version>0;
  return jsonb_build_object('phone',phone);
end $$;

revoke all on function wonder_private.applicant_contact(uuid,uuid) from public,anon,authenticated;
grant execute on function wonder_private.applicant_contact(uuid,uuid) to authenticated;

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
    when p_action='applicant_contact' then wonder_private.applicant_contact((p->>'program')::uuid,(p->>'app')::uuid)
    else wonder_private.dispatch(p_action,p)
  end
$$;
commit;
