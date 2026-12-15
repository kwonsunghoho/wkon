-- 원더몬크 문항과 코칭 지침은 비공개로 등록한다. 학생이 쓴 경험은 기존 소재 창고의 카드에 저장한다.
begin;
set local lock_timeout = '3s';

create table wonder_private.sojae_curriculum (
  singleton boolean primary key default true check (singleton),
  content jsonb not null,
  coach_prompt text not null,
  analysis_prompt text not null
);

create table wonder_private.sojae_questions (
  no smallint primary key check (no between 1 and 30),
  area smallint not null check (area between 1 and 5),
  content text not null check (length(btrim(content))>0),
  guidance text not null,
  example text not null,
  position integer not null check (position between 1 and 999),
  active boolean not null default true,
  recommended smallint not null default 1 check (recommended between 1 and 30),
  critique smallint not null default 0 check (critique between 0 and 30 and (critique>0)=(no=12)),
  required boolean not null default false,
  revision integer not null default 1
);

create table wonder_private.sojae_teachers (
  class_id uuid not null references wonder_private.groups on delete cascade,
  slot smallint not null check (slot between 1 and 3),
  member_id uuid not null references public.members on delete cascade,
  primary key (class_id,slot),
  unique (class_id,member_id)
);
create index wonder_sojae_teacher_member on wonder_private.sojae_teachers(member_id);

create table wonder_private.sojae_feedback (
  id uuid primary key default gen_random_uuid(),
  app_id uuid not null references wonder_private.applications on delete cascade,
  teacher_id uuid references public.members on delete set null,
  teacher_name text not null,
  body text not null check (length(body)<=8000),
  internal_note text not null default '' check (length(internal_note)<=8000),
  checked boolean not null default false,
  updated_at timestamptz not null default clock_timestamp(),
  unique (app_id,teacher_id)
);
create index wonder_sojae_feedback_teacher on wonder_private.sojae_feedback(teacher_id);

create table wonder_private.sojae_flags (
  card_id uuid not null references public.experience_cards on delete cascade,
  teacher_id uuid not null references public.members on delete cascade,
  flags text[] not null check (flags <@ array['recommend','explore','class','revise']),
  primary key (card_id,teacher_id)
);
create index wonder_sojae_flag_teacher on wonder_private.sojae_flags(teacher_id);

create table wonder_private.sojae_analysis (
  id uuid primary key default gen_random_uuid(),
  app_id uuid not null references wonder_private.applications on delete cascade,
  fingerprint text not null,
  items jsonb not null check (jsonb_typeof(items)='array'),
  created_at timestamptz not null default clock_timestamp()
);
create index wonder_sojae_analysis_student on wonder_private.sojae_analysis(app_id,created_at desc);

create table wonder_private.sojae_character_choices (
  report_id uuid not null references wonder_private.sojae_analysis on delete cascade,
  item_no smallint not null,
  decision text check (decision in ('fit','different','explore')),
  representative boolean not null default false,
  primary key (report_id,item_no)
);
create unique index wonder_sojae_one_character on wonder_private.sojae_character_choices(report_id) where representative;

create table wonder_private.sojae_character_recommendations (
  report_id uuid not null references wonder_private.sojae_analysis on delete cascade,
  teacher_id uuid not null references public.members on delete cascade,
  item_no smallint not null,
  primary key (report_id,teacher_id)
);
create index wonder_sojae_character_teacher on wonder_private.sojae_character_recommendations(teacher_id);

create table wonder_private.sojae_turns (
  card_id uuid not null references public.experience_cards on delete cascade,
  request_id uuid not null,
  student_text text not null check (length(student_text)<=2000),
  coach_text text not null check (length(btrim(coach_text)) between 1 and 4000),
  created_at timestamptz not null default clock_timestamp(),
  primary key (card_id,request_id)
);
create index wonder_sojae_turn_order on wonder_private.sojae_turns(card_id,created_at);

create table wonder_private.sojae_ai_jobs (
  app_id uuid primary key references wonder_private.applications on delete cascade,
  request_id uuid not null,
  mode text not null check (mode in ('coach','summary','analysis')),
  card_id uuid references public.experience_cards on delete cascade,
  message text not null,
  fingerprint text not null,
  expires_at timestamptz not null
);
create index wonder_sojae_job_card on wonder_private.sojae_ai_jobs(card_id);

alter table wonder_private.sojae_curriculum enable row level security;
alter table wonder_private.sojae_questions enable row level security;
alter table wonder_private.sojae_teachers enable row level security;
alter table wonder_private.sojae_feedback enable row level security;
alter table wonder_private.sojae_flags enable row level security;
alter table wonder_private.sojae_analysis enable row level security;
alter table wonder_private.sojae_character_choices enable row level security;
alter table wonder_private.sojae_character_recommendations enable row level security;
alter table wonder_private.sojae_turns enable row level security;
alter table wonder_private.sojae_ai_jobs enable row level security;
revoke all on wonder_private.sojae_curriculum,wonder_private.sojae_questions,wonder_private.sojae_teachers,
  wonder_private.sojae_feedback,wonder_private.sojae_flags,wonder_private.sojae_analysis,wonder_private.sojae_turns,
  wonder_private.sojae_character_choices,wonder_private.sojae_character_recommendations,wonder_private.sojae_ai_jobs
  from public,anon,authenticated;

-- 지원 기록의 보관이 끝나도 학생의 소재 창고에 있는 경험은 보존한다.
alter table public.experience_cards
  add column wonder_app_id uuid references wonder_private.applications on delete set null,
  add column wonder_question_no smallint references wonder_private.sojae_questions,
  add column wonder_raw text check (length(wonder_raw)<=12000),
  add column wonder_kind text check (wonder_kind in ('praise','critique')),
  add column wonder_favorite boolean not null default false,
  add column wonder_summary jsonb,
  add column wonder_summary_source text,
  add column wonder_summary_confirmed boolean not null default false,
  add constraint experience_cards_wonder_question_check check (wonder_question_no is not null or (
    wonder_app_id is null and wonder_raw is null and wonder_kind is null and not wonder_favorite
    and wonder_summary is null and wonder_summary_source is null and not wonder_summary_confirmed
  ));
create index wonder_sojae_card_app on public.experience_cards(wonder_app_id,wonder_question_no) where wonder_app_id is not null;

-- 기존 연구원의 일반 소재 열람 범위는 유지한다. 원더몬크 소재는 담당 교사 API로 조회한다.
alter policy exp_cards_researcher_select on public.experience_cards
  using (wonder_question_no is null and public.is_researcher());
alter policy exp_facts_researcher_select on public.experience_facts using (
  (select public.is_researcher()) and exists (
    select 1 from public.experience_cards c where c.id=card_id and c.wonder_question_no is null
  )
);

