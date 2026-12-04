begin;

alter table monc_community.room_tasks
  drop constraint room_tasks_question_check,
  add column title text check (title is null or length(btrim(title)) between 1 and 100),
  add column created_by uuid references auth.users(id) on delete set null,
  add constraint room_tasks_question_check check (length(btrim(question)) between 1 and 10000);
create index room_tasks_by_creator on monc_community.room_tasks(created_by) where created_by is not null;

alter table monc_community.room_answers
  drop constraint room_answers_check,
  add column updated_at timestamptz,
  add column change_id uuid,
  add constraint room_answers_content_check check (
    (body is not null or storage_path is not null)
    and (body is null or length(btrim(body)) between 1 and 10000)
    and ((storage_path is null and file_name is null and mime is null)
      or (storage_path is not null and file_name is not null and length(file_name) between 1 and 255 and mime is not null))
  );

alter table monc_community.room_board_posts add column change_id uuid;
alter table monc_community.room_board_files add column byte_size bigint check (byte_size between 1 and 41943040);
update monc_community.room_board_files f set byte_size = (o.metadata->>'size')::bigint
  from storage.objects o where o.bucket_id = 'study-room-private' and o.name = f.storage_path
    and case when (o.metadata->>'size') ~ '^[0-9]{1,8}$' then (o.metadata->>'size')::bigint between 1 and 41943040 else false end;

create table monc_community.room_board_likes (
  post_id uuid not null references monc_community.room_board_posts on delete cascade,
  user_id uuid not null references auth.users on delete cascade,
  primary key (post_id, user_id)
);
create index room_board_likes_by_user on monc_community.room_board_likes(user_id);
alter table monc_community.room_board_likes enable row level security;
revoke all on monc_community.room_board_likes from public, anon, authenticated;

-- 같은 제출 행을 갱신해 팀원이 이미 남긴 피드백을 보존한다.
create function monc_community.room_answer_write(p_room uuid, p_actor uuid, p_data jsonb, p_check boolean)
returns jsonb language plpgsql set search_path = '' as $$
declare
  task monc_community.room_tasks%rowtype;
  answer monc_community.room_answers%rowtype;
  target uuid := (p_data->>'id')::uuid;
  change uuid := (p_data->>'change')::uuid;
  content text := nullif(btrim(p_data->>'body'), '');
  asset jsonb := p_data->'file';
  filepath text;
  filename text;
  filemime text;
begin
  perform monc_community.room_access(p_room, p_actor, true);
  select * into task from monc_community.room_tasks
    where study_id = p_room and id = (p_data->>'task')::uuid for no key update;
  if not found then raise exception 'study:missing'; end if;
  if target is null or change is null then raise exception 'study:answer_invalid'; end if;
  select * into answer from monc_community.room_answers where task_id = task.id and user_id = p_actor;
  if answer.id = target and answer.change_id = change then
    return jsonb_build_object('id', target, 'path', answer.storage_path, 'saved', true);
  end if;
  if (answer.id is not null and answer.id <> target)
     or answer.updated_at is distinct from (p_data->>'revision')::timestamptz then
    raise exception 'study:answer_changed';
  end if;
  if task.due_at <= clock_timestamp() then raise exception 'study:deadline'; end if;
  if p_check then return jsonb_build_object('saved', false); end if;

  if asset is not null then
    filepath := asset->>'path'; filename := asset->>'name'; filemime := asset->>'mime';
  elsif not coalesce((p_data->>'remove_file')::boolean, false) then
    filepath := answer.storage_path; filename := answer.file_name; filemime := answer.mime;
  end if;
  if length(content) > 10000 or (content is null and filepath is null) then
    raise exception 'study:answer_invalid';
  end if;
  insert into monc_community.room_answers(id, task_id, user_id, body, file_name, mime, storage_path, updated_at, change_id)
    values (target, task.id, p_actor, content, filename, filemime, filepath, clock_timestamp(), change)
    on conflict (task_id, user_id) do update set body = excluded.body, file_name = excluded.file_name,
      mime = excluded.mime, storage_path = excluded.storage_path, updated_at = excluded.updated_at, change_id = excluded.change_id;
  return jsonb_build_object('id', target, 'path', filepath, 'saved', true);
end $$;

-- 앱은 첨부 ID만 보낸다. DB에서 작성자, 첨부 소속, 수량 및 합계 용량을 확인한다.
create function monc_community.room_board_update_files(p_room uuid, p_actor uuid, p_data jsonb, p_check boolean)
returns jsonb language plpgsql set search_path = '' as $$
declare
  posted monc_community.room_board_posts%rowtype;
  target uuid := (p_data->>'id')::uuid;
  change uuid := (p_data->>'change')::uuid;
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
    update monc_community.room_board_posts set body = content, edited_at = clock_timestamp(), change_id = change where id = target;
  end if;
  return jsonb_build_object('saved', true, 'id', target, 'paths', coalesce((
    select jsonb_agg(storage_path order by file_no) from monc_community.room_board_files where post_id = target
  ), '[]'::jsonb));
