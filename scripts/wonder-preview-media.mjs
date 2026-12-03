import fs from 'node:fs/promises';

export const examplePlayer =
  '<!doctype html><html lang="ko"><meta charset="utf-8"><title>MONC 재생 검토</title><style>html,body,video{margin:0;width:100%;height:100%;display:block;background:#162a45}</style><video controls playsinline preload="auto" aria-label="8초 검토용 영상" src="/preview-media.mp4"></video></html>';
let video;
export async function mediaRange(range) {
  video ??= await fs.readFile(new URL('./fixtures/wonder-review-sample.mp4', import.meta.url));
  const headers = { 'Content-Type': 'video/mp4', 'Accept-Ranges': 'bytes', 'Cache-Control': 'no-store' };
  if (!range) return { status: 200, headers, body: video };
  const match = /^bytes=(\d+)-(\d*)$/.exec(range);
  const start = match ? Number(match[1]) : NaN;
  const end = match?.[2] ? Math.min(Number(match[2]), video.length - 1) : video.length - 1;
  if (!Number.isSafeInteger(start) || start > end) {
    return { status: 416, headers: { ...headers, 'Content-Range': 'bytes */' + video.length }, body: Buffer.alloc(0) };
  }
  return {
    status: 206,
    headers: {
      ...headers,
      'Content-Range': 'bytes ' + start + '-' + end + '/' + video.length,
      'Content-Length': String(end - start + 1),
    },
    body: video.subarray(start, end + 1),
  };
}
