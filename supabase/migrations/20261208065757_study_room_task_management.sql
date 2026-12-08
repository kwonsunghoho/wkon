begin;

-- 과제를 목록에서 제거하고 새 제출을 닫되, 기존 답변 ID와 피드백을 보존한다.
alter table monc_community.room_tasks add column deleted_at timestamptz;

create or replace function monc_community.room_check_submission_window(p_task monc_community.room_tasks)
returns void language plpgsql set search_path='' as $$
begin
  if p_task.deleted_at is not null then raise exception 'study:task_deleted'; end if;
  if p_task.repetition is not null then raise exception 'study:archived_submission'; end if;
  if p_task.opens_at > clock_timestamp() then raise exception 'study:submission_not_open'; end if;
  if p_task.due_at <= clock_timestamp() then raise exception 'study:deadline'; end if;
end $$;

create or replace function public.study_room(p_room uuid, p_action text, p_data jsonb default '{}'::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  u uuid:=auth.uid(); member_role text; task_manager boolean; target uuid; item uuid; focus_week int; result jsonb;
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
  member_role:=monc_community.room_access(p_room,u,p_action not in ('read','edit-task','delete-task'));
  task_manager:=member_role='owner' or monc_community.admin(u);
  if p_action in ('edit-task','delete-task') then
    perform 1 from monc_community.studies where id=p_room and status in ('open','closed') for share;
    if not found then raise exception 'study:task_not_editable' using errcode='42501'; end if;
  end if;
  if p_action='read' then
    select jsonb_build_object('title',s.title,'status',s.status,'schedule',s.schedule,'role',member_role,'assignment_scheduling',true,'assignment_management',true,
      'members',(select coalesce(jsonb_agg(jsonb_build_object('id',p.id,'name',p.nickname,'mine',m.user_id=u) order by m.joined_at),'[]')
        from monc_community.study_members m join monc_community.profiles p on p.user_id=m.user_id where m.study_id=s.id),
      'tasks',(select coalesce(jsonb_agg(jsonb_build_object('id',t.id,'week',t.week_no,'title',t.title,'question',t.question,'due',t.due_at,'notice',t.notice,
        'parent_id',t.parent_id,'slot',t.slot_key,'opens',t.opens_at,'repetition',t.repetition,'deleted_at',t.deleted_at,
        'author',creator.nickname,'editable',t.parent_id is null and t.deleted_at is null and s.status in ('open','closed')
          and (task_manager or coalesce(t.created_by=u,false)),
        'answers',(select coalesce(jsonb_agg(jsonb_build_object('id',a.id,'member',ap.id,'name',ap.nickname,'mine',a.user_id=u,'body',a.body,
          'file_name',a.file_name,'mime',a.mime,'revision',a.updated_at,'notes',(select coalesce(jsonb_agg(jsonb_build_object('name',np.nickname,'body',n.body)
            order by n.created_at,n.id),'[]') from monc_community.room_notes n join monc_community.profiles np on np.user_id=n.user_id where n.answer_id=a.id))
          order by a.created_at,a.id),'[]') from monc_community.room_answers a join monc_community.profiles ap on ap.user_id=a.user_id where a.task_id=t.id))
        order by t.week_no,t.opens_at nulls first,length(t.slot_key),t.slot_key),'[]') from monc_community.room_tasks t
        left join monc_community.profiles creator on creator.user_id=t.created_by
        where t.study_id=s.id and (t.parent_id is null or p_data->'scheduled'='true'::jsonb)
          and (t.deleted_at is null or p_data->'task_archive'='true'::jsonb)))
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
          and deleted_at is null and (task_manager or created_by=u);
      if not found then raise exception 'study:task_not_editable' using errcode='42501'; end if;
    end if;
    if p_data ? 'schedule' then
      perform monc_community.room_set_repetition(target,p_data->'schedule');
    elsif p_action='edit-task' then
      update monc_community.room_tasks slot set title=parent.title,question=parent.question,notice=parent.notice
        from monc_community.room_tasks parent where parent.id=target and slot.parent_id=parent.id;
    end if;
  elsif p_action='delete-task' then
    select * into task from monc_community.room_tasks where id=target and study_id=p_room and parent_id is null
      and (task_manager or created_by=u) for no key update;
    if not found then raise exception 'study:task_not_editable' using errcode='42501'; end if;
    if task.deleted_at is null then
      -- 제출 경로가 사용하는 회차 잠금과 같은 순서로 전부 잠근 뒤 새 제출을 닫는다.
      perform 1 from monc_community.room_tasks where parent_id=task.id order by id for no key update;
      update monc_community.room_tasks t set deleted_at=clock_timestamp()
        where t.id=task.id or t.parent_id=task.id;
      insert into monc_community.audit(actor_id,action,target_id) values(u,'study-task-delete',task.id);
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
      where t.study_id=p_room and a.id=item and t.deleted_at is null for share of t;
    if answer.id is null or answer.user_id=u then raise exception 'study:forbidden'; end if;
    insert into monc_community.room_notes(id,answer_id,user_id,body) values(target,item,u,btrim(p_data->>'body'))
      on conflict(id) do nothing;
    if not exists(select 1 from monc_community.room_notes where id=target and answer_id=item and user_id=u) then raise exception 'study:missing'; end if;
  else raise exception 'study:bad_action';
  end if;
  return jsonb_build_object('id',target);
end $function$
;

commit;
