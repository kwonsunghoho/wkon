-- 원더몬크의 데일리 영상만 현재 반에 연결한다. 과거 제출본은 소급 공개하지 않는다.
begin;
set local lock_timeout='3s';

create function wonder_private.video_feed_context(t academy_private.tasks, en uuid)
returns jsonb language sql stable set search_path='' as $$
  select coalesce((select jsonb_build_object('feed_class',a.class_id,'feed_shared',exists(
      select 1 from wonder_private.feed_posts b join wonder_private.feed_shares s on s.post_id=b.id
      where b.app_id=a.app_id and b.class_id=a.class_id and b.enrollment_id=en
        and b.closed_at is null and s.task_id=t.id))
    from wonder_private.feed_active a
    where t.kind='video' and coalesce(t.prompt,'') not like '[%각 DAY %'
      and a.course_id=t.course_id and a.enrollment_id=en and a.member_id=auth.uid()
      and (t.due_at at time zone 'Asia/Seoul')::date between a.starts_on and a.ends_on),'{}'::jsonb)
$$;

create function wonder_private.share_submitted_video(t academy_private.tasks,en uuid,vid uuid,shown_class text)
returns void language plpgsql set search_path='' as $$
declare
  target uuid;
  student_app uuid;
  previous uuid;
  params jsonb;
begin
  -- 과제 화면에서 자동 공유가 안내된 반과 실제 배정이 일치해야 한다.
  target:=(wonder_private.video_feed_context(t,en)->>'feed_class')::uuid;
  if shown_class is distinct from target::text then
    raise exception 'video_feed_refresh' using errcode='P0001';
  end if;
  if target is null then return; end if;
  select app_id into strict student_app from wonder_private.feed_active
    where class_id=target and enrollment_id=en and member_id=auth.uid() and course_id=t.course_id;
  params:=jsonb_build_object('app',student_app,'class',target,'day',(t.due_at at time zone 'Asia/Seoul')::date,
    'task',t.id,'version',vid);
  -- 실제 새 제출본만 교체한다. 동일 요청 재시도는 제출 함수에서 먼저 반환해 공유 철회를 되돌리지 않는다.
  select s.id into previous from wonder_private.feed_posts b join wonder_private.feed_shares s on s.post_id=b.id
    where b.app_id=student_app and b.enrollment_id=en and b.class_id=target and b.closed_at is null
      and s.task_id=t.id and s.version_id<>vid;
  if previous is not null then
    perform wonder_private.daily_feed('withdraw',params||jsonb_build_object('share',previous));
  end if;
  perform wonder_private.daily_feed('share',params);
end $$;
revoke all on function wonder_private.video_feed_context(academy_private.tasks,uuid),
  wonder_private.share_submitted_video(academy_private.tasks,uuid,uuid,text) from public,anon,authenticated,service_role;

-- 기존 제출 판정 및 오류 기록 경로 안에서만 실행한다. 공유 실패 시 제출도 함께 롤백된다.
do $patch$
declare f text:=pg_get_functiondef('academy_private.dispatch(text,jsonb)'::regprocedure);
  task_key text:=$key$'task',to_jsonb(t)||case when wonder_private.intro_task(t)$key$;
  done_key text:=$key$return jsonb_build_object('ok',true,'id',vid);$key$;
begin
  if array_length(string_to_array(f,task_key),1)<>2 or array_length(string_to_array(f,done_key),1)<>2 then
    raise exception '데일리 영상 제출 경로 확인 필요';
  end if;
  f:=replace(f,task_key,$src$'task',to_jsonb(t)||case when t.kind='video' and e.member_id=uid
    then wonder_private.video_feed_context(t,e.id) else '{}'::jsonb end||case when wonder_private.intro_task(t)$src$);
  execute replace(f,done_key,$src$if t.kind='video' then
        perform wonder_private.share_submitted_video(t,e.id,vid,p->>'feed_class');
      end if;
      $src$||done_key);
end $patch$;
commit;
