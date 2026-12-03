-- 지원자 원본·평가·선발 결정은 전형별로 보존하고 공개 시각은 별도로 판정한다.
begin;
create schema wonder_private;
revoke all on schema wonder_private from public, anon, authenticated;
grant usage on schema wonder_private to anon, authenticated, service_role;
alter default privileges in schema wonder_private revoke execute on functions from public;
create sequence wonder_private.app_numbers;
create table wonder_private.programs (
  id uuid primary key default gen_random_uuid(), slug text not null unique check(slug ~ '^[a-z0-9][a-z0-9-]{1,60}$'),
  name text not null check(length(name) between 1 and 100), phase text not null default 'draft' check(phase in ('draft','open','closed','reviewing','finished')),
  starts_at timestamptz, closes_at timestamptz, policy jsonb not null, revision int not null default 1,
  created_at timestamptz not null default now(), check(closes_at>starts_at)
);
create table wonder_private.applications (
  id uuid primary key default gen_random_uuid(), program_id uuid not null references wonder_private.programs,
  member_id uuid not null references public.members on delete cascade, number bigint unique, submitted_at timestamptz,
  draft jsonb not null default '{}', revision int not null default 0, version int not null default 0, video_id uuid,
  resubmit_until timestamptz, entry_pay text not null default 'pending', tuition_pay text not null default 'pending',
  first_result text, first_at timestamptz, final_result text, final_at timestamptz, reply text, reply_due timestamptz,
  slot_id uuid, attendance text, interview_reply text, class_id uuid, enrollment_id uuid, completed_at timestamptz,
  refund_state text, refund_amount int, refund_at timestamptz, refund_ref text, teaching_note text, unique(program_id,member_id)
);
create index wonder_apps_owner on wonder_private.applications(member_id);
create index wonder_apps_queue on wonder_private.applications(program_id,submitted_at,number);
create table wonder_private.videos (
  id uuid primary key default gen_random_uuid(), app_id uuid not null references wonder_private.applications on delete cascade,
  youtube_id text check(youtube_id ~ '^[A-Za-z0-9_-]{11}$'), provider_id text unique,
  state text not null default 'pending' check(state in ('pending','processing','ready','error')),
  bytes bigint, duration numeric, created_at timestamptz not null default now(), expires_at timestamptz not null
);
create index wonder_videos_app on wonder_private.videos(app_id,created_at);
create table wonder_private.versions (
  app_id uuid not null references wonder_private.applications on delete cascade, version int not null,
  answers jsonb not null, policy jsonb not null, video_id uuid not null references wonder_private.videos,
  agreed_at timestamptz not null default now(), primary key(app_id,version)
);
create table wonder_private.reviewers (
  program_id uuid not null references wonder_private.programs, member_id uuid not null references public.members on delete cascade,
  primary key(program_id,member_id)
);
create table wonder_private.assignments (
  app_id uuid not null references wonder_private.applications on delete cascade, member_id uuid not null references public.members on delete cascade,
  primary key(app_id,member_id)
);
create index wonder_assigned_to on wonder_private.assignments(member_id,app_id);
create table wonder_private.reviews (
  app_id uuid not null, version int not null, member_id uuid not null references public.members on delete cascade,
  stage text not null check(stage in ('video','interview')), marks jsonb not null, notes jsonb not null,
  recommendation text, flag boolean not null default false, done boolean not null default false,
  revision int not null, updated_at timestamptz not null default now(),
  primary key(app_id,version,member_id,stage), foreign key(app_id,version) references wonder_private.versions on delete cascade
);
create table wonder_private.groups (
  id uuid primary key default gen_random_uuid(), program_id uuid not null references wonder_private.programs,
  kind text not null check(kind in ('slot','class')), name text not null check(length(name) between 1 and 120), capacity int not null check(capacity between 1 and 1000),
  starts_at timestamptz, course_id uuid references academy_private.courses, teacher uuid references public.members on delete set null
);
alter table wonder_private.applications add foreign key(slot_id) references wonder_private.groups,
  add foreign key(class_id) references wonder_private.groups,
  add foreign key(enrollment_id) references academy_private.enrollments on delete set null;
create index wonder_group_capacity on wonder_private.applications(class_id);
create table wonder_private.class_history(
  app_id uuid not null references wonder_private.applications on delete cascade,enrollment_id uuid not null references academy_private.enrollments on delete cascade,
  group_id uuid not null references wonder_private.groups,through_on date not null,primary key(app_id,enrollment_id)
);
alter table wonder_private.class_history enable row level security;
revoke all on wonder_private.class_history from public,anon,authenticated;
create function wonder_private.class_periods(a wonder_private.applications) returns table(enrollment_id uuid,course_id uuid,starts_on date,ends_on date)
language sql stable set search_path='' as $$
  select e.id,e.course_id,e.starts_on,e.ends_on from academy_private.enrollments e where e.id=a.enrollment_id
  union all
  select e.id,e.course_id,e.starts_on,h.through_on from wonder_private.class_history h join academy_private.enrollments e on e.id=h.enrollment_id where h.app_id=a.id
$$;
create table wonder_private.weeks (
  app_id uuid not null references wonder_private.applications on delete cascade, week int not null check(week between 1 and 52),
  attendance text check(attendance in ('present','absent','excused')), report jsonb, report_at timestamptz, consent_at timestamptz,
  exception_note text, correction text, featured boolean not null default false, primary key(app_id,week)
);
create table wonder_private.care (
  app_id uuid primary key references wonder_private.applications on delete cascade, starts_on date not null, ends_on date not null,
  course_enrollment uuid references academy_private.enrollments on delete set null, check(ends_on>=starts_on)
);
create table wonder_private.outcomes (
  id uuid primary key default gen_random_uuid(), app_id uuid not null references wonder_private.applications on delete cascade,
  airline text not null, round_name text not null, stage text not null, recorded_at timestamptz not null default now(),
  unique(app_id,airline,round_name)
);
create table wonder_private.events (
  id bigint generated always as identity primary key, app_id uuid references wonder_private.applications on delete cascade,
  program_id uuid not null references wonder_private.programs, actor uuid references public.members on delete set null, action text not null,
  detail jsonb not null default '{}', at timestamptz not null default now()
);
do $$ declare t text; begin
  foreach t in array array['programs','applications','videos','versions','reviewers','assignments','reviews','groups','weeks','care','outcomes','events'] loop
    execute format('alter table wonder_private.%I enable row level security',t);
    execute format('revoke all on wonder_private.%I from public,anon,authenticated',t);
  end loop;
end $$;
create function wonder_private.user_id() returns uuid language plpgsql stable security definer set search_path='' as $$
declare u uuid:=auth.uid();
begin
  if u is null or not exists(select 1 from public.members where id=u and agreed_at is not null) then
    raise exception '로그인과 이용 동의가 필요합니다.' using errcode='42501'; end if;
  return u;
end $$;
create function wonder_private.is_open(g wonder_private.programs) returns boolean language sql stable set search_path='' as $$
  select coalesce(g.phase='open' and now()>=g.starts_at and now()<g.closes_at,false)
$$;
create function wonder_private.video_info(v uuid) returns jsonb language sql stable set search_path='' as $$
  select jsonb_build_object('id',id,'youtube_id',youtube_id,'state',state,'duration',duration) from wonder_private.videos where id=v and expires_at>now()
$$;
create function wonder_private.public_program(g wonder_private.programs) returns jsonb language sql stable set search_path='' as $$
  select jsonb_build_object('id',g.id,'slug',g.slug,'name',g.name,'phase',g.phase,'starts_at',g.starts_at,'closes_at',g.closes_at,
    'open',wonder_private.is_open(g),'policy',g.policy - array['rubric','care_course','care_services','reviewers'],
    'classes',coalesce((select jsonb_agg(jsonb_build_object('id',id,'name',name,'capacity',capacity) order by name)
      from wonder_private.groups where program_id=g.id and kind='class'),'[]'))
$$;
create function wonder_private.catalog(requested text) returns jsonb language sql stable security definer set search_path='' as $$
  select coalesce(jsonb_agg(wonder_private.public_program(g) order by g.created_at desc),'[]') from wonder_private.programs g
  where g.phase<>'draft' and (requested='' or g.slug=requested)
$$;
create function public.wonder_catalog(p_slug text default '') returns jsonb language sql stable security invoker set search_path='' as $$
  select wonder_private.catalog(coalesce(p_slug,''))
$$;
grant execute on function wonder_private.catalog(text),public.wonder_catalog(text) to anon,authenticated;
-- 운영자가 일정·약관·심사 기준을 채우고 공개할 때까지 외부에 노출하지 않는다.
insert into wonder_private.programs(slug,name,policy) values ('wonder-1','원더몬크 1기',
  '{"course":"wondermonc","project":"신인감독 김몬크","series":"KE20 5기","coach":"몬크쌤","intro":"2027년 상반기 대한항공 최종합격을 목표로 훈련합니다.","min_months":12,"min_attempts":5,"seats":28,"weeks":6,"care_months":6,"entry_fee":20000,"tuition":490000,"refund":null,"training_start":null,"retention_days":null,"video_seconds":null,"video_mb":null,"methods":["file","youtube"],"questions":[],"rubric":[],"edit":false}');
insert into wonder_private.groups(program_id,kind,name,capacity)
  select g.id,'class',s||'반',7 from wonder_private.programs g cross join generate_series(1,4) s where slug='wonder-1';
