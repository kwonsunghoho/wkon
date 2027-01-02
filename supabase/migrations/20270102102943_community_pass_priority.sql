-- 본인이 선택한 유효 배지를 우선하고, 나머지는 공통 순서로 정렬한다. 토론·실무 통합 배지는 기존 키를 유지한다.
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
    array_position(array['최종면접','임원면접','영상면접','토론면접'],c.pass_stage)
 );
$$;
revoke all on function monc_community.pass_badges(uuid) from public,anon,authenticated;
