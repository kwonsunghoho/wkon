import fs from 'node:fs/promises';

export const examplePlayer =
  '<!doctype html><html lang="ko"><meta charset="utf-8"><title>MONC 재생 검토</title><style>html,body,video{margin:0;width:100%;height:100%;display:block;background:#162a45}</style><video controls playsinline preload="auto" aria-label="8초 검토용 영상" src="/preview-media.mp4"></video></html>';
let video;
export async function mediaRange(range, bytes, mime = 'video/mp4') {
  video ??= await fs.readFile(new URL('./fixtures/wonder-review-sample.mp4', import.meta.url));
  const data = bytes || video;
  const headers = { 'Content-Type': mime, 'Accept-Ranges': 'bytes', 'Cache-Control': 'no-store' };
  if (!range) return { status: 200, headers, body: data };
  const match = /^bytes=(\d+)-(\d*)$/.exec(range);
  const start = match ? Number(match[1]) : NaN;
  const end = match?.[2] ? Math.min(Number(match[2]), data.length - 1) : data.length - 1;
  if (!Number.isSafeInteger(start) || start > end) {
    return { status: 416, headers: { ...headers, 'Content-Range': 'bytes */' + data.length }, body: Buffer.alloc(0) };
  }
  return {
    status: 206,
    headers: {
      ...headers,
      'Content-Range': 'bytes ' + start + '-' + end + '/' + data.length,
      'Content-Length': String(end - start + 1),
    },
    body: data.subarray(start, end + 1),
  };
}
