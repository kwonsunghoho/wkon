-- 기존 결제의 기수는 유지하고 신규 결제의 일정 선택만 저장한다.
alter table public.applications add column challenge_starts jsonb not null default '{}',
  add column start_receipt_digest text check (start_receipt_digest ~ '^[0-9a-f]{64}$'),
  add column challenge_paid_at timestamptz;
create unique index applications_start_receipt on public.applications(start_receipt_digest) where start_receipt_digest is not null;
alter table public.challenge_rounds add column admission_capacity integer check (admission_capacity>0);

create function challenge_room_data.has_start_seat(r public.challenge_rounds, except_app uuid)
returns boolean language sql stable set search_path='' as $$
  select r.admission_capacity is null or (select count(*) from public.applications a
    where a.id is distinct from except_app and not coalesce(a.refunded,false)
      and coalesce(a.payment_status,'') not in ('failed','refunded','cancelled','canceled')
      and exists(select from jsonb_array_elements(case when jsonb_typeof(a.challenges)='array' then a.challenges else '[]' end) x
        where x->>'challenge'=r.challenge and x->>'round'=r.round::text)) < r.admission_capacity
$$;

-- 실제 예약된 챕터 날짜를 기준으로 해당 주차의 가능한 기수를 계산한다.
create function challenge_room_data.start_options(code text, booked integer, on_day date, except_app uuid default null)
returns jsonb language sql stable set search_path='' as $$
  with scheduled as materialized (
    select r.id,r.round,r.recruit_start,r.recruit_end,r.weekly_voice,dates.*,
      challenge_room_data.has_start_seat(r,except_app) as has_seat
    from public.challenge_rounds r cross join lateral (
      select min(m.release_date) filter(where m.day_no=1) as starts,
        greatest(min(m.release_date) filter(where m.day_no=1)+13,max(m.release_date)) as ends,
        count(*) filter(where m.release_date<=on_day) as opened
      from challenge_room_data.missions m where m.round_id=r.id and exists(select from challenge_room_data.mission_chapters c join challenge_room_data.week_videos v on v.round_id=r.id and v.week_no=(m.day_no-1)/5+1 where c.mission_id=m.id and (v.upload_id is not null or v.video_id is not null))
    ) dates where r.challenge=code and challenge_room_data.supports_challenge(r.challenge)
      and (code<>'voice' or r.weekly_voice) and dates.starts is not null
  ), current_group as (
    select * from scheduled where starts<=on_day and ends>=on_day order by starts desc,(round=booked) desc,round desc limit 1
  ), next_group as (
    select * from scheduled where starts=on_day+(8-extract(isodow from on_day)::int)
      and (round=booked or ((recruit_start is null or recruit_start<=on_day) and (recruit_end is null or recruit_end>=on_day)))
    order by (round=booked) desc,round desc limit 1
  ), candidates as (
    select 'now' as mode,c.* from current_group c union all select 'monday',n.* from next_group n
  )
  select case when exists(select from current_group where starts<on_day)
    and exists(select from candidates where round=booked) then
    coalesce((select jsonb_agg(jsonb_build_object('id',id,'round',round,'mode',mode,'start',starts,'end',ends,'opened',opened)
      order by starts) from candidates where has_seat),'[]'::jsonb)
    else null end
$$;

create function public.challenge_start_preview(p_rounds jsonb) returns jsonb
language sql stable security definer set search_path='' as $$
  select coalesce(jsonb_object_agg(code,options) filter(where options is not null),'{}'::jsonb) from (
    select code,challenge_room_data.start_options(code,case when length(val)<9 and val ~ '^[0-9]+$' then val::int end,
      (now() at time zone 'Asia/Seoul')::date) options
    from jsonb_each_text(p_rounds) as request(code,val) where challenge_room_data.supports_challenge(code)
  ) s
$$;
revoke all on function public.challenge_start_preview(jsonb) from public;
grant execute on function public.challenge_start_preview(jsonb) to anon,authenticated;

