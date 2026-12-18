-- 기존 과제북은 읽기 전용이며, 학생이 추가한 기록은 원본과 별도로 저장한다.
begin;
create table academy_private.legacy_entries (
 member_id uuid not null, source_hash text not null, anchor text not null,
 body text not null check(length(body)<=12000), revision integer not null,
 updated_at timestamptz not null default now(),
 primary key(member_id,source_hash,anchor),
 foreign key(member_id,source_hash) references academy_private.legacy_books on delete cascade
);
alter table academy_private.legacy_entries enable row level security;
revoke all on academy_private.legacy_entries from public,anon,authenticated,service_role;
create function academy_private.legacy_reader(action_name text,p jsonb) returns jsonb
language plpgsql set search_path='' as $$
declare uid uuid:=auth.uid(); b academy_private.legacy_books; allowed boolean; notes jsonb;
 k text:=p->>'anchor'; ver int; payload bytea;
begin
 if uid is null or not exists(select 1 from public.members m where m.id=uid and m.archived_at is null) then return null;end if;
 select * into b from academy_private.legacy_books l where l.member_id=uid order by imported_at desc limit 1;
 if not found then return null;end if;
 allowed:=b.valid_until>=(now() at time zone 'Asia/Seoul')::date and public.monc_is_student() is true;
 if action_name='legacy_status' then
   return case when allowed then 'true'::jsonb when exists(select 1 from academy_private.legacy_entries e
   where e.member_id=uid and e.source_hash=b.source_hash and trim(e.body)<>'') then '"past"'::jsonb else null end;
 end if;
 if action_name='legacy_read' then
   select coalesce(jsonb_object_agg(anchor,jsonb_build_object('value',body,'revision',revision)),'{}') into notes
   from academy_private.legacy_entries e where e.member_id=uid and e.source_hash=b.source_hash;
   if allowed then
     payload:=academy_private.legacy_book_bytes(uid,b.source_hash);
     if encode(sha256(payload),'hex') is distinct from b.source_hash then raise exception 'original_missing';end if;
   end if;
   return jsonb_build_object('editable',allowed,'notes',notes,'source',b.source_hash,'file',encode(payload,'base64'));
 end if;
 if not allowed or p->>'source' is distinct from b.source_hash then raise exception 'read_only';end if;
 if k is null or k !~ '^[pc][0-9]{1,5}$' or jsonb_typeof(p->'value') is distinct from 'string'
    or length(p->>'value')>12000 then raise exception 'invalid_page';end if;
 if (p->>'revision')::int=0 then
   insert into academy_private.legacy_entries(member_id,source_hash,anchor,body,revision)
   values(uid,b.source_hash,k,p->>'value',1) on conflict do nothing returning revision into ver;
 else
   update academy_private.legacy_entries set body=p->>'value',revision=revision+1,updated_at=now()
   where member_id=uid and source_hash=b.source_hash and anchor=k and revision=(p->>'revision')::int
   returning revision into ver;
 end if;
 if ver is null then raise exception 'conflict';end if;
 return jsonb_build_object('revision',ver);
end $$;
revoke all on function academy_private.legacy_reader(text,jsonb) from public,anon,authenticated,service_role;
do $patch$
declare f text:=pg_get_functiondef('academy_private.dispatch(text,jsonb)'::regprocedure);
begin
 if strpos(f,$a$if p_action='learn_home' then$a$)=0 or strpos(f,$a$'learning',true$a$)=0 then raise exception 'dispatch_changed';end if;
 f:=replace(f,$a$if p_action='learn_home' then$a$,$b$if p_action in ('legacy_read','legacy_write') then return academy_private.legacy_reader(p_action,p);
 elsif p_action='learn_home' then$b$);
 execute replace(f,$a$'learning',true$a$,$b$'learning',true,'legacy',academy_private.legacy_reader('legacy_status','{}')$b$);
end $patch$;
commit;
