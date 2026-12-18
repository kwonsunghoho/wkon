-- 정규반 학습. 기존 과제·제출·피드백을 원본으로 사용한다.
begin;
-- 보관함 조회는 등록·강사 권한 확인을 마친 비공개 경로에서만 호출한다.
create function academy_private.personal_entries(target uuid) returns jsonb language plpgsql stable set search_path='' as $$
declare a jsonb; m jsonb;
begin
 select jsonb_agg(jsonb_build_object('title',coalesce(nullif(title,''),'개인 면접 답변'),'body',content,'at',updated_at) order by updated_at desc) into a
 from public.answers where member_id=target and (target=auth.uid() or status='final') and nullif(trim(content),'') is not null;
 select jsonb_agg(jsonb_build_object('title',title,'body',concat_ws(chr(10),one_line,scene,actions,reinterpretation),'at',updated_at) order by updated_at desc) into m
 from public.sojae_materials where member_id=target and status='active';
 return jsonb_build_object('answers',coalesce(a,'[]'),'stories',coalesce(m,'[]'));
end $$;
revoke all on function academy_private.personal_entries(uuid) from public,anon,authenticated,service_role;
create table academy_private.daily_tasks(
 task_id uuid primary key references academy_private.tasks,
 course_id uuid not null, seq int not null check(seq between 1 and 7), delta int not null check(delta between 1 and 6),
 foreign key(course_id,seq) references academy_private.lessons, unique(course_id,seq,delta)
);
create table academy_private.advising(
 id uuid primary key default gen_random_uuid(), enrollment_id uuid not null references academy_private.enrollments on delete cascade,
 author uuid references public.members on delete set null, parent uuid references academy_private.advising,
 body text not null check(length(trim(body)) between 1 and 3000),created_at timestamptz not null default now()
);
create unique index advising_one_change on academy_private.advising(parent) where parent is not null;
create table academy_private.followup(
 member_id uuid primary key references public.members on delete cascade,
 owner_id uuid references public.members on delete set null, revision int not null default 0
);
create table academy_private.contact_log(
 id uuid primary key default gen_random_uuid(),member_id uuid not null references public.members on delete cascade,
 actor uuid references public.members on delete set null, owner_id uuid references public.members on delete set null,
 body text check(length(trim(body)) between 1 and 1000),created_at timestamptz not null default now()
);
do $$declare k text; begin
 foreach k in array array['daily_tasks','advising','followup','contact_log'] loop
  execute format('alter table academy_private.%I enable row level security',k);
  execute format('revoke all on academy_private.%I from public,anon,authenticated,service_role',k);
 end loop;
end $$;

create function academy_private.final_class(cid uuid) returns timestamptz language sql stable set search_path='' as $$
 select (s.date+s.end_time) at time zone 'Asia/Seoul' from academy_private.lessons l
 join operations_private.schedule s on s.id=l.event_id where l.course_id=cid and l.seq=8
$$;
create function academy_private.access_end(e academy_private.enrollments) returns date language sql stable set search_path='' as $$
 select case when e.status='revoked' then null else greatest(e.ends_on,(
  select max(r.ends_on) from academy_private.enrollments r join academy_private.terms t on r.course_id=t.course_id
  where r.member_id=e.member_id and r.status='active' and r.starts_on<=(now() at time zone 'Asia/Seoul')::date
    and r.starts_on>e.ends_on)) end
$$;

-- 재등록 시 삭제 전 제출 파일만 연장한다. 이미 삭제 임대가 시작된 파일을 되살리지 않는다.
create function academy_private.keep_media() returns trigger language plpgsql set search_path='' as $$
declare last_day date;
begin
 if new.scope='academy' and new.status='ready' and old.status='pending' then
  select academy_private.access_end(e) into last_day from academy_private.work w join academy_private.enrollments e on e.id=w.enrollment_id
    join academy_private.terms t on t.course_id=e.course_id where w.id=new.work_id;
  if last_day is not null then new.expires_at:=(last_day+31)::timestamp at time zone 'Asia/Seoul';end if;
 end if;
 return new;
