// 외부 연결 없이 첫 화면, 인증 지연, 홈 사진의 준비 시점과 확대 동작을 검사한다.
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const engine = require(process.argv[2] || 'playwright')[process.env.TEST_ENGINE || 'chromium'];
const root = path.resolve(__dirname, '..');
const origin = 'https://monc.test';

function fixture() {
  if (!window.sdkReady) throw Error('인증 설정이 SDK보다 먼저 실행됨');
  window.reads = [];
  function from(name) {
    reads.push(name);
    const data = name === 'reviews' ? [
      {id:'test', kind:'ke20', quote:'모의 면접을 연습했습니다.', created_at:'2026-12-30'}
    ] : [];
    const query = {then:(ok, fail) => Promise.resolve({data}).then(ok, fail), maybeSingle:async () => ({data:null})};
    for (const key of ['select','limit','eq','in','order','filter','neq','not','gt','gte','lt','lte','is','or','range']) {
      query[key] = () => query;
    }
    return query;
  }
  async function rpc(name) {
    reads.push(name);
    if (name === 'wonder_catalog') return {data:[
      {slug:'wonder-1', name:'원더몬크 1기', phase:'closed', open:false, policy:{course:'wondermonc', project:'신인감독 김몬크'}}
    ]};
    return {data:{ok:true, items:[]}};
  }
  window.MONC = {
    getSession:async () => null, getMyProfile:async () => null, requireSession:async () => false,
    loadConfig:async () => ({}), sb:{rpc, from, auth:{onAuthStateChange(){}}}
  };
}

