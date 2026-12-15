// Verify JWT ON. 공유 파일을 읽을 때마다 로그인과 현재 반을 확인한다.
// 다운로드 경로나 서명 URL은 브라우저로 보내지 않는다.
export const FN_VERSION = '2026-12-15a';
const headers = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, apikey, x-client-info, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Cache-Control': 'private, no-store',
  'X-Content-Type-Options': 'nosniff',
};
const json = (value: unknown, status: number) =>
  Response.json(value, { status, headers });
const unavailable = () => json({ error: 'unavailable' }, 403);
const chunk = 4 * 1024 * 1024;
const uuid = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i;

export async function handler(req: Request): Promise<Response> {
  if (req.method === 'OPTIONS') return new Response(null, { headers });
  if (req.method !== 'POST') return json({ error: 'method' }, 405);
  try {
    const body = await req.json();
    if (body.probe === true) return json({ version: FN_VERSION, chunk }, 200);
    const auth = req.headers.get('Authorization');
    if (!auth || !/^Bearer \S+$/i.test(auth)) return unavailable();
    const { share, offset } = body;
    if (typeof share !== 'string' || !uuid.test(share) || !Number.isSafeInteger(offset) || offset < 0 || offset % chunk) {
      return json({ error: 'invalid' }, 400);
    }
    const url = Deno.env.get('SUPABASE_URL')!;
    const key = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
    const service = { apikey: key, Authorization: 'Bearer ' + key };
    const user = await fetch(url + '/auth/v1/user', {
      headers: { apikey: Deno.env.get('SUPABASE_ANON_KEY')!, Authorization: auth }, redirect: 'error',
    });
    if (!user.ok) return unavailable();
    const { id } = await user.json();
    if (!uuid.test(id)) return unavailable();
    const check = await fetch(url + '/rest/v1/rpc/wonder_feed_media', {
      method: 'POST', headers: { ...service, 'Content-Type': 'application/json' }, redirect: 'error',
      body: JSON.stringify({ p_user: id, p_share: share }),
    });
    if (!check.ok) return unavailable();
    const file = await check.json();
    if (!file || typeof file.path !== 'string' || file.path.split('/').length !== 2 ||
      !file.path.split('/').every((s: string) => uuid.test(s)) ||
      !Number.isSafeInteger(file.bytes) || file.bytes > 52428800 || offset >= file.bytes) return unavailable();
    const end = Math.min(file.bytes, offset + chunk) - 1;
    const media = await fetch(url + '/storage/v1/object/authenticated/academy-media/' + file.path, {
      headers: { ...service, Range: 'bytes=' + offset + '-' + end }, redirect: 'error', signal: req.signal,
    });
    const full = media.status === 200 && offset === 0 && end + 1 === file.bytes;
    const partial = media.status === 206 &&
      media.headers.get('Content-Range') === 'bytes ' + offset + '-' + end + '/' + file.bytes;
    if (!full && !partial) {
      await media.body?.cancel();
      return unavailable();
    }
    return new Response(media.body, { headers: { ...headers, 'Content-Type': 'application/octet-stream' } });
  } catch {
    return json({ error: 'unavailable' }, 502);
  }
}

if (import.meta.main) Deno.serve(handler);
