// 가상 계정과 메모리 DB만 사용한다. 외부 요청은 모두 차단한다.
const {chromium}=require('playwright'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
(async()=>{
 const {bookFixture}=await import('./academy-log-db.mjs');
 const browser=await chromium.launch({channel:'msedge'});
 try{
 for(const width of [375,1280,768]){
  const f=await bookFixture();await f.at('2027-01-02 15:00');
  const {ac,op,student,people}=f,base='http://127.0.0.1:5821/',errors=[];
  const p=await browser.newPage({viewport:{width,height:width===375?812:900},timezoneId:'Asia/Seoul'});
  try{
   p.setDefaultTimeout(5200);
   let role=2;
   await p.clock.setFixedTime(new Date('2027-01-02T15:00:00+09:00'));
   p.on('pageerror',e=>errors.push(e.message));
   p.on('dialog',d=>d.accept());
   await p.exposeFunction('localCall',async (name,a)=>{
    try{
     if(name==='monc_hub_api')return {data:{plan:false,items:[]}};
     if(!['academy_api','operations_api'].includes(name))return {data:[]};
     return {data:await (name==='academy_api'?ac:op)(role===4?student:people[role],a.p_action,a.p)};
    }catch(e){errors.push(a.p_action+' '+e.message);return {error:{message:e.message}}}
   });
   await p.route('**/*',async r=>{
    const url=new URL(r.request().url()),file=url.pathname.slice(1);
    if(!url.href.startsWith(base)||file.includes('..'))return r.abort();
    if(file==='supabase-config.js')return r.fulfill({contentType:'text/javascript',body:`const session={user:{id:"${role===4?student:people[role]}"}};window.MONC={requireSession:async()=>session,getSession:async()=>session,requireConsent:async()=>true,getMyProfile:async()=>({name:'검수 담당자',role:'admin'}),sb:{rpc:window.localCall,auth:{onAuthStateChange(){}}}};`});
    if(!/^(monc-hub\.(js|css)|operations-nav\.(js|css)|academy(-desk|-term|-regular|-learning|-log|-guide)?\.(html|js|css)|admin-ui\.(css|js)|media-storage.js|nav\.(js|css)|tokens.css|inapp.js|images\/[\w./-]+|fonts\/[\w./-]+)$/.test(file)||!fs.existsSync(file))return r.abort();
    await r.fulfill({path:path.resolve(file)});
   });
   const shot=async key=>{
    await p.evaluate(async()=>{await document.fonts.ready;window.scrollTo(0,0)});
    const size=p.viewportSize();
    const overflow=await p.evaluate(()=>[...document.querySelectorAll('#ctBody input,#ctBody select,#ctBody button,#ctBody textarea,#ctBody small,#staffNav a')].filter(x=>x.offsetWidth&& (x.getBoundingClientRect().right>innerWidth+1||x.getBoundingClientRect().left<0)).map(x=>x.outerHTML.slice(0,65)));
    assert.deepEqual(overflow,[],key+': '+overflow.join(', '));
    assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),key);
    if(process.env.MONC_CLASS_SHOTS){
     await p.setViewportSize({width,height:Math.max(size.height,await p.evaluate(()=>document.documentElement.scrollHeight))});
     await p.screenshot({path:path.join(process.env.MONC_CLASS_SHOTS,'regular-'+key+width+'.png'),fullPage:true});
     await p.setViewportSize(size);
    }
   };
   const visit=async suffix=>p.goto(base+'academy-desk.html'+suffix);
   const click=async k=>p.click('[data-term="'+k+'"]');
   const ready=async()=>p.waitForSelector('#ctBody:not([aria-busy]) .rs-steps');
   await visit('?new=1#term');await p.waitForSelector('#ctPlan');await p.waitForSelector('#staffNav');
   assert.equal(await p.inputValue('#ctSlots input[name=subject]'),f.term.slots[0].subject);
   await p.fill('[name=title]','화요일 오후 정규반');await p.fill('[name=starts]','2027-02-02');
   assert.equal(await p.locator('[data-term=books]').count(),0);
   await shot('create');await p.click('#ctPlan button');await click('confirm');await ready();await shot('start');
   assert.equal(await p.locator('[data-term=books]').count(),0);
   await click('roster');await p.waitForSelector('#rsQuery');
   for(const [q,d] of [['김하늘','6'],['이가온','12']]){
    await p.fill('#rsQuery',q);await p.click('#rsSearch button');await p.click('#rsFound button');
    await p.locator('#rsList select').last().selectOption(d);
   }
   await p.check('#rsConfirmed');await shot('add');await p.click('#rsAdd');await ready();
   assert.match(await p.innerText('.rs-steps'),/수강생 2명/);
   await click('books');await p.waitForSelector('[data-open-book]');assert.equal(await p.locator('[data-open-book]').count(),2);
   await p.click('[data-open-book="0"]');await p.waitForSelector('#acBook .bk-banner');await p.click('#bkExit');await click('back');await ready();
   await click('tasks');await p.waitForSelector('#rsPractice');
   for(const [i,w] of f.weeks.entries()){
    await p.fill('#rsText'+i,w.prompt);await p.selectOption('#rsKind'+i,w.kind);
   }
   await shot('tasks');await p.click('#rsPractice button');await ready();await shot('done');
   assert.match(await p.innerText('.rs-steps'),/28건/);await click('feedback');
   await p.waitForSelector('#learnHub .lr-day');assert.match(await p.innerText('#learnHub'),/28건/);
   await visit('#term');await ready();await p.selectOption('#ctPick',f.course_id);
   await click('tasks');await p.waitForSelector('#rsPractice');
   assert.equal(await p.inputValue('#rsText0'),f.weeks[0].prompt);
   assert.equal(await p.inputValue('#rsKind1'),'audio');assert.equal(await p.isChecked('#rsDefault'),false);
   await shot('reuse');
   await p.click('#rsPractice button');await ready();assert.match(await p.innerText('.rs-steps'),/28건/);
   const third=await f.create({...f.term,starts:'2027-02-03',title:'수요일 오후 정규반'});
   await visit('?course='+third.course_id+'#term');await ready();await click('tasks');await p.click('.rs-reuse summary');
   await p.fill('#rsText0','수요일 수업만 수정');await p.click('#rsPractice button');await ready();
   assert.equal((await f.post(2,'template',{course_id:third.course_id})).weeks[0].prompt,f.weeks[0].prompt);
   role=0;await p.reload();await ready();
   assert.equal(await p.locator('[data-term=roster]').count(),0);
   assert.equal(await p.locator('[data-term=feedback]').count(),1);
   await p.click('#staffNav a[href$="#intake"]');await p.waitForSelector('[data-term=inquiry]');
   assert.equal(await p.locator('.ct-hint').count(),0);
   assert.deepEqual(errors,[]);
   console.log(width,'편성 → 2명 추가 → 과제 적용·피드백 → 다음 반 재사용, 담당자별 메뉴 통과');
  }catch(e){console.log(errors,await p.locator('#ctNotice').textContent({timeout:500}).catch(()=>''),await p.locator('#acMessage').textContent({timeout:500}).catch(()=>''));throw e}
  finally{await p.close();await f.db.close()}
 }
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