end $$;
create trigger regular_media before update of status on academy_private.media for each row execute function academy_private.keep_media();
create function academy_private.extend_media() returns trigger language plpgsql set search_path='' as $$
begin
 if new.status='active' and exists(select 1 from academy_private.terms where course_id=new.course_id) then
  update academy_private.media m set expires_at=(new.ends_on+31)::timestamp at time zone 'Asia/Seoul'
    from academy_private.work w join academy_private.enrollments e on e.id=w.enrollment_id
    join academy_private.terms t on e.course_id=t.course_id
    where m.work_id=w.id and m.scope='academy' and m.status='ready' and m.lease_id is null and e.member_id=new.member_id
      and e.status<>'revoked' and (e.id=new.id or new.starts_on>e.ends_on) and exists(select 1 from academy_private.versions v where v.media_id=m.id)
      and m.expires_at<((new.ends_on+31)::timestamp at time zone 'Asia/Seoul');
 end if;
 return new;
end $$;
create trigger extend_regular after insert or update of ends_on,status on academy_private.enrollments for each row execute function academy_private.extend_media();

-- 실제 수업 다음 6일 중 평일에만 과제를 배정한다. 중간에 비는 휴강 주간은 생성하지 않는다.
create function academy_private.sync_daily() returns trigger language plpgsql set search_path='' as $$
begin
 if new.date<>old.date then
  update academy_private.tasks a set due_at=((new.date+d.delta)+time '23:59:59.999999') at time zone 'Asia/Seoul'
   from academy_private.daily_tasks d join academy_private.lessons l using(course_id,seq)
   where l.event_id=new.id and a.id=d.task_id;
 end if;
 return new;
end $$;
create trigger move_daily after update of date on operations_private.schedule for each row execute function academy_private.sync_daily();

create function academy_private.assign_daily(p jsonb) returns jsonb language plpgsql set search_path='' as $$
declare cid uuid:=(p->>'course_id')::uuid; l record; i int; spec jsonb; tid uuid; n int:=0;
begin
 perform pg_advisory_xact_lock(hashtextextended('monc-operations-write',0));
 if not academy_private.can_teach(cid) or not exists(select 1 from academy_private.terms t where t.course_id=cid) then raise exception 'forbidden';end if;
 if exists(select 1 from academy_private.daily_tasks where course_id=cid) then raise exception 'already_started';end if;
 if jsonb_array_length(p->'weeks') is distinct from 7 then raise exception 'incomplete_weeks';end if;
 for l in select a.*,s.date from academy_private.lessons a join operations_private.schedule s on a.event_id=s.id
  where a.course_id=cid and a.seq<8 order by a.seq loop
  spec:=p->'weeks'->(l.seq-1);
  if coalesce(length(trim(spec->>'prompt')),0) not between 1 and 12000 or coalesce(spec->>'kind','') not in ('text','audio','video')
   then raise exception 'incomplete_weeks';end if;
  for i in 1..6 loop
   if extract(isodow from l.date+i)>5 or l.date+i<(now() at time zone 'Asia/Seoul')::date then continue;end if;
   insert into academy_private.tasks(course_id,title,kind,prompt,due_at,created_by)
    values(cid,l.seq||'회 · '||l.subject||' 연습',spec->>'kind',trim(spec->>'prompt'),
     ((l.date+i)+time '23:59:59.999999') at time zone 'Asia/Seoul',auth.uid()) returning id into tid;
   insert into academy_private.daily_tasks values(tid,cid,l.seq,i);
   n:=n+1;
  end loop;
 end loop;
 if n=0 then raise exception 'no_days';end if;
 return jsonb_build_object('count',n);
end $$;

