// 관리자 업로드·기존 자료 준비에서만 로드한다. 학생이 여는 파일은 다시 저장하지 않는다.
import { BlendMode, PDFArray, PDFDict, PDFDocument, PDFRef, PDFStream, degrees } from './vendor/pdf-lib/pdf-lib.esm.min.js';

export const COMMON_PREFIX = 'common-a6-v2/';
export const FOOTER = '© MONC · 무단 복제·배포 금지';
let artPromise;
function loadArt() {
  if (!artPromise) artPromise = fetch(new URL('./images/lab-watermark-a6-v2.pdf', import.meta.url))
    .then(response => {
      if (!response.ok) throw new Error('워터마크 도안을 불러오지 못했어요.');
      return response.arrayBuffer();
    }).catch(error => { artPromise = null; throw error; });
  return artPromise;
}

// 여러 번 저장한 PDF에는 같은 객체 번호의 이전 세대가 남기도 한다.
// pdf-lib이 두 세대를 한 위치표에 쓰면 뒤쪽 페이지 참조 전체가 한 칸씩 밀린다.
function removeObsoleteGenerations(pdf) {
  const context = pdf.context;
  const objects = context.enumerateIndirectObjects();
  const numbers = new Set();
  const duplicates = new Set();
  for (const [ref] of objects) {
    if (numbers.has(ref.objectNumber)) duplicates.add(ref.objectNumber);
    numbers.add(ref.objectNumber);
  }
  if (!duplicates.size) return false;

  const visited = new Set();
  const pending = Object.values(context.trailerInfo);
  while (pending.length) {
    const object = pending.pop();
    if (!object || visited.has(object)) continue;
    visited.add(object);
    if (object instanceof PDFRef) pending.push(context.lookup(object));
    else if (object instanceof PDFStream) pending.push(object.dict);
    else if (object instanceof PDFDict || object instanceof PDFArray) {
      const values = object instanceof PDFDict ? object.values() : object.asArray();
      for (const value of values) pending.push(value);
    }
  }
  const activeNumbers = new Set();
  for (const [ref] of objects) {
    if (!duplicates.has(ref.objectNumber)) continue;
    if (!visited.has(ref)) context.delete(ref);
    else if (activeNumbers.has(ref.objectNumber)) throw new Error("ambiguous_pdf_reference");
    else activeNumbers.add(ref.objectNumber);
  }
  return true;
}

export async function stampPdf(bytes, artBytes) {
  // 암호화 문서를 강제로 저장하면 본문이 깨질 수 있어 업로드 단계에서 중단한다.
  const pdf = await PDFDocument.load(bytes);
  const revised = removeObsoleteGenerations(pdf);
  const [logo, footer] = await pdf.embedPdf(artBytes || await loadArt(), [0, 1]);
  const pages = pdf.getPages();
  for (const page of pages) {
    const box = page.getCropBox();
    const turn = ((page.getRotation().angle % 360) + 360) % 360;
    const sideways = turn === 90 || turn === 270;
    const w = sideways ? box.height : box.width, h = sideways ? box.width : box.height;
    // 보이는 종이의 왼쪽 아래를 기준으로 잡아 회전·재단된 원본에서도 위치를 유지한다.
    const at = (u, v) => ({
      x: box.x + (turn === 90 ? box.width-v : turn === 180 ? box.width-u : turn === 270 ? v : u),
      y: box.y + (turn === 90 ? u : turn === 180 ? box.height-v : turn === 270 ? box.height-u : v)
    });
    const lw = Math.min(w * 61/108, h * 0.82), lh = lw * logo.height/logo.width;
    const angle = 19 * Math.PI / 180;
    const x = w/2 - (lw*Math.cos(angle) - lh*Math.sin(angle))/2;
    const y = h*0.49 - (lw*Math.sin(angle) + lh*Math.cos(angle))/2;
    // 6%는 도안 안의 벡터 채움에 한 번만 적용한다.
    page.drawPage(logo, { ...at(x,y), width:lw, height:lh, rotate:degrees(turn+19),
      blendMode:BlendMode.Multiply });
    const s = Math.min(w/(108*72/25.4), h/(160*72/25.4));
    page.drawPage(footer, { ...at(w*9/108,h*5.1/192), width:footer.width*s,
      height:footer.height*s, rotate:degrees(turn), blendMode:BlendMode.Multiply });
  }
  return await pdf.save({ useObjectStreams: !revised });
}

// 모든 페이지를 학생용 PDF.js로 그려 본 뒤 검사한 바이트만 배포 경로에 쓴다.
export async function validateCommonPdf(bytes) {
  const base = new URL('./vendor/pdfjs/', import.meta.url);
  const pdfjs = await import('./vendor/pdfjs/pdf.min.mjs');
  pdfjs.GlobalWorkerOptions.workerSrc = new URL('pdf.worker.min.mjs', base).href;
  const task = pdfjs.getDocument({
    data: bytes.slice(),
    cMapUrl: new URL('cmaps/', base).href, cMapPacked: true,
    standardFontDataUrl: new URL('standard_fonts/', base).href
  });
  const canvas = document.createElement('canvas');
  try {
    const pdf = await task.promise;
    if (!pdf.numPages) throw new Error('PDF에 페이지가 없어요.');
    for (let i = 1; i <= pdf.numPages; i++) {
      const page = await pdf.getPage(i);
      const size = page.getViewport({ scale: 1 });
      const viewport = page.getViewport({ scale: Math.min(1, 480 / Math.max(size.width, size.height)) });
      canvas.width = Math.max(1, Math.ceil(viewport.width));
      canvas.height = Math.max(1, Math.ceil(viewport.height));
      // 열람용 그리기 명령을 먼저 읽고 검사용 캔버스는 화면 갱신을 기다리지 않고 그린다.
      // 관리자가 다른 탭을 보면 display 렌더의 requestAnimationFrame이 장시간 멈출 수 있다.
      await page.getOperatorList({ intent: 'display' });
      await page.render({ canvasContext: canvas.getContext('2d'), viewport, intent: 'print' }).promise;
      const content = await page.getTextContent();
      if (!content.items.map(item => item.str || '').join('').replace(/\s/g, '').includes(FOOTER.replace(/\s/g, ''))) {
        throw new Error(i + '쪽의 MONC 표시를 확인하지 못했어요.');
      }
      page.cleanup();
    }
    return pdf.numPages;
  } finally {
    canvas.width = canvas.height = 0;
    await task.destroy();
  }
}

async function hasCommonPdf(bucket, target) {
  const split = target.lastIndexOf('/');
  const name = target.slice(split + 1);
  const { data, error } = await bucket.list(target.slice(0, split), { search: name });
  if (error) throw error;
  return data.some(file => file.name === name);
}

export async function prepareCommonPdf(bucket, sourcePath, uploadedFile) {
  const target = COMMON_PREFIX + sourcePath;
  if (!uploadedFile && await hasCommonPdf(bucket, target)) return;
  let source = uploadedFile;
  if (!source) {
    const { data, error } = await bucket.download(sourcePath);
    if (error) throw error;
    source = data;
  }
  const bytes = await stampPdf(new Uint8Array(await source.arrayBuffer()));
  await validateCommonPdf(bytes);
  const { error } = await bucket.upload(target, bytes, { contentType: 'application/pdf', upsert: false });
  if (error && !await hasCommonPdf(bucket, target)) throw error;
}
