-- 기존 메모를 그대로 두고 생성 재시도와 보관·복원을 지원한다.
begin;
alter table academy_private.book_memos add column archived_at timestamptz, add column request_id uuid unique;
create or replace function academy_private.book_memo(action text,p jsonb) returns jsonb
language plpgsql set search_path='' as $$
declare
 uid uuid:=auth.uid(); eid uuid; owner_id uuid; e academy_private.enrollments;
 mid uuid:=(p->>'id')::uuid; entry academy_private.book_memos; tabs jsonb; archived jsonb; req uuid:=(p->>'request_id')::uuid;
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
  if req is not null and btrim(coalesce(p->>'title',''))='' and btrim(coalesce(p->>'body',''))='' then raise exception 'empty_memo';end if;
  insert into academy_private.book_memos(enrollment_id,practice_owner,title,body,request_id)
   values(eid,owner_id,coalesce(nullif(btrim(p->>'title'),''),'새 메모'),coalesce(p->>'body',''),req)
   on conflict(request_id) do nothing returning * into entry;
  if not found then
   select * into entry from academy_private.book_memos where request_id=req and (enrollment_id=eid or practice_owner=owner_id)
    and archived_at is null and revision=1;
   if not found then raise exception 'conflict';end if;
  end if;
 elsif action in ('memo_archive','memo_restore') then
  update academy_private.book_memos
    set archived_at=case when action='memo_archive' then now() end, revision=revision+1
    where id=mid and (enrollment_id=eid or practice_owner=owner_id) and revision=(p->>'revision')::int
     and (archived_at is null)=(action='memo_archive') returning * into entry;
  if not found then raise exception 'conflict';end if;
  if action='memo_archive' then entry:=null;end if;
 elsif action='memo_write' then
  if jsonb_typeof(p->'title') is distinct from 'string' or jsonb_typeof(p->'body') is distinct from 'string'
    or length(p->>'title')>60 or length(p->>'body')>30000 then raise exception 'invalid_memo';end if;
  update academy_private.book_memos set title=coalesce(nullif(btrim(p->>'title'),''),'새 메모'),
    body=p->>'body',revision=revision+1
   where id=mid and archived_at is null and (enrollment_id=eid or practice_owner=owner_id) and revision=(p->>'revision')::int returning * into entry;
  if not found then raise exception 'conflict';end if;
 elsif action='memo_read' and mid is not null then
  select * into entry from academy_private.book_memos where id=mid and (enrollment_id=eid or practice_owner=owner_id);
  if not found then raise exception 'forbidden';end if;
  if entry.archived_at is not null then entry:=null;end if;
 elsif action<>'memo_read' then raise exception 'invalid_action';end if;
 select coalesce(jsonb_agg(jsonb_build_object('id',id,'title',title) order by position_no) filter(where archived_at is null),'[]'::jsonb),
   coalesce(jsonb_agg(jsonb_build_object('id',id,'title',title,'revision',revision) order by archived_at desc) filter(where archived_at is not null),'[]'::jsonb)
  into tabs,archived from academy_private.book_memos where enrollment_id=eid or practice_owner=owner_id;
 return jsonb_build_object('tabs',tabs,'archived',archived,'memo',case when entry.id is not null then
   jsonb_build_object('id',entry.id,'title',entry.title,'body',entry.body,'revision',entry.revision) end);
end $$;
revoke all on function academy_private.book_memo(text,jsonb) from public,anon,authenticated,service_role;
do $patch$
declare prior text; updated text;
begin
 prior:=pg_get_functiondef('academy_private.dispatch(text,jsonb)'::regprocedure);
 updated:=replace(prior,$a$'memo_read','memo_create','memo_write'$a$,
  $b$'memo_read','memo_create','memo_write','memo_archive','memo_restore'$b$);
 if updated=prior then raise exception '공유 메모 경로 확인 필요';end if;
 execute updated;
end $patch$;
commit;
