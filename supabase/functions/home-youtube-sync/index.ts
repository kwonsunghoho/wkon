// 몬크 공식 채널의 업로드만 읽는다. 요청자가 채널이나 저장 위치를 지정할 수 없다.
export const channel = 'UCtoSY9HL-EbxilAA_aKNbjA';
const validId = /^[a-zA-Z0-9_-]{11}$/;
const verifier = 'ee6d8af52cba452f3815ce8c5f0a8acc816eab72cb6487641ec36a4969763a7c';

function decodeXml(text: string) {
  const named: Record<string, string> = {amp:'&', lt:'<', gt:'>', quot:'"', apos:"'"};
  return text.replace(/&(amp|lt|gt|quot|apos|#\d+|#x[\da-fA-F]+);/g, (_, code) =>
    named[code] ?? String.fromCodePoint(code.startsWith('#x') ? parseInt(code.slice(2),16) : Number(code.slice(1))));
}

export function latest(xml: string, now = Date.now()) {
  if (!xml.trimEnd().endsWith('</feed>')) throw Error('invalid_list');
  const items = [];
  for (const [, entry] of xml.matchAll(/<entry>([\s\S]*?)<\/entry>/g)) {
    const id = entry.match(/<yt:videoId>([^<]+)<\/yt:videoId>/)?.[1] ?? '';
    const owner = entry.match(/<yt:channelId>([^<]+)<\/yt:channelId>/)?.[1];
    const title = decodeXml(entry.match(/<title>([^<]+)<\/title>/)?.[1] ?? '').trim();
    const date = Date.parse(entry.match(/<published>([^<]+)<\/published>/)?.[1] ?? '');
    if (owner === channel && validId.test(id) && title && date <= now) items.push({id, title, date});
  }
  const unique = new Map<string, {id: string; title: string}>();
  for (const {id, title} of items.sort((a,b) => b.date - a.date)) {
    if (!unique.has(id)) unique.set(id, {id, title});
    if (unique.size === 4) return [...unique.values()];
  }
  throw Error('incomplete_list');
}

async function sync() {
  const response = await fetch('https://www.youtube.com/feeds/videos.xml?channel_id=' + channel, {
    headers: {Accept: 'application/atom+xml, application/xml'}, signal: AbortSignal.timeout(12000), redirect: 'error'
  });
  if (!response.ok) throw Error('youtube_' + response.status);
  const videos = latest(await response.text());

  // 검증을 통과한 네 편만 한 번에 저장한다. updated_at은 마지막 정상 확인 시각이다.
  const service = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
  const result = await fetch(Deno.env.get('SUPABASE_URL') + '/rest/v1/site_config?on_conflict=key', {
    method: 'POST', redirect: 'error', signal: AbortSignal.timeout(6000),
    headers: {apikey: service, Authorization: 'Bearer ' + service, 'Content-Type': 'application/json',
      Prefer: 'resolution=merge-duplicates,return=minimal'},
    body: JSON.stringify({key: 'home_youtube_videos', value: videos})
  });
  if (!result.ok) throw Error('store_' + result.status);
  return videos.map(v => v.id);
}

export async function handler(req: Request) {
  if (req.method !== 'POST') return new Response(null, {status: 405});
  // 게이트웨이 JWT와 별도로 Vault의 예약 작업 전용 토큰도 확인한다.
  const token = req.headers.get('x-monc-cron') || '';
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token));
  const fingerprint = Array.from(new Uint8Array(hash), n => n.toString(16).padStart(2, '0')).join('');
  if (fingerprint !== verifier) return new Response(null, {status: 403});
  try {
    return Response.json({ids: await sync()});
  } catch (err) {
    const message = err instanceof Error ? err.message : '';
    const reason = /^(youtube_\d{3}|store_\d{3}|invalid_list|incomplete_list)$/.test(message) ? message : 'sync_failed';
    console.error('home-youtube-sync', reason);
    return Response.json({reason}, {status: 502});
  }
}

if (import.meta.main) Deno.serve(handler);
