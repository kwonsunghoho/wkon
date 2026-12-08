-- 댄특완 월요일반은 기존 신청·결제 경로에서 일반 날짜 지정 기수로 접수한다.
alter table public.challenge_rounds
  add column weekly_culture boolean not null default false,
  add constraint weekly_culture_calendar check (not weekly_culture or (
    challenge = 'culture' and start_mode = 'scheduled' and program_start is not null
    and extract(isodow from program_start) = 1
    and recruit_start is not null and recruit_start = program_start - 6
    and recruit_end is not null and recruit_end = program_start
  ));

create unique index culture_one_group_per_monday on public.challenge_rounds(program_start)
  where weekly_culture;

create or replace function challenge_room_data.assign_curriculum(p_round uuid,first_day date,expected bigint,automatic boolean)
returns jsonb language plpgsql set search_path='' as $assign$
declare
  cohort public.challenge_rounds%rowtype; assigned challenge_room_data.curriculum_schedules%rowtype;
  version bigint; inserted_count integer;
begin
  select r.* into cohort from public.challenge_rounds r where r.id=p_round for update;
  if not found or challenge_room_data.supports_challenge(cohort.challenge) is not true then raise exception 'challenge_curriculum:not_found'; end if;
  select s.* into assigned from challenge_room_data.curriculum_schedules s where s.round_id=cohort.id;
  if found then
    if not automatic and (assigned.start_date<>first_day or assigned.revision<>expected) then raise exception 'challenge_curriculum:schedule_conflict'; end if;
    return jsonb_build_object('state','scheduled','start_date',assigned.start_date,'revision',assigned.revision,'mission_count',10,'idempotent',true);
  end if;
  select h.revision into version from challenge_room_data.curricula h where h.challenge=cohort.challenge for update;
  version:=coalesce(version,0);
  if not automatic and version<>expected then raise exception 'challenge_curriculum:edit_conflict'; end if;
  if first_day is null or extract(isodow from first_day)<>1 or ((first_day::timestamp at time zone 'Asia/Seoul')<=clock_timestamp()
      and not (automatic and (cohort.weekly_voice or cohort.weekly_culture) and first_day=(clock_timestamp() at time zone 'Asia/Seoul')::date))
    or first_day<cohort.program_start then raise exception 'challenge_curriculum:bad_schedule'; end if;
  if exists(select 1 from challenge_room_data.missions m where m.round_id=cohort.id) or exists(
    select 1 from challenge_room_data.week_videos v left join challenge_room_data.curriculum_sources s
      on s.challenge=cohort.challenge and s.week_no=v.week_no where v.round_id=cohort.id
      and (v.upload_id is null or v.upload_id is distinct from s.upload_id)) then
    if automatic then return null; end if;
    raise exception 'challenge_curriculum:schedule_conflict';
  end if;
  if (select count(*) from challenge_room_data.curriculum_days d where d.challenge=cohort.challenge)<>10
    or (select count(*) from challenge_room_data.curriculum_sources s join challenge_room_data.video_uploads u
      on u.id=s.upload_id and u.status='committed' where s.challenge=cohort.challenge)<>2 then
    if automatic then return null; end if;
    raise exception 'challenge_curriculum:incomplete';
  end if;
  insert into challenge_room_data.week_videos(round_id,week_no,upload_id,curriculum_copy)
    select cohort.id,s.week_no,s.upload_id,true from challenge_room_data.curriculum_sources s where s.challenge=cohort.challenge
    on conflict(round_id,week_no) do nothing;
  with inserted as (
    insert into challenge_room_data.missions(round_id,day_no,release_date,title,body)
    select cohort.id,d.day_no,first_day+(d.day_no-1)::integer+(case when d.day_no>5 then 2 else 0 end),d.title,d.body
    from challenge_room_data.curriculum_days d where d.challenge=cohort.challenge returning id,day_no
  )
  insert into challenge_room_data.mission_chapters(mission_id,start_seconds,end_seconds)
    select i.id,d.start_seconds,d.end_seconds from inserted i join challenge_room_data.curriculum_days d
      on d.challenge=cohort.challenge and d.day_no=i.day_no;
  get diagnostics inserted_count=row_count;
  if inserted_count<>10 then raise exception 'challenge_curriculum:incomplete'; end if;
  insert into challenge_room_data.curriculum_schedules(round_id,start_date,revision) values(cohort.id,first_day,version);
  -- 배정표를 먼저 기록해야 최초 개강일 확정 트리거가 같은 열 개를 다시 만들지 않는다.
  if cohort.program_start is null then update public.challenge_rounds set program_start=first_day where id=cohort.id; end if;
  return jsonb_build_object('state','scheduled','start_date',first_day,'revision',version,'mission_count',10,'idempotent',false);
end
$assign$;

create function challenge_room_data.ensure_culture_week(p_monday date)
returns void language plpgsql set search_path = '' as $$
declare
  today_kst date := (now() at time zone 'Asia/Seoul')::date;
  cohort_id uuid;
  next_round integer;