create function wonder_private.sojae_guard_card() returns trigger
language plpgsql set search_path='' as $$
begin
  if current_user not in ('anon','authenticated') then return new; end if;
  if tg_op='INSERT' then
    if new.wonder_question_no is not null or new.wonder_app_id is not null or new.wonder_raw is not null then
      raise exception '원더몬크 소재는 원더몬크에서 등록해 주세요.' using errcode='42501';
    end if;
  elsif (new.wonder_app_id,new.wonder_question_no,new.wonder_kind,new.wonder_raw,new.wonder_summary,new.wonder_summary_source,new.wonder_summary_confirmed)
    is distinct from (old.wonder_app_id,old.wonder_question_no,old.wonder_kind,old.wonder_raw,old.wonder_summary,old.wonder_summary_source,old.wonder_summary_confirmed)
    or (old.wonder_question_no is not null and new.member_id is distinct from old.member_id) then
    raise exception '원더몬크 소재의 연결을 바꿀 수 없습니다.' using errcode='42501';
  end if;
  return new;
end;
$$;
create trigger wonder_sojae_guard_card before insert or update on public.experience_cards
  for each row execute function wonder_private.sojae_guard_card();

-- 실제 교재는 SQL Editor에서 등록한다. 영역·문항·줄바꿈을 그대로 저장하고 일부만 열린 상태를 막는다.
create function wonder_private.sojae_register(p_content jsonb,p_coach text,p_analysis text) returns void
language plpgsql set search_path='' as $$
declare
  area jsonb;
  question jsonb;
  n integer:=0;
  area_no integer:=0;
  fresh boolean;
begin
  if jsonb_typeof(p_content->'areas') is distinct from 'array'
    or jsonb_typeof(coalesce(p_content->'intro','""'))<>'string'
    or coalesce(length(btrim(p_coach)),0)=0 or coalesce(length(btrim(p_analysis)),0)=0 then
    raise exception '교재 원문과 코칭·분석 지침을 등록해 주세요.' using errcode='22023';
  end if;
  if jsonb_array_length(p_content->'areas')<>5 then
    raise exception '원더몬크 교재는 5개 영역이 필요합니다.' using errcode='22023';
  end if;
  for area in select value from jsonb_array_elements(p_content->'areas') loop
    if jsonb_typeof(area->'title') is distinct from 'string' or btrim(area->>'title')=''
      or jsonb_typeof(coalesce(area->'guidance','""'))<>'string'
      or jsonb_typeof(area->'questions') is distinct from 'array' then
      raise exception '영역 제목과 문항을 확인해 주세요.' using errcode='22023';
    end if;
    if jsonb_array_length(area->'questions')=0 then
      raise exception '문항이 없는 영역이 있습니다.' using errcode='22023';
    end if;
    for question in select value from jsonb_array_elements(area->'questions') loop
      n:=n+1;
      if question->'no' is distinct from to_jsonb(n)
        or jsonb_typeof(question->'content') is distinct from 'string' or btrim(question->>'content')=''
        or jsonb_typeof(question->'guidance') is distinct from 'string'
        or jsonb_typeof(question->'example') is distinct from 'string' then
        raise exception '%번 문항의 순서, 질문, 보충 안내, 예시를 확인해 주세요.',n using errcode='22023';
      end if;
    end loop;
  end loop;
  if n<>30 then raise exception '문항 30개가 모두 필요합니다.' using errcode='22023'; end if;
  insert into wonder_private.sojae_curriculum(content,coach_prompt,analysis_prompt)
    values(p_content,p_coach,p_analysis) on conflict do nothing;
  fresh:=found;
  if not fresh and not exists(select 1 from wonder_private.sojae_curriculum
      where content=p_content and coach_prompt=p_coach and analysis_prompt=p_analysis) then
    raise exception '이미 등록된 교재가 있습니다.' using errcode='22023';
  end if;
  if fresh then
    for area in select value from jsonb_array_elements(p_content->'areas') loop
      area_no:=area_no+1;
      for question in select value from jsonb_array_elements(area->'questions') loop
        insert into wonder_private.sojae_questions(no,area,content,guidance,example,position,recommended,critique)
          values((question->>'no')::smallint,area_no,question->>'content',question->>'guidance',question->>'example',
            (question->>'no')::integer,coalesce((question->>'recommended')::smallint,1),coalesce((question->>'critique')::smallint,0));
      end loop;
    end loop;
  end if;
end;
$$;

create view wonder_private.sojae_programs with (security_invoker=true) as
  select id,slug,name from wonder_private.programs
  where coalesce(policy->>'course',case when slug='wonder-1' then 'wondermonc' end)='wondermonc';

-- 개강 전 사전과제이므로 수강 등록 시 전체를 연다. 수료한 학생도 자기 기록을 다시 사용할 수 있다.
create view wonder_private.sojae_students with (security_invoker=true) as
  select a.id,a.program_id,a.member_id,e.display_name,a.class_id
  from wonder_private.applications a
  join wonder_private.sojae_programs g on g.id=a.program_id
  join academy_private.enrollments e on e.id=a.enrollment_id and e.member_id=a.member_id
  join wonder_private.groups c on c.id=a.class_id and c.program_id=a.program_id and c.kind='class' and c.course_id=e.course_id
  join public.members m on m.id=a.member_id and m.agreed_at is not null
  where e.status in ('active','completed');
revoke all on wonder_private.sojae_programs,wonder_private.sojae_students from public,anon,authenticated;

create function wonder_private.sojae_can_read(app uuid) returns boolean
language sql stable security definer set search_path='' as $$
  select exists (
    select 1 from wonder_private.sojae_students s
    where s.id=app
      and exists(select 1 from public.members m where m.id=auth.uid() and m.agreed_at is not null)
      and (s.member_id=auth.uid() or (select public.is_admin()) or exists(
        select 1 from wonder_private.sojae_teachers t where t.class_id=s.class_id and t.member_id=auth.uid()
      ))
  );
$$;
revoke all on function wonder_private.sojae_can_read(uuid) from public,anon;
grant execute on function wonder_private.sojae_can_read(uuid) to authenticated;

-- 실시간 이벤트는 변경 알림만 보낸다. 내용 조회는 매번 RPC에서 권한을 다시 확인한다.
create table public.wonder_sojae_updates (
  app_id uuid primary key references wonder_private.applications on delete cascade,
  revision bigint not null default 1
);
alter table public.wonder_sojae_updates enable row level security;
revoke all on public.wonder_sojae_updates from public,anon,authenticated;
grant select on public.wonder_sojae_updates to authenticated;
create policy wonder_sojae_update_read on public.wonder_sojae_updates for select to authenticated
  using (wonder_private.sojae_can_read(app_id));