create function wonder_private.validate_policy(c jsonb, publishing boolean) returns void language plpgsql set search_path='' as $$
declare k text; v jsonb;
begin
  if jsonb_typeof(c)<>'object' or length(c::text)>60000 then raise exception '모집 설정을 확인해 주세요.'; end if;
  foreach k in array array['weeks','seats','care_months','min_months','min_attempts','entry_fee','tuition'] loop
    if coalesce(c->>k,'') !~ '^\d{1,8}$' then raise exception '숫자 설정을 확인해 주세요.'; end if;
  end loop;
  if (c->>'weeks')::int not between 1 and 52 or (c->>'seats')::int<1 or (c->>'care_months')::int<1
    or jsonb_typeof(c->'rubric') is distinct from 'array' or jsonb_typeof(c->'questions') is distinct from 'array'
    or jsonb_typeof(c->'methods') is distinct from 'array' or not (c->'methods' <@ '["file","youtube"]'::jsonb) then raise exception '정원·기간·영상 방식·심사 기준을 확인해 주세요.'; end if;
  for v in select value from jsonb_array_elements(c->'rubric') loop
    if length(trim(coalesce(v->>'label',''))) not between 1 and 100 or coalesce(v->>'max','') !~ '^[1-9]\d{0,2}$' then raise exception '평가 항목명과 배점을 입력해 주세요.'; end if;
  end loop;
  if (select count(distinct value->>'label') from jsonb_array_elements(c->'rubric'))<>jsonb_array_length(c->'rubric') then raise exception '평가 항목 이름이 겹칩니다.'; end if;
  if publishing and (jsonb_array_length(c->'rubric')=0 or jsonb_array_length(c->'methods')=0
    or coalesce(c->>'consent','')='' or coalesce(c->>'bank','')='' or coalesce(c->>'video_question','')=''
    or coalesce(c->>'video_seconds','') !~ '^[1-9]\d{0,3}$' or coalesce(c->>'retention_days','') !~ '^[1-9]\d{0,3}$'
    or coalesce(c->>'record_days','') !~ '^[1-9]\d{0,3}$'
    or coalesce(c->>'video_mb','') !~ '^[1-9]\d{0,3}$' or c->>'refund' is null or c->>'training_start' is null
    or coalesce(c->>'completion_rule','')='' or coalesce(c->>'refund_rule','')='') then
    raise exception '공개 전에 일정·환급·완주 기준·입금 안내·동의문·자료 보관 기간·영상 제한·심사 배점을 입력해 주세요.'; end if;
  if (c->>'refund')::int not between 0 and (c->>'tuition')::int then raise exception '환급 금액을 확인해 주세요.'; end if;
  if coalesce(c->>'care_mode','manual') not in ('manual','approval','next','date') or
    (publishing and coalesce(c->>'care_mode','manual')<>'manual' and
      (nullif(c->>'care_course','') is null or (c->>'care_mode'='date' and nullif(c->>'care_start','') is null))) then raise exception '올케어 자동 전환의 수업과 시작 기준을 확인해 주세요.'; end if;
  if jsonb_typeof(coalesce(c->'care_services','{}'))<>'object' then raise exception '올케어 서비스 설정을 확인해 주세요.'; end if;
  for k,v in select key,value from jsonb_each(coalesce(c->'care_services','{}')) loop
    if k not in ('lecture','challenge','study','essay','video','mock') or jsonb_typeof(v)<>'object' or
      (v->>'months' is not null and (v->>'months' !~ '^\d{1,2}$' or (v->>'months')::int>(c->>'care_months')::int)) then raise exception '서비스 기간은 올케어 기간 이내로 설정해 주세요.'; end if;
    if v->>'course' is not null and not exists(select 1 from academy_private.courses where id=(v->>'course')::uuid) then raise exception '기존 정규반 수업을 선택해 주세요.'; end if;
    if v->>'months' is not null and v->>'course' is not null and v->>'course'=c->>'care_course' then raise exception '기간을 별도로 부여할 서비스에는 별도 수업을 연결해 주세요.'; end if;
  end loop;
end $$;
create function wonder_private.valid_answers(f jsonb, c jsonb) returns void language plpgsql set search_path='' as $$
declare k text; hist jsonb:=f->'history'; q text;
begin
  foreach k in array array['name','phone','email','payer','motive','difficulty','improve','availability','returning'] loop
    if nullif(trim(f->>k),'') is null then raise exception '필수 지원 항목을 작성해 주세요.'; end if;
  end loop;
  if f->>'email' !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$' or f->>'phone' !~ '^[0-9+() -]{8,22}$' then raise exception '연락처와 이메일을 확인해 주세요.'; end if;
  if coalesce(f->>'months','') !~ '^\d{1,3}$' or (f->>'months')::int<(c->>'min_months')::int or
     jsonb_typeof(hist) is distinct from 'array' or jsonb_array_length(hist)<(c->>'min_attempts')::int then raise exception '지원 자격과 항공사별 지원 이력을 확인해 주세요.'; end if;
  if exists(select 1 from jsonb_array_elements(hist) x where nullif(trim(x->>'airline'),'') is null or nullif(trim(x->>'round'),'') is null or nullif(trim(x->>'stage'),'') is null)
     or (select count(distinct (lower(trim(x->>'airline')),lower(trim(x->>'round')))) from jsonb_array_elements(hist) x)<>jsonb_array_length(hist)
     then raise exception '국내 항공사별 채용 회차와 도달 전형을 중복 없이 입력해 주세요.'; end if;
  for q in select jsonb_array_elements_text(c->'questions') loop
    if nullif(trim(f->'extra'->>q),'') is null then raise exception '추가 지원 문항을 작성해 주세요.'; end if;
  end loop;
end $$;
create function wonder_private.manage(act text,p jsonb,u uuid) returns jsonb language plpgsql set search_path='' as $$
declare g wonder_private.programs; src wonder_private.programs; rec record; new_id uuid; outj jsonb; who uuid; n int:=0; ph text:=p->>'phase'; c jsonb:=p->'policy';
begin
  if not public.is_admin() then raise exception '관리자 권한이 필요합니다.' using errcode='42501'; end if;
  if act='people' then
    if length(trim(coalesce(p->>'query','')))<2 then return '[]'; end if;
    select coalesce(jsonb_agg(to_jsonb(x)),'[]') into outj from (select id,name,email from public.members
      where name ilike '%'||(p->>'query')||'%' or email=p->>'query' order by name limit 20) x; return outj;
  end if;
  select * into strict g from wonder_private.programs where id=(p->>'program')::uuid for update;
  if act='clone' then
    insert into wonder_private.programs(slug,name,policy) values(p->>'slug',p->>'name',g.policy-array['training_start','care_course','care_start','care_mode','care_services','report_deadlines','email_enabled']) returning id into new_id;
    insert into wonder_private.groups(program_id,kind,name,capacity) select new_id,kind,name,capacity from wonder_private.groups where program_id=g.id and kind='class';
    return to_jsonb(new_id);
  elsif act='settings' then
    if (p->>'revision')::int is distinct from g.revision then raise exception 'conflict' using errcode='40001'; end if;
    if ph not in ('draft','open','closed','reviewing','finished') or ph is null then raise exception '모집 상태를 확인해 주세요.'; end if;
    perform wonder_private.validate_policy(c,ph<>'draft');
    if exists(select 1 from wonder_private.applications where program_id=g.id and version>0)
       and (jsonb_strip_nulls(g.policy - array['course','poster','care_course','care_mode','care_start','report_deadlines','email_enabled']) is distinct from jsonb_strip_nulls(c - array['course','poster','care_course','care_mode','care_start','report_deadlines','email_enabled']) or ph='draft') then raise exception '접수된 기수의 기준은 보존됩니다. 다음 기수로 복사해 주세요.'; end if;
    if g.policy->'report_deadlines' is distinct from c->'report_deadlines' and exists(select 1 from wonder_private.weeks w join wonder_private.applications a on a.id=w.app_id where a.program_id=g.id and w.report_at is not null) then raise exception '리포트가 제출된 뒤에는 기존 마감을 보존해 주세요.'; end if;
    if ph<>'draft' and (nullif(p->>'starts_at','') is null or nullif(p->>'closes_at','') is null) then raise exception '모집 시작과 마감 시각을 지정해 주세요.'; end if;
    update wonder_private.programs set name=p->>'name',phase=ph,policy=c,starts_at=(p->>'starts_at')::timestamptz,
      closes_at=(p->>'closes_at')::timestamptz,revision=revision+1 where id=g.id;
  elsif act='reviewer' then
    insert into wonder_private.reviewers values(g.id,(p->>'member')::uuid) on conflict do nothing;
  elsif act='distribute' then
    if not exists(select 1 from wonder_private.reviewers where program_id=g.id) then raise exception '심사위원을 먼저 지정해 주세요.'; end if;
    for rec in select a.id from wonder_private.applications a where program_id=g.id and version>0 and entry_pay='confirmed'
       and not exists(select 1 from wonder_private.assignments j where j.app_id=a.id) order by number loop
      select r.member_id into who from wonder_private.reviewers r where r.program_id=g.id order by
        (select count(*) from wonder_private.assignments j join wonder_private.applications aa on aa.id=j.app_id where j.member_id=r.member_id and aa.program_id=g.id),r.member_id limit 1;
      insert into wonder_private.assignments values(rec.id,who); n:=n+1;
    end loop;
  elsif act='group' then
    if p->>'kind' not in ('slot','class') then raise exception '반 또는 면접 시간을 선택해 주세요.'; end if;
    if p->>'id' is null then
      insert into wonder_private.groups(program_id,kind,name,capacity,starts_at,teacher) values(g.id,p->>'kind',p->>'name',(p->>'capacity')::int,(p->>'starts_at')::timestamptz,(p->>'teacher')::uuid);
    else
      if (p->>'capacity')::int < (select count(*) from wonder_private.applications where class_id=(p->>'id')::uuid or slot_id=(p->>'id')::uuid) then raise exception '이미 배정한 인원보다 정원을 줄일 수 없습니다.'; end if;
      select course_id,teacher into rec from wonder_private.groups where id=(p->>'id')::uuid and program_id=g.id and kind=p->>'kind';
      if rec.course_id is not null and rec.teacher is distinct from (p->>'teacher')::uuid then
        delete from academy_private.staff where course_id=rec.course_id and member_id=rec.teacher;
        if p->>'teacher' is not null then insert into academy_private.staff values(rec.course_id,(p->>'teacher')::uuid) on conflict do nothing; end if;
      end if;
      update wonder_private.groups set name=p->>'name',capacity=(p->>'capacity')::int,starts_at=(p->>'starts_at')::timestamptz,teacher=(p->>'teacher')::uuid where id=(p->>'id')::uuid and program_id=g.id and kind=p->>'kind';
      if not found then raise exception '배정 그룹을 확인해 주세요.'; end if;
      update academy_private.courses ac set title=g.name||' · '||(p->>'name') from wonder_private.groups gr where gr.id=(p->>'id')::uuid and ac.id=gr.course_id;
    end if;
  else raise exception '알 수 없는 설정입니다.'; end if;
  insert into wonder_private.events(program_id,actor,action,detail) values(g.id,u,act,p-'policy');
  return jsonb_build_object('ok',true,'count',n);
