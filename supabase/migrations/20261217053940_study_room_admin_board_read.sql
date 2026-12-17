-- 기존 입장 검사를 그대로 사용한다. 팀 외 관리자는 읽기 요청에만 observer로 입장한다.
create or replace function monc_community.room_board_access(p_room uuid, p_actor uuid, p_writing boolean)
returns text language plpgsql security invoker set search_path = '' as $$
declare
  team_role text := monc_community.room_access(p_room, p_actor, p_writing);
begin
  if team_role = 'observer' and (p_writing is not false or not monc_community.admin(p_actor)) then
    raise exception 'study:forbidden' using errcode = '42501';
  end if;
  return team_role;
end $$;

-- 전체 글과 팀 게시판의 열람 기준을 통일한다. 게시글·과제·첨부는 해당 방으로 제한한다.
CREATE OR REPLACE FUNCTION monc_community.room_feed(p_room uuid, p_data jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  kind_filter text := coalesce(p_data->>'kind', 'all');
  task_filter uuid := (p_data->>'task')::uuid;
  author_filter uuid := (p_data->>'author')::uuid;
  before_time timestamptz := (p_data->>'before_time')::timestamptz;
  result jsonb;
begin
  perform monc_community.room_board_access(p_room, auth.uid(), false);
  with entries as (
    select 'post'::text as kind, p.id, p.created_at, p.pinned, pr.id as author_id, coalesce(pr.nickname, '팀원') as author,
      null::uuid as task_id, null::uuid as root_id
    from monc_community.room_board_posts p left join monc_community.profiles pr on pr.user_id = p.user_id
    where p.study_id = p_room
    union all
    select 'answer', a.id, a.created_at, false, pr.id, pr.nickname, t.id, coalesce(t.parent_id, t.id)
    from monc_community.room_tasks t join monc_community.room_answers a on a.task_id = t.id
    join monc_community.profiles pr on pr.user_id = a.user_id where t.study_id = p_room
  ), filtered as (
    select * from entries e
    where (kind_filter = 'all' or e.kind = kind_filter)
      and (task_filter is null or e.root_id = task_filter)
      and (author_filter is null or e.author_id = author_filter)
  ), page as (
    select * from filtered e
    where before_time is null or (not e.pinned and (e.created_at, e.kind, e.id) <
      (before_time, p_data->>'before_kind', (p_data->>'before_id')::uuid))
    order by e.pinned desc, e.created_at desc, e.kind desc, e.id desc limit 21
  ), visible as (
    select * from page order by pinned desc, created_at desc, kind desc, id desc limit 20
  )
  select jsonb_build_object(
    'pinned_id', (select id from filtered where pinned),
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
      'body', coalesce(p.body, a.body), 'pinned', v.pinned,
      'files', case when p.id is not null then (select coalesce(jsonb_agg(
        jsonb_build_object('id', f.id, 'name', f.file_name, 'mime', f.mime) order by f.file_no), '[]')
        from monc_community.room_board_files f where f.post_id = p.id)
        when a.file_name is not null then jsonb_build_array(jsonb_build_object('id', a.id, 'name', a.file_name, 'mime', a.mime))
        else '[]'::jsonb end,
      'replies', case when p.id is not null then (select count(*) from monc_community.room_board_comments c where c.post_id = p.id)
        else (select count(*) from monc_community.room_notes n where n.answer_id = a.id) end
    ) order by v.pinned desc, v.created_at desc, v.kind desc, v.id desc), '[]')
  ) into result from visible v
    left join monc_community.room_board_posts p on v.kind = 'post' and p.id = v.id
    left join monc_community.room_answers a on v.kind = 'answer' and a.id = v.id
    left join monc_community.room_tasks t on t.id = v.task_id;
  return result;
end $function$;
