// 공개 포스터 전용. 회원 제출 자료나 첨부 문서는 변환하지 않는다.
const types = {
  'image/jpeg': {ext:'jpg', signature:/^\xff\xd8\xff/},
  'image/png': {ext:'png', signature:/^\x89PNG\r\n\x1a\n/},
  'image/webp': {ext:'webp', signature:/^RIFF[\s\S]{4}WEBP/}
};

async function encode(canvas, quality) {
  const exportAs = type => new Promise(resolve => canvas.toBlob(resolve, type, quality));
  const webp = await exportAs('image/webp');
  if (webp?.type === 'image/webp') return webp;
  // WebP 저장이 안 되는 브라우저에서도 투명 배경은 그대로 보존한다.
  const pixels = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data;
  for (let i = 3; i < pixels.length; i += 4) {
    if (pixels[i] !== 255) return webp?.type === 'image/png' ? webp : exportAs('image/png');
  }
  return exportAs('image/jpeg');
}

export async function preparePoster(file) {
  const type = types[file?.type];
  if (!type || !file.size || file.size > 8 * 1024 * 1024) {
    throw Error('8MB 이하의 JPG·PNG·WebP 포스터를 선택해 주세요.');
  }
  const header = new Uint8Array(await file.slice(0, 12).arrayBuffer());
  if (!type.signature.test(String.fromCharCode(...header))) throw Error('포스터 파일 형식을 확인해 주세요.');
  const src = URL.createObjectURL(file);
  const canvas = document.createElement('canvas');
  try {
    const image = new Image();
    image.src = src;
    try { await image.decode(); }
    catch { throw Error('이미지를 열 수 없습니다. 다른 포스터를 선택해 주세요.'); }
    const edge = Math.max(image.naturalWidth, image.naturalHeight);
    const target = 350 * 1024;
    let best;
    for (const [limit, quality] of [[1920, .84], [1600, .78], [1280, .76]]) {
      const scale = Math.min(1, limit / edge);
      canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
      canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
      const ctx = canvas.getContext('2d');
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
      const blob = await encode(canvas, quality);
      if (blob?.size && (!best || blob.size < best.size)) best = blob;
      if (best?.size <= target) break;
    }
    if (!best || best.size > 8 * 1024 * 1024) throw Error('포스터를 압축할 수 없습니다. 더 작은 파일을 선택해 주세요.');
    // 이미 작은 파일은 재압축해서 더 커지지 않게 한다. 촬영 정보가 있으면 변환본만 쓴다.
    if (edge <= 1920 && file.size <= target && file.size <= best.size) {
      const raw = new TextDecoder('latin1').decode(await file.arrayBuffer());
      if (!/Exif|eXIf|EXIF|XMP|xmpmeta|Photoshop|IPTC/.test(raw)) best = file;
    }
    return {blob:best, ext:types[best.type].ext};
  } finally {
    URL.revokeObjectURL(src);
    canvas.width = canvas.height = 0;
  }
}
