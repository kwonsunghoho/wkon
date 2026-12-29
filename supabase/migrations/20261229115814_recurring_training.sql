-- 정규반·1:1 반복 훈련. 기존 과제·녹음·버전·피드백을 그대로 사용한다.
begin;
create table academy_private.training_types(
 code text primary key check(length(code) between 1 and 40), title text not null,
 kind text not null check(kind in ('audio','video','text')), prompt text not null,
 owner_seq integer not null check(owner_seq between 1 and 8), enabled boolean not null default true
);
insert into academy_private.training_types(code,title,kind,prompt,owner_seq)
 values('voice','기초발성 훈련','audio','오늘 연습한 기초발성을 녹음해 주세요. 여기서 바로 녹음하거나 음성 파일을 올릴 수 있어요.',1);

-- 기존 반은 기능 적용일, 추가 학생은 실제 등록일 이전을 미제출로 잡지 않는다.
alter table academy_private.enrollments add column training_from date not null default (now() at time zone 'Asia/Seoul')::date;
alter table academy_private.daily_tasks
 add column training text references academy_private.training_types(code),
 drop constraint daily_tasks_course_id_seq_delta_key, drop constraint daily_tasks_delta_check,
 add constraint daily_delta check(delta between 1 and 6 or (training is not null and delta=0 and seq>1));
create unique index daily_distinct_training on academy_private.daily_tasks(course_id,seq,delta,coalesce(training,''));
create table academy_private.training_graduations(
 id uuid primary key default gen_random_uuid(), enrollment_id uuid not null references academy_private.enrollments on delete cascade,
 training text not null references academy_private.training_types(code), note text not null default '' check(length(note)<=300),
 awarded_at timestamptz not null, awarded_by uuid references public.members on delete set null,
 resumed_at timestamptz, resumed_by uuid references public.members on delete set null
);
create unique index one_training_award on academy_private.training_graduations(enrollment_id,training) where resumed_at is null;
create index training_history on academy_private.training_graduations(enrollment_id,training,awarded_at desc);
alter table academy_private.training_types enable row level security;
alter table academy_private.training_graduations enable row level security;
revoke all on academy_private.training_types,academy_private.training_graduations from public,anon,authenticated,service_role;

-- 1회 수업 다음 날부터 과정별 마지막 수업 전날까지 월~금. 다음 수업이 연기되면 휴강 주는 비운다.
create function academy_private.seed_training(cid uuid) returns void language plpgsql set search_path='' as $$
declare spec record; tid uuid;
begin
 perform pg_advisory_xact_lock(hashtextextended('training:'||cid,0));
 for spec in
  select x.*,l.seq,s.date+g.n as day,g.n delta,st.member_id
  from academy_private.terms t join academy_private.lessons l on l.course_id=t.course_id
  join operations_private.schedule s on s.id=l.event_id and s.archived_at is null
  left join operations_private.staff st on st.id=t.planner
  cross join academy_private.training_types x cross join generate_series(0,6) g(n)
  where t.course_id=cid and t.track in ('regular','one3','one6') and x.enabled and x.owner_seq<=t.sessions and l.seq between 1 and t.sessions-1
   and (l.seq>1 or g.n>0) and extract(isodow from s.date+g.n)<=5
   and s.date+g.n>=(now() at time zone 'Asia/Seoul')::date
   and not exists(select from academy_private.daily_tasks d where d.course_id=cid and d.seq=l.seq and d.delta=g.n and d.training=x.code)
 loop
  insert into academy_private.tasks(course_id,title,kind,prompt,due_at,created_by)
   values(cid,spec.title,spec.kind,spec.prompt,(spec.day+time '23:59:59.999999') at time zone 'Asia/Seoul',spec.member_id)
   returning id into tid;
  insert into academy_private.daily_tasks(task_id,course_id,seq,delta,training) values(tid,cid,spec.seq,spec.delta,spec.code);
 end loop;
end $$;
create function academy_private.seed_new_training() returns trigger language plpgsql set search_path='' as $$
begin
 if exists(select 1 from academy_private.terms tr where tr.course_id=new.course_id and tr.track in ('regular','one3','one6') and tr.sessions=new.seq) then perform academy_private.seed_training(new.course_id); end if;
 return new;
end $$;
create trigger regular_training after insert on academy_private.lessons for each row execute function academy_private.seed_new_training();
select academy_private.seed_training(course_id) from academy_private.terms where track in ('regular','one3','one6') and academy_private.final_class(course_id)>now();

