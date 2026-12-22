// 기존 회원 환경만 대체하고 실제 페이지와 마이그레이션으로 사용자 경로를 검증한다.
import path from 'node:path';
import fs from 'node:fs/promises';
import { createRequire } from 'node:module';
import assert from 'node:assert/strict';
import { deflateRawSync } from 'node:zlib';
import { examplePlayer, mediaRange } from './wonder-preview-media.mjs';
const require = createRequire(import.meta.url);
export async function browserCheck({ as, api, json, admin, student, reviewer, second, other, program, app, example, exampleMembers, testProgram, classFixture, privateIntake }) {
  const { chromium, webkit } = require(process.env.WONDER_PLAYWRIGHT || 'playwright-core');
  const folder = path.resolve(process.env.WONDER_SHOTS || '../검토화면');
  await fs.mkdir(folder, { recursive: true });
  const b = process.env.WONDER_WEBKIT === '1'
    ? await webkit.launch()
    : await chromium.launch({
      executablePath: process.env.WONDER_CHROME,
      headless: true,
      args: ['--disable-background-networking', '--no-sandbox'],
    });
  const errors = [];
  const ctx = await b.newContext({ viewport: { width: 375, height: 812 }, locale: 'ko-KR', timezoneId: 'Asia/Seoul', reducedMotion: 'reduce' });
  const pg = await ctx.newPage();
  if (process.env.WONDER_BROWSER === 'test-class') pg.setDefaultTimeout(10000);
  pg.on('pageerror', (e) => errors.push(e.message));
  let actor = other, failSave = false, fakeMediaCount = 0, catalogListing, standaloneDesk = false;
  let serial = Promise.resolve();
  const unavailable = (route) => route.fulfill({ status: 200, contentType: 'text/javascript', body: '' });
  const origin = 'https://wonder.test';
  const tusLibrary = process.env.WONDER_TUS ||
    createRequire(
      process.env.WONDER_PLAYWRIGHT ? path.join(process.env.WONDER_PLAYWRIGHT, 'package.json') : import.meta.url,
    ).resolve('tus-js-client/dist/tus.min.js');
  let totalBytes = 0, receivedBytes = 0, interruptTransfer = true;
  const injected =
    "window.MONC={getSession:async()=>({user:{id:window.__actor}}),requireSession:async()=>({user:{id:window.__actor}}),requireConsent:async()=>true,getMyProfile:async()=>({name:'검수 지원자',email:'test@example.invalid',phone:'010-0000-0000'}),sb:{rpc:(name,args)=>window.__rpc(name,args),auth:{onAuthStateChange:()=>({}),getSession:async()=>({data:{session:{user:{id:window.__actor},access_token:'fixture-authorization'}}})},functions:{invoke:async(name,{body})=>window.__media(body)}}};";
  await pg.exposeFunction('__rpc', (name, args) => {
    async function doCall() {
      try {
        await as(actor);
        if (name === 'wonder_catalog' && !args.p_slug && catalogListing) return catalogListing;
        if (name === 'wonder_catalog') return { data: await json('select public.wonder_catalog($1) j', [args.p_slug]) };
        if (name === 'wonder_invite_catalog') return { data: await json('select public.wonder_invite_catalog($1,$2) j', [args.p_slug, args.p_invite]) };
        if (name === 'academy_api') return { data: await json('select public.academy_api($1,$2) j', [args.p_action, JSON.stringify(args.p)]) };
        if (name === 'wonder_feed') return { data: await json('select public.wonder_feed($1,$2) j', [args.p_action, JSON.stringify(args.p)]) };
        if (name !== 'wonder_api') return { error: { message: '미연결', code: 'PGRST202' } };
        if (failSave && args.p_action === 'review_save') return { error: { message: '연결을 다시 확인해 주세요.' } };
        const data = await api(args.p_action, args.p);
        if (standaloneDesk && args.p_action === 'desk') data.allcare_available = false;
        return { data };
      } catch (e) {
        return { error: { message: e.message, code: e.code } };
      }
    }
    serial = serial.then(doCall, doCall);
    return serial;
  });
  await pg.exposeFunction('__media', (body) => {
    const handle = async () => {
      await as(actor);
      if (body.action === 'prepare') {
        assert.equal(body.mime, 'video/mp4');
        const t = await api('video_reserve', { app: body.app, method: 'file', bytes: body.bytes });
        totalBytes = body.bytes;
        await as(null, 'service_role');
        await json("select public.wonder_video_update($1,$2,'pending',null) j", [
          t.id,
          'storage:' + t.id,
        ]);
        return { data: { id: t.id, provider: 'storage', endpoint: origin + '/fixture-upload',
          bucket: 'wonder-applications', path: t.id + '.mp4', token: 'fixture-signature' } };
      }
      if (body.action === 'status') {
        assert.ok(totalBytes > 0 && receivedBytes === totalBytes);
        await api('video_access', { id: body.id });
        await as(null, 'service_role');
        await json("select public.wonder_video_update($1,$2,'ready',1) j", [
          body.id,
          'storage:' + body.id,
        ]);
        return { data: { id: body.id, state: 'ready' } };
      }
      if (body.action === 'youtube') {
        const t = await api('video_reserve', { app: body.app, method: 'youtube', youtube_id: body.youtube_id });
        await as(null, 'service_role');
        await json("select public.wonder_video_update($1,null,'ready',null) j", [t.id]);
        fakeMediaCount++;
        return { data: { id: t.id, youtube_id: body.youtube_id, state: 'ready', duration: null } };
      }
      if (body.action === 'play') {
        await api('video_access', { id: body.id });
        return { data: { url: origin + '/preview-media.mp4', state: 'ready', kind: 'file' } };
      }
      return { error: { message: '준비되지 않은 검증 요청' } };
    };
    serial = serial.then(handle, handle);
    return serial;
  });
  await ctx.route('**/*', async (route) => {
    const u = new URL(route.request().url());
    if (u.host === 'cdn.jsdelivr.net' && u.pathname.endsWith('/dist/tus.min.js')) {
      return route.fulfill({ body: await fs.readFile(tusLibrary), contentType: 'text/javascript' });
    }
    if (u.pathname === '/fixture-upload') {
      const req = route.request();
      assert.equal(req.headers()['x-signature'], 'fixture-signature');
      const headers = {
        'Tus-Resumable': '1.0.0',
        'Upload-Length': String(totalBytes),
        'Upload-Offset': String(receivedBytes),
      };
      if (req.method() === 'POST') {
        assert.match(req.headers()['upload-metadata'], /bucketName /);
        return route.fulfill({ status: 201, headers: { ...headers, Location: origin + '/fixture-upload' } });
      }
      if (req.method() === 'HEAD') return route.fulfill({ status: 200, headers });
      if (req.method() !== 'PATCH') return route.fulfill({ status: 405 });
      if (interruptTransfer) {
        interruptTransfer = false;
        return route.fulfill({ status: 400 });
      }
      assert.equal(Number(req.headers()['upload-offset']), receivedBytes);
      receivedBytes += req.postDataBuffer().length;
      return route.fulfill({ status: 204, headers: { ...headers, 'Upload-Offset': String(receivedBytes) } });
    }
    if (u.pathname === '/preview-media.mp4') return route.fulfill(await mediaRange(route.request().headers().range));
    if (u.hostname === 'www.youtube-nocookie.com' || u.pathname === '/fixture-player') {
      return route.fulfill({
        contentType: 'text/html; charset=utf-8',
        body: examplePlayer,
      });
    }
    if (u.origin !== origin) return unavailable(route);
    if (u.pathname === '/supabase-config.js') {
      return route.fulfill({
        contentType: 'text/javascript',
        body: 'window.__actor=' + JSON.stringify(actor) + ';' + injected,
      });
    }
    const f = path.resolve('.', '.' + decodeURIComponent(u.pathname));
    if (!f.startsWith(path.resolve('.') + path.sep)) return route.abort();
    const ext = path.extname(f);
    const type = {
      '.js': 'text/javascript',
      '.mjs': 'text/javascript',
      '.css': 'text/css',
      '.html': 'text/html',
      '.woff2': 'font/woff2',
      '.webp': 'image/webp',
      '.svg': 'image/svg+xml',
      '.png': 'image/png',
    }[ext] || 'application/octet-stream';
    try {
      return await route.fulfill({ body: await fs.readFile(f), contentType: type });
    } catch {
      return route.fulfill({ status: 404, body: '' });
    }
  });
  async function shot(file, width, view = pg) {
    await view.setViewportSize({ width, height: width === 375 ? 812 : 880 });
    await view.evaluate(() => document.fonts.ready);
    await view.waitForTimeout(80);
    const overflow = await view.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    assert.ok(overflow <= 1, file + ' 가로 넘침 ' + overflow);
    await view.screenshot({ path: path.join(folder, file + '.png') });
  }
  try {
    const mineUrl = origin + '/index.html?wonder=mine';
    actor = admin;
    await as(admin);
    assert.equal((await api('home')).mine.length, 0);
    await pg.goto(mineUrl);
    await pg.waitForURL(origin + '/wonder-desk.html');
    await pg.locator('.wo-list').waitFor();
    assert.equal(await pg.locator('#tabs button').count(), 0);
    actor = second;
    await pg.goto(mineUrl);
    await pg.getByText('이 계정의 원더몬크 기록이 없습니다.', { exact: false }).waitFor();
    console.log('통과 · 홈 원더몬크 관리자 진입과 일반 회원 안내 (375px)');

    if (process.env.WONDER_BROWSER === 'test-score-sort') {
      const deskUrl = origin + '/wonder-desk.html?program=' + example.program + '&tab=';
      const ranks = async (selector) => (await pg.locator(selector).allTextContents())
        .map((label) => Number(label.match(/^([0-9]+)번/)?.[1]));
      const downloadCsv = async (name, filename) => {
        const [download] = await Promise.all([
          pg.waitForEvent('download'),
          pg.getByRole('button', { name, exact: true }).click(),
        ]);
        assert.equal(download.suggestedFilename(), filename);
        const contents = await fs.readFile(await download.path(), 'utf8');
        return contents.replace(/^\uFEFF/, '').split('\r\n');
      };
      actor = reviewer;
      await pg.goto(deskUrl + 'video-totals');
      await pg.getByText('40 / 60점', { exact: true }).waitFor();
      await pg.locator('#totalsSort').selectOption('score');
      assert.deepEqual(await ranks('#reviewTotalsList li a'), [3, 2, 1, 4]);
      assert.equal(await pg.locator('[data-result-value]').count(), 0);
      await shot('42-종합점수-합산-375', 375);
      actor = admin;
      await pg.goto(deskUrl + 'first');
      await pg.getByText('40 / 60점', { exact: true }).waitFor();
      await pg.locator('#sort').selectOption('score');
      assert.deepEqual(await ranks('#rows [data-app]'), [3, 2, 1, 4]);
      await shot('43-종합점수-1차결과-375', 375);
      await pg.goto(deskUrl + 'reviewers');
      const remove = pg.locator('[data-remove-reviewer="' + second + '"]');
      await remove.waitFor();
      await shot('44-심사위원-배정해제-375', 375);
      pg.once('dialog', async (dialog) => {
        assert.match(dialog.message(), /보관되고 현재 합산 점수에서 제외/);
        await dialog.accept();
      });
      await remove.click();
      await remove.waitFor({ state: 'detached' });
      await pg.reload();
      await pg.getByRole('heading', { name: '심사위원 배정', exact: true }).waitFor();
      assert.equal(await remove.count(), 0);
      await pg.goto(deskUrl + 'video-totals');
      await pg.locator('#reviewTotalsList li').filter({ has: pg.locator('a[href$="app=' + example.app + '"]') })
        .getByText('16 / 40점', { exact: true }).waitFor();
      await pg.goto(deskUrl + 'reviewers');
      await pg.locator('#find [name=query]').fill('검증4');
      await pg.getByRole('button', { name: '회원 찾기', exact: true }).click();
      await pg.locator('#matches [data-member="' + second + '"]').click();
      await remove.waitFor();
      await pg.goto(deskUrl + 'video-totals');
      await pg.getByText('36 / 60점', { exact: true }).waitFor();
      actor = reviewer;
      await pg.goto(origin + '/wonder-review.html?program=' + example.program + '&app=' + example.reviewApp);
      await pg.locator('#evaluation').waitFor();
      assert.equal(await pg.locator('#verdict').count(), 0);
      await pg.locator('[name=mark0][value="0"]').check();
      await pg.locator('[name=mark1][value="10"]').check();
      await pg.locator('#score').screenshot({ path: path.join(folder, '45-점수만-평가-375.png') });
      await pg.locator('#next').click();
      await pg.getByText('평가를 저장했습니다.', { exact: true }).waitFor();
      await as(reviewer);
      const savedReview = (await api('review_get', { app: example.reviewApp, stage: 'video' })).review;
      assert.ok(savedReview.done && savedReview.recommendation === null);
      assert.deepEqual(savedReview.marks, { '답변의 구체성': 0, '전달력': 10 });
      actor = admin;
      await pg.goto(deskUrl + 'video-totals');
      const nextDecision = pg.locator('[data-first-result="' + example.nextReview + '"]');
      await nextDecision.waitFor();
      assert.equal(await pg.locator('[data-first-result="' + example.app + '"]').count(), 0);
      await pg.locator('#totalsSort').selectOption('score');
      await shot('46-합산점수-합불저장-375', 375);
      await nextDecision.locator('[data-result-value="passed"]').click();
      await nextDecision.getByText('1차 결과 합격', { exact: true }).waitFor();
      await nextDecision.getByRole('button', { name: /불합격 저장$/ }).click();
      await nextDecision.getByText('1차 결과 불합격', { exact: true }).waitFor();
      await pg.reload();
      await nextDecision.getByText('1차 결과 불합격', { exact: true }).waitFor();
      await as(exampleMembers[1]);
      assert.ok(!(await api('start', { program: example.program })).first_result,
        '비공개 저장 결과는 지원자에게 보이지 않음');
      await pg.goto(deskUrl + 'roster');
      await pg.locator('#search').fill('예시 지원자 나');
      assert.equal(await pg.locator('#rows [data-app]').count(), 1);
      const lines = await downloadCsv('연락처 명단 다운로드', '원더몬크-지원자-연락처.csv');
      assert.equal(lines.length, 2);
      assert.equal(lines[0], '"제출순","지원번호","이름","연락처","참여 가능 시간대","1차 결과"');
      assert.match(lines[1], /^"3","WM-\d+","예시 지원자 나","010-1234-5678","평일 저녁, 주말 오후","불합격"$/);

      await pg.goto(deskUrl + 'interview');
      const interviewFile = '원더몬크-대면면접-명단.csv';
      const interview = await downloadCsv('대면면접 명단 다운로드', interviewFile);
      assert.equal(interview.length, 3);
      assert.equal(interview[0], '"제출순","지원번호","이름","연락처","참여 가능 시간대","면접 조","면접 일정","참석 응답","당일 출결"');
      assert.match(interview[1], /^"2","WM-\d+","예시 수강생","010-0000-0000","평일 저녁, 주말 오후","미배정","","대기","대기"$/);
      assert.match(interview[2], /^"4","WM-\d+","예시 1차 합격자","010-0000-0000","평일 저녁, 주말 오후","예시 트라이아웃 A조","\d{4}년 [^"]+","대기","대기"$/);
      await shot('47-대면면접-명단-375', 375);
      await pg.locator('#filter').selectOption('interview');
      assert.deepEqual(await downloadCsv('대면면접 명단 다운로드', interviewFile), [interview[0], interview[2]]);
      await pg.goto(deskUrl + 'first');
      await pg.locator('#filter').selectOption('first');
      assert.deepEqual(await downloadCsv('목록 다운로드', interviewFile), interview);
      await pg.goto(deskUrl + 'slots');
      assert.deepEqual(await downloadCsv('조별 면접 명단 다운로드', '조별-대면면접-명단.csv'), [interview[0], interview[2]]);

      actor = reviewer;
      await pg.goto(deskUrl + 'interview');
      await pg.getByRole('link', { name: '대면면접 평가 열기' }).waitFor();
      assert.equal(await pg.locator('[data-final-result]').count(), 0);
      actor = admin;
      await pg.goto(deskUrl + 'interview');
      await pg.getByRole('heading', { name: '대면면접 명단', exact: true }).waitFor();
      assert.equal(await pg.locator('[data-final-result]').count(), 0);
      await pg.getByRole('button', { name: '최종 결과', exact: true }).click();
      await pg.getByRole('heading', { name: '최종 결과 명단', exact: true }).waitFor();
      const finalChoice = pg.locator('[data-final-result]');
      assert.equal(await pg.locator('#rows table').count(), 0);
      await finalChoice.getByRole('status').getByText('미정', { exact: true }).waitFor();
      assert.equal(await finalChoice.count(), 1);
      await finalChoice.locator('[data-result-value="failed"]').click();
      await finalChoice.getByRole('status').getByText('불합격', { exact: true }).waitFor();
      await pg.reload();
      await finalChoice.getByRole('status').getByText('불합격', { exact: true }).waitFor();
      await finalChoice.locator('[data-result-value="passed"]').click();
      await finalChoice.getByRole('status').getByText('합격', { exact: true }).waitFor();
      const interviewApp = await finalChoice.getAttribute('data-final-result');
      await as(example.passedMember);
      assert.equal((await api('start', { program: example.program })).final_result, null);
      await pg.reload();
      await finalChoice.getByRole('status').getByText('합격', { exact: true }).waitFor();
      await shot('49-최종결과-합불-1280', 1280);
      await shot('49-최종결과-합불-768', 768);
      for (const width of [320, 375]) {
        await pg.setViewportSize({ width, height: 812 });
        assert.ok(await finalChoice.evaluate((el) => {
          const row = el.closest('li').getBoundingClientRect();
          const buttons = [...el.querySelectorAll('button')].map((button) => button.getBoundingClientRect());
          return buttons.every((rect) =>
            rect.left >= row.left && rect.right <= row.right && rect.width >= 44 && rect.height >= 44 &&
            rect.top === buttons[0].top
          );
        }), width + 'px 대면면접 결과 버튼 잘림');
      }
      await shot('49-최종결과-합불-375', 375);
      await pg.locator('[data-app="' + interviewApp + '"]').click();
      assert.equal(await pg.locator('[name=final]').inputValue(), 'passed');
      assert.equal(await pg.locator('[name=final_at]').inputValue(), '');
      actor = other;
      const intakeUrl = origin + '/wonder.html?program=' + privateIntake.slug;
      await pg.goto(intakeUrl);
      await pg.getByRole('button', { name: '내 지원 현황 확인', exact: true }).waitFor();
      assert.equal(await pg.getByRole('button', { name: '지원서 작성하기', exact: true }).count(), 0);
      await pg.goto(intakeUrl + '&invite=' + privateIntake.invite);
      await pg.getByRole('heading', { name: '원더몬크 검증 추가 지원', exact: true }).waitFor();
      await shot('50-원더몬크-비공개-추가접수-375', 375);
      await pg.getByRole('button', { name: '지원서 작성하기', exact: true }).click();
      await pg.locator('#applyForm').waitFor();
      assert.equal(new URL(pg.url()).searchParams.get('invite'), privateIntake.invite);
      return;
    }
    if (testProgram) {
      actor = admin;
      await pg.goto(origin + '/wonder-desk.html?program=' + testProgram + '&tab=first');
      await pg.locator('#practiceBanner').getByText('테스트 기수', { exact: true }).waitFor();
      assert.equal(await pg.locator('#practiceBanner a').getAttribute('href'), 'wonder-desk.html?tab=first');
      await pg.locator('[data-app]').first().click();
      await pg.locator('[name=first]').selectOption('hold');
      pg.once('dialog', (dialog) => dialog.accept());
      await pg.getByRole('button', { name: '비공개 저장', exact: true }).click();
      await pg.getByText('변경 내용을 저장했습니다.', { exact: true }).waitFor();
      assert.equal((await api('desk', { program: testProgram })).rows[0].first_at, null);
      let publication;
      pg.once('dialog', (dialog) => {
        publication = dialog.message();
        return dialog.dismiss();
      });
      await pg.getByRole('button', { name: '발표 미리보기', exact: true }).click();
      assert.match(publication, /즉시 공개/);
      assert.equal((await api('desk', { program: testProgram })).rows[0].first_at, null);
      await pg.locator('#tabs').getByRole('button', { name: '접수', exact: true }).click();
      const removeTest = pg.getByRole('button', { name: '테스트 지원 삭제', exact: true });
      await removeTest.scrollIntoViewIfNeeded();
      for (const width of [320, 375, 768, 1280]) {
        await pg.setViewportSize({ width, height: 812 });
        const clipped = await pg.evaluate(() => {
          const list = document.querySelector('#rows');
          const result = [];
          if (document.documentElement.scrollWidth > innerWidth + 1 || list.scrollWidth > list.clientWidth + 1) {
            result.push('지원자 목록 가로 넘침');
          }
          const measurer = document.createElement('canvas').getContext('2d');
          for (const select of document.querySelectorAll('.wm-roster-filters select')) {
            const css = getComputedStyle(select);
            measurer.font = css.fontWeight + ' ' + css.fontSize + ' ' + css.fontFamily;
            const available = select.clientWidth - parseFloat(css.paddingLeft) - parseFloat(css.paddingRight) - 20;
            for (const option of select.options) {
              if (measurer.measureText(option.textContent).width > available) result.push(option.textContent);
            }
          }
          for (const cell of list.querySelectorAll('td')) {
            const range = document.createRange();
            range.selectNodeContents(cell);
            const rightEdge = Math.min(cell.getBoundingClientRect().right, list.getBoundingClientRect().right);
            if ([...range.getClientRects()].some((rect) => rect.right > rightEdge + 1)) {
              result.push(cell.textContent);
            }
          }
          return result;
        });
        assert.deepEqual(clipped, [], width + 'px 글자 잘림');
        assert.equal(await pg.locator('.wm-roster-label').first().isVisible(), width < 960);
      }
      await pg.setViewportSize({ width: 375, height: 812 });
      await pg.getByRole('heading', { name: '지원자 목록', exact: true }).evaluate((title) => title.scrollIntoView());
      await shot('22-테스트-지원-삭제-375', 375);
      let confirmation;
      pg.once('dialog', (dialog) => {
        confirmation = dialog.message();
        return dialog.dismiss();
      });
      await removeTest.click();
      assert.match(confirmation, /WM-90001.*검수 지원자[\s\S]*복구할 수 없습니다/);
      assert.equal(await removeTest.count(), 1, '취소한 테스트 지원은 목록 유지');
      pg.once('dialog', (dialog) => dialog.accept());
      await removeTest.click();
      await pg.getByText('테스트 지원을 삭제했습니다.', { exact: true }).waitFor();
      assert.equal(await removeTest.count(), 0);
      assert.ok((await api('desk', { program: testProgram })).rows.length === 0, '테스트 지원 삭제 후 빈 목록');
      await pg.goto(origin + '/wonder-desk.html?program=' + program);
      await pg.locator('#search').waitFor();
      assert.equal(await pg.locator('#practiceBanner').isVisible(), false);
      assert.equal(await removeTest.count(), 0, '실제 지원자 목록에는 삭제 버튼이 없음');
      const stage = (name) => pg.locator('#tabs').getByRole('button', { name, exact: true });
      const view = (name) => pg.locator('#deskViews').getByRole('button', { name, exact: true });
      assert.deepEqual(await pg.locator('#tabs button').allTextContents(), ['접수', '영상면접', '대면면접', '등록·배정']);
      const checkStage = async (title, heading) => {
        await stage(title).click();
        await pg.getByRole('heading', { name: heading, exact: true }).waitFor();
        assert.equal(await stage(title).getAttribute('aria-current'), 'page');
      };
      await checkStage('영상면접', '영상면접 심사');
      assert.match(await pg.getByRole('link', { name: '영상 심사 이어서' }).getAttribute('href'), /stage=video/);
      await view('심사위원 배정').click();
      await pg.getByRole('heading', { name: '심사위원 배정', exact: true }).waitFor();
      await view('1차 결과').click();
      await pg.getByRole('heading', { name: '1차 결과 명단' }).waitFor();
      await pg.locator('[data-app]').first().click();
      await pg.getByRole('button', { name: '비공개 저장', exact: true }).waitFor();
      const phone = pg.locator('[data-applicant-phone] a[href^="tel:"]');
      await phone.waitFor();
      assert.equal(await phone.getAttribute('href'), 'tel:01000000000');
      await pg.setViewportSize({ width: 375, height: 812 });
      await pg.locator('[data-applicant-phone]').screenshot({ path: path.join(folder, '38-관리자-연락처-375.png') });
      await pg.getByRole('button', { name: '발표 미리보기', exact: true }).waitFor();
      assert.equal(await pg.locator('[name=final], [name=class]').count(), 0);
      await checkStage('대면면접', '대면면접 명단');
      assert.match(await pg.getByRole('link', { name: '대면면접 평가 열기' }).getAttribute('href'), /stage=interview/);
      await view('면접 일정').click();
      await pg.getByRole('heading', { name: '면접 시간', exact: true }).waitFor();
      await view('최종 결과').click();
      await pg.getByRole('heading', { name: '최종 결과 명단' }).waitFor();
      await checkStage('등록·배정', '등록 명단');
      await pg.getByRole('link', { name: '반 설정', exact: true }).click();
      await pg.getByRole('heading', { name: '클래스', exact: true }).waitFor();
      assert.equal(await pg.locator('#tabs').isVisible(), false);
      assert.equal(await pg.locator('#deskMore').isVisible(), false);
      await view('교육·환급').click();
      await pg.getByRole('heading', { name: '수강생 훈련 기록' }).waitFor();
      await pg.getByRole('link', { name: '주간 미션', exact: true }).click();
      await pg.getByRole('heading', { name: '주간 미션', exact: true }).waitFor();
      await pg.goto(origin + '/wonder-desk.html?program=' + program + '&tab=roster');
      await pg.locator('#deskMore summary').click();
      await pg.getByRole('button', { name: '홍보 동의 후기', exact: true }).click();
      await pg.getByRole('heading', { name: '홍보에 동의한 수업 후기' }).waitFor();
      for (const width of [1280, 768, 375, 320]) {
        await pg.setViewportSize({ width, height: 812 });
        await checkStage('영상면접', '영상면접 심사');
        const layout = await pg.locator('#tabs').evaluate((nav) => {
          const buttons = Array.from(nav.querySelectorAll('button'));
          return {
            overflow: Math.max(0, document.documentElement.scrollWidth - innerWidth),
            fits: buttons.every((button) => button.scrollWidth <= button.clientWidth + 1),
            aligned: buttons.every((button) => button.offsetTop === buttons[0].offsetTop),
          };
        });
        assert.deepEqual(layout, { overflow: 0, fits: true, aligned: true }, width + 'px 단계 메뉴 배치');
        if (width !== 320) await shot('23-어드민-단계-' + width, width);
      }
      actor = reviewer;
      await pg.goto(origin + '/wonder-desk.html?program=' + program + '&tab=first');
      await pg.getByRole('heading', { name: '영상면접 심사', exact: true }).waitFor();
      assert.deepEqual(await pg.locator('#tabs button').allTextContents(), ['영상면접', '대면면접']);
      assert.equal(await pg.locator('#deskMore').isVisible(), false);
      assert.equal(await pg.getByRole('button', { name: '1차 결과', exact: true }).count(), 0);
      if (classFixture) {
        actor = admin;
        await pg.goto(origin + '/wonder-desk.html?program=' + classFixture.program + '&tab=class-list');
        await pg.locator('.wo-list').waitFor();
        assert.equal(await pg.locator('.wo-grid li').count(), 3);
        await pg.locator('.wo-grid').getByRole('link', { name: '출석 체크' }).click();
        assert.equal(new URL(pg.url()).searchParams.get('class'), classFixture.group);
        await pg.getByRole('button', { name: '수업 추가', exact: true }).click();
        const saveSession = async (name, starts) => {
          await pg.locator('input[name=title]').fill(name);
          await pg.locator('input[name=starts_at]').fill(starts);
          await pg.getByRole('button', { name: '일정 등록', exact: true }).click();
          await pg.getByText('수업 일정을 등록했습니다.', { exact: true }).waitFor();
        };
        await saveSession('보이스·스피치', '2023-01-02T19:00');
        await pg.getByRole('button', { name: '남은 학생 모두 출석', exact: true }).click();
        assert.equal(await pg.getByRole('button', { name: '정유라 출석', exact: true }).getAttribute('aria-pressed'), 'true');
        await pg.getByRole('button', { name: '윤서린 예외 인정', exact: true }).click();
        const reason = pg.getByLabel('윤서린 예외 사유', { exact: true });
        await reason.waitFor();
        assert.equal(await reason.evaluate((input) => input.required && !input.checkValidity()), true);
        await reason.fill('   ');
        assert.equal(await reason.evaluate((input) => input.checkValidity()), false, '공백은 예외 사유로 저장할 수 없음');
        await reason.fill('운영팀 확인 및 예외 승인');
        const absent = pg.getByRole('button', { name: '김지민 결석', exact: true });
        await absent.click();
        await absent.click();
        await pg.getByText('아직 체크 안 한 학생 1명', { exact: true }).waitFor();
        await absent.click();
        await pg.getByRole('button', { name: '출석 기록 저장', exact: true }).click();
        await pg.getByText('3명의 출석을 저장했습니다.', { exact: true }).waitFor();
        assert.equal(await pg.getByRole('button', { name: '윤서린 예외 인정', exact: true }).getAttribute('aria-pressed'), 'true');
        assert.equal(await reason.inputValue(), '운영팀 확인 및 예외 승인');
        await pg.reload();
        await reason.waitFor();
        assert.equal(await reason.inputValue(), '운영팀 확인 및 예외 승인');
        await pg.getByText('수업 일정 편집', { exact: true }).click();
        await pg.getByRole('button', { name: '수업 추가', exact: true }).click();
        const longTitle = '대한항공 실전 영상 답변과 후속 질문에 답하는 연습';
        await saveSession(longTitle, '2023-01-04T19:00');
        await pg.getByText('아직 체크 안 한 학생 3명', { exact: true }).waitFor();
        await pg.setViewportSize({ width: 320, height: 812 });
        await pg.locator('.wm-picker-caption').filter({ hasText: longTitle }).waitFor();
        assert.ok((await pg.locator('.wm-picker-caption').filter({ hasText: longTitle }).boundingBox()).height > 54,
          '긴 수업명은 모바일에서도 줄바꿈');
        const sessions = await pg.locator('[data-session] option').evaluateAll((options) => options.map((option) => option.value));
        assert.equal(sessions.length, 2);
        await pg.locator('[data-session]').selectOption(sessions[0]);
        await pg.getByText('전원 체크 완료', { exact: true }).waitFor();
        assert.equal(await pg.getByRole('heading', { name: '미션 현황', exact: true }).count(), 0);
        for (const width of [1280, 768, 375, 320]) {
          await pg.setViewportSize({ width, height: 900 });
          const widths = await pg.locator('.wm-class-training').evaluate((area) => {
            const right = area.getBoundingClientRect().right;
            return [...area.querySelectorAll('button, input, select, summary')].filter((node) => {
              const rect = node.getBoundingClientRect();
              return rect.width > 0 && rect.right > right + 1;
            }).length;
          });
          assert.equal(widths, 0, width + 'px 출석·미션 컨트롤 잘림');
        }
        await pg.setViewportSize({ width: 375, height: 812 });
        await absent.click();
        await pg.getByRole('button', { name: '출석 기록 저장', exact: true }).isEnabled().then((enabled) => assert.equal(enabled, true));
        const saveButton = await pg.getByRole('button', { name: '출석 기록 저장', exact: true }).boundingBox();
        assert.ok(saveButton.y + saveButton.height <= 812, '변경 후 출석 저장에 바로 닿을 수 있음');
        await pg.locator('.wm-class-training').screenshot({ path: path.join(folder, '28-직원-출석-375.png') });
        pg.once('dialog', (dialog) => dialog.dismiss());
        await view('미션 현황').click();
        await pg.getByRole('heading', { name: '출석 체크', exact: true }).waitFor();
        pg.once('dialog', (dialog) => dialog.accept());
        await view('미션 현황').click();
        assert.equal(await pg.locator('[data-attendance]').count(), 0);
        const listRows = pg.locator('[data-results] > li');
        await listRows.filter({ hasText: '정유라' }).getByText('제출 완료', { exact: true }).waitFor();
        await listRows.filter({ hasText: '윤서린' }).getByText('마감 후 제출', { exact: true }).waitFor();
        await shot('29-직원-미션-375', 375);
        await pg.locator('[data-filter="missing"]').click();
        assert.equal(await listRows.count(), 1);
        await listRows.filter({ hasText: '김지민' }).getByText('미제출', { exact: true }).waitFor();
        await pg.locator('[data-period="week"]').click();
        assert.equal(await pg.locator('[data-filter="missing"]').getAttribute('aria-pressed'), 'true');
        assert.equal(await listRows.count(), 1);
        await pg.locator('[data-days] summary').click();
        await pg.locator('[data-open-day="2023-01-04"]').click();
        assert.equal(await pg.locator('[data-range]').inputValue(), '2023-01-04');
        await pg.locator('[data-period="all"]').click();
        assert.equal(await pg.locator('[data-filter="submitted"] b').textContent(), '1');
        await pg.locator('[data-period="day"]').click();
        actor = reviewer;
        await pg.reload();
        await view('출석 체크').click();
        await pg.getByRole('heading', { name: '출석 체크', exact: true }).waitFor();
        assert.equal(await pg.getByRole('button', { name: '수업 추가', exact: true }).count(), 0);
        actor = classFixture.student;
        await pg.goto(origin + '/wonder-training.html?app=' + classFixture.app);
        await pg.getByRole('heading', { name: '나의 원더몬크', exact: true }).waitFor();
        const taskLink = pg.getByRole('link', { name: '자기소개 1분 영상 미션 열기' });
        await taskLink.waitFor();
        assert.equal(await pg.locator('#week').isVisible(), false);
        for (const width of [1280, 768, 375, 320]) {
          await pg.setViewportSize({ width, height: 812 });
          const fits = await pg.locator('body').evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1);
          assert.ok(fits, width + 'px 학생 화면 잘림');
        }
        await shot('30-학생-원더몬크-375', 375);
        await pg.locator('#myAttendance > summary').click();
        await pg.locator('#myAttendance').getByText('결석', { exact: true }).waitFor();
        await pg.locator('#myAttendance > summary').click();
        await pg.locator('#weekReport > summary').click();
        await pg.locator('#week').waitFor();
        assert.equal(await pg.getByRole('button', { name: '주간 미션 제출', exact: true }).isVisible(), true);
        await pg.locator('#weekReport > summary').click();
        await taskLink.click();
        await pg.waitForURL((url) => url.pathname === '/academy.html' && url.searchParams.get('task') === classFixture.mission);
        const taskHeading = pg.locator('#acEditor h1');
        await taskHeading.waitFor();
        assert.equal(await taskHeading.textContent(), '자기소개 1분 영상');
        console.log('수업 등록·출석 및 예외 사유 새로고침·미션 필터·학생 미션 직접 연결 검증 통과');
      }
      assert.deepEqual(errors, []);
      console.log('320·375·768·1280px 어드민 단계·발표 버튼·배정·교육 메뉴와 테스트 삭제 검증 통과');
      actor = other;
      if (['test-delete', 'test-class'].includes(process.env.WONDER_BROWSER)) return;
    }
    const homepage = await ctx.newPage();
    await homepage.exposeFunction('__rpc', () => ({ data: [] }));
    await homepage.goto(origin + '/index.html#wondermonc');
    const card = homepage.locator('#wondermonc');
    const courseTitle = card.getByText('원더몬크', { exact: true });
    const menuLink = homepage.locator('#mobileMenu').getByRole('link', { name: '원더몬크 NEW', exact: true });
    for (const width of [1280, 768, 375]) {
      await homepage.setViewportSize({ width, height: width === 375 ? 812 : 880 });
      await card.scrollIntoViewIfNeeded();
      assert.ok(await courseTitle.isVisible());
      const bounds = await card.boundingBox();
      assert.ok(bounds && bounds.x >= -1 && bounds.x + bounds.width <= width + 1, '교육 과정 카드 너비 ' + width);
      if (width !== 375) {
        await homepage.locator('#hamburger').click();
        await homepage.getByRole('button', { name: '교육 과정', exact: true }).click();
        assert.ok(await menuLink.getByText('NEW', { exact: true }).isVisible());
        await homepage.locator('#menuClose').click();
      }
    }
    await card.evaluate((node) =>
      window.scrollTo({ top: window.scrollY + node.getBoundingClientRect().top - 80, behavior: 'instant' })
    );
    await shot('10-홈-원더몬크-375', 375, homepage);
    await homepage.locator('#hamburger').click();
    await homepage.getByRole('button', { name: '교육 과정', exact: true }).click();
    await menuLink.scrollIntoViewIfNeeded();
    assert.ok(await menuLink.getByText('NEW', { exact: true }).isVisible());
    assert.equal(await menuLink.getAttribute('href'), 'wonder.html');
    await shot('08-교육과정-메뉴-375', 375, homepage);
    await menuLink.click();
    await homepage.waitForURL(origin + '/wonder.html');
    await homepage.goBack();
    await card.click();
    await homepage.waitForURL(origin + '/wonder.html');
    await homepage.close();

    await as(admin);
    const draftId = await api('clone', { program, slug: 'preview-link', name: '링크 검증 기수' });
    const { program: draft } = await api('desk', { program: draftId });
    const previewLink = origin + '/wonder.html?program=preview-link&apply=1';
    await pg.goto(previewLink);
    await pg.getByRole('heading', { name: '공고를 찾을 수 없습니다' }).waitFor();
    await as(admin);
    await api('settings', { program: draftId, name: draft.name, phase: 'draft', revision: draft.revision,
      policy: { ...draft.policy, share_preview: true } });
    await pg.reload();
    await pg.getByRole('heading', { name: draft.name }).waitFor();
    await pg.getByText('모집 준비 중', { exact: true }).waitFor();
    assert.equal(await pg.locator('#apply, #applyForm').count(), 0);
    await shot('12-지원-링크-375', 375);
    await pg.goto(origin + '/wonder.html');
    await pg.locator('#courseCohorts li').first().waitFor();
    assert.equal(await pg.getByRole('link', { name: draft.name }).count(), 0);

    actor = admin;
    await pg.goto(origin + '/wonder-desk.html?program=' + draftId + '&tab=settings');
    await pg.locator('[name=phase]').selectOption('open');
    await pg.getByRole('button', { name: '모집 설정 저장' }).click();
    await pg.getByText('접수 전에 ‘접수 시작 (한국 시간)’ 항목을 설정해 주세요.', { exact: true }).waitFor();
    await pg.locator('[name=phase]').selectOption('draft');
    await pg.getByRole('link', { name: '지원서 수정', exact: true }).click();
    await pg.getByRole('heading', { name: '지원서 수정', exact: true }).waitFor();
    await pg.locator('[name=label_phone]').fill('면접 안내를 받을 휴대폰 번호');
    await pg.getByRole('button', { name: '문항 추가', exact: true }).click();
    const question = pg.locator('#questionRows [name=question]');
    await question.fill('이번 훈련에서 바꾸고 싶은 점은 무엇인가요?');
    await pg.getByRole('button', { name: '저장', exact: true }).click();
    await pg.getByText('지원서 수정 내용을 저장했습니다.', { exact: true }).waitFor();
    await pg.reload();
    await question.waitFor();
    assert.equal(await pg.locator('[name=label_phone]').inputValue(), '면접 안내를 받을 휴대폰 번호');
    await question.fill('바꾸고 싶은 면접 습관은 무엇인가요?');
    await pg.getByRole('button', { name: '저장', exact: true }).click();
    await pg.getByText('지원서 수정 내용을 저장했습니다.', { exact: true }).waitFor();
    assert.deepEqual((await api('desk', { program: draftId })).program.policy.questions, ['바꾸고 싶은 면접 습관은 무엇인가요?']);
    await shot('34-원더몬크-지원서설정-375', 375);
    await pg.locator('#tabs').getByRole('button', { name: '영상면접', exact: true }).click();
    await pg.getByRole('link', { name: '심사 항목 설정', exact: true }).click();
    await pg.getByRole('heading', { name: '심사 항목 설정', exact: true }).waitFor();
    await pg.getByRole('button', { name: '평가 항목 추가' }).click();
    await pg.locator('#rubricRows [name=criterion]').last().fill('답변의 구체성');
    await pg.locator('#rubricRows [name=criterion_score]').last().fill('15');
    await pg.getByRole('button', { name: '저장', exact: true }).click();
    await pg.getByText('심사 항목 설정을 저장했습니다.', { exact: true }).waitFor();
    await shot('35-원더몬크-심사항목설정-375', 375);
    await pg.goto(origin + '/wonder-desk.html?program=' + draftId + '&tab=settings');
    const visibility = pg.getByLabel('모집 준비 중 공개 범위');
    assert.equal(await visibility.inputValue(), 'link');
    await pg.locator('#config summary').filter({ hasText: '정원·공개 범위 등 추가 설정' }).click();
    await visibility.selectOption('course');
    await pg.getByRole('button', { name: '모집 설정 저장' }).click();
    await pg.getByText('모집 설정을 저장했습니다.').waitFor();
    assert.deepEqual((await api('desk', { program: draftId })).program.policy.rubric.at(-1),
      { label: '답변의 구체성', max: 15 });
    const exampleProgram = (await api('desk', { program: example.program })).program;
    await api('application_settings', { program: example.program, revision: exampleProgram.revision,
      questions: exampleProgram.policy.questions, edit: exampleProgram.policy.edit, labels: { school: '출신 학교' } });
    actor = other;
    await pg.goto(origin + '/wonder.html');
    const listedDraft = pg.getByRole('link', { name: draft.name });
    await listedDraft.waitFor();
    assert.match(await listedDraft.locator('..').innerText(), /모집 준비 중/);
    await listedDraft.click();
    await pg.getByRole('heading', { name: '지원 전 준비할 내용' }).waitFor();
    assert.equal(await pg.locator('#content input, #content form').count(), 0);

    const [cohort] = await json('select public.wonder_catalog($1) j', [example.slug]);
    const special = { ...cohort, slug: 'special', policy: { ...cohort.policy, course: 'standalone' } };
    catalogListing = { data: [special] };
    await pg.goto(origin + '/wonder.html');
    await pg.getByText('다음 기수의 모집 일정은 이곳에 안내합니다.').waitFor();
    catalogListing = { error: { code: 'PGRST202' } };
    await pg.reload();
    await pg.getByText('모집을 준비 중입니다. 일정이 확정되면 이곳에 안내합니다.').waitFor();
    catalogListing = { error: { message: '검증용 연결 오류' } };
    await pg.reload();
    await pg.locator('#retryCatalog').waitFor();
    catalogListing = { data: [special, cohort] };
    await pg.locator('#retryCatalog').click();
    const listed = pg.locator('#courseCohorts a');
    await listed.waitFor();
    assert.equal(await pg.locator('#mobileMenu a[href="wonder.html"]').getAttribute('aria-current'), 'page');
    assert.equal(await listed.getAttribute('href'), 'wonder.html?program=' + example.slug);
    await shot('09-원더몬크-375', 375);
    catalogListing = undefined;
    await listed.click();
    await pg.locator('#apply').waitFor();
    assert.equal(await pg.locator('#backLink').getAttribute('href'), 'wonder.html');
    assert.equal(await pg.locator('#mobileMenu a[href="wonder.html"]').getAttribute('aria-current'), null);
    await pg.getByText('6주 완주하면 49만 원 전액 환급', { exact: true }).waitFor();
    assert.equal(await pg.getByText('몬크 수석·책임 연구원', { exact: true }).count(), 0);
    assert.equal(await pg.getByRole('heading', { name: '트라이아웃 안내' }).count(), 0);
    await pg.getByText('6주 커리큘럼 · 보이스&스피치 · 영상 표현력 · 답변 · 기업분석 · 이미지 · 모의면접', { exact: true }).waitFor();
    await pg.getByText('참가비', { exact: true }).waitFor();
    await pg.getByText('몬크 케어 3개월 이용권', { exact: true }).waitFor();
    assert.equal(await pg.getByRole('heading', { name: '영상면접 질문' }).count(), 0);
    await shot('01-모집-375', 375);
    await as(other);
    const previousAirline = await api('start', { program: example.program });
    await api('draft', {
      program: example.program,
      revision: previousAirline.revision,
      answers: { history: [{ airline: '티웨이항공', count: '2' }] },
    });
    await pg.locator('#apply').click();
    await pg.locator('#applyForm').waitFor();
    assert.equal(await pg.locator('[name=airline]').inputValue(), '트리니티항공');
    assert.equal(await pg.locator('[name=count]').inputValue(), '2');
    assert.equal(await pg.locator('[name=airline] option[value="티웨이항공"]').count(), 0);
    await shot('18-원더몬크-지원자격-375', 375);
    const year = new Date().toLocaleDateString('en', { timeZone: 'Asia/Seoul', year: 'numeric' });
    await pg.locator('[name=started_year]').selectOption(year);
    await pg.locator('[name=airline]').selectOption('대한항공');
    await pg.locator('[name=count]').selectOption('2');
    await pg.locator('#stepNext').click();
    await pg.getByText('국내 항공사 지원 횟수를 합해 3회 이상 입력해 주세요.').waitFor();
    await pg.locator('[name=count]').selectOption('3');
    await pg.getByRole('button', { name: '항공사 추가' }).click();
    const additional = pg.locator('#history > div').last();
    await additional.locator('[name=airline]').selectOption('__manual');
    await additional.locator('[name=airline_manual]').fill('예시 국내 항공사');
    await additional.locator('[name=count]').selectOption('__manual');
    await additional.locator('[name=count_manual]').fill('12');
    await pg.getByRole('button', { name: '임시 저장', exact: true }).click();
    await pg.getByText('임시 저장했습니다.', { exact: true }).waitFor();
    await pg.goto(origin + '/wonder.html?program=' + example.slug + '&apply=1');
    await pg.locator('#details').waitFor();
    await pg.locator('#stepBack').click();
    assert.equal(await additional.locator('[name=airline_manual]').inputValue(), '예시 국내 항공사');
    assert.equal(await additional.locator('[name=count_manual]').inputValue(), '12');
    await additional.getByRole('button', { name: '지원 이력 삭제' }).click();
    await pg.locator('#stepNext').click();
    await pg.locator('#details').waitFor();
    const applicantPhone = pg.getByLabel('연락받을 휴대폰 번호 (필수)', { exact: true });
    await applicantPhone.waitFor();
    assert.equal(await applicantPhone.inputValue(), '010-0000-0000');
    assert.ok(await applicantPhone.evaluate((input) => input.required && !input.closest('details')));
    assert.equal(await pg.locator('[name=motive]').count(), 0);
    await pg.locator('[name=age]').selectOption('24');
    await pg.getByLabel('출신 학교', { exact: true }).fill('검토 학교');
    await pg.locator('[name=major]').fill('관광학');
    await pg.locator('[name=gpa]').fill('3.5 / 4.5');
    assert.equal(await pg.locator('#examList > div').count(), 0);
    for (const [exam, score] of [['토익', '850'], ['토익스피킹', 'IH'], ['JLPT', 'N2']]) {
      await pg.getByRole('button', { name: '어학성적 추가' }).click();
      const row = pg.locator('#examList > div').last();
      await row.locator('[name=exam]').selectOption(exam);
      if (exam !== 'JLPT') await row.locator('[name=exam_score]').fill(score);
    }
    await pg.getByRole('radio', { name: '없음', exact: true }).check();
    await pg.getByLabel('평일 저녁', { exact: true }).check();
    await pg.getByLabel('주말 오전', { exact: true }).check();
    await pg.locator('#stepNext').click();
    await pg.getByText('추가한 어학시험의 종류와 점수·등급을 모두 입력해 주세요.').waitFor();
    await pg.locator('#examList [name=exam_score]').last().fill('N2');
    await pg.getByRole('button', { name: '임시 저장', exact: true }).click();
    await pg.getByText('임시 저장했습니다.', { exact: true }).waitFor();
    await pg.goto(origin + '/wonder.html?program=' + example.slug + '&apply=1');
    await pg.locator('#videoStep').waitFor();
    await pg.locator('#stepBack').click();
    assert.equal(await pg.locator('#examList > div').count(), 3);
    await shot('19-원더몬크-지원서-375', 375);
    await pg.locator('#stepNext').click();
    await pg.locator('#videoStep').waitFor();
    await pg.getByText('최대 3분 · 50MB', { exact: true }).waitFor();
    await pg.getByText('직전 항공사 지원 영상도 제출할 수 있습니다.', { exact: true }).waitFor();
    assert.equal(await pg.locator('[name=payer]').count(), 0);
    await pg.getByText('직접 올린 영상은 업로드 후 10일간만 보관합니다.', { exact: true }).waitFor();
    await pg.getByText('보관 기간이 끝나면 삭제됩니다.').waitFor();
    await pg.getByText('YouTube 링크는 등록 후 10일간만 MONC에 보관합니다.', { exact: true }).waitFor();
    await pg.getByText('지원 기록은 기수·개인 활동 종료 후 30일 동안 보관합니다.', { exact: true }).waitFor();
    assert.ok(await pg.locator('#file').isHidden() && await pg.locator('#youtube').isHidden());
    await shot('20-원더몬크-3분영상-375', 375);
    await pg.getByRole('radio', { name: 'YouTube 링크 제출' }).check();
    assert.ok(await pg.locator('#file').isHidden());
    await pg.locator('#youtube').fill('https://youtu.be/123456789ab');
    await pg.locator('#agree').check();
    await pg.locator('#stepNext').click();
    const summary = pg.locator('#preview[open]');
    await summary.getByText('YouTube 링크', { exact: true }).waitFor();
    await summary.getByText('대한항공 · 3회', { exact: true }).waitFor();
    await summary.getByText('3.5 / 4.5', { exact: true }).waitFor();
    await summary.getByText('관광학', { exact: true }).waitFor();
    await summary.getByText('토익 850 · 토익스피킹 IH · JLPT N2', { exact: true }).waitFor();
    await pg.locator('#submit').click();
    await pg.getByRole('heading', { name: '내 지원 현황' }).waitFor();
    await pg.getByText('YouTube 링크 접수 · 심사 시 확인', { exact: true }).waitFor();
    assert.equal(await pg.locator('#tryoutNote').count(), 0);
    await as(other);
    const applicant = await api('start', { program: example.program });
    await as(admin);
    await api('decide', { app: applicant.id, stage: 'first', value: 'failed', at: new Date().toISOString() });
    await pg.getByRole('button', { name: '현황 새로고침' }).click();
    await pg.getByText('불합격', { exact: true }).waitFor();
    assert.equal(await pg.locator('#tryoutNote').count(), 0);

    actor = example.passedMember;
    await pg.goto(origin + '/wonder.html?program=' + example.slug + '&apply=1');
    const tryout = pg.getByRole('region', { name: '트라이아웃 안내' });
    await tryout.getByText('몬크 수석·책임 연구원', { exact: true }).waitFor();
    await tryout.getByText('예시 트라이아웃 A조', { exact: false }).waitFor();
    await tryout.scrollIntoViewIfNeeded();
    await shot('21-1차-합격자-트라이아웃-375', 375);
    pg.once('dialog', (dialog) => dialog.accept());
    await tryout.getByRole('button', { name: '면접 참석 확인' }).click();
    await tryout.getByText('참석 확인', { exact: true }).waitFor();

    actor = other;
    await pg.goto(origin + '/wonder.html?program=wonder-1');
    await pg.locator('#apply').waitFor();
    await pg.locator('#apply').click();
    await pg.locator('#applyForm').waitFor();
    const form = pg.locator('#applyForm');
    await form.locator('[name=months]').fill('24');
    await pg.locator('#stepNext').click();
    await pg.getByText('지원 이력을 1건 이상 작성해 주세요.').waitFor();
    for (const [k, val] of Object.entries({ airline: '대한항공', round: '연습 회차', stage: '영상면접' })) {
      await form.locator('[name=' + k + ']').fill(val);
    }
    await pg.locator('#stepNext').click();
    await pg.locator('#details').waitFor();
    await pg.getByText('임시 저장 완료', { exact: true }).waitFor();
    await pg.goto(origin + '/wonder.html?program=wonder-1&apply=1');
    await pg.locator('#details').waitFor();
    await pg.locator('#stepBack').click();
    assert.equal(await form.locator('[name=round]').inputValue(), '연습 회차');
    await pg.locator('#stepNext').click();
    await form.locator('[name=returning]').selectOption('없음');
    for (
      const [k, val] of Object.entries({
        motive: '직무 답변을 점검하려고 지원합니다.',
        difficulty: '답변이 길어집니다.',
        improve: '질문에 맞게 간결하게 답하기',
        availability: 'A반 저녁',
      })
    ) await form.locator('[name=' + k + ']').fill(val);
    await shot('15-지원서-작성-375', 375);
    await pg.locator('#stepNext').click();
    await pg.locator('#videoStep').waitFor();
    await shot('16-지원서-영상-375', 375);
    await form.locator('[name=payer]').fill('검수 지원자');
    await pg.getByRole('radio', { name: 'YouTube 링크 제출' }).check();
    await pg.locator('#youtube').fill('https://youtu.be/123456789ab');
    await pg.locator('#checkLink').click();
    await pg.locator('#videoPreview iframe').waitFor();
    await pg.getByRole('radio', { name: '파일 직접 업로드' }).check();
    assert.ok(await pg.locator('#youtube').isHidden());
    await pg.locator('#file').setInputFiles(path.resolve('scripts/fixtures/wonder-review-sample.mp4'));
    await pg.waitForFunction(() => document.querySelector('#local').readyState >= 1);
    await pg.locator('#sendFile').click();
    await pg.getByRole('button', { name: '이어 올리기 · 상태 확인' }).waitFor();
    await pg.waitForFunction(() => !document.querySelector('#sendFile').disabled);
    await pg.locator('#sendFile').click();
    await pg.waitForFunction(() =>
      document.querySelector('#sendFile').hidden &&
      document.querySelector('#videoState').textContent === '영상 연결 완료'
    );
    assert.ok(totalBytes > 0 && receivedBytes === totalBytes);
    await pg.locator('#agree').check();
    await form.locator('button[type=submit]').click();
    await pg.locator('#preview[open]').getByText('직접 업로드 · 재생 가능', { exact: true }).waitFor();
    await pg.locator('#submit').click();
    await pg.getByRole('heading', { name: '내 지원 현황' }).waitFor();
    assert.equal(fakeMediaCount, 2);
    await as(admin);
    let desk = await api('desk', { program });
    const newApp = desk.rows.find((r) => r.name === '검수 지원자');
    await api('assign', { app: newApp.id, member: reviewer });
    actor = admin;
    standaloneDesk = true;
    await pg.goto(origin + '/wonder-desk.html?program=' + program);
    await pg.locator('#search').waitFor();
    await shot('02-운영-375', 375);
    await pg.locator('#deskMore summary').click();
    await pg.getByRole('button', { name: '모집 설정', exact: true }).click();
    await pg.locator('#config').waitFor();
    assert.equal(await pg.locator('[name=tuition]').inputValue(), '490000');
    assert.equal(await pg.locator('#config > details[open]').count(), 1);
    for (const width of [375, 768, 1280]) {
      await pg.setViewportSize({ width, height: 812 });
      assert.ok(await pg.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
    }
    await shot('17-간소화-모집설정-375', 375);
    await pg.locator('#config summary').filter({ hasText: '교육 운영과 올케어 연결' }).click();
    await pg.getByText('정규반 권한 연결 준비 중입니다.', { exact: false }).waitFor();
    await pg.locator('#switchDesk').click();
    await pg.getByRole('button', { name: '교육·환급', exact: true }).click();
    await pg.getByRole('button', { name: '환급 명단 다운로드', exact: true }).waitFor();
    assert.equal(await pg.locator('#bulkCare').count(), 0);
    standaloneDesk = false;
    await pg.goto(origin + '/wonder-desk.html?program=' + program + '&tab=roster');
    await pg.locator('#tabs').getByRole('button', { name: '접수', exact: true }).click();
    await pg.getByRole('button', { name: '입금 대조', exact: true }).click();
    const statement = pg.locator('#statement'),
      sample = [['입금자명', '입금액'], ['검수 지원자', '20000'], ['검증', '19000']];
    for (
      const [name, buffer] of [['검증.csv', Buffer.from(sample.map((row) => row.join(',')).join('\n'))], [
        '검증.xlsx',
        xlsxStatement(sample),
      ]]
    ) {
      await statement.setInputFiles({ name, buffer, mimeType: 'application/octet-stream' });
      await pg.locator('#match').click();
      await pg.getByRole('heading', { name: '일치 1건 · 확인 필요 1건' }).waitFor();
    }
    assert.deepEqual(
      await pg.evaluate(async () => {
        const { reconcile } = await import('./wonder-bank.js');
        return reconcile(
          [['같은이름', 20000], ['같은거래', 20000], ['같은거래', 20000]],
          [{ payer: '같은이름', id: 1 }, { payer: '같은이름', id: 2 }, { payer: '같은거래', id: 3 }],
          0,
          1,
          20000,
        ).map((r) => r.reason);
      }),
      ['동명이인', '같은 이름·금액 거래 중복', '같은 이름·금액 거래 중복'],
    );
    pg.once('dialog', (d) => d.accept());
    await pg.locator('#bankConfirm').click();
    await pg.waitForFunction(() => document.querySelector('#notice')?.textContent.includes('입금 확인 1건'));
    assert.equal((await api('desk', { program })).rows.find((r) => r.id === newApp.id).entry_pay, 'confirmed');
    actor = reviewer;
    await pg.emulateMedia({ reducedMotion: 'reduce' });
    await pg.goto(origin + '/wonder-review.html?program=' + example.program + '&app=' + example.reviewApp);
    await pg.getByRole('link', { name: '심사 합계 보기', exact: true }).click();
    await pg.getByRole('heading', { name: '영상면접 합산 점수', exact: true }).waitFor();
    await pg.getByText('36 / 60점', { exact: true }).waitFor();
    await pg.getByText('배정 심사 3/3명 완료 · 보류 점수 포함', { exact: true }).waitFor();
    await pg.getByText('7 / 60점', { exact: true }).waitFor();
    await pg.getByText('배정 심사 0/2명 완료 · 관리자 평가 포함 · 보류 점수 포함', { exact: true }).waitFor();
    assert.equal(await pg.getByRole('button', { name: '1차 결과', exact: true }).count(), 0);
    const totalLinks = pg.locator('#reviewTotalsList li a');
    const sequence = async () => (await totalLinks.allTextContents()).map((value) => Number(value.match(/^([0-9]+)번/)?.[1]));
    assert.deepEqual(await sequence(), [1, 2, 3, 4, 5]);
    assert.match(await totalLinks.first().getAttribute('href'), new RegExp('app=' + example.reviewApp + '$'));
    const firstSubmissionLabel = await totalLinks.first().innerText();
    await pg.locator('#totalsSort').selectOption('score');
    assert.deepEqual(await sequence(), [3, 2, 1, 4, 5], '심사가 남아 있는 40점도 완료된 36점보다 앞에 표시');
    await pg.locator('#totalsSort').selectOption('submission');
    await shot('37-심사위원-합산점수-375', 375);
    await shot('39-제출순-합산점수-768', 768);
    await shot('40-제출순-합산점수-1280', 1280);
    await pg.emulateMedia({ reducedMotion: 'no-preference' });
    actor = admin;
    await pg.goto(origin + '/wonder-review.html?program=' + example.program + '&app=' + example.reviewApp);
    const configureScoring = pg.getByRole('link', { name: '심사 항목 수정', exact: true });
    await pg.goto(origin + '/wonder-desk.html?program=' + example.program + '&tab=first');
    const totalRow = pg.getByRole('row').filter({ has: pg.locator('[data-app="' + example.app + '"]') });
    await totalRow.getByText('36 / 60점', { exact: true }).waitFor();
    await totalRow.getByText('배정 심사 3/3명 완료 · 보류 점수 포함', { exact: true }).waitFor();
    await pg.locator('#sort').selectOption('score');
    assert.match(await pg.locator('#rows [data-app]').first().innerText(), /^3번 · WM-/);
    await pg.locator('#sort').selectOption('name');
    await pg.locator('#search').fill('예시 수강생');
    assert.equal(await pg.locator('#rows tbody tr').count(), 1);
    assert.match(await totalRow.locator('[data-app]').innerText(), /^2번 · WM-/);
    await pg.setViewportSize({ width: 375, height: 812 });
    await shot('41-제출순-지원자-375', 375);
    await pg.locator('[data-app="' + example.app + '"]').click();
    await pg.locator('#person').getByText('영상면접 합산 점수', { exact: true }).waitFor();
    await pg.locator('#person').getByText('0점', { exact: true }).waitFor();
    await pg.setViewportSize({ width: 375, height: 812 });
    await pg.locator('#person .wm-check').first().screenshot({ path: path.join(folder, '36-공동심사-합계-375.png') });
    await pg.goto(origin + '/wonder-review.html?program=' + example.program + '&app=' + example.reviewApp);
    await configureScoring.click();
    await pg.getByRole('heading', { name: '심사 항목 설정', exact: true }).waitFor();
    actor = reviewer;
    await pg.goto(origin + '/wonder-review.html?program=' + example.program + '&app=' + example.reviewApp);
    await pg.locator('#score').waitFor();
    assert.equal(await configureScoring.count(), 0);
    const scoreApplicant = pg.locator('#scoreApplicant');
    const jump = pg.getByLabel('지원자 이동', { exact: true });
    assert.equal(await scoreApplicant.innerText(), firstSubmissionLabel);
    assert.equal(await jump.evaluate((input) => input.selectedOptions[0]?.textContent), firstSubmissionLabel);
    const jumpNumbers = async () => (await jump.locator('option').allTextContents())
      .map((name) => Number(name.match(/^(\d+)번/)?.[1]));
    assert.deepEqual(await jumpNumbers(), [1, 2, 3, 4, 5]);
    await jump.selectOption(example.nextReview);
    await pg.waitForFunction(() => document.querySelector('#scoreApplicant')?.textContent.startsWith('3번 · '));
    await jump.selectOption(example.reviewApp);
    await pg.waitForFunction((label) => document.querySelector('#scoreApplicant')?.textContent === label, firstSubmissionLabel);
    const reviewVideo = pg.frameLocator('#player iframe').locator('video');
    await reviewVideo.evaluate((v) =>
      new Promise((resolve, reject) => {
        if (v.readyState >= 2) return resolve();
        v.addEventListener('loadeddata', resolve, { once: true });
        v.addEventListener('error', reject, { once: true });
      })
    );
    assert.ok(await reviewVideo.evaluate((v) => v.duration >= 7.9 && v.duration < 8.2));
    await shot('03-심사-375', 375);
    await shot('04-심사-768', 768);
    await shot('05-심사-1280', 1280);
    await reviewVideo.evaluate((v) => {
      v.playbackRate = 1.5;
      v.currentTime = 2;
    });
    assert.equal(await reviewVideo.evaluate((v) => v.playbackRate), 1.5);
    const choice = (index, value) => pg.locator('input[name=mark' + index + '][value="' + value + '"]');
    await pg.getByText('합계 – / 20점', { exact: true }).waitFor();
    await choice(0, 0).check();
    await pg.getByText('합계 0 / 20점', { exact: true }).waitFor();
    await choice(1, 10).check();
    await pg.getByText('합계 10 / 20점', { exact: true }).waitFor();
    await pg.locator('#draft').click();
    await pg.getByText('현재 평가를 저장했습니다.', { exact: true }).waitFor();
    await pg.reload();
    await pg.getByText('합계 10 / 20점', { exact: true }).waitFor();
    assert.ok(await choice(0, 0).isChecked() && await choice(1, 10).isChecked(), '0점과 10점이 저장되어 새로고침 후 복원');
    await pg.setViewportSize({ width: 375, height: 812 });
    await pg.locator('#score').screenshot({ path: path.join(folder, '33-원더몬크-점수선택-375.png') });
    await pg.locator('#flag').check();
    await pg.getByRole('link', { name: '심사 합계 보기', exact: true }).click();
    await pg.getByText('7 / 60점', { exact: true }).waitFor();
    await pg.goto(origin + '/wonder-review.html?program=' + example.program + '&app=' + example.reviewApp);
    await pg.locator('#score').waitFor();
    await pg.locator('#filter').selectOption('flag');
    await pg.waitForFunction(() => document.querySelector('#jump')?.options.length === 1);
    assert.deepEqual(await jumpNumbers(), [1]);
    assert.equal(await scoreApplicant.innerText(), firstSubmissionLabel);
    await pg.locator('#filter').selectOption('todo');
    await pg.waitForFunction(() => document.querySelector('#jump')?.options.length === 4);
    assert.deepEqual(await jumpNumbers(), [1, 3, 4, 5]);
    await pg.locator('#next').click();
    await pg.waitForFunction((id) => document.querySelector('#jump')?.value === id, example.nextReview);
    assert.equal(await pg.locator('#evaluation input[name=mark0]:checked').count(), 0);
    await pg.goto(origin + '/wonder-review.html?program=' + program + '&app=' + newApp.id);
    await pg.locator('#score').waitFor();
    await choice(0, 9).check();
    await pg.getByText('평가 메모 (선택)', { exact: true }).click();
    await pg.locator('#note-question').fill('우선순위를 결정한 근거는 무엇인가요?');
    failSave = true;
    await pg.locator('#next').click();
    await pg.locator('#notice.error').waitFor();
    assert.equal(await pg.locator('#note-question').inputValue(), '우선순위를 결정한 근거는 무엇인가요?');
    failSave = false;
    await pg.locator('#next').click();
    await pg.waitForFunction(() => document.querySelector('#notice')?.textContent === '평가를 저장했습니다.');
    await as(reviewer);
    const written = await api('review_get', { app: newApp.id, stage: 'video' });
    assert.equal(written.review.done, true);
    actor = student;
    await pg.goto(origin + '/wonder-training.html?app=' + example.app);
    await pg.getByRole('heading', { name: '해야 할 미션', exact: true }).waitFor();
    await shot('06-훈련-375', 375);
    await pg.goto(origin + '/wonder-training.html?app=' + app);
    await pg.locator('#weekReport > summary').click();
    await pg.locator('#week').selectOption('1');
    assert.equal(await pg.locator('#consent').isChecked(), false);
    await pg.locator('#consent').check();
    await pg.locator('#saveConsent').click();
    await pg.waitForFunction(() => document.querySelector('#notice')?.textContent.includes('변경했습니다'));
    await as(admin);
    const reviews = await api('public_reviews', { program });
    assert.equal(reviews[0].review, '수업 시간은 아쉬웠습니다.');
    assert.deepEqual(errors, []);
    console.log(
      '브라우저 검증 통과 · 파일 전송 중단·재시도·지원 제출, 입금 파일 대조, 심사 저장 복구, 글 후기 동의, 375·768·1280px',
    );
  } catch (error) {
    const state = await pg.evaluate(() => ({
      page: location.pathname,
      notice: document.querySelector('#notice')?.textContent,
      video: document.querySelector('#videoState')?.textContent,
      local: document.querySelector('#local')?.readyState,
    })).catch(() => ({}));
    console.error('브라우저 실패 화면', state);
    throw error;
  } finally {
    await b.close();
  }
}

