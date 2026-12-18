/* 회원·결제 응답을 로컬로 대체하고 자료 선택부터 실제 PDF 열람·다운로드까지 확인한다. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const { chromium, webkit, devices } = require(process.argv[2] || 'playwright');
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

function serveFile(req, res) {
  const url = new URL(req.url, 'http://localhost');
  const name = url.pathname;
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Cache-Control', 'no-store');
  if (name === '/expired.pdf') {res.writeHead(400).end();return;}
  if (name === '/network-error.pdf') {
    req.socket.destroy();
    return;
  }
  if (name === '/invalid.pdf') {
    res.writeHead(200, { 'Content-Type': 'application/pdf' }).end('%PDF-1.4\nnot a document\n');
    return;
  }
  if (name === '/html.pdf') {
    res.writeHead(200, { 'Content-Type': 'text/html' }).end('<html><body>File temporarily unavailable</body></html>');
    return;
  }
  if (name === '/sample.pdf') {
    const headers = { 'Content-Type': 'application/pdf' };
    if (url.searchParams.get('mode') === 'download') headers['Content-Disposition'] = 'attachment; filename="sample.pdf"';
    res.writeHead(200, headers).end(samplePdf());
    return;
  }
  res.writeHead(404).end();
}

function serve(req, res) {
  const name = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
  const file = path.resolve(root, '.' + name);
  const asset = '/' + path.relative(root, file).split(path.sep).join('/');
  const allowed = asset==='/lab-member-mark.mjs'||asset==='/vendor/pdf-lib/pdf-lib.esm.min.js'||asset==='/operation-alerts.js'||pageAssets.has(asset) || ['/vendor/pdfjs/', '/fonts/', '/images/'].some(prefix => asset.startsWith(prefix));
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

function fixtures({ test, row, filesOrigin, firstViewFile }) {
  const session = { user: { id: 'test-member' } };
  let granted = false;
  let views = 0;
  window.requests = [];
  window.alertStages = [];
  window.MONC = {
    getSession: async () => session, requireVerified: async () => true,
    studentStatus: async () => ({ student: test === 'student' }),
    claimFreeResource: async () => { granted = true; return { ok: true }; },
    sb: {
      rpc: async (fn, args) => {
        if(fn==='regular_shelf_access')return {data:{active:test==='regular'}};
        if(fn==='report_operation')window.alertStages.push(args.p_stage);
        return { data: args?.p_shelf === 'question' ? [row] : [] };
      },
      functions: { invoke: async (name, { body }) => {
        if (name === 'verify-payment') { granted = true; return { data: { ok: true } }; }
        if (name !== 'lab-file') throw Error(name);
        window.requests.push(body);
        if (['student', 'purchase'].includes(test) && !granted) return { data: { code: 'need_purchase', price: 1000 } };
        if (test === 'password' && body.password !== 'sample') return { data: { code: body.password ? 'bad_password' : 'need_password', error: '비밀번호를 확인해 주세요.' } };
        if (row.file_count > 1 && !body.fileId) return { data: { code: 'pick_file', files: [{ id: 'part2', label: '하편', ext: 'PDF' }] } };
        if (body.mode === 'view') views++;
        if (test==='revoked' && views===2) return { data:{code:'need_purchase'} };
        if (test==='expiredTwice' && views===2) return {data:{ok:true,mode:'view',url:filesOrigin+'/expired.pdf'}};
        const file = firstViewFile && body.mode === 'view' && views === 1 ? firstViewFile : '/sample.pdf';
        return { data: { ok: true, memberMark:test==='regular'?'김** · 0123456789':null, mode: body.mode, title: row.title, url: filesOrigin + file + '?mode=' + body.mode } };
      } },
    },
  };
  window.PortOne = { requestPayment: async () => ({}) };
  window.moncPay = { choose: async () => 'test-channel', storeId: 'test-store' };
  if (test === 'return') {
    localStorage.setItem('monc_pending_lab_pay', JSON.stringify([{ resourceId: row.id, paymentId: 'test-paid', uid: session.user.id, ts: Date.now(), pdfMode: 'download' }]));
  }
}

async function scenario(browser, origin, filesOrigin, test, width = 375) {
  const mobile = width < 600;
  const iphone = engine === 'webkit' && mobile ? devices['iPhone SE (3rd gen)'] : {};
  const context = await browser.newContext({ ...iphone, viewport: { width, height: mobile ? 812 : 860 }, isMobile: mobile, hasTouch: mobile });
  try {
    const storageNavigations = [];
    const firstViewFile = {
      expired:'/expired.pdf',expiredTwice:'/expired.pdf',revoked:'/expired.pdf',
      networkRecovery: '/network-error.pdf', invalidRecovery: '/invalid.pdf', htmlRecovery: '/html.pdf',
      recoveryDownload: '/network-error.pdf', viewOnlyRecovery: '/invalid.pdf'
    }[test];
    await context.route('**/*', route => {
      const request = route.request();
      const requestOrigin = new URL(request.url()).origin;
      if (requestOrigin === filesOrigin && request.isNavigationRequest()) storageNavigations.push(request.url());
      return [origin, filesOrigin].includes(requestOrigin) ? route.continue() : route.abort();
    });
    const row = { id, title, shelf: 'question', airline: 'kal', is_link: false, file_ext: 'pdf', file_count: test === 'bundle' || firstViewFile ? 2 : 1,
      file_size: 117468, delivery: ['viewOnly', 'viewOnlyRecovery'].includes(test) ? 'view' : 'download', needs_password: test === 'password', price: ['purchase','student','return'].includes(test) ? 1000 : 0 };
    await context.addInitScript(fixtures, { test, row, filesOrigin, firstViewFile });
    const page = await context.newPage();
    page.setDefaultTimeout(6500);
    page.on('dialog', dialog => dialog.accept());
    const chooser = page.locator('#shPdfChoice');
    async function expectDownload(action) {
      const [download] = await Promise.all([page.waitForEvent('download'), action()]);
      if(test==='regular'){
        const bytes=fs.readFileSync(await download.path());
        assert.ok(bytes.includes('/Subtype /Image')&&bytes.length>samplePdf().length);
        return;
      }
      assert.equal(download.suggestedFilename(), 'sample.pdf');
      assert.deepEqual(fs.readFileSync(await download.path()), samplePdf());
    }
    async function expectRenderedPage() {
      const canvas = page.locator('.lv-page[data-done="1"] canvas').first();
      await canvas.waitFor();
      const pixel = await canvas.evaluate(el => Array.from(el.getContext('2d').getImageData(
        Math.floor(el.width / 2), Math.floor(el.height / 2), 1, 1
      ).data));
      const [red, green, blue, alpha] = pixel;
      assert(red < green && green < blue && blue > 100 && alpha === 255, '가운데 파란 사각형이 그려져야 합니다: ' + pixel);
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
    if (row.file_count > 1) await page.getByRole('button', { name: /하편/ }).click();
    if (row.delivery === 'view') {
      if (test === 'viewOnlyRecovery') {
        await page.locator('#shPdfRecovery').waitFor();
        assert.equal(await chooser.getByRole('button', { name: '다운로드', exact: true }).count(), 0);
        assert.equal(await page.locator('#shPdfNative').isVisible(), true);
        assert.deepEqual(storageNavigations, []);
        await page.locator('#shPdfRetry').click();
      }
      await expectRenderedPage();
      assert.equal(await chooser.isVisible(), false);
      assert.equal(await page.locator('#lvSave').isVisible(), false);
      assert((await page.evaluate(() => requests)).every(req => req.mode === 'view'));
      return;
    }
    await chooser.waitFor();
    if (row.file_count === 1) assert.equal(await page.evaluate(() => requests.length), 0);
    assert.equal(await chooser.getByRole('heading').textContent(), title);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width);
    if (test === 'layout') {
      const buttons = chooser.locator('[data-mode]:visible');
      assert.equal(await buttons.count(), 2);
      const bounds = await buttons.evaluateAll(list => list.map(el => {
        const r = el.getBoundingClientRect();
        return { left:r.left, right:r.right, top:r.top, height:r.height, hit:document.elementFromPoint(r.left+r.width/2,r.top+r.height/2) === el };
      }));
      assert(bounds[0].right < bounds[1].left && bounds[0].top === bounds[1].top);
      assert(bounds.every(b => b.hit && b.height >= 44 && b.left >= 0 && b.right <= width));
      if (output && [375,1280].includes(width)) await page.screenshot({ path:path.join(output, 'pdf-choice-' + width + '.png'), scale: 'css' });
      await page.keyboard.press('Escape');
      await chooser.waitFor({ state: 'hidden' });
      assert.equal(await page.evaluate(() => requests.length),0);
      return;
    }
    if (test === 'unsupported') {
      await page.evaluate(() => { window.IntersectionObserver = undefined; });
      await chooser.getByRole('button', { name: '열람', exact: true }).click();
      await page.locator('#shPdfRecovery').waitFor();
      assert.equal(new URL(page.url()).origin, origin);
      assert.deepEqual(storageNavigations, []);
      assert.deepEqual(await page.evaluate(() => requests.map(req => req.mode)), ['view']);
      assert.equal(await page.locator('#shPdfRetry').isVisible(), false);
      const nativeUrl = filesOrigin + '/sample.pdf?mode=view';
      const [nativeRequest] = await Promise.all([
        page.waitForRequest(req => req.url() === nativeUrl && req.isNavigationRequest()),
        page.locator('#shPdfNative').click()
      ]);
      assert.equal(nativeRequest.frame(), page.mainFrame());
      return;
    }
    if (firstViewFile) {
      const shelfUrl = page.url();
      assert.equal(new URL(shelfUrl).origin, origin);
      const selectedFileRequests = () => page.evaluate(() => requests.filter(r => r.fileId));
      const expected = { resourceId: id, fileId: 'part2', password: '', mode: 'view' };
      await Promise.all([
        page.waitForRequest(filesOrigin + firstViewFile + '?mode=view'),
        chooser.getByRole('button', { name:'열람', exact:true }).click()
      ]);
      const recovery = page.locator('#shPdfRecovery');
      if(test==='expired') {
        await expectRenderedPage();
        assert.deepEqual(await selectedFileRequests(),[expected,expected]);
        assert.deepEqual(await page.evaluate(()=>window.alertStages),['open','ok']);
        return;
      }
      await recovery.waitFor();
      if(['expiredTwice','revoked'].includes(test)) {
        assert.deepEqual(await selectedFileRequests(),[expected,expected]);
        assert.deepEqual(storageNavigations,[]);
        assert.equal(await page.locator('#lvRoot:visible').count(),0);
        return;
      }
      assert.equal(page.url(), shelfUrl);
      assert.deepEqual(storageNavigations, []);
      assert.deepEqual(await selectedFileRequests(), [expected]);
      assert.equal(await page.locator('#shPdfNative').isVisible(), false);
      if (test === 'recoveryDownload') {
        await expectDownload(() => recovery.getByRole('button', { name: '다운로드', exact: true }).click());
        assert.deepEqual(await selectedFileRequests(), [expected, { ...expected, mode: 'download' }]);
        return;
      }
      if (output && test === 'networkRecovery') {
        await page.screenshot({ path: path.join(output, 'pdf-recovery-' + width + '.png'), scale: 'css' });
      }
      await page.locator('#shPdfRetry').click();
      await expectRenderedPage();
      assert.equal(await recovery.isVisible(), false);
      assert.equal(page.url(), shelfUrl);
      assert.deepEqual(storageNavigations, []);
      assert.deepEqual(await selectedFileRequests(), [expected, expected]);
      await expectDownload(() => page.locator('#lvSave').click());
      assert.deepEqual(await selectedFileRequests(), [expected, expected, { ...expected, mode: 'download' }]);
      return;
    }
    if (test === 'read'||test==='regular') {
      await chooser.getByRole('button', { name: '열람', exact:true }).click();
      await expectRenderedPage();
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
  const files = http.createServer(serveFile);
  await new Promise(resolve => server.listen(0,'127.0.0.1',resolve));
  await new Promise(resolve => files.listen(0,'127.0.0.1',resolve));
  const origin = 'http://127.0.0.1:' + server.address().port;
  const filesOrigin = 'http://127.0.0.1:' + files.address().port;
  let browser;
  try {
    browser = await (engine === 'webkit' ? webkit : chromium).launch({ executablePath: process.argv[4] || undefined });
    for (const width of [375,1280,768,320]) await scenario(browser,origin,filesOrigin,'layout',width);
    console.log(engine, '320·375·768·1280px 선택창과 취소 확인');
    for (const test of ['regular','deep','read','expired','expiredTwice','revoked','networkRecovery','invalidRecovery','htmlRecovery','recoveryDownload','viewOnlyRecovery','unsupported','viewOnly','password','bundle','inapp','student','purchase','return']) {
      await scenario(browser,origin,filesOrigin,test);
      console.log(engine,test,'확인');
    }
  } finally { if (browser) await browser.close(); server.close(); files.close(); }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
