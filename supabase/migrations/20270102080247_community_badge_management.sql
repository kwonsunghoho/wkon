-- 직접 부여는 신청과 증빙을 만들지 않는다. 승인 원문과 배지의 변경 이력은 별개로 보존한다.
alter table monc_community.certificates
 alter column request_id drop not null,
 add column revision integer not null default 0,
 add constraint direct_requires_pass check (request_id is not null or
  (pass_stage is not null and char_length(trim(airline)) between 1 and 40 and recruit_year between 2000 and 2100));

create or replace function monc_community.pass_badges(p_user uuid) returns text[]
language sql stable security invoker set search_path='' as $$
 select array(
  select distinct c.pass_stage from monc_community.certificates c
  where c.user_id=p_user and c.active and c.pass_stage is not null
    and (c.request_id is null or exists(select from monc_community.proof_requests r
         where r.id=c.request_id and r.user_id=c.user_id and r.status='approved'))
    and exists(select from monc_community.profiles p where p.user_id=c.user_id and not p.blocked)
  order by c.pass_stage
 );
$$;
revoke all on function monc_community.pass_badges(uuid) from public,anon,authenticated;

create function monc_community.badge_desk(act text, d jsonb) returns jsonb
language plpgsql security invoker set search_path='' as $$
declare
 u uuid:=monc_community.actor(); pid uuid:=nullif(d->>'profile_id','')::uuid;
 cid uuid:=nullif(d->>'id','')::uuid;
 q text:=left(trim(coalesce(d->>'q','')),100);
 air text:=trim(coalesce(d->>'airline','')); yr integer:=nullif(d->>'year','')::integer;
 stage_name text:=coalesce(d->>'pass_stage',''); reason text:=trim(coalesce(d->>'note',''));
 skip_rows integer:=greatest(0,least(coalesce((d->>'offset')::integer,0),100000));
 who monc_community.profiles%rowtype; prev monc_community.certificates%rowtype;
 items jsonb; snapshot jsonb; old_value jsonb;
