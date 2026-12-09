begin;

-- 이전 글은 제목이 비어 있어도 본문과 첨부를 그대로 유지한다.
alter table monc_community.room_board_posts add column title text
  check (title is null or length(btrim(title)) between 1 and 100);

create function monc_community.room_board_create(p_room uuid, p_actor uuid, p_id uuid, p_body text, p_files jsonb, p_title text)
returns jsonb language plpgsql set search_path = '' as $$
declare
  posted monc_community.room_board_posts%rowtype;
begin
  if (p_title is not null and length(p_title) not between 1 and 100)
     or length(p_body) > 5000 or jsonb_array_length(p_files) > 3
     or (p_body = '' and jsonb_array_length(p_files) = 0)
     or (select coalesce(sum((value->>'size')::bigint),0) from jsonb_array_elements(p_files)) > 41943040 then
    raise exception 'study:board_invalid';
  end if;

  insert into monc_community.room_board_posts (id, study_id, user_id, body, title)
    values (p_id, p_room, p_actor, p_body, p_title) on conflict (id) do nothing returning * into posted;
  if found then
    insert into monc_community.room_board_files (id, post_id, file_no, file_name, mime, storage_path, byte_size)
      select (f.value->>'id')::uuid, p_id, f.ordinality, f.value->>'name', f.value->>'mime', f.value->>'path', (f.value->>'size')::bigint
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

create or replace function monc_community.room_board_create(p_room uuid, p_actor uuid, p_id uuid, p_body text, p_files jsonb)
returns jsonb language sql set search_path = '' as $$
  select monc_community.room_board_create(p_room, p_actor, p_id, p_body, p_files, null::text);
$$;

revoke all on function monc_community.room_board_create(uuid, uuid, uuid, text, jsonb, text) from public, anon, authenticated;

create or replace function monc_community.room_board_update_files(p_room uuid, p_actor uuid, p_data jsonb, p_check boolean)
returns jsonb language plpgsql set search_path = '' as $$
declare
  posted monc_community.room_board_posts%rowtype;
  target uuid := (p_data->>'id')::uuid;
  change uuid := (p_data->>'change')::uuid;
  new_title text := nullif(btrim(p_data->>'title'), '');
  content text := btrim(coalesce(p_data->>'body', ''));
  attachments jsonb := coalesce(p_data->'files', '[]'::jsonb);
  retained uuid[] := array(select distinct value::uuid from jsonb_array_elements_text(coalesce(p_data->'keep', '[]'::jsonb)));
begin
  select * into posted from monc_community.room_board_posts
    where id = target and study_id = p_room and user_id = p_actor for update;
  if not found then raise exception 'study:forbidden' using errcode = '42501'; end if;
  if change is null then raise exception 'study:board_invalid'; end if;
  if posted.change_id is distinct from change then
    if posted.edited_at is distinct from (p_data->>'revision')::timestamptz then raise exception 'study:board_changed'; end if;
    if p_data ? 'title' and (new_title is null or length(new_title) > 100) then
      raise exception 'study:board_invalid';
    end if;
    if p_check then return jsonb_build_object('saved', false); end if;
    if length(content) > 5000 or (content = '' and cardinality(retained) + jsonb_array_length(attachments) = 0) then
      raise exception 'study:board_invalid';
    end if;
    if cardinality(retained) + jsonb_array_length(attachments) > 3
        or (select count(*) from monc_community.room_board_files where post_id = target and id = any(retained)) <> cardinality(retained)
        or (select coalesce(sum(coalesce(byte_size, 41943040)), 0) from monc_community.room_board_files where post_id = target and id = any(retained))
          + (select coalesce(sum((value->>'size')::bigint), 0) from jsonb_array_elements(attachments)) > 41943040 then
      raise exception 'study:board_size';
    end if;

    delete from monc_community.room_board_files where post_id = target and not id = any(retained);
    with slots as (
      select number, row_number() over(order by number) as position
      from generate_series(1, 3) number
      where not exists(select 1 from monc_community.room_board_files where post_id = target and file_no = number)
    )
    insert into monc_community.room_board_files(id, post_id, file_no, file_name, mime, storage_path, byte_size)
      select (f.value->>'id')::uuid, target, slots.number, f.value->>'name', f.value->>'mime', f.value->>'path', (f.value->>'size')::bigint
      from jsonb_array_elements(attachments) with ordinality f join slots on slots.position = f.ordinality;
    update monc_community.room_board_posts set body = content,
      title = case when p_data ? 'title' then new_title else posted.title end,
      edited_at = clock_timestamp(), change_id = change where id = target;
  end if;
  return jsonb_build_object('saved', true, 'id', target, 'paths', coalesce((
    select jsonb_agg(storage_path order by file_no) from monc_community.room_board_files where post_id = target
  ), '[]'::jsonb));
end $$;

