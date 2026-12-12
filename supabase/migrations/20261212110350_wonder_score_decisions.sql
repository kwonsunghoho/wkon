begin;
set local lock_timeout = '3s';

create function wonder_private.can_decide_video_results(target uuid,viewer uuid)
returns boolean language sql stable set search_path='' as $$
  select public.is_admin() and exists (
    select 1 from wonder_private.reviewers r join wonder_private.programs g on g.id=r.program_id
    where r.program_id=target and r.member_id=viewer and r.display_name='마스터 관리자'
      and g.policy->'joint_video_review'='true'::jsonb
  )
$$;

-- 합산 화면에서는 비공개 결과만 저장한다. 기존 발표 및 예약은 1차 결과 화면에서 관리한다.
create function wonder_private.save_video_first_result(p jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  actor uuid:=wonder_private.user_id();
  target uuid:=(p->>'program')::uuid;
  requested text:=p->>'value';
  a wonder_private.applications;
begin
  if not public.is_admin() then raise exception '마스터 관리자만 1차 결과를 저장할 수 있습니다.' using errcode='42501'; end if;
  perform 1 from wonder_private.programs where id=target for update;
  if not wonder_private.can_decide_video_results(target,actor) then
    raise exception '마스터 관리자만 1차 결과를 저장할 수 있습니다.' using errcode='42501';
  end if;
  if requested is null or requested not in ('passed','failed') then raise exception '합격 또는 불합격을 선택해 주세요.'; end if;
  select * into strict a from wonder_private.applications
    where id=(p->>'app')::uuid and program_id=target and version>0 and entry_pay='confirmed' for update;
  if a.first_at is not null then raise exception '발표 또는 예약된 결과는 1차 결과 화면에서 수정해 주세요.'; end if;
  if a.first_result is distinct from p->>'previous' then raise exception '결과가 변경됐습니다. 새로고침 후 확인해 주세요.' using errcode='40001'; end if;
  perform wonder_private.decision('decide',jsonb_build_object('app',a.id,'stage','first','value',requested),actor);
  return jsonb_build_object('first_result',requested);
end $$;

revoke all on function wonder_private.can_decide_video_results(uuid,uuid),
  wonder_private.save_video_first_result(jsonb) from public,anon,authenticated;
grant execute on function wonder_private.save_video_first_result(jsonb) to authenticated;

create or replace function wonder_private.review_home(p jsonb)
returns jsonb language sql stable security definer set search_path='' as $$
  select jsonb_set(src.home,'{desks}',coalesce((
    select jsonb_agg(d.desk||jsonb_build_object(
      'joint_video_review',wonder_private.can_see_video_totals((d.desk->>'id')::uuid,auth.uid()),
      'can_decide_video_results',wonder_private.can_decide_video_results((d.desk->>'id')::uuid,auth.uid())
    ) order by d.position)
    from jsonb_array_elements(src.home->'desks') with ordinality as d(desk,position)
  ),'[]'))
  from (select wonder_private.dispatch('home',p) home) src
$$;

create or replace function wonder_private.review_totals(target uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare
  viewer uuid:=wonder_private.user_id();
  adm boolean:=public.is_admin();
  can_decide boolean:=wonder_private.can_decide_video_results(target,viewer);
begin
  if not wonder_private.can_see_video_totals(target,viewer) then
    raise exception '합산 점수를 조회할 권한이 없습니다.' using errcode='42501';
  end if;
  return (
    select coalesce(jsonb_agg(jsonb_build_object(
      'id',r.id,'number',r.number,'submission_order',r.submission_order,'name',r.name,'assigned',r.assigned,'reviewed',r.reviewed,
      'video_total',r.video_total,'video_maximum',r.video_maximum,'video_extra',r.video_extra,'video_held',r.video_held
     ) || case when can_decide then jsonb_build_object('first_result',r.first_result,'first_at',r.first_at)
      else '{}'::jsonb end order by r.submission_order),'[]')
    from jsonb_to_recordset(wonder_private.roster(target)) as r(
      id uuid,number bigint,submission_order bigint,name text,version integer,entry_pay text,assigned integer,reviewed integer,
      video_total numeric,video_maximum bigint,video_extra integer,video_held integer,first_result text,first_at timestamptz
    )
    where r.version>0 and r.entry_pay='confirmed'
      and (adm or exists(
        select 1 from wonder_private.assignments a where a.app_id=r.id and a.member_id=viewer
      ))
  );
end $$;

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
    when p_action='applicant_contact' then wonder_private.applicant_contact((p->>'program')::uuid,(p->>'app')::uuid)
    else wonder_private.dispatch(p_action,p)
  end
$$;
commit;
