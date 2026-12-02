-- 기존 공유 선택은 해당 기수에만 적용한다. 더 넓은 공유는 녹음별로 따로 선택한다.
alter table challenge_room_data.answers add column shared_beyond_round boolean not null default false;
alter table challenge_room_data.notes add column owner_read_at timestamptz default now();
alter table challenge_room_data.notes alter column owner_read_at drop default;
create index challenge_peer_audio on challenge_room_data.answers(audio_path) where shared_beyond_round;
create index challenge_peer_unread on challenge_room_data.notes(answer_id) where owner_read_at is null;

create function challenge_room_data.clear_peer_scope() returns trigger language plpgsql set search_path='' as $$
begin
  if not new.shared then new.shared_beyond_round:=false; end if;
  return new;
end $$;
create trigger clear_peer_scope before update of shared on challenge_room_data.answers
for each row execute function challenge_room_data.clear_peer_scope();
revoke all on function challenge_room_data.clear_peer_scope() from public,anon,authenticated;

-- 다른 기수에는 이미 공개된 같은 DAY·대본·공통 원본 영상을 연습하는 동일 종목 참여자만 연결한다.
create function challenge_room_data.peer_matches(viewer uuid, source_id uuid, viewer_mission uuid default null)
returns boolean language sql stable set search_path='' as $$
  select exists (
    select from challenge_room_data.missions s
    join public.challenge_rounds sr on sr.id=s.round_id and challenge_room_data.supports_challenge(sr.challenge)
    join challenge_room_data.week_videos sv on sv.round_id=sr.id and sv.week_no=(s.day_no-1)/5+1 and sv.curriculum_copy
    join challenge_room_data.week_videos vv on vv.upload_id=sv.upload_id and vv.week_no=sv.week_no and vv.curriculum_copy
    join public.challenge_rounds vr on vr.id=vv.round_id and vr.challenge=sr.challenge and vr.id<>sr.id
    join challenge_room_data.missions v on v.round_id=vr.id and v.day_no=s.day_no and v.title=s.title and v.body=s.body
    where s.id=source_id and s.opens_at<=now() and v.opens_at<=now() and (viewer_mission is null or v.id=viewer_mission)
      and challenge_room_data.eligible(viewer,vr.id)
  )
$$;
revoke all on function challenge_room_data.peer_matches(uuid,uuid,uuid) from public,anon,authenticated;

create function public.challenge_peer_audio_read(p_path text)
returns boolean language sql stable security definer set search_path='' as $$
  select exists (
    select from challenge_room_data.answers a join challenge_room_data.missions m on m.id=a.mission_id
    where a.shared and a.shared_beyond_round and a.audio_path=p_path and challenge_room_data.eligible(a.member_id,m.round_id)
      and challenge_room_data.peer_matches(auth.uid(),m.id)
  )
$$;
revoke all on function public.challenge_peer_audio_read(text) from public,anon;
grant execute on function public.challenge_peer_audio_read(text) to authenticated;
create policy challenge_room_peer_audio on storage.objects for select to authenticated
using (bucket_id='challenge-room-audio' and public.challenge_peer_audio_read(name));

create function public.challenge_peer_room(p_action text,p_data jsonb default '{}') returns jsonb
language plpgsql security definer set search_path='' as $$
declare
  actor uuid:=auth.uid();
  target uuid:=(p_data->>'id')::uuid;
  mission challenge_room_data.missions%rowtype;
  answer challenge_room_data.answers%rowtype;
  note challenge_room_data.notes%rowtype;
  scope text:=p_data->>'scope';
  body_text text:=btrim(p_data->>'body');
  req uuid:=(p_data->>'request_id')::uuid;
  mine boolean;
