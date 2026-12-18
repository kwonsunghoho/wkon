-- 정규반 승준로그북 공통 양식. 새 반을 만들 때 선택한 판을 유지한다.
begin;
create table academy_private.book_guides(
 revision int primary key check(revision>0),
 units jsonb not null check(jsonb_typeof(units)='array' and jsonb_array_length(units)=9),
 author uuid not null, saved_at timestamptz not null default now()
);
create table academy_private.book_editions(
 course_id uuid primary key references academy_private.terms(course_id) on delete cascade,
 revision int not null references academy_private.book_guides(revision)
);
alter table academy_private.book_guides enable row level security;
alter table academy_private.book_editions enable row level security;
revoke all on academy_private.book_guides,academy_private.book_editions from public,anon,authenticated,service_role;

create function academy_private.pin_book() returns trigger language plpgsql set search_path='' as $$
begin
 if new.track='regular' then
  insert into academy_private.book_editions(course_id,revision)
    select new.course_id,g.revision from academy_private.book_guides g order by g.revision desc limit 1;
 end if;
 return new;
end $$;
create trigger book_on_creation after insert on academy_private.terms for each row execute function academy_private.pin_book();

create function academy_private.edit_book(p jsonb,writing boolean) returns jsonb
language plpgsql set search_path='' as $$
declare old_version int; w jsonb; units jsonb:=p->'units'; k int:=0; col text; items jsonb;
begin
 if monc_access.owner_staff() is not true then raise exception 'forbidden';end if;
 if writing then
  perform pg_advisory_xact_lock(hashtextextended('monc-book-guide',0));
  select coalesce(max(revision),0) into old_version from academy_private.book_guides;
  if old_version is distinct from (p->>'revision')::int then raise exception 'guide_changed';end if;
  if jsonb_typeof(units) is distinct from 'array' or jsonb_array_length(units)<>9 or octet_length(units::text)>550000
    then raise exception 'invalid_guide';end if;
  for w in select value from jsonb_array_elements(units) loop
   if jsonb_typeof(w) is distinct from 'object' or w-array['title','tip','task','kind','questions','teacher']<>'{}'::jsonb
     or jsonb_typeof(w->'title') is distinct from 'string' or length(trim(w->>'title')) not between 1 and 40
     or jsonb_typeof(w->'tip') is distinct from 'string' or length(w->>'tip')>1000
     or jsonb_typeof(w->'task') is distinct from 'string' or length(w->>'task')>4000
     or jsonb_typeof(w->'kind') is distinct from 'string' or w->>'kind' not in ('','text','audio','video')
     or (w->>'kind'<>'' and (k not between 1 and 7 or trim(w->>'task')=''))
    then raise exception 'invalid_guide';end if;
   foreach col in array array['questions','teacher'] loop
    items:=w->col;
    if jsonb_typeof(items) is distinct from 'array'
       or (case when (k=0 and col='teacher') or (k=8 and col='questions')
          then jsonb_array_length(items)<>0 else jsonb_array_length(items) not between 1 and 16 end)
       or exists(select 1 from jsonb_array_elements(items) q(val) where jsonb_typeof(val)<>'string'
          or length(trim(val#>>'{}')) not between 1 and 400)
     then raise exception 'invalid_guide';end if;
   end loop;
   k:=k+1;
  end loop;
  insert into academy_private.book_guides(revision,units,author) values(old_version+1,units,auth.uid());
 end if;
 return coalesce((select jsonb_build_object('revision',revision,'units',g.units,'saved_at',saved_at)
  from academy_private.book_guides g order by g.revision desc limit 1),'{"revision":0}'::jsonb);
end $$;

create function academy_private.guided_book(p jsonb,writing boolean) returns jsonb
language plpgsql set search_path='' as $$
declare result jsonb; units jsonb; count_fields int;
begin
 -- 조회 권한은 기존 로그북에서 먼저 검사한다. 만료 후에는 양식과 과제 원문을 보내지 않는다.
 if not writing then
  result:=academy_private.logbook(p,false);
  if (result->>'visible')::boolean is not true then
   return result||jsonb_build_object('custom',exists(select 1 from academy_private.enrollments e join academy_private.book_editions b on b.course_id=e.course_id where e.id=(p->>'enrollment')::uuid));
  end if;
 end if;
 select g.units into units from academy_private.enrollments e join academy_private.book_editions b on b.course_id=e.course_id
 join academy_private.book_guides g on g.revision=b.revision where e.id=(p->>'enrollment')::uuid;
 if writing then
  result:=academy_private.logbook(p,true);
  if units is not null then
   select jsonb_array_length(units->((p->>'unit')::int)->(case when e.member_id=auth.uid() then 'questions' else 'teacher' end))
     into count_fields from academy_private.enrollments e where e.id=(p->>'enrollment')::uuid;
   if exists(select 1 from jsonb_object_keys(p->'content') a(key) where substr(a.key,2)::int>=count_fields)
     then raise exception 'invalid_page';end if;
  end if;
  return result;
 end if;
 return result||jsonb_build_object('units',units);
end $$;

create function academy_private.guided_practice(cid uuid) returns jsonb
language plpgsql stable set search_path='' as $$
declare result jsonb:=academy_private.regular_template(cid); picked jsonb;
begin
 select jsonb_object_agg((n-2)::text,jsonb_build_object('prompt',w->>'task','kind',w->>'kind')) into picked
 from academy_private.book_editions b join academy_private.book_guides g using(revision)
 cross join lateral jsonb_array_elements(g.units) with ordinality x(w,n)
 where b.course_id=cid and n between 2 and 8 and w->>'kind'<>'';
 return case when picked is null then result else result||jsonb_build_object('guide_tasks',picked) end;
end $$;
revoke all on function academy_private.pin_book(),academy_private.edit_book(jsonb,boolean),
 academy_private.guided_book(jsonb,boolean),academy_private.guided_practice(uuid) from public,anon,authenticated,service_role;
do $patch$
declare prior text; f text;
begin
 prior:=pg_get_functiondef('academy_private.dispatch(text,jsonb)'::regprocedure);
 f:=replace(prior,$old$return academy_private.logbook(p,p_action='log_write');$old$,
 $new$return academy_private.guided_book(p,p_action='log_write');
 elsif p_action in ('book_guide','book_publish') then return academy_private.edit_book(p,p_action='book_publish');$new$);
 if f=prior then raise exception '로그북 경로 확인 필요';end if;
 prior:=f;
 f:=replace(f,'return academy_private.regular_template(','return academy_private.guided_practice(');
 if f=prior then raise exception '과제 경로 확인 필요';end if;
 execute f;
end $patch$;
commit;