end $$;
create function wonder_private.mine(a wonder_private.applications) returns jsonb language sql stable set search_path='' as $$
  select jsonb_build_object('id',a.id,'number',a.number,'submitted_at',a.submitted_at,'version',a.version,'revision',a.revision,'answers',a.draft,
    'video',wonder_private.video_info(coalesce(a.video_id,(select v.id from wonder_private.videos v where v.app_id=a.id and v.state in ('ready','processing') and v.expires_at>now() order by v.created_at desc limit 1))),'resubmit_until',a.resubmit_until,'entry_pay',a.entry_pay,
    'first_result',case when a.first_at<=now() then a.first_result end,'final_result',case when a.final_at<=now() then a.final_result end,
    'interview_reply',case when a.first_at<=now() then a.interview_reply end,
    'slot',case when a.first_result='passed' and a.first_at<=now() then (select jsonb_build_object('name',name,'starts_at',starts_at) from wonder_private.groups where id=a.slot_id) end,
    'tuition_pay',case when a.final_result='passed' and a.final_at<=now() then a.tuition_pay end,
    'reply',case when a.final_at<=now() then a.reply end,'reply_due',case when a.final_at<=now() then a.reply_due end,
    'class',case when a.final_at<=now() then (select name from wonder_private.groups where id=a.class_id) end,
    'enrolled',a.enrollment_id is not null,'completed',a.completed_at,'refund_state',a.refund_state,'refund_amount',a.refund_amount,
    'care',(select jsonb_build_object('starts_on',starts_on,'ends_on',ends_on) from wonder_private.care where app_id=a.id))
$$;
create function wonder_private.application(act text,p jsonb,u uuid) returns jsonb language plpgsql set search_path='' as $$
declare g wonder_private.programs; a wonder_private.applications; v wonder_private.videos; f jsonb:=p->'answers'; repair boolean; open_edit boolean;
begin
  select * into strict g from wonder_private.programs where id=(p->>'program')::uuid and phase<>'draft' for share;
  if act='start' and wonder_private.is_open(g) then
    insert into wonder_private.applications(program_id,member_id) values(g.id,u) on conflict(program_id,member_id) do nothing;
  end if;
  select * into a from wonder_private.applications where program_id=g.id and member_id=u for update;
  if a.id is null then if act='start' then return 'null'; end if; raise exception '지원서를 먼저 열어 주세요.'; end if;
  if act='start' then return wonder_private.mine(a); end if;
  if act='respond' then
    if p->>'kind'='interview' and a.first_result='passed' and a.first_at<=now() and a.slot_id is not null and p->>'value' in ('attending','change','declined') then
      update wonder_private.applications set interview_reply=p->>'value' where id=a.id;
    elsif p->>'kind'='registration' and a.final_result='passed' and a.final_at<=now() and (a.reply_due is null or a.reply_due>=now())
      and a.enrollment_id is null and p->>'value' in ('accepted','declined') and a.reply is distinct from 'declined' then
      update wonder_private.applications set reply=p->>'value' where id=a.id;
    else raise exception '응답할 수 있는 기간과 대상을 확인해 주세요.'; end if;
    return '{"ok":true}';
  end if;
  -- 완료 요청 재전송 시 기존 접수증을 돌려준다. 수정 제출은 새 버전을 명시한다.
  if act='submit' and a.version>0 and (p->>'expected_version')::int=a.version-1
    and a.video_id=(p->>'video')::uuid and a.draft=f then return wonder_private.mine(a); end if;
  repair:=coalesce(a.resubmit_until>now(),false);
  open_edit:=wonder_private.is_open(g) and a.first_result is null and (a.version=0 or coalesce((g.policy->>'edit')::boolean,false));
  if not (open_edit or repair) then raise exception '접수 또는 보완 제출 기한이 지났습니다.'; end if;
  if act='draft' then
    if a.version>0 or not open_edit then raise exception '제출 후에는 수정본을 최종 제출해 주세요.'; end if;
    if length(f::text)>80000 or jsonb_typeof(f) is distinct from 'object' then raise exception '지원서 분량을 확인해 주세요.'; end if;
    update wonder_private.applications set draft=f,revision=revision+1 where id=a.id and revision=(p->>'revision')::int returning * into a;
    if not found then raise exception 'conflict' using errcode='40001'; end if;
  elsif act='submit' then
    if (p->>'expected_version')::int is distinct from a.version or (p->>'revision')::int is distinct from a.revision then raise exception 'conflict' using errcode='40001'; end if;
    if repair and a.version>0 and not open_edit then f:=a.draft; end if;
    if length(f::text)>80000 or coalesce((p->>'consent')::boolean,false) is not true then raise exception '지원 내용과 심사 이용 동의를 확인해 주세요.'; end if;
    perform wonder_private.valid_answers(f,g.policy);
    select * into v from wonder_private.videos where id=(p->>'video')::uuid and app_id=a.id and state in ('processing','ready') and expires_at>now();
    if v.id is null then raise exception '전송이 확인된 영상을 선택해 주세요.'; end if;
    if repair and a.version>0 and v.id=a.video_id then raise exception '보완할 새 영상을 제출해 주세요.'; end if;
    insert into wonder_private.versions(app_id,version,answers,policy,video_id) values(a.id,a.version+1,f,g.policy,v.id);
    update wonder_private.applications set draft=f,number=coalesce(number,nextval('wonder_private.app_numbers')),version=version+1,
      revision=revision+1,video_id=v.id,submitted_at=coalesce(submitted_at,now()),resubmit_until=null where id=a.id returning * into a;
  else raise exception '지원 요청을 확인해 주세요.'; end if;
  return wonder_private.mine(a);
end $$;
-- 비디오 공급자 키는 서버 함수만 다룬다. 브라우저는 다른 지원서의 주소를 지정할 수 없다.
create function wonder_private.video_action(act text,p jsonb,u uuid) returns jsonb language plpgsql set search_path='' as $$
declare a wonder_private.applications; g wonder_private.programs; v wonder_private.videos; method text:=p->>'method';
begin
  if act='video_reserve' then
    select * into strict a from wonder_private.applications where id=(p->>'app')::uuid and member_id=u for update;
    select * into strict g from wonder_private.programs where id=a.program_id;
    if not (wonder_private.is_open(g) and a.first_result is null and (a.version=0 or coalesce((g.policy->>'edit')::boolean,false)) or coalesce(a.resubmit_until>now(),false)) then raise exception '영상 접수 기한을 확인해 주세요.'; end if;
    if method not in ('youtube','file') or not coalesce((g.policy->'methods') ? method,false) then raise exception '허용되지 않은 제출 방식입니다.'; end if;
    if (select count(*) from wonder_private.videos where app_id=a.id and created_at>now()-interval '1 hour')>=12 then raise exception '최근 업로드가 많습니다. 잠시 후 다시 시도해 주세요.'; end if;
    if method='file' and (p->>'bytes' is null or (p->>'bytes')::bigint not between 1 and (g.policy->>'video_mb')::bigint*1048576) then raise exception '영상 파일 크기를 확인해 주세요.'; end if;
    insert into wonder_private.videos(app_id,youtube_id,bytes,expires_at) values(a.id,case when method='youtube' then p->>'youtube_id' end,
      (p->>'bytes')::bigint,now()+make_interval(days=>(g.policy->>'retention_days')::int)) returning * into v;
    return jsonb_build_object('id',v.id,'seconds',g.policy->'video_seconds','expires_at',v.expires_at);
  end if;
  select * into strict v from wonder_private.videos where id=(p->>'id')::uuid and expires_at>now();
  select * into strict a from wonder_private.applications where id=v.app_id;
  if not (a.member_id=u or public.is_admin() or
      (exists(select 1 from wonder_private.assignments where app_id=a.id and member_id=u)
        or exists(select 1 from wonder_private.groups where id=a.class_id and teacher=u))
      and exists(select 1 from wonder_private.versions where app_id=a.id and video_id=v.id)) then
    raise exception '영상을 열 권한이 없습니다.' using errcode='42501'; end if;
  return jsonb_build_object('id',v.id,'provider_id',v.provider_id,'youtube_id',v.youtube_id,'expires_at',v.expires_at,'state',v.state);
end $$;
create function public.wonder_video_update(p_id uuid,p_provider text,p_state text,p_duration numeric default null)
returns void language plpgsql security definer set search_path='' as $$
begin
  update wonder_private.videos v set provider_id=coalesce(v.provider_id,p_provider),
    state=case when p_duration>(g.policy->>'video_seconds')::numeric+0.5 then 'error' else p_state end,duration=coalesce(p_duration,v.duration)
    from wonder_private.applications a join wonder_private.programs g on g.id=a.program_id
    where v.app_id=a.id and v.id=p_id and (v.provider_id is null or v.provider_id=p_provider) and v.expires_at>now();
  if not found then raise exception '영상 연결을 확인해 주세요.'; end if;
end $$;
revoke all on function public.wonder_video_update(uuid,text,text,numeric) from public,anon,authenticated;
grant execute on function public.wonder_video_update(uuid,text,text,numeric) to service_role;
create function wonder_private.review(act text,p jsonb,u uuid) returns jsonb language plpgsql set search_path='' as $$
declare a wonder_private.applications; ver wonder_private.versions; g wonder_private.programs; r wonder_private.reviews;
  stage_key text:=p->>'stage'; marks jsonb:=p->'marks'; item jsonb; x jsonb; adm boolean:=public.is_admin(); permitted boolean;
