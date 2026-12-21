/* 운영 요청을 차단하고 일반 메뉴와 관리자 탭을 실제 브라우저 방문 기록으로 검증한다. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require(process.argv[2] || 'playwright');

const root = path.resolve(__dirname, '..');
const origin = 'http://127.0.0.1:43246';
const output = process.argv[4];

function fixture() {
  const operator = { id: 'browser-fixture', name: '검증용 관리자', role: 'admin',is_owner:!location.search.includes('general=1') };
  const studyPage = ['/mypage.html','/study-room.html'].includes(location.pathname);
  if(studyPage)Object.assign(operator,{name:'서연',role:'member'});
  const room='00000000-0000-4000-8000-000000000001';
  const due=new Date(Date.now()+3600000).toISOString();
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
      const data = studyPage?[]:{ news_articles: [article], applications }[table] || [];
      const query = new Proxy({}, {
        get: (_, key) => table === 'site_config' && key === 'maybeSingle'
          ? async () => ({ data: null, error: null })
          : key === 'then'
          ? (resolve, reject) => Promise.resolve({ data, count: 0, error: null }).then(resolve, reject)
          : () => query,
      });
      return query;
    },
    auth: { onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }) },
    rpc: async (name, args) => {
      if (name === 'wonder_catalog') return { data: [] };
      if (name === 'community_badge_times') return { data: {} };
      if (name==='admin_activity_series')return {data:Array.from({length:90},(_,i)=>({
        day:new Date(Date.UTC(2026,11,16-89+i)).toISOString().slice(0,10),materials:i%8,applications:i%6,moderation:i%3,signups:i%9
      }))};
      if (name==='my_study_today') {
        if (window.todayTest==='error')return {error:{}};
        return {data:window.todayTest==='empty'?[]:[
          {room_id:room,room_title:'토요일 영상면접 스터디',task_id:'today',task_title:'자기소개 영상 연습',slot:'2회차',due_at:'2026-12-16T13:00:00Z'},
          {room_id:room,room_title:'토요일 영상면접 스터디',task_id:'earlier',task_title:'지원동기 답변',answer_id:'mine',new_count:1}
        ]};
      }
      if(name==='read_study_feedback'){window.seen=args;return {data:true};}
      if(name==='study_room')return {data:{title:'토요일 영상면접 스터디',status:'closed',role:'member',schedule:'매주 토요일',
        members:[{id:'me',mine:true,name:'서연'}],tasks:[
          {id:'earlier',week:1,title:'지원동기 답변',answers:[{id:'mine',member:'me',name:'서연',mine:true,body:'지원동기입니다.',notes:[{name:'민지',body:'첫 문장이 또렷해요.'}]}]},
          {id:'parent',week:2,title:'자기소개 영상 연습',repetition:{mode:'count'},answers:[]},
          ...['first','today'].map((id,i)=>({id,parent_id:'parent',slot:String(i+1),due,week:2,title:'자기소개 영상 연습',question:'자기소개 연습',answers:[]}))
        ]}};
      if(studyPage)return {data:null};
      if (name==='admin_operation_alerts') {
        window.alertCalls=(window.alertCalls||0)+1;
        if(window.testAlertState==='failed')return {error:{message:'offline'}};
        return {data:window.testAlertState==='clear'?[]:[
          {kind:'answer',stage:'video',unresolved:2,recovered:1,latest:'2026-12-16T06:42:00Z'},
          {kind:'note',stage:'save',unresolved:1,recovered:0,latest:'2026-12-16T06:27:00Z'},
          {kind:'pdf',stage:'open',unresolved:0,recovered:2,latest:'2026-12-16T05:03:00Z'}
        ]};
      }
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
    sb, getSession, requireSession: getSession, getMyProfile: async () => operator,studentStatus:async()=>({student:false}),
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
  await page.evaluate(() => document.fonts.ready);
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
  await page.evaluate(() => document.fonts.ready);
  assert.equal(await page.locator('#wonderHomePortal').isVisible(), false);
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

async function studyToday(browser,width) {
  const {page,context,errors}=await makePage(browser,width);
  await page.goto(origin+'/mypage.html');
  const box=page.locator('#study-today');
  await box.waitFor();
  assert.equal(await box.locator('a').count(),2);
  const rect=await box.boundingBox();
  assert(rect.x>=0&&rect.x+rect.width<=width+1);
  if(output)await page.screenshot({path:path.join(output,'today-'+width+'.png')});
  await box.getByText('제출하기 ›').click();
  await page.locator('#body').waitFor();
  assert.equal(await page.locator('#slot-select').inputValue(),'today');
  await page.goBack();await box.waitFor();
  await box.getByText('확인하기 ›').click();
  await page.getByText('첫 문장이 또렷해요.').waitFor();
  await page.waitForFunction(()=>window.seen?.p_answer==='mine'&&window.seen.p_count===1);
  await page.goBack();await box.waitFor();
  await page.evaluate(()=>{window.todayTest='error';document.dispatchEvent(new Event('visibilitychange'));});
  await box.locator('button').waitFor();
  await page.evaluate(()=>window.todayTest='empty');
  await box.locator('button').click();await box.waitFor({state:'hidden'});
  assert.deepEqual(errors,[]);
  await context.close();
  console.log('PASS 스터디 할 일·회차·피드백·실패 후 빈 목록',width);
}

async function adminHistory(browser, width) {
  const { page, context, errors } = await makePage(browser, width);
  await page.goto(origin+'/admin.html?general=1');
  await page.locator('body.authed').waitFor();
  assert.equal(await page.locator('#ops-alerts').count(),0);
  assert.equal(await page.evaluate(()=>window.alertCalls||0),0);
  if(width===375&&output)await page.screenshot({path:path.join(output,'general-375.png')});
  const opener = page.locator('#tabs [data-find]:visible');
  const active = name => page.locator(`#panel-${name}.active`).waitFor();
  const mobile = width <= 880;
  async function pick(name) {
    // 스크롤 위치를 그대로 둔 채 메뉴를 연다. 모바일 검색 버튼은 문서 맨 위에 있다.
    await page.keyboard.press('/');
    await page.locator('#opsSearch input').fill('챌린지');
    await page.locator('#opsSearch [data-route="'+name+'"]').click();
    await active(name);
  }
  await page.locator('#trend [data-period="7"]').click();
  await page.locator('#trend [data-period="7"].on').waitFor();
  await opener.click();
  await page.locator('#opsSearch[open]').waitFor();
  await page.keyboard.press('Escape');
  assert.equal(await page.locator('#opsHome .quick a').count(),4);
  await page.locator('#opsTasks [data-route="apps/unpaid"]').click();
  await active('apps');
  await page.goBack();await active('today');
  assert.equal(await page.evaluate(()=>window.alertCalls||0),0);
  await page.goto(origin + '/tools.html');
  await page.locator('#navbar .nav-admin').click();
  await page.locator('body.authed').waitFor();
  await active('today');
  await page.getByText('확인할 오류 3건').waitFor();
  const bounds=await page.locator('#ops-alerts').boundingBox();
  assert(bounds.y>=0&&bounds.y+bounds.height<812&&bounds.y<(await page.locator('#opsTasks').boundingBox()).y);
  await page.locator('#trend .plot svg').waitFor();
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
  if(output)await page.screenshot({path:path.join(output,'alerts-'+width+'.png')});
  await page.locator('#ops-alerts summary').click();
  await page.getByText('연구실 PDF · 열람').waitFor();
  await page.evaluate(()=>window.testAlertState='failed');
  await page.locator('#ops-refresh').click();
  await page.getByText('오류 현황 확인 실패').waitFor();
  await page.evaluate(()=>window.testAlertState='clear');
  await page.locator('#ops-refresh').click();
  await page.getByText('미해결 오류 없음').waitFor();
  await page.getByText(/회원 화면의 스터디.*강의 재생.*결제 복귀/).waitFor();
  await page.locator('#trend [data-period="1"]').click();
  const date=page.locator('#trend input[type=date]');
  const [min,max]=await date.evaluate(input=>[input.min,input.max]);
  assert.equal((Date.parse(max)-Date.parse(min))/86400000,89);
  assert.equal(await date.inputValue(),max);
  assert(await page.locator('#trend [data-step="1"]').isDisabled());
  await date.fill(min);
  await page.locator('#trend [data-step="-1"]:disabled').waitFor();
  assert.equal(await date.inputValue(),min);
  await page.locator('#trend [data-step="1"]').click();
  assert.equal(Date.parse(await date.inputValue())-Date.parse(min),86400000);
  await page.locator('#trend [data-period="30"]').click();
  await page.locator('#trend [data-period="30"].on').waitFor();
  await page.evaluate(()=>window.scrollTo(0,0));
  if (mobile) {
    await page.locator('#tabs .dock [data-route="menu"]').click();
    await active('menu');
    if (width === 375) await capture(page, 'admin-menu-375.png');
    await page.goBack();
    await active('today');
  }
  await page.locator('#opsTasks [data-route="apps/unpaid"]').click();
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
    await page.keyboard.press('/');
    await page.locator('#opsSearch a[href="talent-admin.html"]').click();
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
    for (const width of [375,768,1280]) await studyToday(browser,width);
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
