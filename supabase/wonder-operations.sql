-- 두 함수의 프로브와 발신 계정을 검증한 뒤 운영자가 예약을 연결한다.
begin;
create extension if not exists pg_cron with schema pg_catalog;
create extension if not exists pg_net with schema extensions;
create or replace function public.monc_run_wonder_operations() returns bigint language plpgsql security definer set search_path='' as $$
declare k text; job bigint;
begin
  select decrypted_secret into k from vault.decrypted_secrets where name='monc_lab_cleanup_service_role';
  if nullif(k,'') is null then raise exception '기존 운영 예약 인증을 확인해 주세요.'; end if;
  select net.http_post(url:='https://apzwauiumhmsvrgffjis.supabase.co/functions/v1/wonder-operations',
    headers:=jsonb_build_object('Authorization','Bearer '||k,'apikey',k,'Content-Type','application/json'),
    body:='{"action":"scheduled"}'::jsonb,timeout_milliseconds:=120000) into job;
  return job;
end $$;
revoke all on function public.monc_run_wonder_operations() from public,anon,authenticated;
grant execute on function public.monc_run_wonder_operations() to service_role;
select cron.schedule('monc-wonder-operations','*/5 * * * *','select public.monc_run_wonder_operations();');
commit;