do $$ begin
  if exists(select 1 from pg_catalog.pg_publication where pubname='supabase_realtime' and not puballtables) then
    alter publication supabase_realtime add table public.wonder_sojae_updates;
  end if;
end $$;

create function wonder_private.sojae_notify_card() returns trigger
language plpgsql security definer set search_path='' as $$
declare app uuid:=case when tg_op='DELETE' then old.wonder_app_id else new.wonder_app_id end;
begin
  if app is not null and exists(select 1 from wonder_private.applications where id=app) then
    insert into public.wonder_sojae_updates as u(app_id) values(app)
      on conflict (app_id) do update set revision=u.revision+1;
  end if;
  return null;
end;
$$;
create trigger wonder_sojae_notify_card after insert or update or delete on public.experience_cards
  for each row execute function wonder_private.sojae_notify_card();

create function wonder_private.sojae_notify_training() returns trigger
language plpgsql security definer set search_path='' as $$
declare
  previous jsonb:=case when tg_op='INSERT' then '[]' else old.selected_cards end;
begin
  if tg_op='UPDATE' and (new.selected_cards,new.state) is not distinct from (old.selected_cards,old.state) then return null; end if;
  insert into public.wonder_sojae_updates as u(app_id)
    select distinct c.wonder_app_id from public.experience_cards c
    where c.member_id=new.member_id and c.wonder_app_id is not null
      and (new.selected_cards ? c.id::text or previous ? c.id::text)
    order by c.wonder_app_id
    on conflict (app_id) do update set revision=u.revision+1;
  return null;
end;
$$;
create trigger wonder_sojae_notify_training after insert or update of selected_cards,state on public.answer_sessions
  for each row execute function wonder_private.sojae_notify_training();

create function wonder_private.sojae_notify_review() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  insert into public.wonder_sojae_updates as u(app_id) values(new.app_id)
    on conflict (app_id) do update set revision=u.revision+1;
  return null;
end;
$$;
create trigger wonder_sojae_notify_feedback after insert or update on wonder_private.sojae_feedback
  for each row execute function wonder_private.sojae_notify_review();
create trigger wonder_sojae_notify_analysis after insert or update on wonder_private.sojae_analysis
  for each row execute function wonder_private.sojae_notify_review();

create function wonder_private.sojae_cards(app uuid,member uuid) returns setof public.experience_cards
language sql stable set search_path='' as $$
  select c.* from public.experience_cards c
  where c.wonder_app_id=app and c.member_id=member and c.status<>'archived';
$$;

create function wonder_private.sojae_has_content(c public.experience_cards) returns boolean
language sql immutable set search_path='' as $$
  select coalesce(c.wonder_raw ~ '[^[:space:]]',false);
$$;

create function wonder_private.sojae_progress(app uuid,member uuid) returns table(no smallint,state text,total integer)
language sql stable set search_path='' as $$
  select q.no,case when count(c.id) filter(where c.status in ('verified_student','verified_researcher'))>0 and (
      not q.required or (count(c.id) filter(where c.status in ('verified_student','verified_researcher') and c.wonder_kind is distinct from 'critique')>=q.recommended
      and count(c.id) filter(where c.status in ('verified_student','verified_researcher') and c.wonder_kind='critique')>=q.critique)
    )
    then 'done' when count(c.id)>0 then 'draft' else 'new' end,count(c.id)::integer
  from wonder_private.sojae_questions q
  left join wonder_private.sojae_cards(app,member) c on c.wonder_question_no=q.no and wonder_private.sojae_has_content(c)
  group by q.no;
$$;

create function wonder_private.sojae_turn_history(card uuid) returns jsonb
language sql stable set search_path='' as $$
  select coalesce(jsonb_agg(to_jsonb(t) - 'card_id' order by t.created_at,t.request_id),'[]')
  from wonder_private.sojae_turns t where t.card_id=card;
$$;

create function wonder_private.sojae_usage(card uuid,member uuid) returns jsonb
language sql stable set search_path='' as $$
  select coalesce(jsonb_agg(jsonb_build_object('program',s.program_id,'day',s.day_no,'question',q.content) order by s.updated_at desc),'[]')
  from public.answer_sessions s left join public.interview_questions q on q.id=s.question_id
  where s.member_id=member and s.selected_cards ? card::text and s.state not in ('not_started','experience_selecting');
$$;

create function wonder_private.sojae_category(question_text text,question_type text) returns text
language sql immutable set search_path='' as $$
  select case
    when question_text ~ '자기[[:space:]]*소개' then '자기소개'
    when question_text ~ '지원[[:space:]]*(동기|한 이유)|왜.*지원' then '지원동기'
    when question_text ~ '단점|보완점' then '단점'
    when question_text ~ '장점|강점' then '장점'
    when question_text ~ '취미|여가|스트레스|회복' then '취미 및 스트레스 해소'
    when question_text ~ '갈등|의견 차이' then '갈등'
    when question_text ~ '팀워크|협업|협력' then '팀워크'
    when question_text ~ '실패|극복|실수' then '실패 및 극복'
    when question_text ~ '책임|성실|꾸준' then '책임감 및 성실함'
    when question_text ~ '가치관|좌우명|가치 있게' then '가치관 및 좌우명'
    when question_text ~ '서비스|고객|손님' then '서비스'
    else case question_type when 'values' then '가치관 및 좌우명' when 'conflict' then '갈등'
      when 'mistake' then '실패 및 극복' when 'motivation' then '지원동기' when 'weakness' then '단점' else '' end
  end;
$$;

create function wonder_private.sojae_training_options(member uuid,session_id uuid) returns jsonb
language sql stable set search_path='' as $$
  with owned as (
    select c.* from public.experience_cards c where c.member_id=member and c.wonder_question_no is not null and c.status<>'archived'
  ), question as (
    select q.content,wonder_private.sojae_category(q.content,q.qtype) as category
    from public.answer_sessions s join public.interview_questions q on q.id=s.question_id
    where s.member_id=member and s.id=session_id
  ), ranked as (
    select c.id,c.updated_at,count(distinct words.word) as overlap
    from owned c cross join question q cross join wonder_private.sojae_curriculum w
    cross join lateral regexp_split_to_table(lower(q.content),'[^0-9a-z가-힣]+') as words(word)
    where w.content->'recommendations'->q.category @> to_jsonb(c.wonder_question_no)
      and length(words.word)>=3 and words.word not in ('말해보세요','설명해','있나요','경험을','경험이','있다면','해주세요')
      and strpos(lower(concat_ws(' ',c.title,c.wonder_raw,c.wonder_summary->>'keywords')),words.word)>0
    group by c.id,c.updated_at order by overlap desc,c.updated_at desc,c.id limit 5
  )
  select jsonb_build_object('uses',coalesce((select jsonb_object_agg(c.id,wonder_private.sojae_usage(c.id,member)) from owned c),'{}'),
    'picks',coalesce((select jsonb_agg(r.id order by r.overlap desc,r.updated_at desc,r.id) from ranked r),'[]'));