-- 분모는 마감이 지난 유효 과제, 지각 여부는 최초 제출로 판단한다.
create view academy_private.practice as
 select e.id enrollment_id,e.member_id,e.course_id,e.display_name,a.id task_id,a.title,a.kind,a.due_at,
 (a.due_at at time zone 'Asia/Seoul')::date as day,d.seq,w.id work_id,w.state,
 v.submitted_at,v.late,rv.published_at,ls.subject,s.staff_ids[1] teacher
 from academy_private.daily_tasks d join academy_private.tasks a on a.id=d.task_id
 join academy_private.lessons ls on ls.course_id=d.course_id and ls.seq=d.seq
 join operations_private.schedule s on s.id=ls.event_id
 join academy_private.enrollments e on e.course_id=d.course_id and e.status<>'revoked'
  and (a.due_at at time zone 'Asia/Seoul')::date between e.starts_on and e.ends_on
 left join academy_private.work w on w.task_id=d.task_id and w.enrollment_id=e.id
 left join lateral(select submitted_at,late from academy_private.versions where work_id=w.id order by number limit 1) v on true
 left join lateral(select max(r.published_at) published_at from academy_private.reviews r join academy_private.versions b on b.id=r.version_id where b.work_id=w.id) rv on true;
revoke all on academy_private.practice from public,anon,authenticated,service_role;
create function academy_private.progress(eid uuid) returns jsonb language sql stable set search_path='' as $$
 select jsonb_build_object('normal',count(*) filter(where not late),'late',count(*) filter(where late),'missing',count(*) filter(where submitted_at is null),
 'total',count(*),'rate',round(100.0*count(*) filter(where not late)/nullif(count(*),0)))
 from academy_private.practice where enrollment_id=eid and due_at<now()
$$;

create function academy_private.my_learning() returns jsonb language sql stable set search_path='' as $$
 select jsonb_build_object('today',(now() at time zone 'Asia/Seoul')::date,
 'courses',coalesce(jsonb_agg(jsonb_build_object('id',e.id,'title',c.title,'starts',e.starts_on,'ends',academy_private.access_end(e),
 'closed',now()>=academy_private.final_class(c.id),'progress',academy_private.progress(e.id),
 'next',(select j-'staff' from jsonb_array_elements(academy_private.term_view(e.course_id)->'lessons') j
  where ((j->>'day')::date+(j->>'end')::time) at time zone 'Asia/Seoul'>now() order by j->>'day' limit 1),
 'time',t.at_time,'tasks',coalesce((select jsonb_agg(to_jsonb(y) order by y.day desc) from (
  select x.task_id,x.title,x.day,x.seq,x.kind,x.state,x.late,x.submitted_at,x.published_at,to_char(x.due_at at time zone 'Asia/Seoul','HH24:MI') deadline from academy_private.practice x
   where x.enrollment_id=e.id and x.day<=(now() at time zone 'Asia/Seoul')::date
   union all
   select z.id,z.title,(z.due_at at time zone 'Asia/Seoul')::date,null,z.kind,b.state,k.late,k.submitted_at,
    (select max(r.published_at) from academy_private.reviews r join academy_private.versions h on h.id=r.version_id where h.work_id=b.id),to_char(z.due_at at time zone 'Asia/Seoul','HH24:MI')
   from academy_private.tasks z left join academy_private.work b on b.task_id=z.id and b.enrollment_id=e.id
   left join lateral(select submitted_at,late from academy_private.versions where work_id=b.id order by number limit 1) k on true
   where z.course_id=e.course_id and not exists(select 1 from academy_private.daily_tasks d where d.task_id=z.id)
    and (z.due_at at time zone 'Asia/Seoul')::date between e.starts_on and e.ends_on
    and (z.due_at at time zone 'Asia/Seoul')::date<=(now() at time zone 'Asia/Seoul')::date) y),'[]')) order by e.starts_on desc),'[]'))
 from academy_private.enrollments e join academy_private.terms t on e.course_id=t.course_id join academy_private.courses c on c.id=t.course_id
 where e.member_id=auth.uid() and e.status<>'revoked' and academy_private.access_end(e)>=(now() at time zone 'Asia/Seoul')::date
