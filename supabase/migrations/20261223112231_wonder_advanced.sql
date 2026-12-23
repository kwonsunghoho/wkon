-- 1기 반별 5~6주차. 개강 전에 등록하고 수강 기간에만 강의실을 연다.
begin;
set local lock_timeout='3s';

create table wonder_private.advanced_days(
 group_id uuid not null references wonder_private.groups,
 day_no smallint not null check(day_no between 1 and 10),
 planned_on date not null,
 task_id uuid not null unique references academy_private.tasks,
 source_task uuid unique references academy_private.tasks,
 primary key(group_id,day_no),unique(group_id,planned_on)
);
create table wonder_private.advanced_passes(
 app_id uuid primary key references wonder_private.applications on delete cascade,
 member_id uuid not null references public.members on delete cascade,
 group_id uuid not null references wonder_private.groups,
 opens_on date not null, ends_on date not null check(ends_on>=opens_on),
 enrollment_id uuid unique references public.online_enrollments,
 cancelled boolean not null default false
);
alter table wonder_private.advanced_days enable row level security;
alter table wonder_private.advanced_passes enable row level security;
revoke all on wonder_private.advanced_days,wonder_private.advanced_passes from public,anon,authenticated,service_role;
alter table public.online_enrollments add column wonder_free boolean not null default false;
alter table public.online_enrollments drop constraint online_enrollment_origin,
 add constraint online_enrollment_origin check(
 case when wonder_free then course_id='expression-advanced' and not admin_preview and not academy_free
   and payment_id is null and started_at is not null and expires_at is not null
 else (admin_preview and not academy_free and payment_id is null)
   or (academy_free and not admin_preview and payment_id is null)
   or (not admin_preview and not academy_free and payment_id is not null) end);

-- 수업용 사진은 JPEG로 축소해서 기존 비공개 저장소에 보관한다.
alter table academy_private.tasks drop constraint tasks_kind_check,
 add constraint tasks_kind_check check(kind in ('text','audio','video','image'));
update storage.buckets set allowed_mime_types=array_append(allowed_mime_types,'image/jpeg')
 where id='academy-media' and not ('image/jpeg'=any(allowed_mime_types));

-- 30개 자기소개 마감일을 기준으로 실제 수업일과 휴강 주를 확인한다.
do $plan$
declare g record; r record; n int; tid uuid; src uuid; k text;
 prompts text[]:=array['나를 기억하게 할 키워드 하나와 그 키워드가 드러나는 경험을 적어 주세요.',
 '첫 15초에 핵심이 들리도록 첫 문장을 쓰고, 평소 말투로 답변을 완성해 주세요.',
 '말을 시작할 때와 마칠 때 미소를 유지해 보세요. 오늘 1분 자기소개를 제출하면 함께 인정돼요.',
 '시선과 손동작에 유의해 답변해 보세요. 오늘 전신 답변 영상을 제출하면 함께 인정돼요.',
 '실제 촬영할 자리에 앉아 자세와 화각, 의상, 조명을 확인할 수 있는 사진 한 장을 올려 주세요.',
 '답변에서 숨을 쉴 곳을 정하고 발음을 또렷이 살려 녹음해 주세요.',
 '강조할 단어와 억양, 숨 쉴 곳을 표시한 원고 사진이나 화면 캡처 한 장을 올려 주세요.',
 '실전 헤어와 메이크업을 준비한 뒤 카메라를 바라보는 사진 한 장을 올려 주세요.',
 '실제 영상면접처럼 처음부터 끝까지 답변한 영상을 올려 주세요. 같은 반의 피드백을 다음 촬영에 반영해 보세요.',
 '모의촬영에서 보완한 점을 반영해 최종 영상 한 편을 올려 주세요.'];
