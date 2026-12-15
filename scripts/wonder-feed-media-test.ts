// 외부 요청 없이 인증과 반 권한, 파일 범위 검사를 검증한다.
import { handler } from '../supabase/functions/wonder-feed-media/index.ts';

Deno.test('공유 주소만으로 파일 경로를 얻거나 다른 반의 영상을 재생할 수 없다', async () => {
  const original = globalThis.fetch;
  const user = crypto.randomUUID(), share = crypto.randomUUID(), file = user + '/' + crypto.randomUUID();
  const send = (offset: number, auth = true) => handler(new Request('https://test.invalid', {
    method: 'POST', headers: auth ? { Authorization: 'Bearer test' } : {},
    body: JSON.stringify({ share, offset, p_user: crypto.randomUUID(), path: 'ignored' }),
  }));
  const check = (ok: boolean) => { if (!ok) throw Error('권한 또는 파일 검사 실패'); };
  let member = false, authenticated = true, range = true, reads = 0;
  try {
    for (const k of ['SUPABASE_URL', 'SUPABASE_ANON_KEY', 'SUPABASE_SERVICE_ROLE_KEY']) Deno.env.set(k, 'test');
    globalThis.fetch = (url, opts) => {
      if (String(url).endsWith('/auth/v1/user')) {
        return Promise.resolve(Response.json({ id: user }, { status: authenticated ? 200 : 401 }));
      }
      if (String(url).endsWith('/rpc/wonder_feed_media')) {
        const p = JSON.parse(String(opts?.body));
        check(p.p_user === user && p.p_share === share);
        return Promise.resolve(Response.json(member ? { path: file, bytes: 4194306 } : null));
      }
      check(String(url).endsWith('/academy-media/' + file));
      check(new Headers(opts?.headers).get('Range') === 'bytes=4194304-4194305');
      reads++;
      return Promise.resolve(new Response('ok', {
        status: 206, headers: { 'Content-Range': range ? 'bytes 4194304-4194305/4194306' : 'bytes 0-1/4194306' },
      }));
    };
    check((await send(0, false)).status === 403);
    check((await send(0)).status === 403);
    member = true;
    authenticated = false;
    check((await send(0)).status === 403);
    authenticated = true;
    check((await send(2)).status === 400);
    check(reads === 0);
    const data = await send(4194304);
    check(data.status === 200 && data.headers.get('cache-control')?.includes('no-store') === true);
    check(await data.text() === 'ok');
    range = false;
    check((await send(4194304)).status === 403);
    member = false;
    check((await send(4194304)).status === 403);
    check(reads === 2);
  } finally {
    globalThis.fetch = original;
  }
});
