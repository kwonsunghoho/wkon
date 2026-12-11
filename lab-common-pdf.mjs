// 관리자 업로드·기존 자료 준비에서만 로드한다. 학생이 여는 파일은 다시 저장하지 않는다.
import { PDFArray, PDFDict, PDFDocument, PDFRef, PDFStream, StandardFonts, rgb, degrees } from './vendor/pdf-lib/pdf-lib.esm.min.js';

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

export async function stampPdf(bytes) {
  // 암호화 문서를 강제로 저장하면 본문이 깨질 수 있어 업로드 단계에서 중단한다.
  const pdf = await PDFDocument.load(bytes);
  const revised = removeObsoleteGenerations(pdf);
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const pages = pdf.getPages();
  for (const page of pages) {
    const { width, height } = page.getSize();
    // 대각선 큰 글씨 — 화면 캡처로도 같이 찍힌다
    page.drawText("MONC", {
      x: width * 0.08,
      y: height * 0.34,
      size: Math.max(12, Math.min(26, width / 22)),
      font,
      color: rgb(0.11, 0.23, 0.42),
      opacity: 0.13,
      rotate: degrees(32),
    });
    // 하단 고정 줄 — 대각선을 잘라내도 남는다
    page.drawText("MONC", {
      x: 24,
      y: 16,
      size: 8,
      font,
      color: rgb(0.11, 0.23, 0.42),
      opacity: 0.42,
    });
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
      if (!content.items.some(item => item.str?.trim() === 'MONC')) {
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
  const target = 'common-v1/' + sourcePath;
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
