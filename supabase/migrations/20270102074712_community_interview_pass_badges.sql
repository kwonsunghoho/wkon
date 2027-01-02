-- 면접 진출 기록과 운영자가 증빙으로 확인한 합격 전형을 구분한다.
alter table monc_community.certificates add column pass_stage text
  check (pass_stage in ('영상면접','임원면접','토론면접'));

-- 기존 읽기 함수의 권한으로만 조회한다. 게시글·댓글에 원본, 계정 ID, 심사 메모를 노출하지 않는다.
create function monc_community.pass_badges(p_user uuid) returns text[]
language sql stable security invoker set search_path='' as $badge$
  select array(
    select distinct c.pass_stage
    from monc_community.certificates c
    join monc_community.proof_requests r on r.id=c.request_id and r.user_id=c.user_id
    where c.user_id=p_user and c.active and c.pass_stage is not null and r.status='approved'
      and exists(select 1 from monc_community.profiles p where p.user_id=c.user_id and not p.blocked)
    order by c.pass_stage
  );
$badge$;
revoke all on function monc_community.pass_badges(uuid) from public,anon,authenticated;

-- 변경할 지점이 하나씩 있는 버전에만 적용하고 기존 권한과 필터를 유지한다.
do $patch$
declare spec record; src text; prev regprocedure;
begin
 for spec in select * from (values
  ('public.community_admin(text,jsonb)'::regprocedure,$old$user_id,request_id,airline,recruit_year,stage$old$,$new$user_id,request_id,airline,recruit_year,stage,pass_stage$new$),
  ('public.community_admin(text,jsonb)'::regprocedure,$old$pr.user_id,pr.id,pr.airline,pr.recruit_year,pr.stage$old$,$new$pr.user_id,pr.id,pr.airline,pr.recruit_year,pr.stage,
        nullif(p_data->>'pass_stage','')$new$),
  ('public.community_admin(text,jsonb)'::regprocedure,$old$if p_data->>'decision'='approve' then$old$,$new$if p_data->>'decision'='approve' then
      if nullif(p_data->>'pass_stage','') is not null and
        (p_data->>'pass_stage' not in ('영상면접','임원면접','토론면접') or
         p_data->'checks' is distinct from '[true,true,true]'::jsonb)
      then raise exception 'community:checks_required'; end if;$new$),
  ('public.community_admin(text,jsonb)'::regprocedure,$old$pr.user_id,'proof','면접 진출 경험이 확인됐어요',pr.id$old$,$new$pr.user_id,'proof',case when nullif(p_data->>'pass_stage','') is not null
          then (p_data->>'pass_stage')||' 합격이 인증됐어요' else '면접 진출 경험이 확인됐어요' end,pr.id$new$),
  ('public.community_operator(text,jsonb)'::regprocedure,$old$r.stage,r.asset_id,r.status,r.note,r.created_at,r.reviewed_at,$old$,$new$r.stage,r.asset_id,r.status,r.note,r.created_at,r.reviewed_at,
    (select c.pass_stage from monc_community.certificates c where c.request_id=r.id and c.active) pass_stage,$new$),
  ('public.community_operator(text,jsonb)'::regprocedure,$old$'stage',c.stage)) from monc_community.certificates$old$,$new$'stage',c.stage,'pass_stage',c.pass_stage)) from monc_community.certificates$new$),
  ('public.community_operator(text,jsonb)'::regprocedure,$old$'previous_status',prior$old$,$new$'previous_status',prior,'pass_stage',case when p_action='proof-decide' and p_data->>'decision'='approve' then nullif(p_data->>'pass_stage','') end$new$),
  ('monc_community.profile(uuid,uuid)'::regprocedure,$old$'nickname',p.nickname,'goals'$old$,$new$'nickname',p.nickname,'pass_badges',monc_community.pass_badges(p.user_id),'goals'$new$),
  ('monc_community.profile(uuid,uuid)'::regprocedure,$old$'stage',c.stage,'verified_at'$old$,$new$'stage',c.stage,'pass_stage',c.pass_stage,'verified_at'$new$),
  ('public.community_read(text,jsonb)'::regprocedure,$old$excerpt,p.nickname,p.airline$old$,$new$excerpt,p.nickname,monc_community.pass_badges(p.user_id) as pass_badges,p.airline$new$),
  ('public.community_read(text,jsonb)'::regprocedure,$old$'nickname',p.nickname,'airline'$old$,$new$'nickname',p.nickname,'pass_badges',monc_community.pass_badges(p.user_id),'airline'$new$),
  ('public.community_read(text,jsonb)'::regprocedure,$old$'nickname',c.nickname,'parent_id'$old$,$new$'nickname',c.nickname,'pass_badges',case when c.status='published' then monc_community.pass_badges(c.user_id) else '{}'::text[] end,'parent_id'$new$),
  ('public.community_experience_read(jsonb)'::regprocedure,$old$as excerpt,p.nickname,p.created_at,$old$,$new$as excerpt,p.nickname,p.created_at,monc_community.pass_badges(p.user_id) as pass_badges,$new$)
 ) as replacements(fn, needle, replacement)
 order by 1
 loop
   if prev is distinct from spec.fn then
     if prev is not null then execute src; end if;
     prev:=spec.fn;
     src:=replace(pg_get_functiondef(spec.fn),chr(13),'');
   end if;
   if array_length(string_to_array(src,spec.needle),1) is distinct from 2 then
     raise exception '인증 기준 함수 확인 필요 %',spec.fn;
   end if;
   src:=replace(src,spec.needle,spec.replacement);
 end loop;
 execute src;
end $patch$;
