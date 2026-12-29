-- 1:1은 기간을 반에서 가져온다. 정규반은 기존 6·12개월 규칙을 유지한다.
begin;
alter table academy_private.prepaid_seats alter column months drop not null;
comment on column academy_private.prepaid_seats.months is '정규반 6·12개월. 1:1은 반의 지정 만료일을 사용하므로 NULL.';

-- 미정인 칸만 채운다. 타 직원 일정, 이미 배정된 강사와 과목, 기존 제출물은 바꾸지 않는다.
create function academy_private.fill_slots(p jsonb) returns jsonb language plpgsql set search_path='' as $$
declare
 cid uuid:=(p->>'course_id')::uuid; actor uuid; tr academy_private.terms; r record; teacher monc_access.teachers;
 slot jsonb; topic text; who uuid; changed int:=0;
begin
 perform pg_advisory_xact_lock(hashtextextended('monc-operations-write',0));
 select s.id into actor from monc_access.active_staff s where s.member_id=auth.uid() and s.work;
 if actor is null or monc_access.allowed('plan_class') is not true then raise exception 'forbidden';end if;
 select * into tr from academy_private.terms where course_id=cid for update;
 if not found or tr.revision is distinct from (p->>'revision')::int
   or jsonb_typeof(p->'slots') is distinct from 'array' or jsonb_array_length(p->'slots')<>tr.sessions
   then raise exception 'slots_changed';end if;
 for r in select l.seq,l.subject,e.id,e.staff_ids,e.date,e.start_time,e.end_time,c.title
     from academy_private.lessons l join operations_private.schedule e on e.id=l.event_id
     join academy_private.courses c on c.id=l.course_id where l.course_id=cid and e.archived_at is null
     order by l.seq for update of l,e loop
  slot:=p->'slots'->(r.seq-1);
  topic:=coalesce(nullif(trim(slot->>'subject'),''),r.subject);
  who:=coalesce(nullif(slot->>'staff','')::uuid,r.staff_ids[1]);
  if length(topic)>40 or (topic<>r.subject and (tr.track='regular' or r.subject<>'과목 미정'))
    or (r.staff_ids[1] is not null and who<>r.staff_ids[1]) then raise exception 'slots_changed';end if;
  if topic=r.subject and who is not distinct from r.staff_ids[1] then continue;end if;
  if who is distinct from r.staff_ids[1] then
   select * into teacher from monc_access.teachers where id=who;
   if not found then raise exception 'teacher_required';end if;
   if exists(select 1 from operations_private.shared_days h where h.owner_id=who and h.day=r.date and h.archived_at is null
       and (h.kind<>'early' or r.start_time<h.shift_from or r.end_time>h.shift_from+interval '9 hours'))
       then raise exception 'teacher_away';end if;
   insert into academy_private.staff(course_id,member_id) values(cid,teacher.member_id) on conflict do nothing;
  end if;
  update academy_private.lessons set subject=topic where event_id=r.id;
  update operations_private.schedule set staff_ids=array_remove(array[who],null),
   title=r.title||' · '||r.seq||'회 '||topic,revision=revision+1,updated_at=now() where id=r.id;
  insert into operations_private.history(target_id,kind,actor_id,action,after_data)
   values(r.id,'schedule',actor,'academy_term',jsonb_build_object('seq',r.seq,'subject',topic,'staff',who));
  changed:=changed+1;
 end loop;
 if changed=0 then raise exception 'nothing_to_fill';end if;
 update academy_private.terms set revision=revision+1 where course_id=cid;
 return jsonb_build_object('course_id',cid,'count',changed);
end $$;
revoke all on function academy_private.fill_slots(jsonb) from public,anon,authenticated,service_role;

