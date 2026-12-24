-- 제출 이력은 확정할 때만 생성한다. 기존 제출본과 반 피드 댓글은 변경하지 않는다.
begin;
set local lock_timeout='3s';

create table wonder_private.video_stages(
  work_id uuid primary key references academy_private.work(id) on delete cascade,
  media_id uuid not null unique references academy_private.media(id) on delete cascade,
  saved_at timestamptz not null default now()
);
create table wonder_private.video_reopens(
  version_id uuid primary key, work_id uuid not null, actor uuid not null, reopened_at timestamptz not null default now()
);
alter table wonder_private.video_stages enable row level security;
alter table wonder_private.video_reopens enable row level security;
revoke all on wonder_private.video_stages,wonder_private.video_reopens from public,anon,authenticated,service_role;

create function wonder_private.video_practice(en uuid) returns boolean
language sql stable set search_path='' as $$
 select public.is_admin() and exists(
   select 1 from wonder_private.feed_active a join wonder_private.applications x on x.id=a.app_id
   join wonder_private.programs pg on pg.id=x.program_id
   where a.enrollment_id=en and a.member_id=auth.uid() and pg.slug='wonder-qa-missions')
$$;
revoke all on function wonder_private.video_practice(uuid) from public,anon,authenticated,service_role;

create or replace function wonder_private.withdraw_daily_video(w academy_private.work,t academy_private.tasks,p jsonb)
returns jsonb language plpgsql set search_path='' as $$
declare
  u uuid:=auth.uid();
  v academy_private.versions;
  paired academy_private.work;
  board uuid;
  owner_id_ uuid;
  testing boolean;
  reopening boolean;
begin
  select a.member_id,pg.slug='wonder-qa-missions' into owner_id_,testing
    from wonder_private.feed_active a join wonder_private.applications x on x.id=a.app_id
    join wonder_private.programs pg on pg.id=x.program_id
    where a.enrollment_id=w.enrollment_id and a.course_id=t.course_id;
  reopening:=owner_id_<>u;
  if u is null or owner_id_ is null or public.is_admin() is not true
     or testing is distinct from (not reopening)
     or w.state<>'submitted' or t.id<>w.task_id or wonder_private.peer_video_task(t) is not true
    then raise exception 'read_only' using errcode='42501'; end if;

  -- 열어 둔 다른 탭의 삭제 요청이 새로 제출한 영상을 지우지 못하게 한다.
  select * into v from academy_private.versions where work_id=w.id order by number desc limit 1 for update;
  if not found or v.id is distinct from (p->>'version_id')::uuid
      or w.revision is distinct from (p->>'revision')::integer
      or exists(select 1 from academy_private.versions where work_id=w.id and id<>v.id)
      or exists(select 1 from academy_private.reviews where version_id=v.id)
    then raise exception 'new_version' using errcode='40001'; end if;

  -- 실제 반은 원본을 보존해 본인의 임시 영상으로 되돌린다. 관리자 테스트반만 파일까지 삭제한다.
  perform 1 from academy_private.media m
    where m.id=v.media_id and m.work_id=w.id and m.owner_id=owner_id_ and m.scope='academy'
      and m.status='ready' and m.expires_at>now() and m.mime like 'video/%'
      and not exists(select 1 from academy_private.versions other where other.media_id=m.id and other.id<>v.id)
    for update;
  if not found then raise exception 'read_only' using errcode='42501'; end if;
  if reopening then
    insert into wonder_private.video_stages(work_id,media_id) values(w.id,v.media_id);
    insert into wonder_private.video_reopens(work_id,version_id,actor) values(w.id,v.id,u);
  else
    update academy_private.media set expires_at=now(),status='deleting' where id=v.media_id;
  end if;

  -- 자동 인정인 심화 과제만 취소한다. 원본 재제출 시 기존 인정 트리거가 다시 처리한다.
  select x.* into paired from academy_private.work x join wonder_private.advanced_days d on d.task_id=x.task_id
    where d.source_task=t.id and x.enrollment_id=w.enrollment_id for update of x;
  if found then
    delete from academy_private.versions a where a.work_id=paired.id and a.number=1
      and a.media_id is null and a.submitted_at=v.submitted_at
      and not exists(select 1 from academy_private.reviews r where r.version_id=a.id);
    if exists(select 1 from academy_private.versions a where a.work_id=paired.id)
      then raise exception 'new_version' using errcode='40001'; end if;
    update academy_private.work set state='draft',revision=revision+1,updated_at=now() where id=paired.id;
  end if;

  -- 같은 날 다른 미션은 유지한다. 삭제한 공유에 연결된 시점 댓글은 피드에서 제외된다.
  for board in select b.id from wonder_private.feed_posts b join wonder_private.feed_shares s on s.post_id=b.id
    where s.version_id=v.id and b.enrollment_id=w.enrollment_id order by b.id for update of b
  loop
    delete from wonder_private.feed_shares where post_id=board and version_id=v.id;
    update wonder_private.feed_posts set closed_at=now() where id=board and closed_at is null
      and not exists(select 1 from wonder_private.feed_shares where post_id=board);
  end loop;
  delete from academy_private.versions where id=v.id;
  update academy_private.work set state='draft',revision=revision+1,updated_at=now() where id=w.id;
  return jsonb_build_object('removed',not reopening,'reopened',reopening);
