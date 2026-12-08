begin;

-- 반복 회차도 기존 과제 ID로 저장해 첨부·피드백과 팀원당 회차별 한 건 규칙을 재사용한다.
alter table monc_community.room_tasks
  add column parent_id uuid,
  add column slot_key text,
  add column opens_at timestamptz,
  add column repetition jsonb,
  add constraint room_tasks_study_and_id_key unique (study_id,id),
  add constraint room_tasks_slot_key unique (parent_id,slot_key),
  add constraint room_tasks_same_study_parent foreign key (study_id,parent_id)
    references monc_community.room_tasks(study_id,id) on delete cascade,
  add constraint room_tasks_slot_check check (
    (parent_id is null and slot_key is null and opens_at is null)
    or (parent_id is not null and parent_id<>id and slot_key is not null and opens_at is not null
      and due_at>opens_at and repetition is null)
  );
create unique index room_tasks_root_week on monc_community.room_tasks(study_id,week_no) where parent_id is null;
alter table monc_community.room_tasks drop constraint room_tasks_study_id_week_no_key;

create function monc_community.room_check_submission_window(p_task monc_community.room_tasks)
returns void language plpgsql set search_path='' as $$
begin
  if p_task.repetition is not null then raise exception 'study:archived_submission'; end if;
  if p_task.opens_at > clock_timestamp() then raise exception 'study:submission_not_open'; end if;
  if p_task.due_at <= clock_timestamp() then raise exception 'study:deadline'; end if;
end $$;

create function monc_community.room_set_repetition(p_task uuid,p_schedule jsonb)
returns void language plpgsql set search_path='' as $$
declare
  parent monc_community.room_tasks%rowtype;
  mode text := p_schedule->>'mode';
  start_date date;
  end_date date;
  cutoff time;
  weekdays int[];
  goal int;
  slots jsonb := '[]'::jsonb;
  config jsonb;
begin
  select * into parent from monc_community.room_tasks where id=p_task and parent_id is null for no key update;
  if not found then raise exception 'study:missing'; end if;
  if mode is null or mode not in ('single','weekdays','count') then raise exception 'study:schedule_invalid'; end if;
  if mode <> 'single' then
    if coalesce(p_schedule->>'start','') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'
      or coalesce(p_schedule->>'end','') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'
      or coalesce(p_schedule->>'time','') !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'
    then raise exception 'study:schedule_invalid'; end if;
    start_date := (p_schedule->>'start')::date;
    end_date := (p_schedule->>'end')::date;
    cutoff := (p_schedule->>'time')::time;
    if end_date-start_date not between 0 and 365 then raise exception 'study:schedule_period'; end if;

    config := jsonb_build_object('mode',mode,'start',start_date,'end',end_date,'time',p_schedule->>'time');
    if mode='weekdays' then
      if (case when jsonb_typeof(p_schedule->'weekdays')='array' then jsonb_array_length(p_schedule->'weekdays') else 0 end) not between 1 and 7
      then raise exception 'study:schedule_weekdays'; end if;
      if exists(select from jsonb_array_elements_text(p_schedule->'weekdays') as days(value)
        where value is null or value !~ '^[1-7]$') then raise exception 'study:schedule_weekdays'; end if;
      weekdays := array(select distinct value::int from jsonb_array_elements_text(p_schedule->'weekdays') as days(value) order by 1);
      if cutoff='00:00'::time then raise exception 'study:schedule_invalid'; end if;
      config := config || jsonb_build_object('weekdays',weekdays);
      select coalesce(jsonb_agg(jsonb_build_object('key',calendar.day::text,
        'opens',calendar.day::timestamp at time zone 'Asia/Seoul',
        'due',(calendar.day+cutoff) at time zone 'Asia/Seoul')),'[]')
      into slots from (
        select start_date+offset_days as day from generate_series(0,end_date-start_date) as dates(offset_days)
      ) calendar where extract(isodow from calendar.day)::int=any(weekdays);
      if jsonb_array_length(slots)=0 then raise exception 'study:schedule_no_days'; end if;
    else
      if coalesce(p_schedule->>'count','') !~ '^[0-9]{1,3}$' then raise exception 'study:schedule_count'; end if;
      goal := (p_schedule->>'count')::int;
      if goal not between 1 and 100 then raise exception 'study:schedule_count'; end if;
      if end_date=start_date and cutoff='00:00'::time then raise exception 'study:schedule_invalid'; end if;
      config := config || jsonb_build_object('count',goal);
      select jsonb_agg(jsonb_build_object('key',number::text,'opens',start_date::timestamp at time zone 'Asia/Seoul',
        'due',(end_date+cutoff) at time zone 'Asia/Seoul'))
      into slots from generate_series(1,goal) as numbers(number);
    end if;
  end if;

  -- 제출이 있는 회차를 제거하는 설정은 전부 되돌린다. 첨부 및 피드백은 기존 답변 ID를 그대로 쓴다.
  perform 1 from monc_community.room_tasks where parent_id=p_task order by id for no key update;
  if exists(
    select from monc_community.room_tasks t join monc_community.room_answers a on a.task_id=t.id
    where t.parent_id=p_task and not exists(select from jsonb_to_recordset(slots) as wanted(key text) where wanted.key=t.slot_key)
  ) then raise exception 'study:schedule_has_answers'; end if;
  delete from monc_community.room_tasks t where t.parent_id=p_task
    and not exists(select from jsonb_to_recordset(slots) as wanted(key text) where wanted.key=t.slot_key);
  insert into monc_community.room_tasks(id,study_id,week_no,title,question,due_at,notice,created_by,parent_id,slot_key,opens_at)
    select gen_random_uuid(),parent.study_id,parent.week_no,parent.title,parent.question,wanted.due,parent.notice,parent.created_by,
      parent.id,wanted.key,wanted.opens
    from jsonb_to_recordset(slots) as wanted(key text,opens timestamptz,due timestamptz)
    on conflict(parent_id,slot_key) do update set title=excluded.title,question=excluded.question,notice=excluded.notice,
      opens_at=excluded.opens_at,due_at=excluded.due_at;
  update monc_community.room_tasks set repetition=config where id=p_task;
