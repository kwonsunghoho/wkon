-- 정규반 공유 메모는 수강 번호 단위로 분리한다. 관리자 연습은 별도 개인 공간이다.
begin;
create table academy_private.book_memos(
 id uuid primary key default gen_random_uuid(),
 enrollment_id uuid references academy_private.enrollments on delete cascade,
 practice_owner uuid references public.members(id) on delete cascade,
 title text not null check(length(title) between 1 and 60),
 body text not null default '' check(length(body)<=30000),
 revision integer not null default 1 check(revision>0),
 position_no bigint generated always as identity,
 check(num_nonnulls(enrollment_id,practice_owner)=1)
);
create index book_memos_enrollment on academy_private.book_memos(enrollment_id,position_no);
create index book_memos_practice on academy_private.book_memos(practice_owner,position_no);
alter table academy_private.book_memos enable row level security;
revoke all on academy_private.book_memos from public,anon,authenticated,service_role;

create function academy_private.book_memo(action text,p jsonb) returns jsonb
language plpgsql set search_path='' as $$
declare
 uid uuid:=auth.uid(); eid uuid; owner_id uuid; e academy_private.enrollments;
 mid uuid:=(p->>'id')::uuid; entry academy_private.book_memos; tabs jsonb;
 today date:=(now() at time zone 'Asia/Seoul')::date;
begin
 if uid is null or p->>'enrollment' is null or p->>'enrollment'='waiting' then raise exception 'forbidden';end if;
 if p->>'enrollment'='admin-practice' then
  if academy_private.can_practice_book() is not true then raise exception 'forbidden';end if;
  owner_id:=uid;
 else
  eid:=(p->>'enrollment')::uuid;
  select a.* into e from academy_private.enrollments a join academy_private.terms t on t.course_id=a.course_id
   where a.id=eid and t.track='regular' and a.status='active' and a.ends_on>=today for share of a;
  if not found or (academy_private.access_end(e)>=today) is not true then raise exception 'forbidden';end if;
  if e.member_id=uid then
   if (academy_private.book_access()->>'logEligible')::boolean is not true then raise exception 'forbidden';end if;
  elsif academy_private.can_open_book(e.course_id,eid) is not true then raise exception 'forbidden';end if;
 end if;
 if action='memo_create' then
  insert into academy_private.book_memos(enrollment_id,practice_owner,title,body)
   values(eid,owner_id,coalesce(nullif(btrim(p->>'title'),''),'새 메모'),coalesce(p->>'body','')) returning * into entry;
 elsif action='memo_write' then
  if jsonb_typeof(p->'title') is distinct from 'string' or jsonb_typeof(p->'body') is distinct from 'string'
    or length(p->>'title')>60 or length(p->>'body')>30000 then raise exception 'invalid_memo';end if;
  update academy_private.book_memos set title=coalesce(nullif(btrim(p->>'title'),''),'새 메모'),
    body=p->>'body',revision=revision+1
   where id=mid and (enrollment_id=eid or practice_owner=owner_id) and revision=(p->>'revision')::int returning * into entry;
  if not found then raise exception 'conflict';end if;
 elsif action='memo_read' and mid is not null then
  select * into entry from academy_private.book_memos where id=mid and (enrollment_id=eid or practice_owner=owner_id);
  if not found then raise exception 'forbidden';end if;
 elsif action<>'memo_read' then raise exception 'invalid_action';end if;
 select coalesce(jsonb_agg(jsonb_build_object('id',id,'title',title) order by position_no),'[]'::jsonb)
  into tabs from academy_private.book_memos where enrollment_id=eid or practice_owner=owner_id;
 return jsonb_build_object('tabs',tabs,'memo',case when entry.id is not null then
   jsonb_build_object('id',entry.id,'title',entry.title,'body',entry.body,'revision',entry.revision) end);
end $$;
revoke all on function academy_private.book_memo(text,jsonb) from public,anon,authenticated,service_role;
do $patch$
declare prior text; updated text;
begin
 prior:=pg_get_functiondef('academy_private.dispatch(text,jsonb)'::regprocedure);
 updated:=replace(prior,$a$elsif p_action in ('log_read','log_write') then$a$,
 $b$elsif p_action in ('memo_read','memo_create','memo_write') then return academy_private.book_memo(p_action,p);
 elsif p_action in ('log_read','log_write') then$b$);
 if updated=prior then raise exception '로그북 메모 경로 확인 필요';end if;
 execute updated;
end $patch$;
commit;
