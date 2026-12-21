-- 기존 서버 판정과 24시간 집계는 유지하며 회원 동선 세 가지를 추가한다.
create or replace function public.report_operation(p_kind text,p_scope uuid,p_stage text) returns void
language plpgsql security definer set search_path='' as $$
declare u uuid:=monc_community.actor(auth.uid());
begin
  if p_kind is null or p_kind not in ('answer','post','comment','note','community','pdf','playback','payment_return','challenge_schedule')
    or p_stage is null or p_stage not in ('compress','video','attachment','save','open','ok') or p_scope is null
    then raise exception 'invalid_operation'; end if;
  if p_stage='ok' then
    update monc_community.operation_alerts set recovered_at=now()
      where actor_id=u and kind=p_kind and scope_id=p_scope and recovered_at is null;
    return;
  end if;
  perform pg_advisory_xact_lock(hashtextextended('operation:'||u::text,0));
  delete from monc_community.operation_alerts where failed_at<now()-interval '24 hours';
  if (select count(*) from monc_community.operation_alerts where actor_id=u)>=100
    and not exists(select 1 from monc_community.operation_alerts where actor_id=u and kind=p_kind and scope_id=p_scope)
    then return; end if;
  insert into monc_community.operation_alerts(actor_id,kind,scope_id,stage) values(u,p_kind,p_scope,p_stage)
    on conflict(actor_id,kind,scope_id) do update set stage=excluded.stage,failed_at=now(),recovered_at=null;
end $$;
revoke all on function public.report_operation(text,uuid,text) from public,anon;
grant execute on function public.report_operation(text,uuid,text) to authenticated;

-- 비회원도 보는 네 가지 메뉴의 최신 시각만 반환한다. 원래 조회 함수의 공개 필터를 그대로 사용한다.
create function public.community_badge_times() returns jsonb
language sql stable security invoker set search_path='' as $$
  with latest as materialized (
    select topic, case when topic='knowhow' then
      public.community_experience_read('{"kind":"note","sort":"latest","limit":1}'::jsonb)
    else
      public.community_read('posts',jsonb_build_object('topic',topic,'limit',1))
    end as result
    from unnest(array['prep','hair','free','knowhow']) as t(topic)
  )
  select coalesce(jsonb_object_agg(topic,result#>>'{items,0,created_at}') filter(where result->>'ok'='true'),'{}'::jsonb)
    from latest
$$;
revoke all on function public.community_badge_times() from public;
grant execute on function public.community_badge_times() to anon,authenticated;
