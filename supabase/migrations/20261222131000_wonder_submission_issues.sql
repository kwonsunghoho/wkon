begin;
set local lock_timeout='3s';
-- 진단 기록에는 과제 본문·파일명·URL·오류 원문을 넣지 않는다.
create table wonder_private.submission_issues (
 id uuid primary key default gen_random_uuid(),
 app_id uuid not null references wonder_private.applications on delete cascade,
 task_id uuid references academy_private.tasks on delete cascade,
 week int, source text not null, stage text not null, reason text not null,
 device text, pct int, client_id uuid, client_at timestamptz,
 received timestamptz not null default clock_timestamp(), deadline timestamptz,
 verified boolean not null default false,
 check ((task_id is null)<>(week is null)), unique(app_id,client_id)
);
alter table wonder_private.submission_issues enable row level security;
revoke all on wonder_private.submission_issues from public,anon,authenticated,service_role;
create index submission_issue_app on wonder_private.submission_issues(app_id,received desc);
create index submission_issue_age on wonder_private.submission_issues(received);

-- 실제 제출 여부는 학생 기기에서 보낸 성공 신호 대신 원래의 제출 기록으로 계산한다.
create function wonder_private.issue_list(pid uuid) returns jsonb
language sql stable set search_path='' as $$
 with scoped as materialized (
   select a.id,a as student,g as program,coalesce(nullif(a.draft->>'name',''),m.name) as student_name,gr.name as class_name
   from wonder_private.applications a join wonder_private.groups gr on gr.id=a.class_id
   join wonder_private.programs g on g.id=a.program_id join public.members m on m.id=a.member_id
   where g.id=pid and (public.is_admin() or wonder_private.teaches(a.class_id,auth.uid()))
   and exists(select 1 from wonder_private.submission_issues i where i.app_id=a.id and i.received>now()-interval '90 days')
 ), daily as materialized (
   select a.id student_id,t.id task_id,t.title,t.submitted_at,t.due_at,t.status
   from scoped a cross join lateral wonder_private.mission_progress(a.student,a.program) t
 )
 select coalesce(jsonb_agg(jsonb_build_object(
   'id',i.id,'app',a.id,'student',a.student_name,'group',a.class_name,'source',i.source,
   'target',coalesce(i.task_id::text,i.week::text),'title',case when i.week is null then coalesce(d.title,'데일리 과제') else i.week||'주차 주간 미션' end,
   'stage',i.stage,'reason',i.reason,'device',i.device,'pct',i.pct,'received',i.received,
   'client_at',i.client_at,'verified',i.verified,
   'due',coalesce(d.due_at,win.due_at,i.deadline),'submitted',coalesce(d.submitted_at,w.report_at),
   'excused',coalesce(d.status='excused',w.exception_note is not null)
 ) order by i.received desc),'[]'::jsonb)
 from scoped a join wonder_private.submission_issues i on i.app_id=a.id
 left join daily d on d.student_id=i.app_id and d.task_id=i.task_id
 left join wonder_private.weeks w on w.app_id=i.app_id and w.week=i.week
 left join lateral wonder_private.weekly_window((a.student).class_id,i.week,((a.program).policy->>'weeks')::int) win on i.week is not null
 where i.received>now()-interval '90 days'
$$;
revoke all on function wonder_private.issue_list(uuid) from public,anon,authenticated,service_role;

