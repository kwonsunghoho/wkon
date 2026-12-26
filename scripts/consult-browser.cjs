// 운영 설정과 외부 요청을 차단하고 합성 계정으로 상담 등록부터 결제 직전까지 누른다.
const {chromium}=require('playwright'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
async function main(){
 const {consultations}=await import('./consult-db.mjs');
 const f=await consultations(),out=process.env.MONC_CONSULT_SHOTS;
 const browser=await chromium.launch({channel:'msedge'});
 let p;
 try{
  const {ac,op,save,people,staff,at}=f;
  const first=await save(3,{name:'이서현',phone:'01000001234',next:'2027-05-06T16:00',note:'평일 저녁 정규반 문의. 목요일 반 시간 안내하기',likelihood:'high',assigned:staff[2]});
  await at('2027-05-06 15:05');
  await save(2,{...first,name:'이서현',phone:'01000001234',next:'2027-05-06T16:00',note:'퇴근 후 방문 가능. 수업 시작 시간 확인 요청',likelihood:'high'});
  await at('2027-05-06 15:07');
  await save(1,{name:'차예린',channel:'naver',next:'2027-05-06T18:30',note:'영상 면접 준비 방법과 1대1 수업 문의'});
  await save(3,{name:'하늘',channel:'kakao',next:'2027-05-07T14:30',note:'면접 일정 확정되면 다시 통화하기'});
  const old=await save(2,{name:'정윤재',channel:'visit',note:'6개월 정규반 신청 희망'});
  await f.post(2,'final',{...old,method:'card',months:6});
  const payer=require('node:crypto').randomUUID();
  await f.run("insert into public.members(id,name,email,role,agreed_at) values($1,'문가을','test-only@example.test','member',now())",payer);
  await f.run("insert into public.members(id,name,email,role,agreed_at) values(gen_random_uuid(),'문가을','second@example.test','member',now())");
  const base='http://127.0.0.1:5828/',errors=[];
  const role=2;
  p=await browser.newPage({viewport:{width:375,height:812},timezoneId:'Asia/Seoul'});
  p.setDefaultTimeout(4200);
  await p.clock.setFixedTime(new Date('2027-05-06T15:07:00+09:00'));
  p.on('pageerror',e=>errors.push(e.message));
  p.on('dialog',d=>d.accept());
  await p.exposeFunction('localCall',async(name,a)=>{
   try{
    if(name==='monc_hub_api')return {data:{plan:false,items:[]}};
    if(!['academy_api','operations_api'].includes(name))return {data:[]};
    return {data:await (name==='academy_api'?ac:op)(role,a.p_action,a.p)};
   }catch(e){errors.push(a.p_action+' '+e.message);return {error:{message:e.message}}}
  });
  await p.route('**/*',async r=>{
   const url=new URL(r.request().url()),file=url.pathname.slice(1);
   if(!url.href.startsWith(base)||file.includes('..'))return r.abort();
   if(file==='supabase-config.js')return r.fulfill({contentType:'text/javascript',body:`const session={user:{id:"${people[role]}"}};window.MONC={requireAdmin:async()=>({name:'이가람',role:'admin'}),requireSession:async()=>session,getSession:async()=>session,requireConsent:async()=>true,getMyProfile:async()=>({name:'이가람',role:'admin'}),sb:{rpc:window.localCall,auth:{onAuthStateChange(){}}}};`});
   if(!/^(?:[\w-]+\.(?:css|js)|(?:academy-desk|operations)\.html|(?:fonts|images)\/[\w./-]+)$/.test(file)||!fs.existsSync(file))return r.abort();
   await r.fulfill({path:path.resolve(file)});
  });
  const show=sel=>p.waitForSelector(sel),click=sel=>p.click(sel);
  const shot=async(key,w)=>{
   await p.evaluate(async()=>{await document.fonts.ready;window.scrollTo({top:0,behavior:'instant'})});
   await p.waitForTimeout(220);
   if(out){fs.mkdirSync(out,{recursive:true});await p.screenshot({path:path.join(out,key+w+'.png'),fullPage:w>650})}
   const problems=await p.evaluate(()=>{
    const bad=[];
    if(document.documentElement.scrollWidth>innerWidth)bad.push('화면 넘침');
    const box=document.querySelector('#ctBody').getBoundingClientRect();
    for(const el of document.querySelectorAll('#ctBody button,#ctBody select,#ctBody input,#ctBody textarea')){
     const b=el.getBoundingClientRect();
     if(!b.width||el.type==='radio')continue;
     if(b.left<box.left-1||b.right>box.right+1||el.tagName==='BUTTON'&&el.scrollWidth>el.clientWidth+1)bad.push(el.outerHTML.slice(0,70));
     if(el.matches('select,input,textarea')&&parseFloat(getComputedStyle(el).fontSize)<16)bad.push('작은 글자 '+el.name);
    }
    return bad;
   });
   assert.deepEqual(problems,[],key+w+JSON.stringify(problems));
  };
  for(const width of [375,1280]){
   await p.setViewportSize({width,height:width===375?812:900});
   await p.goto(base+'operations.html#calendar');await show('#calHome .panel .entry');
   const own='#calHome .entry:has-text("이서현 상담")';
   await show(own);
   assert.doesNotMatch(await p.innerText('#calHome'),/차예린|0100000|퇴근 후/);
   await click('#calHome .entry:has-text("상담 예약")');await show('#opsDialog[open]');
   assert.match(await p.innerText('#opsDialog'),/읽기 전용/);
   await click('#opsClose');
   await click('#calHome [data-cal=self]');await show(own);
   assert.equal(await p.locator('#calHome .entry:has-text("상담 예약")').count(),0);
   assert.match(await p.innerText(own),/16:00/);
   assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
   if(out)await p.screenshot({path:path.join(out,'calendar'+width+'.png')});
   await click(own);await show('.cs-log');await show('#group-home[aria-current=page]');
   assert.equal(await p.inputValue('[name=name]'),'이서현');
   await click('[data-term=back]');await show('#ctSearch');
  }
  for(const width of [375,768,1280]){
   await p.setViewportSize({width,height:width===375?812:900});
   await p.goto(base+'operations.html#calendar');await show('#calHome .panel .entry');
   await click('#group-home');await show('#staffPanel a[href$="#intake"]');
   if(out)await p.screenshot({path:path.join(out,'menu'+width+'.png'),animations:'disabled'});
   await click('#staffPanel a[href$="#intake"]');await show('.cs-person');await show('#group-home[aria-current=page]');
   assert.match(await p.title(),/상담 관리/);
   await p.goBack();await show('#calHome .panel .entry');
  }
  await p.goto(base+'academy-desk.html#intake');await show('.cs-person');await show('#staffNav');
  const sizes=async key=>{for(const width of [375,768,1280,320,1440,960]){await p.setViewportSize({width,height:width<=400?812:900});await shot(key,width)}await p.setViewportSize({width:375,height:812})};
  await sizes('list');
  await click('[data-scope=scheduled]');await show('[data-scope=scheduled][aria-pressed=true]');
  assert.equal(await p.locator('.cs-row').count(),3);
  await click('.cs-person:has-text("이서현")');await show('.cs-log');await sizes('record');
  assert.equal(await p.locator('.cs-log article').count(),2);
  await p.fill('[name=note]','방문 상담 완료');await click('[data-clear]');await click('#ctSubmit');await show('.cs-person');
  assert.doesNotMatch(await p.innerText('.cs-rows'),/이서현/);
  assert.equal((await f.detail(role,first.id)).history[0].kind,'done');
  await click('[data-scope=open]');await show('[data-scope=open][aria-pressed=true]');
  await click('[data-term=inquiry]');await show('[name=name]');await sizes('new');
  assert.ok(await p.evaluate(()=>document.getElementById('ctSubmit').getBoundingClientRect().bottom<innerHeight-80));
  await p.fill('[name=name]','문가을');await p.fill('[name=phone]','010');await click('#ctSubmit');await show('#ctNotice.ac-error');
  assert.equal(await p.inputValue('[name=name]'),'문가을');
  assert.equal(errors.pop(),'term_consult_save consult_phone');
  await p.fill('[name=phone]','');await click('#ctSubmit');await show('.cs-person:has-text("문가을")');
  await p.fill('#ctSearch input','문가을');await click('#ctSearch button');await p.waitForFunction(()=>document.querySelectorAll('.cs-row').length===1);
  await click('.cs-person');await show('.cs-log');await p.goBack();await show('#ctSearch');
  assert.equal(await p.inputValue('#ctSearch input'),'문가을');
  await click('[data-term=final]');await show('[name=months]');
  await p.selectOption('[name=months]','6');await p.selectOption('[name=method]','card');
  await click('#ctSubmit');await show('[data-term=assign]');
  await click('[data-term=assign]');await p.waitForSelector('#ctMember option:nth-child(2)',{state:'attached'});
  assert.equal(await p.inputValue('#ctFind'),'문가을');assert.equal(await p.inputValue('#ctMember'),'');
  assert.equal(await p.locator('#ctMember option').count(),3);
  assert.match(await p.innerText('#ctMember'),/second@example.test/);
  assert.match(await p.innerText('#ctMember'),/test-only@example.test/);
  await p.selectOption('[name=course_id]',f.course_id);await p.selectOption('#ctMember',payer);await click('#ctSubmit');await show('[data-term=paid]');
  await click('[data-term=inquiry]');await show('[name=name]');
  await p.fill('[name=name]','겨울');await click('.cs-schedule summary');
  await p.fill('[name=next]','2027-05-08T17:30');await p.selectOption('[name=assigned]',staff[1]);
  await p.selectOption('[name=likelihood]','medium');await click('.cs-extra summary');
  await p.fill('[name=school]','테스트대학');await p.fill('[name=source]','친구 추천');
  await click('#ctSubmit');await show('.cs-person:has-text("겨울")');
  await click('[data-scope=scheduled]');await show('[data-scope=scheduled][aria-pressed=true]');
  await click('.cs-person:has-text("겨울")');await show('.cs-log');
  assert.equal(await p.inputValue('[name=school]'),'테스트대학');
  assert.equal(await p.inputValue('[name=next]'),'2027-05-08T17:30');
  assert.equal(await p.inputValue('[name=assigned]'),staff[1]);
  assert.equal(await p.inputValue('[name=likelihood]'),'medium');
  assert.ok(await p.evaluate(()=>![JSON.stringify(sessionStorage),JSON.stringify(localStorage),location.href].some(v=>v.includes('테스트대학'))));
  assert.deepEqual(errors,[]);
  if(out&&fs.existsSync(path.join(out,'MONC-상담관리.html'))){
   const page=await browser.newPage({viewport:{width:1300,height:1000}});
   await page.goto(require('node:url').pathToFileURL(path.join(out,'MONC-상담관리.html')).href);
   for(const w of [375,768,1280]){
    await page.click('[data-w="'+w+'"]');
    await page.waitForFunction(size=>Array.from(document.images).every(im=>im.complete&&im.naturalWidth===size),w,{timeout:2500});
   }
   await page.close();
  }
  console.log('화면 6종 목록·상세·접수와 예약 변경, 입력 오류 복구, 등록·회원 연결 통과');
 }catch(e){console.error(e.message,await p?.locator('body').innerText().then(t=>t.slice(-380)));throw e}
 finally{await browser.close();await f.db.close()}
}
main().catch(e=>{console.error(e.message,e.stack?.split('\n').filter(x=>x.includes('scripts')).slice(0,3));process.exitCode=1});
