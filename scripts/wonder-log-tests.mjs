import { PGlite } from '@electric-sql/pglite';
import { chromium } from 'playwright-core';
import { WebSocketServer } from 'ws';
import { randomUUID } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { join, extname } from 'node:path';
import assert from 'node:assert/strict';
process.on('uncaughtException', (e) => {
  console.error(e.message, e.stack?.slice(0, 600));
  process.exit(1);
});
const root = process.env.WL_REPO || process.cwd();
const read = (path) => readFile(join(root, path), 'utf8');
const migration = (name) => read('supabase/migrations/' + name);
const db = new PGlite();
const query = async (sql, params = []) => (await db.query(sql, params)).rows;
const one = async (sql, params) => (await query(sql, params))[0]?.value;
const [admin, student, peer, first, second, outsider, courseA, classA, enrollment, peerEnrollment, app, peerApp] =
  Array.from({ length: 12 }, randomUUID);
const existing = await read('scripts/wonder-sojae-tests.mjs');
const start = existing.indexOf('create role anon;'),
  end = existing.indexOf('create publication supabase_realtime;', start);
assert(start > 0 && end > start);
await db.exec(existing.slice(start, end) + 'create publication supabase_realtime;');
for (const [i, id] of [student, peer, first, second, outsider, admin].entries())
  await query('insert into public.members(id,name,email,role,agreed_at) values($1,$2,$3,$4,now())', [
    id,
    ['김하린', '이서윤', '유리쌤', '새암쌤', '다른 선생님', '관리자'][i],
    i + '@example.invalid',
    id === admin ? 'admin' : 'member',
  ]);
for (const name of [
  '20260730150000_answer_program.sql',
  '20261013064830_academy_coursework.sql',
  '20261203152702_wonder_programs.sql',
  '20261204073140_wonder_intake_selection.sql',
  '20261204075737_wonder_course_visibility.sql',
  '20261204085855_wonder_simple_intake.sql',
  '20261204121730_wonder_private_video_storage.sql',
  '20261204163156_wonder_test_application_delete.sql',
  '20261205102809_wonder_class_sessions.sql',
])
  await db.exec((await migration(name)).replace(/^create extension if not exists pgcrypto;$/m, ''));
await db.exec(await readFile('supabase/migrations/20261216120200_wonder_log_pilot.sql', 'utf8'));
const program = await one("select id value from wonder_private.programs where slug='wonder-1'");
await query("update wonder_private.programs set slug='wonder-attendance-verification' where id=$1",[program]);
await query("insert into academy_private.courses(id,title) values($1,'테스트 A반')", [courseA]);
await query(
  "insert into wonder_private.groups(id,program_id,kind,name,capacity,course_id) values ($1,$2,'class','A반',20,$3)",
  [classA, program, courseA],
);
await query(
  `insert into academy_private.enrollments(id,course_id,member_id,display_name,starts_on)
  values ($1,$3,$4,'김하린',current_date+1),($2,$3,$5,'이서윤',current_date+1)`,
  [enrollment, peerEnrollment, courseA, student, peer],
);
await query(
  `insert into wonder_private.applications(id,program_id,member_id,class_id,enrollment_id)
  values ($1,$3,$4,$6,$7),($2,$3,$5,$6,$8)`,
  [app, peerApp, program, student, peer, classA, enrollment, peerEnrollment],
);
assert(process.env.WL_SCHEMA, 'WL_SCHEMA에 비공개 검증 양식 경로를 지정하세요.');
const schema = JSON.parse(await readFile(process.env.WL_SCHEMA, 'utf8'));
await query('insert into wonder_private.log_template values($1,$2)', [program, JSON.stringify(schema)]);
async function rpc(user, act, p) {
  return db.transaction(async (tx) => {
    await tx.query("select set_config('request.jwt.claim.sub',$1,true)", [user]);
    await tx.exec('set local role authenticated');
    return (await tx.query('select public.wonder_log($1,$2::jsonb) value', [act, JSON.stringify(p)])).rows[0].value;
  });
}
await query('insert into wonder_private.log_pilot values ($1,$2,$3)',[app,classA,student]);
await query('insert into wonder_private.log_teachers(group_id,person) values($1,$2),($1,$3)',[classA,first,second]);
assert.deepEqual(await rpc(peer,'list'),[]);
assert.deepEqual(await rpc(admin,'list'),[]);
assert.equal((await rpc(student,'entry',{app})).enabled,true);
assert.equal((await rpc(peer,'entry',{app:peerApp})).enabled,false);
await assert.rejects(rpc(admin,'assign',{group:classA,email:'4@example.invalid'}),{code:'42501'});
await assert.rejects(rpc(peer,'open',{app:peerApp,session:randomUUID()}),{code:'42501'});
await query('insert into wonder_private.log_pilot values ($1,$2,$3)',[peerApp,classA,peer]);
for (const user of [peer, outsider, admin])
  await assert.rejects(rpc(user, 'open', { app, session: randomUUID() }), { code: '42501' });