begin
  select * into strict a from wonder_private.applications where id=(p->>'app')::uuid and version>0 for update;
  permitted:=adm or exists(select 1 from wonder_private.assignments where app_id=a.id and member_id=u);
  if not permitted or (not adm and a.entry_pay<>'confirmed') then raise exception '배정된 지원자가 아닙니다.' using errcode='42501'; end if;
  select * into strict ver from wonder_private.versions where app_id=a.id and version=a.version;
  if stage_key not in ('video','interview') or stage_key is null or (stage_key='interview' and a.first_result is distinct from 'passed') then raise exception '전형을 확인해 주세요.'; end if;
  select * into r from wonder_private.reviews where app_id=a.id and version=a.version and member_id=u and stage=stage_key;
  if act='review_save' and stage_key='video' and coalesce((p->>'done')::boolean,false) and not exists(select 1 from wonder_private.videos where id=ver.video_id and state='ready' and expires_at>now()) then raise exception '재생 가능한 영상을 확인한 뒤 심사를 완료해 주세요.'; end if;
  if act='review_get' then
    return jsonb_build_object('app',a.id,'program',a.program_id,'number',a.number,'version',a.version,'answers',ver.answers - array['phone','email','payer'],
      'video',wonder_private.video_info(ver.video_id),'rubric',ver.policy->'rubric','review',case when r.revision is not null then to_jsonb(r) end,
      'previous',case when adm or stage_key='interview' then (select coalesce(jsonb_agg(jsonb_build_object('stage',s.stage,'marks',s.marks,'question',s.notes->>'question','recommendation',s.recommendation) order by s.updated_at),'[]')
        from wonder_private.reviews s where s.app_id=a.id and s.version=a.version and s.done and (adm or s.stage='video')) end);
  end if;
  if (p->>'version')::int is distinct from a.version or coalesce(r.revision,0) is distinct from (p->>'revision')::int then raise exception 'conflict' using errcode='40001'; end if;
  if jsonb_typeof(marks) is distinct from 'object' or jsonb_typeof(p->'notes') is distinct from 'object' or length((p->'notes')::text)>20000
    or p->>'recommendation' not in ('recommend','hold','reject') then raise exception '평가 내용을 확인해 주세요.'; end if;
  if (p->>'done')::boolean and (p->>'recommendation' is null or p->>'recommendation'='') then raise exception '추천 의견을 선택해 주세요.'; end if;
  if marks - array(select value->>'label' from jsonb_array_elements(ver.policy->'rubric')) <> '{}' then raise exception '평가표에 없는 항목입니다.'; end if;
  for item in select value from jsonb_array_elements(ver.policy->'rubric') loop
    if (p->>'done')::boolean and not marks ? (item->>'label') then raise exception '모든 평가 항목을 입력해 주세요.'; end if;
    if marks ? (item->>'label') and (coalesce(marks->>(item->>'label'),'') !~ '^\d{1,3}$' or (marks->>(item->>'label'))::int>(item->>'max')::int) then raise exception '배점 범위 안에서 입력해 주세요.'; end if;
  end loop;
  insert into wonder_private.reviews values(a.id,a.version,u,stage_key,marks,p->'notes',p->>'recommendation',coalesce((p->>'flag')::boolean,false),
    coalesce((p->>'done')::boolean,false),1,now()) on conflict(app_id,version,member_id,stage) do update set marks=excluded.marks,notes=excluded.notes,
    recommendation=excluded.recommendation,flag=excluded.flag,done=excluded.done,revision=wonder_private.reviews.revision+1,updated_at=now() returning * into r;
  return jsonb_build_object('revision',r.revision,'done',r.done);
end $$;
create function wonder_private.queue(p jsonb,u uuid) returns jsonb language sql stable set search_path='' as $$
  select coalesce(jsonb_agg(to_jsonb(row) order by row.number),'[]') from (
    select a.id,a.number,a.draft->>'name' as name,a.version,a.entry_pay,
      coalesce(r.done,false) done,coalesce(r.flag,false) flag,r.recommendation,
      (select state from wonder_private.videos where id=a.video_id) video_state
    from wonder_private.applications a left join wonder_private.reviews r on r.app_id=a.id and r.version=a.version and r.member_id=u and r.stage=p->>'stage'
    where a.program_id=(p->>'program')::uuid and a.version>0 and a.entry_pay='confirmed'
      and (p->>'stage'='video' or p->>'stage'='interview' and a.first_result='passed')
      and (public.is_admin() or exists(select 1 from wonder_private.assignments where app_id=a.id and member_id=u))
  ) row
$$;
create function wonder_private.roster(gid uuid) returns jsonb language sql stable set search_path='' as $$
  select coalesce(jsonb_agg(to_jsonb(r) order by r.number nulls last),'[]') from (
    select a.id,a.number,a.version,a.draft->>'name' name,a.draft->>'payer' payer,a.draft->>'months' months,a.draft->>'availability' availability,
      jsonb_array_length(history.items) attempts,a.entry_pay,a.tuition_pay,a.submitted_at,a.first_result,a.first_at,a.final_result,a.final_at,
      case when coalesce(a.draft->>'months','') ~ '^\d{1,3}$' then (a.draft->>'months')::int>=(g.policy->>'min_months')::int and jsonb_array_length(history.items)>=(g.policy->>'min_attempts')::int else false end qualified,
      (select h->>'stage' from jsonb_array_elements(history.items) h where h->>'stage' is not null order by
        case when h->>'stage' ~ '최종.*합격' then 6 when h->>'stage' ~ '최종|임원' then 5 when h->>'stage' ~ '대면|실무|2차' then 4 when h->>'stage' ~ '영상|1차' then 3 when h->>'stage' ~ '서류' then 2 else 1 end desc limit 1) furthest,
      a.reply,a.reply_due,a.slot_id,a.class_id,a.interview_reply,a.attendance,a.enrollment_id,a.completed_at,a.refund_state,a.refund_amount,
      (select state from wonder_private.videos where id=a.video_id) video_state,
      (select count(*) from wonder_private.assignments where app_id=a.id) assigned,
      (select coalesce(jsonb_agg(m.name order by m.name),'[]') from wonder_private.assignments x join public.members m on m.id=x.member_id where x.app_id=a.id) reviewers,
      s.reviewed,s.score,s.disagreement
    from wonder_private.applications a join wonder_private.programs g on g.id=a.program_id
    cross join lateral (select case when jsonb_typeof(a.draft->'history')='array' then a.draft->'history' else '[]'::jsonb end items) history
    cross join lateral (select count(*) filter(where v.done) reviewed,round(avg((select sum(value::numeric) from jsonb_each_text(v.marks))) filter(where v.done),1) score,
      count(distinct v.recommendation) filter(where v.done)>1 or coalesce(bool_or(v.flag),false) disagreement
      from wonder_private.reviews v join wonder_private.assignments x on x.app_id=v.app_id and x.member_id=v.member_id
      where v.app_id=a.id and v.version=a.version and v.stage='video') s where a.program_id=gid) r
$$;
create function wonder_private.decision(act text,p jsonb,u uuid) returns jsonb language plpgsql set search_path='' as $$
declare g wonder_private.programs; a wonder_private.applications; gr wonder_private.groups; until_at timestamptz:=(p->>'at')::timestamptz;
  val text:=p->>'value'; dt date; eid uuid; course uuid; move_on date; last_day date;
begin
  if not public.is_admin() then raise exception '관리자만 처리할 수 있습니다.' using errcode='42501'; end if;
  select * into strict g from wonder_private.programs where id=(select program_id from wonder_private.applications where id=(p->>'app')::uuid) for update;
  select * into strict a from wonder_private.applications where id=(p->>'app')::uuid and version>0 for update;
  if act='assign' then
    if not exists(select 1 from wonder_private.reviewers where program_id=g.id and member_id=(p->>'member')::uuid) then raise exception '기수에 등록된 심사위원을 선택해 주세요.'; end if;
    if coalesce((p->>'replace')::boolean,false) then delete from wonder_private.assignments where app_id=a.id; end if;
    insert into wonder_private.assignments values(a.id,(p->>'member')::uuid) on conflict do nothing;
  elsif act='payment' then
    if val not in ('pending','confirmed','investigate','returned') or val is null then raise exception '입금 상태를 확인해 주세요.'; end if;
    if p ? 'matched_amount' then
      if val<>'confirmed' or (p->>'matched_amount')::numeric is distinct from (g.policy->>(case when p->>'kind'='entry' then 'entry_fee' else 'tuition' end))::numeric
        or regexp_replace(trim(p->>'matched_name'),'[[:space:]]','','g') is distinct from regexp_replace(trim(a.draft->>'payer'),'[[:space:]]','','g')
        or (select count(*) from wonder_private.applications x where x.program_id=g.id and x.version>0 and (p->>'kind'='entry' or x.final_result='passed')
          and regexp_replace(trim(x.draft->>'payer'),'[[:space:]]','','g')=regexp_replace(trim(a.draft->>'payer'),'[[:space:]]','','g'))<>1
      then raise exception '이름·금액을 다시 대조한 뒤 개별 확인해 주세요.'; end if;
    end if;
    if p->>'kind'='entry' then update wonder_private.applications set entry_pay=val where id=a.id;
    elsif p->>'kind'='tuition' and a.final_result='passed' then update wonder_private.applications set tuition_pay=val where id=a.id;
    else raise exception '입금 종류와 선발 단계를 확인해 주세요.'; end if;
  elsif act='reopen' then
    if until_at is null or until_at<=now() or a.first_result is not null then raise exception '결과를 확정하기 전 보완 기한을 지정해 주세요.'; end if;
    update wonder_private.applications set resubmit_until=until_at where id=a.id;
  elsif act='decide' then
    if val not in ('passed','failed','waiting','hold') or val is null then raise exception '결과를 선택해 주세요.'; end if;
    if p->>'stage'='first' then
      if (a.final_result is not null or a.slot_id is not null) and val is distinct from a.first_result then raise exception '이미 후속 전형이 진행 중입니다.'; end if;
      update wonder_private.applications set first_result=val,first_at=until_at,resubmit_until=null where id=a.id;
    elsif p->>'stage'='final' and a.first_result='passed' and a.entry_pay='confirmed' then
      if until_at is not null and (a.first_at is null or a.first_at>until_at) then raise exception '최종 발표 시각은 1차 발표 이후로 정해 주세요.'; end if;
      if a.enrollment_id is not null and (val is distinct from a.final_result or until_at is distinct from a.final_at) then raise exception '등록된 지원자의 발표를 수정할 수 없습니다.'; end if;
      if val='passed' and (select count(*) from wonder_private.applications where program_id=g.id and final_result='passed' and reply is distinct from 'declined' and id<>a.id)>=(g.policy->>'seats')::int then raise exception '선발 정원을 초과합니다.'; end if;
      update wonder_private.applications set final_result=val,final_at=until_at,reply_due=(p->>'due')::timestamptz,
        reply=case when final_result is distinct from val then null else reply end where id=a.id;
    else raise exception '1차 합격 및 신청비 확인이 필요합니다.'; end if;
  elsif act='interview_attendance' then
    if val not in ('present','absent') or val is null or a.slot_id is null then raise exception '면접 배정과 참석 상태를 확인해 주세요.'; end if;
    update wonder_private.applications set attendance=val where id=a.id;
  elsif act in ('place_slot','place_class') then
    select * into strict gr from wonder_private.groups where id=(p->>'group')::uuid and program_id=g.id
      and kind=case when act='place_slot' then 'slot' else 'class' end for update;
    if a.first_result is distinct from 'passed' then raise exception '1차 합격자만 배정할 수 있습니다.'; end if;
    if (select count(*) from wonder_private.applications where id<>a.id and (slot_id=gr.id or class_id=gr.id))>=gr.capacity then raise exception '남은 자리가 없습니다.'; end if;
    if act='place_slot' then update wonder_private.applications set slot_id=gr.id,interview_reply=case when slot_id=gr.id then interview_reply end where id=a.id;
    else
      if a.final_result is distinct from 'passed' or a.final_at is null or a.final_at>now() or a.reply is distinct from 'accepted' or a.tuition_pay<>'confirmed' then raise exception '합격 발표·등록 수락·수강료 확인 후 배정할 수 있습니다.'; end if;
      if a.class_id=gr.id then return '{"ok":true}'; end if;
      if a.completed_at is not null or a.refund_state is not null then raise exception '완주 또는 환급 승인 이후에는 교육 반을 변경할 수 없습니다.'; end if;
      dt:=(g.policy->>'training_start')::date;
      if dt is null then raise exception '교육 시작일을 지정해 주세요.'; end if;
      last_day:=dt+7*(g.policy->>'weeks')::int-1;move_on:=greatest(dt,least(last_day,(now() at time zone 'Asia/Seoul')::date));
      course:=gr.course_id;
      if course is null then insert into academy_private.courses(title) values(g.name||' · '||gr.name) returning id into course; update wonder_private.groups set course_id=course where id=gr.id; end if;
      if gr.teacher is not null then insert into academy_private.staff values(course,gr.teacher) on conflict do nothing; end if;
      if a.enrollment_id is not null then
        insert into wonder_private.class_history values(a.id,a.enrollment_id,a.class_id,move_on-1)
          on conflict(app_id,enrollment_id) do update set through_on=excluded.through_on;
        update academy_private.enrollments set status='completed' where id=a.enrollment_id;
        select h.enrollment_id into eid from wonder_private.class_history h join academy_private.enrollments e on e.id=h.enrollment_id
          where h.app_id=a.id and e.course_id=course and e.starts_on=move_on;
        if eid is not null then
          delete from wonder_private.class_history where app_id=a.id and enrollment_id=eid;
          update academy_private.enrollments set status='active' where id=eid;
        else
          insert into academy_private.enrollments(course_id,member_id,display_name,starts_on,ends_on,legacy_id)
            values(course,a.member_id,a.draft->>'name',move_on,last_day,'wonder-move:'||a.id||':'||gen_random_uuid()) returning id into eid;
        end if;
      else insert into academy_private.enrollments(course_id,member_id,display_name,starts_on,ends_on,legacy_id)
        values(course,a.member_id,a.draft->>'name',dt,dt+((g.policy->>'weeks')::int*7-1),'wonder-class:'||a.id) returning id into eid; end if;
      update wonder_private.applications set class_id=gr.id,enrollment_id=eid where id=a.id;
    end if;
  else raise exception '지원자 처리 항목을 확인해 주세요.'; end if;
  insert into wonder_private.events(program_id,app_id,actor,action,detail) values(g.id,a.id,u,act,p-'app');
  return '{"ok":true}';