-- 기존 배포 함수의 해당 조건만 변경한다. 예상과 다른 버전은 적용하지 않는다.
do $patch$
declare step record; src text; target regprocedure;
begin
 for step in select * from (values
 ('academy_private.build_term(jsonb, uuid, boolean)', $a$subject:=trim(slots->idx->>'subject');$a$,
  $b$subject:=coalesce(nullif(trim(slots->idx->>'subject'),''),case when kind='regular' then (academy_private.regular_subjects())[idx+1] else '과목 미정' end);$b$),
 ('academy_private.build_term(jsonb, uuid, boolean)', $a$id=(slots->idx->>'staff')::uuid;$a$,
  $b$id=nullif(slots->idx->>'staff','')::uuid;$b$),
 ('academy_private.build_term(jsonb, uuid, boolean)', $a$if teacher.id is null or coalesce(length(subject),0)$a$,
  $b$if (teacher.id is null and nullif(slots->idx->>'staff','') is not null) or coalesce(length(subject),0)$b$),
 ('academy_private.build_term(jsonb, uuid, boolean)', $a$teacher.name||conflict_note$a$,
  $b$coalesce(teacher.name,'미배정')||conflict_note$b$),
 ('academy_private.build_term(jsonb, uuid, boolean)', $a$tm+span,array[teacher.id]$a$,
  $b$tm+span,array_remove(array[teacher.id],null)$b$),
 ('academy_private.build_term(jsonb, uuid, boolean)', $a$insert into academy_private.staff(course_id,member_id) values(cid,teacher.member_id) on conflict do nothing;$a$,
  $b$if teacher.id is not null then insert into academy_private.staff(course_id,member_id) values(cid,teacher.member_id) on conflict do nothing;end if;$b$),
 ('academy_private.term_view(uuid)', $a$join operations_private.staff s on s.id=e.staff_ids[1]$a$,
  $b$left join operations_private.staff s on s.id=e.staff_ids[1]$b$),
 ('academy_private.term_view(uuid)', $a$'teacher',s.name$a$,
  $b$'teacher',coalesce(s.name,'미배정')$b$),
 ('academy_private.protect_lesson()', $a$or new.title<>old.title or$a$,
  $b$or (new.title<>old.title and not (monc_access.allowed('plan_class') is true and exists(
    select 1 from academy_private.lessons l join academy_private.courses c on c.id=l.course_id
    where l.event_id=old.id and new.title=c.title||' · '||l.seq||'회 '||l.subject))) or$b$),
 ('operations_private.guard_calendar_write()', $a$if tg_op='INSERT' then$a$,
  $b$-- 미배정 수업의 과목·강사 보완만 허용한다. 기존 담당자 변경이나 일정 이동은 기존 제한을 따른다.
    if tg_op='UPDATE' and monc_access.allowed('plan_class') is true and old.category='수업'
      and (old.staff_ids=new.staff_ids or cardinality(old.staff_ids)=0)
      and (old.title<>new.title or old.staff_ids<>new.staff_ids)
      and (to_jsonb(old)-array['title','staff_ids','updated_at','revision'])=(to_jsonb(new)-array['title','staff_ids','updated_at','revision'])
      and exists(select 1 from academy_private.lessons l join academy_private.courses c on c.id=l.course_id
        where l.event_id=old.id and new.title=c.title||' · '||l.seq||'회 '||l.subject)
      then return new;end if;
    if tg_op='INSERT' then$b$),
 ('academy_private.regular_roster(uuid)', $a$course_id=cid and track='regular'$a$,
  $b$course_id=cid and track in ('regular','one3','one6')$b$),
 ('academy_private.class_roster(uuid, boolean)', $a$select regular and academy_private.manage_roster()$a$,
  $b$select (regular or exists(select 1 from academy_private.terms where course_id=cid and track in ('one3','one6'))) and academy_private.manage_roster()$b$),
 ('academy_private.regular_board(uuid, jsonb)', $a$else item end order by ord$a$,
  $b$when item->>'track' in ('one3','one6') then item||jsonb_build_object(
    'teach',academy_private.can_teach((item->>'course_id')::uuid),
    'task_total',(select count(*) from academy_private.tasks a where a.course_id=(item->>'course_id')::uuid),
    'tasks',(select count(*) from academy_private.daily_tasks d where d.course_id=(item->>'course_id')::uuid))
   else item end order by ord$b$),
 ('academy_private.add_prepaid(jsonb)', $a$last_day date;$a$,
  $b$last_day date; expiry date; individual boolean;$b$),
 ('academy_private.add_prepaid(jsonb)', $a$select t.starts,e.date into starts,last_day$a$,
  $b$select t.starts,e.date,t.valid_until,t.track in ('one3','one6') into starts,last_day,expiry,individual$b$),
 ('academy_private.add_prepaid(jsonb)', $a$l.seq=8$a$,
  $b$l.seq=t.sessions$b$),
 ('academy_private.add_prepaid(jsonb)', $a$t.track='regular'$a$,
  $b$t.track in ('regular','one3','one6')$b$),
 ('academy_private.add_prepaid(jsonb)', $a$response:=jsonb_build_object('count'$a$,
  $b$if individual then
  if expiry is null or expiry<last_day then raise exception 'invalid_term';end if;
  if jsonb_array_length(p->'students')<>1
    or exists(select 1 from academy_private.admissions a where a.course_id=cid and not a.closed and a.enrollment_id is null)
    or exists(select 1 from academy_private.enrollments e where e.course_id=cid and e.status<>'revoked')
    then raise exception 'private_full';end if;
 end if;
 response:=jsonb_build_object('count'$b$),
 ('academy_private.add_prepaid(jsonb)', $a$if duration is null or duration not in$a$,
  $b$if individual then duration:=null;elsif duration is null or duration not in$b$),
 ('academy_private.add_prepaid(jsonb)', $a$student_name,starts,(starts+make_interval(months=>duration))::date-1$a$,
  $b$student_name,starts,case when individual then expiry else (starts+make_interval(months=>duration))::date-1 end$b$),
 ('academy_private.intake_action(text, jsonb)', $a$if term.track in ('one3','one6') and exists(select 1 from academy_private.admissions where id<>x.id and course_id=c and not closed)$a$,
  $b$if term.track in ('one3','one6') and (exists(select 1 from academy_private.admissions where id<>x.id and course_id=c and not closed)
     or exists(select from academy_private.enrollments e where e.course_id=c and e.status<>'revoked'))$b$),
 ('academy_private.dispatch(text,jsonb)', $a$elsif p_action='term_prepaid' then$a$,
  $b$elsif p_action='term_fill' then return academy_private.fill_slots(p);
  elsif p_action='term_prepaid' then$b$) ) x(fn,prior,updated) loop
   target:=step.fn::regprocedure;
   src:=replace(pg_get_functiondef(target),chr(13),'');
   if length(src)-length(replace(src,step.prior,''))<>length(step.prior) then raise exception '편성 연결 대상 확인 % %',step.fn,step.prior;end if;
   execute replace(src,step.prior,step.updated);
 end loop;
end $patch$;
commit;
