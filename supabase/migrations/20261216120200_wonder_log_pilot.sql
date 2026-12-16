-- 한 기수의 수강 기록에 귀속된 공동 편집 문서. 공개 알림에는 본문·커서를 넣지 않는다.
begin;
set local lock_timeout='3s';
-- 검증용 기수의 명시된 수강생만 허용한다. 실명·교재는 비공개 등록한다.
create table wonder_private.log_pilot (
 app uuid primary key references wonder_private.applications on delete cascade,
 grp uuid not null references wonder_private.groups on delete cascade,
 student uuid not null references public.members on delete cascade
);
create table wonder_private.log_books (
 app uuid primary key references wonder_private.applications on delete cascade,
 opened timestamptz default now() not null, revision bigint not null default 0
);
create table wonder_private.log_teachers (
 group_id uuid references wonder_private.groups on delete cascade,
 person uuid references public.members on delete cascade, display_as text, primary key(group_id,person)
);
create table wonder_private.log_template (
 program uuid primary key references wonder_private.programs on delete cascade, body jsonb not null
);
create table wonder_private.log_changes (
 app uuid references wonder_private.log_books on delete cascade, n bigint, token uuid not null,
 field text not null check(field ~ '^[a-z0-9_.-]{1,128}$'), delta text not null check(length(delta) between 1 and 500000),
 actor uuid references public.members on delete set null, kind text not null, at timestamptz default clock_timestamp(),
 primary key(app,n),unique(app,token)
);
create index wonder_log_field on wonder_private.log_changes(app,field,n desc);
create table wonder_private.log_online (
 app uuid references wonder_private.log_books on delete cascade, session_id uuid, person uuid references public.members on delete cascade,
 pos jsonb, seen timestamptz, primary key(app,session_id)
);
create table wonder_private.log_topics (
 group_id uuid primary key references wonder_private.groups on delete cascade, title text not null check(length(title)<=120)
);
create table public.wonder_log_updates (
 app uuid primary key references wonder_private.log_books on delete cascade, changed timestamptz not null
);
alter table public.wonder_log_updates enable row level security;
revoke all on public.wonder_log_updates from public,anon,authenticated;
grant select on public.wonder_log_updates to authenticated;
alter table wonder_private.log_books enable row level security;
alter table wonder_private.log_pilot enable row level security;
alter table wonder_private.log_teachers enable row level security;
alter table wonder_private.log_changes enable row level security;
alter table wonder_private.log_template enable row level security;
alter table wonder_private.log_online enable row level security;
alter table wonder_private.log_topics enable row level security;
revoke all on wonder_private.log_pilot,wonder_private.log_books,wonder_private.log_teachers,wonder_private.log_template,
 wonder_private.log_changes,wonder_private.log_online,wonder_private.log_topics from public,anon,authenticated;

-- 개강 전 사전과제와 종강 후 본인 복습을 반 피드 기간과 분리한다.
create view wonder_private.log_members with (security_invoker=true) as
 select a.id app,a.program_id program,a.class_id grp,a.member_id student,e.display_name student_name,
 g.name class_name,p.name program_name,e.id enrollment,
 (e.status='active' and (e.ends_on is null or (now() at time zone 'Asia/Seoul')::date<=e.ends_on)) editable
 from wonder_private.applications a
 join wonder_private.log_pilot scope on scope.app=a.id and scope.grp=a.class_id and scope.student=a.member_id
 join wonder_private.groups g on g.id=a.class_id and g.program_id=a.program_id and g.kind='class'
 join wonder_private.programs p on p.id=a.program_id
 join academy_private.enrollments e on e.id=a.enrollment_id and e.member_id=a.member_id and e.course_id=g.course_id
 where p.slug='wonder-attendance-verification' and e.status in ('active','completed') and exists(select 1 from wonder_private.log_template t where t.program=p.id);
revoke all on wonder_private.log_members from public,anon,authenticated;