end $$;
create table wonder_private.task_exceptions(
  app_id uuid not null references wonder_private.applications on delete cascade, task_id uuid not null references academy_private.tasks on delete cascade,
  reason text not null check(length(trim(reason))>0), primary key(app_id,task_id)
);
alter table wonder_private.task_exceptions enable row level security;
revoke all on wonder_private.task_exceptions from public,anon,authenticated;
create table wonder_private.optional_tasks(program_id uuid not null references wonder_private.programs,task_id uuid not null references academy_private.tasks on delete cascade,primary key(program_id,task_id));
alter table wonder_private.optional_tasks enable row level security;
revoke all on wonder_private.optional_tasks from public,anon,authenticated;
create function wonder_private.progress(a wonder_private.applications,g wonder_private.programs) returns jsonb language sql stable set search_path='' as $$
  with week_rows as (
    select i week,w.attendance,w.report,w.report_at,w.consent_at,w.exception_note,w.correction,
      nullif(g.policy->'report_deadlines'->>(i-1),'')::timestamptz deadline
    from generate_series(1,(g.policy->>'weeks')::int) i left join wonder_private.weeks w on w.app_id=a.id and w.week=i
  ), tasks as (
    select distinct on (t.id) t.id,t.title,t.due_at,submitted.ontime or e.task_id is not null as ok,e.reason,
      not exists(select 1 from wonder_private.optional_tasks o where o.program_id=g.id and o.task_id=t.id) as required
    from wonder_private.class_periods(a) en join academy_private.tasks t on t.course_id=en.course_id
    cross join lateral (select count(*)>0 has_work,coalesce(bool_or(v.submitted_at<=t.due_at),false) ontime from academy_private.work w join academy_private.versions v on v.work_id=w.id
      where w.task_id=t.id and w.enrollment_id=en.enrollment_id) submitted
    left join wonder_private.task_exceptions e on e.app_id=a.id and e.task_id=t.id
    where (t.due_at at time zone 'Asia/Seoul')::date between en.starts_on and en.ends_on or submitted.has_work or e.task_id is not null
    order by t.id,ok desc
  ), totals as (
    select (select count(*) from week_rows where attendance in ('present','excused')) present,
      (select count(*) from week_rows where report_at is not null and (report_at<=deadline or exception_note is not null)) reports,
      (select count(*) from tasks where required and ok) tasks_done,(select count(*) from tasks where required) tasks_total,
      (select count(*) from week_rows) week_count
  ) select to_jsonb(totals)||jsonb_build_object('weeks',coalesce((select jsonb_agg(to_jsonb(w) order by week) from week_rows w),'[]'),
    'tasks',coalesce((select jsonb_agg(to_jsonb(t) order by due_at) from tasks t),'[]'),
    'eligible',a.enrollment_id is not null and a.tuition_pay='confirmed' and present=week_count and reports=week_count and tasks_done=tasks_total and tasks_total>0
      and g.policy->>'refund' is not null and (now() at time zone 'Asia/Seoul')::date>=(g.policy->>'training_start')::date+7*week_count::int-1)
    from totals
$$;
create function wonder_private.training(act text,p jsonb,u uuid) returns jsonb language plpgsql set search_path='' as $$
declare a wonder_private.applications; g wonder_private.programs; w int:=(p->>'week')::int; adm boolean:=public.is_admin();
  teacher boolean; own boolean; progress jsonb; v jsonb; textval text; care_id uuid; start_day date; end_day date; course uuid; eid uuid;
