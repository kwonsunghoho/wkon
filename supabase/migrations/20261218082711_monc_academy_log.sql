-- 정규반 승준로그북. 원더몬크와 별도 수강 번호에 연결한다.
begin;
create table academy_private.log_pages(
 enrollment_id uuid not null references academy_private.enrollments on delete cascade,
 unit int not null check(unit between 0 and 8),
 teacher boolean not null,
 content jsonb not null check(jsonb_typeof(content)='object'),
 revision int not null default 1,
 author uuid not null,
 saved_at timestamptz not null default now(),
 primary key(enrollment_id,unit,teacher),
 check(case when teacher then unit>0 else unit<8 end)
);
alter table academy_private.log_pages enable row level security;
revoke all on academy_private.log_pages from public,anon,authenticated,service_role;

create function academy_private.logbook(p jsonb,writing boolean) returns jsonb
language plpgsql set search_path='' as $$
declare
 e academy_private.enrollments; mine boolean; visible boolean; editable boolean;
 today date:=(now() at time zone 'Asia/Seoul')::date;
 u int; v int; body jsonb; changed academy_private.log_pages;
begin
 select a.* into e from academy_private.enrollments a join academy_private.terms t on t.course_id=a.course_id
 where a.id=(p->>'enrollment')::uuid and t.track='regular' and a.status<>'revoked' for share of a;
 if not found or auth.uid() is null then raise exception 'forbidden';end if;
 mine:=e.member_id is not distinct from auth.uid();
 if not mine and monc_access.can_review(e.course_id,e.id) is not true then raise exception 'forbidden';end if;
 visible:=academy_private.access_end(e)>=today;
 editable:=e.status='active' and today<=e.ends_on and (not mine or now()<academy_private.final_class(e.course_id));
 if writing then
  u:=(p->>'unit')::int; v:=(p->>'revision')::int; body:=p->'content';
  if editable is not true or u is null or not (case when mine then u between 0 and 7 else u between 1 and 8 end)
   then raise exception 'read_only';end if;
  if jsonb_typeof(body) is distinct from 'object' or octet_length(body::text)>100000 or v is null or v<0 then raise exception 'invalid_page';end if;
  if exists(select 1 from jsonb_each(body) a where a.key !~ '^f([0-9]|1[0-5])$'
    or jsonb_typeof(a.value)<>'string' or length(body->>a.key)>4000) then raise exception 'invalid_page';end if;
  if v=0 then
   insert into academy_private.log_pages(enrollment_id,unit,teacher,content,author)
   values(e.id,u,not mine,body,auth.uid()) on conflict do nothing returning * into changed;
  else
   update academy_private.log_pages set content=body,revision=revision+1,author=auth.uid(),saved_at=now()
   where enrollment_id=e.id and unit=u and teacher=(not mine) and revision=v returning * into changed;
  end if;
  if changed.revision is null then raise exception 'conflict';end if;
  return jsonb_build_object('revision',changed.revision,'saved',changed.saved_at);
 end if;
 return jsonb_build_object('course',(select title from academy_private.courses where id=e.course_id),
  'student',e.display_name,'teacher',not mine,'editable',editable,'visible',visible,'today',today,
  'lessons',case when visible then (select jsonb_agg(jsonb_build_object('seq',l.seq,'day',ev.date,'subject',l.subject,'name',s.name) order by l.seq)
    from academy_private.lessons l join operations_private.schedule ev on ev.id=l.event_id
    join operations_private.staff s on s.id=ev.staff_ids[1] where l.course_id=e.course_id) end,
  'pages',coalesce((select jsonb_agg(jsonb_build_object('unit',unit,'teacher',teacher,'content',content,
    'saved',saved_at,'revision',revision) order by unit,teacher) from academy_private.log_pages
    where enrollment_id=e.id and (not teacher or visible)),'[]'::jsonb));
end $$;

create function academy_private.log_archive(p jsonb) returns jsonb language sql stable set search_path='' as $$
 select academy_private.learning_archive(p)||jsonb_build_object('books',coalesce((
  select jsonb_agg(jsonb_build_object('id',e.id,'title',c.title,'starts',e.starts_on) order by e.starts_on desc)
  from academy_private.enrollments e join academy_private.terms t on t.course_id=e.course_id
   join academy_private.courses c on c.id=e.course_id
  where e.member_id=auth.uid() and p->>'enrollment' is null and e.status<>'revoked' and t.track='regular'
    and exists(select 1 from academy_private.log_pages l where l.enrollment_id=e.id and not l.teacher)
 ),'[]'::jsonb))
$$;
revoke all on function academy_private.logbook(jsonb,boolean),academy_private.log_archive(jsonb)
 from public,anon,authenticated,service_role;
do $patch$
declare prior text; f text;
begin
 prior:=pg_get_functiondef('academy_private.dispatch(text,jsonb)'::regprocedure);
 f:=replace(prior,'return academy_private.learning_archive(p);',$new$return academy_private.log_archive(p);
 elsif p_action in ('log_read','log_write') then return academy_private.logbook(p,p_action='log_write');$new$);
 if f=prior then raise exception '아카이브 경로 확인 필요';end if;
 execute f;
end $patch$;
commit;
