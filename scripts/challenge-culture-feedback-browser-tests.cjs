/* 실제 학생·모집 화면을 운영 호출이 차단된 Chromium에서 확인한다. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {chromium} = require(process.argv[2] || 'playwright');

const root = path.resolve(__dirname, '..');
const origin = 'http://127.0.0.1:43784';
const output = process.env.DANCE_PREVIEW_DIR;
const fixedTime = '2026-12-08T10:00:00Z';

function fixture({fixedTime}) {
  const session = {user: {id: '00000000-0000-4000-8000-000000000013'}, access_token: 'fixture'};
  const mission = {
    id: '00000000-0000-4000-8000-000000000001', challenge: 'culture', round: 3,
    day_no: 1, title: '팀에서 내가 맡은 역할', body: '함께 일했던 경험에서 내가 맡은 역할과 행동을 정리해 보세요.',
    release_date: '2026-12-07', eligible: true
  };
  const mine = {id: 'own', mine: true, created_at: fixedTime, audio_path: null, shared: false, comments: []};
  const peer = {
    id: 'peer', author_label: '다온', created_at: fixedTime, shared: true, audio_path: null,
    body: '카페가 가장 붐비던 시간에 동료와 역할을 나눴습니다. 저는 주문이 밀린 순서를 확인하고 준비가 끝난 음료부터 인계했습니다.',
    comments: []
  };
  let submitted = false;
  const rounds = [
    {id: 'old', challenge: 'culture', round: 3, program_start: '2026-12-07', recruit_start: '2026-12-02', recruit_end: '2026-12-07', start_mode: 'scheduled'},
    {id: 'new', challenge: 'culture', round: 4, program_start: '2026-12-14', recruit_start: '2026-12-08', recruit_end: '2026-12-14', start_mode: 'scheduled', weekly_culture: true},
    {id: 'future', challenge: 'culture', round: 5, program_start: '2026-12-21', recruit_start: '2026-12-15', recruit_end: '2026-12-21', start_mode: 'scheduled', weekly_culture: true}
  ];
  const success = data => ({data});
  const failure = {error: {code: 'P0001', message: '테스트 재시도'}};
  window.failStudentSave = true;

  function from(table) {
    return new Proxy({}, {get(_, key) {
      const rows = table === 'challenge_rounds' ? rounds : [];
      if (key === 'then') return (resolve, reject) => Promise.resolve(success(rows)).then(resolve, reject);
      if (key === 'single' || key === 'maybeSingle') return () =>
        Promise.resolve(success(table === 'site_config' ? {value: '33000'} : null));
      return () => from(table);
    }});
  }

  const rpc = async (name, args = {}) => {
    const {p_action: action, p_data: data} = args;
    if (name === 'challenge_start_preview') return success({});
    if (name === 'challenge_culture_notebook' && args.p_mission === mission.id) {
      return success([{title: '댄.특.완 DAY 1. 팀워크', body: '승준노트에 저장한 연습 답변입니다.'}]);
    }
    if (name === 'challenge_room') {
      if (action === 'home') return success({server_now: fixedTime, history: [],
        cohorts: [{...mission, cohort_start: '2026-12-07', missions: [mission]}]});
      if (action === 'mission') return success({mission, answers: submitted ? [mine, peer] : [peer]});
      if (action === 'submit') {
        if (window.failStudentSave) { window.failStudentSave = false; return failure; }
        window.studentSave = data;
        submitted = true;
        mine.body = data.body;
        mine.shared = data.shared;
        return success({id: mine.id});
      }
      if (action === 'comment') { window.lastComment = data.body; return success({id: 'comment'}); }
    }
    if (name === 'challenge_peer_room') {
      if (action === 'state') return success({scope: mine.shared ? 'round' : 'private', inbox: []});
      if (action === 'scope') { mine.shared = data.scope === 'round'; return success({scope: data.scope}); }
    }
    if (name === 'challenge_shared_recordings' || name === 'challenge_recording_likes') {
      window.crossCohortRecordingRequest = true;
    }
    return success([]);
  };
  const methods = {
    getUser: async () => session.user, getSession: async () => session,
    getMyProfile: async () => ({...session.user, name: '테스트 참가자', role: 'member'}),
    requireSession: async () => session, requireConsent: async () => true, isAdmin: async () => false,
    sb: {from, rpc, functions: {invoke: async () => failure}, auth: {
      getSession: async () => success({session}), onAuthStateChange: () => success({subscription: {unsubscribe(){}}})
    }}
  };
  window.MONC = new Proxy(methods, {get: (obj, key) => key in obj ? obj[key] : async () => null});
}

async function widths(page, selector) {
  for (const width of [1280, 768, 375]) {
    await page.setViewportSize({width, height: 900});
    const rect = await page.locator(selector).first().boundingBox();
    assert.equal(await page.evaluate(() => innerWidth), width);
    assert.ok(rect && rect.x >= -1 && rect.x + rect.width <= width + 1, selector+' 너비 '+width);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), '가로 넘침 '+width);
  }
}

async function capture(page, name, selector) {
  if (!output) return;
  if (selector) await page.locator(selector).first().evaluate(element => element.scrollIntoView({block: 'start'}));
  await page.screenshot({path: path.join(output, name), animations: 'disabled'});
}

async function run() {
  const browser = await chromium.launch({executablePath: process.argv[3], args: ['--no-sandbox']});
  try {
    const context = await browser.newContext({viewport: {width: 375, height: 900}, serviceWorkers: 'block'});
    await context.addInitScript(fixture, {fixedTime});
    await context.route('**/*', async route => {
      const url = new URL(route.request().url());
      if (url.origin !== origin) return route.abort();
      const relative = url.pathname.slice(1);
      if (['supabase-config.js','inapp.js','scroll-keep.js','challenge-push.js'].includes(relative)) {
        return route.fulfill({contentType: 'text/javascript', body: ''});
      }
      const file = path.resolve(root, relative);
      return file.startsWith(root+path.sep) && fs.existsSync(file) && fs.statSync(file).isFile()
        ? route.fulfill({path: file}) : route.fulfill({status: 404, body: ''});
    });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    page.setDefaultTimeout(7000);

    await page.goto(origin+'/challenge-mission.html?id=00000000-0000-4000-8000-000000000001');
    await page.getByRole('button', {name: '승준노트 답변 불러오기'}).click();
    await page.locator('[data-culture-answer]').selectOption('0');
    assert.match(await page.locator('#mission-body').inputValue(), /승준노트에 저장한 연습 답변/);
    assert.equal(await page.locator('#mission-record').count(), 0);
    await page.getByRole('button', {name: '비공개로 저장'}).click();
    await page.getByText('제출을 완료하지 못했어요.', {exact: false}).waitFor();
    assert.match(await page.locator('#mission-body').inputValue(), /승준노트에 저장한 연습 답변/);
    await page.getByRole('button', {name: '비공개로 저장'}).click();
    await page.getByRole('radio', {name: '나만 보기'}).waitFor();
    assert.equal(await page.getByRole('radio', {name: '나만 보기'}).isChecked(), true);
    assert.equal(await page.evaluate(() => window.studentSave.shared), false);
    assert.equal(await page.locator('[data-peer-scope=peers]').count(), 0);
    await widths(page, '[data-answer=own]');
    await capture(page, 'MONC_Dance_Answer_Sharing_375.png', '[data-answer=own]');
    await page.getByRole('radio', {name: '우리 기수에 공유하고 피드백 받기'}).check();
    await page.getByText('공유 범위를 저장했어요.').waitFor();
    assert.equal(await page.locator('#mission-notice').textContent(), '');
    await page.getByRole('button', {name: '동료 피드백', exact: true}).click();
    assert.deepEqual(await page.locator('[data-peer-panel] h2').allTextContents(), ['우리 기수 답변']);
    await page.getByLabel('답변에서 좋았던 점이나 보완할 점').fill('동료에게 말을 건 행동도 써 보면 좋겠어요.');
    await page.getByRole('button', {name: '피드백 남기기'}).click();
    await page.getByText('피드백을 남겼어요.').waitFor();
    assert.equal(await page.evaluate(() => window.crossCohortRecordingRequest), undefined);
    await widths(page, '[data-peer-panel]');
    await capture(page, 'MONC_Dance_Peer_Only_375.png', '[data-peer-panel]');

    await page.clock.setFixedTime(new Date(fixedTime));
    await page.goto(origin+'/challenge-culture.html');
    await page.getByText('12월 14일(월) 시작 · 매주 모집', {exact: true}).waitFor();
    await widths(page, '#recruitChip');
    await page.evaluate(() => scrollTo(0,0));
    await capture(page, 'MONC_Dance_Weekly_375.png');
    await page.clock.setFixedTime(new Date('2026-12-14T15:00:01Z'));
    await page.reload();
    await page.getByText('12월 21일(월) 시작 · 매주 모집', {exact: true}).waitFor();

    assert.deepEqual(errors, []);
    console.log('PASS 댄특완 모집 주차 전환, 글 불러오기·비공개·우리 기수 공유·댓글·재시도, 375/768/1280px');
  } finally {
    await browser.close();
  }
}

run().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
