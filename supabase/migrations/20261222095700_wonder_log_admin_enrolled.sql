-- 일반 등록의 결제 조건은 그대로 두고, 명시적으로 관리자가 확정한 동일 반·수강 기록만 추가한다.
begin;
set local lock_timeout='3s';
create or replace view wonder_private.log_members with (security_invoker=true) as
 select a.id app,a.program_id program,a.class_id grp,a.member_id student,e.display_name student_name,
 g.name class_name,p.name program_name,e.id enrollment,
 (e.status='active' and (e.ends_on is null or (now() at time zone 'Asia/Seoul')::date<=e.ends_on)) editable,
 (p.slug='wonder-attendance-verification') pilot
 from wonder_private.applications a
 left join wonder_private.log_pilot scope on scope.app=a.id and scope.grp=a.class_id and scope.student=a.member_id
 join wonder_private.groups g on g.id=a.class_id and g.program_id=a.program_id and g.kind='class'
 join wonder_private.programs p on p.id=a.program_id
 join academy_private.enrollments e on e.id=a.enrollment_id and e.member_id=a.member_id and e.course_id=g.course_id
 where ((p.slug='wonder-attendance-verification' and scope.app is not null) or
  (p.slug='wonder-1' and g.id in (select group_id from wonder_private.log_classes)
    and a.final_result='passed' and (
      (a.final_at<=now() and a.reply='accepted' and a.tuition_pay='confirmed')
      or (a.reply is distinct from 'declined' and a.tuition_pay in ('pending','confirmed') and exists(
        select 1 from wonder_private.events ev
        where ev.action='admin_confirm_class' and ev.app_id=a.id and ev.program_id=a.program_id
          and ev.detail->>'source'='owner_requested_planned_roster'
          and ev.detail->>'group'=a.class_id::text and ev.detail->>'enrollment'=e.id::text
      ))
    )))
 and e.status in ('active','completed') and exists(select 1 from wonder_private.log_template t where t.program=p.id);
revoke all on wonder_private.log_members from public,anon,authenticated;
commit;
