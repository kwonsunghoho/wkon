-- 원더로그 P-3. 반 피드, 일일 미션, 모집 심사와 분리한다.
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values ('wonder-log-videos','wonder-log-videos',false,52428800,array['video/mp4','video/webm']);

create table wonder_private.log_videos (
  id uuid primary key default gen_random_uuid(),
  app uuid not null references wonder_private.log_books(app) on delete cascade,
  student uuid not null,
  path text not null unique,
  bytes bigint not null check(bytes between 1 and 52428800),
  mime text not null check(mime in ('video/mp4','video/webm')),
  created_at timestamptz not null default now(),
  ready_at timestamptz,
  retired_at timestamptz
);
alter table wonder_private.log_videos enable row level security;
revoke all on wonder_private.log_videos from public,anon,authenticated;
create unique index log_video_current on wonder_private.log_videos(app)
  where ready_at is not null and retired_at is null;
create index log_video_owner on wonder_private.log_videos(app,student);

-- 서명 URL·목록·덮어쓰기 금지. 재생 파일을 요청할 때마다 현재 배정과 동의를 검사한다.
create function wonder_private.log_video_access(object_name text, writing boolean)
returns boolean language sql stable security definer set search_path='' as $$
  select exists (
    select 1 from wonder_private.log_videos v
    join wonder_private.log_members m on m.app=v.app and m.student=v.student
    where v.path=object_name and wonder_private.log_allowed(v.app)
      and case
        when writing then storage.allow_only_operation('storage.object.upload')
          and auth.uid()=v.student and m.editable and v.retired_at is null
          and v.ready_at is null and v.created_at>now()-interval '1 hour'
        when storage.allow_only_operation('storage.object.get_authenticated') then
          v.ready_at is not null and v.retired_at is null
        when storage.allow_only_operation('storage.object.delete_many') then
          auth.uid()=v.student and m.editable and v.retired_at is not null
        else false end
  )
$$;
revoke all on function wonder_private.log_video_access(text,boolean) from public,anon;
grant execute on function wonder_private.log_video_access(text,boolean) to authenticated;

create policy log_video_anon on storage.objects as restrictive for all to anon
  using(bucket_id <> 'wonder-log-videos') with check(bucket_id <> 'wonder-log-videos');
create policy log_video_guard on storage.objects as restrictive for all to authenticated
  using(case when bucket_id='wonder-log-videos' then wonder_private.log_video_access(name,false) else true end)
  with check(case when bucket_id='wonder-log-videos' then wonder_private.log_video_access(name,true) else true end);
create policy log_video_immutable on storage.objects as restrictive for update to authenticated
  using(bucket_id <> 'wonder-log-videos') with check(bucket_id <> 'wonder-log-videos');
create policy log_video_insert on storage.objects for insert to authenticated
  with check(bucket_id='wonder-log-videos');
create policy log_video_select on storage.objects for select to authenticated
  using(bucket_id='wonder-log-videos');
create policy log_video_delete on storage.objects for delete to authenticated
  using(bucket_id='wonder-log-videos' and storage.allow_only_operation('storage.object.delete_many'));

create function wonder_private.log_video_api(act text,p jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  b uuid:=(p->>'app')::uuid;
  u uuid:=auth.uid();
  m record;
  f wonder_private.log_videos%rowtype;
  key_id uuid;
  result jsonb;
begin
  if u is null or not wonder_private.log_allowed(b) then raise exception 'access' using errcode='42501'; end if;
  select * into strict m from wonder_private.log_members where app=b;
  if act in ('prepare','commit') then
    if u<>m.student or not m.editable then raise exception 'access' using errcode='42501'; end if;
    -- 파일 교체 중에도 마지막 성공본을 유지한다. 다른 탭에서 새로 시작한 업로드가 우선한다.
    perform 1 from wonder_private.log_books where app=b for update;
    if act='prepare' then
      if coalesce(p->>'mime','') not in ('video/mp4','video/webm')
        or coalesce((p->>'bytes')::bigint,0) not between 1 and 52428800 then
        raise exception 'invalid video' using errcode='22023';
      end if;
      update wonder_private.log_videos set retired_at=now() where app=b and ready_at is null and retired_at is null;
      key_id:=gen_random_uuid();
      insert into wonder_private.log_videos(id,app,student,path,bytes,mime)
      values (key_id,b,u,b::text||'/'||key_id::text||case p->>'mime' when 'video/mp4' then '.mp4' else '.webm' end,
              (p->>'bytes')::bigint,p->>'mime') returning * into f;
      return jsonb_build_object('id',f.id,'path',f.path);
    end if;
    select v.* into f from wonder_private.log_videos v
    join storage.objects o on o.bucket_id='wonder-log-videos' and o.name=v.path and o.owner_id=u::text
    where v.id=(p->>'id')::uuid and v.app=b and v.student=u and v.retired_at is null
      and (v.ready_at is not null or v.created_at>now()-interval '1 hour')
      and o.metadata->>'mimetype'=v.mime and (o.metadata->>'size')::bigint=v.bytes;
    if not found then raise exception 'file not ready' using errcode='22023'; end if;
    if f.ready_at is null then
      update wonder_private.log_videos set retired_at=now() where app=b and retired_at is null and id<>f.id;
      update wonder_private.log_videos set ready_at=now() where id=f.id;
    end if;
  elsif act is distinct from 'get' then
    raise exception 'action' using errcode='22023';
  end if;
  result:=jsonb_build_object(
    'video',(select jsonb_build_object('id',v.id,'path',v.path,'mime',v.mime,'bytes',v.bytes,'at',v.ready_at)
      from wonder_private.log_videos v where v.app=b and v.student=m.student and v.retired_at is null and v.ready_at is not null),
    'original',case when u=m.student and m.editable then (
      select jsonb_build_object('id',v.id,'at',v.uploaded_at) from wonder_private.applications a
      join wonder_private.videos v on v.app_id=a.id and v.id=a.video_id
      join storage.objects o on o.bucket_id='wonder-applications' and o.name=v.id::text||'.mp4'
      where a.id=b and a.member_id=u and v.state='ready' and v.expires_at>now() and v.uploaded_at is not null
        and v.provider_id='storage:'||v.id::text) end);
  if act='commit' then
    result:=result||jsonb_build_object('cleanup',coalesce((select jsonb_agg(old.path) from (
      select v.path from wonder_private.log_videos v join storage.objects o on o.bucket_id='wonder-log-videos' and o.name=v.path
      where v.app=b and v.student=u and v.retired_at is not null limit 10) old),'[]'::jsonb));
  end if;
  return result;
end $$;
revoke all on function wonder_private.log_video_api(text,jsonb) from public,anon;
grant execute on function wonder_private.log_video_api(text,jsonb) to authenticated;
create function public.wonder_log_video(act text,p jsonb)
returns jsonb language sql security invoker set search_path='' as $$
  select wonder_private.log_video_api(act,p)
$$;
revoke all on function public.wonder_log_video(text,jsonb) from public,anon;
grant execute on function public.wonder_log_video(text,jsonb) to authenticated;