end $$;

revoke all on function monc_community.room_set_repetition(uuid,jsonb),
  monc_community.room_check_submission_window(monc_community.room_tasks) from public,anon,authenticated;

create or replace function monc_community.room_answer_write(p_room uuid, p_actor uuid, p_data jsonb, p_check boolean)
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
  perform monc_community.room_check_submission_window(task);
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

create or replace function public.study_room(p_room uuid, p_action text, p_data jsonb default '{}'::jsonb)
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
    select jsonb_build_object('title',s.title,'status',s.status,'schedule',s.schedule,'role',member_role,'assignment_scheduling',true,
      'members',(select coalesce(jsonb_agg(jsonb_build_object('id',p.id,'name',p.nickname,'mine',m.user_id=u) order by m.joined_at),'[]')
        from monc_community.study_members m join monc_community.profiles p on p.user_id=m.user_id where m.study_id=s.id),
      'tasks',(select coalesce(jsonb_agg(jsonb_build_object('id',t.id,'week',t.week_no,'title',t.title,'question',t.question,'due',t.due_at,'notice',t.notice,
        'parent_id',t.parent_id,'slot',t.slot_key,'opens',t.opens_at,'repetition',t.repetition,
        'author',creator.nickname,'editable',t.parent_id is null and s.status<>'ended' and member_role<>'observer' and coalesce(t.created_by=u,member_role='owner'),
        'answers',(select coalesce(jsonb_agg(jsonb_build_object('id',a.id,'member',ap.id,'name',ap.nickname,'mine',a.user_id=u,'body',a.body,
          'file_name',a.file_name,'mime',a.mime,'revision',a.updated_at,'notes',(select coalesce(jsonb_agg(jsonb_build_object('name',np.nickname,'body',n.body)
            order by n.created_at,n.id),'[]') from monc_community.room_notes n join monc_community.profiles np on np.user_id=n.user_id where n.answer_id=a.id))
          order by a.created_at,a.id),'[]') from monc_community.room_answers a join monc_community.profiles ap on ap.user_id=a.user_id where a.task_id=t.id))
        order by t.week_no,t.opens_at nulls first,length(t.slot_key),t.slot_key),'[]') from monc_community.room_tasks t
        left join monc_community.profiles creator on creator.user_id=t.created_by
        where t.study_id=s.id and (t.parent_id is null or p_data->'scheduled'='true'::jsonb)))
    into result from monc_community.studies s where s.id=p_room;
    return result;
  end if;
  target:=(p_data->>'id')::uuid;
  if p_action in ('create-task','edit-task') then
    if p_action='create-task' then
      perform 1 from monc_community.study_rooms where study_id=p_room for no key update;
      select coalesce(max(week_no),0)+1 into focus_week from monc_community.room_tasks where study_id=p_room;
      insert into monc_community.room_tasks(id,study_id,week_no,title,question,due_at,notice,created_by)
      values(target,p_room,focus_week,nullif(btrim(p_data->>'title'),''),btrim(p_data->>'question'),
        coalesce((p_data->>'due')::timestamptz,case when p_data->'schedule'->>'mode' in ('weekdays','count') then clock_timestamp() end),
        coalesce(p_data->>'notice',''),u)
      on conflict(id) do nothing returning * into task;
      if not found then
        if not exists(select 1 from monc_community.room_tasks where id=target and study_id=p_room
          and parent_id is null and coalesce(created_by=u,member_role='owner')) then
          raise exception 'study:forbidden' using errcode='42501';
        end if;
        return jsonb_build_object('id',target);
      end if;
    else
      update monc_community.room_tasks set title=case when p_data ? 'title' then nullif(btrim(p_data->>'title'),'') else title end,
        question=btrim(p_data->>'question'),due_at=coalesce((p_data->>'due')::timestamptz,due_at),
        notice=coalesce(p_data->>'notice','') where id=target and study_id=p_room and parent_id is null
          and coalesce(created_by=u,member_role='owner');
      if not found then raise exception 'study:task_not_editable' using errcode='42501'; end if;
    end if;
    if p_data ? 'schedule' then
      perform monc_community.room_set_repetition(target,p_data->'schedule');
    elsif p_action='edit-task' then
      update monc_community.room_tasks slot set title=parent.title,question=parent.question,notice=parent.notice
        from monc_community.room_tasks parent where parent.id=target and slot.parent_id=parent.id;
    end if;
  elsif p_action in ('text','upload-check') then
    select * into task from monc_community.room_tasks where study_id=p_room and id=(p_data->>'task')::uuid for share;
    if task.id is null then raise exception 'study:missing'; end if;
    select * into answer from monc_community.room_answers where task_id=task.id and user_id=u;
    if answer.id=target then return jsonb_build_object('id',target,'saved',true); end if;
    if answer.id is not null then raise exception 'study:already_submitted'; end if;
    perform monc_community.room_check_submission_window(task);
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
    perform monc_community.room_check_submission_window(task);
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

commit;
