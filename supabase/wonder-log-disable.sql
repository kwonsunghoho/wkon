-- 작성 기록을 지우지 않고 일반 계정의 사용을 중지한다.
begin;
revoke execute on function public.wonder_log(text,jsonb) from authenticated;
revoke select on public.wonder_log_updates from authenticated;
commit;
-- 재개 시 위 두 문장의 revoke/from을 grant/to로 바꿔 적용한다.
