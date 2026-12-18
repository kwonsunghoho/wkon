-- 반 편성 전 구글 문서 원본을 비공개로 보관한다. 동일한 교재 조각은 한 번만 저장한다.
create table academy_private.legacy_book_parts (
 digest text primary key,
 part bytea not null,
 check(digest=encode(sha256(part),'hex'))
);
create table academy_private.legacy_books (
 member_id uuid not null references public.members(id) on delete cascade,
 source_hash text not null check(source_hash ~ '^[0-9a-f]{64}$'),
 imported_at timestamptz not null default now(),
 source_name text not null,
 source_batch text not null,
 valid_until date not null,
 primary key(member_id,source_hash),
 unique(source_batch,source_name)
);
create table academy_private.legacy_book_layout (
 member_id uuid not null,
 source_hash text not null,
 pos integer not null check(pos>0),
 digest text not null references academy_private.legacy_book_parts(digest),
 primary key(member_id,source_hash,pos),
 foreign key(member_id,source_hash) references academy_private.legacy_books(member_id,source_hash) on delete cascade
);
alter table academy_private.legacy_books enable row level security;
alter table academy_private.legacy_book_layout enable row level security;
alter table academy_private.legacy_book_parts enable row level security;
revoke all on academy_private.legacy_books,academy_private.legacy_book_layout,academy_private.legacy_book_parts from public,anon,authenticated,service_role;
create function academy_private.legacy_book_bytes(person uuid, hash_value text) returns bytea
language sql stable security invoker set search_path='' as $$
 select string_agg(p.part,''::bytea order by l.pos)
 from academy_private.legacy_book_layout l join academy_private.legacy_book_parts p using(digest)
 where l.member_id=person and l.source_hash=hash_value
$$;
revoke all on function academy_private.legacy_book_bytes(uuid,text) from public,anon,authenticated,service_role;
