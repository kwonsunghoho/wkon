-- 원더몬크 반 피드. 공식 제출본은 복제하지 않고 선택한 버전만 참조한다.
create table wonder_private.feed_notices (
  class_id uuid primary key references wonder_private.groups on delete cascade,
  body text not null check (length(body)<=1000)
);
create table wonder_private.feed_posts (
  id uuid primary key default gen_random_uuid(),
  app_id uuid not null references wonder_private.applications on delete cascade,
  class_id uuid not null references wonder_private.groups on delete cascade,
  enrollment_id uuid not null references academy_private.enrollments on delete cascade,
  day date not null,
  posted_at timestamptz not null default now(),
  closed_at timestamptz
);
create unique index feed_open_day on wonder_private.feed_posts(app_id,enrollment_id,day) where closed_at is null;
create index feed_class_day on wonder_private.feed_posts(class_id,day);
create index feed_author on wonder_private.feed_posts(app_id);
create index feed_enrollment on wonder_private.feed_posts(enrollment_id);

create table wonder_private.feed_shares (
  id uuid primary key default gen_random_uuid(),
  post_id uuid not null references wonder_private.feed_posts on delete cascade,
  task_id uuid not null references academy_private.tasks on delete cascade,
  version_id uuid not null references academy_private.versions on delete cascade,
  unique(post_id,task_id)
);
create index feed_task on wonder_private.feed_shares(task_id);
create index feed_version on wonder_private.feed_shares(version_id);

create table wonder_private.feed_comments (
  id uuid primary key default gen_random_uuid(),
  post_id uuid not null references wonder_private.feed_posts on delete cascade,
  enrollment_id uuid not null references academy_private.enrollments on delete cascade,
  request_id uuid not null,
  body text not null check (length(btrim(body)) between 1 and 1200),
  sent_at timestamptz not null default now(),
  unique(enrollment_id,request_id)
);
create index feed_thread on wonder_private.feed_comments(post_id,sent_at);

alter table wonder_private.feed_notices enable row level security;
alter table wonder_private.feed_posts enable row level security;
alter table wonder_private.feed_shares enable row level security;
alter table wonder_private.feed_comments enable row level security;

-- 수강 이력만으로는 읽을 수 없다. 글쓴이, 댓글 작성자, 열람자 모두 현재 배정과 수강을 대조한다.
create view wonder_private.feed_active with (security_invoker=true) as
  select a.id app_id,a.member_id,a.class_id,a.enrollment_id,g.name class_name,e.course_id,e.display_name,e.starts_on,
    coalesce(e.ends_on,'infinity'::date) ends_on
  from wonder_private.applications a
  join public.members m on m.id=a.member_id and m.agreed_at is not null
  join wonder_private.groups g on g.id=a.class_id and g.program_id=a.program_id and g.kind='class'
  join academy_private.enrollments e on e.id=a.enrollment_id and e.course_id=g.course_id and e.member_id=a.member_id
  where e.status='active' and (now() at time zone 'Asia/Seoul')::date
    between e.starts_on and coalesce(e.ends_on,'infinity'::date);

-- 글 과제만 본문을 공유한다. 영상·음성의 메모, 비공개 소재, 연구원 기록은 가져오지 않는다.
create view wonder_private.feed_visible with (security_invoker=true) as
  select s.id,s.post_id,b.class_id,b.day,b.posted_at,b.app_id,a.display_name,t.title,t.kind,
    case when t.kind='text' then v.body end body,m.mime,m.bytes,m.object_path
  from wonder_private.feed_posts b
  join wonder_private.feed_active a on a.app_id=b.app_id and a.class_id=b.class_id and a.enrollment_id=b.enrollment_id
  join wonder_private.feed_shares s on s.post_id=b.id
  join academy_private.tasks t on t.id=s.task_id and t.course_id=a.course_id
  join academy_private.versions v on v.id=s.version_id
  join academy_private.work w on w.id=v.work_id and w.enrollment_id=a.enrollment_id and w.task_id=t.id
  left join academy_private.media m on m.id=v.media_id and m.owner_id=a.member_id and m.work_id=w.id
    and m.scope='academy' and m.provider='supabase' and m.bucket='academy-media'
    and m.status='ready' and m.expires_at>now() and m.bytes>0 and m.mime like t.kind||'/%'
  where b.closed_at is null and b.day between a.starts_on and a.ends_on
    and (t.due_at at time zone 'Asia/Seoul')::date=b.day
    and ((t.kind='text' and v.media_id is null) or (t.kind in ('audio','video') and m.id is not null));