begin
  if act in ('task_required','refund') and adm then perform 1 from wonder_private.programs pr join wonder_private.applications x on x.program_id=pr.id where x.id=(p->>'app')::uuid for update of pr; end if;
  select * into strict a from wonder_private.applications where id=(p->>'app')::uuid and enrollment_id is not null for update;
  select * into strict g from wonder_private.programs where id=a.program_id;
  teacher:=adm or exists(select 1 from wonder_private.groups gr where gr.id=a.class_id and gr.teacher=u);
  own:=a.member_id=u;
  if not (teacher or own) then raise exception '담당 수강생이 아닙니다.' using errcode='42501'; end if;
  if act in ('attendance','exception','task_exception','guidance','complete','refund','care','care_extend') and not teacher then raise exception '담당 권한이 필요합니다.' using errcode='42501'; end if;
  if act in ('complete','refund','care','care_extend','task_required','feature') and not adm then raise exception '관리자 승인이 필요합니다.' using errcode='42501'; end if;
  if act in ('report','correct','consent','outcome') and not own then raise exception '본인만 제출할 수 있습니다.' using errcode='42501'; end if;
  if act in ('attendance','exception','report','correct','consent') and (w is null or w not between 1 and (g.policy->>'weeks')::int) then raise exception '주차를 확인해 주세요.'; end if;
  if act='training' then
    return wonder_private.progress(a,g)||jsonb_build_object('student',a.draft->>'name','can_teach',teacher,'own',own,'admin',adm,
      'receipt',wonder_private.mine(a)-'answers','baseline',a.draft-'phone'-'email'-'payer','video',wonder_private.video_info(a.video_id),
      'services',coalesce((select jsonb_object_agg(k,wonder_private.service_end(g.policy,c,k)) from wonder_private.care c cross join unnest(array['lecture','challenge','study','essay','video','mock']) k where c.app_id=a.id),'{}'),
      'service_courses',coalesce((select jsonb_object_agg(key,true) from jsonb_each(coalesce(g.policy->'care_services','{}')) where value->>'course' is not null),'{}'),
      'guidance',a.teaching_note,'diagnostics',case when teacher then coalesce((select jsonb_agg(jsonb_build_object(
        'stage',r.stage,'strength',r.notes->>'strength','improve',r.notes->>'improve','growth',r.notes->>'growth') order by r.stage,r.updated_at)
        from wonder_private.reviews r where r.app_id=a.id and r.version=a.version and r.done),'[]') else '[]'::jsonb end,
      'training_videos',coalesce((select jsonb_agg(jsonb_build_object('id',v.media_id,'title',t.title,'at',v.submitted_at) order by v.submitted_at desc)
        from academy_private.work w join academy_private.versions v on v.work_id=w.id join academy_private.tasks t on t.id=w.task_id join academy_private.media m on m.id=v.media_id
        where w.enrollment_id in (select cp.enrollment_id from wonder_private.class_periods(a) cp) and m.mime like 'video/%' and m.expires_at>now() and m.status='ready'),'[]'),
      'outcomes',coalesce((select jsonb_agg(to_jsonb(o) order by recorded_at desc) from wonder_private.outcomes o where app_id=a.id),'[]'));
  elsif act='guidance' then
    if length(trim(coalesce(p->>'note',''))) not between 1 and 4000 then raise exception '공유할 지도 방향을 작성해 주세요.'; end if;
    if coalesce(p->>'previous','')<>coalesce(a.teaching_note,'') then raise exception 'conflict' using errcode='40001'; end if;
    update wonder_private.applications set teaching_note=trim(p->>'note') where id=a.id;
  elsif act='report' then
    if a.refund_state is not null then raise exception '환급 승인 후에는 후기 동의 여부를 변경할 수 있습니다.'; end if;
    v:=p->'report';
    foreach textval in array array['summary','review','change','goal'] loop
      if length(trim(coalesce(v->>textval,''))) not between 1 and 4000 then raise exception '주간 리포트 네 문항을 작성해 주세요.'; end if;
    end loop;
    insert into wonder_private.weeks(app_id,week,report,report_at,consent_at) values(a.id,w,v,now(),case when (p->>'consent')::boolean then now() end)
      on conflict(app_id,week) do update set report=excluded.report,report_at=case when wonder_private.weeks.report=excluded.report then wonder_private.weeks.report_at else now() end,
      consent_at=excluded.consent_at;
  elsif act='consent' then
    update wonder_private.weeks set consent_at=case when (p->>'consent')::boolean then now() end where app_id=a.id and week=w and report is not null;
  elsif act='correct' then
    if length(trim(coalesce(p->>'reason',''))) not between 1 and 500 then raise exception '확인할 내용을 적어 주세요.'; end if;
    insert into wonder_private.weeks(app_id,week,correction) values(a.id,w,p->>'reason') on conflict(app_id,week) do update set correction=excluded.correction;
  elsif act='attendance' then
    if p->>'value' not in ('present','absent','excused') or p->>'value' is null or (p->>'value'='excused' and nullif(trim(p->>'reason'),'') is null) then raise exception '출결과 예외 사유를 확인해 주세요.'; end if;
    insert into wonder_private.weeks(app_id,week,attendance) values(a.id,w,p->>'value') on conflict(app_id,week) do update set attendance=excluded.attendance,correction=null;
  elsif act='exception' then
    if nullif(trim(p->>'reason'),'') is null then raise exception '인정 사유를 입력해 주세요.'; end if;
    update wonder_private.weeks set exception_note=trim(p->>'reason'),correction=null where app_id=a.id and week=w and report_at is not null;
    if not found then raise exception '제출된 리포트를 선택해 주세요.'; end if;
  elsif act='task_exception' then
    if not exists(select 1 from academy_private.tasks t join wonder_private.class_periods(a) e on e.course_id=t.course_id where t.id=(p->>'task')::uuid) then raise exception '수강 이력에 있는 과제를 선택해 주세요.'; end if;
    insert into wonder_private.task_exceptions values(a.id,(p->>'task')::uuid,trim(p->>'reason')) on conflict(app_id,task_id) do update set reason=excluded.reason;
  elsif act='task_required' then
    if not exists(select 1 from academy_private.tasks t join academy_private.enrollments e on e.course_id=t.course_id where e.id=a.enrollment_id and t.id=(p->>'task')::uuid) then raise exception '소속 반 과제를 선택해 주세요.'; end if;
    if exists(select 1 from wonder_private.applications where class_id=a.class_id and refund_state is not null) then raise exception '환급 승인 후에는 이 반의 필수 과제 기준을 변경할 수 없습니다.'; end if;
    if (p->>'required')::boolean is true then delete from wonder_private.optional_tasks where program_id=g.id and task_id=(p->>'task')::uuid;
    else insert into wonder_private.optional_tasks values(g.id,(p->>'task')::uuid) on conflict do nothing; end if;
  elsif act='feature' then
    update wonder_private.weeks set featured=(p->>'value')::boolean where app_id=a.id and week=w and report_at is not null;
    if not found then raise exception '제출된 주간 리포트를 선택해 주세요.'; end if;
  elsif act='outcome' then
    if least(length(trim(coalesce(p->>'airline',''))),length(trim(coalesce(p->>'round',''))),length(trim(coalesce(p->>'stage',''))))=0 then raise exception '항공사·회차·전형 결과를 입력해 주세요.'; end if;
    insert into wonder_private.outcomes(app_id,airline,round_name,stage) values(a.id,left(trim(p->>'airline'),60),left(trim(p->>'round'),80),left(trim(p->>'stage'),80))
    on conflict(app_id,airline,round_name) do update set stage=excluded.stage,recorded_at=now();
  elsif act='complete' then
    if nullif(trim(p->>'reason'),'') is null then raise exception '완주 확인 근거를 입력해 주세요.'; end if;
    if (now() at time zone 'Asia/Seoul')::date<(g.policy->>'training_start')::date+7*(g.policy->>'weeks')::int-1 then raise exception '교육 기간이 끝난 뒤 완주를 승인해 주세요.'; end if;
    update wonder_private.applications set completed_at=coalesce(completed_at,now()) where id=a.id;
    if coalesce(g.policy->>'care_mode','manual')<>'manual' then
      start_day:=case g.policy->>'care_mode' when 'date' then (g.policy->>'care_start')::date when 'next' then (now() at time zone 'Asia/Seoul')::date+1 else (now() at time zone 'Asia/Seoul')::date end;
      perform wonder_private.training('care',jsonb_build_object('app',a.id,'start',start_day),u);
    end if;
  elsif act='refund' then
    if p->>'value'='approved' and a.refund_state is null then
      progress:=wonder_private.progress(a,g);
      if (progress->>'eligible')::boolean is not true then raise exception '미충족 항목과 예외 기록을 확인해 주세요.'; end if;
      update wonder_private.applications set refund_state='approved',refund_amount=(g.policy->>'refund')::int where id=a.id;
    elsif p->>'value'='paid' and a.refund_state='approved' and nullif(trim(p->>'reference'),'') is not null then
      update wonder_private.applications set refund_state='paid',refund_at=now(),refund_ref=p->>'reference' where id=a.id;
    elsif a.refund_state is distinct from (p->>'value') then raise exception '승인 상태 및 실제 이체 확인번호를 확인해 주세요.'; end if;
  elsif act='care' then
    if a.completed_at is null then raise exception '완주 승인 후 이용 권한을 부여해 주세요.'; end if;
    if exists(select 1 from wonder_private.care where app_id=a.id) then return '{"ok":true}'; end if;
    course:=(g.policy->>'care_course')::uuid; start_day:=(p->>'start')::date;
    end_day:=coalesce((p->>'end')::date,(start_day+make_interval(months=>(g.policy->>'care_months')::int))::date-1);
    if course is null or start_day is null or end_day<start_day then raise exception '기존 올케어 수업과 이용 기간을 지정해 주세요.'; end if;
    select id into eid from academy_private.enrollments where course_id=course and member_id=a.member_id and starts_on=start_day and status='active';
    if eid is null then insert into academy_private.enrollments(course_id,member_id,display_name,starts_on,ends_on,legacy_id)
      values(course,a.member_id,a.draft->>'name',start_day,end_day,'wonder-care:'||a.id) returning id into eid;
    else update academy_private.enrollments set ends_on=case when ends_on is null then null else greatest(ends_on,end_day) end where id=eid; end if;
    insert into wonder_private.care values(a.id,start_day,end_day,eid);
    perform wonder_private.sync_services(a,g);
  elsif act='care_extend' then
    end_day:=(p->>'end')::date;
    select ends_on,course_enrollment into start_day,eid from wonder_private.care where app_id=a.id for update;
    if start_day is null or end_day is null or end_day<start_day then raise exception '현재 종료일 이후 날짜를 지정해 주세요.'; end if;
    if end_day=start_day then return '{"ok":true}'; end if;
    update wonder_private.care set ends_on=end_day where app_id=a.id;
    update academy_private.enrollments set ends_on=greatest(ends_on,end_day) where id=eid and ends_on is not null;
    perform wonder_private.sync_services(a,g);
  else raise exception '교육 처리 항목을 확인해 주세요.'; end if;
  insert into wonder_private.events(program_id,app_id,actor,action,detail) values(g.id,a.id,u,act,p - array['report','app']);
  return '{"ok":true}';
end $$;
-- 기존 재학생 번호 승인과 원더몬크 기간 권한을 함께 판정한다. 기존 명단과 이용 기간은 덮어쓰지 않는다.
create function wonder_private.care_until() returns date language sql stable security definer set search_path='' as $$
  select max(c.ends_on) from wonder_private.care c join wonder_private.applications a on a.id=c.app_id
  join public.members m on m.id=a.member_id where m.id=auth.uid() and m.verified_at is not null and (now() at time zone 'Asia/Seoul')::date between c.starts_on and c.ends_on
$$;
create or replace function public.monc_is_student() returns boolean language sql stable security definer set search_path='' as $$
  select exists(select 1 from public.members m join public.academy_students s on s.phone_norm=public.monc_norm_phone(m.phone)
    where m.id=auth.uid() and m.verified_at is not null and s.status='approved' and s.valid_until>=current_date) or wonder_private.care_until() is not null
$$;
create or replace function public.my_student_status() returns jsonb language sql stable security definer set search_path='' as $$
  with m as (select * from public.members where id=auth.uid()), care as (select wonder_private.care_until() until_on)
  select jsonb_build_object('student',coalesce((s.status='approved' and s.valid_until>=current_date),false) or c.until_on is not null,
    'status',case when c.until_on is not null then 'approved' when s.status='approved' and (s.valid_until is null or s.valid_until<current_date) then 'expired' else s.status end,
    'until',case when c.until_on is null then s.valid_until else greatest(c.until_on,case when s.status='approved' then s.valid_until end) end,
    'verified',coalesce(m.verified_at is not null,false))
  from care c left join m on true left join public.academy_students s on m.verified_at is not null and s.phone_norm=public.monc_norm_phone(m.phone)
