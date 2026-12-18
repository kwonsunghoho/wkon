-- 관리자 본인 연습장. 수강 등록, 이관, 강사 평가와 연결하지 않는다.
begin;
create table academy_private.admin_book_pages (
 member_id uuid not null references public.members(id) on delete cascade,
 edition int not null references academy_private.book_guides(revision),
 unit int not null check(unit between 0 and 7),
 revision int not null default 1 check(revision>0),
 content jsonb not null check(jsonb_typeof(content)='object'),
 saved_at timestamptz not null default now(),
 primary key(member_id,edition,unit)
);
alter table academy_private.admin_book_pages enable row level security;
revoke all on academy_private.admin_book_pages from public,anon,authenticated,service_role;

create function academy_private.can_practice_book() returns boolean language sql stable set search_path='' as $$
 select public.is_admin() is true and exists(
   select 1 from public.members m where m.id=auth.uid() and m.archived_at is null and m.agreed_at is not null
 ) and exists(select 1 from academy_private.book_guides)
$$;

create function academy_private.practice_book(p jsonb,writing boolean) returns jsonb language plpgsql set search_path='' as $$
declare
 uid uuid:=auth.uid(); guide academy_private.book_guides;
 u int; v int; body jsonb; changed academy_private.admin_book_pages;
begin
 if not academy_private.can_practice_book() then raise exception 'forbidden';end if;
 if writing then perform pg_advisory_xact_lock_shared(hashtextextended('monc-book-guide',0));end if;
 select * into strict guide from academy_private.book_guides order by revision desc limit 1;
 if writing then
  if guide.revision is distinct from (p->>'edition')::int then raise exception 'conflict';end if;
  u:=(p->>'unit')::int;v:=(p->>'revision')::int;body:=p->'content';
  if u is null or u not between 0 and 7 or v is null or v<0 or jsonb_typeof(body) is distinct from 'object'
   or octet_length(body::text)>1100000 then raise exception 'invalid_page';end if;
  if exists(select 1 from jsonb_each(body) a where
    case when a.key ~ '^f(0|[1-9][0-9]?)$' then substr(a.key,2)::int>=jsonb_array_length(guide.units->u->'questions') else true end
    or jsonb_typeof(a.value)<>'string' or length(body->>a.key)>4000) then raise exception 'invalid_page';end if;
  if v=0 then
   insert into academy_private.admin_book_pages(member_id,edition,unit,content)
   values(uid,guide.revision,u,body) on conflict do nothing returning * into changed;
  else
   update academy_private.admin_book_pages set content=body,revision=revision+1,saved_at=now()
   where member_id=uid and edition=guide.revision and unit=u and revision=v returning * into changed;
  end if;
  if changed.revision is null then raise exception 'conflict';end if;
  return jsonb_build_object('revision',changed.revision,'saved',changed.saved_at);
 end if;
 -- 양식을 바꿔도 질문이 같은 주차는 이전 연습을 이어 쓴다. 이전 판의 원문은 덮어쓰지 않는다.
 return academy_private.attach_voice(jsonb_build_object(
  'student','관리자 연습용','course','나만 볼 수 있어요','today',(now() at time zone 'Asia/Seoul')::date,
  'teacher',false,'visible',true,'editable',true,'custom',true,'lessons','[]'::jsonb,
  'units',guide.units,'edition',guide.revision,'pages',coalesce((
   select jsonb_agg(jsonb_build_object('unit',r.unit,'content',r.content,'teacher',false,
     'revision',case when r.edition=guide.revision then r.revision else 0 end,'saved',r.saved_at) order by r.unit)
   from (
    select distinct on (a.unit) a.* from academy_private.admin_book_pages a
    join academy_private.book_guides g on g.revision=a.edition
    where a.member_id=uid and g.units->a.unit->'questions'=guide.units->a.unit->'questions'
    order by a.unit,a.edition desc
   ) r),'[]'::jsonb)));
end $$;
revoke all on function academy_private.can_practice_book(),academy_private.practice_book(jsonb,boolean)
 from public,anon,authenticated,service_role;
do $patch$
declare f text;g text;
begin
 f:=pg_get_functiondef('academy_private.dispatch(text,jsonb)'::regprocedure);
 g:=replace(f,$a$if p->>'enrollment'='waiting' then$a$,$b$if p->>'enrollment'='admin-practice' then
    return academy_private.practice_book(p,p_action='log_write');
   end if;
   if p->>'enrollment'='waiting' then$b$);
 if f=g then raise exception 'practice_dispatch';end if;
 f:=replace(g,$a$'learning',true$a$,$b$'learning',true,'adminBook',academy_private.can_practice_book()$b$);
 if f=g then raise exception 'practice_bootstrap';end if;
 execute f;
end $patch$;
commit;
