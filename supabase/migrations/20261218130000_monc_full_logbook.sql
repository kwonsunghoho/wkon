-- 정규반 공통 과제북. 원문과 도판은 비공개 저장소에서만 제공한다.
begin;
create table academy_private.book_plates(
 pos int primary key check(pos between 1 and 3),
 png text not null check(length(png) between 1 and 1200000 and png ~ '^[A-Za-z0-9+/]+=*$')
);
create table academy_private.pre_pages(
 member_id uuid not null references public.members(id),
 unit int not null check(unit between 0 and 7),
 edition int not null references academy_private.book_guides(revision),
 content jsonb not null check(jsonb_typeof(content)='object'),
 revision int not null default 1,
 saved_at timestamptz not null default now(),
 primary key(member_id,unit)
);
alter table academy_private.book_plates enable row level security;
alter table academy_private.pre_pages enable row level security;
revoke all on academy_private.book_plates,academy_private.pre_pages from public,anon,authenticated,service_role;

create or replace function academy_private.attach_voice(payload jsonb) returns jsonb language sql stable set search_path='' as $$
 select payload ||
 case when payload#>>'{units,1,voice}'='true'
 then jsonb_build_object('voiceImages',(select jsonb_agg(png order by pos) from academy_private.voice_images))
 else '{}'::jsonb end ||
 case when payload#>'{units,2,print}' is not null
 then jsonb_build_object('plates',(select jsonb_agg(png order by pos) from academy_private.book_plates))
 else '{}'::jsonb end
$$;
create function academy_private.book_access() returns jsonb language sql stable set search_path='' as $$
 with flags as (select
   public.monc_is_student() is true and exists(select 1 from public.members m where m.id=auth.uid() and m.archived_at is null and m.agreed_at is not null) as ok,
   exists(select 1 from academy_private.pre_pages where member_id=auth.uid()) as saved,
   exists(select 1 from academy_private.book_guides) and not exists(
    select 1 from academy_private.enrollments e join academy_private.terms t on t.course_id=e.course_id
    where e.member_id=auth.uid() and t.track='regular' and e.status='active'
      and e.ends_on>=(now() at time zone 'Asia/Seoul')::date) as waiting)
 select jsonb_build_object('logEligible',ok,'preBook',ok and waiting,'prePast',saved and not(ok and waiting)) from flags
$$;
create function academy_private.waiting_book(p jsonb,writing boolean) returns jsonb language plpgsql set search_path='' as $$
declare
 uid uuid:=auth.uid(); flags jsonb; allowed boolean; guide academy_private.book_guides;
 u int; v int; body jsonb; changed academy_private.pre_pages;
begin
 if uid is null or not exists(select 1 from public.members where id=uid and archived_at is null and agreed_at is not null)
 then raise exception 'forbidden';end if;
 perform pg_advisory_xact_lock(hashtextextended('book:'||uid::text,0));
 flags:=academy_private.book_access();
 allowed:=(flags->>'preBook')::boolean;
 if not allowed and (writing or not (flags->>'prePast')::boolean) then raise exception 'forbidden';end if;
 if allowed then
  select * into strict guide from academy_private.book_guides g where g.revision=coalesce(
    (select min(edition) from academy_private.pre_pages where member_id=uid),
    (select max(revision) from academy_private.book_guides));
 end if;
 if writing then
  if guide.revision is distinct from (p->>'edition')::int then raise exception 'conflict';end if;
  u:=(p->>'unit')::int;v:=(p->>'revision')::int;body:=p->'content';
  if u is null or u not between 0 and 7 or v is null or v<0 or jsonb_typeof(body) is distinct from 'object'
   or octet_length(body::text)>1100000 then raise exception 'invalid_page';end if;
  if exists(select 1 from jsonb_each(body) a where
    case when a.key ~ '^f(0|[1-9][0-9]?)$' then substr(a.key,2)::int>=jsonb_array_length(guide.units->u->'questions') else true end
    or jsonb_typeof(a.value)<>'string' or length(body->>a.key)>4000) then raise exception 'invalid_page';end if;
  if v=0 then
   insert into academy_private.pre_pages(member_id,unit,edition,content) values(uid,u,guide.revision,body)
   on conflict do nothing returning * into changed;
  else
   update academy_private.pre_pages set content=body,revision=revision+1,saved_at=now()
    where member_id=uid and unit=u and revision=v returning * into changed;
  end if;
  if changed.revision is null then raise exception 'conflict';end if;
  return jsonb_build_object('revision',changed.revision,'saved',changed.saved_at);
 end if;
 return academy_private.attach_voice(jsonb_build_object('student','정규반','course','반 배정 전 기록','today',(now() at time zone 'Asia/Seoul')::date,
  'teacher',false,'visible',allowed,'editable',allowed,'custom',true,'lessons','[]'::jsonb,'pages',coalesce((
   select jsonb_agg(jsonb_build_object('unit',unit,'content',content,'teacher',false,'revision',revision,'saved',saved_at) order by unit)
   from academy_private.pre_pages where member_id=uid),'[]'::jsonb)) ||
   case when allowed then jsonb_build_object('units',guide.units,'edition',guide.revision) else '{}'::jsonb end);
