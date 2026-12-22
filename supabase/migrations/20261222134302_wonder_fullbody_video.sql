-- 전신 답변은 자기소개와 공유 범위만 같고 원고·과거 영상과 촬영 시간은 별개다.
begin;
set local lock_timeout='3s';
create function wonder_private.fullbody_task(t academy_private.tasks)
returns boolean language sql stable set search_path='' as $$
  select t.kind='video' and regexp_replace(t.title,'[[:space:]]','','g')='전신답변영상'
    and coalesce(t.prompt,'') not like '[%각 DAY %'
    and exists(select 1 from wonder_private.groups g where g.kind='class' and g.course_id=t.course_id)
$$;
create function wonder_private.peer_video_task(t academy_private.tasks)
returns boolean language sql stable set search_path='' as $$
  select wonder_private.intro_task(t) or wonder_private.fullbody_task(t)
$$;
revoke all on function wonder_private.fullbody_task(academy_private.tasks),
  wonder_private.peer_video_task(academy_private.tasks) from public,anon,authenticated;

alter table wonder_private.feed_comments drop constraint intro_time,
  add constraint peer_video_time check ((clip_share is null and clip_second is null) or
    (clip_share is not null and clip_second is not null and clip_second>=0));

do $patch$
declare f text; k text;
begin
  f:=pg_get_functiondef('academy_private.dispatch(text,jsonb)'::regprocedure);
  foreach k in array array['wonder_private.intro_task(a) intro,','not wonder_private.intro_task(a)',
    'then wonder_private.intro_context(t,e.id) else'] loop
    if strpos(f,k)=0 then raise exception '수업 함수 기준 확인 필요 %',k; end if;
  end loop;
  k:='and wonder_private.intro_task(t) then';
  if array_length(string_to_array(f,k),1)<>3 then raise exception '강사 접근 기준 확인 필요'; end if;
  f:=replace(f,k,'and wonder_private.peer_video_task(t) then');
  f:=replace(f,'not wonder_private.intro_task(a)','not wonder_private.peer_video_task(a)');
  f:=replace(f,'wonder_private.intro_task(a) intro,','wonder_private.intro_task(a) intro,wonder_private.fullbody_task(a) fullbody,');
  execute replace(f,'then wonder_private.intro_context(t,e.id) else',$src$then wonder_private.intro_context(t,e.id)
    when wonder_private.fullbody_task(t) and e.member_id=uid then jsonb_build_object('fullbody',true,
      'intro_app',(select app_id from wonder_private.feed_active where enrollment_id=e.id and member_id=uid limit 1)) else$src$);

  f:=pg_get_functiondef('wonder_private.training(text,jsonb,uuid)'::regprocedure);
  k:=$src$wonder_private.intro_task(z)),'challenge',$src$;
  if strpos(f,k)=0 or strpos(f,'wonder_private.intro_task(a)')=0 then raise exception '훈련 목록 기준 확인 필요'; end if;
  f:=replace(f,k,$src$wonder_private.intro_task(z)),'fullbody',exists(select 1 from academy_private.tasks z
    where z.id=(t->>'id')::uuid and wonder_private.fullbody_task(z)),'challenge',$src$);
  execute replace(f,'wonder_private.intro_task(a)','wonder_private.peer_video_task(a)');

  f:=pg_get_functiondef('wonder_private.daily_feed(text,jsonb)'::regprocedure);
  foreach k in array array['wonder_private.intro_task(z)))','wonder_private.intro_task(t)),''mime''',
    's.id=(p->>''clip'')::uuid and wonder_private.intro_task(t)'] loop
    if strpos(f,k)=0 then raise exception '피드 함수 기준 확인 필요 %',k; end if;
  end loop;
  f:=replace(f,'wonder_private.intro_task(z)))',$src$wonder_private.intro_task(z)),
    'fullbody',exists(select 1 from academy_private.tasks z where z.id=t.id and wonder_private.fullbody_task(z)))$src$);
  f:=replace(f,'wonder_private.intro_task(t)),''mime''',$src$wonder_private.intro_task(t)),
    'fullbody',exists(select 1 from wonder_private.feed_shares sh join academy_private.tasks t on t.id=sh.task_id
      where sh.id=s.id and wonder_private.fullbody_task(t)),'mime'$src$);
  execute replace(f,$src$s.id=(p->>'clip')::uuid and wonder_private.intro_task(t)$src$,
    $src$s.id=(p->>'clip')::uuid and ((wonder_private.intro_task(t) and (p->>'second')::integer<=60)
      or wonder_private.fullbody_task(t))$src$);
end $patch$;
commit;
