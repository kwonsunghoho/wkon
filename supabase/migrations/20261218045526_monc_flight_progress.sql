-- 같은 채용 캘린더를 사용한다. 기존 회차는 명시적으로 선택하기 전까지 비노출.
begin;
alter table public.recruit_rounds
 add column official_url text,
 add column track_results boolean not null default false,
 add constraint flight_url_ok check(not track_results or (
   official_url is not null and length(official_url)<=600 and official_url ~ '^https://[a-zA-Z0-9-]+([.][a-zA-Z0-9-]+)+([/?#][^[:space:]]*)?$'
   and stages @> '[{"key":"apply"}]'::jsonb));
create schema flight_private;
revoke all on schema flight_private from public,anon,authenticated,service_role;
grant usage on schema flight_private to authenticated;
create table flight_private.editors(
 staff_id uuid primary key, member_id uuid not null unique
);
-- 최초 두 기출 검수 직무의 현재 계정만 고정한다. 권한 변경 시 자동 승계하지 않는다.
insert into flight_private.editors
 select distinct a.id,a.member_id from monc_access.active_staff a join monc_access.grants g on a.id=g.staff_id and a.member_id=g.member_id
 where a.work and g.capability in ('transfer','register') and g.revoked_at is null and g.granted_at<=now() and (g.expires_at is null or g.expires_at>now());
do $$begin if (select count(*) from flight_private.editors)<>2 then raise exception '기출 검수자 확인 필요';end if;end$$;

create table flight_private.closed_roster(
 round_id uuid references public.recruit_rounds on delete cascade, member_id uuid references public.members on delete cascade,
 labels text[] not null,primary key(round_id,member_id)
);
create table flight_private.entries(
 member_id uuid references public.members on delete cascade,
 round_id uuid references public.recruit_rounds,
 applied boolean not null, revision int not null default 1,
 groups_at_entry text[] not null,
 updated_at timestamptz not null default now(),
 primary key(member_id,round_id)
);
create table flight_private.outcomes(
 id uuid primary key default gen_random_uuid(),
 member_id uuid not null,round_id uuid not null,stage text not null,
 status text not null check(status in ('waiting','failed','pending','verified','retry')),
 revision int not null default 1,
 seen_by uuid, decided_at timestamptz, reason text,
 detected jsonb not null default '{}',interview jsonb not null default '{}', recall text not null default '', consent boolean not null default false,
 updated_at timestamptz not null default now(),
 unique(member_id,round_id,stage),
 foreign key(member_id,round_id) references flight_private.entries on delete cascade
);
create table flight_private.evidence(
 outcome_id uuid primary key references flight_private.outcomes on delete cascade,
 image bytea not null check(octet_length(image) between 100 and 1500000 and substring(image from 1 for 3)=decode('ffd8ff','hex')),
 submitted_at timestamptz not null default now(), purge_on date
);
create table flight_private.questions(
 id uuid primary key default gen_random_uuid(), outcome_id uuid not null references flight_private.outcomes on delete cascade,
 question text not null check(length(question) between 2 and 350),
 decision text not null default 'pending' check(decision in ('pending','published','excluded')),
 edited text, reviewer uuid, reviewed_at timestamptz
);
create table flight_private.reports(
 enrollment_id uuid references academy_private.enrollments on delete cascade,
 month_number int, from_day date not null,until_day date not null, payload jsonb not null, created_at timestamptz default now(),
 primary key(enrollment_id,month_number)
);
create index flight_round_entries on flight_private.entries(round_id);
create index flight_by_stage on flight_private.outcomes(round_id,stage,status);
create index flight_question_outcome on flight_private.questions(outcome_id);
do $$declare s text;begin
 foreach s in array array['editors','closed_roster','entries','outcomes','evidence','questions','reports'] loop
  execute format('alter table flight_private.%I enable row level security',s);
 end loop;
end$$;

