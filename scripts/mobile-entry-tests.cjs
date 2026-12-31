// 카카오톡 식별자와 모바일 화면을 모의한다. 계정·결제 SDK·통신은 모두 로컬 대역으로 제한한다.
'use strict';
const {chromium,webkit}=require(process.argv[2]||'playwright');
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const site=path.resolve(__dirname,'..'),base='http://127.0.0.1:5521',out=process.argv[4];
const file=name=>fs.readFileSync(path.join(site,name),'utf8');
// WebKit의 미디어 프로세스도 테스트 MP4만 로드하도록 루프백에서 범위 요청을 처리한다.
const http=require('http')
const clip=fs.readFileSync(path.join(site,'video/bq-candidate.mp4'))
const server=http.createServer((req,res)=>{
 if(!req.url.startsWith('/outputs/course-test-runtime/test-video.mp4')){res.writeHead(404);res.end();return}
 if(req.url.includes('broken')){res.writeHead(400);res.end();return}
 let m=/^bytes=(\d+)-(\d*)/.exec(req.headers.range||'')
 const start=Number(m?.[1]||0),end=Math.min(Number(m?.[2]||clip.length-1),clip.length-1)
 if(start>end){res.writeHead(416);res.end();return}
 let h={'accept-ranges':'bytes','content-length':end-start+1,'content-type':'video/mp4','cache-control':'no-store'}
 if(m)h['content-range']='bytes '+start+'-'+end+'/'+clip.length
 res.writeHead(m?206:200,h);res.end(clip.subarray(start,end+1))
})