create function wonder_private.submission(act text,p jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare
 u uuid:=wonder_private.user_id(); a wonder_private.applications; g wonder_private.programs;
 src text:=p->>'source'; payload jsonb:=p->'payload'; dev text:=p->>'device';
 tid uuid; n int; due timestamptz;
 started timestamptz:=statement_timestamp(); result jsonb; reason text;
begin
 if act='scope' then
   return jsonb_build_object('enabled',exists(
     select 1 from wonder_private.applications x join wonder_private.programs pr on pr.id=x.program_id
     where x.member_id=u and x.enrollment_id is not null and x.class_id is not null and pr.slug='wonder-1'
   ));
 end if;
 if act='list' then
   if public.is_admin() is not true and not exists(select 1 from wonder_private.groups gr where gr.program_id=(p->>'program')::uuid and wonder_private.teaches(gr.id,u)) then
     raise exception '담당 권한이 필요합니다.' using errcode='42501';
   end if;
   return wonder_private.issue_list((p->>'program')::uuid);
 end if;
 if act is null or act not in ('submit','log') or src is null or src not in ('daily','weekly','challenge') then raise exception '잘못된 요청'; end if;
 if dev is null or dev !~ '^(ios|android|windows|mac|other)-(safari|chrome|edge|firefox|inapp|other)$' then dev:=null; end if;
 if src='weekly' then
   n:=(p->>'week')::int;
   select * into a from wonder_private.applications where member_id=u and id=(p->>'app')::uuid;
   if act='submit' and (payload->>'app' is distinct from a.id::text or (payload->>'week')::int is distinct from n) then raise exception '주차 확인 필요'; end if;
 elsif src='daily' then
   select x.* into a from wonder_private.applications x join academy_private.work w on w.enrollment_id=x.enrollment_id
    join academy_private.enrollments e on e.id=w.enrollment_id and e.member_id=u
    where x.member_id=u and w.id=(p->>'work')::uuid;
   select task_id into tid from academy_private.work where id=(p->>'work')::uuid and enrollment_id=a.enrollment_id;
   if act='submit' and payload->>'work_id' is distinct from p->>'work' then raise exception '과제 확인 필요'; end if;
 else
   select x.* into a from wonder_private.applications x join wonder_private.programs pr on pr.id=x.program_id
     where x.member_id=u and x.enrollment_id is not null and pr.slug='wonder-1';
   select s.task_id into tid from wonder_private.mission_slots s
     where s.group_id=a.class_id and wonder_private.challenge_link(s.task_id,u)->>'mission'=p->>'mission';
   if act='submit' and payload->>'id' is distinct from p->>'mission' then raise exception '미션 확인 필요'; end if;
 end if;
 select * into g from wonder_private.programs where id=a.program_id;
 if a.id is null or a.enrollment_id is null or a.class_id is null or g.slug is distinct from 'wonder-1' then return '{"skip":true}'; end if;
 if src='weekly' then
   select due_at into due from wonder_private.weekly_window(a.class_id,n,(g.policy->>'weeks')::int);
 else
   select t.due_at into due from academy_private.tasks t join academy_private.enrollments e on e.id=a.enrollment_id
    where t.id=tid and t.course_id=e.course_id and (t.due_at at time zone 'Asia/Seoul')::date between e.starts_on and e.ends_on;
 end if;
 if due is null then return '{"skip":true}'; end if;
 if act='log' then
   if p->>'stage' in ('file','prepare','upload','finish','draft','submit') and p->>'reason' in
     ('offline','network','timeout','session','permission','format','size','empty','conflict','invalid','server','rate','unknown','interrupted','storage','sdk','incomplete')
     and p->>'id' is not null and (select count(*) from wonder_private.submission_issues where app_id=a.id and received>now()-interval '1 hour' and not verified)<100 then
     insert into wonder_private.submission_issues(app_id,task_id,week,source,stage,reason,device,pct,client_id,client_at,deadline)
       values(a.id,tid,n,src,p->>'stage',p->>'reason',dev,case when (p->>'pct')::int between 0 and 100 then (p->>'pct')::int end,
       (p->>'id')::uuid,case when (p->>'at')::timestamptz between now()-interval '7 days' and now()+interval '5 minutes' then (p->>'at')::timestamptz end,due)
       on conflict(app_id,client_id) do nothing;
   end if;
   delete from wonder_private.submission_issues where received<now()-interval '90 days';
   return '{"logged":true}';
 end if;
 -- 제출은 기존 함수가 검증한다. 브라우저가 장애 코드나 시각을 보내도 서버 확인으로 분류하지 않는다.
 begin
   if src='weekly' then result:=public.wonder_api('report',payload);
   elsif src='daily' then result:=public.academy_api('submit',payload);
   else result:=public.challenge_room('submit',payload); end if;
 exception when deadlock_detected or lock_not_available or disk_full or out_of_memory or io_error or internal_error then
   reason:=sqlstate;
   insert into wonder_private.submission_issues(app_id,task_id,week,source,stage,reason,device,received,deadline,verified)
     values(a.id,tid,n,src,'submit',reason,dev,started,due,true);
   return '{"failed":true}';
 end;

 return jsonb_build_object('saved',true,'result',result);
end $$;
create function public.wonder_submission(act text,p jsonb) returns jsonb
language sql security invoker set search_path='' as $$select wonder_private.submission(act,p)$$;
revoke all on function wonder_private.submission(text,jsonb),public.wonder_submission(text,jsonb) from public,anon,authenticated,service_role;
grant execute on function wonder_private.submission(text,jsonb),public.wonder_submission(text,jsonb) to authenticated;
commit;
