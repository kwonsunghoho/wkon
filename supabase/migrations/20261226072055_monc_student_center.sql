-- 수업별 열람 범위 안에서만 집계한다. 반 미배정 명단은 등록 담당자에게만 반환한다.
begin;
create function academy_private.student_center() returns jsonb
language plpgsql stable set search_path='' as $$
declare
 today date:=(now() at time zone 'Asia/Seoul')::date;
 reg boolean:=academy_private.manage_roster() is true;
 teaching boolean:=monc_access.allowed('teach') is true;
begin
 if not (reg or teaching) then raise exception 'forbidden' using errcode='42501';end if;
 return (
 with available as materialized (
   select e.id,e.member_id,e.course_id,e.display_name,e.starts_on,e.ends_on,c.title,t.track,
     teaching and monc_access.can_review(e.course_id,e.id) as reviewable,
     teaching and t.track='regular' and academy_private.can_open_book(e.course_id,e.id) as book
   from academy_private.enrollments e
   join academy_private.courses c on c.id=e.course_id
   join public.members m on m.id=e.member_id and m.archived_at is null and m.agreed_at is not null
   left join academy_private.terms t on t.course_id=e.course_id
   where e.status='active' and e.ends_on>=today and not monc_access.wonder(e.course_id)
    and not exists(select 1 from academy_private.course_list_removed r where r.course_id=e.course_id)
 ), visible as materialized (
   select * from available where reviewable or book or (reg and track='regular')
 ), tasks as (
   select e.id,a.id task,a.title,a.due_at,w.state,v.submitted_at,v.late,recent.last_at
   from visible e join academy_private.tasks a on e.reviewable and a.course_id=e.course_id
    and (a.due_at at time zone 'Asia/Seoul')::date between e.starts_on and e.ends_on
   left join academy_private.work w on w.enrollment_id=e.id and w.task_id=a.id
   left join lateral (select s.submitted_at,s.late from academy_private.versions s
     where s.work_id=w.id order by s.number limit 1) v on true
   left join lateral (select max(s.submitted_at) last_at from academy_private.versions s where s.work_id=w.id) recent on true
 ), stats as (
   select id,
    count(*) filter(where due_at<now()) total,
    count(*) filter(where due_at<now() and submitted_at is not null) sent,
    count(*) filter(where due_at<now() and late) late,
    max(last_at) last_sent,
    jsonb_agg(jsonb_build_object('task',task,'title',title,'at',last_at) order by last_at,task)
     filter(where state='submitted') pending,
    jsonb_agg(jsonb_build_object('title',title,'due',due_at) order by due_at desc,task)
     filter(where due_at<now() and submitted_at is null) missing
   from tasks group by id
 ), activity as (
   select l.enrollment_id id,max(l.saved_at) touched
   from academy_private.log_pages l join visible e on e.id=l.enrollment_id and e.book
   where not l.teacher group by l.enrollment_id
 ), names as (
   select distinct on(member_id) member_id,display_name from visible order by member_id,starts_on desc,id
 ), roster as (
   select n.member_id,n.display_name,jsonb_agg(jsonb_build_object(
    'id',e.id,'course',e.course_id,'title',e.title,'starts',e.starts_on,'ends',e.ends_on,
    'book',coalesce(e.book,false),'archive',e.reviewable and e.track is not null,
    'total',coalesce(s.total,0),'sent',coalesce(s.sent,0),'late',coalesce(s.late,0),
    'last',greatest(s.last_sent,l.touched),'pending',coalesce(s.pending,'[]'::jsonb),'missing',coalesce(s.missing,'[]'::jsonb)
   ) order by e.starts_on desc,e.id) classes
   from names n join visible e using(member_id) left join stats s on s.id=e.id left join activity l on l.id=e.id
   group by n.member_id,n.display_name
 ), approved as materialized (
    select distinct on(id) id,name,tail,valid_until from academy_private.current_students() where reg order by id,valid_until desc
 )
 select jsonb_build_object('today',today,'register',reg,
  'students',coalesce((select jsonb_agg(jsonb_build_object('name',r.display_name,'classes',r.classes,'tail',a.tail)
     order by r.display_name,r.member_id) from roster r left join approved a on a.id=r.member_id),'[]'),
  'unplaced',coalesce((select jsonb_agg(jsonb_build_object('member',a.id,'name',a.name,'tail',a.tail,'until',a.valid_until)
    order by a.name,a.id) from approved a where not exists(select 1 from available e where e.member_id=a.id)),'[]'))
 );
end $$;
revoke all on function academy_private.student_center() from public,anon,authenticated,service_role;
do $patch$
declare f text:=pg_get_functiondef('academy_private.dispatch(text,jsonb)'::regprocedure);
 anchor text:='elsif p_action in (''term_board'',';
begin
 if strpos(f,anchor)=0 then raise exception '학생 관리 진입점 확인 필요';end if;
 execute replace(f,anchor,$a$elsif p_action='student_center' then
    return academy_private.student_center();
  $a$||anchor);
end $patch$;
commit;
