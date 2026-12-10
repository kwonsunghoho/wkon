// Node 24+, pdf-lib@1.17.1, @napi-rs/canvas 설치 후 node scripts/lab-pdf-watermark-regression.mjs
// 증분 저장으로 1번 객체를 재사용하는 공개 가능한 한 쪽짜리 문서만 메모리에서 만든다.
import assert from 'node:assert/strict';
import { createRequire, registerHooks } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { getDocument, GlobalWorkerOptions } from '../vendor/pdfjs/pdf.min.mjs';

const require = createRequire(import.meta.url);
const { createCanvas } = require('@napi-rs/canvas');
const { PDFDocument } = require('pdf-lib');
assert.equal(require('pdf-lib/package.json').version, '1.17.1');
GlobalWorkerOptions.workerSrc = new URL('../vendor/pdfjs/pdf.worker.min.mjs', import.meta.url).href;

// 실제 Edge 함수 모듈을 로드하되 HTTP 서버와 운영 클라이언트는 실행하지 않는다.
const hooks = registerHooks({ resolve(id, context, resolve) {
  if (id === 'npm:pdf-lib@1.17.1') return { url: pathToFileURL(require.resolve('pdf-lib')).href, shortCircuit: true };
  if (id === 'npm:@supabase/supabase-js@2') return { url: 'data:text/javascript,export function createClient(){throw Error("offline test")}', shortCircuit: true };
  return resolve(id, context);
} });
globalThis.Deno = { serve() {} };
const { stampPdf } = await import('../supabase/functions/lab-file/index.ts');
delete globalThis.Deno;
hooks.deregister();

function incrementalPdf() {
  const catalog = '<< /Type /Catalog /Pages 2 0 R >>';
  const drawing = '0 0.25 0.75 rg 20 30 80 40 re f\n';
  let file = '%PDF-1.5\n';
  let previousXref;
  function object(number, generation, value) {
    const offset = file.length;
    file += number + ' ' + generation + ' obj\n' + value + '\nendobj\n';
    return entry(offset, generation, 'n');
  }
  function entry(offset, generation, type) {
    return String(offset).padStart(10, '0') + ' ' + String(generation).padStart(5, '0') + ' ' + type + ' \n';
  }
  function revision(sections, size, root) {
    const start = file.length;
    const prev = previousXref === undefined ? '' : ' /Prev ' + previousXref;
    file += 'xref\n' + sections + 'trailer\n<< /Size ' + size + ' /Root ' + root + ' R' + prev +
      ' >>\nstartxref\n' + start + '\n%%EOF\n';
    previousXref = start;
  }
  const base = [
    entry(0, 65535, 'f'),
    object(1, 0, catalog),
    object(2, 0, '<< /Type /Pages /Count 1 /Kids [3 0 R] >>'),
    object(3, 0, '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 120 100] /Resources <<>> /Contents 4 0 R >>'),
    object(4, 0, '<< /Length ' + drawing.length + ' >>\nstream\n' + drawing + 'endstream'),
  ];
  revision('0 5\n' + base.join(''), 5, '1 0');
  // 두 번째 리비전에서 이전 카탈로그를 해제하고, 세 번째에서 1번을 1세대로 재사용한다.
  const temporaryRoot = object(5, 0, catalog);
  revision('0 2\n' + entry(1, 65535, 'f') + entry(0, 1, 'f') + '5 1\n' + temporaryRoot, 6, '5 0');
  const activeRoot = object(1, 1, catalog);
  revision('0 2\n' + entry(0, 65535, 'f') + activeRoot, 6, '1 1');
  return new Uint8Array(Buffer.from(file, 'ascii'));
}

async function readPage(bytes) {
  const task = getDocument({
    data: bytes.slice(), useSystemFonts: false,
    standardFontDataUrl: fileURLToPath(new URL('../vendor/pdfjs/standard_fonts/', import.meta.url)),
  });
  try {
    const doc = await task.promise;
    assert.equal(doc.numPages, 1);
    const page = await doc.getPage(1);
    const viewport = page.getViewport({ scale: 1 });
    const canvas = createCanvas(viewport.width, viewport.height);
    const context = canvas.getContext('2d');
    await page.render({ canvasContext: context, viewport }).promise;
    const [red, green, blue] = context.getImageData(65, 45, 1, 1).data;
    assert(red < 32 && green > 40 && green < 90 && blue > 155, '본문의 파란 사각형이 있어야 합니다');
    return (await page.getTextContent()).items.map(item => item.str);
  } finally {
    await task.destroy();
  }
}

const original = incrementalPdf();
assert.deepEqual(await readPage(original), []);
const legacy = await PDFDocument.load(original);
assert.deepEqual(legacy.context.enumerateIndirectObjects().map(([ref]) => ref)
  .filter(ref => ref.objectNumber === 1).map(ref => ref.generationNumber), [0, 1]);
const broken = await legacy.save();
await assert.rejects(() => readPage(broken), { name: 'InvalidPDFException' });
const mark = 'MONC TEST';
const stampedText = await readPage(await stampPdf(original, mark));
assert.equal(stampedText.filter(text => text === mark).length, 2);
console.log('이전 저장 오류 재현, 수정 후 첫 페이지 도형과 워터마크 두 곳 확인');
