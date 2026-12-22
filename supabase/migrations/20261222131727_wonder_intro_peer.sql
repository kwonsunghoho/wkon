-- 원더몬크 반의 가로 자기소개만 학생 간 연습으로 분리한다.
begin;
set local lock_timeout='3s';
create function wonder_private.intro_task(t academy_private.tasks)
returns boolean language sql stable set search_path='' as $$
  select t.kind='video' and regexp_replace(t.title,'[[:space:]]','','g') in ('1분자기소개','1분자기소개(가로모드)')
    and coalesce(t.prompt,'') not like '[%각 DAY %'
    and exists(select 1 from wonder_private.groups g where g.kind='class' and g.course_id=t.course_id)
$$;

-- 기존 제출에서 같은 수강 기록의 직전 원고와 처음·직전 영상만 참조한다.
create function wonder_private.intro_context(t academy_private.tasks, en uuid)
returns jsonb language sql stable set search_path='' as $$
  with history as (
    select a.due_at, v.body, v.media_id, v.submitted_at
    from academy_private.tasks a
    join academy_private.work w on w.task_id=a.id and w.enrollment_id=en
    join academy_private.enrollments e on e.id=en and e.member_id=auth.uid() and e.course_id=a.course_id
    join lateral (select * from academy_private.versions where work_id=w.id order by number desc limit 1) v on true
    where a.course_id=t.course_id and a.due_at<t.due_at and wonder_private.intro_task(a)
      and (a.due_at at time zone 'Asia/Seoul')::date between e.starts_on and coalesce(e.ends_on,'infinity'::date)
      and wonder_private.mission_released(a.course_id,(a.due_at at time zone 'Asia/Seoul')::date)
  )
  select jsonb_build_object('intro',true,
    'previous',(select to_jsonb(h) from history h order by due_at desc,submitted_at desc limit 1),
    'first_clip',(select to_jsonb(h)-'body' from history h order by due_at,submitted_at limit 1),
    'intro_app',(select app_id from wonder_private.feed_active where enrollment_id=en and member_id=auth.uid() limit 1))
$$;
revoke all on function wonder_private.intro_task(academy_private.tasks),
  wonder_private.intro_context(academy_private.tasks,uuid) from public,anon,authenticated;

alter table wonder_private.feed_comments
  -- 철회한 영상의 댓글은 이력만 보존하고 다시 공유해도 이전 회차와 섞지 않는다.
  add column clip_share uuid,
  add column clip_second integer,
  add constraint intro_time check ((clip_share is null and clip_second is null) or
    (clip_share is not null and clip_second is not null and clip_second between 0 and 60));