-- 원 결제 기수의 자리는 선택 전에도 보유한다. 제한 기수는 신청과 이동이 같은 행 잠금을 사용한다.
create function challenge_room_data.check_start_seats() returns trigger
language plpgsql security definer set search_path='' as $$
declare r public.challenge_rounds%rowtype;
begin
  if coalesce(new.refunded,false) or coalesce(new.payment_status,'') in ('failed','refunded','cancelled','canceled')
    or jsonb_typeof(new.challenges) is distinct from 'array' then return new; end if;
  for r in select g.* from public.challenge_rounds g where g.admission_capacity is not null
    and exists(select from jsonb_array_elements(new.challenges) x where x->>'challenge'=g.challenge and x->>'round'=g.round::text)
    order by g.id for update loop
    if not challenge_room_data.has_start_seat(r,new.id) then raise exception 'challenge_start:full' using errcode='MC001'; end if;
  end loop;
  return new;
end $$;
create trigger applications_start_seat before insert or update of challenges,paid,payment_status,refunded on public.applications
for each row execute function challenge_room_data.check_start_seats();

create function challenge_room_data.prepare_start_choice() returns trigger
language plpgsql security definer set search_path='' as $$
declare item jsonb; options jsonb; day_kst date; booked integer; pos integer:=0;
begin
  if tg_op='INSERT' then new.challenge_starts:='{}';
  elsif old.challenge_starts<>'{}' or old.paid is true or old.payment_status in ('paid','free','partial_refunded') then return new;
  end if;
  if not (coalesce(new.paid,false) or coalesce(new.payment_status,'') in ('paid','free'))
    or coalesce(new.refunded,false) or new.payment_status in ('cancelled','canceled','refunded','failed')
    or jsonb_typeof(new.challenges) is distinct from 'array' then return new; end if;
  day_kst:=(coalesce(case when current_setting('role',true)='service_role' then coalesce(new.challenge_paid_at,new.voice_paid_at) end,statement_timestamp()) at time zone 'Asia/Seoul')::date;
  for item in select * from jsonb_array_elements(new.challenges) loop
    pos:=pos+1;
    if not challenge_room_data.supports_challenge(item->>'challenge') or (item->>'round') !~ '^[0-9]{1,8}$' then continue; end if;
    booked:=(item->>'round')::int;
    options:=challenge_room_data.start_options(item->>'challenge',booked,day_kst,new.id);
    if jsonb_array_length(options)>0 then
      if not exists(select from jsonb_array_elements(options) o where o->>'round'=booked::text) then
        booked:=(options->0->>'round')::int;
        new.challenges:=jsonb_set(new.challenges,array[(pos-1)::text,'round'],to_jsonb(booked));
      end if;
      new.challenge_starts:=jsonb_set(new.challenge_starts,array[item->>'challenge'],jsonb_build_object('options',options,'booked',booked));
    end if;
  end loop;
  return new;
end $$;
create trigger applications_book_start before insert or update of paid,payment_status on public.applications
for each row execute function challenge_room_data.prepare_start_choice();

-- 부분 환불 원장의 항목을 확인한다. 원장 미기록인 부분 환불은 새 기수 이동을 보류한다.
create function challenge_room_data.start_item_valid(a public.applications,code text)
returns boolean language sql stable set search_path='' as $$
  select not coalesce(a.refunded,false) and (coalesce(a.paid,false) or coalesce(a.payment_status,'') in ('paid','free','partial_refunded'))
    and coalesce(a.payment_status,'') not in ('failed','refunded','cancelled','canceled')
    and (a.payment_status is distinct from 'partial_refunded' or
      (exists(select from public.refunds f where f.application_id=a.id and jsonb_typeof(f.items)='array' and jsonb_array_length(f.items)>0)
       and not exists(select from public.refunds f where f.application_id=a.id and
         (f.items is null or f.items='[]'::jsonb or f.items @> jsonb_build_array(jsonb_build_object('challenge',code))))))
$$;