$$;
-- 전날 미제출은 학생 기준으로 묶되 담당하지 않는 반의 기록은 응답에 담지 않는다.
create function academy_private.follow_list() returns jsonb language sql stable set search_path='' as $$
 select coalesce(jsonb_agg(to_jsonb(v) order by v.student),'[]') from (
 select x.member_id,max(x.display_name) student, array_agg(x.title order by x.title) tasks,
    f.owner_id,coalesce(f.revision,0) revision, f.owner_id=auth.uid() mine,
    (select jsonb_agg(jsonb_build_object('id',a.member_id,'name',a.name) order by a.name)
     from monc_access.teachers a where exists(select 1 from academy_private.enrollments y
      join academy_private.staff t on t.course_id=y.course_id and t.member_id=a.member_id
      join academy_private.terms r on r.course_id=y.course_id where y.member_id=x.member_id and y.status='active'
       and (now() at time zone 'Asia/Seoul')::date between y.starts_on and y.ends_on)) teachers,
    (select jsonb_build_object('at',z.created_at,'body',z.body,'author',s.name) from academy_private.contact_log z
     left join operations_private.staff s on s.member_id=z.actor where z.member_id=x.member_id and z.body is not null order by z.created_at desc limit 1) last_contact
 from academy_private.practice x left join academy_private.followup f on f.member_id=x.member_id
 where x.day=(now() at time zone 'Asia/Seoul')::date-1 and x.submitted_at is null
   and monc_access.can_review(x.course_id,x.enrollment_id) and now()<academy_private.final_class(x.course_id)
 group by x.member_id,f.owner_id,f.revision) v
$$;
create function academy_private.follow_action(p jsonb) returns jsonb language plpgsql set search_path='' as $$
declare target uuid:=(p->>'member')::uuid; who uuid:=auth.uid(); dest uuid:=(p->>'owner')::uuid; note text:=nullif(trim(p->>'body'),'');
 found_row jsonb; prior uuid;
begin
 perform pg_advisory_xact_lock(hashtextextended('academy-contact:'||target,0));
 select j into found_row from jsonb_array_elements(academy_private.follow_list()) j where j->>'member_id'=target::text;
 if found_row is null or not exists(select 1 from jsonb_array_elements(found_row->'teachers') r where r->>'id'=dest::text) then raise exception 'follow_closed';end if;
 prior:=(found_row->>'owner_id')::uuid;
 if (p->>'revision')::int is distinct from (found_row->>'revision')::int then raise exception 'conflict';end if;
 if note is not null and (who is distinct from prior or who<>dest) then raise exception 'not_owner';end if;
 if note is null and prior is not null and prior<>who and not monc_access.allowed('plan_class') and exists(
   select 1 from jsonb_array_elements(found_row->'teachers') j where j->>'id'=prior::text) then raise exception 'not_owner';end if;
 insert into academy_private.followup(member_id,owner_id,revision) values(target,dest,1)
 on conflict(member_id) do update set owner_id=dest,revision=academy_private.followup.revision+1;
 insert into academy_private.contact_log(member_id,actor,owner_id,body) values(target,who,dest,note);
 return '{"ok":true}';
end $$;

create function academy_private.class_learning(cid uuid) returns jsonb language plpgsql stable set search_path='' as $$
begin
 if not academy_private.can_teach(cid) or not exists(select 1 from academy_private.terms where course_id=cid) then raise exception 'forbidden';end if;
 return jsonb_build_object('me',auth.uid(),'term',academy_private.term_view(cid),
 'count',(select count(*) from academy_private.daily_tasks where course_id=cid),
 'students',coalesce((select jsonb_agg(jsonb_build_object('id',e.id,'name',e.display_name,'progress',academy_private.progress(e.id)) order by e.display_name)
   from academy_private.enrollments e where e.course_id=cid and monc_access.can_review(cid,e.id)),'[]'),
 'queue',coalesce((select jsonb_agg(jsonb_build_object('id',x.enrollment_id,'name',x.display_name,'task',x.task_id,'subject',x.subject,'day',x.day,
    'late',x.late,'mine',t.member_id=auth.uid()) order by x.day,x.subject)
   from academy_private.practice x left join operations_private.staff t on t.id=x.teacher
   where x.course_id=cid and x.state='submitted' and monc_access.can_review(cid,x.enrollment_id)),'[]'),
 'missing',academy_private.follow_list());
