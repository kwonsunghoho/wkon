-- 학생과 관리자 테스트반이 본인 영상 한 건만 취소한다. 기존 열기·제출 권한과 작업 잠금을 공유한다.
begin;
set local lock_timeout='3s';

create function wonder_private.withdraw_daily_video(w academy_private.work, t academy_private.tasks, p jsonb)
returns jsonb language plpgsql set search_path='' as $$
declare
  u uuid:=auth.uid();
  v academy_private.versions;
  paired academy_private.work;
  board uuid;
begin
  if u is null or w.state<>'submitted' or wonder_private.peer_video_task(t) is not true
    or t.id<>w.task_id or not exists(
      select 1 from wonder_private.feed_active a
      where a.enrollment_id=w.enrollment_id and a.course_id=t.course_id and a.member_id=u
    ) then raise exception 'read_only' using errcode='42501'; end if;

  -- 열어 둔 다른 탭의 삭제 요청이 새로 제출한 영상을 지우지 못하게 한다.
  select * into v from academy_private.versions where work_id=w.id order by number desc limit 1 for update;
  if not found or v.id is distinct from (p->>'version_id')::uuid
      or w.revision is distinct from (p->>'revision')::integer
      or exists(select 1 from academy_private.versions where work_id=w.id and id<>v.id)
      or exists(select 1 from academy_private.reviews where version_id=v.id)
    then raise exception 'new_version' using errcode='40001'; end if;

  -- 읽기 권한을 즉시 끝내고 기존 파일 정리 작업이 실제 객체를 지운다.
  update academy_private.media m set expires_at=least(m.expires_at,now()),status='deleting'
    where m.id=v.media_id and m.work_id=w.id and m.owner_id=u and m.scope='academy'
      and m.status='ready' and m.mime like 'video/%'
      and not exists(select 1 from academy_private.versions other where other.media_id=m.id and other.id<>v.id);
  if not found then raise exception 'read_only' using errcode='42501'; end if;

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
  return jsonb_build_object('removed',true);
end $$;
revoke all on function wonder_private.withdraw_daily_video(academy_private.work,academy_private.tasks,jsonb)
  from public,anon,authenticated,service_role;

do $patch$
declare
  f text:=pg_get_functiondef('academy_private.dispatch(text,jsonb)'::regprocedure);
  mark text:=$a$if p_action='media_read' then$a$;
  anchor text:=$a$'versions',result$a$;
begin
  if strpos(f,mark)=0 or strpos(f,anchor)=0 or strpos(f,'withdraw_daily_video')>0 then
    raise exception '과제 열기 및 권한 검사 경로를 확인해 주세요.';
  end if;
  f:=replace(f,anchor,$b$'can_remove_video',writable and w.state='submitted' and wonder_private.peer_video_task(t)
        and jsonb_array_length(result)=1 and result#>>'{0,media,status}'='ready'
        and exists(select 1 from wonder_private.feed_active a where a.member_id=uid and a.enrollment_id=e.id and a.course_id=t.course_id),
      'credit_day',(select day_no from wonder_private.advanced_days where source_task=t.id),
      'versions',result$b$);
  f:=replace(f,mark,$b$if p_action='withdraw_video' then
    if writable is not true then raise exception 'read_only' using errcode='42501'; end if;
    return wonder_private.withdraw_daily_video(w,t,p);
  end if;

  $b$||mark);
  execute f;
end $patch$;
commit;