create function wonder_private.log_allowed(book uuid) returns boolean language sql stable security definer set search_path='' as $$
 select exists(
   select 1 from wonder_private.log_members m join public.members u on u.id=auth.uid() and u.agreed_at is not null
   where m.app=book and (m.student=u.id or (m.editable and exists(
    select 1 from wonder_private.log_teachers t where t.group_id=m.grp and t.person=u.id))))
$$;
revoke all on function wonder_private.log_allowed(uuid) from public,anon;
grant execute on function wonder_private.log_allowed(uuid) to authenticated;
create policy wonder_log_read on public.wonder_log_updates for select to authenticated using (wonder_private.log_allowed(app));
alter publication supabase_realtime add table public.wonder_log_updates;

create function wonder_private.log_api(act text, p jsonb default '{}') returns jsonb
language plpgsql security definer set search_path='' as $$
declare
 u uuid:=auth.uid(); b uuid:=(p->>'app')::uuid;
 sid uuid:=(p->>'session')::uuid; m wonder_private.log_members; meta jsonb:='{}'; rev bigint;
 f text; k text; v jsonb; updated boolean:=false; conflict boolean:=false;
begin
 if u is null or not exists(select from public.members where id=u and agreed_at is not null)
 then raise exception 'access' using errcode='42501'; end if;
 if act='list' then
   return coalesce((select jsonb_agg(jsonb_build_object('app',r.app,'program',r.program_name,'group',r.grp,'class',r.class_name,
     'name',r.student_name,'mine',r.student=u) order by r.program_name,r.class_name,r.student_name,r.app)
     from wonder_private.log_members r where r.student=u or (r.editable and exists(
       select from wonder_private.log_teachers t where t.group_id=r.grp and t.person=u))),'[]');
 end if;
 if act='entry' then
   return coalesce((select jsonb_build_object('enabled',true,'teacher',r.student<>u)
     from wonder_private.applications ownapp join wonder_private.log_members r on r.grp=ownapp.class_id and r.program=ownapp.program_id
     where ownapp.id=b and ownapp.member_id=u and (r.student=u or (r.editable and exists(
       select from wonder_private.log_teachers t where t.group_id=r.grp and t.person=u))) limit 1),jsonb_build_object('enabled',false));
 end if;
 if not wonder_private.log_allowed(b) then raise exception 'access' using errcode='42501'; end if;
 select * into strict m from wonder_private.log_members where app=b;
 if act='open' then
   insert into wonder_private.log_books(app) values(b) on conflict do nothing;
   meta:=jsonb_build_object('user',u,'book',to_jsonb(m)-'student'-'enrollment','teacher',u<>m.student,
      'videos',coalesce((select jsonb_agg(jsonb_build_object('id',v.media_id,'title',t.title,'at',v.submitted_at) order by v.submitted_at desc)
        from academy_private.work w join academy_private.versions v on v.work_id=w.id join academy_private.tasks t on t.id=w.task_id
        join academy_private.media media on media.id=v.media_id and media.owner_id=m.student
        where w.enrollment_id=m.enrollment and media.mime like 'video/%' and media.expires_at>now() and media.status='ready'),'[]'),
     'today',(select 'w'||(1+(((cs.starts_at at time zone 'Asia/Seoul')::date-(pg.policy->>'training_start')::date)/7))::text
       from wonder_private.class_sessions cs join wonder_private.programs pg on pg.id=m.program
       where cs.group_id=m.grp and not cs.cancelled and (cs.starts_at at time zone 'Asia/Seoul')::date=(now() at time zone 'Asia/Seoul')::date
       and (cs.starts_at at time zone 'Asia/Seoul')::date-(pg.policy->>'training_start')::date between 0 and 41
       and cs.title not like '%온라인%' order by cs.starts_at limit 1),
     'opened',(select opened from wonder_private.log_books where app=b),
     'schema',(select body from wonder_private.log_template where program=m.program));
 elsif act='topic' and u<>m.student and m.editable then
   insert into wonder_private.log_topics values(m.grp,trim(p->>'title')) on conflict(group_id) do update set title=excluded.title;
   update public.wonder_log_updates set changed=clock_timestamp() where app in (select app from wonder_private.log_members where grp=m.grp);
   return 'true';
 elsif act='leave' then
   delete from wonder_private.log_online where app=b and session_id=sid and person=u;
   return 'true';
 elsif act is distinct from 'sync' then raise exception 'access' using errcode='42501'; end if;
 if sid is null or jsonb_array_length(coalesce(p->'changes','[]'))>64 then raise exception 'request'; end if;
 if jsonb_array_length(p->'changes')>0 then
   if not m.editable then raise exception 'readonly' using errcode='42501'; end if;
   select revision into strict rev from wonder_private.log_books where app=b for update;
   for v in select * from jsonb_array_elements(p->'changes') loop
     f:=v->>'field'; k:=coalesce(v->>'kind','edit');
     if exists(select from wonder_private.log_changes where app=b and token=(v->>'token')::uuid) then continue; end if;
     if (f like 'staff.%' and u=m.student) or k not in ('edit','copy','restore') then raise exception 'access' using errcode='42501'; end if;
     if k in ('copy','restore') and (
        (k='copy' and exists(select from wonder_private.log_changes where app=b and field=f))
        or coalesce((v->>'base')::bigint,-1)<>rev) then conflict:=true; continue; end if;
     rev:=rev+1;
     insert into wonder_private.log_changes(app,n,token,field,delta,actor,kind)
       values(b,rev,(v->>'token')::uuid,f,v->>'delta',u,k);
     updated:=true;
   end loop;
   update wonder_private.log_books set revision=rev where app=b;
 end if;
 if m.editable and p ? 'pos' and length((p->'pos')::text)<2500 then
   insert into wonder_private.log_online values(b,sid,u,p->'pos',clock_timestamp())
   on conflict(app,session_id) do update set pos=excluded.pos,seen=excluded.seen where wonder_private.log_online.person=u;
   updated:=true;
   delete from wonder_private.log_online where app=b and seen<now()-interval '25 seconds';
 end if;
 if updated then
   insert into public.wonder_log_updates values(b,clock_timestamp()) on conflict(app) do update set changed=excluded.changed;
 end if;
 return meta||jsonb_build_object('conflict',conflict,'editable',m.editable,'classID',m.grp,
   'rev',(select revision from wonder_private.log_books where app=b),
   'topic',(select title from wonder_private.log_topics where group_id=m.grp),
   'teachers',coalesce((select jsonb_agg(coalesce(t.display_as,x.name) order by x.name) from wonder_private.log_teachers t join public.members x on x.id=t.person
     where t.group_id=m.grp and m.editable),'[]'),
   'online',coalesce((select jsonb_agg(jsonb_build_object('session',o.session_id,'name',coalesce((select t.display_as from wonder_private.log_teachers t where t.group_id=m.grp and t.person=o.person),x.name),'teacher',o.person<>m.student,'pos',o.pos))
     from wonder_private.log_online o join public.members x on x.id=o.person where o.app=b and o.session_id<>sid and o.person<>u
     and o.seen>clock_timestamp()-interval '15 seconds' and m.editable and (o.person=m.student or exists(
       select from wonder_private.log_teachers t where t.group_id=m.grp and t.person=o.person))),'[]'),
   'changes',coalesce((select jsonb_agg(jsonb_build_object('n',c.n,'field',c.field,'delta',c.delta,'at',c.at,'author',coalesce((select t.display_as from wonder_private.log_teachers t where t.group_id=m.grp and t.person=c.actor),x.name),'kind',c.kind) order by c.n)
     from (select * from wonder_private.log_changes where app=b and n>coalesce((p->>'after')::bigint,0) order by n limit 250) c
       left join public.members x on x.id=c.actor),'[]'));
end $$;
revoke all on function wonder_private.log_api(text,jsonb) from public,anon;
grant execute on function wonder_private.log_api(text,jsonb) to authenticated;
create function public.wonder_log(act text,p jsonb default '{}') returns jsonb
language sql security invoker set search_path='' as $$ select wonder_private.log_api(act,p) $$;
revoke all on function public.wonder_log(text,jsonb) from public,anon;
grant execute on function public.wonder_log(text,jsonb) to authenticated;
commit;
