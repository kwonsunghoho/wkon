import { handler as video } from '../supabase/functions/wonder-video/index.ts';
import { handler as operations } from '../supabase/functions/wonder-operations/index.ts';

const id = '00000000-0000-4000-8000-000000000001', clip = '0123456789abcdef0123456789abcdef';
const env = {
  SUPABASE_URL: 'https://db.invalid',
  SUPABASE_ANON_KEY: 'test-anon',
  SUPABASE_SERVICE_ROLE_KEY: 'test-service',
  WONDER_STREAM_ACCOUNT_ID: 'test-account',
  WONDER_STREAM_API_TOKEN: 'test-stream',
  WONDER_YOUTUBE_API_KEY: 'test-video-api',
  RESEND_API_KEY: 'test-mail',
  WONDER_MAIL_FROM: 'qa@example.invalid',
};
const payload = (data: unknown) => Response.json(data);
const post = (handler: (r: Request) => Promise<Response>, body: object, bearer = 'test-member') =>
  handler(
    new Request('https://local.invalid', {
      method: 'POST',
      headers: bearer ? { Authorization: 'Bearer ' + bearer } : {},
      body: JSON.stringify(body),
    }),
  );
function eq(a: unknown, b: unknown) {
  if (JSON.stringify(a) !== JSON.stringify(b)) {
    throw Error('예상 ' + JSON.stringify(b) + ' / 실제 ' + JSON.stringify(a));
  }
}
async function isolated(mock: (req: Request) => Response | Promise<Response>, fn: () => Promise<void>) {
  const original = globalThis.fetch, previous = new Map<string, string | undefined>();
  for (const [k, v] of Object.entries(env)) {
    previous.set(k, Deno.env.get(k));
    Deno.env.set(k, v);
  }
  try {
    globalThis.fetch = (input, init) => Promise.resolve(mock(new Request(input, init)));
    await fn();
  } finally {
    globalThis.fetch = original;
    for (const [k, v] of previous) {
      if (v === undefined) Deno.env.delete(k);
      else Deno.env.set(k, v);
    }
  }
}
Deno.test('기존 외부 저장 영상의 변환 확인과 만료 재생권', async () => {
  let state = 'pending', ready = false, isPrivate = true, tokenCount = 0;
  const calls: string[] = [];
  const expires = new Date(Date.now() + 60 * 86400000).toISOString();
  await isolated(async (req) => {
    const u = new URL(req.url), path = u.pathname, jwt = req.headers.get('Authorization');
    if (u.host === 'db.invalid' && path.endsWith('/wonder_api')) {
      eq(jwt, 'Bearer test-member');
      const { p_action } = await req.json();
      calls.push(p_action);
      return payload({ id, provider_id: clip, state, expires_at: expires });
    }
    if (u.host === 'db.invalid' && path.endsWith('/wonder_video_update')) {
      eq(jwt, 'Bearer test-service');
      const p = await req.json();
      eq(p.p_provider, clip);
      state = p.p_state;
      return payload(null);
    }
    eq(u.host, 'api.cloudflare.com');
    eq(jwt, 'Bearer test-stream');
    if (path.endsWith('/token')) {
      const { exp } = await req.json();
      eq(exp > Math.floor(Date.now() / 1000) && exp <= Math.floor(Date.now() / 1000) + 600, true);
      tokenCount++;
      return payload({ result: { token: 'short-signed-token' } });
    }
    eq(path.endsWith('/' + clip), true);
    return payload({
      result: {
        preview: 'https://customer-abc.cloudflarestream.com/' + clip + '/watch',
        requireSignedURLs: isPrivate,
        readyToStream: ready,
        status: { state: ready ? 'ready' : 'queued' },
        duration: 28,
      },
    });
  }, async () => {
    eq((await post(video, { action: 'prepare', app: id, bytes: 8000 }, '')).status, 401);
    eq((await post(video, { action: 'prepare', app: id, bytes: -1 })).status, 400);
    eq(calls.length, 0);
    eq((await (await post(video, { action: 'status', id })).json()).state, 'processing');
    eq((await (await post(video, { action: 'play', id })).json()).url, undefined);
    eq(tokenCount, 0);
    isPrivate = false;
    ready = true;
    eq((await post(video, { action: 'play', id })).status, 400);
    eq(tokenCount, 0);
    isPrivate = true;
    const played = await (await post(video, { action: 'play', id })).json();
    eq(played.url, 'https://customer-abc.cloudflarestream.com/short-signed-token/iframe');
    eq(tokenCount, 1);
  });
});
Deno.test('비공개 저장소 업로드 서명, 실제 MP4 검사와 제한된 재생 주소', async () => {
  const file = await Deno.readFile(new URL('./fixtures/wonder-review-sample.mp4', import.meta.url));
  const provider = 'storage:' + id;
  const object = `wonder-applications/${id}.mp4`;
  const signed = `/object/sign/${object}?token=fixture`;
  const expires = new Date(Date.now() + 2 * 86400000).toISOString();
  let state = 'pending', uploaded = false, duration = 0, allowed = true;
  await isolated(async (req) => {
    const url = new URL(req.url), p = url.pathname;
    if (p.endsWith('/wonder_api')) {
      const args = await req.json();
      if (!allowed) return Response.json({ message: '영상을 열 권한이 없습니다.' }, { status: 403 });
      if (args.p_action === 'video_reserve') {
        eq(args.p.bytes, file.length);
        return payload({ id, seconds: 180 });
      }
      return payload({ id, provider_id: provider, state, expires_at: expires });
    }
    if (p.endsWith('/wonder_video_update')) {
      const update = await req.json();
      eq(update.p_provider, provider);
      state = update.p_state;
      duration = update.p_duration;
      return payload(null);
    }
    if (p.endsWith('/object/upload/sign/' + object)) return payload({ url: `/object/upload/sign/${object}?token=upload` });
    if (p.endsWith('/object/info/' + object)) {
      return uploaded ? payload({ size: file.length }) : new Response(null, { status: 404 });
    }
    if (p.endsWith('/object/sign/' + object) && req.method === 'POST') {
      const { expiresIn } = await req.json();
      eq(expiresIn > 0 && expiresIn <= 600, true);
      return payload({ signedURL: signed });
    }
    if (p.endsWith('/object/sign/' + object)) {
      const match = /^bytes=(\d+)-(\d*)$/.exec(req.headers.get('range') ?? '');
      const start = Number(match?.[1] || 0);
      const end = Math.min(Number(match?.[2] || file.length - 1), file.length - 1);
      const bytes = file.slice(start, end + 1);
      return new Response(bytes, { status: match ? 206 : 200, headers: {
        'Content-Type': 'video/mp4', 'Content-Length': String(bytes.length),
        'Content-Range': `bytes ${start}-${end}/${file.length}`,
      } });
    }
    throw Error(`예상 밖 요청 ${req.method} ${p}`);
  }, async () => {
    Deno.env.delete('WONDER_STREAM_ACCOUNT_ID');
    Deno.env.delete('WONDER_STREAM_API_TOKEN');
    const ticket = await (await post(video, { action: 'prepare', app: id, bytes: file.length, mime: 'video/mp4' })).json();
    eq(ticket, { id, provider: 'storage', endpoint: 'https://db.invalid/storage/v1/upload/resumable/sign',
      bucket: 'wonder-applications', path: `${id}.mp4`, token: 'upload' });
    eq((await (await post(video, { action: 'status', id })).json()).state, 'pending');
    uploaded = true;
    eq((await (await post(video, { action: 'status', id })).json()).state, 'ready');
    eq(duration > 0, true);
    const played = await (await post(video, { action: 'play', id })).json();
    eq(played, { id, state: 'ready', kind: 'file', url: 'https://db.invalid/storage/v1' + signed });
    allowed = false;
    eq((await post(video, { action: 'play', id })).status, 400);
  });
});
Deno.test('일부 공개 링크 검증 실패 및 공급자 만료 파일 정리', async () => {
  let confirmed = 0, deleted = 0;
  await isolated(async (req) => {
    const u = new URL(req.url);
    if (u.hostname === 'www.youtube.com') return new Response(null, { status: 404 });
    if (u.pathname.endsWith('/wonder_api')) return payload({ id });
    if (u.pathname.endsWith('/wonder_cleanup_queue')) {
      eq(req.headers.get('apikey'), 'scheduler-key');
      eq(req.headers.get('Authorization'), 'Bearer scheduler-key');
      return payload([clip, 'invalid']);
    }
    if (u.pathname.endsWith('/wonder_cleanup_done')) {
      eq(req.headers.get('apikey'), 'sb_secret_fixture');
      eq(req.headers.get('Authorization'), null);
      eq((await req.json()).p_provider, clip);
      confirmed++;
      return payload(null);
    }
    if (u.hostname === 'api.cloudflare.com' && req.method === 'DELETE') {
      deleted++;
      return new Response(null, { status: 404 });
    }
    throw Error('예상 밖 요청');
  }, async () => {
    eq((await post(video, { action: 'youtube', app: id, youtube_id: '123456789ab' })).status, 422);
    eq((await post(video, { action: 'youtube', app: id, youtube_id: 'bad' })).status, 400);
    Deno.env.set('SUPABASE_SERVICE_ROLE_KEY', 'sb_secret_fixture');
    const cleanup = await video(new Request('https://local.invalid', {
      method: 'POST',
      headers: { Authorization: 'Bearer scheduler-key', apikey: 'scheduler-key' },
      body: JSON.stringify({ action: 'cleanup' }),
    }));
    eq(await cleanup.json(), { removed: 1, file_upload: true });
    eq(confirmed, 1);
    eq(deleted, 1);
  });
});
Deno.test('예약 알림은 인증된 주소로만 발송하고 같은 작업 키로 응답을 기록', async () => {
  const deliveries: string[] = [], results: boolean[] = [];
  let schedulerKey = 'test-service';
  await isolated(async (req) => {
    const u = new URL(req.url);
    if (u.hostname === 'api.resend.com') {
      const mail = await req.json();
      eq(req.headers.get('Idempotency-Key'), 'monc-wonder-one');
      eq(mail.to, ['fixture@example.invalid']);
      eq(mail.text.includes('https://monc.ai.kr/wonder.html?program=sample'), true);
      deliveries.push(mail.text);
      return payload({ id: 'receipt' });
    }
    eq(u.hostname, 'db.invalid');
    if (u.pathname.endsWith('/wonder_refresh_reminders')) {
      const claimed = req.headers.get('apikey');
      eq(req.headers.get('Authorization'), 'Bearer ' + claimed);
      return ['test-service', 'rotated-scheduler'].includes(claimed || '')
        ? payload(0)
        : new Response(null, { status: 403 });
    }
    eq(req.headers.get('Authorization'), 'Bearer ' + schedulerKey);
    eq(req.headers.get('apikey'), schedulerKey);
    if (u.pathname.endsWith('/wonder_mail_valid')) return payload(true);
    if (u.pathname.endsWith('/wonder_mail_claim')) {
      return payload(
        ['one', 'two'].map((id, i) => ({
          id,
          member: 'm' + i,
          lease: 'lock',
          slug: 'sample',
          program: '검수 기수',
          title: '1차 전형 결과 발표',
        })),
      );
    }
    if (u.pathname.includes('/auth/v1/admin/users/')) {
      return payload({
        email: 'fixture@example.invalid',
        email_confirmed_at: u.pathname.endsWith('m0') ? '2026-01-01' : null,
      });
    }
    if (u.pathname.endsWith('/wonder_mail_result')) {
      results.push((await req.json()).p_sent);
      return payload(null);
    }
    if (u.pathname.endsWith('/wonder-video')) return payload({ removed: 2, file_upload: true });
    throw Error('예상 밖 요청');
  }, async () => {
    eq((await post(operations, { action: 'scheduled' })).status, 403);
    const first = await (await post(operations, { action: 'scheduled' }, 'test-service')).json();
    eq(first, {
      ok: true,
      sent: 1,
      failed: 1,
      removed: 2,
      email_configured: true,
      video_methods_configured: { file: true, youtube: true },
    });
    eq(deliveries.length, 1);
    eq(results, [true, false]);
    Deno.env.delete('RESEND_API_KEY');
    Deno.env.delete('WONDER_STREAM_API_TOKEN');
    Deno.env.delete('WONDER_YOUTUBE_API_KEY');
    schedulerKey = 'rotated-scheduler';
    const second = await (await post(operations, { action: 'scheduled' }, schedulerKey)).json();
    eq(second.email_configured, false);
    eq(second.video_methods_configured, { file: true, youtube: false });
    eq(second.removed, 2);
    eq(deliveries.length, 1);
  });
});
Deno.test('일부 공개·퍼가기·영상 길이를 확인한 링크만 접수', async () => {
  let privacy = 'public', duration = 'PT1M32S', recorded = 0;
  await isolated(async (req) => {
    const u = new URL(req.url);
    if (u.hostname === 'www.youtube.com') return payload({});
    if (u.hostname === 'www.googleapis.com') {
      eq(req.headers.get('X-Goog-Api-Key'), 'test-video-api');
      return payload({
        items: [{ status: { privacyStatus: privacy, embeddable: true }, contentDetails: { duration } }],
      });
    }
    if (u.pathname.endsWith('/wonder_api')) return payload({ id, seconds: 90 });
    if (u.pathname.endsWith('/wonder_video_update')) {
      recorded = (await req.json()).p_duration;
      return payload(null);
    }
    throw Error('예상 밖 요청');
  }, async () => {
    const b = { action: 'youtube', app: id, youtube_id: '123456789ab' };
    eq((await post(video, b)).status, 422);
    privacy = 'unlisted';
    eq((await post(video, b)).status, 422);
    eq(recorded, 0);
    duration = 'PT1M30S';
    eq((await post(video, b)).status, 200);
    eq(recorded, 90);
  });
});