$$;

create function wonder_private.sojae_input(app uuid,member uuid) returns jsonb
language sql stable set search_path='' as $$
  select jsonb_build_object(
    'completed',(select count(*) from wonder_private.sojae_progress(app,member) where state='done'),
    'fingerprint',md5(coalesce(jsonb_agg(d.body order by d.id)::text,'[]')),
    'experiences',coalesce(jsonb_agg(d.body order by d.wonder_question_no,d.id),'[]')
  )
  from (
    select c.id,c.wonder_question_no,jsonb_build_object('id',c.id,'no',c.wonder_question_no,
      'title',c.title,'raw',c.wonder_raw,'hypothetical',c.wonder_question_no=3,
      'confirmed_summary',case when c.wonder_summary_confirmed and c.wonder_summary_source=md5(c.wonder_raw) then c.wonder_summary end,
      'dialogue',wonder_private.sojae_turn_history(c.id),'training_uses',wonder_private.sojae_usage(c.id,c.member_id)) as body
    from wonder_private.sojae_cards(app,member) c
    where wonder_private.sojae_has_content(c)
  ) d;
$$;

create function wonder_private.sojae_save(app uuid,member uuid,p jsonb) returns jsonb
language plpgsql set search_path='' as $$
declare
  card uuid:=(p->>'card')::uuid;
  question smallint:=(p->>'question')::smallint;
  revision timestamptz:=(p->>'updated_at')::timestamptz;
  raw_text text:=coalesce(p->>'raw','');
  title_text text:=coalesce(nullif(btrim(p->>'title'),''),nullif(left(btrim(split_part(raw_text,E'\n',1)),65),''),question||'번 문항의 경험');
  kind text:=p->>'kind';
  c public.experience_cards%rowtype;
begin
  if card is null or not exists(select 1 from wonder_private.sojae_questions q where q.no=question)
      or length(title_text)>160 or length(raw_text)>12000 or raw_text !~ '[^[:space:]]'
      or (question=12 and coalesce(kind,'') not in ('praise','critique')) or (question<>12 and kind is not null) then
    raise exception '경험 내용과 입력 길이를 확인해 주세요.' using errcode='22023';
  end if;
  -- 같은 카드의 첫 저장과 응답을 잃은 재시도를 모두 처리한다.
  perform pg_advisory_xact_lock(hashtextextended(card::text,0));
  select * into c from public.experience_cards where id=card for update;
  if found then
    if c.member_id<>member or c.wonder_app_id is distinct from app
      or c.wonder_question_no is distinct from question or c.status='archived' then
      raise exception '수정할 수 없는 경험입니다.' using errcode='42501';
    end if;
    if (c.title,c.wonder_raw,c.wonder_kind) is not distinct from (title_text,raw_text,kind) then
      return to_jsonb(c)||jsonb_build_object('summary_current',c.wonder_summary_source=md5(c.wonder_raw));
    end if;
    if revision is distinct from c.updated_at then
      raise exception '다른 화면에서 이 경험을 먼저 저장했습니다.' using errcode='40001';
    end if;
    update public.experience_cards set title=title_text,wonder_raw=raw_text,wonder_kind=kind
      where id=card returning * into c;
  else
    if revision is not null then raise exception '경험을 다시 불러와 주세요.' using errcode='40001'; end if;
    if not exists(select 1 from wonder_private.sojae_questions q where q.no=question and q.active) then
      raise exception '공개된 문항에 새 경험을 작성해 주세요.' using errcode='42501';
    end if;
    insert into public.experience_cards(id,member_id,wonder_app_id,wonder_question_no,title,
      wonder_raw,wonder_kind,origin,status)
      values(card,member,app,question,title_text,raw_text,kind,'sojae','draft')
      returning * into c;
  end if;
  return to_jsonb(c)||jsonb_build_object('summary_current',c.wonder_summary_source=md5(c.wonder_raw));
end;
$$;