console.log('DB 권한 확인 · 같은 반 친구, 미배정 강사, 관리자 차단');
const cookies = new Map(),
  getUser = (req) => cookies.get(req.headers.cookie?.split('wl=')[1]);
const host = createServer(async (req, res) => {
  const path = new URL(req.url, 'http://localhost').pathname.slice(1);
  const user = getUser(req);
  try {
    if (!user) {
      res.writeHead(403).end();
      return;
    }
    if (path === 'call') {
      let raw = '';
      for await (const chunk of req) raw += chunk;
      const { act, p } = JSON.parse(raw);
      const data = await rpc(user, act, p);
      res.end(JSON.stringify({ data }));
      if (p.pos !== undefined || p.changes?.length || act === 'topic') {
        for (const ws of sockets.clients)
          if (ws.book === p.app && ws.readyState === 1 && (await canSee(ws.user, ws.book))) ws.send('changed');
      }
      return;
    }
    if (path === 'mock.js') {
      res.end(`window.MONC={requireSession:async()=>true,requireConsent:async()=>true,sb:{
     rpc:async(name,args)=>{if(name!=='wonder_log')throw Error(name);return (await fetch('/call',{method:'POST',body:JSON.stringify(args)})).json()},
     channel(name){const x={on(kind,rule,cb){x.cb=cb;x.id=rule.filter.split('eq.')[1];return x},subscribe(status){
       x.ws=new WebSocket('ws://'+location.host+'/'+x.id);x.ws.onmessage=()=>x.cb();x.ws.onopen=()=>status?.('SUBSCRIBED');x.ws.onclose=()=>status?.('CLOSED');return x}};return x},
     removeChannel:x=>x.ws?.close()
   }}`);
      return;
    }
    if (
      !/^(wonder-log[\w.-]*|tokens.css|vendor\/wonder-log[\w.-]*|fonts\/(?:suit|classroom)\/[\w.-]+|images\/[\w/.-]+)$/.test(
        path,
      ) ||
      path.includes('..')
    ) {
      res.writeHead(404).end();
      return;
    }
    let file = await readFile(path).catch(() => readFile(join(root, path)));
    if (path.endsWith('.html'))
      file = file
        .toString()
        .replace(
          /<script[^>]*src="(?:https:[^"]+|supabase-config.js|nav.js[^"]*|inapp.js[^"]*)"[^>]*><\/script>/g,
          '',
        )
        .replace('<head>', '<head><script src="/mock.js"></script>')
        .replace(/<link[^>]*href="nav.css[^"]*"[^>]*>/g, '');
    res.setHeader(
      'Content-Type',
      {
        '.js': 'application/javascript',
        '.mjs': 'application/javascript',
        '.css': 'text/css',
        '.woff2': 'font/woff2',
        '.png': 'image/png',
      }[extname(path)] || 'text/html; charset=utf-8',
    );
    res.end(file);
  } catch (e) {
    console.error(path, e.code, e.message);
    res.end(JSON.stringify({ error: { code: e.code, message: e.message } }));
  }
});
const canSee = (uid, book) =>
  db.transaction(async (tx) => {
    await tx.query("select set_config('request.jwt.claim.sub',$1,true)", [uid]);
    await tx.exec('set local role authenticated');
    return !!(await tx.query('select app from public.wonder_log_updates where app=$1', [book])).rows.length;
  });