const apple='Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148';
const samsung='Mozilla/5.0 (Linux; Android 15; SM-S921N) AppleWebKit/537.36 Chrome/133.0 Mobile Safari/537.36';
async function local(route){
 const u=new URL(route.request().url()),f=u.pathname.slice(1);
 if(u.origin===base&&f==='outputs/course-test-runtime/test-video.mp4')return route.continue();
 if(u.origin!==base||f.includes('..')||!fs.existsSync(path.join(site,f))||f==='supabase-config.js')return route.abort();
 if(f.endsWith('.html')){
  const html=file(f).replace(/<script[^>]+src="https:[^"]+"[^>]*><\/script>/g,'').replace(/<script[^>]+src="supabase-config\.js[^"]*"[^>]*><\/script>/g,
   ['course.html','classroom-watch.html','classroom.html'].includes(f)?'<script src="scripts/online-course-fixture.js"></script>':'');
  return route.fulfill({contentType:'text/html; charset=utf-8',body:html});
 }
 return route.fulfill({path:path.join(site,f)});
}
async function run(kind){
 const ios=kind==='webkit',browser=await (ios?webkit:chromium).launch(!ios&&process.env.BROWSER_CHANNEL?{channel:process.env.BROWSER_CHANNEL}:{});
 try{
 const open=async (inside=true)=>{
  const p=await browser.newPage({viewport:{width:ios?375:360,height:812},hasTouch:true,isMobile:true,serviceWorkers:'block',
    userAgent:(ios?apple:samsung)+(inside?' KAKAOTALK 26.1.0':'')});
  await p.route('**/*',local);p.setDefaultTimeout(7000);
  await p.addInitScript(()=>{
   const conn={getSession:async()=>null,signInWithKakao:async()=>{window.signIn='kakao';return {}},signInWithGoogle:async()=>{window.signIn='google';return {}},sb:{auth:{onAuthStateChange:()=>{}}}};
   window.MONC=conn;
   window.attempts=[];
   document.addEventListener('click',e=>{
    const link=e.target.closest('a');
    if(!link||!['kakaotalk:','intent:'].includes(link.protocol))return;
    e.preventDefault();window.attempts.push(link.href);
    if(window.fakeSwitch){
     Object.defineProperty(document,'hidden',{configurable:true,value:true});
     document.dispatchEvent(new Event('visibilitychange'));
     delete document.hidden;
     document.dispatchEvent(new Event('visibilitychange'));
    }
   },true);
   Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:async s=>window.copied=s}});
  });
  return p;
 };
 const p=await open(),outside=await open(false);
 const snap=async (p,id)=>{if(out){fs.mkdirSync(out,{recursive:true});await p.screenshot({path:path.join(out,kind+'-'+id+'.png')})}};
 const copy=async p=>{
  const alt=p.locator('.monc-access[open] .ma-secondary');
  const go=p.locator('.monc-access[open] .ma-primary');
  assert.ok(await alt.isHidden());
  const prev=await p.evaluate(()=>attempts.length);
  await go.click();
  const links=await p.evaluate(()=>attempts);
  assert.equal(links.length,prev+1);
  assert.ok(await alt.isHidden());
  await alt.waitFor();
  await alt.click();
  const value=await p.evaluate(()=>window.copied);
  const dest=new URL(value);
  assert.equal(links.at(-1),ios?'kakaotalk://web/openExternal?url='+encodeURIComponent(value):
   'intent://'+dest.host+dest.pathname+dest.search+dest.hash+'#Intent;scheme=https;action=android.intent.action.VIEW;category=android.intent.category.BROWSABLE;end');
  return value;
 };
 const dims=async p=>{await p.waitForSelector('.monc-access[open]');assert.ok(await p.evaluate(()=>{const d=document.querySelector('.monc-access[open]'),r=d.getBoundingClientRect();return d.clientWidth>=d.scrollWidth-1&&r.right<=innerWidth+1&&r.left>=-1&&r.bottom<=innerHeight+1}))};
 const askPay=async p=>{await p.locator('#purchase-button').click();await p.locator('#purchase-consent').check();await p.locator('#purchase-confirm').click()};
 await p.goto(base+'/login.html?returnTo='+encodeURIComponent('classroom-watch.html?enrollment=class-1&lesson=lesson-2&at=37&token=secret#access_token=hidden'));
 await dims(p);await snap(p,'login');
 await p.evaluate(()=>window.fakeSwitch=true);
 await p.locator('.ma-primary').click();
 await p.waitForTimeout(2700);
 assert.equal(await p.evaluate(()=>attempts.length),1);
 assert.ok(await p.locator('.ma-secondary').isHidden());
 assert.ok(await p.locator('.ma-primary').isEnabled());
 await p.evaluate(()=>window.fakeSwitch=false);
 const login=await copy(p);
 await snap(p,'fallback');
 assert.equal(new URL(login).searchParams.get('returnTo'),'classroom-watch.html?enrollment=class-1&lesson=lesson-2&at=37');
 await p.locator('.ma-text').click();await p.locator('#googleBtn').click();await dims(p);
 assert.equal(await p.evaluate(()=>window.signIn),undefined);
 await p.locator('.ma-close').click();await p.locator('#kakaoBtn').click();
 await p.waitForFunction(()=>window.signIn==='kakao');
 await outside.goto(login);await outside.locator('#googleBtn').click();await outside.waitForFunction(()=>window.signIn==='google');
 console.log(kind,'로그인 선택과 복귀 주소 통과');
 await p.goto(base+'/course.html?course=expression-advanced&reset=1');
 await p.waitForFunction(()=>document.querySelector('#course-price')?.textContent.includes('10,000'));
 await p.evaluate(()=>{window.PortOne.requestPayment=()=>{window.charge=true;throw Error('차단해야 할 결제')}});
 await askPay(p);await dims(p);await snap(p,'pay');
 assert.ok(!await p.evaluate(()=>window.charge));
 const course=await copy(p);assert.equal(course,base+'/course.html?course=expression-advanced');
 await p.evaluate(()=>{navigator.clipboard.writeText=async()=>{throw Error('denied')}});
 await p.locator('.ma-secondary').click();await p.locator('.ma-url').waitFor();
 await p.locator('.ma-close').click();
 const cancel=await open(false);
 await cancel.goto(course);
 await cancel.waitForFunction(()=>document.querySelector('#course-price')?.textContent.includes('10,000'));
 await cancel.evaluate(()=>{window.PortOne.requestPayment=async()=>({code:'USER_CANCEL'})});
 await askPay(cancel);
 await cancel.locator('#pmToss').click();
 await cancel.getByText(/결제창이 종료되었습니다/).first().waitFor();
 assert.ok(await cancel.locator('#purchase-button').isEnabled());
 assert.equal(await cancel.evaluate(()=>JSON.parse(localStorage.getItem('monc_course_fixture_v1')||'{}').enrollment??null),null);
 await cancel.close();
 console.log(kind,'모의 결제창 취소 후 수강권 미발급 및 버튼 복구 통과');
 await outside.goto(course);
 await outside.waitForFunction(()=>document.querySelector('#course-price')?.textContent.includes('10,000'));
 await askPay(outside);
 await outside.locator('#pmKakao').click();
 await outside.waitForURL('**/classroom.html');
 await outside.locator('.resume-action').first().waitFor();
 await outside.locator('.ma-suggest').waitFor();
 await outside.locator('.ma-add').click();await dims(outside);
 await outside.locator('.ma-close').click();
 await outside.reload();
 assert.equal(await outside.locator('.ma-suggest').count(),0);
 console.log(kind,'인앱 주문 차단·링크 복사 복구·모의 결제·수강권 확인 통과');
 await p.goto(base+'/classroom-watch.html?scenario=enrolled&enrollment=00000000-0000-4000-8000-000000000010&lesson=00000000-0000-4000-8000-000000000021&at=3');
 await dims(p);await snap(p,'watch');
 await p.setViewportSize({width:812,height:375});await dims(p);await p.setViewportSize({width:375,height:812});
 const watchLink=await copy(p);
 const destination=new URL(watchLink);
 assert.equal(destination.searchParams.get('at'),'3');assert.equal(destination.searchParams.get('lesson'),'00000000-0000-4000-8000-000000000021');
 await outside.bringToFront();await outside.goto(watchLink);
 await outside.locator('#oc-start:enabled').waitFor();
 await outside.evaluate(()=>{const v=document.querySelector('video');v.muted=true;window.events=[];for(const k of ['seeking','seeked','loadedmetadata','playing','pause','error'])v.addEventListener(k,()=>events.push([k,v.currentTime]))});
 if(process.env.TEST_SLOW_PLAY)await outside.evaluate(()=>{
  const invoke=MONC.sb.functions.invoke;
  MONC.sb.functions.invoke=async(fn,opt)=>{
   if(opt.body?.action==='play')await new Promise(resolve=>setTimeout(resolve,16000));
   return invoke(fn,opt);
  };
 });
 await outside.locator('#oc-start').click();
 if(process.env.TEST_SLOW_PLAY){
  await outside.locator('#oc-player-notice').filter({hasText:'평소보다'}).waitFor({timeout:11500});
  await outside.waitForFunction(()=>document.querySelector('video').currentTime>3.2,null,{timeout:13000});
  console.log(kind,'첫 요청 16초 지연 시 재클릭 없이 복구');
 }
 await outside.waitForFunction(()=>{const v=document.querySelector('video');return v.currentTime>3.2&&!v.paused},null,{timeout:6500}).catch(async e=>{console.log(await outside.evaluate(()=>{const v=document.querySelector('video');return [v.error?.message,v.readyState,v.currentTime,document.hidden,v.paused,v.duration,v.currentSrc,document.querySelector('#oc-player-notice').innerText,events]}));throw e});
 const played=await outside.evaluate(()=>{const v=document.querySelector('video');v.pause();return v.currentTime});
 const landed=await outside.evaluate(()=>events.filter(([event])=>event==='seeked').at(-1)?.[1]);
 assert.ok(Math.abs(landed-3)<.2 && played<6,JSON.stringify({landed,played}));
 console.log(kind,'모의 구매 후 3초부터 MP4 재생',landed,played);
 await p.locator('.ma-close').click();
 await p.evaluate(()=>window.fakeSwitch=true);
 const count=await p.evaluate(()=>attempts.length);
 await p.locator('#hamburger').click();await p.locator('.ma-out').first().click();
 assert.equal(await p.evaluate(()=>attempts.length),count+1);
 await p.locator('.ma-close').click();
 await p.evaluate(()=>window.fakeSwitch=false);
 await p.goto(base+'/index.html');
 await p.locator('.ma-suggest').waitFor();
 await p.locator('.ma-dismiss').click();await p.reload();
 assert.equal(await p.locator('.ma-suggest').count(),0);
 await p.locator('#hamburger').click();await p.locator('.ma-install').first().click();
 await dims(p);await snap(p,'menu');
 if(ios)assert.equal(await copy(p),base+'/index.html?install=1');
 else{
  assert.equal(await p.evaluate(()=>attempts.length),1);
  assert.ok(await p.evaluate(()=>attempts[0].includes('/index.html?install=1#Intent;')));
  await p.locator('.ma-secondary').click();
  assert.equal(await p.evaluate(()=>window.copied),base+'/index.html?install=1');
 }
 await p.goto(base+'/index.html?install=1');await dims(p);
 assert.equal(await p.locator('.ma-secondary').isVisible(),false);
 assert.equal(await p.locator('.ma-primary').innerText(),'브라우저에서 열기');
 await outside.goto(base+'/index.html?install=1');
 assert.ok(!outside.url().includes('install='));
 if(ios){
  await dims(outside);
  assert.deepEqual(await outside.locator('.ma-apple strong').allTextContents(),['1. 공유','2. 홈 화면에 추가','3. 추가']);
  if(out)await outside.locator('.monc-access[open]').screenshot({path:path.join(out,kind+'-install.png')});
  await outside.locator('.ma-help summary').click();
  assert.ok(await outside.locator('.ma-help p').isVisible());
  for(const [width,height] of [[320,568],[812,375],[375,812]]){
   await outside.setViewportSize({width,height});await dims(outside);
  }
  await outside.locator('.monc-access .ma-primary').click();
  assert.equal(await outside.locator('.monc-access[open]').count(),0);
  console.log(kind,'공유·홈 화면에 추가·추가 안내와 동작 편집 펼치기 통과');
 }else{
  const offer=outcome=>outside.evaluate(outcome=>{
   const e=new Event('beforeinstallprompt',{cancelable:true});
   e.prompt=async()=>{
    window.shown=(window.shown||0)+1;
    if(outcome==='error')throw Error('설치창 차단');
   };
   e.userChoice=Promise.resolve({outcome});
   dispatchEvent(e);
  },outcome);
  const noDialog=async()=>assert.equal(await outside.locator('.monc-access[open]').count(),0);
  const trigger=outside.locator('.ma-add');
  await trigger.waitFor();await noDialog();
  assert.ok((await trigger.boundingBox()).y<360);
  await offer('dismissed');
  await trigger.click();await noDialog();
  assert.equal(await outside.evaluate(()=>window.shown),1);
  await outside.locator('#hamburger').click();await outside.locator('.ma-install').first().click();
  await outside.locator('.ma-steps').waitFor();
  assert.ok(await outside.locator('.ma-ready').isHidden());
  await offer('error');
  await outside.locator('.ma-ready').click();await dims(outside);
  assert.equal(await outside.evaluate(()=>window.shown),2);
  await outside.locator('.monc-access[open] .ma-close').click();
  await offer('accepted');
  await outside.locator('.ma-install').first().click();await noDialog();
  assert.equal(await outside.evaluate(()=>window.shown),3);
  assert.ok(await outside.locator('.ma-install').first().isHidden());
  console.log(kind,'상단 추가·전체 메뉴 한 번 누르기, 설치 취소·미지원·지연·오류·승인 통과');
 }
 await p.goto(base+'/login.html?code=test&returnTo=mypage.html');
 assert.equal(await p.locator('.monc-access[open]').count(),0);
 await p.evaluate(()=>window.moncContinueOutside('https://invalid.example/a.html?token=oops'));
 assert.equal(await copy(p),base+'/index.html');
 const visitor=await open(false);
 await visitor.goto(base+'/index.html?payresult=1');
 assert.equal(await visitor.locator('.ma-suggest').count(),0);
 await visitor.goto(base+'/index.html');
 for(const width of [320,360,375,768,1280]){
  await visitor.setViewportSize({width,height:812});
  const bar=visitor.locator('.ma-suggest');
  await bar.waitFor();
  assert.ok(await bar.evaluate(el=>{const r=el.getBoundingClientRect();return r.left>=0&&r.right<=innerWidth+1&&el.scrollWidth<=el.clientWidth+1}));
  if(width===375&&out)await bar.screenshot({path:path.join(out,kind+'-suggest.png')});
 }
 await visitor.evaluate(()=>dispatchEvent(new Event('appinstalled')));
 assert.equal(await visitor.locator('.ma-suggest').count(),0);
 await visitor.close();
 console.log(kind,'강의 전환·가로 화면·설치·외부 주소 차단 통과');
 }finally{await browser.close()}
}
server.listen(5521,'127.0.0.1',()=>run(process.argv[3]||'chromium').catch(e=>{console.error(e);process.exitCode=1}).finally(()=>server.close()));
