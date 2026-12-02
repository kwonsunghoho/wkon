/* 회원·결제·계측 요청을 격리하고 실제 신청서 결제 복귀와 마이페이지를 검증한다. */
const fs=require('fs'),path=require('path'),assert=require('node:assert/strict');
const {chromium}=require(process.argv[2]);
const origin='http://127.0.0.1:41354',root=path.resolve(__dirname,'..');
const choices=[
 {id:'00000000-0000-4000-8000-000000000001',round:8,mode:'now',start:'2026-11-30',end:'2026-12-13',opened:3},
 {id:'00000000-0000-4000-8000-000000000002',round:9,mode:'monday',start:'2026-12-07',end:'2026-12-20',opened:0}
];
function fixture() {
 const member='00000000-0000-4000-8000-000000000003', session={user:{id:member}};
 const blank={data:[],error:null};
 const table=()=>{const chain=new Proxy({}, {get:(_,k)=>k==='then'?(a,b)=>Promise.resolve(blank).then(a,b):()=>chain});return chain;};
 const methods={
  getMyProfile:async()=>({id:member,name:'테스트 참가자',phone:'01000000000'}),
  requireConsent:async()=>true,requireSession:async()=>session,getSession:async()=>session,
  getUser:async()=>session.user,studentStatus:async()=>({}),saveMyProfile:async()=>true,
  programKey:x=>x.challenge+'-'+x.round,myAppliedPrograms:async()=>new Set(),hotBadge:()=>'',isAdmin:async()=>false,
  sb:{from:table,rpc:(name,args)=>window.startRpc(name,args),functions:{invoke:async()=>({data:{ok:true}})},
  auth:{getSession:async()=>({data:{session}}),getUser:async()=>({data:{user:session.user}}),onAuthStateChange:()=>({data:{subscription:{unsubscribe(){}}}})}}
 };
 window.MONC=new Proxy(methods,{get:(o,k)=>k in o?o[k]:async()=>null});
}
async function run(){
 const browser=await chromium.launch({executablePath:process.argv[3],args:['--no-sandbox']});
 const ctx=await browser.newContext({viewport:{width:375,height:812},serviceWorkers:'block'});
 const picks={},calls=[];let fail=false,commits=0;
 // 별도 컨텍스트마다 동일한 주문 원장을 사용한다.
 await ctx.exposeBinding('startRpc',async(_,name,args={})=>{
   calls.push([name,args]);
   if(name==='challenge_start_preview')return {data:{voice:choices}};
   if(name!=='challenge_start_choice')return {data:[]};
   if(args.p_round){
     if(fail){fail=false;return {error:{message:'offline'}};}
     if(picks[args.p_challenge] && picks[args.p_challenge].id!==args.p_round)return {error:{message:'challenge_start:locked'}};
     assert.equal(args.p_expected_start,choices.find(o=>o.id===args.p_round).start);
     commits++;return {data:picks[args.p_challenge]=choices.find(o=>o.id===args.p_round)};
   }
   return {data:['voice','culture'].map(ch=>({application:'order',challenge:ch,selected:picks[ch],options:choices}))};
 });
 await ctx.route('**/*',async route=>{
   const u=new URL(route.request().url()); if(u.origin!==origin)return route.abort();
   const rel=u.pathname.slice(1);
   if(rel==='supabase-config.js')return route.fulfill({contentType:'application/javascript',body:'('+fixture.toString()+')()'});
   if(['nav.js','inapp.js','scroll-keep.js','waitlist.js'].includes(rel))return route.fulfill({contentType:'application/javascript',body:''});
   const p=path.resolve(root,rel);return p.startsWith(root+path.sep)&&fs.existsSync(p)&&fs.statSync(p).isFile()?route.fulfill({path:p}):route.fulfill({status:404,body:''});
 });
 try{
   const page=await ctx.newPage();page.setDefaultTimeout(5000);page.on('dialog',d=>d.dismiss());
   await page.goto(origin+'/apply.html');await page.waitForFunction(()=>typeof completePayment==='function');
   const ok=await page.evaluate(()=>completePayment('receipt-order',[{challenge:'voice',round:9}],{member_id:'member'},false));
   assert(ok);const box=page.locator('#startReceipt'),form=box.locator('form').first(),button=form.getByRole('button',{name:'이 일정으로 확정하기'});
   await box.waitFor();assert.equal(await box.locator('form').count(),1);assert(await button.isDisabled());
   await form.getByLabel(/지금 바로 시작하기/).check();
   assert(await button.isEnabled());assert.equal(commits,0);
   for(const width of [320,375,768,1280]){await page.setViewportSize({width,height:812});
     assert(await box.evaluate(n=>n.getBoundingClientRect().right<=innerWidth && [...n.querySelectorAll('.start-option')].every(x=>x.getBoundingClientRect().height>=44)));}
   await page.setViewportSize({width:375,height:724});await page.evaluate(()=>document.fonts.ready);
   await box.evaluate(n=>n.scrollIntoView({block:'center'}));
   if(process.env.START_OUT)await page.screenshot({path:path.join(process.env.START_OUT,'start-choice-375.png')});
   fail=true;await button.click();await form.getByText(/확정 결과를 확인하지/).waitFor();
   await button.click();await form.getByText('보신각 · 8기 일정 확정').waitFor();
   assert.equal(commits,1);assert.match(await form.locator('a').getAttribute('href'),/round=8/);
   assert(calls.some(([n,a])=>n==='challenge_start_choice'&&a?.p_payment_id==='receipt-order'));
   const next=await ctx.newPage();next.on('dialog',d=>d.dismiss());await next.goto(origin+'/mypage.html');
   const mine=next.locator('#myStartChoice');await mine.waitFor();assert.equal(await mine.locator('form').count(),1);
   await mine.getByLabel(/월요일|12월 7일/).check();await mine.getByRole('button',{name:'이 일정으로 확정하기'}).click();
   await mine.getByText('댄특완 · 9기 일정 확정').waitFor();assert.match(await mine.locator('a').getAttribute('href'),/challenge=culture&round=9/);
   if(process.env.START_OUT){await mine.evaluate(n=>n.scrollIntoView({block:'center'}));await next.screenshot({path:path.join(process.env.START_OUT,'start-confirmed-375.png')});}
   await next.reload();await next.waitForFunction(()=>document.querySelector('#myStartChoice').dataset.request);assert(await mine.isHidden());
   console.log('PASS 결제 성공 복귀·상품 범위·확정 전 무배정·오류 재시도·마이페이지 복구·기수별 입장 링크·320/375/768/1280px');
 }finally{await browser.close();}
}
run().catch(e=>{console.error(e);process.exitCode=1});
