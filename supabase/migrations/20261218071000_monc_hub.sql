-- 직원, 수강생, 강사의 공통 기능. 과거 명부와 기존 과제는 변경하지 않는다.
begin;
create schema monc_hub;
revoke all on schema monc_hub from public,anon,authenticated,service_role;
create table monc_hub.notices(
 id uuid primary key default gen_random_uuid(), author uuid references public.members on delete set null,
 target text not null, title text not null check(length(trim(title)) between 1 and 90),
 body text not null check(length(trim(body)) between 1 and 3000), created timestamptz default now());
create table monc_hub.readers(
 notice uuid references monc_hub.notices on delete cascade, member uuid references public.members on delete cascade,
 seen timestamptz,primary key(notice,member));
create index reader_inbox on monc_hub.readers(member,notice);
create table monc_hub.devices(
 id uuid primary key default gen_random_uuid(),member uuid not null references public.members on delete cascade,
 endpoint text not null unique,keys jsonb not null,created timestamptz not null default now());
create index device_account on monc_hub.devices(member);
create table monc_hub.delivery(
 device uuid references monc_hub.devices on delete cascade,kind text,ref uuid,lease uuid,
 attempts int default 0,until_at timestamptz,done boolean default false,primary key(device,kind,ref));
create table monc_hub.tickets(token uuid primary key default gen_random_uuid(),expires timestamptz default now()+interval '2 minutes');
create table monc_hub.drafts(
 version uuid references academy_private.versions on delete cascade,teacher uuid references public.members on delete cascade,
 created timestamptz default now(),primary key(version,teacher));
create table monc_hub.checks(
 outcome uuid references flight_private.outcomes on delete cascade, revision int,
 predicted boolean, approved boolean,matched boolean,primary key(outcome,revision));
create table monc_hub.posts(
 item uuid primary key references operations_private.items on delete cascade,
 url text unique,checked timestamptz, state text not null);
alter table flight_private.reports add column ai_tries int not null default 0,add column ai_next timestamptz;
alter table operations_private.routines add column channel text check(channel in ('youtube','instagram')),add column keyword text;
do $$ declare t text;begin
 foreach t in array array['notices','readers','devices','delivery','tickets','drafts','checks','posts'] loop
  execute format('alter table monc_hub.%I enable row level security',t);
 end loop;