create function challenge_room_data.other_start_booking(a public.applications,code text,num int) returns boolean
language sql stable set search_path='' as $$
  select exists(select from public.applications other where other.id<>a.id
    and public.monc_app_live(other.refunded,other.payment_status)
    and (other.member_id=a.member_id or public.monc_norm_phone(other.phone)=public.monc_norm_phone(a.phone))
    and exists(select from jsonb_array_elements(case when jsonb_typeof(other.challenges)='array' then other.challenges else '[]' end) item
      where item->>'challenge'=code and item->>'round'=num::text))
$$;

create function challenge_room_data.available_starts(a public.applications,code text)
returns jsonb language sql stable set search_path='' as $$
  select coalesce(jsonb_agg(opt || jsonb_build_object('opened',m.opened,'start',m.starts,'end',m.ends) order by m.starts),'[]'::jsonb)
    from jsonb_array_elements(a.challenge_starts->code->'options') opt
    join public.challenge_rounds r on r.id=(opt->>'id')::uuid and r.challenge=code
    cross join lateral (select min(ms.release_date) filter(where day_no=1) as starts,
      greatest(min(ms.release_date) filter(where day_no=1)+13,max(ms.release_date)) as ends,
      count(*) filter(where opens_at<=now()) as opened from challenge_room_data.missions ms where ms.round_id=r.id and exists(select from challenge_room_data.mission_chapters c join challenge_room_data.week_videos v on v.round_id=r.id and v.week_no=(ms.day_no-1)/5+1 where c.mission_id=ms.id and (v.upload_id is not null or v.video_id is not null))) m
    where m.starts is not null and (r.round=(a.challenge_starts->code->>'booked')::int
      or (m.ends>=(now() at time zone 'Asia/Seoul')::date and challenge_room_data.has_start_seat(r,a.id)))
      and not challenge_room_data.other_start_booking(a,code,r.round)
$$;

