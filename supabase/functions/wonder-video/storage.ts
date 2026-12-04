import { createClient } from 'npm:@supabase/supabase-js@2.118.0';
import { Input, MP4, UrlSource } from 'npm:mediabunny@1.66.5';

const bucket = 'wonder-applications';
export const storageLimit = 50 * 1024 * 1024;
export const storageId = /^storage:([\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12})$/i;

export function videoStorage(url: string, key: string) {
  const files = createClient(url, key, { auth: { persistSession: false } }).storage.from(bucket);
  const path = (id: string) => `${id}.mp4`;

  async function sign(id: string, seconds: number) {
    const { data, error } = await files.createSignedUrl(path(id), seconds);
    if (error || !data?.signedUrl) throw Error('영상 재생 주소를 확인하지 못했습니다.');
    return data.signedUrl;
  }

  return {
    async prepare(id: string) {
      const object = path(id);
      const { data, error } = await files.createSignedUploadUrl(object, { upsert: false });
      if (error || !data?.token) throw Error('파일 업로드를 시작하지 못했습니다. 잠시 후 다시 시도해 주세요.');
      return { endpoint: url.replace('.supabase.co', '.storage.supabase.co') + '/storage/v1/upload/resumable/sign',
        bucket, path: object, token: data.token };
    },
    async inspect(id: string) {
      const { data, error } = await files.info(path(id));
      if (!data || error) return { state: 'pending' };
      const size = Number(data.size);
      if (!Number.isSafeInteger(size) || size < 1 || size > storageLimit) return { state: 'error' };
      const signed = await sign(id, 60);
      let received = 0;
      const source = new UrlSource(signed, {
        maxCacheSize: 4 * 1024 * 1024, getRetryDelay: () => null,
        fetchFn: async (url, init) => {
          const response = await fetch(url, { ...init, signal: AbortSignal.timeout(10000) });
          if (!response.body || !response.ok) return response;
          const bounded = response.body.pipeThrough(new TransformStream<Uint8Array, Uint8Array>({
            transform(chunk, controller) {
              received += chunk.byteLength;
              if (received > 12 * 1024 * 1024) throw Error('video metadata limit');
              controller.enqueue(chunk);
            },
          }));
          return new Response(bounded, { status: response.status, headers: response.headers });
        },
      });
      const input = new Input({ source, formats: [MP4] });
      try {
        const [video, audio, duration] = await Promise.all([
          input.getPrimaryVideoTrack(), input.getPrimaryAudioTrack(), input.computeDuration(),
        ]);
        if (!Number.isFinite(duration) || duration <= 0 || await video?.getCodec() !== 'avc' || await audio?.getCodec() !== 'aac') {
          return { state: 'error' };
        }
        return { state: 'ready', duration };
      } catch {
        return { state: 'error' };
      } finally {
        input.dispose();
      }
    },
    sign,
    async remove(id: string) {
      const { error } = await files.remove([path(id)]);
      return !error;
    },
  };
}
