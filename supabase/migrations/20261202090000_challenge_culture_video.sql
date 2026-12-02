-- 댄특완에 기존 공통 영상 업로드·기수 예약·참여자 재생 권한을 적용한다.
create or replace function challenge_room_data.supports_challenge(p_challenge text)
returns boolean language sql immutable strict set search_path = '' as $$
  select p_challenge in ('voice', 'spinning', 'expression', 'answer', 'culture')
$$;
revoke all on function challenge_room_data.supports_challenge(text) from public, anon, authenticated;
