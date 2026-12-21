/* 운영 요청을 모두 차단하고 뉴스·자료실·역량검사 회귀를 확인한다. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require(process.argv[2] || 'playwright');
const root = path.resolve(__dirname, '..');
const origin = 'https://monc.test';
const output = process.argv[4];

function fixture() {
  const articles = [
    { id: 'a1', airline: 'kal', title: '대한항공 채용', topic: 'recruit' },
    { id: 'a2', airline: 'jejuair', title: '제주항공 수하물', topic: 'service' },
    { id: 'a3', airline: 'asiana', title: '아시아나항공 기내식', topic: 'service' },
  ].map(a => ({ ...a, source: '예시', published_at: '2026-12-21', url: 'https://example.test/' }));
  const resources = [
    ['r1', 'airline', 'kal', '대한항공 자료'], ['r2', 'airline', 'jejuair', '제주항공 자료'],
    ['r3', 'question', 'kal', '대한항공 기출'], ['r4', 'question', null, '공통 기출'],
  ].map(([id, shelf, airline, title]) => ({ id, shelf, airline, title, published_at: '2026-12-21', file_ext: 'pdf' }));
  const session = { user: { id: 'member' } };
  const initial = { id: 's1', article_id: 'a1', note: '면접 준비', tag: '답변', created_at: '2026-12-12T12:34:56Z' };
  window.rows = JSON.parse(sessionStorage.rows || 'null') ?? [initial];
  window.events = [];
  if (location.pathname === '/login.html') sessionStorage.loggedIn = '1';
  function from(table) {
    let mode = 'read', values, fields, single = false, term = '';
    const eq = {};
    const query = {
      select(s) { fields = s; return this; }, order() { return this; }, range() { return this; }, limit() { return this; },
      eq(k, v) { eq[k] = v; return this; }, ilike(_, q) { term = q.replaceAll('%', ''); return this; },
      single() { single = true; return this; }, maybeSingle() { single = true; return this; },
      insert(data) { mode = 'insert'; values = data; return this; },
      update(data) { mode = 'update'; values = data; return this; },
      delete() { mode = 'delete'; return this; },
      async then(resolve) {
        events.push(term || mode);
        await new Promise(r => setTimeout(r, term === '채용' ? 1200 : 35));
        if (window.fail === mode) { window.fail = null; resolve({ error: { message: '모의 실패' } }); return; }
        let data = [];
        if (table === 'news_articles') {
          data = articles.filter(a => (!eq.id || eq.id === a.id) && (!eq.airline || eq.airline === a.airline) && a.title.includes(term));
        } else {
          const match = r => (!eq.id || eq.id === r.id) && (!eq.article_id || eq.article_id === r.article_id);
          if (mode === 'delete') {
            data = rows.filter(match);
            window.rows = rows.filter(r => !match(r));
          } else if (mode === 'insert') {
            data = [{ id: 's2', note: null, tag: null, created_at: '2026-12-21T12:00:00Z', ...values }];
            rows.push(data[0]);
          } else if (mode === 'update') {
            rows.filter(match).forEach(r => Object.assign(r, values));
          } else {
            data = rows.filter(match).map(r => fields.includes('news_articles')
              ? { ...r, news_articles: articles.find(a => a.id === r.article_id) } : { ...r });
          }
          sessionStorage.rows = JSON.stringify(rows);
        }
        resolve({ data: single ? data[0] || null : data, error: null });
      },
    };
    return query;
  }
  window.MONC = {
    getSession: async () => sessionStorage.loggedIn === '0' ? null : session,
    getMyProfile: async () => ({ role: 'member', phone: '예시' }), hasConsented: async () => true,
    sb: { from, rpc: async (name, params) => ({ data: name === 'lab_resource_list'
      ? resources.filter(r => r.shelf === params.p_shelf) : {} }) },
  };
}

async function run(browser) {
  const context = await browser.newContext({ viewport: { width: 375, height: 812 }, reducedMotion: 'reduce', serviceWorkers: 'block' });
  const errors = [];
  await context.addInitScript(fixture);
  await context.route('**/*', route => {
    const url = new URL(route.request().url()), name = url.pathname.slice(1);
    if (url.origin !== origin || route.request().method() !== 'GET') return route.abort();
    if (['news.html', 'login.html', 'games.html', 'lab-shelf.html'].includes(name)) {
      const body = fs.readFileSync(path.join(root, name), 'utf8')
        .replace(/<script[^>]+>[\s\S]*?<\/script>/g, s => /src="(games|signup-flow)\.js/.test(s) ? s : '');
      return route.fulfill({ contentType: 'text/html;charset=utf-8', body });
    }
    if (/^(?:[a-z.-]+\.css|games\.js|signup-flow\.js|fonts\/[\w.-]+\.woff2)$/.test(name)) {
      return route.fulfill({ path: path.join(root, name) });
    }
    return route.abort();
  });
  const p = await context.newPage();
  p.setDefaultTimeout(6000);
  p.on('pageerror', e => errors.push(e.message));
  const goto = name => p.goto(origin + '/' + name);
  const capture = async name => {
    if (!output) return;
    fs.mkdirSync(output, { recursive: true });
    await p.screenshot({ path: path.join(output, name + '-375.png') });
  };

  await goto('news.html?tab=scraps');
  // 스크롤 중 반복되던 아이콘 색 필터 없이 선택 색을 보존한다.
  const icon=p.locator('#nwScrapGroups .nw-bm svg').first();
  await icon.waitFor();
  assert.equal(await icon.evaluate(el=>getComputedStyle(el).filter),'none');
  assert.equal(await icon.evaluate(el=>getComputedStyle(el.querySelector('.bm-gray')).display),'none');
  await p.click('#nwScrapGroups .nw-note-btn');
  await p.fill('#nwScrapGroups textarea', '채용 메모 수정');
  await p.click('#nwScrapGroups .nw-save');
  await p.waitForSelector('#nwScrapGroups .nw-note:has-text("채용 메모 수정")');
  await p.click('#nwScrapGroups .nw-tag-btn');
  await p.fill('#nwScrapGroups .nw-edit input', '항공사');
  await p.click('#nwScrapGroups .nw-save');
  await p.waitForSelector('#nwScrapGroups .nw-mytag:has-text("항공사")');
  await p.click('#nwScrapGroups .nw-open');
  await p.waitForSelector('#nwReader.open');
  await p.evaluate(() => {
    const b = document.querySelector('#nwReaderActions .nw-bm');
    b.click(); b.click();
  });
  await p.waitForSelector('#nwToast.show');
  assert.equal(await p.evaluate(() => events.filter(v => v === 'delete').length), 1);
  assert.equal(await p.locator('#nwScrapGroups .nw-open').count(), 0);
  assert.equal(await p.isVisible('#nwScrapEmpty'), true);
  for (const width of [1280, 768, 375]) {
    await p.setViewportSize({ width, height: 812 });
    const close = await p.locator('#nwReaderClose').boundingBox();
    const toast = await p.locator('#nwToast').boundingBox();
    assert.ok(toast.y + toast.height <= close.y, width + 'px 닫기 버튼과 알림은 겹치지 않는다.');
    assert.ok(toast.x >= 0 && toast.x + toast.width <= width);
  }
  await capture('news-close');
  await p.click('#nwReaderClose', { timeout: 1500 });
  await p.waitForSelector('#nwReader', { state: 'hidden' });
  await p.evaluate(() => { window.fail = 'insert'; });
  await p.click('#nwToastUndo');
  await p.waitForSelector('#nwToastUndo:has-text("다시 시도")');
  assert.equal(await p.evaluate(() => rows.length), 0);
  await p.click('#nwToastUndo');
  await p.waitForSelector('#nwScrapGroups .nw-open');
  await p.reload();
  await p.waitForSelector('#nwScrapGroups .nw-open');
  assert.deepEqual(await p.evaluate(() => rows.map(r => [r.note, r.tag, r.created_at])), [['채용 메모 수정', '항공사', '2026-12-12T12:34:56Z']]);
  await p.locator('#nwScrapGroups .nw-note').scrollIntoViewIfNeeded();
  await capture('news-restored');
  await p.evaluate(() => { window.fail = 'delete'; });
  await p.click('#nwScrapGroups .nw-bm');
  await p.waitForSelector('#nwToast:has-text("변경을 확인하지 못했어요")');
  assert.equal(await p.getAttribute('#nwScrapGroups .nw-bm', 'aria-pressed'), 'true');
  assert.equal(await p.evaluate(() => rows[0].note), '채용 메모 수정');
  console.log('PASS 05, 14 스크랩 편집·이중 해제·빈 목록·닫기·복구 실패 후 재시도·새로고침');

  await p.click('[data-tab=all]');
  await p.waitForSelector('#nwCount:has-text("3건")');
  await p.click('#nwAirBtn');
  await p.click('.nw-opt[data-val=jejuair]');
  await p.waitForSelector('#nwList:has-text("제주항공")');
  await p.click('#nwScrapTab');
  await p.waitForFunction(() => document.querySelector('#nwAirBtn .pk-label').textContent === '항공사');
  await p.click('[data-tab=all]');
  await p.waitForSelector('#nwCount:has-text("3건")');
  assert.equal(await p.locator('#nwList .nw-open').count(), 3);
  await p.fill('#nwSearch', '채용');
  await p.waitForFunction(() => events.includes('채용'));
  await p.fill('#nwSearch', '수하물');
  await p.waitForTimeout(1500);
  assert.deepEqual(await p.locator('#nwList .nw-card-title').allTextContents(), ['제주항공 수하물']);
  assert.equal(await p.innerText('#nwCount'), '1건');
  await capture('news-search');
  console.log('PASS 13, 14 검색 응답 순서 역전 및 탭 간 필터·목록·건수 일치');

  await p.evaluate(() => { sessionStorage.loggedIn = '0'; });
  await goto('news.html');
  await p.click('#nwList .nw-open[data-id=a2]');
  p.once('dialog', d => d.accept());
  await p.click('#nwReaderActions .nw-bm');
  await p.waitForFunction(() => sessionStorage.loggedIn === '1' && document.querySelector('#nwReader.open')?.innerText.includes('제주항공'));
  assert.equal(new URL(p.url()).searchParams.get('a'), 'a2');
  await p.goBack();
  await p.waitForSelector('#nwList .nw-open[data-id=a2]');
  await p.waitForSelector('#nwReader', { state: 'hidden' });
  assert.equal(new URL(p.url()).searchParams.has('a'), false);
  console.log('PASS 15 비회원 스크랩에서 로그인 후 같은 기사 복귀·뒤로가기');

  await goto('lab-shelf.html');
  await p.click('#pkAir');
  await p.click('.opt[data-v=kal]');
  await p.click('[data-b=question]');
  assert.equal(await p.isVisible('#pkAir'), false);
  assert.equal(await p.innerText('#shCount'), '2건 / 전체 4건');
  assert.match(await p.innerText('#shList'), /공통 기출/);
  await capture('lab-filter');
  console.log('PASS 16 선택기가 숨겨지는 갈래에서도 공통 기출 표시');

  const clock = p.clock;
  await clock.install({ time: new Date('2026-12-21T12:00:00') });
  await clock.pauseAt(new Date('2026-12-21T12:00:01'));
  const click = selector => p.evaluate(s => document.querySelector(s).click(), selector);
  await goto('games.html#numbers');
  await click('[data-mode=p2]');
  await clock.runFor(110);
  await click('.gm-cell');
  await clock.runFor(1399);
  assert.equal(await p.evaluate(() => numGrid.style.opacity), '0.45');
  await clock.runFor(1);
  assert.equal(await p.evaluate(() => numGrid.style.opacity), '');
  await goto('games.html?practice=1#rps');
  await click('#gmGo');
  await clock.runFor(21300);
  await click('#rpsBtns button');
  const score = await p.innerText('#gmScore');
  await clock.runFor(450);
  assert.match(await p.innerText('#rpsInfo'), /쉬었다/);
  for (let i = 1; i <= 3; i++) await click('#rpsBtns button:nth-child(' + i + ')');
  assert.equal(await p.innerText('#gmScore'), score);
  await capture('game-break');
  await clock.runFor(2150);
  assert.match(await p.innerText('#rpsPhase'), /R2\/3.*문제 1$/);
  await p.evaluate(() => {
    const losing = { '가위': '보', '바위': '가위', '보': '바위' }[rpsMe.innerText.trim()];
    const b = [...rpsBtns.children].find(b => b.innerText.includes(losing));
    b.click(); b.click();
  });
  assert.equal(Number(await p.innerText('#gmScore')), Number(score) + 1);
  assert.deepEqual(errors, []);
  await context.close();
  console.log('PASS 17 숫자 800ms 준비 시간 및 가위바위보 휴식 중 입력 차단·2라운드 득점');
}

(async () => {
  const browser = await chromium.launch({ headless: true, channel: process.argv[3] || undefined });
  try { await run(browser); } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exitCode = 1; });