end $$;

-- 같은 질문인 주차만 연결하고 다른 양식의 기록이나 기존 반 답변은 덮어쓰지 않는다.
create function academy_private.move_pre_pages() returns trigger language plpgsql set search_path='' as $$
begin
 if new.status='active' and new.ends_on>=(now() at time zone 'Asia/Seoul')::date and
   exists(select 1 from academy_private.terms where course_id=new.course_id and track='regular') then
  perform pg_advisory_xact_lock(hashtextextended('book:'||new.member_id::text,0));
  with moved as (
   insert into academy_private.log_pages(enrollment_id,unit,teacher,content,revision,author,saved_at)
   select new.id,p.unit,false,p.content,p.revision,p.member_id,p.saved_at
   from academy_private.pre_pages p join academy_private.book_guides src on src.revision=p.edition
    join academy_private.book_editions b on b.course_id=new.course_id
    join academy_private.book_guides dst on dst.revision=b.revision
   where p.member_id=new.member_id and src.units->p.unit->'questions'=dst.units->p.unit->'questions'
   on conflict do nothing returning unit
  ) delete from academy_private.pre_pages p using moved m where p.member_id=new.member_id and p.unit=m.unit;
 end if;
 return new;
end $$;
create trigger connect_pre_book after insert or update of status,ends_on on academy_private.enrollments
 for each row execute function academy_private.move_pre_pages();
revoke all on function academy_private.move_pre_pages(),academy_private.book_access(),academy_private.waiting_book(jsonb,boolean)
 from public,anon,authenticated,service_role;

do $patch$
declare f text;g text;
begin
 f:=pg_get_functiondef('academy_private.edit_book(jsonb,boolean)'::regprocedure);
 g:=replace(f,$a$'sheet','voice']<>'{}'::jsonb$a$,$b$'sheet','voice','print']<>'{}'::jsonb
    or (w ? 'print' and (k not between 2 and 8 or jsonb_typeof(w->'print') is distinct from 'array'
      or jsonb_array_length(w->'print')<>(array[30,12,13,2,0,1,9])[k-1]
      or jsonb_array_length(w->'questions')<>(array[18,15,12,6,6,4,0])[k-1]
      or (k=8 and jsonb_array_length(w->'teacher')<>14)
      or exists(select 1 from jsonb_array_elements(w->'print') s where jsonb_typeof(s)<>'string'
        or length(trim(s#>>'{}')) not between 1 and 1000)))$b$);
 if g=f then raise exception 'print_shape';end if;
 f:=replace(g,'else jsonb_array_length(items) not between 1 and 16 end',
  $b$when k=2 and w ? 'print' and col='questions' then jsonb_array_length(items)<>18 else jsonb_array_length(items) not between 1 and 16 end$b$);
 if f=g then raise exception 'question_shape';end if;
 execute f;

 f:=pg_get_functiondef('academy_private.logbook(jsonb,boolean)'::regprocedure);
 g:=replace(f,$a$else '^f([0-9]|1[0-5])$'$a$,$b$when u=2 and mine and exists(
   select 1 from academy_private.book_editions b join academy_private.book_guides g using(revision)
   where b.course_id=e.course_id and (g.units->2) ? 'print')
   then '^f([0-9]|1[0-7])$' else '^f([0-9]|1[0-5])$'$b$);
 if f=g then raise exception 'page_shape';end if;
 g:=replace(g,'(case when u=0 then 1100000 else 100000 end)','1100000');
 f:=replace(g,'visible:=academy_private.access_end(e)>=today;',$b$visible:=academy_private.access_end(e)>=today;
 if mine and visible and (academy_private.book_access()->>'logEligible')::boolean is not true then
  if writing or not exists(select 1 from academy_private.log_pages where enrollment_id=e.id and not teacher) then raise exception 'forbidden';end if;
  visible:=false;
 end if;$b$);
 if f=g then raise exception 'book_access';end if;
 g:=replace(f,'editable:=e.status','editable:=visible and e.status');
 if f=g then raise exception 'book_write';end if;
 execute g;
 f:=pg_get_functiondef('academy_private.dispatch(text,jsonb)'::regprocedure);
 g:=replace(f,$a$return academy_private.guided_book(p,p_action='log_write');$a$,$b$
   if p->>'enrollment'='waiting' then return academy_private.waiting_book(p,p_action='log_write');end if;
   return academy_private.guided_book(p,p_action='log_write');$b$);
 if f=g then raise exception 'book_dispatch';end if;
 f:=replace(g,$a$result:=result||jsonb_build_object('learning',true$a$,$b$result:=result||academy_private.book_access()||jsonb_build_object('learning',true$b$);
 if f=g then raise exception 'book_bootstrap';end if;
 execute f;
end $patch$;
commit;
