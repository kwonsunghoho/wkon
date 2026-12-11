// Node 24+, pdf-lib@1.17.1, @napi-rs/canvas 설치 후 node scripts/lab-pdf-watermark-regression.mjs
// 증분 저장으로 1번 객체를 재사용하는 공개 가능한 한 쪽짜리 문서만 메모리에서 만든다.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { stampPdf, FOOTER } from '../lab-common-pdf.mjs';
import { getDocument, GlobalWorkerOptions } from '../vendor/pdfjs/pdf.min.mjs';

const require = createRequire(import.meta.url);
const { createCanvas } = require('@napi-rs/canvas');
const { PDFDocument } = require('pdf-lib');
assert.equal(require('pdf-lib/package.json').version, '1.17.1');
GlobalWorkerOptions.workerSrc = new URL('../vendor/pdfjs/pdf.worker.min.mjs', import.meta.url).href;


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
    assert(red < 32 && green > 40 && green < 90 && blue > 155, '본문의 파란 사각형이 있어야 합니다 '+[red,green,blue]);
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
const art = await readFile(new URL('../images/lab-watermark-a6-v2.pdf', import.meta.url));
const stampedText = await readPage(await stampPdf(original, art));
const compact = s => s.replace(/\s+/g, '');
assert.equal(compact(stampedText.join('')), compact(FOOTER));
const sample = await PDFDocument.create();
for (const angle of [0,90,180,270]) {
  const p = sample.addPage([600,650]);
  p.setCropBox(38,47,angle%180 ? 420 : 300,angle%180 ? 300 : 420);
  p.setRotation(require('pdf-lib').degrees(angle));
}
const task = getDocument({data:await stampPdf(await sample.save(), art)});
try {
  const doc = await task.promise;
  let first;
  for(let i=1;i<=4;i++){
    const p = await doc.getPage(i);
    const v = p.getViewport({scale:1});
    const canvas = createCanvas(v.width,v.height);
    const ctx = canvas.getContext('2d');
    await p.render({canvasContext:ctx,viewport:v}).promise;
    const image = ctx.getImageData(0,0,v.width,v.height).data;
    let navy=0, foot=0, off=0;
    for(let y=0;y<v.height;y++) for(let x=0;x<v.width;x++){
      const k=(y*v.width+x)*4, r=image[k], g=image[k+1], b=image[k+2];
      if(y>v.height*.30&&y<v.height*.72&&x>v.width*.16&&x<v.width*.84){
        if(Math.abs(r-241)<=2&&Math.abs(g-242)<=2&&Math.abs(b-246)<=2) navy++;
        if(r<236) off++;
      }
      if(y>v.height*.89&&x<v.width*.58&&r<216) foot++;
    }
    assert(navy>300 && !off && foot>30, JSON.stringify({i,navy,off,foot}));
    assert.equal(compact((await p.getTextContent()).items.map(x=>x.str).join('')),compact(FOOTER));
    if(first) assert(Math.abs(navy-first)<12); else first=navy;
  }
} finally { await task.destroy(); }
console.log('깨짐 재현 문서, 4개 회전·재단면의 6% 로고 픽셀 및 하단 한글 확인');