begin
  if p_monday is null or extract(isodow from p_monday) <> 1
    or p_monday < today_kst or p_monday > today_kst + 13 then
    return;
  end if;
  if exists (select from public.challenge_rounds
    where challenge = 'culture' and program_start = p_monday)
    or (challenge_room_data.curriculum_read('culture', null)->>'ready')::boolean is not true then
    return;
  end if;

  -- 관리자 등록과 동시에 진행되어도 같은 날짜나 기수 번호를 만들지 않는다.
  lock table public.challenge_rounds in share row exclusive mode;
  if exists (select from public.challenge_rounds
    where challenge = 'culture' and program_start = p_monday) then
    return;
  end if;
  select coalesce(max(round), 0) + 1 into next_round
  from public.challenge_rounds where challenge = 'culture';

  insert into public.challenge_rounds(challenge, round, weekly_culture, recruit_start, recruit_end, program_start, start_mode)
    values ('culture', next_round, true, p_monday - 6, p_monday, p_monday, 'scheduled')
    returning id into cohort_id;

  -- 미래 기수는 기존 기수 등록 트리거가 배정하며, 당일 복구는 바로 배정한다.
  if p_monday = today_kst then
    perform challenge_room_data.assign_curriculum(cohort_id, p_monday, null, true);
  end if;
  if not exists (select from challenge_room_data.curriculum_schedules where round_id = cohort_id) then
    raise exception 'culture_week:incomplete';
  end if;
end;
$$;

create function challenge_room_data.prepare_culture_weeks()
returns void language plpgsql set search_path = '' as $$
declare
  monday date := challenge_room_data.first_mission_monday((now() at time zone 'Asia/Seoul')::date);
begin
  perform challenge_room_data.ensure_culture_week(monday);
  perform challenge_room_data.ensure_culture_week(monday + 7);
end;
$$;

revoke all on function challenge_room_data.ensure_culture_week(date),
  challenge_room_data.prepare_culture_weeks() from public, anon, authenticated;

-- 댄특완 학생 제출물과 댓글은 우리 기수에만 공유한다.
create or replace function challenge_room_data.peer_matches(viewer uuid, source_id uuid, viewer_mission uuid default null)
returns boolean language sql stable set search_path='' as $$
  select exists (
    select from challenge_room_data.missions s
    join public.challenge_rounds sr on sr.id=s.round_id and challenge_room_data.supports_challenge(sr.challenge)
    join challenge_room_data.week_videos sv on sv.round_id=sr.id and sv.week_no=(s.day_no-1)/5+1 and sv.curriculum_copy
    join challenge_room_data.week_videos vv on vv.upload_id=sv.upload_id and vv.week_no=sv.week_no and vv.curriculum_copy
    join public.challenge_rounds vr on vr.id=vv.round_id and vr.challenge=sr.challenge and vr.id<>sr.id
    join challenge_room_data.missions v on v.round_id=vr.id and v.day_no=s.day_no and v.title=s.title and v.body=s.body
    where sr.challenge<>'culture' and s.id=source_id and s.opens_at<=now() and v.opens_at<=now() and (viewer_mission is null or v.id=viewer_mission)
      and challenge_room_data.eligible(viewer,vr.id)
  )
$$;

create or replace function challenge_room_data.clear_peer_scope()
returns trigger language plpgsql set search_path = '' as $$
begin
  if not new.shared then
    new.shared_beyond_round := false;
  elsif new.shared_beyond_round and exists (
    select from challenge_room_data.missions m
    join public.challenge_rounds r on r.id = m.round_id
    where m.id = new.mission_id and r.challenge = 'culture'
  ) then
    raise exception 'challenge_peer:invalid_scope';
  end if;
  return new;
end;
$$;

update challenge_room_data.answers a
set shared_beyond_round = false
from challenge_room_data.missions m join public.challenge_rounds r on r.id = m.round_id
where a.mission_id = m.id and r.challenge = 'culture' and a.shared_beyond_round;

-- 공개된 DAY에서 참가자 본인의 승준노트 답변만 가져온다.
create function public.challenge_culture_notebook(p_mission uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
  target_day integer;
begin
  if actor is null or not exists (
    select from public.members where id = actor and agreed_at is not null
  ) then
    raise exception 'culture_notebook:forbidden' using errcode = '42501';
  end if;

  select m.day_no into target_day
  from challenge_room_data.missions m
  join public.challenge_rounds r on r.id = m.round_id
  where m.id = p_mission and r.challenge = 'culture' and m.opens_at <= now()
    and challenge_room_data.eligible(actor, r.id);
  if not found then
    raise exception 'culture_notebook:forbidden' using errcode = '42501';
  end if;

  return (select coalesce(jsonb_agg(jsonb_build_object('title', a.title, 'body', a.content)
    order by a.updated_at desc, a.id), '[]'::jsonb)
    from public.answers a
    where a.member_id = actor and char_length(btrim(a.content)) between 1 and 2000
      and substring(a.title from '(?i)^(?:댄[.]특[.]완|대[.]문[.]각)[[:space:]]*(?:DAY[[:space:]]*)?([0-9]{1,2})(?:[^0-9]|$)')::integer
        = target_day);
end;
$$;

revoke all on function public.challenge_culture_notebook(uuid) from public, anon;
grant execute on function public.challenge_culture_notebook(uuid) to authenticated;

select challenge_room_data.prepare_culture_weeks();
select cron.schedule('challenge-culture-weekly-admissions', '10 * * * *',
  'select challenge_room_data.prepare_culture_weeks()');
