-- 운영에 이미 등록했다. 같은 이름으로 실행하면 기존 예약 작업을 갱신한다.
-- Vault의 monc_anon_jwt와 별도의 무작위 32바이트 토큰(monc_home_youtube_cron)을 사용한다.
-- 토큰 교체 시 새 문자열의 SHA-256을 index.ts의 verifier에 반영하고 JWT 검증을 켠 채 배포한다.
-- 확인할 때는 cron.job_run_details의 실행 결과와 site_config의 updated_at을 함께 확인한다.
select cron.schedule('monc-home-youtube-sync','*/2 * * * *', $job$
select net.http_post(
  url := 'https://apzwauiumhmsvrgffjis.supabase.co/functions/v1/home-youtube-sync',
  headers := jsonb_build_object(
    'Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name='monc_anon_jwt'),
    'x-monc-cron', (select decrypted_secret from vault.decrypted_secrets where name='monc_home_youtube_cron')
  ),
  body := '{}'::jsonb, timeout_milliseconds := 35000
) as request_id;
$job$);
