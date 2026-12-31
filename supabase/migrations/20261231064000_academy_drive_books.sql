-- 드라이브 원본은 회원 연결 전에도 비공개 보관. 같은 이름이나 같은 제목도 별도 원본으로 유지한다.
create table academy_private.drive_books (
 id uuid primary key default gen_random_uuid(),
 batch text not null, ordinal integer not null check(ordinal>0),
 student_name text not null, title text not null, edited_at timestamptz not null,
 source_hash text not null check(source_hash ~ '^[0-9a-f]{64}$'),
 parts text[] not null check(cardinality(parts)>0),
 characters integer not null check(characters>=0),
 member_id uuid references public.members(id) on delete set null,
 linked_at timestamptz, linked_by uuid references public.members(id) on delete set null,
 unique(batch,ordinal)
);
alter table academy_private.drive_books enable row level security;
revoke all on academy_private.drive_books from public,anon,authenticated,service_role;
create index drive_books_member on academy_private.drive_books(member_id,edited_at desc);
create index drive_books_person on academy_private.drive_books(student_name);

create function academy_private.drive_bytes(item academy_private.drive_books) returns bytea
language plpgsql stable set search_path='' as $$
declare raw bytea;
begin
 select string_agg(p.part,''::bytea order by s.pos) into raw
 from unnest(item.parts) with ordinality s(h,pos) join academy_private.legacy_book_parts p on p.digest=s.h;
 if raw is null or encode(sha256(raw),'hex') is distinct from item.source_hash then raise exception 'original_missing';end if;
 return raw;
end $$;
revoke all on function academy_private.drive_bytes(academy_private.drive_books) from public,anon,authenticated,service_role;

-- 연결은 새 스냅샷만 추가하고 기존 답변의 기준 위치와 회원을 바꾸지 않는다.
create function academy_private.attach_drive_book(doc uuid,person uuid,actor uuid) returns void
language plpgsql set search_path='' as $$
declare d academy_private.drive_books; until_day date; inserted integer;
begin
 select * into strict d from academy_private.drive_books where id=doc for update;
 if d.member_id is not null then
   if d.member_id=person then return;end if;
   raise exception 'already_linked';
 end if;
 select s.valid_until into strict until_day from public.members m join public.academy_students s
 on s.phone_norm=public.monc_norm_phone(m.phone)
 where m.id=person and m.archived_at is null and m.verified_at is not null
 and m.name=d.student_name and s.name=m.name and (s.member_id is null or s.member_id=m.id)
 and s.status='approved' and s.valid_until>=(now() at time zone 'Asia/Seoul')::date;
 perform academy_private.drive_bytes(d);
 insert into academy_private.legacy_books(member_id,source_hash,source_name,source_batch,valid_until)
 values(person,d.source_hash,d.title,'drive-'||d.id::text,until_day)
 on conflict(member_id,source_hash) do nothing;
 get diagnostics inserted=row_count;
 if inserted=1 then
   insert into academy_private.legacy_book_layout(member_id,source_hash,pos,digest)
   select person,d.source_hash,pos,h from unnest(d.parts) with ordinality x(h,pos);
 end if;
 if encode(sha256(academy_private.legacy_book_bytes(person,d.source_hash)),'hex') is distinct from d.source_hash then
   raise exception 'original_missing';
 end if;
 update academy_private.drive_books set member_id=person,linked_at=now(),linked_by=actor where id=doc;
end $$;
revoke all on function academy_private.attach_drive_book(uuid,uuid,uuid) from public,anon,authenticated,service_role;

create function academy_private.drive_api(act text,p jsonb) returns jsonb
language plpgsql set search_path='' as $$
declare
 me uuid:=auth.uid(); person uuid:=coalesce(nullif(p->>'member','')::uuid,me);
 owner_view boolean:=monc_access.owner_staff() is true;
 d academy_private.drive_books; b academy_private.legacy_books;
 items jsonb; memo jsonb; raw bytea; now_day date:=(now() at time zone 'Asia/Seoul')::date;