begin
 if (select count(*) from public.online_lessons where course_id='expression-advanced' and published
    and ((position=1 and jsonb_array_length(chapters)>=6) or (position=2 and jsonb_array_length(chapters)>=4)))<>2
    then raise exception '영합각 심화 강의 구성 확인 필요'; end if;
 for g in select gr.*, (p.policy->>'training_start')::date first_day from wonder_private.groups gr
   join wonder_private.programs p on p.id=gr.program_id where p.slug='wonder-1' and gr.kind='class' for update of gr loop
   n:=0;
   for r in select t.id,t.due_at,(t.due_at at time zone 'Asia/Seoul')::date d
     from academy_private.tasks t where t.course_id=g.course_id and wonder_private.intro_task(t)
     order by t.due_at loop
     n:=n+1;
     if n<=20 then continue; end if;
     if n>30 or r.d between g.break_start and g.break_start+6 or extract(isodow from r.d)>5
        or (r.d-g.first_day-case when r.d>=g.break_start+7 then 7 else 0 end)/7<>(n-1)/5
       then raise exception '반별 휴강·주차 확인 필요'; end if;
     src:=null;
     if n=23 then src:=r.id;
     elsif n=24 then
       select t.id into strict src from academy_private.tasks t where t.course_id=g.course_id
         and wonder_private.fullbody_task(t) and (t.due_at at time zone 'Asia/Seoul')::date=r.d;
     end if;
     k:=case when n in (25,27,28) then 'image' when n=26 then 'audio' when n>=29 then 'video' else 'text' end;
     insert into academy_private.tasks(course_id,title,prompt,kind,due_at)
       values(g.course_id,'영합각 심화 DAY '||(n-20),prompts[n-20],k,r.due_at) returning id into tid;
     insert into wonder_private.advanced_days values(g.id,n-20,r.d,tid,src);
     insert into wonder_private.mission_slots(group_id,series,planned_on,task_id,single_edit)
       values(g.id,tid,r.d,tid,true);
   end loop;
   if n<>30 then raise exception '자기소개 30회 편성 확인 필요'; end if;
 end loop;
 if (select count(*) from wonder_private.advanced_days)<>30 then raise exception '1기 세 반 편성 확인 필요'; end if;
end $plan$;

-- 등록·반 이동·수강 취소를 반영한다. 다른 경로의 구매/무료 수강권은 수정하지 않는다.
create function wonder_private.sync_advanced(target uuid default null) returns void
language plpgsql set search_path='' as $$
declare pass wonder_private.advanced_passes; eid uuid; today date:=(now() at time zone 'Asia/Seoul')::date;
begin
 perform pg_advisory_xact_lock(hashtextextended('wonder-1:advanced-pass',0));
 insert into wonder_private.advanced_passes(app_id,member_id,group_id,opens_on,ends_on,cancelled)
 select a.id,a.member_id,g.id,greatest(d.first_day,e.starts_on),least(d.last_day,e.ends_on),
    (a.final_result is distinct from 'passed' or a.reply is not distinct from 'declined' or e.status<>'active'
       or a.completed_at is not null or m.agreed_at is null)
 from wonder_private.applications a join wonder_private.groups g on g.id=a.class_id and g.program_id=a.program_id
 join public.members m on m.id=a.member_id
 join academy_private.enrollments e on e.id=a.enrollment_id and e.course_id=g.course_id and e.member_id=a.member_id
 join (select group_id,min(planned_on) first_day,max(planned_on) last_day from wonder_private.advanced_days group by group_id) d on d.group_id=g.id
 where (target is null or a.id=target) and e.starts_on<=d.last_day and e.ends_on>=d.first_day
 on conflict(app_id) do update set group_id=excluded.group_id,opens_on=excluded.opens_on,ends_on=excluded.ends_on,cancelled=excluded.cancelled
 where (advanced_passes.group_id,advanced_passes.opens_on,advanced_passes.ends_on,advanced_passes.cancelled)
   is distinct from (excluded.group_id,excluded.opens_on,excluded.ends_on,excluded.cancelled);
 update wonder_private.advanced_passes p set cancelled=true
 where (target is null or p.app_id=target) and not p.cancelled and not exists(
   select 1 from wonder_private.applications a join wonder_private.groups g on g.id=a.class_id and g.program_id=a.program_id
    join academy_private.enrollments e on e.id=a.enrollment_id and e.course_id=g.course_id and e.member_id=a.member_id
    where a.id=p.app_id and a.member_id=p.member_id and a.class_id=p.group_id and e.status='active'
      and e.starts_on<=p.ends_on and e.ends_on>=p.opens_on);
 for pass in select * from wonder_private.advanced_passes where (target is null or app_id=target) for update loop
   if pass.cancelled or today<pass.opens_on then
     update public.online_enrollments set revoked_at=now() where id=pass.enrollment_id and wonder_free and revoked_at is null;
   elsif today<=pass.ends_on then
     eid:=pass.enrollment_id;
     if eid is null then
       insert into public.online_enrollments(member_id,course_id,access_days,started_at,expires_at,wonder_free)
        values(pass.member_id,'expression-advanced',pass.ends_on-pass.opens_on+1,
          pass.opens_on::timestamp at time zone 'Asia/Seoul',(pass.ends_on+1)::timestamp at time zone 'Asia/Seoul',true)
        returning id into eid;
       update wonder_private.advanced_passes set enrollment_id=eid where app_id=pass.app_id;
     else
       update public.online_enrollments set revoked_at=null,access_days=pass.ends_on-pass.opens_on+1,
         started_at=pass.opens_on::timestamp at time zone 'Asia/Seoul',expires_at=(pass.ends_on+1)::timestamp at time zone 'Asia/Seoul'
       where id=eid and wonder_free and (revoked_at is not null or (started_at at time zone 'Asia/Seoul')::date<>pass.opens_on
          or (expires_at at time zone 'Asia/Seoul')::date<>pass.ends_on+1);
     end if;
   end if;
 end loop;