begin
  if actor is null or not exists(select from public.members where id=actor and agreed_at is not null) then
    raise exception 'challenge_peer:forbidden' using errcode='42501';
  end if;
  select m.* into mission from challenge_room_data.missions m join public.challenge_rounds r on r.id=m.round_id
    where m.id=(p_data->>'mission')::uuid and m.opens_at<=now() and challenge_room_data.supports_challenge(r.challenge);
  if mission.id is null then raise exception 'challenge_peer:not_found'; end if;
  if p_action in ('scope','comment') then
    select a.* into answer from challenge_room_data.answers a where a.id=target for update;
  else
    select a.* into answer from challenge_room_data.answers a where a.member_id=actor and a.mission_id=mission.id;
  end if;
  mine:=coalesce(answer.member_id=actor and answer.mission_id=mission.id,false);
  if not challenge_room_data.eligible(actor,mission.round_id) and not (mine and
    (p_action in ('state','read') or (p_action='scope' and scope='private'))) then
    raise exception 'challenge_peer:forbidden' using errcode='42501';
  end if;
  if p_action='state' then
    return jsonb_build_object('scope',case when answer.shared_beyond_round then 'peers' when answer.shared then 'round' else 'private' end,
      'inbox',coalesce((select jsonb_agg(to_jsonb(item) order by item.latest desc) from (
        select m.id as mission_id,m.day_no,count(*) as unread,max(n.created_at) as latest
        from challenge_room_data.answers a join challenge_room_data.notes n on n.answer_id=a.id
        join challenge_room_data.missions m on m.id=a.mission_id join public.challenge_rounds r on r.id=m.round_id
        where a.member_id=actor and n.owner_read_at is null and r.challenge=(select current_round.challenge from public.challenge_rounds current_round where current_round.id=mission.round_id) and m.opens_at<=now()
        group by m.id,m.day_no) item),'[]'::jsonb));
  elsif p_action='scope' then
    if not mine or scope is null or scope not in ('private','round','peers') or (scope='peers' and answer.audio_path is null) then
      raise exception 'challenge_peer:invalid_scope'; end if;
    update challenge_room_data.answers set shared=(scope<>'private'),shared_beyond_round=(scope='peers') where id=answer.id;
    return jsonb_build_object('scope',scope);
  elsif p_action='read' then
    if not mine or jsonb_typeof(p_data->'notes') is distinct from 'array' then raise exception 'challenge_peer:invalid_input'; end if;
    update challenge_room_data.notes set owner_read_at=now() where answer_id=answer.id and owner_read_at is null
      and id in (select value::uuid from jsonb_array_elements_text(p_data->'notes'));
    return '{"ok":true}'::jsonb;
  elsif p_action='others' then
    return coalesce((select jsonb_agg(to_jsonb(item)-'count_notes' order by item.count_notes,item.created_at desc,item.id) from (
      select a.id,a.audio_path,a.created_at, true as shared, r.round, coalesce(nullif(btrim(p.nickname),''),'참가자') as author_label,
        (select count(*) from challenge_room_data.notes n where n.answer_id=a.id) as count_notes,
        '[]'::jsonb as comments
      from challenge_room_data.answers a join challenge_room_data.missions m on m.id=a.mission_id
      join public.challenge_rounds r on r.id=m.round_id left join monc_community.profiles p on p.user_id=a.member_id
      where a.member_id<>actor and a.shared and a.shared_beyond_round and a.audio_path is not null
        and challenge_room_data.eligible(a.member_id,m.round_id) and challenge_room_data.peer_matches(actor,m.id,mission.id)
        and not exists(select from challenge_room_data.notes n where n.answer_id=a.id and n.member_id=actor)
      order by count_notes,a.created_at desc,a.id limit 12) item),'[]'::jsonb);
  elsif p_action='comment' then
    if answer.id is null or answer.member_id=actor or answer.shared is not true or answer.shared_beyond_round is not true
      or answer.audio_path is null or not challenge_room_data.peer_matches(actor,answer.mission_id,mission.id)
      or not exists(select from challenge_room_data.missions s where s.id=answer.mission_id and challenge_room_data.eligible(answer.member_id,s.round_id))
      then raise exception 'challenge_peer:forbidden' using errcode='42501'; end if;
    if req is null or coalesce(length(body_text),0) not between 1 and 180 then raise exception 'challenge_peer:invalid_input'; end if;
    insert into challenge_room_data.notes(answer_id,member_id,request_id,body) values(answer.id,actor,req,body_text)
      on conflict(answer_id,member_id) do nothing;
    select * into note from challenge_room_data.notes where answer_id=answer.id and member_id=actor;
    if note.request_id<>req or note.body<>body_text then raise exception 'challenge_peer:already_commented' using errcode='23505'; end if;
    return jsonb_build_object('id',note.id);
  end if;
  raise exception 'challenge_peer:invalid_input';
end $$;
revoke all on function public.challenge_peer_room(text,jsonb) from public,anon;
grant execute on function public.challenge_peer_room(text,jsonb) to authenticated;