async function check(browser, width) {
  const page = await browser.newPage({viewport:{width,height:812}, isMobile:width<800,
    hasTouch:width<800, serviceWorkers:'block', reducedMotion:'reduce'});
  page.setDefaultTimeout(6000);
  const images = new Set(), errors = [];
  page.on('pageerror', error => errors.push(error.message));
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  await page.route('**/*', async route => {
    const url = new URL(route.request().url());
    if (route.request().method() !== 'GET') return route.abort();
    if (url.href.startsWith('https://cdn.jsdelivr.net/npm/@supabase/')) {
      await gate;
      return route.fulfill({contentType:'text/javascript', body:'window.sdkReady=true'});
    }
    if (url.origin !== origin) return route.abort();
    if (url.pathname === '/supabase-config.js') {
      return route.fulfill({contentType:'text/javascript',body:'(' + fixture.toString() + ')()'});
    }
    const file = path.resolve(root, '.' + decodeURIComponent(url.pathname));
    if (!file.startsWith(root + path.sep) || !fs.existsSync(file)) return route.abort();
    if (url.pathname.startsWith('/images/')) images.add(path.basename(file));
    return route.fulfill({path:file});
  });
  try {
    await page.goto(origin + '/index.html', {waitUntil:'commit'});
    await page.waitForSelector('#spotlight[data-tone="spot-class"]');
    await page.waitForSelector('#hamburger');
    await page.waitForFunction(() => document.fonts.check('500 16px "MONC Home"', '교육과정'));
    assert.equal(await page.evaluate(() => !!window.MONC || !!window.sdkReady), false);
    const hero = page.locator('#spotlight');
    const start = await hero.boundingBox();
    assert(start.height > 400 && start.y >= 0);
    await page.locator('.spot-next').click();
    await page.waitForSelector('#spotlight[data-tone="spot-life"]');
    await page.locator('.spot-prev').click();
    release();
    await page.waitForSelector('#wonderOpenEntry.spot-compact');
    await page.waitForSelector('#homeReviews a');
    await page.waitForLoadState('load');
    await page.waitForFunction(() => ['home-banners','home-community','home-youtube','monstudy-notice','flight'].every(name => {
      const link = document.querySelector('link[href^="' + name + '.css"]');
      return link?.rel === 'stylesheet' && !!link.sheet && matchMedia(link.media || 'all').matches;
    }));
    const end = await hero.boundingBox();
    assert(Math.abs(start.y - end.y) < 2 && Math.abs(start.height - end.height) < 2);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
    const reads = await page.evaluate(() => window.reads);
    for (const key of ['monstudy_monthly','recruit_rounds','wonder_catalog','reviews']) {
      assert.equal(reads.filter(name => name === key).length, 1, key);
    }
    const first = width <= 739 ? 'main-class-mobile.webp' : 'main-class.webp';
    assert.deepEqual([...images].filter(file => file.startsWith('main-class')), [first]);
    assert(images.has('busan.webp'));
    for (const file of ['video-class.webp','feedback.webp','basics.webp','premia.webp','home-recruit-wonder.webp','home-wonder-title.webp']) {
      assert(!images.has(file), '초기에 요청된 사진 ' + file);
    }
    if (process.env.HOME_TEST_OUT) await page.screenshot({path:path.join(process.env.HOME_TEST_OUT,'home-'+width+'.png')});
    await page.locator('.spot-dots button').nth(2).click();
    await page.waitForSelector('#spotlight[data-tone="spot-stories"]');
    await page.waitForFunction(() => performance.getEntriesByType('resource').some(e => e.name.endsWith('/premia.webp')));
    assert.equal(await page.locator('.spot-stories').getAttribute('href'), '#doors');
    await page.locator('.spot-dots button').first().click();
    await page.locator('.spot-class').click();
    await page.waitForSelector('#quick-links.photos-ready');
    await page.waitForFunction(() => [...document.querySelectorAll('#quick-links img')].every(img => img.complete && img.naturalWidth));
    assert(images.has('guest.webp'));
    await page.locator('.spot-dots button').nth(3).click();
    await page.locator('.spot-wonder').click();
    await page.waitForSelector('#projectLayer[open]');
    await page.keyboard.press('Escape');
    await page.locator('.spot-dots button').nth(1).click();
    await page.locator('.spot-life').click();
    const rail = page.locator('.field-rail');
    const card = rail.locator('button:not([aria-hidden])');
    assert.equal(await card.count(), 26);
    const ready = index => page.waitForFunction(i => {
      const img = document.querySelector('.field-rail button:not([aria-hidden])[data-flow-item="' + i + '"] img');
      const box = img.getBoundingClientRect();
      return box.right > 0 && box.left < innerWidth && img.complete && img.naturalWidth > 0;
    }, index);
    assert.equal(await card.first().locator('img').getAttribute('loading'), 'eager');
    assert.equal(await card.nth(1).locator('img').getAttribute('loading'), 'lazy');
    await ready(0);
    assert((await card.first().locator('img').getAttribute('src')).endsWith('/cards/video-class.webp'));
    assert(!await page.evaluate(() => performance.getEntriesByType('resource').some(e => e.name.endsWith('/home-scenes/video-class.webp'))));
    await card.first().click();
    const viewer = page.locator('#fieldViewer[open]');
    await viewer.waitFor();
    assert((await viewer.locator('img').getAttribute('src')).endsWith('/home-scenes/video-class.webp'));
    await viewer.locator('[data-back]').click();
    assert.equal(await viewer.locator('.field-count').textContent(), '26 / 26');
    assert.equal(await viewer.locator('img').evaluate(async img => {await img.decode();return img.src.endsWith('/feedback.webp')}), true);
    await page.keyboard.press('Escape');
    await page.locator('#moncField [data-back]').first().click();
    await ready(25);
    await page.locator('#monstudy .tb-choices button').nth(1).click();
    await page.waitForFunction(() => getComputedStyle(document.querySelector('.tb-film')).backgroundImage.includes('mock.webp'));
    await page.locator('.team-rail button:not([aria-hidden])').first().click();
    await page.waitForSelector('#teamPanel[open]');
    await page.keyboard.press('Escape');
    images.clear();
    await page.goto(origin + '/index.html?wonder=mine');
    assert.equal(await hero.isVisible(), false);
    assert.equal(await page.locator('#moncField').isVisible(), false);
    assert(!images.has('main-class.webp') && !images.has('main-class-mobile.webp'));
    if (width === 375) {
      await page.emulateMedia({reducedMotion:'no-preference'});
      images.clear();
      await page.goto(origin + '/index.html');
      await page.waitForSelector('#spotlight[data-tone="spot-class"]');
      await page.waitForFunction(() => performance.getEntriesByType('resource').some(e => e.name.endsWith('/busan.webp')));
      assert.equal(await hero.getAttribute('data-tone'), 'spot-class');
      assert(!images.has('video-class.webp'));
      await page.waitForSelector('#spotlight[data-tone="spot-life"]');
      await page.locator('.spot-play').click();
      assert.equal(await page.locator('.spot-play.stopped').count(), 1);
    }
    assert.deepEqual(errors, []);
    console.log(width, '인증 지연·조회 횟수·배너·현장 사진·스터디·연구진·내 원더몬크 통과');
  } finally {
    release();
    await page.close();
  }
}
(async () => {
  const browser = await engine.launch({executablePath:process.argv[3] || undefined});
  try { for (const width of [375,768,1280]) await check(browser, width); }
  finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