end $$;

create function academy_private.learning_archive(p jsonb) returns jsonb language plpgsql stable set search_path='' as $$
declare e academy_private.enrollments; target uuid:=auth.uid(); eid uuid:=nullif(p->>'enrollment','')::uuid; result jsonb;
begin
 if eid is not null then
  select * into e from academy_private.enrollments where id=eid;
  if e.id is null or not monc_access.can_review(e.course_id,e.id) or not exists(select 1 from academy_private.terms where course_id=e.course_id)
    then raise exception 'forbidden';end if;
  target:=e.member_id;
 end if;
 select jsonb_build_object('classwork',coalesce(jsonb_agg(jsonb_build_object('id',w.id,'title',a.title,'body',v.body,'submitted',v.submitted_at,
  'course',c.title,'draft',case when eid is null then w.draft end,'feedback',case when academy_private.access_end(y)>=(now() at time zone 'Asia/Seoul')::date then
   (select jsonb_agg(r.body order by r.published_at desc) from academy_private.reviews r join academy_private.versions z on z.id=r.version_id
    where z.work_id=w.id and r.published_at is not null) end) order by v.submitted_at desc nulls last),'[]')) into result
 from academy_private.enrollments y join academy_private.terms t on t.course_id=y.course_id join academy_private.courses c on c.id=y.course_id
 join academy_private.work w on w.enrollment_id=y.id join academy_private.tasks a on a.id=w.task_id
 left join lateral(select * from academy_private.versions where work_id=w.id order by number desc limit 1) v on true
 where y.member_id=target and (eid is null or y.id=eid) and (v.id is not null or eid is null and length(trim(w.draft))>0);
 if eid is not null then
  result:=result||jsonb_build_object('notes',coalesce((select jsonb_agg(jsonb_build_object('id',n.id,'body',n.body,'at',n.created_at,'author',s.name,
   'mine',n.author=auth.uid(),'parent',n.parent,'previous',exists(select 1 from academy_private.advising r where r.parent=n.id)) order by n.created_at desc)
   from academy_private.advising n left join operations_private.staff s on s.member_id=n.author where n.enrollment_id=eid),'[]'));
 end if;
 return result||academy_private.personal_entries(target);
end $$;
create function academy_private.coach_note(p jsonb) returns jsonb language plpgsql set search_path='' as $$
declare eid uuid:=(p->>'enrollment')::uuid; prev uuid:=nullif(p->>'parent','')::uuid;
begin
 if not exists(select 1 from academy_private.enrollments e join academy_private.terms t on t.course_id=e.course_id
   where e.id=eid and monc_access.can_review(e.course_id,eid)) then raise exception 'forbidden';end if;
 if prev is not null and not exists(select 1 from academy_private.advising where id=prev and enrollment_id=eid and author=auth.uid()) then raise exception 'forbidden';end if;
 insert into academy_private.advising(enrollment_id,author,parent,body) values(eid,auth.uid(),prev,trim(p->>'body'));
 return '{"ok":true}';
end $$;

revoke all on function academy_private.final_class(uuid),academy_private.access_end(academy_private.enrollments),
 academy_private.keep_media(),academy_private.extend_media(),academy_private.sync_daily(),academy_private.assign_daily(jsonb),
 academy_private.progress(uuid),academy_private.my_learning(),academy_private.follow_list(),academy_private.follow_action(jsonb),
 academy_private.class_learning(uuid),academy_private.learning_archive(jsonb),academy_private.coach_note(jsonb)
 from public,anon,authenticated,service_role;