end $$;
create function wonder_private.follow_advanced() returns trigger language plpgsql security definer set search_path='' as $$
declare aid uuid;
begin
 if tg_table_name='applications' then
   if exists(select 1 from wonder_private.advanced_days where group_id=new.class_id)
     or exists(select 1 from wonder_private.advanced_passes where app_id=new.id) then
     perform wonder_private.sync_advanced(new.id);
   end if;
 else
   for aid in select id from wonder_private.applications where enrollment_id=new.id and class_id in
     (select group_id from wonder_private.advanced_days) loop perform wonder_private.sync_advanced(aid); end loop;
 end if;
 return new;
end $$;
create trigger wonder_advanced_app after insert or update of class_id,enrollment_id,final_result,reply,completed_at
 on wonder_private.applications for each row execute function wonder_private.follow_advanced();
create trigger wonder_advanced_student after update of status,starts_on,ends_on on academy_private.enrollments
 for each row when (old.status is distinct from new.status or old.starts_on is distinct from new.starts_on or old.ends_on is distinct from new.ends_on)
 execute function wonder_private.follow_advanced();
select wonder_private.sync_advanced();
select cron.schedule('wonder-advanced-daily','0 15 * * *','select wonder_private.sync_advanced()');

-- 제출 파일을 복제하지 않고 같은 수강 기록의 지정 영상 한 건으로만 자동 인정한다.
create function wonder_private.credit_advanced() returns trigger language plpgsql set search_path='' as $$
declare src academy_private.work; dst uuid; tid uuid;
begin
 if new.media_id is null then return new; end if;
 select * into src from academy_private.work where id=new.work_id;
 select task_id into tid from wonder_private.advanced_days where source_task=src.task_id;
 if tid is null then return new; end if;
 insert into academy_private.work(task_id,enrollment_id,state) values(tid,src.enrollment_id,'submitted')
   on conflict(task_id,enrollment_id) do update set state='submitted',draft='' returning id into dst;
 insert into academy_private.versions(work_id,number,body,request_id,submitted_at,late)
   select dst,1,'오늘의 영상 제출로 함께 인정됐어요.',gen_random_uuid(),new.submitted_at,new.submitted_at>t.due_at
   from academy_private.tasks t where t.id=tid on conflict(work_id,number) do nothing;
 return new;
end $$;
create trigger wonder_credit_advanced after insert on academy_private.versions
 for each row when (new.media_id is not null) execute function wonder_private.credit_advanced();

create function wonder_private.advanced_detail(t academy_private.tasks,en uuid) returns jsonb
language plpgsql set search_path='' as $$
declare d wonder_private.advanced_days; aid uuid; eid uuid; lesson uuid; chapter jsonb;
begin
 select * into d from wonder_private.advanced_days where task_id=t.id;
 if not found then return '{}'::jsonb; end if;
 select a.id into aid from wonder_private.applications a where a.enrollment_id=en and a.member_id=auth.uid() and a.class_id=d.group_id;
 if aid is null then return '{}'::jsonb; end if;
 select enrollment_id into eid from wonder_private.advanced_passes where app_id=aid and not cancelled
    and (now() at time zone 'Asia/Seoul')::date between opens_on and ends_on;
 if eid is null and (now() at time zone 'Asia/Seoul')::date between
    (select opens_on from wonder_private.advanced_passes where app_id=aid) and
    (select ends_on from wonder_private.advanced_passes where app_id=aid) then
   perform wonder_private.sync_advanced(aid);
   select enrollment_id into eid from wonder_private.advanced_passes where app_id=aid and not cancelled;
 end if;
 select l.id,c into lesson,chapter from public.online_lessons l cross join lateral jsonb_array_elements(l.chapters) c
   where l.course_id='expression-advanced' and l.published and l.position=case when d.day_no<=5 then 1 else 2 end
    and (c->>'title' like d.day_no||'일차%' or (d.day_no>=9 and c->>'title' ~ '^9[^0-9]+10일차'))
    order by l.position limit 1;
 return jsonb_build_object('advanced',jsonb_build_object('day',d.day_no,'source',d.source_task,'app',aid,
   'enrollment',eid,'lesson',lesson,'at',chapter->'seconds','topic',split_part(chapter->>'title',' · ',2)));
