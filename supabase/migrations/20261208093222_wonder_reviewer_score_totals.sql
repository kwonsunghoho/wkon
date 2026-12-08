begin;
set local lock_timeout = '3s';

create function wonder_private.can_see_video_totals(target uuid,viewer uuid)
returns boolean language sql stable set search_path='' as $$
  select exists(
    select 1 from wonder_private.programs g
    where g.id=target and g.policy->'joint_video_review'='true'::jsonb
      and (public.is_admin() or exists(
        select 1 from wonder_private.reviewers r where r.program_id=g.id and r.member_id=viewer
      ))
  )
$$;

create function wonder_private.review_home(p jsonb)
returns jsonb language sql stable security definer set search_path='' as $$
  select jsonb_set(src.home,'{desks}',coalesce((
    select jsonb_agg(d.desk||jsonb_build_object(
      'joint_video_review',wonder_private.can_see_video_totals((d.desk->>'id')::uuid,auth.uid())
    ) order by d.position)
    from jsonb_array_elements(src.home->'desks') with ordinality as d(desk,position)
  ),'[]'))
  from (select wonder_private.dispatch('home',p) home) src
$$;

-- 관리자 집계와 동일한 완료 점수를 사용하고, 심사용 번호·이름·합계만 반환한다.
create function wonder_private.review_totals(target uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare
  viewer uuid:=wonder_private.user_id();
  adm boolean:=public.is_admin();
begin
  if not wonder_private.can_see_video_totals(target,viewer) then
    raise exception '합산 점수를 조회할 권한이 없습니다.' using errcode='42501';
  end if;
  return (
    select coalesce(jsonb_agg(jsonb_build_object(
      'id',r.id,'number',r.number,'name',r.name,'assigned',r.assigned,'reviewed',r.reviewed,
      'video_total',r.video_total,'video_maximum',r.video_maximum
    ) order by r.number),'[]')
    from jsonb_to_recordset(wonder_private.roster(target)) as r(
      id uuid,number bigint,name text,version integer,entry_pay text,assigned integer,reviewed integer,
      video_total numeric,video_maximum bigint
    )
    where r.version>0 and r.entry_pay='confirmed'
      and (adm or exists(
        select 1 from wonder_private.assignments a where a.app_id=r.id and a.member_id=viewer
      ))
  );
end $$;

revoke all on function wonder_private.can_see_video_totals(uuid,uuid),
  wonder_private.review_home(jsonb),wonder_private.review_totals(uuid) from public,anon,authenticated;
grant execute on function wonder_private.review_home(jsonb),wonder_private.review_totals(uuid) to authenticated;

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
    else wonder_private.dispatch(p_action,p)
  end
$$;
commit;
