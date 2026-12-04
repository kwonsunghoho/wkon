-- 지원 영상은 학원·챌린지 영상과 분리하고, 서버가 서명한 주소로만 열 수 있다.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('wonder-applications', 'wonder-applications', false, 52428800, array['video/mp4']);

-- 다른 기능의 넓은 Storage 정책에도 이 버킷이 포함되지 않도록 막는다.
create policy wonder_video_private on storage.objects as restrictive
  for all to anon, authenticated
  using (bucket_id <> 'wonder-applications')
  with check (bucket_id <> 'wonder-applications');