$$;
create function wonder_private.dispatch(p_action text,p jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare u uuid:=wonder_private.user_id(); adm boolean:=public.is_admin(); gid uuid; result jsonb;
begin
  if p_action='notice_read' then
    update wonder_private.notices n set read_at=coalesce(read_at,now()) from wonder_private.applications a
      where n.id=(p->>'id')::uuid and n.app_id=a.id and a.member_id=u and n.visible_at<=now();
    return jsonb_build_object('ok',found);
  end if;
  if p_action='home' then return jsonb_build_object('admin',adm,'notices',wonder_private.inbox(u),
    'programs',coalesce((select jsonb_agg(to_jsonb(g) order by g.created_at desc) from wonder_private.programs g where adm),'[]'),
    'desks',coalesce((select jsonb_agg(jsonb_build_object('id',g.id,'name',g.name,'slug',g.slug) order by g.created_at desc) from wonder_private.programs g
      where adm or exists(select 1 from wonder_private.reviewers where program_id=g.id and member_id=u) or exists(select 1 from wonder_private.groups where program_id=g.id and teacher=u)),'[]'),
    'mine',coalesce((select jsonb_agg(jsonb_build_object('id',a.id,'slug',g.slug,'name',g.name,'number',a.number,'enrolled',a.enrollment_id is not null) order by g.created_at desc)
      from wonder_private.applications a join wonder_private.programs g on g.id=a.program_id where a.member_id=u),'[]')); end if;
  if p_action in ('clone','settings','people','group','reviewer','distribute') then return wonder_private.manage(p_action,p,u); end if;
  if p_action in ('draft','submit','start','respond') then return wonder_private.application(p_action,p,u); end if;
  if p_action in ('assign','payment','reopen','decide','place_slot','place_class','interview_attendance') then return wonder_private.decision(p_action,p,u); end if;
  if p_action in ('review_get','review_save') then return wonder_private.review(p_action,p,u); end if;
  if p_action in ('video_reserve','video_access') then return wonder_private.video_action(p_action,p,u); end if;
  if p_action in ('training','report','consent','correct','attendance','exception','task_exception','task_required','feature','guidance','complete','refund','care','care_extend','outcome') then return wonder_private.training(p_action,p,u); end if;
  gid:=(p->>'program')::uuid;
  if p_action in ('retention_preview','retention_purge') then
    if not coalesce(adm,false) then raise exception '관리자 권한이 필요합니다.' using errcode='42501'; end if;
    return wonder_private.expired_records(gid,p_action='retention_purge',p->>'check',u);
  end if;
  if p_action='queue' then return wonder_private.queue(p,u); end if;
  if p_action='students' then return coalesce((select jsonb_agg(jsonb_build_object('id',a.id,'name',a.draft->>'name','class',gr.name,'completed',a.completed_at,
    'refund',a.refund_state,'amount',a.refund_amount,'eligible',wonder_private.progress(a,g)->'eligible','care',exists(select 1 from wonder_private.care c where c.app_id=a.id)) order by gr.name,a.number)
    from wonder_private.applications a join wonder_private.groups gr on gr.id=a.class_id join wonder_private.programs g on g.id=a.program_id where a.program_id=gid and (adm or gr.teacher=u)),'[]'); end if;
  if not adm then raise exception '관리자 권한이 필요합니다.' using errcode='42501'; end if;
  if p_action='archive' then return coalesce((select jsonb_agg(jsonb_build_object('app',a.id,'name',a.draft->>'name','week',i,'report',w.report,'at',w.report_at,'consent',w.consent_at is not null,'featured',coalesce(w.featured,false)) order by i,a.number)
    from wonder_private.applications a join wonder_private.programs g on g.id=a.program_id cross join lateral generate_series(1,(g.policy->>'weeks')::int) i
    left join wonder_private.weeks w on w.app_id=a.id and w.week=i where a.program_id=gid and a.enrollment_id is not null),'[]'); end if;
  if p_action='auto_slots' then
    perform 1 from wonder_private.programs where id=gid for update;
    return wonder_private.auto_slots(gid,u);
  end if;
  if p_action='desk' then return jsonb_build_object('program',(select to_jsonb(g) from wonder_private.programs g where id=gid),'rows',wonder_private.roster(gid),
    'reviewers',coalesce((select jsonb_agg(jsonb_build_object('id',m.id,'name',m.name,'assigned',s.n,'finished',s.done) order by m.name)
      from wonder_private.reviewers r join public.members m on m.id=r.member_id cross join lateral (
        select count(*) n,count(v.app_id) done from wonder_private.assignments x join wonder_private.applications a on a.id=x.app_id
        left join wonder_private.reviews v on v.app_id=a.id and v.version=a.version and v.member_id=r.member_id and v.stage='video' and v.done
        where x.member_id=r.member_id and a.program_id=gid and a.entry_pay='confirmed') s where r.program_id=gid),'[]'),
    'groups',coalesce((select jsonb_agg(to_jsonb(x) order by x.kind,x.name) from wonder_private.groups x where program_id=gid),'[]'),
    'courses',coalesce((select jsonb_agg(jsonb_build_object('id',id,'name',title) order by title) from academy_private.courses),'[]')); end if;
  if p_action='public_reviews' then return coalesce((select jsonb_agg(jsonb_build_object('week',w.week,'review',w.report->>'review','consent_at',w.consent_at) order by w.consent_at desc)
    from wonder_private.weeks w join wonder_private.applications a on a.id=w.app_id where a.program_id=gid and w.consent_at is not null),'[]'); end if;
  raise exception '알 수 없는 요청입니다.';
end $$;
revoke all on all functions in schema wonder_private from public,anon,authenticated,service_role;
grant execute on function wonder_private.catalog(text) to anon,authenticated;
grant execute on function wonder_private.dispatch(text,jsonb) to authenticated;
create function public.wonder_api(p_action text,p jsonb default '{}') returns jsonb language sql security invoker set search_path='' as $$
  select wonder_private.dispatch(p_action,p)
$$;
revoke all on function public.wonder_api(text,jsonb),public.wonder_catalog(text) from public,anon,authenticated;
grant execute on function public.wonder_api(text,jsonb) to authenticated;
grant execute on function public.wonder_catalog(text) to anon,authenticated;
-- 파기 대상 영상은 회원 탈퇴 후에도 공급자 삭제 작업만 남긴다.
create table wonder_private.video_deletions(provider_id text primary key);
alter table wonder_private.video_deletions enable row level security;
revoke all on wonder_private.video_deletions from public,anon,authenticated;
create function wonder_private.queue_deleted_video() returns trigger language plpgsql security definer set search_path='' as $$
begin
  if old.provider_id is not null then insert into wonder_private.video_deletions values(old.provider_id) on conflict do nothing; end if;
  return old;
end $$;
revoke all on function wonder_private.queue_deleted_video() from public,anon,authenticated;
create trigger wonder_before_video_delete before delete on wonder_private.videos for each row execute function wonder_private.queue_deleted_video();
create function public.wonder_cleanup_queue() returns jsonb language plpgsql security definer set search_path='' as $$
begin
  if not coalesce(public.is_admin(),false) and coalesce(nullif(current_setting('request.jwt.claims',true),''),'{}')::jsonb->>'role' is distinct from 'service_role'
  then raise exception '관리자 권한이 필요합니다.' using errcode='42501'; end if;
  update wonder_private.videos v set youtube_id=null,state='error' where v.youtube_id is not null and
    (v.expires_at<=now() or (v.created_at<now()-interval '1 day' and not exists(select 1 from wonder_private.versions s where s.video_id=v.id)));
  insert into wonder_private.video_deletions
    select v.provider_id from wonder_private.videos v where v.provider_id is not null and (v.expires_at<=now() or
      (v.created_at<now()-interval '1 day' and not exists(select 1 from wonder_private.versions s where s.video_id=v.id)))
    on conflict do nothing;
  return coalesce((select jsonb_agg(provider_id) from (select provider_id from wonder_private.video_deletions order by provider_id limit 50) s),'[]');
end $$;
create function public.wonder_cleanup_done(p_provider text) returns void language sql security definer set search_path='' as $$
  update wonder_private.videos set provider_id=null,state='error' where provider_id=p_provider;
  delete from wonder_private.video_deletions where provider_id=p_provider;
$$;
revoke all on function public.wonder_cleanup_queue(),public.wonder_cleanup_done(text) from public,anon,authenticated;
grant execute on function public.wonder_cleanup_queue() to authenticated,service_role;
grant execute on function public.wonder_cleanup_done(text) to service_role;
-- 알림은 공개할 시각과 전송 결과를 따로 기록한다. 결과·심사 자료를 이메일에 싣지 않는다.
create table wonder_private.notices(
  id uuid primary key default gen_random_uuid(), app_id uuid not null references wonder_private.applications on delete cascade,
  kind text not null, title text not null, visible_at timestamptz not null, read_at timestamptz,
  mail_state text not null default 'off', attempts int not null default 0, lease uuid, retry_at timestamptz, unique(app_id,kind)
);
alter table wonder_private.notices enable row level security;
revoke all on wonder_private.notices from public,anon,authenticated;
create index wonder_mail_due on wonder_private.notices(visible_at,retry_at) where mail_state in ('pending','sending','failed');
create function wonder_private.notice_for(a wonder_private.applications,k text,t text,release_at timestamptz) returns void language plpgsql set search_path='' as $$
declare enabled boolean;
begin
  if release_at is null then delete from wonder_private.notices where app_id=a.id and kind=k; return; end if;
  select coalesce((policy->>'email_enabled')::boolean,false) into enabled from wonder_private.programs where id=a.program_id;
  insert into wonder_private.notices(app_id,kind,title,visible_at,mail_state) values(a.id,k,t,release_at,case when enabled then 'pending' else 'off' end)
    on conflict(app_id,kind) do update set id=gen_random_uuid(),title=excluded.title,visible_at=excluded.visible_at,read_at=null,mail_state=excluded.mail_state,attempts=0,lease=null,retry_at=null;
end $$;
create function wonder_private.announce() returns trigger language plpgsql security definer set search_path='' as $$
begin
  if old.submitted_at is null and new.submitted_at is not null then perform wonder_private.notice_for(new,'application','지원서 접수 완료',now()); end if;
  if old.entry_pay is distinct from new.entry_pay then perform wonder_private.notice_for(new,'payment','신청비 입금 확인',case when new.entry_pay='confirmed' then now() end); end if;
  if old.first_at is distinct from new.first_at or old.first_result is distinct from new.first_result then
    perform wonder_private.notice_for(new,'first','1차 전형 결과 발표',new.first_at); end if;
  if old.slot_id is distinct from new.slot_id or old.first_at is distinct from new.first_at then
    perform wonder_private.notice_for(new,'slot','대면면접 일정 안내',case when new.slot_id is not null and new.first_at is not null and new.first_result='passed' then greatest(now(),new.first_at) end); end if;
  if old.final_at is distinct from new.final_at or old.final_result is distinct from new.final_result then perform wonder_private.notice_for(new,'final','최종 전형 결과 발표',new.final_at); end if;
  if old.class_id is distinct from new.class_id then perform wonder_private.notice_for(new,'class','클래스 배정 결과',case when new.class_id is not null then now() end); end if;
  if old.resubmit_until is distinct from new.resubmit_until then perform wonder_private.notice_for(new,'repair','영상 보완 제출 요청',case when new.resubmit_until>now() then now() end); end if;
  return new;
end $$;
create trigger wonder_notify after update on wonder_private.applications for each row execute function wonder_private.announce();
create function wonder_private.inbox(u uuid) returns jsonb language sql stable set search_path='' as $$
  select coalesce(jsonb_agg(to_jsonb(x) order by x.visible_at desc),'[]') from (
    select n.id,n.title,n.visible_at,n.read_at,g.slug,g.name,case when n.kind like 'task-%' or n.kind like 'week-%' then a.id end training_app from wonder_private.notices n join wonder_private.applications a on a.id=n.app_id
    join wonder_private.programs g on g.id=a.program_id where a.member_id=u and n.visible_at<=now() order by n.visible_at desc limit 30) x
$$;
revoke all on function wonder_private.inbox(uuid),wonder_private.announce(),wonder_private.notice_for(wonder_private.applications,text,text,timestamptz) from public,anon,authenticated;
create function public.wonder_mail_claim() returns jsonb language plpgsql security definer set search_path='' as $$
declare jobs jsonb;
begin
  with available as (select id from wonder_private.notices n where visible_at between now()-interval '23 hours' and now() and attempts<5
    and exists(select 1 from wonder_private.applications a join wonder_private.programs g on g.id=a.program_id where a.id=n.app_id and (g.policy->>'email_enabled')::boolean)
    and mail_state in ('pending','sending','failed') and coalesce(retry_at,'-infinity')<=now() order by visible_at limit 25 for update skip locked),
  claimed as (update wonder_private.notices n set mail_state='sending',attempts=attempts+1,lease=gen_random_uuid(),retry_at=now()+interval '5 minutes'
    from available x where n.id=x.id returning n.*)
  select coalesce(jsonb_agg(jsonb_build_object('id',c.id,'lease',c.lease,'member',a.member_id,'slug',g.slug,'program',g.name,'title',c.title,'training_app',case when c.kind like 'task-%' or c.kind like 'week-%' then a.id end)),'[]') into jobs
   from claimed c join wonder_private.applications a on a.id=c.app_id join wonder_private.programs g on g.id=a.program_id; return jobs;
end $$;
create function public.wonder_mail_result(p_id uuid,p_lease uuid,p_sent boolean) returns void language sql security definer set search_path='' as $$
  update wonder_private.notices set mail_state=case when p_sent then 'sent' else 'failed' end,lease=null,retry_at=now()+interval '15 minutes'
    where id=p_id and lease=p_lease and mail_state='sending'
$$;
revoke all on function public.wonder_mail_claim(),public.wonder_mail_result(uuid,uuid,boolean) from public,anon,authenticated;
grant execute on function public.wonder_mail_claim(),public.wonder_mail_result(uuid,uuid,boolean) to service_role;
create function public.wonder_mail_valid(p_id uuid,p_lease uuid) returns boolean language sql stable security definer set search_path='' as $$
  select exists(select 1 from wonder_private.notices n join wonder_private.applications a on a.id=n.app_id join wonder_private.programs g on g.id=a.program_id
    where n.id=p_id and n.lease=p_lease and n.mail_state='sending' and n.visible_at<=now() and (g.policy->>'email_enabled')::boolean)
$$;
revoke all on function public.wonder_mail_valid(uuid,uuid) from public,anon,authenticated;
grant execute on function public.wonder_mail_valid(uuid,uuid) to service_role;
create function wonder_private.auto_slots(gid uuid,u uuid) returns jsonb language plpgsql set search_path='' as $$
declare a record; slot uuid; n int:=0;
begin
  for a in select id from wonder_private.applications where program_id=gid and first_result='passed' and slot_id is null order by number loop
    select g.id into slot from wonder_private.groups g cross join lateral (select count(*) used from wonder_private.applications where slot_id=g.id) x
      where g.program_id=gid and g.kind='slot' and x.used<g.capacity order by x.used::numeric/g.capacity,g.starts_at,g.id limit 1;
    exit when slot is null;
    perform wonder_private.decision('place_slot',jsonb_build_object('app',a.id,'group',slot),u); n:=n+1;
  end loop; return jsonb_build_object('count',n);
end $$;
revoke all on function wonder_private.auto_slots(uuid,uuid) from public,anon,authenticated;
create function wonder_private.expired_records(gid uuid,purge boolean,expected text,u uuid) returns jsonb language plpgsql set search_path='' as $$
declare g wonder_private.programs; ids uuid[]; fingerprint text; n int;
begin
  select * into strict g from wonder_private.programs where id=gid for update;
  select coalesce(array_agg(a.id order by a.id),'{}'::uuid[]) into ids from wonder_private.applications a
    left join wonder_private.care c on c.app_id=a.id
    where a.program_id=g.id and g.phase='finished' and g.policy->>'record_days' is not null
    and a.refund_state is distinct from 'approved' and (a.completed_at is null or c.app_id is not null)
    and greatest(g.closes_at,a.submitted_at,a.first_at,a.final_at,a.resubmit_until,a.reply_due,a.completed_at,a.refund_at,
      case when a.enrollment_id is not null then (((g.policy->>'training_start')::date+7*(g.policy->>'weeks')::int)::timestamp at time zone 'Asia/Seoul') end,
      ((c.ends_on+1)::timestamp at time zone 'Asia/Seoul'))+make_interval(days=>(g.policy->>'record_days')::int)<=now();
  n:=cardinality(ids);fingerprint:=md5(g.id::text||'/'||g.revision::text||'/'||array_to_string(ids,','));
  if purge then
    if expected is distinct from fingerprint then raise exception '대상이 변경되었습니다. 만료 건수를 다시 확인해 주세요.'; end if;
    delete from wonder_private.applications where id=any(ids);
    if n>0 then insert into wonder_private.events(program_id,actor,action,detail) values(g.id,u,'retention_purge',jsonb_build_object('count',n)); end if;
  end if;
  return jsonb_build_object('count',n,'check',fingerprint);
end $$;
revoke all on function wonder_private.expired_records(uuid,boolean,text,uuid) from public,anon,authenticated;
create function public.wonder_refresh_reminders() returns int language plpgsql security definer set search_path='' as $$
declare n int;
begin
  with enrolled as (
    select a.id,a.enrollment_id,e.course_id,e.starts_on,e.ends_on,g.id gid,g.policy from wonder_private.applications a
    join wonder_private.programs g on g.id=a.program_id join academy_private.enrollments e on e.id=a.enrollment_id
    where a.completed_at is null and a.refund_state is null and e.status='active' and (now() at time zone 'Asia/Seoul')::date<=e.ends_on
  ), due as (
    select e.id,'task-'||t.id kind,'필수 과제 제출 확인 · '||t.title title,e.policy from enrolled e
    join academy_private.tasks t on t.course_id=e.course_id and (t.due_at at time zone 'Asia/Seoul')::date between e.starts_on and e.ends_on and t.due_at<=now()
    where not exists(select 1 from wonder_private.optional_tasks o where o.program_id=e.gid and o.task_id=t.id)
    and not exists(select 1 from wonder_private.task_exceptions x where x.app_id=e.id and x.task_id=t.id)
    and not exists(select 1 from academy_private.work w join academy_private.versions v on v.work_id=w.id where w.task_id=t.id and w.enrollment_id=e.enrollment_id)
    union all
    select e.id,'week-'||d.i,'주간 리포트 제출 확인 · '||d.i||'주차',e.policy from enrolled e
    cross join lateral jsonb_array_elements_text(coalesce(e.policy->'report_deadlines','[]')) with ordinality d(deadline,i)
    where nullif(d.deadline,'')::timestamptz<=now() and not exists(select 1 from wonder_private.weeks w where w.app_id=e.id and w.week=d.i and w.report_at is not null)
  ) insert into wonder_private.notices(app_id,kind,title,visible_at,mail_state) select id,kind,title,now(),case when (policy->>'email_enabled')::boolean then 'pending' else 'off' end
    from due on conflict(app_id,kind) do nothing;
  get diagnostics n=row_count;return n;
end $$;
revoke all on function public.wonder_refresh_reminders() from public,anon,authenticated;
grant execute on function public.wonder_refresh_reminders() to service_role;
create function wonder_private.service_end(policy jsonb,c wonder_private.care,k text) returns date language sql immutable set search_path='' as $$
  select case when policy->'care_services'->k->>'months' is null then c.ends_on
    when (policy->'care_services'->k->>'months')::int>0 then least(c.ends_on,(c.starts_on+make_interval(months=>(policy->'care_services'->k->>'months')::int))::date-1) end
$$;
create function wonder_private.sync_services(a wonder_private.applications,g wonder_private.programs) returns void language plpgsql set search_path='' as $$
declare c wonder_private.care; k text; v jsonb; end_day date;
begin
  select * into strict c from wonder_private.care where app_id=a.id;
  for k,v in select key,value from jsonb_each(coalesce(g.policy->'care_services','{}')) loop
    end_day:=wonder_private.service_end(g.policy,c,k);
    if v->>'course' is null or end_day is null then continue; end if;
    insert into academy_private.enrollments(course_id,member_id,display_name,starts_on,ends_on,legacy_id)
      values((v->>'course')::uuid,a.member_id,a.draft->>'name',c.starts_on,end_day,'wonder-service:'||a.id||':'||k)
      on conflict(course_id,member_id,starts_on) where member_id is not null do update set ends_on=case when academy_private.enrollments.ends_on is null then null else greatest(academy_private.enrollments.ends_on,excluded.ends_on) end
      where academy_private.enrollments.status='active';
    if not found then raise exception '같은 시작일의 종료된 수강 기록을 확인해 주세요.'; end if;
  end loop;
end $$;
-- 기존 재학생 및 일반 결제는 기존 상품 정책을 따른다. 기수가 제한한 무료 신청만 서버에서 확인한다.
create function wonder_private.check_free_benefit() returns trigger language plpgsql security definer set search_path='' as $$
declare k text; today date:=(now() at time zone 'Asia/Seoul')::date;
begin
  if new.payment_status is distinct from 'free' or auth.uid() is null or new.member_id is distinct from auth.uid() then return new; end if;
  if new.lecture_id is not null then k:='lecture';
  elsif exists(select 1 from jsonb_array_elements(case when jsonb_typeof(new.challenges)='array' then new.challenges else '[]'::jsonb end) item where item ? 'challenge' and item ? 'round') then k:='challenge';
  else return new; end if;
  if wonder_private.care_until() is null or exists(select 1 from public.members m join public.academy_students s on s.phone_norm=public.monc_norm_phone(m.phone)
    where m.id=auth.uid() and m.verified_at is not null and s.status='approved' and s.valid_until>=current_date) then return new; end if;
  if not exists(select 1 from wonder_private.care c join wonder_private.applications a on a.id=c.app_id join wonder_private.programs g on g.id=a.program_id
    where a.member_id=auth.uid() and today between c.starts_on and wonder_private.service_end(g.policy,c,k)) then raise exception '이 서비스의 올케어 이용 기간을 확인해 주세요.'; end if;
  return new;
end $$;
create trigger wonder_service_check before insert on public.applications for each row execute function wonder_private.check_free_benefit();
revoke all on function wonder_private.service_end(jsonb,wonder_private.care,text),wonder_private.sync_services(wonder_private.applications,wonder_private.programs),wonder_private.check_free_benefit() from public,anon,authenticated;
commit;