end $$;

revoke all on function monc_community.room_answer_write(uuid, uuid, jsonb, boolean),
  monc_community.room_board_update_files(uuid, uuid, jsonb, boolean) from public, anon, authenticated;

CREATE OR REPLACE FUNCTION public.study_room(p_room uuid, p_action text, p_data jsonb DEFAULT '{}'::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  u uuid:=auth.uid(); member_role text; target uuid; item uuid; focus_week int; result jsonb;
  task monc_community.room_tasks%rowtype; answer monc_community.room_answers%rowtype;
begin
  if p_action='available' then
    perform monc_community.actor(u);
    return to_jsonb(exists(select 1 from public.study_room_entries(array[p_room])));
  end if;
  if p_action='delete-unrecruited' then
    perform monc_community.actor(u);
    if not monc_community.admin(u) or not exists(
       select 1 from public.members m where m.id=u and m.terms_version='2026-10-05'
    ) or exists(select 1 from monc_community.profiles where user_id=u and blocked) then
      raise exception 'study:forbidden' using errcode='42501';
    end if;
    perform 1 from monc_community.studies where id=p_room for update;
    perform 1 from monc_community.study_rooms where study_id=p_room for update;
    if not found then return jsonb_build_object('deleted',true); end if;
    if not monc_community.room_unrecruited(p_room) then
      raise exception 'study:has_recruits';
    end if;
    delete from monc_community.study_rooms where study_id=p_room;
    insert into monc_community.audit(actor_id,action,target_id) values(u,'ops:delete-unrecruited-room',p_room);
    return jsonb_build_object('deleted',true);
  end if;
  if p_action='save-answer' then
    return monc_community.room_answer_write(p_room,u,p_data - 'file',false);
  end if;
  member_role:=monc_community.room_access(p_room,u,p_action<>'read');
  if p_action='read' then
    select jsonb_build_object('title',s.title,'status',s.status,'schedule',s.schedule,'role',member_role,
      'members',(select coalesce(jsonb_agg(jsonb_build_object('id',p.id,'name',p.nickname,'mine',m.user_id=u) order by m.joined_at),'[]')
        from monc_community.study_members m join monc_community.profiles p on p.user_id=m.user_id where m.study_id=s.id),
      'tasks',(select coalesce(jsonb_agg(jsonb_build_object('id',t.id,'week',t.week_no,'title',t.title,'question',t.question,'due',t.due_at,'notice',t.notice,
        'author',creator.nickname,'editable',s.status<>'ended' and member_role<>'observer' and coalesce(t.created_by=u,member_role='owner'),
        'answers',(select coalesce(jsonb_agg(jsonb_build_object('id',a.id,'member',ap.id,'name',ap.nickname,'mine',a.user_id=u,'body',a.body,
          'file_name',a.file_name,'mime',a.mime,'revision',a.updated_at,'notes',(select coalesce(jsonb_agg(jsonb_build_object('name',np.nickname,'body',n.body)
            order by n.created_at,n.id),'[]') from monc_community.room_notes n join monc_community.profiles np on np.user_id=n.user_id where n.answer_id=a.id))
          order by a.created_at,a.id),'[]') from monc_community.room_answers a join monc_community.profiles ap on ap.user_id=a.user_id where a.task_id=t.id))
        order by t.week_no),'[]') from monc_community.room_tasks t
        left join monc_community.profiles creator on creator.user_id=t.created_by where t.study_id=s.id))
    into result from monc_community.studies s where s.id=p_room;
    return result;
  end if;
  target:=(p_data->>'id')::uuid;
  if p_action in ('create-task','edit-task') then
    if p_action='create-task' then
      perform 1 from monc_community.study_rooms where study_id=p_room for no key update;
      select coalesce(max(week_no),0)+1 into focus_week from monc_community.room_tasks where study_id=p_room;
      insert into monc_community.room_tasks(id,study_id,week_no,title,question,due_at,notice,created_by)
      values(target,p_room,focus_week,nullif(btrim(p_data->>'title'),''),btrim(p_data->>'question'),(p_data->>'due')::timestamptz,coalesce(p_data->>'notice',''),u)
      on conflict(id) do nothing;
      if not exists(select 1 from monc_community.room_tasks where id=target and study_id=p_room and coalesce(created_by=u,member_role='owner')) then
        raise exception 'study:forbidden' using errcode='42501';
      end if;
    else
      update monc_community.room_tasks set title=case when p_data ? 'title' then nullif(btrim(p_data->>'title'),'') else title end,
        question=btrim(p_data->>'question'),due_at=(p_data->>'due')::timestamptz,
        notice=coalesce(p_data->>'notice','') where id=target and study_id=p_room
          and coalesce(created_by=u,member_role='owner');
      if not found then raise exception 'study:task_not_editable' using errcode='42501'; end if;
    end if;
  elsif p_action in ('text','upload-check') then
    select * into task from monc_community.room_tasks where study_id=p_room and id=(p_data->>'task')::uuid for share;
    if task.id is null then raise exception 'study:missing'; end if;
    select * into answer from monc_community.room_answers where task_id=task.id and user_id=u;
    if answer.id=target then return jsonb_build_object('id',target,'saved',true); end if;
    if answer.id is not null then raise exception 'study:already_submitted'; end if;
    if task.due_at<now() then raise exception 'study:deadline'; end if;
    if p_action='upload-check' then
      perform monc_community.room_access(p_room,u,true);
      return jsonb_build_object('saved',false);
    end if;
    insert into monc_community.room_answers(id,task_id,user_id,body) values(target,task.id,u,btrim(p_data->>'body'));
  elsif p_action='note' then
    item:=(p_data->>'answer')::uuid;
    select a.* into answer from monc_community.room_answers a join monc_community.room_tasks t on t.id=a.task_id
      where t.study_id=p_room and a.id=item;
    if answer.id is null or answer.user_id=u then raise exception 'study:forbidden'; end if;
    insert into monc_community.room_notes(id,answer_id,user_id,body) values(target,item,u,btrim(p_data->>'body'))
      on conflict(id) do nothing;
    if not exists(select 1 from monc_community.room_notes where id=target and answer_id=item and user_id=u) then raise exception 'study:missing'; end if;
  else raise exception 'study:bad_action';
  end if;
  return jsonb_build_object('id',target);
end $function$
;

create or replace function public.study_room_file(p_actor uuid,p_room uuid,p_action text,p_data jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  target uuid:=(p_data->>'id')::uuid; task monc_community.room_tasks%rowtype;
  answer monc_community.room_answers%rowtype;
begin
  if p_action in ('upload-answer-check','save-answer') then
    return monc_community.room_answer_write(p_room,p_actor,p_data,p_action='upload-answer-check');
  end if;
  perform monc_community.room_access(p_room,p_actor,p_action='attach');
  if p_action='attach' then
    select * into task from monc_community.room_tasks where study_id=p_room and id=(p_data->>'task')::uuid for share;
    if task.id is null then raise exception 'study:missing'; end if;
    select * into answer from monc_community.room_answers where user_id=p_actor and task_id=task.id;
    if answer.id=target then return jsonb_build_object('path',answer.storage_path); end if;
    if task.due_at<now() then raise exception 'study:deadline'; end if;
    insert into monc_community.room_answers(id,task_id,user_id,file_name,mime,storage_path)
      values(target,task.id,p_actor,p_data->>'name',p_data->>'mime',p_data->>'path');
    return jsonb_build_object('path',p_data->>'path');
  elsif p_action='read' then
    select a.* into answer from monc_community.room_answers a join monc_community.room_tasks t on t.id=a.task_id
      where a.id=target and t.study_id=p_room and a.storage_path is not null;
    if answer.id is not null then return jsonb_build_object('path',answer.storage_path,'name',answer.file_name,'mime',answer.mime); end if;
  end if;
  raise exception 'study:missing';
end $$;

create or replace function monc_community.room_board_create(p_room uuid, p_actor uuid, p_id uuid, p_body text, p_files jsonb)
returns jsonb language plpgsql set search_path = '' as $$
declare
  posted monc_community.room_board_posts%rowtype;
begin
  if length(p_body) > 5000 or jsonb_array_length(p_files) > 3
     or (p_body = '' and jsonb_array_length(p_files) = 0)
     or (select coalesce(sum((value->>'size')::bigint),0) from jsonb_array_elements(p_files)) > 41943040 then
    raise exception 'study:board_invalid';
  end if;

  insert into monc_community.room_board_posts (id, study_id, user_id, body)
    values (p_id, p_room, p_actor, p_body) on conflict (id) do nothing returning * into posted;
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

create or replace function public.study_room_board(p_room uuid, p_action text, p_data jsonb default '{}')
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
  wants_like boolean := coalesce((p_data->>'liked')::boolean, false);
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
begin
  perform monc_community.room_board_access(p_room, p_actor, p_action <> 'read');
  if p_action = 'read' then
    select jsonb_build_object('path', f.storage_path, 'name', f.file_name, 'mime', f.mime) into result
    from monc_community.room_board_files f join monc_community.room_board_posts p on p.id = f.post_id
    where p.study_id = p_room and f.id = target;
    if not found then raise exception 'study:board_missing'; end if;
    return result;
  elsif p_action = 'upload-check' then
    return jsonb_build_object('saved', exists (
      select 1 from monc_community.room_board_posts where id = target and study_id = p_room and user_id = p_actor
    ));
  elsif p_action in ('edit-check', 'edit') then
    return monc_community.room_board_update_files(p_room, p_actor, p_data, p_action = 'edit-check');
  elsif p_action = 'create' then
    return monc_community.room_board_create(p_room, p_actor, target, btrim(coalesce(p_data->>'body', '')), p_data->'files');
  end if;
  raise exception 'study:bad_action';
end $$;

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
      or (o.name ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}/[0-9a-f-]{36}$' and o.created_at < now() - interval '1 hour'
        and not exists(select 1 from monc_community.room_answers a where a.storage_path = o.name))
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

commit;