create function public.challenge_start_choice(p_application uuid default null,p_challenge text default null,p_round uuid default null,p_receipt text default null,p_payment_id text default null,p_expected_start date default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid(); a public.applications%rowtype; pick jsonb; entry jsonb; receipt_hash text;
begin
  if p_receipt is not null and p_receipt ~ '^[0-9a-f]{64}$' then
    receipt_hash:=encode(sha256(convert_to(p_receipt,'UTF8')),'hex');
  elsif p_receipt is not null or actor is null or not exists(select from public.members where id=actor and agreed_at is not null) then
    raise exception 'challenge_start:forbidden' using errcode='42501';
  end if;
  if p_application is null and p_challenge is null and p_round is null then
    return coalesce((select jsonb_agg(jsonb_build_object('application',a1.id,'challenge',e.key,'selected',e.value->'selected',
      'options',case when e.value ? 'selected' then '[]'::jsonb else challenge_room_data.available_starts(a1,e.key) end)
      order by a1.created_at desc,e.key)
      from public.applications a1 cross join lateral jsonb_each(a1.challenge_starts) e
      where ((receipt_hash is null and a1.member_id=actor) or (a1.member_id is null and a1.start_receipt_digest=receipt_hash))
        and (p_payment_id is null or a1.payment_id=p_payment_id) and challenge_room_data.start_item_valid(a1,e.key)),'[]'::jsonb);
  end if;
  select * into a from public.applications where id=p_application and ((receipt_hash is null and member_id=actor)
    or (member_id is null and start_receipt_digest=receipt_hash)) for update;
  if a.id is null or not challenge_room_data.start_item_valid(a,p_challenge) then raise exception 'challenge_start:forbidden' using errcode='42501'; end if;
  entry:=a.challenge_starts->p_challenge;
  if entry is null or p_round is null then raise exception 'challenge_start:not_offered'; end if;
  if entry ? 'selected' then
    if entry#>>'{selected,id}'=p_round::text then return entry->'selected'; end if;
    raise exception 'challenge_start:locked';
  end if;
  if public.monc_norm_phone(a.phone) is not null then perform pg_advisory_xact_lock(hashtext('monc_dup_p:'||public.monc_norm_phone(a.phone))); end if;
  if a.member_id is not null then perform pg_advisory_xact_lock(hashtext('monc_dup_m:'||a.member_id::text)); end if;
  if not exists(select from jsonb_array_elements(entry->'options') o where o->>'id'=p_round::text) then raise exception 'challenge_start:unavailable'; end if;
  perform 1 from public.challenge_rounds where id=p_round for update;
  select x into pick from jsonb_array_elements(challenge_room_data.available_starts(a,p_challenge)) x where x->>'id'=p_round::text;
  if pick is null or (p_expected_start is not null and (pick->>'start')::date<>p_expected_start) then raise exception 'challenge_start:unavailable'; end if;
  update public.applications set challenges=(select jsonb_agg(case when x->>'challenge'=p_challenge
    then jsonb_set(x,'{round}',pick->'round') else x end order by pos) from jsonb_array_elements(a.challenges) with ordinality ar(x,pos)),
    challenge_starts=jsonb_set(a.challenge_starts,array[p_challenge,'selected'],pick||jsonb_build_object('confirmed_at',now()))
    where id=a.id;
  return pick;
end $$;
revoke all on function public.challenge_start_choice(uuid,text,uuid,text,text,date) from public;
grant execute on function public.challenge_start_choice(uuid,text,uuid,text,text,date) to anon,authenticated;


revoke all on function challenge_room_data.has_start_seat(public.challenge_rounds,uuid),
 challenge_room_data.start_options(text,integer,date,uuid), challenge_room_data.check_start_seats(),
 challenge_room_data.prepare_start_choice(),challenge_room_data.start_item_valid(public.applications,text),
 challenge_room_data.available_starts(public.applications,text),challenge_room_data.other_start_booking(public.applications,text,integer)
 from public,anon,authenticated;


CREATE OR REPLACE FUNCTION challenge_room_data.eligible(p_member uuid, p_round uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  select exists(
    select from public.challenge_rounds r join public.members m on m.id=p_member and m.agreed_at is not null
    where r.id=p_round and challenge_room_data.supports_challenge(r.challenge) and (
      (m.role='admin' and exists(select from challenge_room_data.admin_challenge_entries e
        where e.member_id=m.id and e.round_id=r.id))
      or exists(select from public.applications a where a.member_id=m.id
        and (not (a.challenge_starts ? r.challenge) or (a.challenge_starts->r.challenge ? 'selected'
          and challenge_room_data.start_item_valid(a,r.challenge)))
        and (a.paid is true or a.payment_status in ('paid','free','partial_refunded'))
        and not coalesce(a.refunded,false)
        and coalesce(a.payment_status,'') not in ('refunded','cancelled','canceled','failed')
        and exists(select from jsonb_array_elements(
          case when jsonb_typeof(a.challenges)='array' then a.challenges else '[]'::jsonb end
        ) item where item->>'challenge'=r.challenge and item->>'round'=r.round::text))
    )
  )
$function$;

CREATE OR REPLACE FUNCTION public.is_challenge_participant(p_challenge text)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select exists (
    select from public.applications a where a.member_id=auth.uid()
      and (not (a.challenge_starts ? p_challenge) or (a.challenge_starts->p_challenge ? 'selected'
        and (a.challenge_starts#>>array[p_challenge,'selected','start'])::date <= (now() at time zone 'Asia/Seoul')::date
        and challenge_room_data.start_item_valid(a,p_challenge)))
      and (a.paid is true or a.payment_status in ('paid','free','partial_refunded'))
      and coalesce(a.refunded,false)=false and coalesce(a.payment_status,'')<>'refunded'
      and exists(select from jsonb_array_elements(coalesce(a.challenges,'[]'::jsonb)) c
        where c->>'challenge'=p_challenge)
  ) or exists (
    select from challenge_room_data.admin_challenge_entries e
      join public.members m on m.id=e.member_id and m.role='admin' and m.agreed_at is not null
      join public.challenge_rounds r on r.id=e.round_id
      where e.member_id=auth.uid() and r.challenge=p_challenge
  )
$function$;

create or replace function public.apply_free_challenges(p_ids text[])
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid   uuid := auth.uid();
  v_name  text;
  v_phone text;
  v_id    text;
  v_ids   text[];
  v_round int;
  v_items jsonb := '[]'::jsonb;
  v_hint  text;
begin
  if v_uid is null then return jsonb_build_object('ok', false, 'code', 'not_authenticated'); end if;
  if not public.monc_is_student() then return jsonb_build_object('ok', false, 'code', 'not_student'); end if;
  if p_ids is null or array_length(p_ids, 1) is null then
    return jsonb_build_object('ok', false, 'code', 'no_selection');
  end if;
  if array_length(p_ids, 1) > 10 then
    return jsonb_build_object('ok', false, 'code', 'too_many');
  end if;

  -- 신청자 정보도 브라우저가 아니라 계정에서 읽는다(무료는 로그인 회원만이라 언제나 있다).
  select m.name, m.phone into v_name, v_phone from public.members m where m.id = v_uid;
  if coalesce(btrim(v_name), '') = '' or coalesce(btrim(v_phone), '') = '' then
    return jsonb_build_object('ok', false, 'code', 'profile_missing');
  end if;

  -- 같은 챌린지를 두 번 담아 보내도 한 번만 접수한다(중복 트리거는 다른 신청 건끼리만 본다).
  select array_agg(distinct x) into v_ids from unnest(p_ids) x where coalesce(btrim(x), '') <> '';
  if v_ids is null then return jsonb_build_object('ok', false, 'code', 'no_selection'); end if;

  foreach v_id in array v_ids
  loop
    -- 모집 중(recruit_start 지났고 recruit_end 안 지난) 기수만. 선착순 기수는 recruit_end 가 없다.
    if v_id='voice' then
      select r.round into v_round from public.challenge_rounds r where r.weekly_voice
        and r.program_start=challenge_room_data.first_mission_monday((now() at time zone 'Asia/Seoul')::date);
    else
    select r.round into v_round
      from public.challenge_rounds r
     where r.challenge = v_id
       and (r.recruit_start is null or r.recruit_start <= current_date)
       and (r.recruit_end   is null or r.recruit_end   >= current_date)
     order by r.recruit_end asc nulls last
     limit 1;
    end if;

    -- 일반 모집 기간이 끝난 종목도 진행 중인 기수의 챕터가 열려 있으면 같은 기준으로 접수한다.
    if v_round is null and v_id<>'voice' then
      select r.round into v_round from public.challenge_rounds r
      where r.challenge=v_id and r.program_start<(now() at time zone 'Asia/Seoul')::date
        and jsonb_array_length(challenge_room_data.start_options(v_id,r.round,(now() at time zone 'Asia/Seoul')::date))>0
      order by r.program_start desc,r.round desc limit 1;
    end if;
    if v_round is null then
      return jsonb_build_object('ok', false, 'code', 'not_open', 'challenge', v_id);
    end if;

    v_items := v_items || jsonb_build_array(jsonb_build_object(
      'challenge', v_id,
      -- 표시 이름 — apply.html CHALLENGES 의 fullName 과 같은 문자열. 화면 표시용이라
      -- 판정에는 쓰이지 않는다(admin 은 id 로 라벨을 붙인다).
      'name', case v_id
                when 'voice'      then '보.신.각(보이스) - 목소리 챌린지'
                when 'answer'     then '승.자.각(답변) - 답변 챌린지'
                when 'expression' then '영.합.각(표현력) - 영상면접 표현력 챌린지'
                when 'spinning'   then '스.피.닝(스피치) - 말 맛 챌린지'
                when 'culture'    then '댄.특.완(대한항공 특화 답변 완성) - 기업분석 챌린지'
                else v_id
              end,
      'round', v_round,
      'price', 0
    ));
  end loop;

  insert into public.applications (name, phone, challenges, total_price, payment_status, paid, member_id)
  values (v_name, v_phone, v_items, 0, 'free', false, v_uid) returning challenges into v_items;

  return jsonb_build_object('ok', true, 'items', v_items);
exception
  -- 중복 신청 — 트리거(MC002)가 막았다. hint 에 '무엇이' 중복인지 들어 있다.
  when sqlstate 'MC002' then
    get stacked diagnostics v_hint = pg_exception_hint;
    return jsonb_build_object('ok', false, 'code', 'duplicate', 'program', v_hint);
end;
$$;
