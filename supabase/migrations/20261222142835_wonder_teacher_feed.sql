-- 학생과 강사의 작성자를 구분한다. 학생 실적은 기존 enrollment_id 조인으로만 집계한다.
begin;
set local lock_timeout='3s';
alter table wonder_private.feed_comments
  alter column enrollment_id drop not null,
  add column teacher_id uuid references public.members(id),
  add constraint feed_one_author check ((enrollment_id is null) <> (teacher_id is null)),
  add constraint feed_teacher_retry unique(teacher_id,request_id);

-- 학생이 반을 옮기거나 강사가 해제되면 해당 반에서 작성한 댓글과 그 답글은 숨긴다.
create view wonder_private.feed_authors with (security_invoker=true) as
 select c.id,b.class_id,a.member_id,a.display_name,false teacher
 from wonder_private.feed_comments c join wonder_private.feed_posts b on b.id=c.post_id
 join wonder_private.feed_active a on a.class_id=b.class_id and a.enrollment_id=c.enrollment_id
 union all
 select c.id,b.class_id,t.member_id,m.name,true
 from wonder_private.feed_comments c join wonder_private.feed_posts b on b.id=c.post_id
 join wonder_private.class_teachers t on t.group_id=b.class_id and t.member_id=c.teacher_id
 join public.members m on m.id=t.member_id and m.agreed_at is not null;
revoke all on wonder_private.feed_authors from public,anon,authenticated,service_role;

-- 원문, 원고, 저장 위치는 전달하지 않는다. 학생 피드의 글 과제는 기존 공유 범위를 유지한다.
create function wonder_private.feed_posts_for(grp uuid,d date,u uuid,videos_only boolean)
returns jsonb language sql stable set search_path='' as $$
 with items as (
   select s.*,wonder_private.intro_task(t) intro,wonder_private.fullbody_task(t) fullbody
   from wonder_private.feed_visible s join wonder_private.feed_shares sh on sh.id=s.id
   join academy_private.tasks t on t.id=sh.task_id
   where s.class_id=grp and s.day=d and (not videos_only or s.kind='video')
 ), boards as (
   select post_id,posted_at,display_name,app_id,bool_or(kind='video') has_video,
     jsonb_agg(jsonb_build_object('id',id,'title',title,'kind',kind,'body',case when kind='text' then body end,
       'intro',intro,'fullbody',fullbody,'mime',mime,'bytes',bytes) order by title,id) items
   from items group by post_id,posted_at,display_name,app_id
 ), threads as (
   select c.*,a.display_name,a.teacher,a.member_id
   from wonder_private.feed_comments c join wonder_private.feed_authors a on a.id=c.id and a.class_id=grp
   join boards b on b.post_id=c.post_id
   where (not a.teacher or b.has_video)
     and (c.clip_share is null or exists(select 1 from items i where i.post_id=c.post_id and i.id=c.clip_share))
 )
 select coalesce(jsonb_agg(jsonb_build_object('id',f.post_id,'own',not videos_only and exists(
   select 1 from wonder_private.feed_active me where me.app_id=f.app_id and me.member_id=u),
   'name',f.display_name,'posted',f.posted_at,'items',f.items,
   'comments',coalesce((select jsonb_agg(jsonb_build_object('name',c.display_name,'body',c.body,
     'teacher',c.teacher,'id',c.id,'parent',c.parent_id,'clip',c.clip_share,'second',c.clip_second,
     'sent',c.sent_at,'own',c.member_id=u) order by c.sent_at,c.id)
     from threads c where c.post_id=f.post_id and (c.parent_id is null or exists(
       select 1 from threads pc where pc.id=c.parent_id and pc.post_id=c.post_id and pc.parent_id is null
       and pc.clip_share is not distinct from c.clip_share))),'[]'::jsonb))
   order by f.posted_at desc,f.post_id),'[]'::jsonb) from boards f
$$;

create function wonder_private.teacher_feed(act text,p jsonb)
returns jsonb language plpgsql set search_path='' as $$
declare
  u uuid:=wonder_private.user_id();
  grp uuid:=(p->>'class')::uuid;
  d date:=(p->>'day')::date;
  course uuid;
  cname text;
  days date[];
  board uuid;
  parent uuid:=(p->>'parent')::uuid;
  clip uuid:=(p->>'clip')::uuid;
  sec integer:=(p->>'second')::integer;
  msg text;