begin
 if me is null then raise exception 'forbidden' using errcode='42501';end if;
 if act in ('drive_inventory','drive_preview','drive_attach') then
   if not owner_view then raise exception 'forbidden' using errcode='42501';end if;
   if act='drive_inventory' then
     select coalesce(jsonb_agg(jsonb_build_object('id',id,'name',student_name,'title',title,
       'date',edited_at,'size',characters,'linked',member_id is not null) order by edited_at desc,ordinal),'[]') into items
      from academy_private.drive_books;
     return items;
   end if;
   select * into strict d from academy_private.drive_books where id=(p->>'id')::uuid;
   if act='drive_preview' then
     return jsonb_build_object('editable',false,'readonly',true,'notes','{}'::jsonb,
       'source',d.source_hash,'file',encode(academy_private.drive_bytes(d),'base64'));
   end if;
   if p->>'confirm' is distinct from d.student_name or person=me then raise exception 'confirm_member';end if;
   perform academy_private.attach_drive_book(d.id,person,me);
   return jsonb_build_object('ok',true);
 end if;
 if p->>'enrollment' is not null then
   select e.member_id into strict person from academy_private.enrollments e
    where e.id=(p->>'enrollment')::uuid and (e.member_id=me or owner_view or academy_private.can_open_book(e.course_id,e.id));
 end if;
 if not exists(select 1 from public.members where id=person and archived_at is null) then raise exception 'forbidden' using errcode='42501';end if;
 if person=me then
   if public.monc_is_student() is not true then raise exception 'forbidden' using errcode='42501';end if;
 elsif not owner_view and not exists(
   select 1 from academy_private.enrollments e where e.member_id=person and academy_private.can_open_book(e.course_id,e.id)
 ) then raise exception 'forbidden' using errcode='42501';end if;
 if act='drive_shelf' then
   select coalesce(jsonb_agg(jsonb_build_object('source',l.source_hash,'title',l.source_name,
     'date',coalesce(v.edited_at,l.imported_at),'drive',v.edited_at is not null,
     'notes',(select count(*) from academy_private.legacy_entries a where a.member_id=person and a.source_hash=l.source_hash and trim(a.body)<>''))
     order by v.edited_at desc nulls last,l.imported_at desc,l.source_hash),'[]') into items
   from academy_private.legacy_books l left join lateral (
    select max(edited_at) edited_at from academy_private.drive_books where member_id=person and source_hash=l.source_hash
   ) v on true where l.member_id=person and (owner_view or l.valid_until>=now_day);
   return items;
 end if;
 if act<>'drive_read' then raise exception 'not_found';end if;
 select * into strict b from academy_private.legacy_books
 where member_id=person and source_hash=p->>'source' and (owner_view or valid_until>=now_day);
 if person=me then return academy_private.legacy_reader('legacy_read',jsonb_build_object('source',b.source_hash));end if;
 select coalesce(jsonb_object_agg(anchor,jsonb_build_object('value',body,'revision',revision)),'{}') into memo
 from academy_private.legacy_entries a where a.member_id=person and a.source_hash=b.source_hash;
 raw:=academy_private.legacy_book_bytes(person,b.source_hash);
 if encode(sha256(raw),'hex') is distinct from b.source_hash then raise exception 'original_missing';end if;
 return jsonb_build_object('editable',false,'readonly',true,'notes',memo,'source',b.source_hash,'file',encode(raw,'base64'));
end $$;
revoke all on function academy_private.drive_api(text,jsonb) from public,anon,authenticated,service_role;

-- 이전 판에서 열어 둔 입력도 해당 판에만 기록한다. 지정하지 않으면 가장 최근 드라이브 판을 연다.
do $patch$
declare f text; orig text;
begin
 f:=pg_get_functiondef('academy_private.legacy_reader(text,jsonb)'::regprocedure);
 orig:=f;
 f:=replace(f,'where l.member_id=uid order by imported_at desc limit 1;',
 $new$where l.member_id=uid and (action_name='legacy_status' or p->>'source' is null or l.source_hash=p->>'source')
 order by (l.valid_until>=(now() at time zone 'Asia/Seoul')::date) desc,
 (select max(d.edited_at) from academy_private.drive_books d where d.member_id=uid and d.source_hash=l.source_hash) desc nulls last,
 l.imported_at desc,l.source_hash limit 1;$new$);
 if f=orig then raise exception 'legacy_reader_changed';end if;
 f:=replace(f,'if not found then return null;end if;','if not found then if action_name=''legacy_write'' then raise exception ''read_only'';end if;return null;end if;');
 f:=replace(f,$old$where e.member_id=uid and e.source_hash=b.source_hash and trim(e.body)<>''$old$,$new$where e.member_id=uid and trim(e.body)<>''$new$);
 f:=replace(f,$old$if allowed then
     payload:=$old$,$new$if not allowed and p->>'source' is null then
     select coalesce(jsonb_object_agg(source_hash||':'||anchor,jsonb_build_object('value',body,'revision',revision)),'{}') into notes
       from academy_private.legacy_entries where member_id=uid and trim(body)<>'';
   end if;
   if allowed then
     payload:=$new$);
 if strpos(f,'source_hash||')=0 then raise exception 'legacy_notes_changed';end if;
 execute f;
 f:=pg_get_functiondef('academy_private.dispatch(text,jsonb)'::regprocedure);orig:=f;
 f:=replace(f,$old$elsif p_action in ('legacy_read','legacy_write') then$old$,
 $new$elsif p_action in ('drive_shelf','drive_read','drive_inventory','drive_preview','drive_attach') then
    return academy_private.drive_api(p_action,p);
 elsif p_action in ('legacy_read','legacy_write') then$new$);
 if orig=f then raise exception 'dispatch_changed';end if;
 execute f;
end $patch$;
