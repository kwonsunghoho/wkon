// 인증과 결제 SDK 응답을 보류해 본문·메뉴가 먼저 열리고, 이후 기능이 정상 초기화되는지 확인한다.
'use strict';
const engine = require(process.argv[2] || 'playwright')[process.env.TEST_ENGINE || 'chromium'];
const { readFileSync } = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const root = path.resolve(__dirname, '..');
const enrollment = '00000000-0000-4000-8000-000000000010';
const cases = [
  ['online-courses.html', '.catalog-heading', '.catalog-course'],
  ['course.html?course=expression-advanced', '#course-heading', '#purchase-button:enabled'],
  ['classroom.html?scenario=enrolled', '.room-heading', '.resume-action'],
  ['classroom-watch.html?scenario=enrolled&enrollment=' + enrollment, '.watch-path', '#oc-start:enabled'],
  ['course-feedback.html?enrollment=' + enrollment, '#fb-title', '.fb-state'],
  ['games.html', '.bf-title', '#gmGrid > *']
];

async function check(browser, [url, heading, ready]) {
  const feedback = url.startsWith('course-feedback.');
  const origin = 'http://127.0.0.1:' + (feedback ? '5542' : '5521');
  const fixture = feedback ? 'online-course-feedback-fixture.js' : 'online-course-fixture.js';
  const page = await browser.newPage({viewport:{width:375,height:812}, isMobile:true, hasTouch:true, serviceWorkers:'block'});
  page.setDefaultTimeout(6000);
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  await page.route('**/*', async route => {
    const target = new URL(route.request().url());
    if (route.request().method() !== 'GET') return route.abort();
    const payment = target.hostname === 'cdn.portone.io';
    if (target.href.startsWith('https://cdn.jsdelivr.net/npm/@supabase/') || payment) {
      await gate;
      const body = payment ? 'window.testPayReady = true;' : 'window.testSdkReady = true;';
      return route.fulfill({contentType:'text/javascript', body});
    }
    if (target.origin !== origin) return route.abort();
    if (target.pathname === '/supabase-config.js') {
      const stub = readFileSync(path.join(__dirname, fixture), 'utf8');
      return route.fulfill({contentType:'text/javascript', body:'if (!window.testSdkReady) throw Error("SDK 순서");\n' + stub});
    }
    const file = path.resolve(root, '.' + target.pathname);
    if (!file.startsWith(root + path.sep)) return route.abort();
    return route.fulfill({path:file});
  });
  try {
    await page.goto(origin + '/' + url, {waitUntil:'commit'});
    await page.locator(heading).waitFor();
    await page.locator('#hamburger').click();
    await page.locator('#mobileMenu[open]').waitFor();
    assert.equal(await page.evaluate(() => !!(window.testSdkReady || window.MONC || window.reportOperation)), false, url);
    await page.locator('#menuClose').click();
    release();
    await page.waitForLoadState('domcontentloaded');
    await page.locator(ready).first().waitFor();
    assert.equal(await page.evaluate(() => !!window.MONC), true, url);
    if (url.startsWith('course.html')) {
      assert.equal(await page.evaluate(() => !!(window.testPayReady && window.moncPends)), true);
      await page.locator('#purchase-button').click();
      await page.locator('#purchase-dialog[open]').waitFor();
    }
    if (url.startsWith('classroom-watch.')) {
      assert.equal(await page.evaluate(() => typeof window.reportOperation), 'function');
    }
    assert.deepEqual(errors, [], url);
    console.log(url.split('?')[0], 'SDK 대기 중 본문·메뉴 사용 및 응답 후 초기화 통과');
  } finally {
    release();
    await page.close();
  }
}

(async () => {
  const browser = await engine.launch({channel:process.env.BROWSER_CHANNEL || undefined});
  try { for (const item of cases) await check(browser, item); }
  finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
