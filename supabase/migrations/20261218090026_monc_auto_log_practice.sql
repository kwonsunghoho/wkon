-- 정규반 편성 확정과 로그북 제출 과제 배정을 한 트랜잭션으로 처리한다.
begin;
create function academy_private.book_practice_plan(rows_out jsonb,cid uuid,expected int) returns jsonb
language plpgsql set search_path='' as $$
declare guide academy_private.book_guides; l jsonb; w jsonb; k int; delta_day int; d date; tid uuid;
 n int:=0; selected int[]:='{}';
begin
 if cid is null then
  select * into guide from academy_private.book_guides order by revision desc limit 1;
 else
  if not monc_access.allowed('plan_class') or not exists (
    select 1 from academy_private.terms t join monc_access.active_staff s on t.planner=s.id
    where t.course_id=cid and t.track='regular' and s.member_id=auth.uid()
  ) then raise exception 'forbidden';end if;
  select g.* into guide from academy_private.book_editions b join academy_private.book_guides g using(revision)
   where b.course_id=cid;
  if expected is not null and expected<>coalesce(guide.revision,0) then raise exception 'book_preview_changed';end if;
 end if;
 if guide.revision is not null then
  for l in select value from jsonb_array_elements(rows_out) loop
   k:=(l->>'seq')::int;
   if k not between 1 and 7 then continue;end if;
   w:=guide.units->k;
   if w->>'kind'='' then continue;end if;
   if coalesce(w->>'kind','') not in ('text','audio','video') or coalesce(trim(w->>'task'),'')='' then raise exception 'invalid_guide';end if;
   selected:=array_append(selected,k);
   for delta_day in 1..6 loop
    d:=(l->>'day')::date+delta_day;
    if extract(isodow from d)>5 then continue;end if;
    if cid is not null then
     insert into academy_private.tasks(course_id,title,kind,prompt,due_at,created_by)
     values(cid,k||'회 · '||(l->>'subject')||' 연습',w->>'kind',trim(w->>'task'),
       (d+time '23:59:59.999999') at time zone 'Asia/Seoul',auth.uid()) returning id into tid;
     insert into academy_private.daily_tasks(task_id,course_id,seq,delta) values(tid,cid,k,delta_day);
    end if;
    n:=n+1;
   end loop;
  end loop;
 end if;
 return jsonb_build_object('revision',coalesce(guide.revision,0),'weeks',selected,'count',n);
end $$;
revoke all on function academy_private.book_practice_plan(jsonb,uuid,int) from public,anon,authenticated,service_role;

do $patch$
declare f text; prior text;
begin
 prior:=pg_get_functiondef('academy_private.build_term(jsonb,uuid,boolean)'::regprocedure);
 f:=replace(prior,$old$return jsonb_build_object('course_id',cid,'starts',first_day$old$,
  $new$return (case when kind='regular' and skip is null then
   jsonb_build_object('practice',academy_private.book_practice_plan(rows_out,case when saving then cid else null::uuid end,(p->>'book_revision')::int))
   else '{}'::jsonb end)||jsonb_build_object('course_id',cid,'starts',first_day$new$);
 if f=prior then raise exception '반 편성 경로 확인 필요';end if;
 execute f;
 prior:=pg_get_functiondef('academy_private.intake_action(text,jsonb)'::regprocedure);
 f:=replace(prior,$old$result:=jsonb_build_object('course_id',c);$old$,
  $new$result:=jsonb_build_object('course_id',c)||case when result?'practice' then jsonb_build_object('practice',result->'practice') else '{}'::jsonb end;$new$);
 if f=prior then raise exception '편성 응답 경로 확인 필요';end if;
 execute f;
 prior:=pg_get_functiondef('academy_private.regular_board(uuid,jsonb)'::regprocedure);
 f:=replace(prior,$old$'book_count',jsonb_array_length$old$,
 $new$'book_linked',exists(select 1 from academy_private.book_editions b where b.course_id=(item->>'course_id')::uuid),
    'book_count',jsonb_array_length$new$);
 if f=prior then raise exception '반 관리 경로 확인 필요';end if;
 execute f;
 prior:=pg_get_functiondef('academy_private.class_learning(uuid)'::regprocedure);
 f:=replace(prior,$old$'book_students',academy_private.book_students(cid)$old$,
 $new$'book_linked',exists(select 1 from academy_private.book_editions b where b.course_id=cid),
 'book_students',academy_private.book_students(cid)$new$);
 if f=prior then raise exception '강사 과제 경로 확인 필요';end if;
 execute f;
 -- 저장된 로그북이 연결된 반에는 과거 화면의 수동 일괄 배정을 허용하지 않는다.
 prior:=pg_get_functiondef('academy_private.assign_daily(jsonb)'::regprocedure);
 f:=replace(prior,$old$if exists(select 1 from academy_private.daily_tasks where course_id=cid)$old$,
  $new$if exists(select 1 from academy_private.book_editions where course_id=cid)
    or exists(select 1 from academy_private.daily_tasks where course_id=cid)$new$);
 if f=prior then raise exception '기존 과제 경로 확인 필요';end if;
 execute f;
end $patch$;
commit;
