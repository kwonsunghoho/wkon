// 지원 영상은 직접 이어 올리고, 재생할 때마다 지원자·심사위원의 권한을 확인한다.
import { storageId, storageLimit, videoStorage } from './storage.ts';

export const FN_VERSION = '2026-12-04.4';
const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, apikey, x-client-info, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { ...cors, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
  });
const uid = /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i;
const clip = /^[\da-f]{32}$/i;

export async function handler(req: Request): Promise<Response> {
  if (req.method === 'OPTIONS') return new Response(null, { headers: cors });
  if (req.method !== 'POST') return json({ error: '지원하지 않는 요청입니다.' }, 405);
  try {
    const b = await req.json();
    if (b.probe === true) {
      return json({
        version: FN_VERSION,
        youtube_verification: Deno.env.get('WONDER_YOUTUBE_API_KEY') ? 'automatic' : 'manual',
        file_upload: 'private_storage',
      });
    }
    const jwt = req.headers.get('authorization') || '';
    if (!jwt.startsWith('Bearer ')) return json({ error: '로그인이 필요합니다.' }, 401);
    const base = Deno.env.get('SUPABASE_URL')!;
    const callerApiKey = req.headers.get('apikey') || Deno.env.get('SUPABASE_ANON_KEY')!;
    const service = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
    async function rpc(name: string, args: object, internal = false) {
      const headers = new Headers({ apikey: internal ? service : callerApiKey, 'Content-Type': 'application/json' });
      if (!internal) headers.set('Authorization', jwt);
      else if (!service.startsWith('sb_secret_')) headers.set('Authorization', 'Bearer ' + service);
      const r = await fetch(base + '/rest/v1/rpc/' + name, {
        method: 'POST',
        headers,
        body: JSON.stringify(args),
      });
      if (!r.ok) {
        const err = await r.json().catch(() => ({}));
        throw new Error(/^[가-힣]/.test(err.message || '') ? err.message : '영상에 접근할 수 없습니다.');
      }
      const t = await r.text();
      return t ? JSON.parse(t) : null;
    }
    const call = (p_action: string, p: object) => rpc('wonder_api', { p_action, p });
    const set = (id: string, provider: string | null, state: string, duration: number | null = null) =>
      rpc('wonder_video_update', { p_id: id, p_provider: provider, p_state: state, p_duration: duration }, true);
    const storage = () => videoStorage(base, service);
    const account = Deno.env.get('WONDER_STREAM_ACCOUNT_ID');
    const secret = Deno.env.get('WONDER_STREAM_API_TOKEN');
    function stream(suffix: string, init: RequestInit = {}) {
      if (!account || !secret) throw Error('직접 업로드를 준비 중입니다. 운영자에게 문의해 주세요.');
      const headers = new Headers(init.headers);
      headers.set('Authorization', 'Bearer ' + secret);
      return fetch(
        'https://api.cloudflare.com/client/v4/accounts/' + encodeURIComponent(account) + '/stream' + suffix,
        { ...init, headers },
      );
    }
    if (b.action === 'cleanup') {
      // RPC가 운영자 또는 DB 정리 전용 역할인지 먼저 검사한다.
      const jobs = await rpc('wonder_cleanup_queue', {});
      let removed = 0;
      for (const id of jobs) {
        try {
          const object = storageId.exec(id)?.[1];
          if (object) {
            if (!await storage().remove(object)) continue;
          } else {
            if (!clip.test(id)) continue;
            const result = await stream('/' + id, { method: 'DELETE' });
            if (!result.ok && result.status !== 404) continue;
          }
          await rpc('wonder_cleanup_done', { p_provider: id }, true);
          removed++;
        } catch { /* 정리에 실패한 영상은 다음 예약 실행에서 다시 시도한다. */ }
      }
      return json({ removed, file_upload: true });
    }
    if (b.action === 'youtube' || b.action === 'prepare') {
      if (!uid.test(b.app)) return json({ error: '지원번호를 확인해 주세요.' }, 400);
      if (b.action === 'youtube') {
        if (!/^[a-zA-Z0-9_-]{11}$/.test(b.youtube_id)) return json({ error: 'YouTube 주소를 확인해 주세요.' }, 400);
        const key = Deno.env.get('WONDER_YOUTUBE_API_KEY');
        const ticket = await call('video_reserve', { app: b.app, method: 'youtube', youtube_id: b.youtube_id });
        if (!key) {
          // 링크를 접수하고 실제 재생, 공개 설정과 길이는 심사자가 원본에서 확인한다.
          await set(ticket.id, null, 'ready');
          return json({ id: ticket.id, youtube_id: b.youtube_id, state: 'ready', duration: null });
        }
        const embed = await fetch(
          'https://www.youtube.com/oembed?format=json&url=' +
            encodeURIComponent('https://www.youtube.com/watch?v=' + b.youtube_id),
        );
        if (!embed.ok) {
          return json({ error: '재생할 수 없는 링크입니다. 일부 공개와 퍼가기 허용을 확인해 주세요.' }, 422);
        }
        const check = await fetch(
          'https://www.googleapis.com/youtube/v3/videos?part=status%2CcontentDetails&id=' + b.youtube_id,
          { headers: { 'X-Goog-Api-Key': key }, signal: AbortSignal.timeout(12000) },
        );
        if (!check.ok) {
          return json({ error: 'YouTube 영상 정보를 확인하지 못했습니다. 잠시 후 다시 확인해 주세요.' }, 502);
        }
        const entry = (await check.json()).items?.[0],
          details = entry?.contentDetails,
          restriction = details?.regionRestriction;
        if (
          entry?.status?.privacyStatus !== 'unlisted' || entry.status.embeddable !== true ||
          restriction?.blocked?.includes('KR') || (restriction?.allowed && !restriction.allowed.includes('KR'))
        ) {
          return json(
            { error: 'YouTube에서 일부 공개로 설정하고 한국에서 퍼가기 재생이 가능한지 확인해 주세요.' },
            422,
          );
        }
        const parts = /^P(?:(\d+)D)?T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+(?:\.\d+)?)S)?$/.exec(details?.duration || '');
        const seconds = parts &&
          Number(parts[1] || 0) * 86400 + Number(parts[2] || 0) * 3600 + Number(parts[3] || 0) * 60 +
            Number(parts[4] || 0);
        if (!seconds || seconds > ticket.seconds) {
          return json({ error: '영상면접 제한 시간 이내의 영상을 제출해 주세요.' }, 422);
        }
        await set(ticket.id, null, 'ready', seconds);
        return json({ id: ticket.id, youtube_id: b.youtube_id, state: 'ready', duration: seconds });
      }
      if (!Number.isSafeInteger(b.bytes) || b.bytes <= 0 || b.bytes > storageLimit || b.mime !== 'video/mp4') {
        return json({ error: '압축한 MP4 영상은 50MB 이내로 올려 주세요.' }, 400);
      }
      const ticket = await call('video_reserve', { app: b.app, method: 'file', bytes: b.bytes });
      const signed = await storage().prepare(ticket.id);
      await set(ticket.id, 'storage:' + ticket.id, 'pending');
      return json({ id: ticket.id, provider: 'storage', ...signed });
    }
    if (!uid.test(b.id) || !['status', 'play'].includes(b.action)) {
      return json({ error: '영상 요청을 확인해 주세요.' }, 400);
    }
    const item = await call('video_access', { id: b.id });
    if (item.provider_id === 'storage:' + item.id) {
      const files = storage();
      if (item.state === 'pending') {
        const checked = await files.inspect(item.id);
        if (checked.state !== 'pending') await set(item.id, item.provider_id, checked.state, checked.duration);
        item.state = (await call('video_access', { id: b.id })).state;
      }
      if (b.action !== 'play' || item.state !== 'ready') return json({ id: item.id, state: item.state });
      const seconds = Math.min(600, Math.floor((Date.parse(item.expires_at) - Date.now()) / 1000));
      if (seconds < 1) throw Error('영상 보관 기간이 끝났습니다.');
      return json({ id: item.id, state: 'ready', kind: 'file', url: await files.sign(item.id, seconds) });
    }
    if (!clip.test(item.provider_id || '')) throw Error('업로드한 영상을 찾을 수 없습니다.');
    const info = await stream('/' + item.provider_id);
    if (!info.ok) throw Error('영상 상태를 확인하지 못했습니다. 다시 시도해 주세요.');
    const { result } = await info.json();
    if (result.requireSignedURLs !== true) throw Error('영상 비공개 설정을 확인하고 있습니다.');
    const state = result.status?.state === 'error'
      ? 'error'
      : result.readyToStream
      ? 'ready'
      : ['queued', 'inprogress', 'live-inprogress'].includes(result.status?.state)
      ? 'processing'
      : 'pending';
    await set(item.id, item.provider_id, state, typeof result.duration === 'number' ? result.duration : null);
    const checked = await call('video_access', { id: b.id });
    if (b.action !== 'play' || checked.state !== 'ready') return json({ id: item.id, state: checked.state });
    const exp = Math.min(Math.floor(Date.now() / 1000) + 600, Math.floor(Date.parse(item.expires_at) / 1000));
    const token = await stream('/' + item.provider_id + '/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ exp }),
    });
    if (!token.ok) throw Error('재생 권한을 다시 확인해 주세요.');
    const { result: signed } = await token.json();
    const host = new URL(result.preview).hostname;
    if (!/^customer-[a-z0-9]+\.cloudflarestream\.com$/i.test(host) || !signed.token) {
      throw Error('영상 재생 주소를 확인하지 못했습니다.');
    }
    return json({
      id: item.id,
      state: 'ready',
      url: 'https://' + host + '/' + encodeURIComponent(signed.token) + '/iframe',
    });
  } catch (e) {
    return json({
      error: e instanceof Error && /^[가-힣]/.test(e.message)
        ? e.message
        : '영상을 처리하지 못했습니다. 다시 시도해 주세요.',
    }, 400);
  }
}
if (import.meta.main) Deno.serve(handler);
