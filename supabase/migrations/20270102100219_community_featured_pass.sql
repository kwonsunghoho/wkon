-- 공개용 배지 목록은 대표 전형을 맨 앞에 둔다. 보유하지 않은 전형은 반환하지 않는다.
alter table monc_community.profiles add column featured_pass text
  check (featured_pass in ('최종면접','영상면접','임원면접','토론면접'));

create or replace function monc_community.pass_badges(p_user uuid) returns text[]
language sql stable security invoker set search_path='' as $$
 select array(
  select c.pass_stage from monc_community.certificates c
  join monc_community.profiles p on p.user_id=c.user_id and not p.blocked
  where c.user_id=p_user and c.active and c.pass_stage is not null
    and (c.request_id is null or exists(select from monc_community.proof_requests r
         where r.id=c.request_id and r.user_id=c.user_id and r.status='approved'))
  group by c.pass_stage,p.featured_pass
  order by (c.pass_stage=p.featured_pass) desc nulls last,
    array_position(array['최종면접','영상면접','임원면접','토론면접'],c.pass_stage)
 );
$$;
revoke all on function monc_community.pass_badges(uuid) from public,anon,authenticated;

-- 신청이나 인증을 건드리지 않고 기존 회원 함수에서 로그인한 본인만 선택한다.
do $patch$
declare src text:=pg_get_functiondef('public.community_member(text,jsonb)'::regprocedure);
 needle text:=$old$elsif p_action='profile-save' then$old$;
begin
 if array_length(string_to_array(src,needle),1) is distinct from 2 then raise exception 'community_member mismatch'; end if;
 execute replace(src,needle,$new$elsif p_action='featured-pass' then
    if target is not null or p_data ? 'profile_id' or p_data ? 'user_id' then
      raise exception 'community:forbidden' using errcode='42501';
    end if;
    perform 1 from monc_community.profiles where user_id=u and not blocked for update;
    if not found or not coalesce((p_data->>'stage')=any(monc_community.pass_badges(u)),false) then
      raise exception 'community:badge_unavailable';
    end if;
    update monc_community.profiles set featured_pass=p_data->>'stage',updated_at=now() where user_id=u;
    return jsonb_build_object('ok',true,'item',monc_community.profile(u,u));
  elsif p_action='profile-save' then$new$);
end $patch$;
