-- 녹음 한 건에 회원 한 명당 좋아요 하나만 보관한다.
create table challenge_room_data.recording_likes (
  answer_id uuid not null references challenge_room_data.answers(id) on delete cascade,
  member_id uuid not null references public.members(id) on delete cascade,
  primary key (answer_id, member_id)
);
alter table challenge_room_data.recording_likes enable row level security;
revoke all on challenge_room_data.recording_likes from public,anon,authenticated;

create function challenge_room_data.rank_recordings(viewer uuid, mission uuid)
returns table(id uuid, owner_id uuid, audio_path text, submitted_at timestamptz, round_no integer)
language sql stable set search_path='' as $$
  select a.id,a.member_id,a.audio_path,a.created_at,r.round
  from challenge_room_data.missions v join public.challenge_rounds vr on vr.id=v.round_id
  join public.challenge_rounds r on r.challenge=vr.challenge
  join challenge_room_data.missions m on m.round_id=r.id and m.day_no=v.day_no
  join challenge_room_data.answers a on a.mission_id=m.id
  where v.id=mission and v.opens_at<=now() and a.shared and a.audio_path is not null
    and challenge_room_data.eligible(a.member_id,r.id)
    and (m.id=v.id or (a.shared_beyond_round and challenge_room_data.peer_matches(viewer,m.id,v.id)))
$$;
revoke all on function challenge_room_data.rank_recordings(uuid,uuid) from public,anon,authenticated;

-- 신호에는 개인·기수·미션·득표 정보가 없다. 실제 순위는 각 회원의 공유 범위를 다시 확인한다.
create function public.challenge_recording_topic(topic text) returns boolean
language sql stable security definer set search_path='' as $$
  select exists(select from public.challenge_rounds r
    where topic='recording-likes:'||r.challenge and challenge_room_data.supports_challenge(r.challenge)
      and challenge_room_data.eligible(auth.uid(),r.id))
$$;
revoke all on function public.challenge_recording_topic(text) from public,anon;
grant execute on function public.challenge_recording_topic(text) to authenticated;
create policy challenge_recording_rank_signal on realtime.messages for select to authenticated
using (extension='broadcast' and public.challenge_recording_topic((select realtime.topic())));

create function challenge_room_data.notify_recording_rank() returns trigger
language plpgsql security definer set search_path='' as $$
declare code text;
begin
  if old.audio_path is null or (old.shared,old.shared_beyond_round) is not distinct from
    (new.shared,new.shared_beyond_round) then return new; end if;
  select r.challenge into code from challenge_room_data.missions m
    join public.challenge_rounds r on r.id=m.round_id where m.id=new.mission_id;
  perform realtime.send('{}'::jsonb,'changed','recording-likes:'||code,true);
  return new;
end $$;
revoke all on function challenge_room_data.notify_recording_rank() from public,anon,authenticated;
create trigger challenge_rank_shared after update of shared,shared_beyond_round on challenge_room_data.answers
for each row execute function challenge_room_data.notify_recording_rank();

create function public.challenge_recording_likes(p_mission uuid,p_answer uuid default null,
  p_liked boolean default null,p_cards uuid[] default '{}') returns jsonb
language plpgsql security definer set search_path='' as $$
declare
  actor uuid:=auth.uid();
  code text;
  result jsonb;
begin
  select r.challenge into code from challenge_room_data.missions m join public.challenge_rounds r on r.id=m.round_id
    where m.id=p_mission and m.opens_at<=now() and challenge_room_data.supports_challenge(r.challenge)
      and exists(select from public.members where id=actor and agreed_at is not null)
      and challenge_room_data.eligible(actor,r.id);
  if code is null then raise exception 'recording_like:forbidden' using errcode='42501'; end if;
  if (p_answer is null) <> (p_liked is null) then raise exception 'recording_like:invalid_input'; end if;
  if p_answer is not null then
    perform 1 from challenge_room_data.answers where id=p_answer for update;
    if not exists(select from challenge_room_data.rank_recordings(actor,p_mission) a
      where a.id=p_answer and a.owner_id<>actor) then
      raise exception 'recording_like:forbidden' using errcode='42501';
    end if;
    if p_liked then
      insert into challenge_room_data.recording_likes values(p_answer,actor) on conflict do nothing;
    else
      delete from challenge_room_data.recording_likes where answer_id=p_answer and member_id=actor;
    end if;
    if found then perform realtime.send('{}'::jsonb,'changed','recording-likes:'||code,true); end if;
  end if;
  with visible as materialized (
    select a.*,c.likes,c.liked from challenge_room_data.rank_recordings(actor,p_mission) a
    cross join lateral (select count(*) as likes,coalesce(bool_or(l.member_id=actor),false) as liked
      from challenge_room_data.recording_likes l where l.answer_id=a.id) c
  ), top_ten as (
    select v.*,row_number() over (order by v.likes desc,v.submitted_at,v.id) as position
    from visible v where v.likes>0 order by v.likes desc,v.submitted_at,v.id limit 10
  )
  select jsonb_build_object('top',coalesce((select jsonb_agg(jsonb_build_object(
      'id',t.id,'name',coalesce(nullif(btrim(p.nickname),''),'참가자'),'round',t.round_no,
      'audio_path',t.audio_path,'likes',t.likes,'liked',t.liked,'mine',t.owner_id=actor) order by t.position)
    from top_ten t left join monc_community.profiles p on p.user_id=t.owner_id),'[]'::jsonb),
    'cards',coalesce((select jsonb_object_agg(v.id,jsonb_build_object('likes',v.likes,'liked',v.liked))
      from visible v where v.id=any(p_cards)),'{}'::jsonb)) into result;
  return result;
end $$;
revoke all on function public.challenge_recording_likes(uuid,uuid,boolean,uuid[]) from public,anon;
grant execute on function public.challenge_recording_likes(uuid,uuid,boolean,uuid[]) to authenticated;

-- 댓글을 이미 남긴 녹음도 다시 듣고 좋아요를 누를 수 있다.
create function public.challenge_shared_recordings(p_mission uuid,p_before_time timestamptz default null,p_before_id uuid default null)
returns jsonb language sql stable security definer set search_path='' as $$
  select coalesce(jsonb_agg(to_jsonb(item) order by item.created_at desc,item.id desc),'[]'::jsonb) from (
    select a.id,a.audio_path,a.submitted_at as created_at,a.round_no as round,true as shared,
      coalesce(nullif(btrim(p.nickname),''),'참가자') as author_label,
      exists(select from challenge_room_data.notes n where n.answer_id=a.id and n.member_id=auth.uid()) as commented_by_me
    from challenge_room_data.missions v
    cross join lateral challenge_room_data.rank_recordings(auth.uid(),v.id) a
    join challenge_room_data.answers source on source.id=a.id
    left join monc_community.profiles p on p.user_id=a.owner_id
    where v.id=p_mission and challenge_room_data.eligible(auth.uid(),v.round_id)
      and source.mission_id<>v.id and a.owner_id<>auth.uid()
      and (p_before_time is null or (a.submitted_at,a.id)<(p_before_time,p_before_id))
    order by a.submitted_at desc,a.id desc limit 13
  ) item
$$;
revoke all on function public.challenge_shared_recordings(uuid,timestamptz,uuid) from public,anon;
grant execute on function public.challenge_shared_recordings(uuid,timestamptz,uuid) to authenticated;
