/* 운영 요청을 차단하고 일반 메뉴와 관리자 탭을 실제 브라우저 방문 기록으로 검증한다. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require(process.argv[2] || 'playwright');

const root = path.resolve(__dirname, '..');
const origin = 'http://127.0.0.1:43246';
const output = process.argv[4];

function fixture() {
  const operator = { id: 'browser-fixture', name: '검증용 관리자', role: 'admin' };
  const posts = Array.from({ length: 30 }, (_, i) => ({
    id: `post-${i}`, title: `검증용 글 ${i + 1}`, topic: 'hair', category: 'info',
    nickname: '검증', body: '게시글 내용', comments: 0, created_at: '2026-12-01T00:00:00Z',
  }));
  const applications = Array.from({ length: 12 }, (_, i) => ({
    id: `test-${i}`, name: `검증용 신청 ${i + 1}`, created_at: new Date().toISOString(),
    challenges: [{ challenge: 'voice', round: 7 }], payment_status: 'pending',
  }));
  const article = { id: 'news-1', title: '검증용 기사', summary: '기사 요약', url: 'https://example.test/article' };
  const getSession = async () => location.pathname === '/community.html' ? null : { user: operator };
  const sb = {
    from(table) {
      const data = { news_articles: [article], applications }[table] || [];
      const query = new Proxy({}, {
        get: (_, key) => key === 'then'
          ? (resolve, reject) => Promise.resolve({ data, count: 0, error: null }).then(resolve, reject)
          : () => query,
      });
      return query;
    },
    auth: { onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }) },
    rpc: async (name, args) => {
      if (name === 'community_read' && args.p_action === 'thread') {
        return { data: { ok: true, item: { ...posts.find(post => post.id === args.p_data.id), comments: [] } } };
      }
      return { data: { ok: true, items: args?.p_action === 'posts' ? posts : [], limit: 30 } };
    },
    functions: { invoke: async (_, { body }) => ({
      data: body.action === 'admin-orders' ? { ok: true, scope: 'all', orders: [] } : { ok: true, items: [] },
    }) },
  };
  window.MONC = {
    sb, getSession, requireSession: getSession, getMyProfile: async () => operator,
    requireAdmin: async () => operator, requireConsent: async () => true,
    loadConfig: async () => ({}), getUser: async () => operator,
    isLiveApplication: () => true,
    applicationProgramKeys: row => row.challenges.map(challenge => `${challenge.challenge}:${challenge.round}`),
  };
}

async function makePage(browser, width) {
  const context = await browser.newContext({ viewport: { width, height: 812 }, reducedMotion: 'reduce', serviceWorkers: 'block' });
  await context.route('**/*', route => {
    const url = new URL(route.request().url());
    if (url.origin !== origin) return route.abort();
    if (url.pathname === '/supabase-config.js') {
      return route.fulfill({ contentType: 'text/javascript; charset=utf-8', body: `(${fixture})();` });
    }
    const file = path.resolve(root, '.' + decodeURIComponent(url.pathname));
    return file.startsWith(root + path.sep) && fs.existsSync(file) && fs.statSync(file).isFile()
      ? route.fulfill({ path: file }) : route.fulfill({ status: 404, body: '' });
  });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  page.setDefaultTimeout(6500);
  return { page, context, errors };
}

async function capture(page, file) {
  assert.deepEqual(await page.evaluate(() => [innerWidth, document.documentElement.scrollWidth]), [375, 375]);
  if (!output) return;
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({ path: path.join(output, file) });
}