create or replace function public.study_room_board(p_room uuid, p_action text, p_data jsonb default '{}')
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  viewer uuid := auth.uid();
  team_role text := monc_community.room_board_access(p_room, viewer, p_action not in ('list', 'post', 'comments'));
  target uuid := (p_data->>'id')::uuid;
  post uuid := (p_data->>'post')::uuid;
  content text := btrim(coalesce(p_data->>'body', ''));
  before_time timestamptz := (p_data->>'before_time')::timestamptz;
  before_id uuid := (p_data->>'before_id')::uuid;
  should_pin boolean := coalesce((p_data->>'pinned')::boolean, false);
  wants_like boolean := coalesce((p_data->>'liked')::boolean, false);
  result jsonb;
begin
  if p_action in ('list', 'post') then
    with page as (
      select p.* from monc_community.room_board_posts p
      where p_action = 'list' and p.study_id = p_room and not p.pinned
        and (before_time is null or (p.created_at, p.id) < (before_time, before_id))
      order by p.created_at desc, p.id desc limit 21
    ), visible as (
      (select * from page order by created_at desc, id desc limit 20)
      union all
      select p.* from monc_community.room_board_posts p where p.study_id = p_room
        and ((p_action = 'list' and p.pinned and before_time is null) or (p_action = 'post' and p.id = target))
    )
    select jsonb_build_object('more', (select count(*) > 20 from page), 'posts', coalesce(jsonb_agg(
      jsonb_build_object('id', p.id, 'title', p.title,
        'preview_title', nullif(btrim(left(split_part(ltrim(p.body, E' \t\n\r'), E'\n', 1), 100)), ''),
        'body', case when p_action = 'list' and p_data->'outline' = 'true'::jsonb then null else p.body end,
        'pinned', p.pinned, 'mine', p.user_id = viewer,
        'author', coalesce(pr.nickname, '팀원'), 'created_at', p.created_at, 'edited', p.edited_at is not null, 'revision', p.edited_at,
        'like_count', (select count(*) from monc_community.room_board_likes l where l.post_id = p.id),
        'liked', exists(select 1 from monc_community.room_board_likes l where l.post_id = p.id and l.user_id = viewer),
        'comment_count', (select count(*) from monc_community.room_board_comments c where c.post_id = p.id),
        'files', coalesce((select jsonb_agg(jsonb_build_object('id', f.id, 'name', f.file_name, 'mime', f.mime)
          order by f.file_no) from monc_community.room_board_files f where f.post_id = p.id), '[]'::jsonb))
      order by p.pinned desc, p.created_at desc, p.id desc), '[]'::jsonb)) into result
    from visible p left join monc_community.profiles pr on pr.user_id = p.user_id;
    return result;
  elsif p_action = 'create-post' then
    if p_data ? 'title' and nullif(btrim(p_data->>'title'), '') is null then raise exception 'study:board_invalid'; end if;
    perform monc_community.room_board_create(p_room, viewer, target, content, '[]', nullif(btrim(p_data->>'title'), ''));
  elsif p_action = 'edit-post' then
    if length(content) > 5000 then raise exception 'study:board_invalid'; end if;
    if p_data ? 'title' and nullif(btrim(p_data->>'title'), '') is null then raise exception 'study:board_invalid'; end if;
    update monc_community.room_board_posts p set body = content, edited_at = now(),
      title = case when p_data ? 'title' then btrim(p_data->>'title') else p.title end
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
  elsif p_action = 'set-like' then
    perform 1 from monc_community.room_board_posts where study_id = p_room and id = target for key share;
    if not found then raise exception 'study:board_missing'; end if;
    if wants_like then
      insert into monc_community.room_board_likes (post_id, user_id) values (target, viewer) on conflict do nothing;
    else
      delete from monc_community.room_board_likes where post_id = target and user_id = viewer;
    end if;
    return jsonb_build_object('liked', wants_like, 'like_count',
      (select count(*) from monc_community.room_board_likes where post_id = target));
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

create or replace function public.study_room_board_file(p_actor uuid, p_room uuid, p_action text, p_data jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  target uuid := (p_data->>'id')::uuid;
  result jsonb;
  post_title text := nullif(btrim(p_data->>'title'), '');
begin
  perform monc_community.room_board_access(p_room, p_actor, p_action <> 'read');
  if p_action = 'read' then
    select jsonb_build_object('path', f.storage_path, 'name', f.file_name, 'mime', f.mime) into result
    from monc_community.room_board_files f join monc_community.room_board_posts p on p.id = f.post_id
    where p.study_id = p_room and f.id = target;
    if not found then raise exception 'study:board_missing'; end if;
    return result;
  elsif p_action = 'upload-check' then
    if p_data ? 'title' and (post_title is null or length(post_title) > 100) then raise exception 'study:board_invalid'; end if;
    return jsonb_build_object('saved', exists (
      select 1 from monc_community.room_board_posts where id = target and study_id = p_room and user_id = p_actor
    ));
  elsif p_action in ('edit-check', 'edit') then
    return monc_community.room_board_update_files(p_room, p_actor, p_data, p_action = 'edit-check');
  elsif p_action = 'create' then
    if p_data ? 'title' and post_title is null then raise exception 'study:board_invalid'; end if;
    return monc_community.room_board_create(p_room, p_actor, target, btrim(coalesce(p_data->>'body', '')), p_data->'files', post_title);
  end if;
  raise exception 'study:bad_action';
end $$;

commit;