begin
 if not monc_community.admin(u) then raise exception 'community:forbidden' using errcode='42501'; end if;
 if act='badge-pending' then
  select coalesce(jsonb_agg(to_jsonb(t)),'[]') into items from (
   select r.id,r.airline,r.recruit_year,r.stage,r.asset_id,r.status,r.note,r.created_at,r.reviewed_at,
    p.nickname,p.id profile_id,m.name member_name,a.mime,a.state asset_state,a.expires_at
   from monc_community.proof_requests r join monc_community.profiles p on p.user_id=r.user_id
   join public.members m on m.id=r.user_id join monc_community.assets a on a.id=r.asset_id
   where r.status='pending' and (q='' or strpos(lower(p.nickname||' '||coalesce(m.name,'')),lower(q))>0)
    and strpos(lower(r.airline),lower(air))>0 and strpos(replace(r.stage,' ',''),stage_name)>0
   order by r.created_at,r.id limit 31 offset skip_rows)t;
 elsif act='badge-holders' then
  select coalesce(jsonb_agg(to_jsonb(t)),'[]') into items from (
   select p.id profile_id,p.nickname,m.name member_name,p.blocked,c.id,c.airline,c.recruit_year,
          c.pass_stage,c.revision,c.verified_at,c.request_id is null as manual
   from monc_community.certificates c join monc_community.profiles p on p.user_id=c.user_id
   join public.members m on m.id=p.user_id
   where c.active and c.pass_stage is not null and (q='' or strpos(lower(p.nickname||' '||coalesce(m.name,'')),lower(q))>0)
    and strpos(lower(c.airline),lower(air))>0 and (stage_name='' or c.pass_stage=stage_name)
   order by p.nickname,p.id,c.verified_at desc,c.id limit 31 offset skip_rows)t;
 elsif act='badge-history' then
  -- 신청 원문과 승인 당시 전형은 변경한 뒤에도 그대로 조회한다.
  with events as (
   select r.id::text,r.user_id,r.status action,r.airline,r.recruit_year,r.stage as original_stage,
          a.details->>'pass_stage' as pass_stage,null::jsonb previous,r.note,r.reviewed_at as occurred,
          coalesce(a.actor_id,r.reviewed_by) actor_id, true as application
   from monc_community.proof_requests r left join monc_community.audit a
    on a.action='ops:proof-decide' and a.target_id=r.id
   where r.status<>'pending'
   union all
   select a.id::text,c.user_id,substr(a.action,5),coalesce(a.details->>'airline',c.airline),
          coalesce((a.details->>'year')::integer,c.recruit_year),c.stage,coalesce(a.details->>'pass_stage',c.pass_stage),
          a.details->'previous',a.details->>'note',a.created_at,a.actor_id,false
   from monc_community.audit a join monc_community.certificates c on c.id=a.target_id
   where a.action in ('ops:badge-grant','ops:badge-edit','ops:badge-revoke','ops:certificate-revoke')
  )
  select coalesce(jsonb_agg(to_jsonb(t)),'[]') into items from (
   select e.id,p.nickname,m.name member_name,e.action,e.airline,e.recruit_year,e.original_stage,
          e.pass_stage,e.previous,e.note,e.occurred,e.application,staff.name actor,req.asset_id,req.stage,req.status,req.created_at,req.reviewed_at,
          asset.state asset_state,asset.expires_at
   from events e join monc_community.profiles p on p.user_id=e.user_id
   join public.members m on m.id=e.user_id left join public.members staff on staff.id=e.actor_id
   left join monc_community.proof_requests req on e.application and req.id::text=e.id
   left join monc_community.assets asset on asset.id=req.asset_id
   where (q='' or strpos(lower(p.nickname||' '||coalesce(m.name,'')),lower(q))>0)
    and (strpos(lower(e.airline),lower(air))>0 or strpos(lower(e.previous->>'airline'),lower(air))>0)
    and (stage_name='' or coalesce(e.pass_stage,replace(e.original_stage,' ','')) like stage_name||'%' or e.previous->>'pass_stage'=stage_name)
    and (coalesce(d->>'status','')='' or e.action=d->>'status')
   order by e.occurred desc,e.id limit 31 offset skip_rows)t;
 elsif act in ('badge-grant','badge-edit','badge-revoke') then
  if char_length(reason) not between 2 and 500 then raise exception 'community:reason_required'; end if;
  select * into who from monc_community.profiles where id=pid for update;
  if not found or (who.blocked and act<>'badge-revoke') then raise exception 'community:badge_unavailable'; end if;
  if act<>'badge-grant' then
   select * into prev from monc_community.certificates
    where id=cid and user_id=who.user_id and active and pass_stage is not null for update;
   if not found or prev.revision is distinct from (d->>'revision')::integer
    then raise exception 'community:badge_stale'; end if;
   old_value:=jsonb_build_object('pass_stage',prev.pass_stage,'airline',prev.airline,'year',prev.recruit_year);
  else
   cid:=null;
  end if;
  if act='badge-revoke' then
   update monc_community.certificates set active=false,revision=revision+1 where id=cid;
   snapshot:=old_value;
  else
   if stage_name not in ('영상면접','임원면접','토론면접') or char_length(air) not between 1 and 40
      or yr is null or yr not between 2000 and 2100 then raise exception 'community:badge_invalid'; end if;
   snapshot:=jsonb_build_object('pass_stage',stage_name,'airline',air,'year',yr);
   if snapshot=old_value then raise exception 'community:badge_unchanged'; end if;
   if exists(select from monc_community.certificates c where c.user_id=who.user_id and c.active
    and c.id is distinct from cid and c.pass_stage=stage_name and c.recruit_year=yr
    and lower(replace(c.airline,' ',''))=lower(replace(air,' ','')))
    then raise exception 'community:badge_duplicate'; end if;
   if act='badge-grant' then
    insert into monc_community.certificates(user_id,airline,recruit_year,stage,pass_stage)
     values(who.user_id,air,yr,stage_name||' 합격',stage_name) returning id into cid;
   else
    update monc_community.certificates set airline=air,recruit_year=yr,pass_stage=stage_name,
     stage=stage_name||' 합격',revision=revision+1 where id=cid;
   end if;
  end if;
  insert into monc_community.audit(actor_id,action,target_id,details)
   values(u,'ops:'||act,cid,snapshot||jsonb_build_object('note',reason,'previous',old_value,
    'label',who.nickname||' · '||(snapshot->>'airline')||' '||(snapshot->>'pass_stage')||' 합격'));
  return jsonb_build_object('ok',true);
 else raise exception 'community:bad_action';
 end if;
 return jsonb_build_object('ok',true,'items',items);
end $$;
revoke all on function monc_community.badge_desk(text,jsonb) from public,anon,authenticated;

-- 기존 로그인·동의·운영 권한 검사 뒤에서만 실행한다. 처음 신청할 때 닉네임만 만들고 기존 프로필은 덮어쓰지 않는다.
do $patch$
declare src text; needle text;
begin
 src:=pg_get_functiondef('public.community_operator(text,jsonb)'::regprocedure);
 needle:=$o$if p_action='overview' then$o$;
 if array_length(string_to_array(src,needle),1) is distinct from 2 then raise exception 'community_operator mismatch'; end if;
 execute replace(src,needle,$n$if left(p_action,6)='badge-' then
  return monc_community.badge_desk(p_action,p_data);
 elsif p_action='overview' then$n$);
 src:=pg_get_functiondef('public.community_member(text,jsonb)'::regprocedure);
 needle:=$o$elsif p_action='profile-save' then$o$;
 if array_length(string_to_array(src,needle),1) is distinct from 2 then raise exception 'community_member mismatch'; end if;
 execute replace(src,needle,$n$elsif p_action='proof-profile' then
    insert into monc_community.profiles(user_id,nickname) values(u,trim(p_data->>'nickname'))
     on conflict(user_id) do nothing;
    if exists(select from monc_community.profiles where user_id=u and blocked) then raise exception 'community:blocked'; end if;
    return jsonb_build_object('ok',true,'item',monc_community.profile(u,u));
  elsif p_action='profile-save' then$n$);
end $patch$;
