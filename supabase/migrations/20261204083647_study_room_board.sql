begin;

create table monc_community.room_board_posts (
  id uuid primary key,
  study_id uuid not null references monc_community.study_rooms on delete cascade,
  user_id uuid not null references auth.users on delete cascade,
  body text not null check (length(body) <= 5000),
  pinned boolean not null default false,
  created_at timestamptz not null default now(),
  edited_at timestamptz
);
create index room_board_feed on monc_community.room_board_posts (study_id, created_at desc, id desc);
create unique index room_board_pin on monc_community.room_board_posts (study_id) where pinned;
create index room_board_posts_by_author on monc_community.room_board_posts (user_id);

create table monc_community.room_board_files (
  id uuid primary key,
  post_id uuid not null references monc_community.room_board_posts on delete cascade,
  file_no smallint not null check (file_no between 1 and 3),
  file_name text not null check (length(file_name) between 1 and 255),
  mime text not null,
  storage_path text not null unique,
  unique (post_id, file_no)
);

create table monc_community.room_board_comments (
  id uuid primary key,
  post_id uuid not null references monc_community.room_board_posts on delete cascade,
  user_id uuid not null references auth.users on delete cascade,
  body text not null check (length(btrim(body)) between 1 and 1000),
  created_at timestamptz not null default now(),
  edited_at timestamptz
);
create index room_board_thread on monc_community.room_board_comments (post_id, created_at, id);
create index room_board_comments_by_author on monc_community.room_board_comments (user_id);

alter table monc_community.room_board_posts enable row level security;
alter table monc_community.room_board_files enable row level security;
alter table monc_community.room_board_comments enable row level security;
revoke all on monc_community.room_board_posts, monc_community.room_board_files, monc_community.room_board_comments
  from public, anon, authenticated;

-- 기존 참여 조건을 확인하고, 팀 외 관리자의 과제 열람 권한과 게시판 권한은 구분한다.
create function monc_community.room_board_access(p_room uuid, p_actor uuid, p_writing boolean)
returns text language plpgsql set search_path = '' as $$
declare
  team_role text := monc_community.room_access(p_room, p_actor, p_writing);
begin
  if team_role = 'observer' then
    raise exception 'study:forbidden' using errcode = '42501';
  end if;
  return team_role;
end $$;

create function monc_community.room_board_create(p_room uuid, p_actor uuid, p_id uuid, p_body text, p_files jsonb)
returns jsonb language plpgsql set search_path = '' as $$
declare
  posted monc_community.room_board_posts%rowtype;
begin
  if length(p_body) > 5000 or jsonb_array_length(p_files) > 3
     or (p_body = '' and jsonb_array_length(p_files) = 0) then
    raise exception 'study:board_invalid';
  end if;

  insert into monc_community.room_board_posts (id, study_id, user_id, body)
    values (p_id, p_room, p_actor, p_body) on conflict (id) do nothing returning * into posted;
  if found then
    insert into monc_community.room_board_files (id, post_id, file_no, file_name, mime, storage_path)
      select (f.value->>'id')::uuid, p_id, f.ordinality, f.value->>'name', f.value->>'mime', f.value->>'path'
      from jsonb_array_elements(p_files) with ordinality f;
  elsif not exists (
    select 1 from monc_community.room_board_posts where id = p_id and study_id = p_room and user_id = p_actor
  ) then
    raise exception 'study:forbidden' using errcode = '42501';
  end if;

  return jsonb_build_object('id', p_id, 'paths', coalesce((
    select jsonb_agg(storage_path order by file_no) from monc_community.room_board_files where post_id = p_id
  ), '[]'::jsonb));
end $$;

create function public.study_room_board(p_room uuid, p_action text, p_data jsonb default '{}')
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  viewer uuid := auth.uid();
  team_role text := monc_community.room_board_access(p_room, viewer, p_action not in ('list', 'comments'));
  target uuid := (p_data->>'id')::uuid;
  post uuid := (p_data->>'post')::uuid;
  content text := btrim(coalesce(p_data->>'body', ''));
  before_time timestamptz := (p_data->>'before_time')::timestamptz;
  before_id uuid := (p_data->>'before_id')::uuid;
  should_pin boolean := coalesce((p_data->>'pinned')::boolean, false);
  result jsonb;