end $$;

-- 실전 영상 두 번은 전신 답변과 같은 압축·반 피드·시점 댓글 경로를 사용한다.
create or replace function wonder_private.fullbody_task(t academy_private.tasks)
returns boolean language sql stable set search_path='' as $$
 select t.kind='video' and coalesce(t.prompt,'') not like '[%각 DAY %'
   and ((regexp_replace(t.title,'[[:space:]]','','g')='전신답변영상'
    and exists(select 1 from wonder_private.groups g where g.kind='class' and g.course_id=t.course_id))
   or exists(select 1 from wonder_private.advanced_days where task_id=t.id and day_no in (9,10)))
$$;

-- 기존 함수의 수강 권한, 마감, 재시도, 사진 외 파일 검증은 유지한다.
do $patch$
declare r record; f text;
begin
 for r in select * from (values
 ('academy_private.dispatch(text,jsonb)', 'not wonder_private.peer_video_task(a)',
   'not wonder_private.peer_video_task(a) and not exists(select 1 from wonder_private.advanced_days ad where ad.task_id=a.id)'),
 ('academy_private.dispatch(text,jsonb)', 'and wonder_private.peer_video_task(t) then',
   'and (wonder_private.peer_video_task(t) or exists(select 1 from wonder_private.advanced_days ad where ad.task_id=t.id)) then'),
 ('public.oc_feedback_eligible(uuid,uuid)', 'where e.id=p_enrollment', 'where not e.wonder_free and e.id=p_enrollment'),
 ('academy_private.dispatch(text,jsonb)', $a$'task',to_jsonb(t)||case when t.kind='video'$a$,
  $b$'task',to_jsonb(t)||wonder_private.advanced_detail(t,e.id)||case when t.kind='video'$b$),
 ('academy_private.dispatch(text,jsonb)', $a$if t.kind not in ('video','audio')$a$,
  $b$if (t.kind='image' and (p->>'mime' is distinct from 'image/jpeg' or not exists(
     select 1 from wonder_private.advanced_days where task_id=t.id))) or t.kind not in ('video','audio','image')$b$),
 ('academy_private.dispatch(text,jsonb)', $a$split_part(o.metadata->>'mimetype','/',1)=t.kind$a$,
  $b$split_part(o.metadata->>'mimetype','/',1)=t.kind and (t.kind<>'image' or o.metadata->>'mimetype'='image/jpeg')$b$),
 ('academy_private.dispatch(text,jsonb)', $a$if t.kind='text'$a$,
  $b$if exists(select 1 from wonder_private.advanced_days where task_id=t.id and source_task is not null)
    then raise exception '오늘의 지정 영상 과제에서 제출해 주세요.'; end if;
    if t.kind='text'$b$),
 ('wonder_private.daily_feed(text,jsonb)', $a$elsif p_action='share' then$a$,
  $b$elsif p_action='share' then
   if exists(select 1 from wonder_private.advanced_days where task_id=(p->>'task')::uuid and day_no in (3,4,5,7,8))
     then raise exception '공유 대상이 아닙니다.'; end if;$b$),
 ('wonder_private.daily_feed(text,jsonb)', $a$'available',t.kind='text' or (m.status='ready' and m.expires_at>now())$a$,
  $b$'available',not exists(select 1 from wonder_private.advanced_days where task_id=t.id and day_no in (3,4,5,7,8))
    and (t.kind='text' or (m.status='ready' and m.expires_at>now()))$b$),
 ('wonder_private.week_plan(text,jsonb)', $a$t.due_at,case when t.due_at<=clock_timestamp()$a$,
  $b$t.due_at,case when exists(select 1 from wonder_private.advanced_days where task_id=t.id or source_task=t.id)
    then '영합각 심화 연결' when t.due_at<=clock_timestamp()$b$)
 ) x(sig,k,v) loop
   f:=pg_get_functiondef(r.sig::regprocedure);
   if cardinality(string_to_array(f,r.k))<>(case when r.k='and wonder_private.peer_video_task(t) then' then 3 else 2 end) then raise exception '심화 경로 확인 필요 % %',r.sig,r.k; end if;
   execute replace(f,r.k,r.v);
 end loop;
end $patch$;
revoke all on function wonder_private.credit_advanced(),wonder_private.advanced_detail(academy_private.tasks,uuid),
 wonder_private.sync_advanced(uuid),wonder_private.follow_advanced() from public,anon,authenticated,service_role;
commit;