revoke all on wonder_private.feed_active,wonder_private.feed_visible,wonder_private.feed_posts,
  wonder_private.feed_shares,wonder_private.feed_comments,wonder_private.feed_notices from public,anon,authenticated;

create function wonder_private.daily_feed(p_action text,p jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare
  u uuid:=wonder_private.user_id();
  today date:=(now() at time zone 'Asia/Seoul')::date;
  d date:=coalesce((p->>'day')::date,today);
  me wonder_private.feed_active%rowtype;
  grp uuid;
  board uuid;
  item uuid;
  ver uuid;
  task uuid;
  msg text;
  result jsonb;
begin
  if p_action in ('desk','notice') then
    select g.id into grp from wonder_private.groups g
      where g.id=(p->>'class')::uuid and g.kind='class' and (public.is_admin() or g.teacher=u);
    if not found then raise exception '반 운영 권한이 없습니다.' using errcode='42501'; end if;
    if p_action='notice' then
      insert into wonder_private.feed_notices(class_id,body) values(grp,btrim(p->>'body'))
      on conflict(class_id) do update set body=excluded.body;
    end if;
    return jsonb_build_object('now',now(),'notice',(select body from wonder_private.feed_notices where class_id=grp),
      'feedback',coalesce((select jsonb_object_agg(x.writer,x.peers) from (
        select a.app_id writer,count(distinct b.app_id) peers
        from wonder_private.feed_comments c join wonder_private.feed_posts b on b.id=c.post_id
        join wonder_private.feed_active a on a.enrollment_id=c.enrollment_id and a.class_id=b.class_id
        where b.class_id=grp and b.day=d and a.app_id<>b.app_id
          and exists(select 1 from wonder_private.feed_visible s where s.post_id=b.id)
        group by a.app_id) x),'{}'::jsonb));
  end if;

  if p_action in ('share','withdraw','comment') then
    perform 1 from wonder_private.applications where id=(p->>'app')::uuid and member_id=u for update;
  end if;
  select * into me from wonder_private.feed_active where app_id=(p->>'app')::uuid and member_id=u;
  if not found or (p_action<>'list' and me.class_id is distinct from (p->>'class')::uuid) then
    raise exception '현재 수강 중인 반에서만 이용할 수 있습니다.' using errcode='42501';
  end if;
  grp:=me.class_id;

  if p_action='withdraw' then
    delete from wonder_private.feed_shares s using wonder_private.feed_posts b
      where s.id=(p->>'share')::uuid and s.post_id=b.id and b.app_id=me.app_id and b.class_id=grp
        and b.enrollment_id=me.enrollment_id returning b.id into board;
    -- 마지막 공유를 끄면 댓글도 숨기고, 다음 공유에는 새 글 주소를 쓴다.
    update wonder_private.feed_posts set closed_at=now() where id=board
      and not exists(select 1 from wonder_private.feed_shares where post_id=board);
    return '{}'::jsonb;
  elsif p_action='share' then
    task:=(p->>'task')::uuid;
    select v.id into ver from academy_private.tasks t
      join academy_private.work w on w.task_id=t.id and w.enrollment_id=me.enrollment_id
      join academy_private.versions v on v.work_id=w.id
      where t.id=task and t.course_id=me.course_id and (t.due_at at time zone 'Asia/Seoul')::date=d
        and d between me.starts_on and me.ends_on
      order by v.number desc limit 1 for update of w;
    if ver is null or ver is distinct from (p->>'version')::uuid then
      raise exception '최신 제출본을 다시 확인해 주세요.';
    end if;
    insert into wonder_private.feed_posts(app_id,class_id,enrollment_id,day)
      values(me.app_id,grp,me.enrollment_id,d)
      on conflict(app_id,enrollment_id,day) where closed_at is null do nothing;
    select id into board from wonder_private.feed_posts where app_id=me.app_id and class_id=grp
      and enrollment_id=me.enrollment_id and day=d and closed_at is null;
    insert into wonder_private.feed_shares(post_id,task_id,version_id) values(board,task,ver)
      on conflict(post_id,task_id) do nothing;
    select id into item from wonder_private.feed_shares where post_id=board and task_id=task and version_id=ver;
    if not exists(select 1 from wonder_private.feed_visible where id=item) then
      raise exception '공유 중인 버전과 파일 보관 기간을 확인해 주세요.';
    end if;
    return jsonb_build_object('post',board,'share',item);
  elsif p_action='comment' then
    board:=(p->>'post')::uuid;
    perform 1 from wonder_private.feed_posts b where b.id=board and b.class_id=grp and b.day=d
      and b.closed_at is null and exists(select 1 from wonder_private.feed_visible where post_id=b.id) for update;
    if not found then raise exception '공유 중인 글을 확인해 주세요.' using errcode='42501'; end if;
    msg:=regexp_replace(p->>'body','^\s+|\s+$','','g');
    insert into wonder_private.feed_comments(post_id,enrollment_id,request_id,body)
      values(board,me.enrollment_id,(p->>'request')::uuid,msg)
      on conflict(enrollment_id,request_id) do nothing;
    return '{}'::jsonb;
  elsif p_action is distinct from 'list' then
    raise exception '지원하지 않는 요청입니다.';
  end if;

  select jsonb_build_object('now',now(),'day',d,'class',grp,'course',me.course_id,
    'class_name',me.class_name,'start',me.starts_on,
    'tasks',(select coalesce(jsonb_agg(to_jsonb(t)-'reason' order by t.due_at,t.title,t.id),'[]'::jsonb)
      from wonder_private.applications a join wonder_private.programs g on g.id=a.program_id
      cross join lateral wonder_private.mission_progress(a,g) t
      where a.id=me.app_id and t.course_id=me.course_id and (t.due_at at time zone 'Asia/Seoul')::date=d),
    'notice',(select body from wonder_private.feed_notices where class_id=grp),
    'mine',coalesce((select jsonb_agg(jsonb_build_object('task',t.id,'kind',t.kind,'version',v.id,
      'number',v.number,'body',case when t.kind='text' then v.body end,'share',s.id,'shared_version',s.version_id,
      'available',t.kind='text' or (m.status='ready' and m.expires_at>now())))
      from academy_private.tasks t
      join academy_private.work w on w.task_id=t.id and w.enrollment_id=me.enrollment_id
      join lateral (select * from academy_private.versions where work_id=w.id order by number desc limit 1) v on true
      left join academy_private.media m on m.id=v.media_id and m.work_id=w.id and m.owner_id=u
      left join wonder_private.feed_posts b on b.app_id=me.app_id and b.class_id=grp and b.enrollment_id=me.enrollment_id
        and b.day=d and b.closed_at is null
      left join wonder_private.feed_shares s on s.post_id=b.id and s.task_id=t.id
      where t.course_id=me.course_id and (t.due_at at time zone 'Asia/Seoul')::date=d
        and d between me.starts_on and me.ends_on),'[]'::jsonb),
    'posts',coalesce((select jsonb_agg(jsonb_build_object('id',f.post_id,'own',f.app_id=me.app_id,
      'name',f.display_name,'posted',f.posted_at,'items',f.items,
      'comments',coalesce((select jsonb_agg(jsonb_build_object('name',a.display_name,'body',c.body,
        'sent',c.sent_at,'own',a.app_id=me.app_id) order by c.sent_at,c.id)
        from wonder_private.feed_comments c join wonder_private.feed_active a on a.enrollment_id=c.enrollment_id
        and a.class_id=grp where c.post_id=f.post_id),'[]'::jsonb))
      order by f.posted_at desc,f.post_id)
      from (select s.post_id,s.posted_at,s.display_name,s.app_id,
        jsonb_agg(jsonb_build_object('id',s.id,'title',s.title,'kind',s.kind,'body',s.body,'mime',s.mime,'bytes',s.bytes)
        order by s.title,s.id) items
        from wonder_private.feed_visible s where s.class_id=grp and s.day=d
        group by s.post_id,s.posted_at,s.display_name,s.app_id) f),'[]'::jsonb))
    into result;
  return result;
end $$;

create function public.wonder_feed(p_action text,p jsonb) returns jsonb
language sql security invoker set search_path='' as $$
  select wonder_private.daily_feed(p_action,p)
$$;
revoke all on function public.wonder_feed(text,jsonb),wonder_private.daily_feed(text,jsonb) from public,anon,authenticated;
grant execute on function public.wonder_feed(text,jsonb),wonder_private.daily_feed(text,jsonb) to authenticated;

-- 파일 경로는 인증을 확인한 서버에만 제공한다. 공유 주소만으로는 조회할 수 없다.
create function public.wonder_feed_media(p_user uuid,p_share uuid) returns jsonb
language sql stable security definer set search_path='' as $$
  select jsonb_build_object('path',s.object_path,'bytes',s.bytes)
    from wonder_private.feed_visible s
    where s.id=p_share and s.object_path is not null
      and exists(select 1 from wonder_private.feed_active a where a.member_id=p_user and a.class_id=s.class_id)
$$;
revoke all on function public.wonder_feed_media(uuid,uuid) from public,anon,authenticated;
grant execute on function public.wonder_feed_media(uuid,uuid) to service_role;
notify pgrst,'reload schema';