create function wonder_private.sojae_summary_valid(s jsonb) returns boolean
language sql immutable set search_path='' as $$
  select coalesce(jsonb_typeof(s)='object' and length(s::text)<=22000 and not exists(
    select 1 from jsonb_each(case when jsonb_typeof(s)='object' then s else '{}'::jsonb end) x
    where x.key not in ('title','scene','action','feeling','reason','traits','keywords','questions','follow_up')
      or jsonb_typeof(x.value)<>'string' or length(x.value#>>'{}')>case when x.key='title' then 160 else 3000 end
  ),false);
$$;

create function wonder_private.sojae_materials(app uuid,member uuid,staff boolean) returns jsonb
language sql stable set search_path='' as $$
  select coalesce(jsonb_agg(to_jsonb(c)||jsonb_build_object(
    'summary_current',c.wonder_summary_source=md5(c.wonder_raw),
    'uses',wonder_private.sojae_usage(c.id,c.member_id),
    'flags',coalesce((select jsonb_agg(jsonb_build_object('mine',f.teacher_id=auth.uid(),'flags',
      case when staff then to_jsonb(f.flags) else '["recommend"]'::jsonb end))
      from wonder_private.sojae_flags f where f.card_id=c.id and (staff or 'recommend'=any(f.flags))),'[]')
  ) order by c.created_at,c.id),'[]')
  from wonder_private.sojae_cards(app,member) c;
$$;

create function wonder_private.sojae_report(app uuid,input jsonb) returns jsonb
language sql stable set search_path='' as $$
  select jsonb_build_object('id',a.id,'items',a.items,'created_at',a.created_at,
    'current',a.fingerprint=input->>'fingerprint' and input->>'completed'='30',
    'choices',coalesce((select jsonb_agg(to_jsonb(c)-'report_id') from wonder_private.sojae_character_choices c where c.report_id=a.id),'[]'),
    'recommendations',coalesce((select jsonb_agg(jsonb_build_object('item_no',r.item_no,'teacher',m.name,'mine',m.id=auth.uid()))
      from wonder_private.sojae_character_recommendations r join public.members m on m.id=r.teacher_id where r.report_id=a.id),'[]'))
  from wonder_private.sojae_analysis a where a.app_id=app order by a.created_at desc limit 1;
$$;

create function wonder_private.sojae_dispatch(p_action text,p jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare
  u uuid:=wonder_private.user_id();
  adm boolean:=public.is_admin();
  program uuid:=(p->>'program')::uuid;
  class_id_arg uuid:=(p->>'class')::uuid;
  app uuid:=(p->>'app')::uuid;
  teacher boolean;
  staff_view boolean;
  student wonder_private.sojae_students%rowtype;
  curriculum jsonb;
  input jsonb;
  feedback wonder_private.sojae_feedback%rowtype;
  stored jsonb;
  row_question wonder_private.sojae_questions%rowtype;
  card_id_arg uuid;
  report wonder_private.sojae_analysis%rowtype;
  flags text[];
  item smallint;
  person uuid;
  teacher_slot smallint;
  search_text text;
begin
  select content into curriculum from wonder_private.sojae_curriculum;
  if p_action='boot' then
    return jsonb_build_object('ready',curriculum is not null,'admin',adm,
      'mine',coalesce((select jsonb_agg(jsonb_build_object('id',s.id,'name',g.name,'program',g.id,'slug',g.slug) order by g.name)
        from wonder_private.sojae_students s join wonder_private.sojae_programs g on g.id=s.program_id where s.member_id=u),'[]'),
      'staff',coalesce((select jsonb_agg(to_jsonb(g) order by g.name) from wonder_private.sojae_programs g
        where adm or exists(select 1 from wonder_private.sojae_teachers t join wonder_private.groups c on c.id=t.class_id
          where c.program_id=g.id and t.member_id=u)),'[]'));
  end if;

  if p_action='training_usage' then
    return wonder_private.sojae_training_options(u,(p->>'session')::uuid);
  end if;

  if p_action in ('questions','edit_question') then
    if not adm then raise exception '관리자만 문항을 수정할 수 있습니다.' using errcode='42501'; end if;
    if p_action='questions' then
      return jsonb_build_object('areas',curriculum->'areas', 'questions',coalesce((select jsonb_agg(to_jsonb(q) order by q.area,q.position,q.no)
        from wonder_private.sojae_questions q),'[]'));
    end if;
    if not exists(select 1 from wonder_private.sojae_questions where no=(p->>'no')::smallint) then
      raise exception '등록된 문항을 선택하세요.' using errcode='22023';
    end if;
    update wonder_private.sojae_questions q set area=(p->>'area')::smallint,content=p->>'content',
      guidance=p->>'guidance',example=p->>'example',position=(p->>'position')::integer,
      active=(p->>'active')::boolean,recommended=(p->>'recommended')::smallint,critique=(p->>'critique')::smallint,
      required=(p->>'required')::boolean,revision=q.revision+1
      where q.no=(p->>'no')::smallint and q.revision=(p->>'revision')::integer returning to_jsonb(q) into stored;
    if stored is null then raise exception '다른 화면에서 이 문항을 먼저 저장했습니다.' using errcode='40001'; end if;
    return stored;
  end if;

  if p_action in ('roster','assign_teacher','find_member') then
    if not exists(select 1 from wonder_private.sojae_programs where id=program)
      or not (adm or exists(select 1 from wonder_private.sojae_teachers t join wonder_private.groups c on c.id=t.class_id
        where c.program_id=program and t.member_id=u)) then
      raise exception '담당 기수만 열 수 있습니다.' using errcode='42501';
    end if;
    if p_action='roster' then
      return jsonb_build_object(
        'classes',coalesce((select jsonb_agg(jsonb_build_object('id',g.id,'name',g.name) order by g.name)
          from wonder_private.groups g where g.program_id=program and g.kind='class' and (adm or exists(
            select 1 from wonder_private.sojae_teachers t where t.class_id=g.id and t.member_id=u))),'[]'),
        'students',coalesce((select jsonb_agg(jsonb_build_object('id',s.id,'name',s.display_name,'class',s.class_id,
          'areas',a.areas,'completed',a.completed,'card_count',c.card_count,'recent',c.recent,
          'analyzed',exists(select 1 from wonder_private.sojae_analysis r where r.app_id=s.id),
          'reviews',(select count(*) from wonder_private.sojae_feedback f join wonder_private.sojae_teachers t
            on t.class_id=s.class_id and t.member_id=f.teacher_id where f.app_id=s.id and f.checked)) order by s.display_name,s.id)
          from wonder_private.sojae_students s
          cross join lateral (select coalesce(jsonb_object_agg(area,n),'{}') as areas,coalesce(sum(n),0) as completed from (
            select q.area,count(*) filter(where sp.state='done') as n from wonder_private.sojae_progress(s.id,s.member_id) sp
            join wonder_private.sojae_questions q on q.no=sp.no group by q.area
          ) group_progress) a
          cross join lateral (select count(*) as card_count,max(c.updated_at) as recent from wonder_private.sojae_cards(s.id,s.member_id) c) c
          where s.program_id=program and s.class_id=class_id_arg and (adm or exists(
            select 1 from wonder_private.sojae_teachers t where t.class_id=s.class_id and t.member_id=u))),'[]'),
        'teachers',coalesce((select jsonb_agg(jsonb_build_object('slot',t.slot,'name',m.name) order by t.slot)
          from wonder_private.sojae_teachers t join public.members m on m.id=t.member_id
          join wonder_private.groups g on g.id=t.class_id and g.program_id=program
          where t.class_id=class_id_arg and (adm or exists(
            select 1 from wonder_private.sojae_teachers visible where visible.class_id=t.class_id and visible.member_id=u))),'[]'));
    end if;
    if not adm then raise exception '관리자만 선생님을 배정할 수 있습니다.' using errcode='42501'; end if;
    if p_action='find_member' then
      search_text:=btrim(coalesce(p->>'query',''));
      if length(search_text) not between 2 and 100 then return '[]'::jsonb; end if;
      return coalesce((select jsonb_agg(to_jsonb(m)) from (select id,name,email from public.members
        where agreed_at is not null and (strpos(lower(coalesce(name,'')),lower(search_text))>0
          or lower(email)=lower(search_text))
        order by name,id limit 20) m),'[]');
    end if;
    teacher_slot:=(p->>'slot')::smallint;
    person:=(p->>'member')::uuid;
    if teacher_slot is null or teacher_slot not between 1 and 3 or not exists(
      select 1 from wonder_private.groups where id=class_id_arg and program_id=program and kind='class') then
      raise exception '선생님 자리를 선택해 주세요.' using errcode='22023';
    elsif person is null then
      delete from wonder_private.sojae_teachers where class_id=class_id_arg and slot=teacher_slot;
    elsif exists(select 1 from public.members where id=person and agreed_at is not null) then
      insert into wonder_private.sojae_teachers(class_id,slot,member_id) values(class_id_arg,teacher_slot,person)
        on conflict (class_id,slot) do update set member_id=excluded.member_id;
    else
      raise exception '이용 동의를 마친 회원을 선택해 주세요.' using errcode='22023';
    end if;
    return jsonb_build_object('ok',true);
  end if;

  if not wonder_private.sojae_can_read(app) then raise exception '이 학생 기록을 열 수 없습니다.' using errcode='42501'; end if;
  select * into student from wonder_private.sojae_students where id=app;
  teacher:=u<>student.member_id and exists(select 1 from wonder_private.sojae_teachers t where t.class_id=student.class_id and t.member_id=u);
  staff_view:=coalesce(p->>'staff'='true',false) and (teacher or adm);

  if p_action='read' then
    if u<>student.member_id and not staff_view then raise exception '담당 반 화면에서 기록을 열어 주세요.' using errcode='42501'; end if;
    input:=wonder_private.sojae_input(app,student.member_id);
    return jsonb_build_object('curriculum',curriculum-'recommendations'-'areas',
      'areas',(select jsonb_agg(a.value-'questions' order by a.ordinality) from jsonb_array_elements(curriculum->'areas') with ordinality a),
      'questions',coalesce((select jsonb_agg(to_jsonb(q) order by q.area,q.position,q.no) from wonder_private.sojae_questions q
        where q.active or staff_view or exists(select 1 from wonder_private.sojae_cards(app,student.member_id) where wonder_question_no=q.no)),'[]'),
      'student',student.display_name,'program',student.program_id,'class',student.class_id,'can_feedback',teacher,
      'cards',wonder_private.sojae_materials(app,student.member_id,staff_view),
      'progress',coalesce((select jsonb_agg(to_jsonb(s)) from wonder_private.sojae_progress(app,student.member_id) s),'[]'),
      'feedback',coalesce((select jsonb_agg(jsonb_build_object('id',f.id,'teacher_name',f.teacher_name,'body',f.body)
        ||case when staff_view then jsonb_build_object('internal_note',f.internal_note,'mine',f.teacher_id=u,'checked',f.checked,'updated_at',f.updated_at) else '{}'::jsonb end
        order by f.updated_at,f.id) from wonder_private.sojae_feedback f
        where f.app_id=app and (staff_view or btrim(f.body)<>'')),'[]'),
      'analysis',wonder_private.sojae_report(app,input),
      'completed',input->'completed');
  elsif p_action='feedback' then
    if not teacher then raise exception '배정된 선생님만 작성할 수 있습니다.' using errcode='42501'; end if;
    if greatest(length(p->>'body'),length(p->>'internal_note'))>8000 then
      raise exception '피드백과 내부 메모는 각 8,000자까지 입력할 수 있습니다.' using errcode='22023';
    end if;
    perform pg_advisory_xact_lock(hashtextextended(app::text||u::text,0));
    select * into feedback from wonder_private.sojae_feedback where app_id=app and teacher_id=u;
    if feedback.id is null and (coalesce(p->>'body','')||coalesce(p->>'internal_note','')) !~ '[^[:space:]]'
      and p->>'checked' is distinct from 'true' then
      raise exception '피드백·내부 메모를 입력하거나 검토 완료를 선택해 주세요.' using errcode='22023';
    end if;
    if (feedback.body,feedback.internal_note,feedback.checked) is distinct from
      (coalesce(p->>'body',''),coalesce(p->>'internal_note',''),coalesce(p->>'checked'='true',false)) then
      if feedback.updated_at is distinct from (p->>'updated_at')::timestamptz then
        raise exception '다른 화면에서 피드백을 먼저 저장했습니다.' using errcode='40001';
      end if;
      insert into wonder_private.sojae_feedback(app_id,teacher_id,teacher_name,body,internal_note,checked)
        values(app,u,coalesce((select nullif(name,'') from public.members where id=u),'담당 선생님'),coalesce(p->>'body',''),
          coalesce(p->>'internal_note',''),coalesce(p->>'checked'='true',false))
        on conflict (app_id,teacher_id) do update set body=excluded.body,internal_note=excluded.internal_note,checked=excluded.checked,updated_at=clock_timestamp()
        returning * into feedback;
    end if;
    return (to_jsonb(feedback)-array['teacher_id','app_id'])||jsonb_build_object('mine',true);
  elsif p_action='flags' then
    if not teacher then raise exception '담당 선생님만 소재를 표시할 수 있습니다.' using errcode='42501'; end if;
    card_id_arg:=(p->>'card')::uuid;
    if not exists(select 1 from wonder_private.sojae_cards(app,student.member_id) where id=card_id_arg) then
      raise exception '이 학생의 소재를 선택해 주세요.' using errcode='42501';
    end if;
    flags:=array(select distinct value from jsonb_array_elements_text(p->'flags'));
    insert into wonder_private.sojae_flags values(card_id_arg,u,flags)
      on conflict (card_id,teacher_id) do update set flags=excluded.flags;
  elsif p_action in ('character_choice','character_recommend') then
    select * into report from wonder_private.sojae_analysis where app_id=app order by created_at desc limit 1;
    item:=(p->>'item')::smallint;
    if report.id is null or report.id is distinct from (p->>'report')::uuid or item is null or item<1
      or item>jsonb_array_length(report.items) then raise exception '분석을 다시 열어 주세요.' using errcode='40001'; end if;
    if p_action='character_recommend' then
      if not teacher then raise exception '담당 선생님만 대표 문장을 추천할 수 있습니다.' using errcode='42501'; end if;
      if report.items->(item-1)->>'kind'<>'sentence' then raise exception '대표 문장을 선택해 주세요.' using errcode='22023'; end if;
      insert into wonder_private.sojae_character_recommendations values(report.id,u,item)
        on conflict (report_id,teacher_id) do update set item_no=excluded.item_no;
    else
      if u<>student.member_id then raise exception '학생 본인만 자신의 분석을 확인할 수 있습니다.' using errcode='42501'; end if;
      perform pg_advisory_xact_lock(hashtextextended(report.id::text,0));
      if p->>'decision'='representative' then
        if report.items->(item-1)->>'kind'<>'sentence' then raise exception '대표 문장을 선택해 주세요.' using errcode='22023'; end if;
        update wonder_private.sojae_character_choices set representative=false where report_id=report.id and representative;
        insert into wonder_private.sojae_character_choices(report_id,item_no,representative) values(report.id,item,true)
          on conflict (report_id,item_no) do update set representative=true;
      else
        insert into wonder_private.sojae_character_choices(report_id,item_no,decision) values(report.id,item,p->>'decision')
          on conflict (report_id,item_no) do update set decision=excluded.decision;
      end if;
    end if;
  elsif p_action='turns' then
    card_id_arg:=(p->>'card')::uuid;
    if not exists(select 1 from wonder_private.sojae_cards(app,student.member_id) c where c.id=card_id_arg) then
      raise exception '이 경험의 대화를 열 수 없습니다.' using errcode='42501';
    end if;
    return wonder_private.sojae_turn_history(card_id_arg);
  end if;

  if p_action in ('flags','character_choice','character_recommend') then
    insert into public.wonder_sojae_updates as rev(app_id) values(app)
      on conflict (app_id) do update set revision=rev.revision+1;
    return jsonb_build_object('ok',true);
  end if;

  if u<>student.member_id then raise exception '학생 본인만 경험을 작성할 수 있습니다.' using errcode='42501'; end if;
  if curriculum is null then raise exception '원더몬크 교재 등록을 기다리고 있습니다.' using errcode='22023'; end if;
  if p_action='save' then
    return wonder_private.sojae_save(app,u,p);
  elsif p_action='complete' then
    select * into row_question from wonder_private.sojae_questions where no=(p->>'question')::smallint and active;
    if not found then raise exception '공개 문항을 선택해 주세요.' using errcode='22023'; end if;
    update public.experience_cards c set status='verified_student'
      where c.wonder_app_id=app and c.member_id=u and c.wonder_question_no=row_question.no
        and c.status in ('draft','needs_check') and wonder_private.sojae_has_content(c);
    if not exists(select 1 from wonder_private.sojae_progress(app,u) where no=row_question.no and state='done') then
      raise exception '이 문항을 완료하려면 표시된 필수 경험 수를 채워 주세요.' using errcode='22023';
    end if;
    return jsonb_build_object('ok',true);
  elsif p_action='favorite' then
    update public.experience_cards c set wonder_favorite=(p->>'favorite')::boolean
      where c.id=(p->>'card')::uuid and c.wonder_app_id=app and c.member_id=u and c.status<>'archived';
    if not found then raise exception '소재를 다시 불러와 주세요.' using errcode='42501'; end if;
    return jsonb_build_object('ok',true);
  elsif p_action='summary' then
    input:=p->'summary';
    if not wonder_private.sojae_summary_valid(input) then raise exception '소재 정리 내용을 확인해 주세요.' using errcode='22023'; end if;
    update public.experience_cards c set wonder_summary=input,wonder_summary_source=md5(c.wonder_raw),wonder_summary_confirmed=true,
      title=coalesce(nullif(btrim(input->>'title'),''),c.title),situation=input->>'scene',action=input->>'action',
      action_reason=input->>'reason',feeling=input->>'feeling',strengths=input->>'traits'
    where c.id=(p->>'card')::uuid and c.wonder_app_id=app and c.member_id=u and c.status<>'archived'
      and c.updated_at=(p->>'updated_at')::timestamptz returning to_jsonb(c) into stored;
    if stored is null then raise exception '경험의 최신 내용을 확인해 주세요.' using errcode='40001'; end if;
    return stored;
  elsif p_action='archive' then
    update public.experience_cards c set status='archived' where c.id=(p->>'card')::uuid and c.wonder_app_id=app
      and c.member_id=u and (c.updated_at=(p->>'updated_at')::timestamptz or c.status='archived')
      returning to_jsonb(c) into stored;
    if stored is null then raise exception '경험을 다시 불러와 주세요.' using errcode='40001'; end if;
    return stored;
  end if;
  raise exception '지원하지 않는 요청입니다.' using errcode='22023';
end;
$$;

create function public.wonder_sojae(p_action text,p jsonb default '{}') returns jsonb
language sql security invoker set search_path='' as $$ select wonder_private.sojae_dispatch(p_action,p) $$;

-- AI 전용 호출. 함수가 검증한 JWT의 사용자 ID로 소유권을 다시 확인한다.
create function wonder_private.sojae_ai(p_action text,p_user uuid,p jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare
  app uuid:=(p->>'app')::uuid;
  card uuid:=(p->>'card')::uuid;
  req uuid:=(p->>'request')::uuid;
  mode text:=p->>'mode';
  message text:=coalesce(p->>'message','');
  curr wonder_private.sojae_curriculum%rowtype;
  work wonder_private.sojae_ai_jobs%rowtype;
  c public.experience_cards%rowtype;
  q wonder_private.sojae_questions%rowtype;
  input jsonb;
  ai_result jsonb:=p->'result';
  cached jsonb;
  dialogue jsonb;
  input_fingerprint text;
begin
  if p_action='training' then
    return coalesce((select jsonb_agg(jsonb_build_object('id',e.id,'raw',e.wonder_raw,'no',e.wonder_question_no,
      'title',e.title,'hypothetical',e.wonder_question_no=3,'summary_confirmed',e.wonder_summary_confirmed and e.wonder_summary_source=md5(e.wonder_raw),
      'dialogue',wonder_private.sojae_turn_history(e.id))) from public.experience_cards e
      where e.member_id=p_user and e.wonder_question_no is not null and e.id in (
        select value::uuid from jsonb_array_elements_text(p->'cards') limit 3)),'[]');
  elsif p_action='rank' then
    return coalesce((select jsonb_agg(x.id) from (
      select e.id from public.experience_cards e cross join wonder_private.sojae_curriculum w
      where e.member_id=p_user and e.status<>'archived' and e.wonder_question_no is not null and btrim(e.wonder_raw)<>''
      order by coalesce((w.content->'recommendations'->wonder_private.sojae_category(p->>'question',p->>'qtype')) @> to_jsonb(e.wonder_question_no),false) desc,
        e.wonder_favorite desc,e.updated_at desc limit 20
    ) x),'[]');
  end if;
  if not exists(select 1 from wonder_private.sojae_students where id=app and member_id=p_user) then
    raise exception '본인의 원더몬크 기록을 선택해 주세요.' using errcode='42501';
  end if;
  if req is null or mode is null or mode not in ('coach','summary','analysis') or length(message)>2000 then
    raise exception 'AI 요청 내용을 확인해 주세요.' using errcode='22023';
  end if;
  select * into curr from wonder_private.sojae_curriculum;
  if not found then raise exception '원더몬크 교재를 준비하고 있습니다.' using errcode='22023'; end if;
  if p_action='release' then
    delete from wonder_private.sojae_ai_jobs where app_id=app and request_id=req;
    return '{}'::jsonb;
  end if;

  if mode='analysis' then
    input:=wonder_private.sojae_input(app,p_user);
    if input->>'completed'<>'30' then raise exception '30문항을 모두 완료해 주세요.' using errcode='22023'; end if;
    input_fingerprint:=input->>'fingerprint';
  else
    select * into c from wonder_private.sojae_cards(app,p_user) where id=card;
    if not found or not wonder_private.sojae_has_content(c) then
      raise exception '경험 원문을 먼저 저장해 주세요.' using errcode='42501';
    end if;
    select * into q from wonder_private.sojae_questions where no=c.wonder_question_no;
    dialogue:=wonder_private.sojae_turn_history(card);
    input_fingerprint:=md5(c.wonder_raw||dialogue::text||case when mode='summary' then c.updated_at::text else '' end);
    input:=jsonb_build_object('question',q.content,'guidance',q.guidance,'hypothetical',q.no=3,
      'question_no',q.no,'experience',c.wonder_raw,'dialogue',dialogue,'new_message',message);
  end if;

  perform pg_advisory_xact_lock(hashtextextended(app::text,0));
  if p_action='start' then
    if mode='coach' then
      select to_jsonb(t)-'card_id' into cached from wonder_private.sojae_turns t where t.card_id=card and t.request_id=req;
    elsif mode='analysis' and p->>'regenerate' is distinct from 'true' then
      select wonder_private.sojae_report(app,input) into cached where exists(
        select 1 from wonder_private.sojae_analysis a where a.app_id=app and a.fingerprint=input_fingerprint
          and a.id=(select id from wonder_private.sojae_analysis where app_id=app order by created_at desc limit 1));
    end if;
    if cached is not null then return jsonb_build_object('cached',cached); end if;
    if exists(select 1 from wonder_private.sojae_ai_jobs where app_id=app and expires_at>clock_timestamp()) then
      raise exception '처리 중인 AI 요청이 있습니다. 잠시 뒤 다시 시도해 주세요.' using errcode='55P03';
    end if;
    insert into wonder_private.sojae_ai_jobs values(app,req,mode,card,message,input_fingerprint,clock_timestamp()+interval '2 minutes')
      on conflict (app_id) do update set request_id=excluded.request_id,mode=excluded.mode,card_id=excluded.card_id,
        message=excluded.message,fingerprint=excluded.fingerprint,expires_at=excluded.expires_at;
    return jsonb_build_object('context',input,'prompt',case when mode='coach' then curr.coach_prompt
      when mode='analysis' then curr.analysis_prompt else '' end);
  elsif p_action='finish' then
    select * into work from wonder_private.sojae_ai_jobs where app_id=app and request_id=req;
    if not found or work.mode<>mode or work.card_id is distinct from card or work.fingerprint<>input_fingerprint
      or work.expires_at<clock_timestamp() then
      raise exception '기록이 바뀌었어요. 최신 내용을 확인하고 다시 요청해 주세요.' using errcode='40001';
    end if;
    if mode='coach' then
      insert into wonder_private.sojae_turns(card_id,request_id,student_text,coach_text)
        values(card,req,work.message,ai_result#>>'{}') returning to_jsonb(sojae_turns)-'card_id' into cached;
      insert into public.wonder_sojae_updates as rev(app_id) values(app)
        on conflict (app_id) do update set revision=rev.revision+1;
    elsif mode='summary' then
      if not wonder_private.sojae_summary_valid(ai_result) then raise exception '소재 정리를 확인해 주세요.' using errcode='22023'; end if;
      update public.experience_cards e set wonder_summary=ai_result,wonder_summary_source=md5(e.wonder_raw),wonder_summary_confirmed=false
        where e.id=card and e.member_id=p_user and e.updated_at=c.updated_at returning to_jsonb(e)||jsonb_build_object('summary_current',true) into cached;
      if cached is null then raise exception '학생 원문이 바뀌었습니다.' using errcode='40001'; end if;
    else
      if jsonb_typeof(ai_result) is distinct from 'array' then raise exception '분석 응답을 확인해 주세요.' using errcode='22023'; end if;
      if jsonb_array_length(ai_result) not between 1 and 40 or exists(
        select 1 from jsonb_array_elements(ai_result) item
        where coalesce(item->>'kind','') not in ('behavior','emotion','criterion','relationship','work','stress','values','story','unused','keyword','sentence')
          or coalesce(length(btrim(item->>'text')),0) not between 1 and 700
          or jsonb_typeof(item->'evidence') is distinct from 'array'
          or case when jsonb_typeof(item->'evidence')='array' then jsonb_array_length(item->'evidence') not between 1 and 6 else true end
          or exists(select 1 from jsonb_array_elements(case when jsonb_typeof(item->'evidence')='array' then item->'evidence' else '[]' end) ref
            where not exists(select 1 from jsonb_array_elements(input->'experiences') e
              where ref->>'card'=e->>'id' and ref->>'question'=e->>'no'))
      ) then raise exception '확인된 근거가 있는 분석만 저장할 수 있습니다.' using errcode='22023'; end if;
      insert into wonder_private.sojae_analysis(app_id,fingerprint,items) values(app,input_fingerprint,ai_result);
      cached:=wonder_private.sojae_report(app,input);
    end if;
    delete from wonder_private.sojae_ai_jobs where app_id=app and request_id=req;
    return cached;
  end if;
  raise exception '지원하지 않는 요청입니다.' using errcode='22023';
end;
$$;

create function public.wonder_sojae_ai(p_action text,p_user uuid,p jsonb) returns jsonb
language sql security invoker set search_path='' as $$ select wonder_private.sojae_ai(p_action,p_user,p) $$;

revoke all on function wonder_private.sojae_register(jsonb,text,text) from public,anon,authenticated;
revoke all on function wonder_private.sojae_ai(text,uuid,jsonb),public.wonder_sojae_ai(text,uuid,jsonb) from public,anon,authenticated;
grant execute on function wonder_private.sojae_ai(text,uuid,jsonb),public.wonder_sojae_ai(text,uuid,jsonb) to service_role;
revoke all on function wonder_private.sojae_guard_card(),wonder_private.sojae_notify_card(),wonder_private.sojae_notify_review(),wonder_private.sojae_notify_training(),
  wonder_private.sojae_cards(uuid,uuid),wonder_private.sojae_has_content(public.experience_cards),wonder_private.sojae_progress(uuid,uuid),
  wonder_private.sojae_input(uuid,uuid),wonder_private.sojae_turn_history(uuid),wonder_private.sojae_usage(uuid,uuid),wonder_private.sojae_save(uuid,uuid,jsonb),
  wonder_private.sojae_category(text,text),wonder_private.sojae_training_options(uuid,uuid),
  wonder_private.sojae_summary_valid(jsonb),wonder_private.sojae_materials(uuid,uuid,boolean),wonder_private.sojae_report(uuid,jsonb)
  from public,anon,authenticated;
revoke all on function wonder_private.sojae_dispatch(text,jsonb),public.wonder_sojae(text,jsonb) from public,anon;
grant execute on function wonder_private.sojae_dispatch(text,jsonb),public.wonder_sojae(text,jsonb) to authenticated;

notify pgrst,'reload schema';
commit;