-- 졸업일에 이미 제출한 파일은 보존한다. 재개한 경우에도 쉬었던 날은 집계하지 않는다.
create function academy_private.training_due(eid uuid,tid uuid) returns boolean language sql stable set search_path='' as $$
 select not exists(
  select from academy_private.daily_tasks d join academy_private.tasks t on t.id=d.task_id
   join academy_private.enrollments e on e.id=eid
   cross join lateral (select (t.due_at at time zone 'Asia/Seoul')::date as day) k
  where d.task_id=tid and d.training is not null and (k.day<e.training_from or
   (exists(select from academy_private.training_graduations g where g.enrollment_id=eid and g.training=d.training
      and k.day>=(g.awarded_at at time zone 'Asia/Seoul')::date and
      (g.resumed_at is null or k.day<(g.resumed_at at time zone 'Asia/Seoul')::date))
    and not exists(select from academy_private.work w join academy_private.versions v on v.work_id=w.id
     where w.task_id=tid and w.enrollment_id=eid)))
 )
$$;

create or replace view academy_private.practice as
 select e.id enrollment_id,e.member_id,e.course_id,e.display_name,a.id task_id,a.title,a.kind,a.due_at,
 (a.due_at at time zone 'Asia/Seoul')::date as day,d.seq,w.id work_id,w.state,
 v.submitted_at,v.late,rv.published_at,case when d.training is null then ls.subject else a.title end subject,s.staff_ids[1] teacher
 from academy_private.daily_tasks d join academy_private.tasks a on a.id=d.task_id
 left join academy_private.training_types tr on tr.code=d.training
 join academy_private.lessons ls on ls.course_id=d.course_id and ls.seq=coalesce(tr.owner_seq,d.seq)
 join operations_private.schedule s on s.id=ls.event_id
 join academy_private.enrollments e on e.course_id=d.course_id and e.status<>'revoked'
  and (a.due_at at time zone 'Asia/Seoul')::date between e.starts_on and e.ends_on
 left join academy_private.work w on w.task_id=d.task_id and w.enrollment_id=e.id
 left join lateral(select submitted_at,late from academy_private.versions where work_id=w.id order by number limit 1) v on true
 left join lateral(select max(r.published_at) published_at from academy_private.reviews r join academy_private.versions b on b.id=r.version_id where b.work_id=w.id) rv on true
 where d.training is null or academy_private.training_due(e.id,a.id);

-- 학생별 훈련 상태. 회원 본인과 반별 권한을 검사한 강사용 함수에서만 호출한다.
create function academy_private.training_summary(eid uuid) returns jsonb language sql stable set search_path='' as $$
 with clock as (select (now() at time zone 'Asia/Seoul')::date today),
 base as (select e.*,k.today from academy_private.enrollments e cross join clock k where e.id=eid and e.status<>'revoked'),
 rows as materialized (
  select p.*,d.training from academy_private.practice p join academy_private.daily_tasks d on d.task_id=p.task_id
   where p.enrollment_id=eid and d.training is not null
 ), stats as (
  select training,count(submitted_at) sent,count(*) filter(where due_at<now()) due,
   count(submitted_at) filter(where due_at<now()) done,
   max(published_at) feedback,max(submitted_at) submitted,
   (array_agg(task_id order by day desc) filter(where submitted_at is not null))[1] latest,
   (array_agg(task_id) filter(where day=k.today))[1] today_task,
   bool_or(day=k.today and submitted_at is not null) today_sent,
   min(day) filter(where day>k.today) next_day
   from rows cross join clock k group by training
 )
 select coalesce(jsonb_agg(jsonb_build_object(
   'code',x.code,'title',x.title,'kind',x.kind,'sent',coalesce(r.sent,0),'due',coalesce(r.due,0),
   'rate',round(100.0*r.done/nullif(r.due,0)), 'feedback',r.feedback,'latest',r.latest,'submitted',r.submitted,
   'task',r.today_task,'sent_today',coalesce(r.today_sent,false),'next',r.next_day,
   'note',g.note,'award',g.id,'graduated',(g.awarded_at at time zone 'Asia/Seoul')::date,
   'version',last_change.token,'closed',now()>=academy_private.final_class(e.course_id) or e.status<>'active'
 ) order by x.code),'[]'::jsonb)
 from base e join academy_private.training_types x on exists(
   select from academy_private.daily_tasks d where d.course_id=e.course_id and d.training=x.code)
 left join stats r on r.training=x.code
 left join academy_private.training_graduations g on g.training=x.code and g.enrollment_id=eid and g.resumed_at is null
 left join lateral (select h.id::text||case when h.resumed_at is null then ':off' else ':on' end token
   from academy_private.training_graduations h where h.training=x.code and h.enrollment_id=eid
   order by h.awarded_at desc,h.resumed_at desc,h.id desc limit 1) last_change on true
$$;