// 압축된 첫 시트의 문자열과 금액 열을 브라우저에서 실제로 읽는다.
function xlsxStatement(rows) {
  const name = Buffer.from('xl/worksheets/sheet1.xml');
  const content = Buffer.from(
    '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>' +
      rows.map((r, i) =>
        '<row>' + r.map((v, c) =>
          '<c r="' + String.fromCharCode(65 + c) + (i + 1) + '" t="inlineStr"><is><t>' + v + '</t></is></c>'
        ).join('') + '</row>'
      ).join('') + '</sheetData></worksheet>',
  );
  const compressed = deflateRawSync(content);
  let crc = 0xffffffff;
  for (const byte of content) {
    crc ^= byte;
    for (let i = 0; i < 8; i++) crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0);
  }
  crc = (crc ^ 0xffffffff) >>> 0;
  const local = Buffer.alloc(30);
  local.writeUInt32LE(0x04034b50);
  local.writeUInt16LE(20, 4);
  local.writeUInt16LE(8, 8);
  local.writeUInt32LE(crc, 14);
  local.writeUInt32LE(compressed.length, 18);
  local.writeUInt32LE(content.length, 22);
  local.writeUInt16LE(name.length, 26);
  const central = Buffer.alloc(46);
  central.writeUInt32LE(0x02014b50);
  central.writeUInt16LE(20, 4);
  central.writeUInt16LE(20, 6);
  central.writeUInt16LE(8, 10);
  central.writeUInt32LE(crc, 16);
  central.writeUInt32LE(compressed.length, 20);
  central.writeUInt32LE(content.length, 24);
  central.writeUInt16LE(name.length, 28);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50);
  end.writeUInt16LE(1, 8);
  end.writeUInt16LE(1, 10);
  end.writeUInt32LE(central.length + name.length, 12);
  end.writeUInt32LE(local.length + name.length + compressed.length, 16);
  return Buffer.concat([local, name, compressed, central, name, end]);
}
