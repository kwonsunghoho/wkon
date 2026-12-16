-- 원더몬크 1기 수강 배정과 같은 반의 원더로그 권한을 연결한다.
begin;
set local lock_timeout='3s';
-- 반 이름을 바꾸더라도 확정한 반만 유지한다. 추가 반은 자동 공개하지 않는다.
create table wonder_private.log_classes (
 group_id uuid primary key references wonder_private.groups on delete cascade
);
alter table wonder_private.log_classes enable row level security;
revoke all on wonder_private.log_classes from public,anon,authenticated;
insert into wonder_private.log_classes(group_id)
 select g.id from wonder_private.groups g join wonder_private.programs p on p.id=g.program_id
 where p.slug='wonder-1' and g.kind='class' and g.name in ('1반','2반','3반');

create table wonder_private.log_permissions (
 group_id uuid references wonder_private.groups on delete cascade,
 person uuid references public.members on delete cascade,
 allowed boolean not null, changed_by uuid references public.members on delete set null,
 changed_at timestamptz not null default clock_timestamp(), primary key(group_id,person)
);
alter table wonder_private.log_permissions enable row level security;
revoke all on wonder_private.log_permissions from public,anon,authenticated;

-- 검증 수강생의 문서·수정 이력은 복사하지 않고 비공개 빈 양식만 분리한다.
insert into wonder_private.log_template(program,body)
select dst.id,t.body from wonder_private.log_template t
 join wonder_private.programs src on src.id=t.program and src.slug='wonder-attendance-verification'
 cross join wonder_private.programs dst where dst.slug='wonder-1'
 and jsonb_array_length(t.body->'sections')=13
on conflict(program) do nothing;

-- 소재 담당 세 자리는 실시간 연동하고, 명시적으로 제외한 선생님과 추가 선생님은 반별로 관리한다.
create view wonder_private.log_staff with (security_invoker=true) as
 select g.id group_id,s.member_id person,s.slot,coalesce(a.allowed,true) allowed
 from wonder_private.groups g join wonder_private.programs pg on pg.id=g.program_id and pg.slug='wonder-1'
 join wonder_private.sojae_teachers s on s.class_id=g.id
 left join wonder_private.log_permissions a on a.group_id=g.id and a.person=s.member_id
 where g.kind='class' and g.id in (select group_id from wonder_private.log_classes)
 union all
 select g.id,a.person,null::smallint,true
 from wonder_private.groups g join wonder_private.programs pg on pg.id=g.program_id and pg.slug='wonder-1'
 join wonder_private.log_permissions a on a.group_id=g.id and a.allowed
 where g.kind='class' and g.id in (select group_id from wonder_private.log_classes) and not exists(select 1 from wonder_private.sojae_teachers s where s.class_id=g.id and s.member_id=a.person);
create view wonder_private.log_instructors with (security_invoker=true) as
 select t.group_id,t.person,t.display_as from wonder_private.log_teachers t
 join wonder_private.groups g on g.id=t.group_id join wonder_private.programs pg on pg.id=g.program_id
 where pg.slug='wonder-attendance-verification'
 union all
 select s.group_id,s.person,case when m.is_owner then '몬크' end from wonder_private.log_staff s
 join public.members m on m.id=s.person and m.agreed_at is not null
 where s.allowed and not exists(
  select 1 from wonder_private.applications a join wonder_private.groups g on g.id=s.group_id
  where a.program_id=g.program_id and a.member_id=s.person and a.enrollment_id is not null);
revoke all on wonder_private.log_staff,wonder_private.log_instructors from public,anon,authenticated;

