// 운영 예약에서만 호출한다. 결과는 홈페이지에서 확인하고 메일에는 영상·평가를 넣지 않는다.
export const FN_VERSION = '2026-12-04.1';
const reply = (value: unknown, status = 200) =>
  new Response(JSON.stringify(value), {
    status,
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
  });
export async function handler(req: Request): Promise<Response> {
  if (req.method !== 'POST') return reply({ error: 'method_not_allowed' }, 405);
  try {
    const body = await req.json();
    if (body.probe === true) return reply({ version: FN_VERSION });
    const key = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY'), url = Deno.env.get('SUPABASE_URL');
    if (!key || !url || req.headers.get('Authorization') !== 'Bearer ' + key || body.action !== 'scheduled') {
      return reply({ error: 'forbidden' }, 403);
    }
    const headers = { 'Content-Type': 'application/json', Authorization: 'Bearer ' + key, apikey: key };
    async function request(path: string, data?: object) {
      const r = await fetch(url + path, {
        method: data ? 'POST' : 'GET',
        headers,
        body: data ? JSON.stringify(data) : undefined,
        signal: AbortSignal.timeout(18000),
      });
      if (!r.ok) throw Error('operation_failed');
      const raw = await r.text();
      return raw ? JSON.parse(raw) : null;
    }
    const apiKey = Deno.env.get('RESEND_API_KEY'),
      from = Deno.env.get('WONDER_MAIL_FROM') || Deno.env.get('ONLINE_FEEDBACK_MAIL_FROM');
    await request('/rest/v1/rpc/wonder_refresh_reminders', {});
    let sent = 0, failed = 0;
    if (apiKey && from) {
      const jobs = await request('/rest/v1/rpc/wonder_mail_claim', {});
      for (const n of jobs) {
        let ok = false;
        try {
          const user = await request('/auth/v1/admin/users/' + encodeURIComponent(n.member));
          if (
            user.email && user.email_confirmed_at &&
            await request('/rest/v1/rpc/wonder_mail_valid', { p_id: n.id, p_lease: n.lease })
          ) {
            const link = n.training_app
              ? 'https://monc.ai.kr/wonder-training.html?app=' + encodeURIComponent(n.training_app)
              : 'https://monc.ai.kr/wonder.html?program=' + encodeURIComponent(n.slug) + '&apply=1';
            const mail = await fetch('https://api.resend.com/emails', {
              method: 'POST',
              headers: {
                Authorization: 'Bearer ' + apiKey,
                'Content-Type': 'application/json',
                'Idempotency-Key': 'monc-wonder-' + n.id,
              },
              body: JSON.stringify({
                from,
                to: [user.email],
                subject: '[MONC] ' + n.program + ' · ' + n.title,
                text: n.title + '\n\n본인 계정으로 로그인해 내용을 확인해 주세요.\n' + link,
              }),
              signal: AbortSignal.timeout(10000),
            });
            ok = mail.ok;
          }
        } catch { /* 다음 예약 실행에서 같은 알림만 재시도한다. */ }
        await request('/rest/v1/rpc/wonder_mail_result', { p_id: n.id, p_lease: n.lease, p_sent: ok });
        if (ok) sent++;
        else failed++;
      }
    }
    const cleanup = await request('/functions/v1/wonder-video', { action: 'cleanup' });
    return reply({ ok: true, sent, failed, removed: cleanup.removed, email_configured: !!(apiKey && from) });
  } catch {
    return reply({ error: 'operation_failed' }, 502);
  }
}
if (import.meta.main) Deno.serve(handler);