begin
  if p_action = 'list' then
    with page as (
      select p.* from monc_community.room_board_posts p
      where p.study_id = p_room and not p.pinned
        and (before_time is null or (p.created_at, p.id) < (before_time, before_id))
      order by p.created_at desc, p.id desc limit 21
    ), visible as (
      (select * from page order by created_at desc, id desc limit 20)
      union all
      select p.* from monc_community.room_board_posts p where p.study_id = p_room and p.pinned and before_time is null
    )
    select jsonb_build_object('more', (select count(*) > 20 from page), 'posts', coalesce(jsonb_agg(
      jsonb_build_object('id', p.id, 'body', p.body, 'pinned', p.pinned, 'mine', p.user_id = viewer,
        'author', coalesce(pr.nickname, '팀원'), 'created_at', p.created_at, 'edited', p.edited_at is not null,
        'comment_count', (select count(*) from monc_community.room_board_comments c where c.post_id = p.id),
        'files', coalesce((select jsonb_agg(jsonb_build_object('id', f.id, 'name', f.file_name, 'mime', f.mime)
          order by f.file_no) from monc_community.room_board_files f where f.post_id = p.id), '[]'::jsonb))
      order by p.pinned desc, p.created_at desc, p.id desc), '[]'::jsonb)) into result
    from visible p left join monc_community.profiles pr on pr.user_id = p.user_id;
    return result;
  elsif p_action = 'create-post' then
    perform monc_community.room_board_create(p_room, viewer, target, content, '[]');
  elsif p_action = 'edit-post' then
    if length(content) > 5000 then raise exception 'study:board_invalid'; end if;
    update monc_community.room_board_posts p set body = content, edited_at = now()
      where p.study_id = p_room and p.id = target and p.user_id = viewer
        and (content <> '' or exists(select 1 from monc_community.room_board_files f where f.post_id = p.id));
    if not found then raise exception 'study:board_missing'; end if;
  elsif p_action = 'delete-post' then
    delete from monc_community.room_board_posts where study_id = p_room and id = target and user_id = viewer;
    if not found and exists(select 1 from monc_community.room_board_posts where study_id = p_room and id = target) then
      raise exception 'study:forbidden' using errcode = '42501';
    end if;
  elsif p_action = 'pin' then
    if team_role <> 'owner' then raise exception 'study:forbidden' using errcode = '42501'; end if;
    perform 1 from monc_community.study_rooms where study_id = p_room for no key update;
    perform 1 from monc_community.room_board_posts where study_id = p_room and id = target for update;
    if not found then raise exception 'study:board_missing'; end if;
    if should_pin then
      update monc_community.room_board_posts set pinned = false where study_id = p_room and pinned and id <> target;
    end if;
    update monc_community.room_board_posts set pinned = should_pin where study_id = p_room and id = target;
  elsif p_action in ('comments', 'create-comment', 'edit-comment', 'delete-comment') then
    if p_action = 'comments' then
      if not exists(select 1 from monc_community.room_board_posts where study_id = p_room and id = post) then
        raise exception 'study:board_missing';
      end if;
      with page as (
        select c.* from monc_community.room_board_comments c
        join monc_community.room_board_posts p on p.id = c.post_id and p.study_id = p_room
        where c.post_id = post and (before_time is null or (c.created_at, c.id) < (before_time, before_id))
        order by c.created_at desc, c.id desc limit 31
      )
      select jsonb_build_object('more', (select count(*) > 30 from page),
        'total', (select count(*) from monc_community.room_board_comments where post_id = post), 'comments', coalesce(jsonb_agg(
        jsonb_build_object('id', c.id, 'body', c.body, 'mine', c.user_id = viewer, 'author', coalesce(pr.nickname, '팀원'),
          'created_at', c.created_at, 'edited', c.edited_at is not null) order by c.created_at, c.id), '[]'::jsonb)) into result
      from (select * from page order by created_at desc, id desc limit 30) c
      left join monc_community.profiles pr on pr.user_id = c.user_id;
      return result;
    end if;

    perform 1 from monc_community.room_board_posts where study_id = p_room and id = post for key share;
    if not found then raise exception 'study:board_missing'; end if;
    if p_action = 'delete-comment' then
      delete from monc_community.room_board_comments where id = target and post_id = post and user_id = viewer;
      if not found and exists(select 1 from monc_community.room_board_comments where id = target and post_id = post) then
        raise exception 'study:forbidden' using errcode = '42501';
      end if;
    else
      if length(content) not between 1 and 1000 then raise exception 'study:board_invalid'; end if;
      if p_action = 'create-comment' then
        insert into monc_community.room_board_comments (id, post_id, user_id, body)
          values (target, post, viewer, content) on conflict (id) do nothing;
        if not found and not exists (
          select 1 from monc_community.room_board_comments where id = target and post_id = post and user_id = viewer
        ) then raise exception 'study:forbidden' using errcode = '42501'; end if;
      else
        update monc_community.room_board_comments set body = content, edited_at = now()
          where id = target and post_id = post and user_id = viewer;
        if not found then raise exception 'study:board_missing'; end if;
      end if;
    end if;
  else
    raise exception 'study:bad_action';
  end if;
  return jsonb_build_object('id', target);