create function flight_private.today() returns date language sql stable set search_path='' as $$
 select (now() at time zone 'Asia/Seoul')::date
$$;
-- 8주 수업 종료와 수강권 만료는 구분한다. 일반 수강 등록은 과정 길이에 제한을 두지 않는다.
create view flight_private.students as
 with enrolled as (
  select e.member_id,c.title as label from academy_private.enrollments e join academy_private.courses c on c.id=e.course_id
   where e.status='active' and flight_private.today()>=e.starts_on and (e.ends_on is null or e.ends_on>=flight_private.today())
    and not monc_access.wonder(c.id) and c.title !~ '^(\[운영 테스트\]|.*검증 전용 수업$)'
 ), legacy as (
  select a.member_id,'기존 재학생' as label from public.academy_students a
   join public.members m on m.id=a.member_id and m.verified_at is not null and public.monc_norm_phone(m.phone)=a.phone_norm
   where a.status='approved' and a.valid_until>=flight_private.today()
   and not exists(select 1 from enrolled e where e.member_id=a.member_id)
 )
 select u.member_id,m.name,array_agg(distinct u.label order by u.label) groups
 from (select * from enrolled union all select * from legacy) u join public.members m on m.id=u.member_id
 where m.archived_at is null and m.agreed_at is not null group by u.member_id,m.name;

create function flight_private.guard_round() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if new.track_results and (exists(select 1 from jsonb_array_elements(new.stages) z group by trim(z->>'name') having count(*)>1)
  or exists(select 1 from jsonb_array_elements(new.stages) z where nullif(trim(z->>'name'),'') is null)) then raise exception 'unique_stage_names';end if;
 if tg_op='UPDATE' and exists(select 1 from flight_private.entries e where e.round_id=old.id) and
  (new.airline<>old.airline or exists(select 1 from flight_private.outcomes o where o.round_id=old.id
   and not exists(select 1 from jsonb_array_elements(new.stages) s where s->>'name'=o.stage and s->>'key' not in ('result','intake'))))
  then raise exception 'used_stage';end if;
 if tg_op='UPDATE' and old.published and old.track_results and not(new.track_results and new.published) then
  delete from flight_private.closed_roster where round_id=old.id;
  insert into flight_private.closed_roster select old.id,s.member_id,s.groups from flight_private.students s;
 end if;
 return new;
end$$;
create trigger protect_flight_round before insert or update on public.recruit_rounds for each row execute function flight_private.guard_round();

create function flight_private.can_edit() returns boolean language sql stable set search_path='' as $$
 select exists(select 1 from flight_private.editors e join monc_access.active_staff a on a.id=e.staff_id and e.member_id=a.member_id
  where a.member_id=auth.uid() and a.work) and monc_access.allowed('plan_class')
$$;
create function flight_private.schedule(p jsonb) returns jsonb language sql immutable set search_path='' as $$
 select jsonb_strip_nulls(jsonb_build_object(
 'day',case when p->>'day' ~ '^20[0-9]{2}-[0-9]{2}-[0-9]{2}$' then (p->>'day')::date end,
 'time',case when p->>'time' ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' then p->>'time' end,
 'place',nullif(left(trim(p->>'place'),100),''),
 'team',nullif(left(trim(p->>'team'),20),'')))
$$;

create function flight_private.mine() returns jsonb language sql stable set search_path='' as $$
 select jsonb_build_object('eligible',exists(select 1 from flight_private.students where member_id=auth.uid()),
 'entries',coalesce((select jsonb_agg(jsonb_build_object('round',e.round_id,'applied',e.applied,'revision',e.revision,
  'title',r.title,'airline',r.airline,'open',r.published and r.track_results,'started',r.started_on,
  'outcomes',coalesce((select jsonb_agg(jsonb_build_object('id',o.id,'stage',o.stage,'status',o.status,'reason',o.reason,'revision',o.revision,
   'interview',case when o.status='verified' then o.interview end,'recall',o.recall,'consent',o.consent,
   'questions',(select string_agg(q.question,chr(10) order by q.question) from flight_private.questions q where q.outcome_id=o.id))
   order by o.updated_at desc) from flight_private.outcomes o where o.member_id=e.member_id and o.round_id=e.round_id),'[]'))
 order by r.started_on desc) from flight_private.entries e join public.recruit_rounds r on r.id=e.round_id where e.member_id=auth.uid()),'[]'))