create or replace view wonder_private.log_members with (security_invoker=true) as
 select a.id app,a.program_id program,a.class_id grp,a.member_id student,e.display_name student_name,
 g.name class_name,p.name program_name,e.id enrollment,
 (e.status='active' and (e.ends_on is null or (now() at time zone 'Asia/Seoul')::date<=e.ends_on)) editable,
 (p.slug='wonder-attendance-verification') pilot
 from wonder_private.applications a
 left join wonder_private.log_pilot scope on scope.app=a.id and scope.grp=a.class_id and scope.student=a.member_id
 join wonder_private.groups g on g.id=a.class_id and g.program_id=a.program_id and g.kind='class'
 join wonder_private.programs p on p.id=a.program_id
 join academy_private.enrollments e on e.id=a.enrollment_id and e.member_id=a.member_id and e.course_id=g.course_id
 where ((p.slug='wonder-attendance-verification' and scope.app is not null) or
  (p.slug='wonder-1' and g.id in (select group_id from wonder_private.log_classes)
    and a.final_result='passed' and a.final_at<=now() and a.reply='accepted' and a.tuition_pay='confirmed'))
 and e.status in ('active','completed') and exists(select 1 from wonder_private.log_template t where t.program=p.id);
revoke all on wonder_private.log_members from public,anon,authenticated;

create or replace function wonder_private.log_allowed(book uuid) returns boolean language sql stable security definer set search_path='' as $$
 select exists(
   select 1 from wonder_private.log_members m join public.members u on u.id=auth.uid() and u.agreed_at is not null
   where m.app=book and (m.student=u.id or (m.editable and exists(
    select 1 from wonder_private.log_instructors t where t.group_id=m.grp and t.person=u.id))))
$$;
revoke all on function wonder_private.log_allowed(uuid) from public,anon;
grant execute on function wonder_private.log_allowed(uuid) to authenticated;
create or replace function wonder_private.log_api(act text, p jsonb default '{}') returns jsonb
language plpgsql security definer set search_path='' as $$
declare
 gid uuid:=(p->>'group')::uuid; person_id uuid:=(p->>'person')::uuid;
 u uuid:=auth.uid(); b uuid:=(p->>'app')::uuid;
 sid uuid:=(p->>'session')::uuid; m wonder_private.log_members; meta jsonb:='{}'; rev bigint;
 f text; k text; v jsonb; updated boolean:=false; conflict boolean:=false;