end $$;

-- 저장소 업로드를 완료해도 본인 전용 임시 목록에만 등록한다.
create function wonder_private.stage_video(act text,w academy_private.work,t academy_private.tasks,p jsonb)
returns jsonb language plpgsql set search_path='' as $$
declare
  u uuid:=auth.uid();
  mid uuid:=(p->>'media_id')::uuid;
  prior uuid;
begin
  if u is null or w.state<>'draft' or t.id<>w.task_id or wonder_private.peer_video_task(t) is not true
    or not exists(select 1 from academy_private.enrollments e where e.id=w.enrollment_id and e.member_id=u
      and e.status='active' and e.course_id=t.course_id)
    or exists(select 1 from academy_private.versions where work_id=w.id)
    then raise exception 'read_only' using errcode='42501'; end if;
  select s.media_id into prior from wonder_private.video_stages s join academy_private.media m on m.id=s.media_id
    where s.work_id=w.id and m.status='ready' and m.expires_at>now();
  if act='stage_video' and prior=mid then return jsonb_build_object('staged',true); end if;
  if w.revision is distinct from (p->>'revision')::integer
    then raise exception 'conflict' using errcode='40001'; end if;
  perform 1 from academy_private.media m where m.id=mid and m.work_id=w.id and m.owner_id=u
    and m.status='ready' and m.expires_at>now() and m.scope='academy' and m.mime like 'video/%' for update;
  if not found then raise exception 'invalid_media'; end if;
  if act='discard_video' and prior=mid then
    delete from wonder_private.video_stages where work_id=w.id;
    update academy_private.media set expires_at=now(),status='deleting' where id=mid;
    update academy_private.work set revision=revision+1,updated_at=now() where id=w.id;
    return jsonb_build_object('removed',true);
  elsif act='stage_video' and prior is null then
    delete from wonder_private.video_stages where work_id=w.id;
    insert into wonder_private.video_stages(work_id,media_id) values(w.id,mid);
    update academy_private.work set draft=coalesce(p->>'body',''),revision=revision+1,updated_at=now() where id=w.id;
    return jsonb_build_object('staged',true);
  end if;
  raise exception 'conflict' using errcode='40001';
end $$;
revoke all on function wonder_private.stage_video(text,academy_private.work,academy_private.tasks,jsonb)
  from public,anon,authenticated,service_role;

-- 기존 과제 진입·기한·중복 요청 검사와 사용 중인 작업 잠금을 그대로 이용한다.
do $patch$
declare
 f text:=pg_get_functiondef('academy_private.dispatch(text,jsonb)'::regprocedure);
 needle text;
 replacement text;