async function publicHistory(browser) {
  const { page, context, errors } = await makePage(browser, 375);
  const opener = page.locator('#hamburger');
  const menu = page.locator('#mobileMenu');
  await page.goto(origin + '/tools.html');
  await page.locator('#navbar .logo').click();
  const home = origin + '/index.html';
  await page.waitForURL(home);
  await page.evaluate(() => window.scrollTo({ top: 780, behavior: 'instant' }));
  const y = await page.evaluate(() => scrollY);
  await opener.click();
  await capture(page, 'public-menu-375.png');
  await page.goBack();
  assert.equal(page.url(), home);
  assert.equal(await menu.isVisible(), false);
  assert.equal(await page.evaluate(() => document.activeElement.id), 'hamburger');
  assert.equal(await page.evaluate(() => scrollY), y);
  await page.goForward();
  await menu.waitFor();
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => !history.state?.moncNavMenu);
  await opener.click();
  await menu.getByRole('button', { name: '교육 과정', exact: true }).click();
  await menu.locator('a[href="challenges.html"]').click();
  await page.waitForURL(origin + '/challenges.html');
  await page.goBack();
  await page.waitForURL(home);
  assert.equal(await menu.isVisible(), false);
  assert.equal(await page.evaluate(() => scrollY), y);
  await capture(page, 'public-return-375.png');
  await page.goBack();
  await page.waitForURL(origin + '/tools.html');

  const board = origin + '/community.html?view=board&topic=hair&q=검증';
  await page.goto(board);
  const search = page.locator('#community-search');
  await search.fill('검색 전 입력');
  await opener.click();
  await page.goBack();
  assert.equal(await search.inputValue(), '검색 전 입력');
  await page.goForward();
  await menu.locator('a[href="community.html?view=board"]').click();
  await page.waitForURL(origin + '/community.html?view=board');
  await page.goBack();
  assert.equal(decodeURI(page.url()), board);
  assert.equal(await search.inputValue(), '검증');
  assert.equal(await menu.isVisible(), false);
  const post = page.locator('#community-list [data-action="thread"]').nth(12);
  await post.scrollIntoViewIfNeeded();
  const boardScroll = await page.evaluate(() => scrollY);
  await post.click();
  await page.getByRole('heading', { name: '검증용 글 13' }).waitFor();
  await page.goBack();
  await post.waitFor();
  assert.equal(await page.evaluate(() => scrollY), boardScroll);

  await page.goto(origin + '/games.html');
  await page.locator('.gm-card').first().click();
  const mode = page.locator('.gm-mode').last();
  await mode.click();
  await opener.click();
  await page.goBack();
  assert.equal(await mode.evaluate(node => node.classList.contains('sel')), true);
  await page.goBack();
  await page.locator('#gmHub').waitFor();

  await page.goto(origin + '/news.html');
  await page.locator('.nw-open').first().click();
  await page.locator('#nwReader.open').waitFor();
  await opener.click();
  await page.goBack();
  assert.equal(await page.locator('#nwReader.open').count(), 1);
  await page.goBack();
  assert.equal(await page.locator('#nwReader.open').count(), 0);
  assert.deepEqual(errors, []);
  await context.close();
  console.log('PASS 일반 화면 · 375px 메뉴 닫기와 목적지에서 두 단계 복귀, 커뮤니티 검색, 게임 선택, 뉴스 읽기 유지');
}

async function adminHistory(browser, width) {
  const { page, context, errors } = await makePage(browser, width);
  const opener = page.locator('#mtMenu');
  const active = name => page.locator(`#panel-${name}.active`).waitFor();
  const tab = name => page.locator(`.tabbtn[data-tab="${name}"]`);
  const mobile = width <= 880;
  async function pick(name) {
    if (mobile) {
      await opener.click();
      if (!await tab(name).isVisible()) await tab(name).locator('xpath=ancestor::details/summary').click();
    }
    await tab(name).click();
    await active(name);
  }
  await page.goto(origin + '/tools.html');
  await page.locator('#navbar .nav-admin').click();
  await page.locator('body.authed').waitFor();
  await active('today');
  if (mobile) {
    await opener.click();
    if (width === 375) await capture(page, 'admin-menu-375.png');
    await page.goBack();
    await active('today');
    assert.equal(await opener.getAttribute('aria-expanded'), 'false');
    assert.equal(await page.locator('#main').getAttribute('inert'), null);
    assert.equal(await page.evaluate(() => document.activeElement.id), 'mtMenu');
  }
  await page.locator('#tdUnpaid').click();
  await active('apps');
  assert.equal(await page.locator('#afUnpaid').isChecked(), true);
  await page.locator('#panel-apps .apl-row[data-id="test-0"]').waitFor();
  if (mobile) {
    await page.evaluate(() => window.scrollTo({ top: 170, behavior: 'instant' }));
    assert.ok(await page.evaluate(() => scrollY) > 0);
  }
  const scroll = await page.evaluate(() => scrollY);
  await pick('rounds');
  await page.goBack();
  await active('apps');
  assert.equal(await page.locator('#afUnpaid').isChecked(), true);
  assert.equal(await page.evaluate(() => scrollY), scroll);
  if (width === 375) await capture(page, 'admin-return-375.png');
  await page.goForward();
  await active('rounds');
  await page.reload();
  await page.locator('body.authed').waitFor();
  await active('rounds');
  await page.goBack();
  await active('apps');
  assert.equal(await page.locator('#afUnpaid').isChecked(), true);
  await page.waitForFunction(top => scrollY === top, scroll);
  if (mobile) {
    await opener.click();
    await page.locator('#tabs a[href="talent-admin.html"]').click();
    await page.waitForURL(origin + '/talent-admin.html');
    await page.goBack();
    await active('apps');
    assert.equal(await page.locator('body.navopen').count(), 0);
    await page.waitForFunction(top => scrollY === top, scroll);
  }
  await page.goBack();
  await active('today');
  await page.goBack();
  await page.waitForURL(origin + '/tools.html');
  assert.deepEqual(errors, []);
  await context.close();
  console.log(`PASS 관리자 · ${width}px 대시보드 → 신청자 현황 → 챌린지, 필터와 스크롤, 새로고침 뒤 방문 기록`);
}

(async () => {
  if (output) fs.mkdirSync(output, { recursive: true });
  const browser = await chromium.launch({ executablePath: process.argv[3], args: ['--no-sandbox'] });
  try {
    await publicHistory(browser);
    for (const width of [375, 768, 1280]) await adminHistory(browser, width);
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