$$;
create function flight_private.record(a text,p jsonb) returns jsonb language plpgsql set search_path='' as $$
declare uid uuid:=auth.uid();rid uuid:=(p->>'round')::uuid;st text:=p->>'stage';choice text:=p->>'status';
 labels text[]; rr public.recruit_rounds; en flight_private.entries; o flight_private.outcomes;
 k int:=coalesce((p->>'revision')::int,0); img bytea; opt boolean; line text;
begin
 select s.groups into labels from flight_private.students s where s.member_id=uid;
 if labels is null then raise exception 'not_current';end if;
 select * into rr from public.recruit_rounds where id=rid and published and track_results for share;
 if rr.id is null then raise exception 'season_closed';end if;
 perform pg_advisory_xact_lock(hashtextextended(uid::text||rid::text,0));
 select * into en from flight_private.entries where member_id=uid and round_id=rid for update;
 if a='entry' then
  if k<>coalesce(en.revision,0) then raise exception 'conflict';end if;
  if choice is null or choice not in ('applied','skip') or (choice='skip' and exists(select 1 from flight_private.outcomes where member_id=uid and round_id=rid))
   then raise exception 'has_result';end if;
  insert into flight_private.entries(member_id,round_id,applied,groups_at_entry) values(uid,rid,choice='applied',labels)
   on conflict(member_id,round_id) do update set applied=excluded.applied,revision=entries.revision+1,updated_at=now();
  return '{"ok":true}';
 end if;
 if en.applied is not true or not exists(select 1 from jsonb_array_elements(rr.stages) s where s->>'name'=st and s->>'key' not in ('result','intake'))
 then raise exception 'invalid_stage';end if;
 select * into o from flight_private.outcomes where member_id=uid and round_id=rid and stage=st for update;
 if k<>coalesce(o.revision,0) then raise exception 'conflict';end if;
 if a='result' then
  if exists(select 1 from flight_private.outcomes z where z.round_id=rid and z.member_id=uid and z.stage<>st and (
      (z.status='failed' and (select i from jsonb_array_elements(rr.stages) with ordinality v(x,i) where x->>'name'=z.stage)<(select i from jsonb_array_elements(rr.stages) with ordinality v(x,i) where x->>'name'=st))
      or (choice='failed' and (select i from jsonb_array_elements(rr.stages) with ordinality v(x,i) where x->>'name'=z.stage)>(select i from jsonb_array_elements(rr.stages) with ordinality v(x,i) where x->>'name'=st))
   )) then raise exception 'stage_order';end if;
  if choice is null or choice not in ('waiting','failed','pending') or o.status in ('verified','pending') then raise exception 'invalid_result';end if;
  if choice='pending' then
   if coalesce(length(p->>'jpeg'),0) not between 136 and 2000000 then raise exception 'photo_required';end if;
   img:=decode(p->>'jpeg','base64');
  end if;
  insert into flight_private.outcomes(member_id,round_id,stage,status,interview)
   values(uid,rid,st,choice,case when img is null then '{}'::jsonb else flight_private.schedule(p->'interview') end)
  on conflict(member_id,round_id,stage) do update set status=excluded.status,interview=excluded.interview,revision=outcomes.revision+1,
   seen_by=null,decided_at=null,reason=null,updated_at=now() returning * into o;
  update flight_private.outcomes set detected=case when img is null then '{}'::jsonb else jsonb_strip_nulls(jsonb_build_object(
   'airline',left(p#>>'{detected,airline}',35),'stage',left(p#>>'{detected,stage}',60),'result',left(p#>>'{detected,result}',10))) end where id=o.id;
  delete from flight_private.evidence where outcome_id=o.id;
  if img is not null then insert into flight_private.evidence(outcome_id,image) values(o.id,img);end if;
 elsif a='recall' then
  if o.id is null or length(p->>'recall')>5000 or length(p->>'questions')>3600 then raise exception 'invalid_recall';end if;
  opt:=coalesce((p->>'consent')::boolean,false);
  if not opt or not o.consent or coalesce(trim(p->>'questions'),'') is distinct from
   coalesce((select string_agg(q.question,chr(10) order by q.question) from flight_private.questions q where q.outcome_id=o.id),'') then
   delete from flight_private.questions where outcome_id=o.id;
   if opt then
    for line in select distinct trim(v) from regexp_split_to_table(p->>'questions',chr(10)) v where trim(v)<>'' loop
     if line ~ '[0-9]{3,}|@|https?://|[0-9]+[-. ][0-9]+[-. ][0-9]+' then raise exception 'private_question';end if;
     insert into flight_private.questions(outcome_id,question) values(o.id,line);
    end loop;
    if not exists(select 1 from flight_private.questions where outcome_id=o.id) then raise exception 'empty_questions';end if;
   end if;
  end if;
  update flight_private.outcomes set recall=trim(coalesce(p->>'recall','')),consent=opt,revision=revision+1,updated_at=now() where id=o.id;
 else raise exception 'invalid_action';end if;
 return '{"ok":true}';
end$$;

create function flight_private.stats(rid uuid,st text,grp text) returns jsonb language sql stable set search_path='' as $$
 with base as (
 select coalesce(s.member_id,e.member_id) uid,s.name,coalesce(e.groups_at_entry,s.groups) labels,e.applied,
  case when e.applied=false then 'skip' when e.applied is null then 'blank'
   when st is not null and e.applied and exists(select 1 from flight_private.outcomes z join public.recruit_rounds r on r.id=rid cross join lateral jsonb_array_elements(r.stages) with ordinality v(x,i) where z.member_id=e.member_id and z.round_id=rid and z.stage=v.x->>'name' and z.status='failed' and v.i<(select k from jsonb_array_elements(r.stages) with ordinality j(y,k) where j.y->>'name'=st)) then 'out'
   when st is not null then coalesce((select z.status from flight_private.outcomes z where z.round_id=rid and z.member_id=e.member_id and z.stage=st),'blank')
   when exists(select 1 from flight_private.outcomes z where z.round_id=rid and z.member_id=e.member_id and z.status='retry') then 'retry'
   when exists(select 1 from flight_private.outcomes z where z.round_id=rid and z.member_id=e.member_id and z.status='pending') then 'pending'
   else coalesce((select z.status from flight_private.outcomes z join public.recruit_rounds r on r.id=z.round_id
    cross join lateral jsonb_array_elements(r.stages) with ordinality v(x,i)
    where z.round_id=rid and z.member_id=e.member_id and v.x->>'name'=z.stage order by v.i desc limit 1),'applied') end as state
 from (
   select s0.* from flight_private.students s0 where exists(select 1 from public.recruit_rounds r where r.id=rid and r.published and r.track_results)
   union all
   select h.member_id,m.name,h.labels from flight_private.closed_roster h join public.members m on m.id=h.member_id
    where h.round_id=rid and m.archived_at is null and not exists(select 1 from public.recruit_rounds r where r.id=rid and r.published and r.track_results)
 ) s full join (select * from flight_private.entries where round_id=rid) e using(member_id)
 ), picked as (select * from base where state<>'out' and (grp is null or grp=any(labels))),
 totals as (select count(*) total,count(*) filter(where applied) applied,count(*) filter(where state='skip') skipped,
  count(*) filter(where state='blank') missing,count(*) filter(where state='waiting') waiting,
  count(*) filter(where state='applied') no_result,
  count(*) filter(where state='pending') pending,count(*) filter(where state='retry') retry,
  count(*) filter(where state='verified') passed,count(*) filter(where state='failed') failed,
  coalesce(jsonb_agg(jsonb_build_object('name',name,'groups',labels) order by name) filter(where state in ('blank','retry','applied') and name is not null),'[]') people
  from picked)
 select to_jsonb(t)||jsonb_build_object('rate',round(100.0*passed/nullif(passed+failed,0),1),
 'done',round(100.0*(total-missing-retry-no_result)/nullif(total,0),1),
 'groups',coalesce((select jsonb_agg(distinct v) from base cross join unnest(labels) v),'[]')) from totals t
$$;
create function flight_private.review(a text,p jsonb) returns jsonb language plpgsql set search_path='' as $$
declare rid uuid:=(p->>'round')::uuid; target uuid:=(p->>'id')::uuid; o flight_private.outcomes; good boolean;
 wording text:=trim(p->>'question'); editor boolean:=flight_private.can_edit(); why text:=nullif(trim(p->>'reason'),'');
begin
 if not monc_access.allowed('plan_class') then raise exception 'forbidden';end if;
 if a='overview' then return jsonb_build_object('eligible',(select count(*) from flight_private.students),'editor',editor);end if;
 if a='stats' then
  return flight_private.stats(rid,nullif(p->>'stage',''),nullif(p->>'group',''))||jsonb_build_object('editor',editor,
  'pending_rows',coalesce((select jsonb_agg(jsonb_build_object('id',z.id,'stage',z.stage,'name',m.name,'revision',z.revision,
    'interview',z.interview,'detected',z.detected,'at',z.updated_at) order by z.updated_at) from flight_private.outcomes z join public.members m on m.id=z.member_id
    where z.round_id=rid and z.status='pending' and m.archived_at is null),'[]'),
  'questions',case when editor then coalesce((select jsonb_agg(jsonb_build_object('id',q.id,'stage',z.stage,'body',q.question,'decision',q.decision,'edited',q.edited)
   order by q.decision,q.question) from flight_private.questions q join flight_private.outcomes z on q.outcome_id=z.id
   where z.round_id=rid and z.consent),'[]') else '[]'::jsonb end);
 elsif a='curate' then
  if not editor then raise exception 'forbidden';end if;
  if p->>'decision'='published' then
   if coalesce(length(wording),0) not between 2 and 350 or wording ~ '[0-9]{3,}|@|https?://|[0-9]+[-. ][0-9]+[-. ][0-9]+' then raise exception 'private_question';end if;
   perform pg_advisory_xact_lock(hashtextextended('question'||rid::text,0));
   if exists(select 1 from flight_private.questions q join flight_private.outcomes z on q.outcome_id=z.id where z.round_id=rid
     and q.decision='published' and q.id<>target and regexp_replace(q.edited,'[[:space:]?]','','g')=regexp_replace(wording,'[[:space:]?]','','g')) then raise exception 'duplicate_question';end if;
  elsif p->>'decision' is distinct from 'excluded' then raise exception 'bad_request';end if;
  update flight_private.questions q set decision=p->>'decision',edited=case when p->>'decision'='published' then wording end,reviewer=auth.uid(),reviewed_at=now()
   from flight_private.outcomes z where q.id=target and z.id=q.outcome_id and z.round_id=rid and z.consent and q.decision=p->>'prior';
  if not found then raise exception 'conflict';end if;
  return '{"ok":true}';
 end if;
 select * into o from flight_private.outcomes where id=target and status='pending' for update;
 if o.id is null or o.member_id=auth.uid() or o.revision is distinct from (p->>'revision')::int then raise exception 'conflict';end if;
 if a='proof' then return jsonb_build_object('image',(select encode(image,'base64') from flight_private.evidence where outcome_id=o.id));end if;
 if a<>'decide' or (p->>'status') is null or (p->>'status') not in ('verified','retry') then raise exception 'invalid_result';end if;
 good:=p->>'status'='verified';
 if not good and coalesce(length(why),0) not between 1 and 200 then raise exception 'need_reason';end if;
 if not exists(select 1 from flight_private.evidence where outcome_id=o.id) then raise exception 'photo_required';end if;
 update flight_private.outcomes set status=p->>'status',seen_by=auth.uid(),decided_at=now(),reason=case when not good then why end,
  interview=case when good then flight_private.schedule(p->'interview') else '{}'::jsonb end,revision=revision+1,updated_at=now() where id=o.id;
 update flight_private.evidence set purge_on=flight_private.today()+30 where outcome_id=o.id;
 return '{"ok":true}';
end$$;
-- 개강일 기준 달력 월을 반열린 구간으로 고정한다. 공개 전 강사 메모는 읽지 않는다.
create function flight_private.month_data(e academy_private.enrollments,d date,stop date) returns jsonb language plpgsql stable set search_path='' as $$
declare a timestamptz:=d::timestamp at time zone 'Asia/Seoul'; b timestamptz:=stop::timestamp at time zone 'Asia/Seoul';
 tasks jsonb; reviews jsonb; activity jsonb; n int; videos int;
begin
 select jsonb_build_object('total',count(*),'normal',count(*) filter(where x.late=false),'late',count(*) filter(where x.late),
  'missing',count(*) filter(where x.submitted_at is null),'rate',round(100.0*count(*) filter(where x.late=false)/nullif(count(*),0)))
 into tasks from academy_private.practice x where x.enrollment_id=e.id and x.due_at>=a and x.due_at<b;
 select count(*),count(*) filter(where t.kind='video') into n,videos
 from academy_private.versions v join academy_private.work w on w.id=v.work_id join academy_private.tasks t on t.id=w.task_id
 where w.enrollment_id=e.id and v.submitted_at>=a and v.submitted_at<b;
 select coalesce(jsonb_agg(jsonb_build_object('title',t.title,'text',r.body,'kind',t.kind,'decision',r.decision,'at',r.published_at)
  order by r.published_at desc),'[]') into reviews from academy_private.reviews r
 join academy_private.versions v on v.id=r.version_id join academy_private.work w on w.id=v.work_id
 join academy_private.tasks t on t.id=w.task_id where w.enrollment_id=e.id and r.published_at>=a and r.published_at<b;
 select jsonb_build_object('answers',(select count(*) from public.answers where member_id=e.member_id and
   (created_at>=a and created_at<b or updated_at>=a and updated_at<b) and nullif(trim(content),'') is not null),
 'stories',(select count(*) from public.sojae_materials where member_id=e.member_id and status='active' and
   (created_at>=a and created_at<b or updated_at>=a and updated_at<b)),
 'study',(select count(*) from monc_community.room_answers where user_id=e.member_id and created_at>=a and created_at<b),
 'study_notes',(select count(*) from monc_community.room_notes r join monc_community.room_answers w on w.id=r.answer_id
   where w.user_id=e.member_id and r.created_at>=a and r.created_at<b),
 'edits',(select count(*) from public.answer_polishes where member_id=e.member_id and created_at>=a and created_at<b),
 'submissions',n,'videos',videos,'feedback',jsonb_array_length(reviews)) into activity;
 if not exists(select 1 from jsonb_each_text(activity) x where x.value::int>0) then return null;end if;
 return jsonb_build_object('tasks',tasks,'activity',activity,'reviews',reviews);
end$$;

create function flight_private.rollup() returns int language plpgsql security definer set search_path='' as $$
declare e academy_private.enrollments; i int; d date; stop date; doc jsonb; n int:=0;
begin
 if not pg_try_advisory_xact_lock(hashtextextended('flight-month',0)) then return 0;end if;
 update flight_private.outcomes o set status='retry',reason='인증 대기 기간을 넘겨 캡처를 삭제했습니다. 다시 제출해 주세요.',
  interview='{}',detected='{}',revision=revision+1,updated_at=now()
  from flight_private.evidence v where o.id=v.outcome_id and o.status='pending' and v.submitted_at<now()-interval '30 days';
 delete from flight_private.evidence where purge_on<=flight_private.today() or (purge_on is null and submitted_at<now()-interval '30 days');
 for e in select y.* from academy_private.enrollments y join academy_private.terms t using(course_id)
  where y.status<>'revoked' and y.member_id is not null and y.ends_on>=flight_private.today()-7 and y.starts_on<flight_private.today()
 loop
  for i in 1..least(120,((e.ends_on-e.starts_on)/28)+1) loop
   d:=(e.starts_on+make_interval(months=>i-1))::date;
   stop:=(e.starts_on+make_interval(months=>i))::date;
   exit when stop>flight_private.today() or stop>e.ends_on+1;
   if exists(select 1 from flight_private.reports r where r.enrollment_id=e.id and r.month_number=i) then continue;end if;
   doc:=flight_private.month_data(e,d,stop);
   if doc is not null then
    insert into flight_private.reports(enrollment_id,month_number,from_day,until_day,payload) values(e.id,i,d,stop-1,doc);
    n:=n+1;
   end if;
  end loop;
 end loop;
 return n;
end$$;
create function flight_private.growth(eid uuid) returns jsonb language sql stable set search_path='' as $$
 select coalesce(jsonb_agg(jsonb_build_object('title',c.title,'month',r.month_number,'start',r.from_day,'end',r.until_day,
   'data',r.payload,'previous',prev.payload->'activity','previous_rate',prev.payload->'tasks'->'rate') order by r.until_day desc),'[]')
 from flight_private.reports r join academy_private.enrollments e on e.id=r.enrollment_id join academy_private.courses c on c.id=e.course_id
 left join flight_private.reports prev on prev.enrollment_id=r.enrollment_id and prev.month_number=r.month_number-1
 where e.status<>'revoked' and ((eid is null and e.member_id=auth.uid() and academy_private.access_end(e)>=flight_private.today())
   or (e.id=eid and monc_access.can_review(e.course_id,e.id)))
$$;
create function flight_private.dispatch(a text,p jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
begin
 if not exists(select 1 from public.members where id=auth.uid() and agreed_at is not null and archived_at is null) then raise exception 'forbidden';end if;
 case
 when a='mine' then return flight_private.mine();
 when a in ('entry','result','recall') then return flight_private.record(a,p);
 when a in ('overview','stats','proof','decide','curate') then return flight_private.review(a,p);
 when a='growth' then return flight_private.growth((p->>'enrollment')::uuid);
 when a='library' then
  return (select coalesce(jsonb_agg(jsonb_build_object('airline',r.airline,'title',r.title,'stage',z.stage,'question',q.edited)
    order by q.reviewed_at desc),'[]') from flight_private.questions q join flight_private.outcomes z on q.outcome_id=z.id
    join public.recruit_rounds r on z.round_id=r.id where q.decision='published' and z.consent and r.published);
 else raise exception 'invalid_action';end case;
end$$;
create function public.flight_api(action text,p jsonb default '{}') returns jsonb language sql security invoker set search_path='' as $$
 select flight_private.dispatch(action,p)
$$;
revoke all on all tables in schema flight_private from public,anon,authenticated,service_role;
revoke all on all functions in schema flight_private from public,anon,authenticated,service_role;
revoke all on function public.flight_api(text,jsonb) from public,anon,authenticated,service_role;
grant execute on function public.flight_api(text,jsonb),flight_private.dispatch(text,jsonb) to authenticated;
-- 00:15 서울. 월별 고유키로 중복을 막고 중단된 날도 다음 실행에 따라잡는다.
select cron.schedule('monc-flight-month','15 15 * * *','select flight_private.rollup()');
commit;
notify pgrst,'reload schema';
