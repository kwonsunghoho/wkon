// 처음 방문한 비회원의 로그인 복귀 주소와 후기 확대창을 격리 환경에서 검사한다.
const {chromium}=require(process.argv[2]||'playwright');
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const base='https://monc.test/',root=path.resolve(__dirname,'..');
async function run(){
 const browser=await chromium.launch({executablePath:process.argv[3]||undefined});
 try{
  const ctx=await browser.newContext({serviceWorkers:'block',viewport:{width:375,height:812},isMobile:true,hasTouch:true});
  await ctx.route('**/*',route=>{
   const url=new URL(route.request().url());
   if(!url.href.startsWith(base)||url.pathname.includes('supabase-config'))return route.abort();
   const file=path.resolve(root,'.'+decodeURIComponent(url.pathname));
   if(!file.startsWith(root+path.sep)||!fs.existsSync(file)||!fs.statSync(file).isFile())return route.abort();
   return route.fulfill({path:file});
  });
  await ctx.addInitScript(()=>{
    const review={kind:'challenge',image_path:'images/hero-voice.webp',challenge:'스피닝',id:'12345678-abcd-ef12-3456-123456789012',quote:'[수업에서 해 본 연습]\\n테스트용 후기입니다.\\n[기억에 남은 피드백]\\n면접 연습을 했습니다.',created_at:'2026-12-20T13:12:00+09:00'};
    const stub=(data=[])=>new Proxy(function(){},{get(t,k,r){if(k==='then')return ok=>ok({data,error:null});return r},apply(){return stub(data)}});
    window.badgeQueries=0;
    window.MONC={getSession:async()=>null,getMyProfile:async()=>null,sb:{
     storage:{from:()=>({getPublicUrl:path=>({data:{publicUrl:path}})})},
     rpc:name=>{if(name==='community_badge_times'){window.badgeQueries++;return stub({free:new Date().toISOString()})}return stub({ok:true,items:[],next:null})},
     from:table=>stub(table==='reviews'?[review]:table==='challenge_rounds'?['spinning','answer'].map(challenge=>({challenge,round:1,recruit_start:'2026-01-01',recruit_end:'2027-12-31'})):[])
    }};
  });
  const p=await ctx.newPage();p.setDefaultTimeout(5000);
  const errors=[];p.on('pageerror',e=>errors.push(e.message));
  const check=async ref=>{for(const a of ['.nav-my','.mm-account a'])assert.equal(await p.locator(a).evaluate(el=>new URL(el.href).searchParams.get('returnTo')),ref)};
  // 외부 인증 라이브러리가 늦어도 공개 메뉴는 먼저 조작할 수 있어야 한다.
  let release;
  const gate=new Promise(resolve=>{release=resolve});
  await p.route('https://cdn.jsdelivr.net/npm/@supabase/**',async route=>{
    await gate;
    await route.fulfill({contentType:'text/javascript',body:'window.sdkDone=true'});
  });
  const entry=p.goto(base+'tools.html');
  try {
    await p.waitForSelector('#hamburger');
    await p.evaluate(()=>document.getElementById('hamburger').click());
    assert.equal(await p.evaluate(()=>!!document.querySelector('#mobileMenu[open]') && !window.sdkDone),true);
    await p.keyboard.press('Escape');
  } finally {release()}
  await entry;
  assert.equal(await p.evaluate(()=>window.sdkDone),true);
  await p.unroute('https://cdn.jsdelivr.net/npm/@supabase/**');
  await p.evaluate(()=>{
    window.MONC.getSession=async()=>({user:{id:'test'}});
    window.MONC.getMyProfile=async()=>({role:'member',name:'검증 회원'});
    window.dispatchEvent(new PageTransitionEvent('pageshow',{persisted:true}));
  });
  await p.waitForSelector('#navbar a[href="mypage.html"]');
  await p.evaluate(()=>{
    window.MONC.getSession=async()=>null;
    window.dispatchEvent(new PageTransitionEvent('pageshow',{persisted:true}));
  });
  await p.waitForSelector('#navbar a[href^="login.html"]');
  assert.equal(await p.locator('#navbar').count(),1);
  await p.goto(base+'community.html');
  await p.click('.cm-section-nav a[data-route="studies"]');
  await p.click('.cm-category-nav a[data-category="language"]');
  await check('community.html?view=studies&study_category=language');
  await p.click('#hamburger');await p.waitForFunction(()=>badgeQueries===1);await check('community.html?view=studies&study_category=language');
  await p.goto(base+'reviews-list.html?kind=ke20');await p.click('.filter[data-topic="help"]');
  await check('reviews-list.html?kind=ke20#question-help');
  await p.goto(base+'reviews-list.html?kind=challenge');
  await p.click('button.rv-src');const modal=p.locator('#rvLightbox[open]');await modal.waitFor();
  await p.keyboard.press('Shift+Tab');assert(await p.evaluate(()=>document.activeElement.closest('#rvLightbox')!==null));
  await p.keyboard.press('Enter');assert(await modal.locator('img').evaluate(el=>el.classList.contains('zoomed')));
  await p.goBack();await modal.waitFor({state:'hidden'});assert.equal(new URL(p.url()).search,'?kind=challenge');
  assert(await p.evaluate(()=>document.activeElement.matches('.rv-src')));
  await p.goForward();await modal.waitFor();await p.keyboard.press('Escape');await modal.waitFor({state:'hidden'});
  await p.goto(base+'apply.html?c=spinning');await p.waitForSelector('[data-id="spinning"].selected');
  await p.click('[data-id="spinning"] .card-head');await check('apply.html');
  await p.click('[data-id="answer"] .card-head');await check('apply.html?c=answer');
  await p.click('[data-id="spinning"] .card-head');
  const input=await p.locator('.js-login-ret').first().evaluate(el=>new URL(el.href).searchParams.get('returnTo'));
  await check(input);assert(input.includes('answer')&&input.includes('spinning'));
  await p.click('[data-id="spinning"] .card-head');await p.click('.nav-my');
  assert.equal(new URL(p.url()).searchParams.get('returnTo'),'apply.html?c=answer');
  assert.deepEqual(errors,[]);console.log('PASS 신청 선택·전체 해제·복수 선택, 어학스터디·후기 복귀, 새 글 조회 1회, 확대창 초점·뒤로가기·앞으로가기·Esc');
 }finally{await browser.close()}
}
run().catch(e=>{console.error(e);process.exitCode=1});