begin
 if u is null or not exists(select from public.members where id=u and agreed_at is not null)
 then raise exception 'access' using errcode='42501'; end if;
 if act in ('staff','find_teacher','set_teacher') then
   if not exists(select 1 from public.members x where x.id=u and x.role='admin' and x.is_owner)
   then raise exception 'access' using errcode='42501'; end if;
   if act='staff' then
     return coalesce((select jsonb_agg(jsonb_build_object('id',g.id,'name',g.name,
       'count',(select count(*) from wonder_private.log_members lm where lm.grp=g.id and lm.editable),
       'people',coalesce((select jsonb_agg(jsonb_build_object('id',s.person,'name',case when x.is_owner then '몬크' else x.name end,
          'slot',s.slot,'active',i.person is not null,'allowed',s.allowed) order by s.slot,x.name)
         from wonder_private.log_staff s join public.members x on x.id=s.person
         left join wonder_private.log_instructors i on i.group_id=s.group_id and i.person=s.person
         where s.group_id=g.id),'[]')) order by g.name,g.id)
      from wonder_private.groups g join wonder_private.programs pg on pg.id=g.program_id
      where pg.slug='wonder-1' and g.id in (select group_id from wonder_private.log_classes) and g.kind='class'),'[]');
   end if;
   if not exists(select 1 from wonder_private.groups g join wonder_private.programs pg on pg.id=g.program_id
    where g.id=gid and g.id in (select group_id from wonder_private.log_classes) and g.kind='class' and pg.slug='wonder-1') then raise exception 'access' using errcode='42501'; end if;
   if act='find_teacher' then
     select x.id into person_id from public.members x where x.agreed_at is not null and
      lower(trim(x.email))=lower(trim(p->>'email')) and position('@' in x.email)>1
      group by lower(trim(x.email)),x.id order by x.id limit 1;
     if person_id is null or (select count(*) from public.members x where x.agreed_at is not null
       and lower(trim(x.email))=lower(trim(p->>'email')))<>1 then return 'null'; end if;
   end if;
   if act='find_teacher' or (p->>'allow')::boolean then
     if not exists(select 1 from public.members x where x.id=person_id and x.agreed_at is not null)
        or exists(select 1 from wonder_private.applications a join wonder_private.groups g on a.program_id=g.program_id
          where g.id=gid and a.member_id=person_id and a.enrollment_id is not null)
      then raise exception '이 계정은 담당 선생님으로 추가할 수 없어요.' using errcode='22023'; end if;
     if act='find_teacher' then
       return (select jsonb_build_object('id',x.id,'name',case when x.is_owner then '몬크' else x.name end)
               from public.members x where x.id=person_id);
     end if;
   end if;
   if person_id is null or jsonb_typeof(p->'allow') is distinct from 'boolean' then raise exception 'request'; end if;
   if exists(select from wonder_private.sojae_teachers s where s.class_id=gid and s.member_id=person_id)
      = (p->>'allow')::boolean then
     delete from wonder_private.log_permissions a where a.group_id=gid and a.person=person_id;
   else
     insert into wonder_private.log_permissions(group_id,person,allowed,changed_by) values(gid,person_id,(p->>'allow')::boolean,u)
     on conflict(group_id,person) do update set allowed=excluded.allowed,changed_by=u,changed_at=clock_timestamp();
   end if;
   return 'true';
 end if;
 if act='list' then
   return coalesce((select jsonb_agg(jsonb_build_object('app',r.app,'program',r.program_name,'group',r.grp,'class',r.class_name,
     'name',r.student_name,'mine',r.student=u,'trial',r.pilot) order by r.program_name,r.class_name,r.student_name,r.app)
     from wonder_private.log_members r where r.student=u or (r.editable and exists(
       select from wonder_private.log_instructors t where t.group_id=r.grp and t.person=u))),'[]');
 end if;
 if act='entry' then
   return coalesce((select jsonb_build_object('enabled',true,'teacher',r.student<>u,'trial',r.pilot,'app',r.app)
     from wonder_private.log_members r
     where (r.app=b or (r.pilot and exists(select 1 from wonder_private.applications a
       where a.id=b and a.member_id=u and a.class_id=r.grp and a.program_id=r.program)))
       and wonder_private.log_allowed(r.app) order by (r.app=b) desc limit 1),jsonb_build_object('enabled',false));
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
   'teachers',coalesce((select jsonb_agg(coalesce(t.display_as,x.name) order by x.name) from wonder_private.log_instructors t join public.members x on x.id=t.person
     where t.group_id=m.grp and m.editable),'[]'),
   'online',coalesce((select jsonb_agg(jsonb_build_object('session',o.session_id,'name',coalesce((select t.display_as from wonder_private.log_instructors t where t.group_id=m.grp and t.person=o.person),x.name),'teacher',o.person<>m.student,'pos',o.pos))
     from wonder_private.log_online o join public.members x on x.id=o.person where o.app=b and o.session_id<>sid and o.person<>u
     and o.seen>clock_timestamp()-interval '15 seconds' and m.editable and (o.person=m.student or exists(
       select from wonder_private.log_instructors t where t.group_id=m.grp and t.person=o.person))),'[]'),
   'changes',coalesce((select jsonb_agg(jsonb_build_object('n',c.n,'field',c.field,'delta',c.delta,'at',c.at,'author',coalesce((select t.display_as from wonder_private.log_instructors t where t.group_id=m.grp and t.person=c.actor),x.name),'kind',c.kind) order by c.n)
     from (select * from wonder_private.log_changes where app=b and n>coalesce((p->>'after')::bigint,0) order by n limit 250) c
       left join public.members x on x.id=c.actor),'[]'));
end $$;
revoke all on function wonder_private.log_api(text,jsonb) from public,anon;
grant execute on function wonder_private.log_api(text,jsonb) to authenticated;
commit;