end $$;

create function public.study_room_board_file(p_actor uuid, p_room uuid, p_action text, p_data jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  target uuid := (p_data->>'id')::uuid;
  result jsonb;
begin
  perform monc_community.room_board_access(p_room, p_actor, p_action <> 'read');
  if p_action = 'read' then
    select jsonb_build_object('path', f.storage_path, 'name', f.file_name) into result
    from monc_community.room_board_files f join monc_community.room_board_posts p on p.id = f.post_id
    where p.study_id = p_room and f.id = target;
    if not found then raise exception 'study:board_missing'; end if;
    return result;
  elsif p_action = 'upload-check' then
    return jsonb_build_object('saved', exists (
      select 1 from monc_community.room_board_posts where id = target and study_id = p_room and user_id = p_actor
    ));
  elsif p_action = 'create' then
    return monc_community.room_board_create(p_room, p_actor, target, btrim(coalesce(p_data->>'body', '')), p_data->'files');
  end if;
  raise exception 'study:bad_action';
end $$;

revoke all on function monc_community.room_board_access(uuid, uuid, boolean),
  monc_community.room_board_create(uuid, uuid, uuid, text, jsonb) from public, anon, authenticated;
revoke all on function public.study_room_board(uuid, text, jsonb) from public, anon, authenticated;
revoke all on function public.study_room_board_file(uuid, uuid, text, jsonb) from public, anon, authenticated;
grant execute on function public.study_room_board(uuid, text, jsonb) to authenticated;
grant execute on function public.study_room_board_file(uuid, uuid, text, jsonb) to service_role;

create or replace function monc_community.room_unrecruited(room uuid)
returns boolean language sql stable set search_path = '' as $$
  select not exists(select 1 from monc_community.study_members where study_id = room and role <> 'owner')
    and not exists(select 1 from monc_community.applications where study_id = room and status in ('accepted', 'removed'))
    and not exists(select 1 from monc_community.room_tasks t join monc_community.room_answers a on a.task_id = t.id where t.study_id = room)
    and not exists(select 1 from monc_community.room_board_posts where study_id = room)
$$;

-- 기존 정리 일정에서 삭제된 게시글의 첨부와 저장에 실패한 첨부도 정리한다.
create or replace function monc_community.purge_deleted_study_files()
returns void language plpgsql security definer set search_path = '' as $$
declare
  paths text[];
  service_key text;
begin
  select array_agg(name) into paths from (
    select o.name from storage.objects o
    where o.bucket_id = 'study-room-private' and (
      (o.name ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}/[0-9a-f-]{36}$'
        and exists(select 1 from monc_community.audit a where a.action = 'ops:study-delete' and a.target_id::text = split_part(o.name, '/', 1))
        and not exists(select 1 from monc_community.studies s where s.id::text = split_part(o.name, '/', 1)))
      or (o.name ~ '^[0-9a-f-]{36}/board/[0-9a-f-]{36}/[0-9a-f-]{36}$' and o.created_at < now() - interval '1 hour'
        and not exists(select 1 from monc_community.room_board_files f where f.storage_path = o.name))
    ) order by o.created_at limit 100
  ) pending;
  if paths is null then return; end if;
  select decrypted_secret into strict service_key from vault.decrypted_secrets where name = 'monc_lab_cleanup_service_role';
  perform net.http_delete(
    url := 'https://apzwauiumhmsvrgffjis.supabase.co/storage/v1/object/study-room-private',
    params := '{}'::jsonb,
    headers := jsonb_build_object('Content-Type', 'application/json', 'apikey', service_key, 'Authorization', 'Bearer ' || service_key),
    timeout_milliseconds := 30000, body := jsonb_build_object('prefixes', paths)
  );
end $$;
revoke all on function monc_community.purge_deleted_study_files() from public, anon, authenticated;

commit;