end$$;
revoke all on all tables in schema monc_hub from public,anon,authenticated,service_role;
-- 수강 중 지원한 동일 공고만 허용한다. 게시 종료와 단계별 선행 조건은 종전대로 적용한다.
do $$declare f text;begin
 f:=pg_get_functiondef('flight_private.record(text,jsonb)'::regprocedure);
 f:=replace(f,'if labels is null then raise exception ''not_current'';', $patch$if labels is null and not (a in ('result','recall') and exists(
   select 1 from flight_private.entries old where old.member_id=uid and old.round_id=rid and old.applied
 )) then raise exception 'not_current';$patch$);
 if strpos(f,'old.applied')=0 then raise exception '지원 기록 기준 확인';end if;execute f;
 f:=replace(pg_get_functiondef('operations_private.edit_library(text,jsonb,uuid)'::regprocedure),chr(13),'');
 f:=replace(f,'insert into operations_private.routines(guide_id,title,body,author_id', $patch$if nullif(p->>'channel','') is not null and (coalesce(length(trim(p->>'keyword')),0) not between 2 and 60 or nullif(p->>'month_day','') is not null) then raise exception 'content_keyword';end if;
 insert into operations_private.routines(channel,keyword,guide_id,title,body,author_id$patch$);
 f:=replace(f,'values(g.id,trim(p->>''title''),coalesce(p->>''body'',''''),who,own.member_id', $patch$values(nullif(p->>'channel',''),nullif(trim(p->>'keyword'),''),g.id,trim(p->>'title'),coalesce(p->>'body',''),who,own.member_id$patch$);
 if strpos(f,'channel,keyword,guide_id')=0 or strpos(f,'nullif(trim(p->>''keyword'')')=0 then raise exception '반복 업무 기준 확인';end if;execute f;
end$$;

-- 원본이나 이름을 내보내지 않고 인증 판정 일치율만 누적한다.
create function monc_hub.audit_check() returns trigger language plpgsql set search_path='' as $$
declare candidate boolean;begin
 candidate:=coalesce(old.detected->>'result'='합격' and old.detected->>'stage'=old.stage
  and old.detected->>'airline'=(select case airline when 'kal' then '대한항공' when 'asiana' then '아시아나항공'
  when 'jejuair' then '제주항공' when 'jinair' then '진에어' when 'airbusan' then '에어부산' when 'airseoul' then '에어서울'
  when 'airpremia' then '에어프레미아' when 'eastarjet' then '이스타항공' when 'aerok' then '에어로케이' else airline end from public.recruit_rounds where id=old.round_id)
  and old.interview ?& array['day','time'],false);
 insert into monc_hub.checks values(old.id,old.revision,candidate,new.status='verified',
  new.status='verified' and old.interview=new.interview) on conflict do nothing;
 return new;
end$$;
create trigger monitor_ocr after update of status on flight_private.outcomes for each row
 when(old.status='pending' and new.status in ('verified','retry') and new.seen_by is not null) execute function monc_hub.audit_check();

create view monc_hub.active as
 select distinct e.member_id,e.course_id,t.track,c.title from academy_private.enrollments e
 join academy_private.courses c on e.course_id=c.id left join academy_private.terms t on t.course_id=e.course_id
 join flight_private.students s on s.member_id=e.member_id where e.status='active'
 and e.starts_on<=flight_private.today() and (e.ends_on is null or e.ends_on>=flight_private.today())
 and not monc_access.wonder(e.course_id) and c.title !~ '^(\[운영 테스트\]|.*검증 전용 수업$)';
create view monc_hub.audience as
 select member_id,'all' target,'전체 수강생' label from flight_private.students
 union select member_id,'course:'||course_id,title from monc_hub.active
 union select member_id,'track:'||track,track from monc_hub.active where track is not null;
create view monc_hub.interviews as
 select o.id,o.member_id,o.updated_at, m.name,r.airline,o.stage,o.interview->>'day' as day,
 o.interview->>'time' clock,o.interview->>'place' place,o.interview->>'team' team
 from flight_private.outcomes o join public.recruit_rounds r on r.id=o.round_id
 join public.members m on m.id=o.member_id where o.status='verified' and o.interview ? 'day'
 and m.archived_at is null and m.agreed_at is not null;
create view monc_hub.owners as
 select distinct i.id,s.member_id from monc_hub.interviews i join monc_hub.active e on e.member_id=i.member_id
 join academy_private.staff s using(course_id) join monc_access.teachers a on a.member_id=s.member_id;

create function public.monc_hub_api(action text,p jsonb default '{}') returns jsonb
language plpgsql security definer set search_path='' as $$
declare uid uuid:=auth.uid(); planner boolean:=monc_access.allowed('plan_class'); teacher boolean:=monc_access.allowed('teach');
 nid uuid; g text; n int; b jsonb; k uuid; st uuid;
begin
 if not exists(select 1 from public.members where id=uid and agreed_at is not null and archived_at is null) then raise exception 'forbidden';end if;
 select id into st from monc_access.active_staff where member_id=uid and work;
 if action='notices' then
  return jsonb_build_object('plan',planner,'targets',case when planner then (select jsonb_agg(to_jsonb(z) order by target) from
    (select target,label,count(*) n from monc_hub.audience group by target,label) z) end,
  'items',coalesce((select jsonb_agg(to_jsonb(a) order by created desc) from (
    select t.id,t.title,t.body,t.created,r.seen from monc_hub.readers r join monc_hub.notices t on t.id=r.notice
    join monc_hub.audience d on d.member_id=r.member and d.target=t.target where r.member=uid
    order by t.created desc limit 100) a),'[]'),
  'sent',case when planner then (select jsonb_agg(to_jsonb(a) order by created desc) from (
   select t.id,t.title,t.body,t.target,t.created,count(*) n,count(r.seen) seen from monc_hub.notices t join monc_hub.readers r on t.id=r.notice
   group by t.id order by t.created desc limit 100) a) end);
 elsif action='send' and planner then
  nid:=(p->>'id')::uuid;g:=p->>'target';
  perform pg_advisory_xact_lock(hashtextextended('notice'||nid::text,0));
  if exists(select 1 from monc_hub.notices where id=nid and author=uid) then return '{"ok":true}';end if;
  insert into monc_hub.notices(id,title,body,target,author) values(nid,trim(p->>'title'),trim(p->>'body'),g,uid);
  insert into monc_hub.readers(notice,member) select nid,member_id from monc_hub.audience where target=g;
  get diagnostics n=row_count;
  if n=0 or n is distinct from (p->>'count')::int then raise exception 'audience_changed';end if;
  return jsonb_build_object('sent',n);
 elsif action='seen' then
  update monc_hub.readers r set seen=coalesce(r.seen,now()) from monc_hub.notices t join monc_hub.audience a on a.target=t.target
   where t.id=r.notice and r.member=a.member_id and r.member=uid and r.notice=(p->>'id')::uuid;
  if not found then raise exception 'forbidden';end if;return '{"ok":true}';
 elsif action='readers' and planner then
  return (select coalesce(jsonb_agg(jsonb_build_object('name',m.name,'seen',r.seen) order by r.seen nulls first,m.name),'[]')
   from monc_hub.readers r join public.members m on m.id=r.member where r.notice=(p->>'id')::uuid and m.archived_at is null);
 elsif action='calendar' and teacher then
  return (select coalesce(jsonb_agg(to_jsonb(j) order by j.day,j.clock),'[]') from (
   select i.day,i.clock,i.name,i.place,i.team,i.airline,i.stage,exists(select 1 from monc_hub.owners a where a.id=i.id and a.member_id=uid) mine
   from monc_hub.interviews i where i.day::date between (p->>'day')::date-31 and (p->>'day')::date+45) j);
 elsif action='proofs' and planner then
  return jsonb_build_object('count',(select count(*) from monc_hub.checks),'candidates',(select count(*) from monc_hub.checks where predicted),
   'matched',(select count(*) from monc_hub.checks where predicted and matched),
   'verified',(select count(*) from flight_private.outcomes where round_id=(p->>'round')::uuid and status='verified' and stage=p->>'stage'));
 elsif action='posts' and st is not null then
  return (select coalesce(jsonb_agg(to_jsonb(z) order by day desc),'[]') from (
   select i.title,i.cycle_day as day,r.channel,r.keyword,s.name,pub.state,pub.url,pub.checked from operations_private.items i
   join operations_private.routines r on i.routine_id=r.id join operations_private.staff s on i.assignee_id=s.id
   left join monc_hub.posts pub on pub.item=i.id where i.cycle_day>=flight_private.today()-14 and r.channel is not null and i.archived_at is null
   and operations_private.can_read(i,st)) z);
 elsif action='enable' or action='disable' then
  g:=p->>'endpoint';
  if action='disable' then delete from monc_hub.devices where member=uid and endpoint=g;
  else
   if not (st is not null or exists(select 1 from flight_private.students where member_id=uid)) or length(g)>1200
    or g !~ '^https://[a-z0-9.-]+/[^[:space:]]+$' or coalesce(p#>>'{keys,auth}','')!~'^[a-zA-Z0-9_-]{22}$'
    or coalesce(p#>>'{keys,p256dh}','')!~'^[a-zA-Z0-9_-]{87}$' then raise exception 'invalid_device';end if;
   perform pg_advisory_xact_lock(hashtextextended('device'||uid::text,0));
   delete from monc_hub.devices where endpoint=g and keys=p->'keys';
   if (select count(*) from monc_hub.devices where member=uid)>=8 then raise exception 'device_limit';end if;
   insert into monc_hub.devices(member,endpoint,keys) values(uid,g,jsonb_build_object('auth',p#>>'{keys,auth}','p256dh',p#>>'{keys,p256dh}'));
  end if;
  return '{"ok":true}';
 elsif action='device' then return jsonb_build_object('on',exists(select 1 from monc_hub.devices where member=uid and endpoint=p->>'endpoint'));
 end if;
 raise exception 'forbidden';
end$$;
revoke all on function public.monc_hub_api(text,jsonb) from public,anon,service_role;
grant execute on function public.monc_hub_api(text,jsonb) to authenticated;

-- 서버 전용. 디바이스가 활성화된 뒤 새로 발생한 알림에 한정한다.
create function monc_hub.pending() returns table(device uuid,kind text,ref uuid,created timestamptz)
language plpgsql set search_path='' as $$
declare s record; prior text:=current_setting('request.jwt.claim.sub',true);begin
 return query select d.id,'notice'::text,t.id,t.created from monc_hub.devices d
  join monc_hub.readers r on d.member=r.member join monc_hub.notices t on r.notice=t.id
  join monc_hub.audience a on a.member_id=r.member and a.target=t.target
  where r.seen is null and t.created>=d.created and t.created>now()-interval '24 hours';
 if extract(hour from now() at time zone 'Asia/Seoul') not between 12 and 21 then return;end if;
 return query select d.id,'interview'::text,i.id,i.updated_at from monc_hub.devices d
  join monc_hub.owners a on a.member_id=d.member join monc_hub.interviews i on i.id=a.id
  where i.updated_at>=d.created and i.updated_at>now()-interval '24 hours' and i.day::date>=flight_private.today();
 for s in select distinct a.id,a.member_id from monc_access.active_staff a join monc_hub.devices d on d.member=a.member_id where a.work loop
  perform set_config('request.jwt.claim.sub',s.member_id::text,true);
  return query select d.id,'work'::text,r.id,r.available from operations_private.inbox(s.id) r
    join monc_hub.devices d on d.member=s.member_id where r.read_at is null and r.available>=d.created and r.available>now()-interval '24 hours';
 end loop;
 perform set_config('request.jwt.claim.sub',coalesce(prior,''),true);
end$$;

create view monc_hub.content_due as
 select i.id,i.cycle_day,r.channel,r.keyword from operations_private.items i join operations_private.routines r on r.id=i.routine_id
 left join monc_hub.posts h on h.item=i.id where r.channel is not null and i.archived_at is null and i.cycle_day between flight_private.today()-1 and flight_private.today()
 and h.url is null and (h.checked is null or h.checked<=now()-interval '30 minutes');

create function public.monc_hub_worker(action text,p jsonb default '{}') returns jsonb
language plpgsql security definer set search_path='' as $$
declare j jsonb; v uuid; teacher uuid; input jsonb; r record;
begin
 if action='draft' then
  teacher:=(p->>'teacher')::uuid;v:=(p->>'version')::uuid;
  perform set_config('request.jwt.claim.sub',teacher::text,true);
  select jsonb_build_object('text',left(z.body,8000),'task',left(t.prompt,1400),'kind',t.kind) into input
   from academy_private.versions z join academy_private.work w on w.id=z.work_id
   join academy_private.tasks t on t.id=w.task_id
   where z.id=v and w.state='submitted' and monc_access.can_review(t.course_id,w.enrollment_id)
    and not monc_access.wonder(t.course_id) and not exists(select 1 from academy_private.versions u where u.work_id=w.id and u.number>z.number)
    and nullif(trim(z.body),'') is not null;
  if input is null then raise exception 'no_text';end if;
  perform pg_advisory_xact_lock(hashtextextended('draft'||teacher::text,0));
  if (select count(*) from monc_hub.drafts x where x.teacher=(p->>'teacher')::uuid and x.created>now()-interval '1 hour')>=50 then raise exception 'draft_limit';end if;
  insert into monc_hub.drafts values(v,teacher,now()) on conflict on constraint drafts_pkey do update set created=now()
   where monc_hub.drafts.created<now()-interval '45 seconds';
  if not found then raise exception 'draft_limit';end if;return input;
 elsif action='claim' then
  delete from monc_hub.tickets where token=(p->>'ticket')::uuid and expires>now();
  if not found then raise exception 'invalid_ticket';end if;
  with targets as (select d.* from monc_hub.pending() d left join monc_hub.delivery l using(device,kind,ref)
    where l.device is null or (not l.done and l.attempts<3 and l.until_at<now()) order by d.created limit 30),
  leased as (insert into monc_hub.delivery as queue(device,kind,ref,lease,attempts,until_at)
   select device,kind,ref,gen_random_uuid(),1,now()+interval '5 minutes' from targets
   on conflict(device,kind,ref) do update set lease=gen_random_uuid(),attempts=queue.attempts+1,until_at=excluded.until_at
    where not queue.done and queue.attempts<3 and queue.until_at<now() returning *)
  select coalesce(jsonb_agg(jsonb_build_object('endpoint',d.endpoint,'keys',d.keys,'lease',l.lease,'kind',l.kind)),'[]') into j
   from leased l join monc_hub.devices d on d.id=l.device;
  with batch as (select enrollment_id,month_number from flight_private.reports where not payload?'summary' and ai_tries<3
    and (ai_next is null or ai_next<now()) order by created_at limit 2 for update skip locked),
   changes as (update flight_private.reports f set ai_tries=ai_tries+1,ai_next=now()+interval '15 minutes'
    from batch b where f.enrollment_id=b.enrollment_id and f.month_number=b.month_number returning f.*)
   select jsonb_build_object('push',j,'reports',coalesce(jsonb_agg(jsonb_build_object('id',c.enrollment_id,'month',c.month_number,'data',c.payload)),'[]'),
    'content',(select coalesce(jsonb_agg(to_jsonb(x)),'[]') from monc_hub.content_due x)) into input from changes c;
  return input;
 elsif action='finish' then
  for r in select * from jsonb_to_recordset(p->'push') as x(lease uuid,status text) loop
   if r.status='gone' then delete from monc_hub.devices d using monc_hub.delivery a where d.id=a.device and a.lease=r.lease;
   elsif r.status='sent' then update monc_hub.delivery set done=true where lease=r.lease;end if;
  end loop;
  for r in select * from jsonb_to_recordset(p->'reports') as x(id uuid,month int,summary text) loop
   update flight_private.reports set payload=payload||jsonb_build_object('summary',left(r.summary,1500))
    where enrollment_id=r.id and month_number=r.month and not payload?'summary' and length(trim(r.summary))>0;
  end loop;
  for r in select * from jsonb_to_recordset(p->'content') as x(id uuid,url text,state text) loop
   begin
    insert into monc_hub.posts(item,url,checked,state) values(r.id,r.url,now(),r.state)
     on conflict(item) do update set checked=now(),url=excluded.url,state=excluded.state where monc_hub.posts.url is null;
   exception when unique_violation then
    insert into monc_hub.posts(item,checked,state) values(r.id,now(),'duplicate') on conflict(item) do update set checked=now(),state='duplicate' where monc_hub.posts.url is null;
   end;
  end loop;return '{"ok":true}';
 end if;raise exception 'invalid_action';
end$$;
revoke all on function public.monc_hub_worker(text,jsonb) from public,anon,authenticated;
grant execute on function public.monc_hub_worker(text,jsonb) to service_role;

-- 일회용 티켓을 발급한다. 할 일이 없을 때에는 외부 호출을 하지 않는다.
create function monc_hub.tick() returns void language plpgsql security definer set search_path='' as $$
declare token_id uuid;begin
 delete from monc_hub.tickets where expires<=now();
 delete from monc_hub.delivery where until_at<now()-interval '3 days';
 if exists(select 1 from monc_hub.tickets) or not (exists(select 1 from flight_private.reports where not payload?'summary' and ai_tries<3 and (ai_next is null or ai_next<now()))
 or exists(select 1 from monc_hub.content_due) or exists(select 1 from monc_hub.pending() d left join monc_hub.delivery l using(device,kind,ref)
  where l.device is null or (not l.done and l.attempts<3 and l.until_at<now()))) then return;end if;
 insert into monc_hub.tickets default values returning token into token_id;
 perform net.http_post(url:='https://apzwauiumhmsvrgffjis.supabase.co/functions/v1/monc-assist',
 headers:=jsonb_build_object('Content-Type','application/json','Authorization','Bearer '||(select decrypted_secret from vault.decrypted_secrets where name='monc_anon_jwt')),
 body:=jsonb_build_object('ticket',token_id),timeout_milliseconds:=65000);
end$$;
revoke all on all functions in schema monc_hub from public,anon,authenticated,service_role;
select cron.schedule('monc-hub-assist','* * * * *','select monc_hub.tick()');
commit;