-- 기존 권한·공개 시점·환급 판정은 그대로 두고 대상 미션만 분기한다.
do $patch$
declare f text; k text;
begin
  f:=pg_get_functiondef('academy_private.dispatch(text,jsonb)'::regprocedure);
  foreach k in array array['b.id work_id,coalesce(b.state','where a.course_id=c and ','''task'',to_jsonb(t)',
    'insert into academy_private.work(task_id,enrollment_id)','writable:=e.member_id=uid'] loop
    if strpos(f,k)=0 then raise exception '수업 함수 기준 확인 필요 %',k; end if;
  end loop;
  f:=replace(f,'b.id work_id,coalesce(b.state','wonder_private.intro_task(a) intro,b.id work_id,coalesce(b.state');
  f:=replace(f,'where a.course_id=c and ','where a.course_id=c and not wonder_private.intro_task(a) and ');
  k:='insert into academy_private.work(task_id,enrollment_id)';
  f:=replace(f,k,$src$if e.member_id is distinct from uid and wonder_private.intro_task(t) then
    raise exception 'forbidden' using errcode='42501'; end if;
    $src$||k);
  k:='writable:=e.member_id=uid';
  f:=replace(f,k,$src$if (e.member_id is distinct from uid or p_action in ('review_save','review_publish'))
    and wonder_private.intro_task(t) then raise exception 'forbidden' using errcode='42501'; end if;
    $src$||k);
  k:='''task'',to_jsonb(t)';
  execute replace(f,k,k||$src$||case when wonder_private.intro_task(t) and e.member_id=uid
    then wonder_private.intro_context(t,e.id) else '{}'::jsonb end$src$);

  f:=pg_get_functiondef('wonder_private.training(text,jsonb,uuid)'::regprocedure);
  k:=$src$jsonb_agg(t || jsonb_build_object('challenge',$src$;
  if strpos(f,k)=0 or strpos(f,'return result;')=0 then raise exception '훈련 목록 기준 확인 필요'; end if;
  f:=replace(f,k,$src$jsonb_agg(t || jsonb_build_object('intro',exists(select 1 from academy_private.tasks z
    where z.id=(t->>'id')::uuid and wonder_private.intro_task(z)),'challenge',$src$);
  execute replace(f,'return result;',$src$
    if act='training' and (result->>'own')::boolean is not true then
      result:=result || jsonb_build_object('training_videos',coalesce((
        select jsonb_agg(v order by pos) from jsonb_array_elements(result->'training_videos') with ordinality x(v,pos)
        where not exists (select 1 from academy_private.media m join academy_private.work w on w.id=m.work_id
          join academy_private.tasks a on a.id=w.task_id where m.id=(v->>'id')::uuid and wonder_private.intro_task(a))
      ),'[]'::jsonb));
    end if;
    return result;$src$);

  f:=replace(pg_get_functiondef('wonder_private.daily_feed(text,jsonb)'::regprocedure),chr(13),'');
  k:=$src$(to_jsonb(t)-'reason')$src$;
  if strpos(f,k)=0 then raise exception '내 과제 기준 확인 필요'; end if;
  f:=replace(f,k,k||$src$ || jsonb_build_object('intro',exists(select 1 from academy_private.tasks z where z.id=t.id and wonder_private.intro_task(z)))$src$);
  foreach k in array array['insert into wonder_private.feed_comments(post_id,enrollment_id,request_id,body)',
    '(p->>''request'')::uuid,msg)', '''sent'',c.sent_at','''mime'',s.mime','where c.post_id=f.post_id','where b.class_id=grp and b.day=d and a.app_id<>b.app_id'] loop
    if strpos(f,k)=0 then raise exception '피드 함수 기준 확인 필요 %',k; end if;
  end loop;
  f:=replace(f,'insert into wonder_private.feed_comments(post_id,enrollment_id,request_id,body)',$src$
    if p->>'clip' is not null and not exists(
      select 1 from wonder_private.feed_visible s join wonder_private.feed_shares sh on sh.id=s.id
      join academy_private.tasks t on t.id=sh.task_id
      where s.post_id=board and s.id=(p->>'clip')::uuid and wonder_private.intro_task(t)
    ) then raise exception '공유 중인 영상을 확인해 주세요.' using errcode='42501'; end if;
    insert into wonder_private.feed_comments(post_id,enrollment_id,request_id,body,clip_share,clip_second)$src$);
  f:=replace(f,$src$(p->>'request')::uuid,msg)$src$,$src$(p->>'request')::uuid,msg,(p->>'clip')::uuid,(p->>'second')::integer)$src$);
  f:=replace(f,'''sent'',c.sent_at','''clip'',c.clip_share,''second'',c.clip_second,''sent'',c.sent_at');
  f:=replace(f,'''mime'',s.mime',$src$'intro',exists(select 1 from wonder_private.feed_shares sh join academy_private.tasks t on t.id=sh.task_id
          where sh.id=s.id and wonder_private.intro_task(t)),'mime',s.mime$src$);
  foreach k in array array['where c.post_id=f.post_id','where b.class_id=grp and b.day=d and a.app_id<>b.app_id'] loop
    f:=replace(f,k,k||' and (c.clip_share is null or exists(select 1 from wonder_private.feed_visible vis where vis.id=c.clip_share))');
  end loop;
  execute f;
end $patch$;
commit;
