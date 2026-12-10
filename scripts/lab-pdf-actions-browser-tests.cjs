/* 회원·결제 응답을 로컬로 대체하고 자료 선택부터 실제 PDF 열람·다운로드까지 확인한다. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const { chromium, webkit } = require(process.argv[2] || 'playwright');
const engine = process.argv[3] || 'chromium';
const root = path.resolve(__dirname, '..');
const output = process.argv[5];
const id = '00000000-0000-4000-8000-000000000001';
const title = '2026 대한항공 하반기 최종기출 1일차';
const pageAssets = new Set(['/lab-shelf.html', '/lab-viewer.js', '/tokens.css', '/nav.css', '/nav.js', '/inapp.js', '/community-card.js']);

function samplePdf() {
  const drawing = '0.1 0.3 0.7 rg 20 20 260 360 re f\n';
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 400] /Resources << >> /Contents 4 0 R >>',
    '<< /Length ' + drawing.length + ' >>\nstream\n' + drawing + 'endstream',
  ];
  let pdf = '%PDF-1.4\n';
  const offsets = ['0000000000 65535 f '];
  objects.forEach((object, i) => {
    offsets.push(String(pdf.length).padStart(10, '0') + ' 00000 n ');
    pdf += (i + 1) + ' 0 obj\n' + object + '\nendobj\n';
  });
  return Buffer.from(pdf + 'xref\n0 5\n' + offsets.join('\n') + '\ntrailer\n<< /Root 1 0 R /Size 5 >>\nstartxref\n' + pdf.length + '\n%%EOF\n');
}

function serve(req, res) {
  const name = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
  if (name === '/sample.pdf') {
    const headers = { 'Content-Type': 'application/pdf' };
    if (req.url.includes('download')) headers['Content-Disposition'] = 'attachment; filename="sample.pdf"';
    res.writeHead(200, headers).end(samplePdf());
    return;
  }
  const file = path.resolve(root, '.' + name);
  const asset = '/' + path.relative(root, file).split(path.sep).join('/');
  const allowed = pageAssets.has(asset) || ['/vendor/pdfjs/', '/fonts/', '/images/'].some(prefix => asset.startsWith(prefix));
  if (!allowed || !file.startsWith(root + path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()) {
    res.writeHead(404).end();
    return;
  }
  const mime = { '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.mjs': 'text/javascript', '.js': 'text/javascript', '.svg': 'image/svg+xml', '.woff2': 'font/woff2' };
  let data = fs.readFileSync(file);
  if (name === '/lab-shelf.html') {
    data = data.toString().replace(/<script\b[^>]*\bsrc="(?:https?:\/\/[^"]+|supabase-config\.js|pay-methods\.js[^"]*)"[^>]*><\/script>/g, '');
  }
  res.writeHead(200, { 'Content-Type': mime[path.extname(file)] || 'application/octet-stream' }).end(data);
}

function fixtures({ test, row }) {
  const session = { user: { id: 'test-member' } };
  let granted = false;
  window.requests = [];
  window.MONC = {
    getSession: async () => session, requireVerified: async () => true,
    studentStatus: async () => ({ student: test === 'student' }),
    claimFreeResource: async () => { granted = true; return { ok: true }; },
    sb: {
      rpc: async (_, args) => ({ data: args?.p_shelf === 'question' ? [row] : [] }),
      functions: { invoke: async (name, { body }) => {
        if (name === 'verify-payment') { granted = true; return { data: { ok: true } }; }
        if (name !== 'lab-file') throw Error(name);
        window.requests.push(body);
        if (['student', 'purchase'].includes(test) && !granted) return { data: { code: 'need_purchase', price: 1000 } };
        if (test === 'password' && body.password !== 'sample') return { data: { code: body.password ? 'bad_password' : 'need_password', error: '비밀번호를 확인해 주세요.' } };
        if (test === 'bundle' && !body.fileId) return { data: { code: 'pick_file', files: [{ id: 'part2', label: '하편', ext: 'PDF' }] } };
        const url = test === 'fallback' && window.requests.length === 1
          ? '/unavailable.pdf' : '/sample.pdf?' + body.mode;
        return { data: { ok: true, mode: body.mode, title: row.title, url: location.origin + url } };
      } },
    },
  };
  window.PortOne = { requestPayment: async () => ({}) };
  window.moncPay = { choose: async () => 'test-channel', storeId: 'test-store' };
  if (test === 'return') {
    localStorage.setItem('monc_pending_lab_pay', JSON.stringify([{ resourceId: row.id, paymentId: 'test-paid', uid: session.user.id, ts: Date.now(), pdfMode: 'download' }]));
  }
}

async function scenario(browser, origin, test, width = 375) {
  const context = await browser.newContext({ viewport: { width, height: width < 600 ? 812 : 860 }, isMobile: width < 600, hasTouch: width < 600 });
  try {
    await context.route('**/*', route => new URL(route.request().url()).origin === origin ? route.continue() : route.abort());
    const row = { id, title, shelf: 'question', airline: 'kal', is_link: false, file_ext: 'pdf', file_count: test === 'bundle' ? 2 : 1,
      file_size: 117468, delivery: test === 'viewOnly' ? 'view' : 'download', needs_password: test === 'password', price: ['purchase','student','return'].includes(test) ? 1000 : 0 };
    await context.addInitScript(fixtures, { test, row });
    const page = await context.newPage();
    page.setDefaultTimeout(6500);
    page.on('dialog', dialog => dialog.accept());
    const chooser = page.locator('#shPdfChoice');
    async function expectDownload(action) {
      const [download] = await Promise.all([page.waitForEvent('download'), action()]);
      assert.equal(download.suggestedFilename(), 'sample.pdf');
    }
    const url = origin + '/lab-shelf.html?shelf=airline&kind=question';
    if (test === 'return') {
      await expectDownload(() => page.goto(url + '&payresult=1&rid=' + id + '&paymentId=test-paid', { waitUntil:'commit' }));
      assert.deepEqual(await page.evaluate(() => requests.map(r => r.mode)), ['download']);
      return;
    }
    await page.goto(url + (test === 'deep' ? '&r=' + id : ''));
    const opener = page.locator('#shList .doc').first();
    if (test !== 'deep') await opener.click();
    if (test === 'bundle') await page.getByRole('button', { name: /하편/ }).click();
    if (test === 'viewOnly') {
      await page.locator('.lv-page[data-done="1"] canvas').first().waitFor();
      assert.equal(await chooser.isVisible(), false);
      assert.equal(await page.locator('#lvSave').isVisible(), false);
      return;
    }
    await chooser.waitFor();
    if (test !== 'bundle') assert.equal(await page.evaluate(() => requests.length), 0);
    assert.equal(await chooser.getByRole('heading').textContent(), title);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width);
    if (test === 'layout') {
      const buttons = chooser.locator('[data-mode]');
      const bounds = await buttons.evaluateAll(list => list.map(el => {
        const r = el.getBoundingClientRect();
        return { left:r.left, right:r.right, top:r.top, height:r.height, hit:document.elementFromPoint(r.left+r.width/2,r.top+r.height/2) === el };
      }));
      assert(bounds[0].right < bounds[1].left && bounds[0].top === bounds[1].top);
      assert(bounds.every(b => b.hit && b.height >= 44 && b.left >= 0 && b.right <= width));
      if (output && [375,1280].includes(width)) await page.screenshot({ path:path.join(output, 'pdf-choice-' + width + '.png') });
      await page.keyboard.press('Escape');
      await chooser.waitFor({ state: 'hidden' });
      assert.equal(await page.evaluate(() => requests.length),0);
      return;
    }
    if (test === 'fallback') {
      const nativeView = page.waitForRequest(req => req.isNavigationRequest() && req.url() === origin + '/sample.pdf?view');
      await chooser.getByRole('button', { name:'열람', exact:true }).click();
      await nativeView;
      return;
    }
    if (test === 'read') {
      await chooser.getByRole('button', { name: '열람', exact:true }).click();
      await page.locator('.lv-page[data-done="1"] canvas').first().waitFor();
      await expectDownload(() => page.locator('#lvSave').click());
      assert.deepEqual(await page.evaluate(() => requests.map(r => r.mode)), ['view','download']);
      return;
    }
    if (test === 'inapp') {
      await page.evaluate(() => { window.MONC_INAPP = true; });
      await chooser.getByRole('button', { name:'다운로드', exact:true }).click();
      await chooser.getByRole('status').waitFor();
      assert.equal(await page.evaluate(() => requests.length),0);
      return;
    }
    await expectDownload(async () => {
      await chooser.getByRole('button', { name:'다운로드', exact:true }).click();
      if (test === 'password') {
        await page.locator('#shPwInput').fill('wrong');
        await page.locator('#shPwGo').click();
        await page.locator('#shPwErr').waitFor();
        await page.locator('#shPwInput').fill('sample');
        await page.locator('#shPwGo').click();
      }
      if (test === 'purchase') await page.locator('#shBuyGo').click();
    });
    const sent = await page.evaluate(() => requests);
    assert.equal(sent.at(-1).mode,'download');
    if (test === 'bundle') assert.equal(sent.at(-1).fileId,'part2');
    else assert(sent.every(r => r.mode === 'download'));
    assert.equal(await page.locator('#lvRoot').count(),0);
  } finally { await context.close(); }
}

async function main() {
  const server = http.createServer(serve);
  await new Promise(resolve => server.listen(0,'127.0.0.1',resolve));
  const origin = 'http://127.0.0.1:' + server.address().port;
  let browser;
  try {
    browser = await (engine === 'webkit' ? webkit : chromium).launch({ executablePath: process.argv[4] || undefined });
    for (const width of [375,1280,768,320]) await scenario(browser,origin,'layout',width);
    console.log(engine, '320·375·768·1280px 선택창과 취소 확인');
    for (const test of ['deep','read','fallback','viewOnly','password','bundle','inapp','student','purchase','return']) {
      await scenario(browser,origin,test);
      console.log(engine,test,'확인');
    }
  } finally { if (browser) await browser.close(); server.close(); }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