begin
 for needle,replacement in select * from (values
 ($a$and a.uploaded_at<stamp-interval '1 day'$a$,
  $b$and a.uploaded_at<stamp-interval '1 day'
        and not exists(select 1 from wonder_private.video_stages s where s.media_id=a.id)$b$),
 ($a$if p_action='media_path' then$a$,
  $b$if p_action='reopen_video' then
    if adm is not true then raise exception 'forbidden' using errcode='42501'; end if;
    select x.* into w from wonder_private.feed_active a
      join wonder_private.applications enrollment on enrollment.id=a.app_id and enrollment.refund_state is null
      join academy_private.work x on x.enrollment_id=a.enrollment_id
      join academy_private.tasks y on y.id=x.task_id and y.course_id=a.course_id
      where a.app_id=(p->>'app')::uuid and a.member_id<>uid and x.task_id=(p->>'task_id')::uuid
      for update of x;
    if not found then raise exception 'forbidden' using errcode='42501'; end if;
    select * into t from academy_private.tasks where id=w.task_id;
    return wonder_private.withdraw_daily_video(w,t,p||jsonb_build_object('revision',w.revision));
  end if;
  if p_action='media_path' then$b$),
 ($a$'can_remove_video',writable and w.state='submitted'$a$,
  $b$'video_stage',(select jsonb_build_object('media_id',s.media_id,'saved_at',s.saved_at)
        from wonder_private.video_stages s join academy_private.media tmp on tmp.id=s.media_id
        where s.work_id=w.id and e.member_id=uid and tmp.owner_id=uid and tmp.status='ready' and tmp.expires_at>stamp),
      'video_practice',t.kind='video' and wonder_private.video_practice(e.id),
      'can_remove_video',writable and wonder_private.video_practice(e.id) and w.state='submitted'$b$),
 ($a$if p_action='withdraw_video' then$a$,
  $b$if p_action in ('stage_video','discard_video') then
    if writable is not true then raise exception 'read_only' using errcode='42501'; end if;
    return wonder_private.stage_video(p_action,w,t,p);
  end if;
  if p_action='withdraw_video' then
    if wonder_private.video_practice(e.id) is not true then raise exception 'read_only' using errcode='42501'; end if;$b$),
 ($a$select coalesce(max(number),0)+1 into n$a$,
  $b$if t.kind='video' and wonder_private.peer_video_task(t) then
        if p->>'confirm_video' is distinct from 'true' or p->>'body' is distinct from w.draft
          then raise exception 'video_confirmation_required'; end if;
        delete from wonder_private.video_stages where work_id=w.id and media_id=m.id;
        if not found then raise exception 'video_confirmation_required'; end if;
      end if;
      select coalesce(max(number),0)+1 into n$b$)
 ) as patches(n,r) loop
   if strpos(f,needle)=0 or strpos(substr(f,strpos(f,needle)+length(needle)),needle)>0 then
     raise exception '과제 처리 경로를 확인해 주세요. %',needle; end if;
   f:=replace(f,needle,replacement);
 end loop;
 execute f;
end $patch$;

-- 본인에게만 임시 상태를 알려 준다. 관리자는 현재 확정본의 식별자만 받고 비공개 원고와 영상은 받지 않는다.
do $patch$
declare
 f text:=pg_get_functiondef('wonder_private.training_with_schedule(text,jsonb,uuid)'::regprocedure);
begin
 if strpos(f,'return result;')=0 then raise exception '수강 기록 경로 확인 필요'; end if;
 execute replace(f,'return result;',$body$
  if act='training' and (result->>'own'='true' or result->>'admin'='true') then
    result:=result||jsonb_build_object('tasks',coalesce((
      select jsonb_agg(rowdata||case
        when a.member_id=u and s.media_id is not null and m.status='ready' and m.expires_at>now()
          then '{"video_pending":true}'::jsonb
        when a.member_id<>u and result->>'admin'='true' and v.id is not null and w.state='submitted'
          and m.status='ready' and m.expires_at>now() and wonder_private.peer_video_task(t)
          then jsonb_build_object('reopen_version',v.id)
        else '{}'::jsonb end order by pos)
      from jsonb_array_elements(result->'tasks') with ordinality r(rowdata,pos)
      left join wonder_private.feed_active a on a.app_id=(p->>'app')::uuid
      left join academy_private.tasks t on t.id=(rowdata->>'id')::uuid and t.course_id=a.course_id
      left join academy_private.work w on w.task_id=t.id and w.enrollment_id=a.enrollment_id
      left join wonder_private.video_stages s on s.work_id=w.id
      left join lateral (select id,media_id from academy_private.versions where work_id=w.id order by number desc limit 1) v on true
      left join academy_private.media m on m.id=coalesce(s.media_id,v.media_id)
    ),'[]'::jsonb));
  end if;
  return result;$body$);
end $patch$;
commit;
