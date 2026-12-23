// 실제 인증·운영 요청을 차단하고 로그인부터 신청 결과까지 검사한다.
const {chromium}=require('playwright'),fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const base='https://monc.test/',entry='mypage.html?student=1',root=path.resolve(__dirname,'..');
function fixture(){
 const s=sessionStorage;
 const user=()=>s.account?{user:{id:s.account,app_metadata:{provider:'kakao'}}}:null;
 const profile=()=>({id:s.account,name:'연습회원',role:'member',phone:s.phone?'01000000000':''});
 const query=new Proxy({}, {get:(obj,k)=>k==='then'?r=>r({data:[]}):k==='single'||k==='maybeSingle'?async()=>({data:{...profile(),verified_at:s.verified||null}}):()=>query});
 const sign=async url=>{s.account='demo';location.replace(url);return {}};
 window.MONC={
  getSession:async()=>user(),requireSession:async()=>{if(user())return user();location.href='login.html?returnTo='+encodeURIComponent(location.pathname.slice(1)+location.search);return null},
  getMyProfile:async()=>profile(),getConsent:async()=>null,hasConsented:async()=>!!s.agree,
  requireConsent:async()=>!!s.agree,recordConsent:async()=>{s.agree='yes';return true},
  saveMyProfile:async()=>{s.phone='yes';return {ok:true}},
  signInWithKakao:sign,signInWithGoogle:sign,
  studentStatus:async()=>s.lookupFail?{}:{student:s.state==='approved',status:s.state||null,verified:!!s.verified,until:'2027-06-30'},
  requestStudent:async()=>{
   if(!s.verified||!s.agree)throw Error('인증 또는 동의 누락');
   s.calls=String(Number(s.calls||0)+1);
   if(s.fail){delete s.fail;return {ok:false,code:'error'}}
   if(s.state==='approved')return {ok:true,code:'already',until:'2027-06-30'};
   s.state='pending';return {ok:true,code:'pending'};
  },
  sb:{auth:{onAuthStateChange(){},getSession:async()=>({data:{session:user()}})},from:()=>query,
   rpc:async k=>({data:k==='my_study_today'?[]:k==='flight_api'?{applications:[],rows:[],results:[],entries:[],rounds:[]}:null}),functions:{invoke:async(_,o)=>{
    if(_==='online-course')return {data:{ok:true,notes:[],hasCourses:false}};
    if(_!=='verify-identity')return {data:null};
    if(o.body.probe)return {data:{ok:!s.manual}};
    if(s.duplicate)return {data:{code:'dup_phone'}};
    s.verified='yes';s.phone='yes';return {data:{ok:true}};
   }}}
 };
 window.PortOne={requestIdentityVerification:async o=>{
  if(s.cancel)return {code:'cancel'};
  if(s.redirect){if(s.switchUser)s.account='other';location.replace(o.redirectUrl+'&identityVerificationId='+o.identityVerificationId);return new Promise(()=>{});}
  return {identityVerificationId:o.identityVerificationId};
 }};
}
async function run(){
 const browser=await chromium.launch(process.env.EDGE_PATH?{executablePath:process.env.EDGE_PATH}:{channel:'msedge'});
 try{
 const p=await browser.newPage({serviceWorkers:'block',reducedMotion:'reduce',viewport:{width:375,height:812}});
 const errors=[];
 p.on('pageerror',e=>{console.log('화면 오류',e.message,e.stack?.slice(0,155));errors.push(e.message)});
 p.setDefaultTimeout(5200);
 await p.route('**/*',r=>{
  const u=new URL(r.request().url());
  if(!u.href.startsWith(base)||/supabase-config/.test(u.pathname))return r.abort();
  const file=path.resolve(root,'.'+u.pathname);
  if(!file.startsWith(root+path.sep)||!fs.existsSync(file)||!fs.statSync(file).isFile())return r.abort();
  if(file.endsWith('.html')){
   const body=fs.readFileSync(file,'utf8').replace(/<script[^>]+src="(?:https:\/\/[^"]+|supabase-config\.js[^"]*)"[^>]*><\/script>/g,'');
   return r.fulfill({contentType:'text/html',body});
  }
  return r.fulfill({path:file});
 });
 await p.addInitScript(fixture);
 const seed=async data=>p.evaluate(d=>{sessionStorage.clear();Object.assign(sessionStorage,d)},data);
 const check=async n=>assert.equal(await p.evaluate(()=>Number(sessionStorage.calls||0)),n);
 const shot=async key=>{
  await p.evaluate(()=>document.fonts.ready);
  await p.waitForTimeout(410);
  assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  if(process.env.STUDENT_SHOTS){
   fs.mkdirSync(process.env.STUDENT_SHOTS,{recursive:true});
   await p.screenshot({path:path.join(process.env.STUDENT_SHOTS,key+p.viewportSize().width+'.png')});
  }
 };
 const onboard=async(data={},target=entry)=>{
  await seed({account:'demo',...data});await p.goto(base+'onboarding.html?returnTo='+encodeURIComponent(target));
  await p.waitForSelector('#agreeChk');await p.check('#agreeChk');
 };
 const existing={account:'demo',agree:'yes',phone:'yes',verified:'yes'};
 try{
 for(const width of [375,1280,768]){
  await p.setViewportSize({width,height:width===375?812:900});
  if(width!==375)await seed({});
  await p.goto(base+entry);
  await p.waitForSelector('#kakaoBtn:enabled');await shot('login');
  await p.click(width===768?'#googleBtn':'#kakaoBtn');
  await p.waitForSelector('#agreeChk');assert.ok(await p.isDisabled('#continueBtn'));
  await p.check('#agreeChk');assert.match(await p.textContent('#continueBtn'),/재학생 신청/);
  await shot('join');
  if(width===375)await p.evaluate(()=>sessionStorage.redirect='yes');
  await p.click('#continueBtn');
  await p.waitForSelector('#stuText:has-text("접수 완료")');
  await check(1);assert.equal(p.url(),base+entry);
  await shot('done');await p.reload();await p.waitForSelector('#stuRow');await check(1);
  console.log(width,'전용 로그인·인증·신청·새로고침 통과');
  // 기존 회원도 전용 주소에서 로그아웃 상태로 시작해 로그인 복귀까지 확인한다.
  await seed({agree:'yes',phone:'yes',verified:'yes'});
  await p.goto(base+entry);await p.click(width===375?'#googleBtn':'#kakaoBtn');
  await p.waitForSelector('#stuReq:visible');
  assert.equal(p.url(),base+entry);await check(0);
  await shot('existing');
  await p.click('#stuReq');await p.waitForSelector('#stuText:has-text("접수 완료")');await check(1);
  console.log(width,'기존 회원 로그인 후 가입·인증 생략 및 한 번 신청 통과');
 }
 await p.setViewportSize({width:375,height:812});
 for(const state of ['pending','approved','unverified']){
  await seed({agree:'yes',phone:'yes',...(state==='unverified'?{}:{verified:'yes',state})});
  await p.goto(base+entry);await p.click('#kakaoBtn');
  await p.waitForSelector('#stuRow');await check(0);
  assert.equal(p.url(),base+entry);assert.ok(await p.isHidden('#stuReq'));
  if(state==='unverified'){
   await p.click('#phoneVerify');await p.waitForSelector('#continueBtn:enabled');
   assert.ok(await p.isHidden('#agreement'));assert.ok(await p.isHidden('#manualFields'));
   await p.click('#continueBtn');await p.waitForSelector('#stuText:has-text("접수 완료")');await check(1);
  }else assert.match(await p.textContent('#stuText'),state==='approved'?/승인 완료/:/접수 완료/);
 }
 await onboard({cancel:'yes'});await p.click('#continueBtn');await p.waitForSelector('#continueBtn:enabled');await check(0);
 await onboard({duplicate:'yes'});await p.click('#continueBtn');await p.waitForSelector('#dupView');await check(0);
 await onboard({redirect:'yes',switchUser:'yes'});await p.click('#continueBtn');await p.waitForURL(/idv=1/);await p.waitForSelector('#continueBtn:enabled');await check(0);
 await onboard({},'mypage.html');await p.click('#continueBtn');await p.waitForURL(base+'mypage.html');await check(0);
 await onboard({manual:'yes'});await p.fill('#obName','연습회원');await p.fill('#obPhone','01012345678');
 await p.click('#continueBtn');await p.waitForSelector('#stuRow #phoneVerify');await check(0);
 await p.evaluate(()=>delete sessionStorage.manual);
 await p.click('#phoneVerify');await p.click('#continueBtn');await p.waitForSelector('#stuText:has-text("접수 완료")');await check(1);
 await onboard({fail:'yes'});await p.click('#continueBtn');await p.waitForSelector('#stuReq:has-text("다시")');await check(1);await shot('retry');
 await p.click('#stuReq');await p.waitForSelector('#stuText:has-text("접수 완료")');await check(2);
 for(const state of ['pending','approved','expired','']){
  await seed({...existing,state});await p.goto(base+entry);await p.waitForSelector('#stuRow');await check(0);
  if(state==='approved'||state==='pending')assert.ok(await p.isHidden('#stuReq'));
  else{await p.click('#stuReq');await p.waitForSelector('#stuText:has-text("접수 완료")');await check(1)}
 }
 await seed({...existing,lookupFail:'yes'});await p.goto(base+entry);await p.waitForSelector('#stuReq:has-text("상태 다시 확인")');await check(0);
 await seed({});await p.goto(base+entry);await p.waitForSelector('#kakaoBtn:enabled');
 await p.evaluate(()=>{window.MONC_INAPP=true;window.MONC_INAPP_OPEN=url=>{window.externalTarget=url;return true}});
 await p.click('#kakaoBtn');assert.equal(await p.evaluate(()=>window.externalTarget),base+entry);
 await p.click('#googleBtn');assert.equal(await p.evaluate(()=>window.externalTarget),base+entry);await check(0);
 await p.evaluate(()=>window.MONC_INAPP_OPEN=()=>false);
 await p.click('#kakaoBtn');await p.waitForSelector('#status:has-text("휴대폰 인증")');await check(0);
 assert.deepEqual(errors,[]);
 console.log('일반 가입·계정 변경·취소·중복·수동 입력·기존 회원·실패·재시도 통과');
 }catch(e){console.log(await p.evaluate(()=>JSON.stringify(sessionStorage).slice(0,400)),p.url(),(await p.locator('body').innerText()).slice(0,240));throw e}
 }finally{await browser.close()}
}
run().catch(e=>{console.error(e);process.exitCode=1});
