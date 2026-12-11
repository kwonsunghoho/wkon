/* 실행: node scripts/lab-pdf-korean-browser-tests.cjs [playwright 모듈 경로] [webkit|chromium] [브라우저 실행 파일]
   결제·로그인 없이 루프백 서버에서 한글 문자표 로딩과 실제 글자 출력을 검사한다. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const playwright = require(process.argv[2] || 'playwright');
const engine = process.argv[3] || 'webkit';
const root = path.resolve(__dirname, '..');

function koreanPdf() {
  // '가나다라' 네 글자만 있는 PDF. 내장 글꼴이 없어 이름으로 지정한 한국어 CMap을 불러와야 한다.
  const text = 'BT /F 22 Tf 14 180 Td <AC00B098B2E4B77C> Tj ET\n';
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 250 350] /Resources << /Font << /F 5 0 R >> >> /Contents 4 0 R >>',
    '<< /Length ' + text.length + ' >>\nstream\n' + text + 'endstream',
    '<< /Type /Font /Subtype /Type0 /BaseFont /HYSMyeongJo-Medium /Encoding /UniKS-UCS2-H /DescendantFonts [6 0 R] >>',
    '<< /Type /Font /Subtype /CIDFontType2 /BaseFont /HYSMyeongJo-Medium /CIDSystemInfo << /Registry (Adobe) /Ordering (Korea1) /Supplement 1 >> /FontDescriptor 7 0 R /DW 1000 >>',
    '<< /Type /FontDescriptor /FontName /HYSMyeongJo-Medium /Flags 6 /FontBBox [0 -148 1001 880] /ItalicAngle 0 /Ascent 752 /Descent -271 /CapHeight 737 /StemV 58 >>',
  ];
  let pdf = '%PDF-1.4\n';
  const offsets = ['0000000000 65535 f '];
  objects.forEach((object, i) => {
    offsets.push(String(pdf.length).padStart(10, '0') + ' 00000 n ');
    pdf += (i + 1) + ' 0 obj\n' + object + '\nendobj\n';
  });
  const size = objects.length + 1;
  return Buffer.from(pdf + 'xref\n0 ' + size + '\n' + offsets.join('\n') +
    '\ntrailer\n<< /Root 1 0 R /Size ' + size + ' >>\nstartxref\n' + pdf.length + '\n%%EOF\n');
}

async function main() {
  const loaded = new Set();
  const server = http.createServer((req, res) => {
    const name = new URL(req.url, 'http://localhost').pathname;
    if (name === '/') {
      res.writeHead(200, { 'Content-Type': 'text/html', 'Content-Security-Policy': "default-src 'self'; style-src 'self' 'unsafe-inline'; font-src 'self' blob: data:" });
      return res.end('<!doctype html><meta name="viewport" content="width=device-width"><body><script src="/lab-viewer.js"></script></body>');
    }
    if (name === '/korean.pdf') return res.writeHead(200, { 'Content-Type': 'application/pdf' }).end(koreanPdf());
    const file = path.resolve(root, '.' + name);
    const vendorRoot = path.join(root, 'vendor', 'pdfjs') + path.sep;
    const allowed = ['/lab-viewer.js', '/lab-common-pdf.mjs', '/images/lab-watermark-a6-v2.pdf', '/vendor/pdf-lib/pdf-lib.esm.min.js'].includes(name) || file.startsWith(vendorRoot);
    if (!allowed || !fs.existsSync(file) || !fs.statSync(file).isFile()) {
      return res.writeHead(404).end();
    }
    loaded.add(name);
    res.writeHead(200, { 'Content-Type': /\.m?js$/.test(file) ? 'text/javascript' : 'application/octet-stream' });
    fs.createReadStream(file).pipe(res);
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  let browser;
  try {
    browser = await playwright[engine].launch({ executablePath: process.argv[4] || undefined });
    const page = await browser.newPage({ viewport: { width: 375, height: 812 }, isMobile: true, deviceScaleFactor: 2 });
    await page.goto('http://127.0.0.1:' + server.address().port);
    await page.evaluate(() => window.MONC_LAB_VIEWER.open({ url: '/korean.pdf', title: '한글 검증' }));
    const darkPixels = await page.locator('.lv-page[data-done="1"] canvas').evaluate(canvas => {
      const { data } = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height);
      let count = 0;
      for (let i = 0; i < data.length; i += 4) {
        if (data[i] < 150 && data[i + 1] < 150 && data[i + 2] < 150 && data[i + 3] === 255) count++;
      }
      return count;
    });
    assert(darkPixels > 100, '한글만 있는 페이지가 비었습니다. 진한 픽셀 수 ' + darkPixels);
    for (const cmap of ['UniKS-UCS2-H', 'Adobe-Korea1-UCS2']) {
      assert(loaded.has('/vendor/pdfjs/cmaps/' + cmap + '.bcmap'), cmap + ' 문자표를 정상 경로에서 읽어야 합니다.');
    }
    console.log(engine, '한글 문자표 2개와 첫 페이지 글자 표시 확인. 진한 픽셀 수', darkPixels);
    const prepared = await page.evaluate(async () => {
      // 백그라운드 탭처럼 화면 갱신이 멈춰도 업로드 검사가 끝나야 한다.
      window.requestAnimationFrame = () => 0;
      const { prepareCommonPdf } = await import('/lab-common-pdf.mjs');
      const original = await (await fetch('/korean.pdf')).blob();
      const target = 'common-a6-v2/question/sample.pdf';
      const writes = [];
      const bucket = {
        list: async () => ({ data: writes.length ? [{ name: 'sample.pdf' }] : [] }),
        upload: async (path, bytes, options) => {
          writes.push({ path, bytes: bytes.byteLength, replace: options.upsert });
          return { error: null };
        }
      };
      await prepareCommonPdf(bucket, 'question/sample.pdf', original);
      await prepareCommonPdf(bucket, 'question/sample.pdf');
      let rejected = false;
      try { await prepareCommonPdf(bucket, 'question/invalid.pdf', new Blob(['invalid'])); }
      catch { rejected = true; }
      return { target, writes, rejected };
    });
    assert.equal(prepared.writes.length, 1);
    assert.equal(prepared.writes[0].path, prepared.target);
    assert.equal(prepared.writes[0].replace, false);
    assert(prepared.writes[0].bytes > 0 && prepared.rejected);
  } finally {
    if (browser) await browser.close();
    await new Promise(resolve => server.close(resolve));
  }
}

main().catch(err => { console.error(err); process.exitCode = 1; });