create function academy_private.training_change(p jsonb) returns jsonb language plpgsql set search_path='' as $$
declare e academy_private.enrollments; code_in text:=p->>'training'; current_status jsonb;
begin
 select * into e from academy_private.enrollments where id=(p->>'enrollment')::uuid for update;
 if not found or e.course_id is distinct from (p->>'course_id')::uuid or e.status<>'active'
    or e.member_id=auth.uid() or academy_private.can_teach(e.course_id) is not true
    or monc_access.can_review(e.course_id,e.id) is not true
    or (now() at time zone 'Asia/Seoul')::date not between e.starts_on and e.ends_on
    or academy_private.final_class(e.course_id)<=now() then raise exception 'forbidden' using errcode='42501';end if;
 select item into current_status from jsonb_array_elements(academy_private.training_summary(e.id)) item where item->>'code'=code_in;
 if current_status is null or current_status->>'version' is distinct from p->>'version' then raise exception 'conflict';end if;
 if p->>'decision'='graduate' and current_status->>'award' is null then
  insert into academy_private.training_graduations(enrollment_id,training,note,awarded_at,awarded_by)
   values(e.id,code_in,trim(coalesce(p->>'note','')),now(),auth.uid());
 elsif p->>'decision'='resume' and current_status->>'award' is not null then
  update academy_private.training_graduations set resumed_at=now(),resumed_by=auth.uid()
   where id=(current_status->>'award')::uuid and resumed_at is null;
  if not found then raise exception 'conflict';end if;
 else raise exception 'conflict';end if;
 return jsonb_build_object('ok',true);
end $$;
revoke all on function academy_private.seed_training(uuid),academy_private.seed_new_training(),
 academy_private.training_due(uuid,uuid),academy_private.training_summary(uuid),academy_private.training_change(jsonb)
 from public,anon,authenticated,service_role;

-- 이미 배포된 통합 함수에서 필요한 경로만 교체한다. 대상이 달라졌다면 전부 중지한다.
do $patch$
declare step record; src text; target regprocedure;
begin
 for step in select * from (values
 ('academy_private.assign_daily(jsonb)', $a$or exists(select 1 from academy_private.daily_tasks where course_id=cid)$a$,
  $b$or exists(select 1 from academy_private.daily_tasks where course_id=cid and training is null)$b$),
 ('academy_private.my_learning()', $a$'progress',academy_private.progress(e.id)$a$,
  $b$'progress',academy_private.progress(e.id),'training',academy_private.training_summary(e.id)$b$),
 ('academy_private.class_learning(uuid)', $a$'progress',academy_private.progress(e.id)$a$,
  $b$'progress',academy_private.progress(e.id),'training',academy_private.training_summary(e.id)$b$),
 ('academy_private.class_learning(uuid)', $a$'count',(select count(*) from academy_private.daily_tasks where course_id=cid)$a$,
  $b$'count',(select count(*) from academy_private.daily_tasks where course_id=cid and training is null),
  'training_count',(select count(*) from academy_private.daily_tasks where course_id=cid and training is not null)$b$),
 ('academy_private.dispatch(text,jsonb)', $a$'task',to_jsonb(t)$a$,
  $b$'task',to_jsonb(t)||jsonb_build_object('training',(select dd.training from academy_private.daily_tasks dd where dd.task_id=t.id))$b$),
 ('academy_private.dispatch(text,jsonb)', $a$if p_action='learn_usage' then$a$,
  $b$if p_action='training_change' then return academy_private.training_change(p);
  elsif p_action='learn_usage' then$b$),
 ('academy_private.dispatch(text,jsonb)', $a$where a.course_id=e.course_id
   and (not exists(select 1 from academy_private.terms$a$,
  $b$where a.course_id=e.course_id and academy_private.training_due(e.id,a.id)
   and (not exists(select 1 from academy_private.terms$b$),
 ('academy_private.dispatch(text,jsonb)', $a$if (t.due_at at time zone 'Asia/Seoul')::date<e.starts_on$a$,
  $b$if not academy_private.training_due(e.id,t.id) then raise exception 'class_closed' using errcode='42501';end if;
    if (t.due_at at time zone 'Asia/Seoul')::date<e.starts_on$b$),
 ('academy_private.dispatch(text,jsonb)', $a$writable:=e.member_id=uid and e.status='active'$a$,
  $b$if exists(select 1 from academy_private.daily_tasks dd where dd.task_id=t.id and dd.training is not null)
      and p_action in ('draft','submit','media_prepare','media_finish') then
     select * into e from academy_private.enrollments where id=w.enrollment_id for share;
    end if;
    writable:=e.member_id=uid and e.status='active' and academy_private.training_due(e.id,t.id)
     and not exists(select from academy_private.training_graduations g join academy_private.daily_tasks dt on dt.training=g.training
       where dt.task_id=t.id and g.enrollment_id=e.id and g.resumed_at is null)$b$),
 ('academy_private.student_center()', $a$on e.reviewable and a.course_id=e.course_id$a$,
  $b$on e.reviewable and a.course_id=e.course_id and academy_private.training_due(e.id,a.id)$b$)
 ) x(fn,prior,updated) loop
   target:=step.fn::regprocedure;
   src:=replace(pg_get_functiondef(target),chr(13),'');
   if position(step.prior in src)=0 then raise exception '훈련 연결 대상 확인 % %',step.fn,step.prior;end if;
   execute replace(src,step.prior,step.updated);
 end loop;
end $patch$;
commit;
