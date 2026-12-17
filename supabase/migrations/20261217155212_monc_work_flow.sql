-- 직원 업무 · 확인, 재작업, 보관, 이력. 일정과 직원 관리, 쓰기 잠금과 요청 중복 검사는 유지한다.
begin;
alter table operations_private.items
 add column confirmed_at timestamptz,
 add column due_time time(0) not null default '23:59',
 add column visibility text not null default 'team' check(visibility in ('team','personnel','finance')),
 add column assigned_at timestamptz;
alter table operations_private.comments add column attachment text;
-- 기존 완료 건도 보관함에 넣되 과거의 확인 시각을 추정하지 않는다.
update operations_private.items set archived_at=completed_at,revision=revision+1
 where type='task' and status='done' and archived_at is null and completed_at is not null;

create function operations_private.scope_ok(who uuid, scope text) returns boolean
language sql stable set search_path='' as $$
 select scope='team' or exists(
   select 1 from monc_access.active_staff s join monc_access.grants g
     on g.staff_id=s.id and g.member_id=s.member_id
   where s.id=who and s.work and g.capability=scope and scope in ('finance','personnel')
     and g.revoked_at is null and g.granted_at<=now() and (g.expires_at is null or g.expires_at>now())
 );
$$;
create function operations_private.can_read(t operations_private.items,who uuid) returns boolean
language sql stable set search_path='' as $$
 select t.visibility='team' or (operations_private.scope_ok(who,t.visibility)
   and (who=t.author_id or who=t.assignee_id or who is not distinct from t.reviewer_id));
$$;
revoke all on function operations_private.can_read(operations_private.items,uuid),
 operations_private.scope_ok(uuid,text) from public,anon,authenticated,service_role;

-- 직전 권한 전환의 적용을 확인하고 관련 분기만 교체한다.
do $patch$
declare
 def text:=replace(pg_get_functiondef('operations_private.dispatch(text,jsonb)'::regprocedure),E'\r\n',E'\n');
 pos int; stop_pos int;