begin
  if act='teacher_classes' then
    return (select coalesce(jsonb_agg(jsonb_build_object('id',g.id,'name',g.name) order by g.name,g.id),'[]'::jsonb)
      from wonder_private.groups g where g.kind='class' and g.program_id=(p->>'program')::uuid
        and wonder_private.teaches(g.id,u));
  end if;
  select g.course_id,g.name into course,cname from wonder_private.groups g
    join wonder_private.class_teachers t on t.group_id=g.id and t.member_id=u
    where g.kind='class' and g.id=grp and g.program_id=(p->>'program')::uuid for key share of t;
  if not found then raise exception '담당 반에서만 이용할 수 있습니다.' using errcode='42501'; end if;
  if act='teacher_list' then
    select array_agg(distinct s.day order by s.day desc) into days from wonder_private.feed_visible s
      where s.class_id=grp and s.kind='video' and wonder_private.mission_released(course,s.day);
    d:=coalesce(d,days[1],(now() at time zone 'Asia/Seoul')::date);
    return jsonb_build_object('now',now(),'class',grp,'class_name',cname,'day',d,'days',coalesce(days,'{}'),
      'tasks','[]'::jsonb,'posts',case when wonder_private.mission_released(course,d)
        then wonder_private.feed_posts_for(grp,d,u,true) else '[]'::jsonb end);
  end if;
  if act is distinct from 'teacher_comment' or d is null or not wonder_private.mission_released(course,d)
    then raise exception '공개된 영상에서만 댓글을 작성할 수 있습니다.' using errcode='42501'; end if;
  select b.id into board from wonder_private.feed_posts b where b.id=(p->>'post')::uuid
    and b.class_id=grp and b.day=d and b.closed_at is null and exists(
      select 1 from wonder_private.feed_visible s where s.post_id=b.id and s.kind='video') for update;
  if not found then raise exception '현재 공유 중인 영상을 확인해 주세요.' using errcode='42501'; end if;
  msg:=regexp_replace(p->>'body','^\s+|\s+$','','g');
  if parent is not null then
    if clip is not null or sec is not null then raise exception '답글은 원댓글의 시점을 사용합니다.'; end if;
    select c.clip_share,c.clip_second into clip,sec from wonder_private.feed_comments c
      join wonder_private.feed_authors a on a.id=c.id and a.class_id=grp
      where c.post_id=board and c.id=parent and c.parent_id is null;
    if not found then raise exception '원댓글을 확인해 주세요.' using errcode='42501'; end if;
  end if;
  if (clip is null)<>(sec is null) or (clip is not null and not exists(
    select 1 from wonder_private.feed_visible s join wonder_private.feed_shares sh on sh.id=s.id
    join academy_private.tasks t on t.id=sh.task_id
    where s.id=clip and s.post_id=board and s.kind='video' and sec>=0
      and (not wonder_private.intro_task(t) or sec<=60))) then
    raise exception '공유 영상과 시점을 확인해 주세요.' using errcode='42501';
  end if;
  insert into wonder_private.feed_comments(post_id,teacher_id,request_id,body,parent_id,clip_share,clip_second)
    values(board,u,(p->>'request')::uuid,msg,parent,clip,sec) on conflict(teacher_id,request_id) do nothing;
  return '{}'::jsonb;
end $$;
revoke all on function wonder_private.feed_posts_for(uuid,date,uuid,boolean),
  wonder_private.teacher_feed(text,jsonb) from public,anon,authenticated,service_role;

-- 학생의 원래 제출, 철회, 공지, 실적 집계와 권한은 그대로 사용한다.
do $patch$
declare
  f text:=pg_get_functiondef('wonder_private.daily_feed(text,jsonb)'::regprocedure);
  k text;
  lo int;
  hi int;
begin
  lo:=strpos(f,$key$'posts',coalesce((select jsonb_agg(jsonb_build_object('id',f.post_id$key$);
  hi:=strpos(f,$key$into result;
  return result;$key$);
  if lo=0 or hi<=lo then raise exception '피드 조회 경로 확인 필요'; end if;
  f:=left(f,lo-1)||$src$'posts',wonder_private.feed_posts_for(grp,d,u,false))
    $src$||substr(f,hi);
  k:='join wonder_private.feed_active a on a.enrollment_id=c.enrollment_id and a.class_id=grp';
  if array_length(string_to_array(f,k),1) is distinct from 2 then raise exception '원댓글 확인 경로 확인 필요'; end if;
  f:=replace(f,k,'join wonder_private.feed_authors a on a.id=c.id and a.class_id=grp');
  k:=$key$if p_action in ('desk','notice') then$key$;
  if array_length(string_to_array(f,k),1) is distinct from 2 then raise exception '강사 업무 분기 확인 필요'; end if;
  execute replace(f,k,$src$if p_action in ('teacher_list','teacher_classes','teacher_comment') then
    return wonder_private.teacher_feed(p_action,p);
  end if;
  $src$||k);
end $patch$;

-- 기존 인증 서버가 영상 조각을 요청할 때마다 현재 수강 또는 해당 반 수업 배정을 다시 확인한다.
create or replace function public.wonder_feed_media(p_user uuid,p_share uuid) returns jsonb
language sql stable security definer set search_path='' as $$
  select jsonb_build_object('path',s.object_path,'bytes',s.bytes)
  from wonder_private.feed_visible s join wonder_private.groups g on g.id=s.class_id and g.kind='class'
  where s.id=p_share and s.object_path is not null and wonder_private.mission_released(g.course_id,s.day)
    and (exists(select 1 from wonder_private.feed_active a where a.member_id=p_user and a.class_id=s.class_id)
      or (s.kind='video' and wonder_private.teaches(s.class_id,p_user)
        and exists(select 1 from public.members m where m.id=p_user and m.agreed_at is not null)))
$$;
revoke all on function public.wonder_feed_media(uuid,uuid) from public,anon,authenticated;
grant execute on function public.wonder_feed_media(uuid,uuid) to service_role;
commit;