const sockets = new WebSocketServer({ server: host });
sockets.on('connection', (ws, req) => {
  ws.user = getUser(req);
  ws.book = req.url.slice(1);
  if (!ws.user) ws.close();
});
await new Promise((resolve) => host.listen(0, '127.0.0.1', resolve));
const base = 'http://127.0.0.1:' + host.address().port;
const browsers = [],
  errors = [],
  blocked = [];
let next;
async function launch(id, width = 1280) {
  const browser = await chromium.launch({
    executablePath: process.env.WONDER_CHROME || 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
    headless: true,
    args: ['--disable-background-networking', '--disable-features=msEdgeSidebarV2'],
  });
  browsers.push(browser);
  const context = await browser.newContext({ viewport: { width, height: 870 }, locale: 'ko-KR' });
  const value = randomUUID();
  cookies.set(value, id);
  await context.addCookies([{ name: 'wl', value, url: base, httpOnly: true }]);
  await context.route('**/*', (route) => {
    if (
      route
        .request()
        .url()
        .startsWith(base + '/')
    )
      return route.continue();
    blocked.push(route.request().url());
    return route.abort();
  });
  const page = await context.newPage();
  page.setDefaultTimeout(7000);
  page.on('pageerror', (e) => {
    console.error(e);
    errors.push(e.message);
  });
  page.on('console', (m) => {
    if (m.type() === 'error') console.error(m.text());
  });
  await page.goto(base + '/wonder-log.html?app=' + app + '#w2.q2');
  return page;
}
const edit = (page, key = 'w2.q2.final') => page.locator('[data-field="' + key + '"] .ql-editor');
async function wait(page, text, key = 'w2.q2.final') {
  try {
    await page.waitForFunction(
      ({ text, key }) => document.querySelector('[data-field="' + key + '"] .ql-editor')?.textContent === text,
      { text, key },
    );
  } catch (e) {
    console.error('불일치', text, await edit(page, key).textContent());
    throw e;
  }
}
const saved = (page) =>
  page
    .locator('#save')
    .getByText('저장됨', { exact: true })
    .or(page.locator('#save:text-is("저장됨")'))
    .first()
    .waitFor();
