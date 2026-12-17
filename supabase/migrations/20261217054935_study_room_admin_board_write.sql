-- 팀 외 관리자의 게시판 작성만 허용한다. 일반 스터디룸의 과제·제출·피드백 권한은 바꾸지 않는다.
create or replace function monc_community.room_board_access(p_room uuid, p_actor uuid, p_writing boolean)
returns text language plpgsql security invoker set search_path = '' as $$
declare
  team_role text := monc_community.room_access(p_room, p_actor, false);
begin
  if team_role = 'observer' and not monc_community.admin(p_actor) then
    raise exception 'study:forbidden' using errcode = '42501';
  end if;
  if p_writing is not false then
    -- 읽기 전용인 종료·숨김 방과 동시에 상태가 바뀌는 경우를 검사한다.
    perform 1 from monc_community.studies where id = p_room and status in ('open','closed') for share;
    if not found then raise exception 'study:forbidden' using errcode = '42501'; end if;
  end if;
  return team_role;
end $$;

-- 본인 글·댓글 관리와 기존 조장 전용 고정 조건을 유지하고 좋아요는 팀원에게만 허용한다.
CREATE OR REPLACE FUNCTION public.study_room_board(p_room uuid, p_action text, p_data jsonb DEFAULT '{}'::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
    if team_role = 'observer' then raise exception 'study:forbidden' using errcode = '42501'; end if;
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
end $function$;