do $patch$
declare f text:=replace(pg_get_functiondef('academy_private.dispatch(text,jsonb)'::regprocedure),chr(13),'');
begin
 f:=replace(f,'result:=monc_access.desk(p_action,p);',$boot$
    result:=monc_access.desk(p_action,p);
    if coalesce(p->>'scope','') in ('','desk') then
     result:=result||jsonb_build_object('learning',true,'usage_admin',monc_access.owner_staff(),
      'regular_courses',coalesce((select jsonb_agg(terms4.course_id) from academy_private.terms terms4
         where p->>'scope'='desk' and academy_private.can_teach(terms4.course_id)),'[]'));
    end if;$boot$);
 f:=replace(f,'y.ends_on>=(now() at time zone','academy_private.access_end(y)>=(now() at time zone');
 f:=replace(f,'if p_action in (''bootstrap'',''create_course''',$route$
 if p_action='learn_home' then return academy_private.my_learning();
 elsif p_action='learn_class' then return academy_private.class_learning((p->>'course_id')::uuid);
 elsif p_action='learn_start' then return academy_private.assign_daily(p);
 elsif p_action='learn_follow' then return academy_private.follow_action(p);
 elsif p_action='learn_inbox' then return jsonb_build_object('items',academy_private.follow_list());
 elsif p_action='learn_archive' then return academy_private.learning_archive(p);
 elsif p_action='learn_note' then return academy_private.coach_note(p);
 end if;
 if p_action in ('bootstrap','create_course'$route$);
 f:=replace(f,'    insert into academy_private.tasks(',$validate$
    if exists(select 1 from academy_private.terms j where j.course_id=c) and
      ((p->>'due_at')::timestamptz>=academy_private.final_class(c) or stamp>=academy_private.final_class(c)) then
      raise exception 'class_closed' using errcode='42501';end if;
    insert into academy_private.tasks($validate$);
 f:=replace(f,'where a.course_id=e.course_id',$new$where a.course_id=e.course_id
   and (not exists(select 1 from academy_private.terms j where j.course_id=e.course_id) or
     (e.starts_on<=(stamp at time zone 'Asia/Seoul')::date and academy_private.access_end(e)>=(stamp at time zone 'Asia/Seoul')::date and
      (not exists(select 1 from academy_private.daily_tasks j where j.task_id=a.id)
       or (a.due_at at time zone 'Asia/Seoul')::date<=(stamp at time zone 'Asia/Seoul')::date)))$new$);

 f:=replace(f,'if (t.due_at at time zone ''Asia/Seoul'')::date<e.starts_on',$new$
    if exists(select 1 from academy_private.terms j where j.course_id=e.course_id) and e.member_id=uid
       and (e.starts_on>(stamp at time zone 'Asia/Seoul')::date or academy_private.access_end(e)<(stamp at time zone 'Asia/Seoul')::date or
       (exists(select 1 from academy_private.daily_tasks j where j.task_id=t.id) and
         (t.due_at at time zone 'Asia/Seoul')::date>(stamp at time zone 'Asia/Seoul')::date))
       then raise exception 'class_closed' using errcode='42501';end if;
    if (t.due_at at time zone 'Asia/Seoul')::date<e.starts_on$new$);
 f:=replace(f,'writable:=e.member_id=uid and e.status=''active''',$new$
  if exists(select 1 from academy_private.terms j where j.course_id=e.course_id) and e.member_id=uid
     and academy_private.access_end(e)<(stamp at time zone 'Asia/Seoul')::date then raise exception 'class_closed' using errcode='42501';end if;
  writable:=e.member_id=uid and e.status='active'
    and coalesce(academy_private.final_class(e.course_id)>stamp,true)
    and (not exists(select 1 from academy_private.daily_tasks j where j.task_id=t.id) or
      (t.due_at at time zone 'Asia/Seoul')::date<=(stamp at time zone 'Asia/Seoul')::date)$new$);
 f:=replace(f,'''task'',to_jsonb(t),',$new$'task',to_jsonb(t)||jsonb_build_object('regular',exists(select 1 from academy_private.terms j where j.course_id=e.course_id)),$new$);
 if strpos(f,'''usage_admin''')=0 or strpos(f,'academy_private.learning_archive(p)')=0 or strpos(f,'academy_private.final_class(e.course_id)>stamp')=0
  or strpos(f,'j.task_id=a.id')=0 or strpos(f,'j.task_id=t.id) and')=0 or strpos(f,'''regular'',exists')=0 then raise exception '수업 함수 기준 확인 필요'; end if;
 execute f;
end $patch$;
commit;
notify pgrst,'reload schema';
