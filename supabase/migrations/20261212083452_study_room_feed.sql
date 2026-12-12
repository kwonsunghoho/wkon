begin;

-- 두 종류의 글을 최초 게시 시각으로 합친 뒤 같은 기준으로 필터와 커서를 적용한다.
create function monc_community.room_feed(p_room uuid, p_data jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  team_role text := monc_community.room_access(p_room, auth.uid(), false);
  kind_filter text := coalesce(p_data->>'kind', 'all');
  task_filter uuid := (p_data->>'task')::uuid;
  author_filter uuid := (p_data->>'author')::uuid;
  before_time timestamptz := (p_data->>'before_time')::timestamptz;
  result jsonb;
begin
  with entries as (
    select 'post'::text as kind, p.id, p.created_at, pr.id as author_id, coalesce(pr.nickname, '팀원') as author,
      null::uuid as task_id, null::uuid as root_id
    from monc_community.room_board_posts p left join monc_community.profiles pr on pr.user_id = p.user_id
    where team_role <> 'observer' and p.study_id = p_room
    union all
    select 'answer', a.id, a.created_at, pr.id, pr.nickname, t.id, coalesce(t.parent_id, t.id)
    from monc_community.room_tasks t join monc_community.room_answers a on a.task_id = t.id
    join monc_community.profiles pr on pr.user_id = a.user_id where t.study_id = p_room
  ), page as (
    select * from entries e
    where (kind_filter = 'all' or e.kind = kind_filter)
      and (task_filter is null or e.root_id = task_filter)
      and (author_filter is null or e.author_id = author_filter)
      and (before_time is null or (e.created_at, e.kind, e.id) <
        (before_time, p_data->>'before_kind', (p_data->>'before_id')::uuid))
    order by e.created_at desc, e.kind desc, e.id desc limit 21
  ), visible as (
    select * from page order by created_at desc, kind desc, id desc limit 20
  )
  select jsonb_build_object(
    'more', (select count(*) > 20 from page),
    'authors', case when before_time is null then (select coalesce(jsonb_agg(
      jsonb_build_object('id', author_id, 'name', author) order by author, author_id), '[]')
      from (select distinct author_id, author from entries where author_id is not null) names) end,
    'tasks', case when before_time is null then (select coalesce(jsonb_agg(jsonb_build_object(
      'id', t.id, 'name', coalesce(t.title, '과제 ' || t.week_no), 'archived', t.deleted_at is not null)
      order by t.week_no desc), '[]') from monc_community.room_tasks t where t.study_id = p_room
        and t.parent_id is null and (t.deleted_at is null or t.id in (select e.root_id from entries e))) end,
    'items', coalesce(jsonb_agg(jsonb_build_object(
      'kind', v.kind, 'id', v.id, 'created_at', v.created_at, 'author', v.author,
      'task_id', v.task_id, 'title', coalesce(p.title, t.title, '과제 ' || t.week_no),
      'body', coalesce(p.body, a.body), 'pinned', coalesce(p.pinned, false),
      'files', case when p.id is not null then (select coalesce(jsonb_agg(
        jsonb_build_object('id', f.id, 'name', f.file_name, 'mime', f.mime) order by f.file_no), '[]')
        from monc_community.room_board_files f where f.post_id = p.id)
        when a.file_name is not null then jsonb_build_array(jsonb_build_object('id', a.id, 'name', a.file_name, 'mime', a.mime))
        else '[]'::jsonb end,
      'replies', case when p.id is not null then (select count(*) from monc_community.room_board_comments c where c.post_id = p.id)
        else (select count(*) from monc_community.room_notes n where n.answer_id = a.id) end
    ) order by v.created_at desc, v.kind desc, v.id desc), '[]')
  ) into result from visible v
    left join monc_community.room_board_posts p on v.kind = 'post' and p.id = v.id
    left join monc_community.room_answers a on v.kind = 'answer' and a.id = v.id
    left join monc_community.room_tasks t on t.id = v.task_id;
  return result;
end $$;

-- 글 수정 시 유지할 첨부를 먼저 제외해 새 영상에 쓸 수 있는 바이트 수를 계산한다.
create function monc_community.room_board_upload_budget(p_room uuid, p_post uuid, p_keep uuid[])
returns bigint language plpgsql security definer set search_path = '' as $$
begin
  perform monc_community.room_board_access(p_room, auth.uid(), true);
  if not exists (select 1 from monc_community.room_board_posts where study_id = p_room and id = p_post and user_id = auth.uid()) then
    raise exception 'study:forbidden' using errcode = '42501';
  end if;
  return (select greatest(0, 41943040 - coalesce(sum(coalesce(byte_size, 41943040)), 0))
    from monc_community.room_board_files where post_id = p_post and id = any(p_keep));
end $$;

-- 공개 창구는 기존 커뮤니티 조회 함수처럼 미리 해석한 비공개 함수만 호출한다.
create function public.study_room_feed(p_room uuid, p_data jsonb default '{}')
returns jsonb language sql security invoker set search_path = ''
begin atomic
  select monc_community.room_feed(p_room, p_data);
end;

create function public.study_room_board_upload_budget(p_room uuid, p_post uuid, p_keep uuid[])
returns bigint language sql security invoker set search_path = ''
begin atomic
  select monc_community.room_board_upload_budget(p_room, p_post, p_keep);
end;

revoke all on function monc_community.room_feed(uuid,jsonb), monc_community.room_board_upload_budget(uuid,uuid,uuid[]) from public, anon;
grant execute on function monc_community.room_feed(uuid,jsonb), monc_community.room_board_upload_budget(uuid,uuid,uuid[]) to authenticated;
revoke all on function public.study_room_feed(uuid,jsonb), public.study_room_board_upload_budget(uuid,uuid,uuid[]) from public, anon;
grant execute on function public.study_room_feed(uuid,jsonb), public.study_room_board_upload_budget(uuid,uuid,uuid[]) to authenticated;
notify pgrst, 'reload schema';
commit;