try {
  const [a, t] = await Promise.all([launch(student, 375), launch(first)]);
  const both = [a, t];
  await Promise.all(both.map((p) => edit(p).waitFor()));
  assert.equal(await one('select count(*)::int value from wonder_private.log_books'), 1);
  console.log('학생·강사 개별 브라우저, 동시 최초 개설 1권');
  await edit(a).click();
  await a.keyboard.insertText('걷고 마음을 정리합니다.');
  await wait(t, '걷고 마음을 정리합니다.');
  await edit(t).click();
  await t.keyboard.press('Control+Home');
  await edit(a).click();
  await a.keyboard.press('Control+End');
  const started = Date.now();
  await Promise.all([t.keyboard.insertText('천천히 '), a.keyboard.insertText(' 다시 집중합니다.')]);
  const phrase = '천천히 걷고 마음을 정리합니다. 다시 집중합니다.';
  await Promise.all(both.map((p) => wait(p, phrase)));
  console.log('양방향 한글 병합', Date.now() - started, 'ms', phrase);
  await t.keyboard.press('Control+z');
  const undone = '걷고 마음을 정리합니다. 다시 집중합니다.';
  await Promise.all(both.map((p) => wait(p, undone)));
  console.log('강사 실행 취소 후 학생 문장 유지');
  await a.context().setOffline(true);
  await edit(a).click();
  await a.keyboard.press('Control+End');
  await a.keyboard.insertText(' 한 걸음 더.');
  await edit(t).click();
  await t.keyboard.press('Control+Home');
  await t.keyboard.insertText('매일 ');
  await saved(t);
  await a.context().setOffline(false);
  const last = '매일 ' + undone + ' 한 걸음 더.';
  await Promise.all(both.map((p) => wait(p, last)));
  await Promise.all(both.map(saved));
  console.log('연결 끊김 중 양쪽 수정 후 병합', last);
  await Promise.all(both.map((p) => p.close()));
  const [a2, t2] = await Promise.all(
    both.map(async (p, i) => {
      const x = await p.context().newPage();
      x.setDefaultTimeout(7000);
      x.on('pageerror', (e) => {
        console.error(e);
        errors.push(e.message);
      });
      await x.goto(base + '/wonder-log.html?app=' + app + '#w2.q2');
      await wait(x, last);
      return x;
    }),
  );
  console.log(
    '두 창 종료 후 다시 열기 일치 · DB 저장',
    await one('select revision::int value from wonder_private.log_books'),
  );
  const ime = await a2.context().newCDPSession(a2);
  await a2.waitForFunction(() => document.getElementById('peers').textContent === '유리쌤');
  await t2.waitForFunction(() => document.getElementById('peers').textContent === '김하린');
  console.log('재접속 시 본인 중복 없이 상대방만 표시');
  const compose = async (text) =>
    ime.send('Input.imeSetComposition', { text, selectionStart: text.length, selectionEnd: text.length });
  await edit(a2).click();
  await a2.keyboard.press('Control+End');
  await compose(' ㄱ');
  await compose(' 가');
  await edit(t2).click();
  await t2.keyboard.press('Control+Home');
  await t2.keyboard.insertText('아침에 ');
  await saved(t2);
  await t2.waitForTimeout(210);
  await compose(' 가을');
  await ime.send('Input.insertText', { text: ' 가을' });
  const final = '아침에 ' + last + ' 가을';
  await Promise.all([a2, t2].map((p) => wait(p, final)));
  console.log('한글 조합 중 교사 문장 삽입 통과');
  await a2.locator('.ql-cursor').first().waitFor({ state: 'attached' });
  console.log('다른 편집자 커서 수신 확인');
  await t2.getByText('다음 학생 →').click();
  await t2.waitForURL('**/*app=' + peerApp + '#w2.q2');
  await wait(t2, '');
  await edit(t2).click();
  await t2.keyboard.insertText('두 번째 학생의 답변');
  await saved(t2);
  await t2.getByText('다음 학생 →').click();
  await t2.waitForURL('**/*app=' + app + '#w2.q2');
  await wait(t2, final);
  await wait(a2, final);
  console.log('A → B → A 같은 문항 전환과 기록 분리 확인');
  await a2.evaluate(() => document.activeElement.blur());
  const toQ = async (p, key) =>
    p.locator('[id="' + key + '"]').evaluate((el) => el.scrollIntoView({ block: 'start' }));
  for (const w of [320, 375, 768, 1280]) {
    const page = w === 375 ? a2 : t2;
    await page.setViewportSize({ width: w, height: 870 });
    await toQ(page, 'w2.q2');
    await page.waitForTimeout(200);
    assert.equal(
      await page.evaluate(async () => {
        const font = await document.fonts.load('700 16px Pretendard', '면접 연습');
        return (
          font[0]?.status === 'loaded' &&
          Array.from(document.querySelectorAll('#app *, #panel *'))
            .filter((el) => el.offsetWidth && el.innerText)
            .every((el) => getComputedStyle(el).fontFamily.includes('Pretendard'))
        );
      }),
      true,
    );
    const metrics = await page.evaluate(() => ({
      width: innerWidth,
      scroll: document.documentElement.scrollWidth,
      sections: document.querySelectorAll('section').length,
      fields: document.querySelectorAll('[data-field]').length,
      questions: document.querySelectorAll('.pair').length,
    }));
    console.log('화면 검수', metrics);
    assert.equal(metrics.width, metrics.scroll);
    assert.equal(metrics.sections, 13);
    assert.equal(metrics.questions, 6);
    await page.screenshot({ path: 'wonder-log-' + w + '.png' });
  }
  const write = async (p, k, s) => {
    await edit(p, k).click();
    await p.keyboard.press('Control+End');
    await p.keyboard.insertText(s);
    await saved(p);
  };
  await write(a2, 'w2.q1.draft', '저는 함께 일하는 기쁨을 압니다.');
  await wait(t2, '저는 함께 일하는 기쁨을 압니다.', 'w2.q1.draft');
  const copy = (p) => p.locator('[data-action="copy"][data-key="w2.q1"]').evaluate((el) => el.click());
  await Promise.all([copy(a2), copy(t2)]);
  for (const p of [a2, t2]) await wait(p, '저는 함께 일하는 기쁨을 압니다.', 'w2.q1.final');
  console.log('시작 동시 클릭 중복 없이 한 번만 복사');
  await write(t2, 'w2.q1.final', ' 함께 성장합니다.');
  await wait(a2, '저는 함께 일하는 기쁨을 압니다. 함께 성장합니다.', 'w2.q1.final');
  await wait(a2, '저는 함께 일하는 기쁨을 압니다.', 'w2.q1.draft');
  await a2.getByText('내 답변 모아보기').click();
  assert.match(await a2.locator('dialog').innerText(), /함께 성장합니다/);
  await a2.keyboard.press('Escape');
  console.log('초안 보존 · 수정본만 복습');
  const click = async (page, sel) =>
    page
      .locator(sel)
      .first()
      .evaluate((el) => el.click());
  const input = async (page, action, value) => {
    await click(page, '[data-action="' + action + '"]');
    await page.locator('#entry input').fill(value);
    await page.locator('#entry button').click();
    await page.locator('#entry').waitFor({ state: 'hidden' });
    await saved(page);
  };
  await a2.getByText('변경 이력').click();
  await a2.selectOption('#pick', 'w2.q1.final');
  await a2.locator('[data-action="preview"]').last().click();
  a2.once('dialog', (dialog) => dialog.accept());
  await a2.locator('[data-action="restore"]').click();
  await wait(t2, '저는 함께 일하는 기쁨을 압니다.', 'w2.q1.final');
  await wait(t2, final);
  console.log('이전 버전 미리보기와 문항별 복원');
  await input(t2, 'ask', '면접에서 가장 중요한 점은?');
  await edit(a2, 'w2.extra1.draft').waitFor();
  await write(a2, 'w2.extra1.draft', '미소입니다.');
  await click(t2, '[data-key="w2.extra1"][data-action="skip"]');
  await a2.locator('[id="w2.extra1"].excluded').waitFor();
  await wait(a2, '미소입니다.', 'w2.extra1.draft');
  console.log('선생님 추가 질문 · 제외 후 기록 유지');
  await input(a2, 'name', '첫 항공사');
  await write(a2, 'o5.initial.q1.f0', '첫 항공사 답변');
  await input(a2, 'other', '둘째 항공사');
  await t2
    .locator('.airline:not(.past) > strong')
    .getByText('둘째 항공사')
    .or(t2.locator('.airline:not(.past) > strong:text-is("둘째 항공사")'))
    .first()
    .waitFor();
  const id = await a2.locator('.airline:not(.past)').first().getAttribute('id');
  await wait(t2, '', id + '.q1.f0');
  await write(t2, id + '.q1.f0', '둘째 답변');
  await input(a2, 'other', '첫 항공사');
  await wait(a2, '첫 항공사 답변', 'o5.initial.q1.f0');
  await wait(a2, '둘째 답변', id + '.q1.f0');
  for (let x = 1; x <= 6; x++) {
    await write(a2, 'o3.q' + x + '.f0', '대한항공 ' + x);
    if (x > 1) await write(t2, 'o5.initial.q' + x + '.f0', 'LCC ' + x);
  }
  await write(a2, 'o6.note.f0', '마지막 수업');
  await input(t2, 'topic', '서비스 상황 면접');
  await a2.locator('#topic:text-is("서비스 상황 면접")').waitFor();
  await a2.reload();
  for (let x = 1; x <= 6; x++) {
    await wait(a2, '대한항공 ' + x, 'o3.q' + x + '.f0');
    await wait(a2, x === 1 ? '첫 항공사 답변' : 'LCC ' + x, 'o5.initial.q' + x + '.f0');
  }
  await wait(a2, '마지막 수업', 'o6.note.f0');
  console.log('기업분석 12개 재접속, 회사 교체·복귀, 반 주제 변경과 메모 분리');
  const long = '한 문단의 호흡을 다듬으며 다음 서비스 상황에 어떻게 응대할지 연습합니다. '.repeat(60);
  await write(a2, 'w3.q1.draft', long);
  await wait(t2, long, 'w3.q1.draft');
  const scroll = await edit(a2, 'w3.q1.draft').evaluate((el) => [el.clientHeight, el.scrollHeight]);
  assert(scroll[0] >= scroll[1] - 2);
  await a2.context().setOffline(true);
  await edit(a2, 'w3.q2.note').click();
  await a2.keyboard.insertText('다시 연결할 때까지 보존');
  await a2.waitForTimeout(240);
  await a2.close();
  await write(t2, 'w3.q2.note', '함께 수정');
  await a2.context().setOffline(false);
  const recovered = await a2.context().newPage();
  recovered.setDefaultTimeout(8000);
  await recovered.goto(base + '/wonder-log.html?app=' + app + '#w3.q2');
  await edit(recovered, 'w3.q2.note').waitFor();
  await saved(recovered);
  const loaded = await edit(recovered, 'w3.q2.note').textContent();
  assert.match(loaded, /다시 연결할 때까지 보존/);
  assert.match(loaded, /함께 수정/);
  await wait(t2, loaded, 'w3.q2.note');
  console.log('긴 본문 자동 높이와 오프라인 창 종료 후 재접속 복구 확인');
  await query('delete from wonder_private.log_teachers where group_id=$1 and person=$2',[classA,first]);
  await t2.getByText('열람 권한이 변경되었어요.', { exact: false }).waitFor();
  await assert.rejects(rpc(first, 'sync', { app, session: randomUUID() }), { code: '42501' });
  assert.equal(await canSee(first, app), false);
  assert.equal(await canSee(peer, app), false);
  await rpc(second, 'open', { app, session: randomUUID() });
  await query("update academy_private.enrollments set status='completed' where id=$1", [enrollment]);
  await recovered.reload();
  await wait(recovered, final);
  assert.equal(await edit(recovered).getAttribute('contenteditable'), 'false');
  await assert.rejects(rpc(second, 'open', { app, session: randomUUID() }), { code: '42501' });
  console.log('배정 변경 후 연결 종료·타 강사 유지 · 종강 후 본인 읽기 전용');
  assert.deepEqual(errors, []);
  assert.deepEqual(blocked, []);
  console.log('PASS · 운영 사이트 네트워크 요청 없음');
} finally {
  await Promise.all(browsers.map((b) => b.close()));
  sockets.close();
  host.close();
  await db.close();
}
