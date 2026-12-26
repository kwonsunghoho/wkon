import assert from 'node:assert/strict';
import { stat } from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';

// 동일한 실제 PostgreSQL RPC를 사용하고 브라우저의 운영 Supabase와 AI 연결을 가로챈다.
export async function verifyWonderSojaeBrowser({ api, ai, as, enterPractice, student, peer, first, admin, app, peerApp, program, classA, training, card30 }) {
  const runtime = createRequire(path.join(process.env.ACADEMY_RUNTIME_MODULES, 'package.json'));
  const { chromium } = runtime(process.env.WONDER_PLAYWRIGHT || 'playwright');
  const browser = await chromium.launch({ executablePath: process.env.WONDER_CHROME, args: ['--disable-background-networking'] });
  const origin = 'https://wonder-sojae.test';
  const shots = process.env.WONDER_SOJAE_SHOTS;
  let sequence = Promise.resolve();
  let failSave = false, failAI = false;
  const errors = [];
  const serial = (work) => {
    const result = sequence.then(work);
    sequence = result.catch(() => {});
    return result;
  };
  async function pageFor(actor, width = 375, programFixture = null) {
    const context = await browser.newContext({ viewport: { width, height: 812 }, locale: 'ko-KR', timezoneId: 'Asia/Seoul', reducedMotion: 'reduce' });
    const page = await context.newPage();
    page.setDefaultTimeout(12500);
    page.on('pageerror', (error) => errors.push(error.message));
    await context.route('**/*', async (route) => {
      const url = new URL(route.request().url());
      if (url.origin !== origin) return route.abort();
      if (url.pathname === '/supabase-config.js') return route.fulfill({ contentType: 'application/javascript', body: '' });
      const file = path.resolve(process.cwd(), '.' + decodeURIComponent(url.pathname));
      if (!file.startsWith(process.cwd() + path.sep) || !await stat(file).then((info) => info.isFile(), () => false)) {
        return route.fulfill({ status: 404, body: '' });
      }
      return route.fulfill({ path: file });
    });
    await page.exposeFunction('fixtureRpc', (action, input) => serial(async () => {
      if (action === 'save' && failSave) return { error: { code: '500', message: '네트워크 오류' } };
      try { await as(actor); return { data: action === 'enter-practice' ? await enterPractice() : await api(action, input) }; }
      catch (error) { return { error: { code: error.code, message: error.message } }; }
    }));
    await page.exposeFunction('fixtureAi', (input) => serial(async () => {
      await as(null, 'service_role');
      try {
        const start = await ai('start', input, actor);
        if (start.cached) return { result: start.cached };
        if (failAI) throw Error('테스트 AI 실패');
        const result = input.mode === 'summary' ? { title: '검증 소재 정리', scene: '학생이 입력한 장면' } : '그 순간에 직접 한 행동이 있나요?';
        return { result: await ai('finish', { ...input, result }, actor) };
      } catch (error) { return { error: error.message }; }
      finally { await ai('release', input, actor).catch(() => {}); }
    }));
    await page.addInitScript(({ id, fixture }) => {
      const session = { user: { id }, access_token: 'local-fixture' };
      let answerSession = fixture?.session;
      const pool = ['basic','mid','advanced','deep','ke20'].map((level) => ({
        id: level, content: level + ' 검증 문제', level, active: true, category: 'experience', created_at: '2026-12-01',
      }));
      window.MONC = {
        getSession: async () => session, requireSession: async () => session, requireConsent: async () => true,
        requireVerified: async () => true,
        sb: {
          auth: { getSession: async () => ({ data: { session } }), onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }) },
          rpc: async (name, input) => {
            if (name === 'wonder_admin_practice') return window.fixtureRpc('enter-practice');
            if (name === 'wonder_sojae') return window.fixtureRpc(input.p_action, input.p);
            if (name === 'ap_program_view' && fixture) return { data: { ok: true, program: fixture.program, enrolled: true,
              days: [{ day_no: 1, unlocked: true, has_question: true, question: fixture.question, session: answerSession }] } };
            return { data: null };
          },
          from(table) {
            const response = { data: table === 'questions' ? pool : table === 'experience_cards' && fixture ? fixture.cards : [] };
            const chain = { select: () => chain, eq: () => chain, neq: () => chain, order: () => chain, limit: () => chain,
              maybeSingle: async () => ({ data: table === 'answer_sessions' ? answerSession : response.data[0] }),
              update: (patch) => { if (table === 'answer_sessions') { answerSession = { ...answerSession, ...patch }; window.testAnswerSession = answerSession; } return chain; },
              insert: async () => ({ data: null }),
              then: (resolve) => Promise.resolve(response).then(resolve) };
            return chain;
          },
          functions: { invoke: async (name, { body }) => {
            if (name === 'answer-program') return { data: { ok: true, candidates: [] } };
            const result = await window.fixtureAi(body);
            return result.error ? { error: { context: { json: async () => ({ error: result.error }) } } } : { data: result };
          } },
          channel() { const channel = { on: (_, __, callback) => { window.fixtureRealtime = callback; return channel; }, subscribe: () => channel }; return channel; },
          removeChannel: async () => {},
        },
      };
    }, { id: actor, fixture: programFixture });
    return page;
  }
  const url = (args = {}) => origin + '/sojae.html?' + new URLSearchParams({ category: 'wonder', ...args });
  const waitText = (page, selector, text) => page.waitForFunction(({ selector, text }) => document.querySelector(selector)?.textContent.includes(text), { selector, text });
  const shot = (page, name) => shots ? page.screenshot({ path: path.join(shots, name), animations: 'disabled' }) : Promise.resolve();
  const button = (page, name) => page.getByRole('button', { name, exact: true });
  async function fit(page, width) {
    assert.equal(await page.evaluate(() => innerWidth), width);
    const hasOverflow = await page.locator('#wonderSojae').evaluate((element) => element.scrollWidth > element.clientWidth + 1);
    assert.equal(hasOverflow, false);
  }
  try {
    const page = await pageFor(peer);
    await page.goto(origin + '/sojae.html');
    await page.locator('.pv-levels .pv-lv').first().waitFor();
    assert.deepEqual(await page.locator('.pv-lv-t').allTextContents(), ['초급','중급','고급','심화','원더몬크']);
    for (const width of [1280,768,375]) {
      await page.setViewportSize({ width, height: 812 });
      const positions = await page.locator('.pv-levels .pv-lv').evaluateAll((nodes) => nodes.map((node) => {
        const { left, right, top } = node.getBoundingClientRect();
        return { left, right, top };
      }));
      assert.equal(await page.evaluate(() => innerWidth), width);
      assert.ok(positions.every((item, index) => item.top === positions[0].top && item.right <= width &&
        (!index || item.left >= positions[index - 1].right)));
    }
    await button(page, '심화 1문제').click();
    assert.match(await page.locator('#pvToday').innerText(), /deep 검증 문제/);
    await shot(page, '원더몬크-카테고리-375.png');
    await page.getByRole('link', { name: '원더몬크', exact: true }).click();
    await page.locator('#swQuestions .sw-row').last().waitFor();
    assert.equal(await page.locator('#swQuestions .sw-area').count(), 5);
    assert.equal(await page.locator('#swQuestions .sw-row').count(), 30);
    await fit(page, 375);
    await shot(page, '원더몬크-질문목록-375.png');
    await page.locator('#swQuestions .sw-row').last().click();
    await waitText(page, '.sw-question', 'Q30');
    assert.match(await page.locator('.sw-guide').innerText(), /예시/);
    await page.getByLabel('작성 원문').fill('브라우저 테스트용 Q30 원문');
    await waitText(page, '#swSaveStatus', '저장 완료');
    await shot(page, '원더몬크-작성-375.png');
    await page.setViewportSize({ width: 375, height: 430 });
    const next = button(page, '저장하고 다음으로');
    await assert.doesNotReject(next.click({ trial: true }));
    const control = await next.evaluate((node) => ({ color: getComputedStyle(node).backgroundColor, bottom: node.getBoundingClientRect().bottom }));
    assert.equal(control.color, 'rgb(15, 46, 104)');
    assert.ok(control.bottom <= 430);
    await fit(page, 375);
    await page.setViewportSize({ width: 375, height: 812 });
    await page.reload();
    assert.equal(await page.getByLabel('작성 원문').inputValue(), '브라우저 테스트용 Q30 원문');
    failSave = true;
    await page.getByLabel('작성 원문').fill('네트워크 실패 뒤에도 보관할 검증 원문');
    await waitText(page, '#swSaveStatus', '저장 실패');
    await page.reload();
    assert.equal(await page.getByLabel('작성 원문').inputValue(), '네트워크 실패 뒤에도 보관할 검증 원문');
    failSave = false;
    await button(page, '다시 저장').waitFor({ state: 'hidden' });
    await button(page, '임시 저장').click();
    await waitText(page, '#swSaveStatus', '저장 완료');
    failAI = true;
    await button(page, 'AI와 더 찾아보기').click();
    await waitText(page, '#swCoachStatus', '테스트 AI 실패');
    assert.equal(await page.getByLabel('작성 원문').inputValue(), '네트워크 실패 뒤에도 보관할 검증 원문');
    failAI = false;
    await button(page, 'AI와 더 찾아보기').click();
    await waitText(page, '#swTurns', '직접 한 행동');
    await button(page, '소재 정리 받기').click();
    await page.getByLabel('소재 제목').waitFor().catch(async (error) => {
      throw Error((await page.locator('#swNotice').innerText()) + '\n' + error.message);
    });
    await page.getByLabel('소재 제목').fill('학생이 확인한 검증 소재');
    await button(page, '정리 저장').click();
    await waitText(page, '#swNotice', '같은 소재에 저장');
    await button(page, '대화 접기').click();
    await button(page, '저장하고 다음으로').click();
    await waitText(page, '.sw-question', 'Q01');
    await page.goto(url({ app: peerApp, question: 2 }));
    for (let i = 1; i <= 5; i++) {
      await page.getByLabel('작성 원문').fill('브라우저 복수 경험 ' + i);
      await button(page, '임시 저장').click();
      await waitText(page, '#swSaveStatus', '저장 완료');
      if (i < 5) await button(page, '경험 추가').click();
    }
    await waitText(page, '#swCardCount', '경험 5/5개');
    await button(page, '저장하고 다음으로').click();
    await waitText(page, '.sw-question', 'Q03');
    await page.getByRole('link', { name: '내 소재', exact: true }).click();
    await page.getByRole('heading', { name: '내 소재' }).waitFor();
    await waitText(page, '.sw-progress', '2/30문항 완료');
    assert.equal(await page.locator('.sw-record').count(), 6);
    await page.getByLabel('소재 검색').fill('확인한 검증');
    assert.equal(await page.locator('.sw-record').count(), 1);
    await page.screenshot({ path: shots ? path.join(shots, '원더몬크-아카이브-375.png') : undefined, animations: 'disabled' });

    const teacher = await pageFor(first);
    await teacher.goto(url({ view: 'staff', program, class: classA, app: peerApp, tab: 'archive' }));
    await teacher.getByLabel('학생에게 보여줄 피드백').fill('브라우저 검증에서 전달한 피드백');
    await teacher.getByLabel('내부 메모').fill('브라우저 검증에서만 확인하는 내부 메모');
    await teacher.getByLabel('검토 완료').check();
    await button(teacher, '내 피드백 저장').click();
    await waitText(teacher, '#swNotice', '내 피드백을 저장');
    await page.evaluate(() => window.fixtureRealtime());
    await waitText(page, '#swContent', '브라우저 검증에서 전달한 피드백');
    assert.doesNotMatch(await page.locator('#swContent').innerText(), /브라우저 검증에서만 확인하는 내부 메모/);
    await shot(teacher, '원더몬크-교사-375.png');
    await teacher.getByRole('link', { name: '문항별 기록' }).click();
    await teacher.getByRole('heading', { name: /학생의 문항별 기록/ }).waitFor();
    assert.equal(await teacher.locator('.sw-area .sw-row').count(), 30);

    const closed = await pageFor(student);
    await closed.goto(url({ view: 'staff', program, class: classA, app: peerApp }));
    await waitText(closed, '#swNotice', '열 수 없습니다');
    const report = await pageFor(student);
    await report.goto(url({ app, tab: 'analysis' }));
    await report.getByRole('link', { name: /Q30/ }).click();
    await waitText(report, '.sw-question', 'Q30');
    assert.equal(await report.getByLabel('작성 원문').inputValue(), '수정한 원문');

    const manager = await pageFor(admin);
    await manager.goto(url());
    await manager.locator('#swQuestions .sw-row').last().waitFor();
    assert.equal(await manager.locator('#swQuestions .sw-row').count(), 30);
    await waitText(manager,'#swContent','관리자 테스트반');
    for (const width of [1280,768,375]) {
      await manager.setViewportSize({width,height:812});
      await fit(manager,width);
    }
    await shot(manager,'admin-practice-375.png');
    await manager.locator('#swQuestions .sw-row').last().click();
    await waitText(manager,'.sw-question','Q30');
    await manager.getByLabel('작성 원문').fill('관리자의 비공개 테스트 원문');
    await waitText(manager,'#swSaveStatus','저장 완료');
    await button(manager,'AI와 더 찾아보기').click();
    await waitText(manager,'#swTurns','직접 한 행동');
    assert.equal(new URL(manager.url()).searchParams.get('view'),'practice');
    assert.equal(new URL(manager.url()).searchParams.has('app'),false);
    await manager.reload();
    await waitText(manager,'.sw-question','Q30');
    assert.equal(await manager.getByLabel('작성 원문').inputValue(),'관리자의 비공개 테스트 원문');
    await manager.getByRole('link',{name:'담당 반 아카이브'}).click();
    await manager.getByRole('heading', { name: '원더몬크 소재 아카이브', exact: true }).waitFor();
    assert.equal(new URL(manager.url()).searchParams.get('view'), 'staff');
    await fit(manager, 375);
    await manager.getByRole('link',{name:'학생으로 테스트'}).click();
    await waitText(manager,'#swContent','관리자 테스트반');
    await manager.getByRole('link',{name:'내 소재'}).click();
    await waitText(manager,'#swContent','관리자의 비공개 테스트 원문');
    await closed.goto(url({view:'practice'}));
    await waitText(closed,'#swNotice','관리자만');
    console.log('통과 · 관리자 30문항·작성·저장·AI 코칭·아카이브 전환과 재입장, 학생 테스트 차단');
    await manager.setViewportSize({ width: 768, height: 812 });
    await manager.goto(url({ view: 'questions', question: 1 }));
    const heading = manager.getByLabel('질문 원문');
    const original = await heading.inputValue();
    await heading.fill(original + ' [화면 검증]');
    await button(manager, '문항 저장').click();
    await waitText(manager, '#swNotice', '문항 변경을 저장');
    await heading.fill(original);
    await button(manager, '문항 저장').click();
    await waitText(manager, '#swNotice', '문항 변경을 저장');
    await fit(manager, 768);
    await manager.setViewportSize({ width: 1280, height: 812 });
    await fit(manager, 1280);

    const trainingCards = await serial(async () => { await as(student); return (await api('read', { app })).cards; });
    const practice = await pageFor(student, 375, { ...training, cards: trainingCards });
    await practice.goto(origin + '/program.html?' + new URLSearchParams({ p: training.program.id, day: '1' }));
    const existingCard = practice.locator(`.exp-item[data-id="${card30}"]`);
    await existingCard.waitFor().catch(async (error) => {
      throw Error((await practice.locator('#stage').innerText()) + '\n' + errors.join('\n') + '\n' + error.message);
    });
    assert.match(await existingCard.innerText(), /초기 추천/);
    assert.match(await existingCard.innerText(), /사용한 질문/);
    await existingCard.click();
    await practice.locator('#btnNext').click();
    await practice.locator('#btnToDraft').click();
    await button(practice, '내가 쓴 사실 불러와 시작하기').click();
    assert.equal(await practice.locator('#draftTa').inputValue(), '수정한 원문');
    assert.deepEqual((await practice.evaluate(() => window.testAnswerSession)).selected_cards, [card30]);
    assert.deepEqual(errors, []);
    console.log('통과 · 375/768/1280px, Q30 이어쓰기와 미완료 이동, 복수 경험, 저장·AI 실패 복구, 교사 피드백, 분석 근거 이동, 관리자 편집, 면접 답변 초안 연결');
  } finally {
    await browser.close();
  }
}