begin
 if strpos(def,'monc_access.owner_staff()')=0 or strpos(def,'monc_access.allowed(''assign'',who_id)')=0 then
  raise exception '직원 권한 전환이 필요합니다';
 end if;
 def:=replace(def,'n integer; d date; nextdate date;', $new$
 scope_key text:=coalesce(p->>'visibility','team');
 deadline time:=coalesce(nullif(p->>'due_time','')::time,'23:59'::time);
 term text:=lower(trim(coalesce(p->>'query','')));
 link text:=nullif(trim(p->>'attachment'),'');
 n integer; d date; nextdate date;$new$);
 def:=replace(def,'''assignable'',monc_access.allowed(''assign'',t.id)', $new$
 'sensitive',array(select k from unnest(array['personnel','finance']) k
   where operations_private.scope_ok(actor.id,k) and operations_private.scope_ok(t.id,k)),
 'assignable',monc_access.allowed('assign',t.id)$new$);
 pos:=strpos(def,'elsif a=''work_list'' then');
 stop_pos:=strpos(def,'request_id:=(p->>''request_id'')::uuid;');
 if pos=0 or stop_pos<=pos then raise exception '업무 조회 구간 확인 필요'; end if;
 def:=left(def,pos-1)||$new$
 elsif a='work_list' then
   -- 기존 월 조회도 유지한다. 보관함은 보관일 기준, 검색은 과거 기록까지 포함한다.
   return jsonb_build_object('items',(select coalesce(jsonb_agg(to_jsonb(t) order by t.updated_at desc),'[]')
    from operations_private.items t
    where operations_private.can_read(t,actor.id) and
     (case when p->>'bucket'='archive' then t.archived_at is not null and
        (term<>'' or (t.archived_at at time zone 'Asia/Seoul')::date between (p->>'start')::date and (p->>'end')::date)
      else (t.archived_at is null or coalesce((p->>'archived')::boolean,false)) and
        (term<>'' or t.status<>'done' or t.type='notice' or t.due_date between (p->>'start')::date and (p->>'end')::date) end)
     and (term='' or strpos(lower(concat_ws(' ',t.title,t.body,t.due_date,t.due_time,
       t.confirmed_at at time zone 'Asia/Seoul',t.first_opened_at at time zone 'Asia/Seoul')),term)>0
       or exists(select 1 from operations_private.comments c where c.item_id=t.id
         and strpos(lower(concat_ws(' ',c.body,c.attachment)),term)>0)
       or exists(select 1 from operations_private.history h where h.target_id=t.id and h.kind='work'
         and strpos(lower(concat_ws(' ',h.note,h.before_data->>'title',h.before_data->>'body',
          h.before_data->>'due_date',h.before_data->>'due_time',h.created_at at time zone 'Asia/Seoul',
          case when h.action='work_confirm' then '확인했습니다'
               when h.action='work_archive' then case when h.after_data->>'archived_at' is null then '복원' else '보관' end
               when h.action='work_open' then '최초 열람'
               when h.action='work_save' then case when h.before_data->>'id' is null then '등록 배정' else '수정' end
               when h.action='work_transition' then case h.after_data->>'status' when 'review' then '검수 요청'
                when 'rejected' then '반려 재작업' when 'doing' then '진행' when 'done' then '완료' end end)),term)>0)
       or exists(select 1 from operations_private.staff b where strpos(lower(b.name),term)>0
        and (b.id in (t.author_id,t.assignee_id,t.reviewer_id) or
          exists(select 1 from operations_private.history h where h.target_id=t.id and
           (h.actor_id=b.id or h.before_data->>'assignee_id'=b.id::text or h.before_data->>'reviewer_id'=b.id::text))
          or exists(select 1 from operations_private.comments c where c.item_id=t.id and c.actor_id=b.id)))
     )));
 elsif a='work_detail' then
   select * into w from operations_private.items i where i.id=(p->>'id')::uuid and operations_private.can_read(i,actor.id) for update;
   if w.id is null then raise exception 'not_found'; end if;
   if w.assignee_id=actor.id and w.first_opened_at is null and w.archived_at is null then
    update operations_private.items set first_opened_at=now() where id=w.id returning * into w;
    insert into operations_private.history(target_id,kind,actor_id,action) values(w.id,'work',actor.id,'work_open');
   end if;
 return jsonb_build_object('item',to_jsonb(w),
 'group',(select coalesce(jsonb_agg(to_jsonb(t)),'[]') from operations_private.items t where t.group_id=w.group_id and operations_private.can_read(t,actor.id) and t.archived_at is null),
 'history',(select coalesce(jsonb_agg(to_jsonb(t) order by t.created_at),'[]') from operations_private.history t where t.target_id=w.id),
 'comments',(select coalesce(jsonb_agg(to_jsonb(t) order by t.created_at),'[]') from operations_private.comments t where t.item_id=w.id));
 end if;


 $new$||substr(def,stop_pos);
 pos:=strpos(def,'elsif a=''work_save'' then');
 stop_pos:=pos-1+strpos(substr(def,pos),'else raise exception ''unknown_action''; end if;');
 if pos=0 or stop_pos<=pos then raise exception '업무 저장 구간 확인 필요'; end if;
 def:=left(def,pos-1)||$new$
 elsif a='work_save' then
 is_new:=nullif(p->>'id','') is null;
 select coalesce(array_agg(distinct value::uuid),'{}') into assigned from jsonb_array_elements_text(coalesce(p->'assignees','[]'));
 reviewer:=nullif(p->>'reviewer_id','')::uuid;
 if cardinality(assigned) not between 1 and 100 then raise exception 'assignee_required'; end if;

  if exists(select 1 from unnest(assigned) who_id where not monc_access.allowed('assign',who_id))
    or (reviewer is not null and not exists(select 1 from monc_access.active_staff r where r.id=reviewer and r.work))
  then raise exception 'forbidden' using errcode='42501'; end if;
  if not operations_private.scope_ok(actor.id,scope_key)
   or exists(select 1 from unnest(assigned) z where not operations_private.scope_ok(z,scope_key))
   or (reviewer is not null and not operations_private.scope_ok(reviewer,scope_key))
   or (p->>'type'='notice' and scope_key<>'team')
 then raise exception 'forbidden' using errcode='42501'; end if;
 if reviewer=any(assigned) then raise exception 'self_review'; end if;
 if not is_new then
 select * into w from operations_private.items where id=(p->>'id')::uuid for update;
 if w.id is null or not operations_private.can_read(w,actor.id) then raise exception 'not_found'; end if;
 if not adm and w.author_id is distinct from actor.id then raise exception 'forbidden' using errcode='42501'; end if;
 if w.revision is distinct from (p->>'revision')::int or w.archived_at is not null then raise exception 'conflict' using errcode='40001'; end if;
 if w.visibility<>scope_key then raise exception 'scope_locked'; end if;
 if w.type='task' and w.status<>'todo' and (w.due_date is distinct from nullif(p->>'due_date','')::date or deadline<>w.due_time)
 then raise exception 'deadline_locked'; end if;
 if w.type<>p->>'type' then raise exception 'type_immutable'; end if;
 if w.type='task' and cardinality(assigned)<>1 then raise exception 'one_assignee'; end if;
 group_id:=w.group_id;
 if w.type='notice' then
 for w in select * from operations_private.items where items.group_id=group_id and archived_at is null loop
 if not exists(select 1 from jsonb_array_elements(p->'expected') z where (z->>'id')::uuid=w.id and (z->>'revision')::int=w.revision) then raise exception 'conflict' using errcode='40001'; end if;
 end loop;
 end if;
 else group_id:=gen_random_uuid(); end if;
 -- 새로 지정하는 사람은 활성 직원이어야 한다. 기존 비활성 직원의 기록 수정은 허용한다.
 if exists(select 1 from unnest(assigned) z where
 not exists(select 1 from operations_private.staff t where t.id=z and t.active and t.work and t.member_id is not null)
 and (is_new or not exists(select 1 from operations_private.items i where i.group_id=group_id and i.archived_at is null and i.assignee_id=z))) then raise exception 'work_staff_required'; end if;
 if reviewer is not null and not exists(select 1 from operations_private.staff t where t.id=reviewer and t.active and t.work and t.member_id is not null)
 and (is_new or not exists(select 1 from operations_private.items i where i.id=(p->>'id')::uuid and i.reviewer_id=reviewer)) then raise exception 'work_staff_required'; end if;
 for who in select unnest(assigned) loop
 w:=null;
 if not is_new then
 if p->>'type'='notice' then select * into w from operations_private.items i where i.group_id=group_id and i.assignee_id=who and i.archived_at is null;
 else select * into w from operations_private.items where id=(p->>'id')::uuid; end if;
 end if;
 old:=to_jsonb(w);
 if w.id is null then
 insert into operations_private.items(group_id,type,title,body,author_id,assignee_id,reviewer_id,due_date,recurrence,due_time,visibility,assigned_at)
 values(group_id,p->>'type',trim(p->>'title'),coalesce(p->>'body',''),actor.id,who,reviewer,nullif(p->>'due_date','')::date,coalesce(p->>'recurrence',''),deadline,scope_key,now()) returning * into w;
 else
 -- 처리 중 담당자·검수자 교체는 상태 의미를 바꾸므로 대기로 돌린 뒤 변경한다.
 if w.status<>'todo' and (who<>w.assignee_id or reviewer is distinct from w.reviewer_id) then raise exception 'assignment_locked'; end if;
 update operations_private.items set title=trim(p->>'title'),body=coalesce(p->>'body',''),assignee_id=who,reviewer_id=reviewer,
 first_opened_at=case when who=w.assignee_id then w.first_opened_at end,
 confirmed_at=case when who=w.assignee_id then w.confirmed_at end,
 assigned_at=case when who=w.assignee_id then w.assigned_at else now() end,
 due_time=deadline,due_date=nullif(p->>'due_date','')::date,recurrence=coalesce(p->>'recurrence',''),revision=revision+1,updated_at=now() where id=w.id returning * into w;
 end if;
 insert into operations_private.history(target_id,kind,actor_id,action,before_data,after_data) values(w.id,'work',actor.id,a,old,to_jsonb(w));
 end loop;
 if not is_new and p->>'type'='notice' then
 for w in select * from operations_private.items i where i.group_id=group_id and i.archived_at is null and not(i.assignee_id=any(assigned)) loop
 update operations_private.items set archived_at=now(),revision=revision+1,updated_at=now() where id=w.id;
 insert into operations_private.history(target_id,kind,actor_id,action,before_data) values(w.id,'work',actor.id,'recipient_remove',to_jsonb(w));
 end loop;
 end if;
 elsif a in ('work_transition','work_archive','work_comment','work_confirm') then
 select * into w from operations_private.items where id=(p->>'id')::uuid for update;
 if w.id is null or not operations_private.can_read(w,actor.id) then raise exception 'not_found'; end if;
 old:=to_jsonb(w);
 if a='work_comment' then
 if w.archived_at is not null then raise exception 'archived'; end if;
 if link is not null and (length(link)>2048 or link !~ '^https://[^/[:space:]]+[^[:space:]]*$') then raise exception 'bad_link'; end if;
 insert into operations_private.comments(item_id,actor_id,body,attachment) values(w.id,actor.id,trim(p->>'body'),link);
 else
 if w.revision is distinct from (p->>'revision')::int then raise exception 'conflict' using errcode='40001'; end if;
 if length(coalesce(p->>'note',''))>8000 then raise exception 'note_long'; end if;
 if a='work_confirm' then
   if actor.id<>w.assignee_id or w.type<>'task' or w.archived_at is not null or w.confirmed_at is not null or w.status<>'todo'
   then raise exception 'forbidden_transition' using errcode='42501'; end if;
   update operations_private.items set confirmed_at=now(),revision=revision+1,updated_at=now() where id=w.id;
 elsif a='work_archive' then
 if not adm and w.author_id is distinct from actor.id then raise exception 'forbidden' using errcode='42501'; end if;
 if (w.archived_at is not null) is distinct from coalesce((p->>'restore')::boolean,false) then raise exception 'conflict'; end if;
 if w.archived_at is null and w.type='task' and w.status<>'done' and coalesce(p->>'note','') !~ '[^[:space:]]'
 then raise exception 'archive_reason'; end if;
 update operations_private.items set archived_at=case when coalesce((p->>'restore')::boolean,false) then null else now() end,revision=revision+1,updated_at=now() where id=w.id;
 else
 if w.archived_at is not null then raise exception 'archived'; end if;
 to_state:=p->>'to'; allowed:=false;
 if w.type='notice' then allowed:=w.status='todo' and to_state='done' and w.assignee_id=actor.id;
 else
 allowed:=(w.status in ('todo','rejected') and to_state='doing' and w.assignee_id=actor.id)
 or (w.status='doing' and w.assignee_id=actor.id and ((to_state='review' and w.reviewer_id is not null) or (to_state='done' and w.reviewer_id is null)))
 or (w.status='review' and to_state in ('done','rejected') and w.reviewer_id=actor.id)
 or (w.status='done' and to_state='todo' and adm);
 end if;
 if not coalesce(allowed,false) then raise exception 'forbidden_transition' using errcode='42501'; end if;
 if w.type='task' and w.status='todo' and w.confirmed_at is null then raise exception 'confirmation_required'; end if;
 if to_state='rejected' and coalesce(p->>'note','') !~ '[^[:space:]]' then raise exception 'reject_note_required'; end if;
 if to_state='rejected' and (nullif(p->>'due_date','') is null or
   ((p->>'due_date')::date+deadline) <= (now() at time zone 'Asia/Seoul')) then raise exception 'new_due_required'; end if;
 update operations_private.items set status=to_state,
 archived_at=case when to_state='done' and w.type='task' then now() end,
 confirmed_at=case when to_state<>'todo' then w.confirmed_at end,
 first_opened_at=case when to_state<>'todo' then w.first_opened_at end,
 assigned_at=case when to_state='todo' then now() else w.assigned_at end,
 due_date=case when to_state='rejected' then (p->>'due_date')::date else w.due_date end,
 due_time=case when to_state='rejected' then deadline else w.due_time end,revision=revision+1,updated_at=now(),
 submitted_at=case when to_state='review' then now() else submitted_at end,
 reviewed_at=case when w.status='review' then now() else reviewed_at end,
 completed_at=case when to_state='done' then now() else null end where id=w.id;
 if to_state='done' and w.type='task' and w.recurrence<>''
    and operations_private.scope_ok(w.author_id,w.visibility) and operations_private.scope_ok(w.assignee_id,w.visibility)
    and (w.reviewer_id is null or (operations_private.scope_ok(w.reviewer_id,w.visibility)
      and exists(select 1 from monc_access.active_staff r where r.id=w.reviewer_id and r.work)))
    and exists(select 1 from monc_access.active_staff dest join monc_access.active_staff src on src.id=w.author_id
      where dest.id=w.assignee_id and dest.work and src.work and (src.id=dest.id or exists(
        select 1 from monc_access.grants g where g.staff_id=src.id and g.member_id=src.member_id
         and g.revoked_at is null and g.granted_at<=now() and (g.expires_at is null or g.expires_at>now())
         and (g.capability='assign_all' or (g.capability='assign_one' and g.target_staff_id=dest.id and g.target_member_id=dest.member_id))
      ))) then
 nextdate:=operations_private.next_due(w.recurrence,w.due_date);
 insert into operations_private.items(group_id,type,title,body,author_id,assignee_id,reviewer_id,due_date,recurrence,parent_id,due_time,visibility,assigned_at)
 values(gen_random_uuid(),'task',w.title,w.body,w.author_id,w.assignee_id,w.reviewer_id,nextdate,w.recurrence,w.id,w.due_time,w.visibility,now()) on conflict(parent_id) do nothing returning id into new_id;
 if new_id is not null then
   insert into operations_private.history(target_id,kind,actor_id,action,after_data)
    select new_id,'work',actor.id,'work_repeat',to_jsonb(i) from operations_private.items i where i.id=new_id;
 end if;
 end if;
 end if;
 insert into operations_private.history(target_id,kind,actor_id,action,note,before_data,after_data)
 select w.id,'work',actor.id,a,left(coalesce(p->>'note',''),8000),old,to_jsonb(i) from operations_private.items i where i.id=w.id;
 end if;
 $new$||substr(def,stop_pos);
 if strpos(def,'scope_key text')=0 or strpos(def,'''sensitive''')=0 then raise exception '업무 변수 확인 필요'; end if;
 execute def;
end $patch$;
commit;
notify pgrst,'reload schema';
