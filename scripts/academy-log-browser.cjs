// 가상 계정과 메모리 DB만 사용한다. 외부 요청은 모두 차단한다.
const {chromium}=require('playwright'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
(async()=>{
 const {bookFixture}=await import('./academy-log-db.mjs');
 const browser=await chromium.launch({channel:'msedge'});
 try{
 for(const width of [375,1280,768]){
  const f=await bookFixture();
  const {ac,op,student,people}=f,base='http://127.0.0.1:5821/',errors=[];
  const p=await browser.newPage({viewport:{width,height:width===375?812:900},timezoneId:'Asia/Seoul'});
  try{
   p.setDefaultTimeout(5200);
   let role=4,failOnce=false;
   await p.clock.setFixedTime(new Date('2027-05-06T15:00:00+09:00'));
   p.on('pageerror',e=>errors.push(e.message));
   p.on('dialog',d=>d.accept());
   await p.exposeFunction('localCall',async (name,a)=>{
    try{
     if(failOnce&&a?.p_action==='log_write'){failOnce=false;return {error:{message:'offline'}};}
     if(name==='monc_hub_api')return {data:{plan:false,items:[]}};
     if(!['academy_api','operations_api'].includes(name))return {data:[]};
     return {data:await (name==='academy_api'?ac:op)(role===4?student:people[role],a.p_action,a.p)};
    }catch(e){errors.push(a.p_action+' '+e.message);return {error:{message:e.message}}}
   });
   await p.route('**/*',async r=>{
    const url=new URL(r.request().url()),file=url.pathname.slice(1);
    if(!url.href.startsWith(base)||file.includes('..'))return r.abort();
    if(file==='supabase-config.js')return r.fulfill({contentType:'text/javascript',body:`const session={user:{id:"${role===4?student:people[role]}"}};window.MONC={requireSession:async()=>session,getSession:async()=>session,requireConsent:async()=>true,getMyProfile:async()=>({name:'검수 담당자',role:'admin'}),sb:{rpc:window.localCall,auth:{onAuthStateChange(){}}}};`});
    if(!/^(monc-hub\.(js|css)|operations-nav\.(js|css)|academy(-desk|-term|-regular|-learning|-log)?\.(html|js|css)|admin-ui\.(css|js)|media-storage.js|nav\.(js|css)|tokens.css|inapp.js|images\/[\w./-]+|fonts\/[\w./-]+)$/.test(file)||!fs.existsSync(file))return r.abort();
    await r.fulfill({path:path.resolve(file)});
   });
   const root='#acBook ',open=async()=>{
    await p.click('[data-book="'+f.eid+'"]');await p.waitForSelector(root+'.bk-banner');
   };
   const go=async i=>{
    await p.click((width===375?'.bk-controls':'#bkNav')+' [data-bk-to="'+i+'"]');
    await p.waitForSelector((width===375?'.bk-controls':'#bkNav')+' [data-bk-to="'+i+'"][aria-current]');
   };
   const shot=async key=>{
    await p.evaluate(async()=>{await document.fonts.ready;document.querySelector('#acBook').scrollTop=0;});
    const issue=await p.evaluate(()=>[...document.querySelectorAll('#acBook :is(button,textarea,.bk-banner,.bk-read)')].filter(x=>x.offsetWidth&&(x.getBoundingClientRect().right>innerWidth+1||x.getBoundingClientRect().left<0||x.scrollWidth>x.clientWidth+1)).map(x=>x.outerHTML.slice(0,50)));
    assert.deepEqual(issue,[],key+' '+issue);
    if(process.env.MONC_CLASS_SHOTS)await p.screenshot({path:path.join(process.env.MONC_CLASS_SHOTS,'log-'+key+width+'.png')});
   };
   await p.goto(base+'academy.html');await open();await shot('first');
   failOnce=true;await p.fill('textarea[name=f0]','첫 연습 기록');
   await p.waitForSelector('#bkRetry');assert.equal(await p.inputValue('textarea[name=f0]'),'첫 연습 기록');await p.click('#bkRetry');
   await p.waitForFunction(()=>document.querySelector('#bkStatus').textContent==='저장됨');
   if(width===375){await p.click('#bkMenu');await shot('index');await p.click('#bkNav [data-bk-to="0"]');}
   else await go(0);
   await shot('before');
   for(let i=1;i<=8;i++){await go(i);await shot('week'+i);}
   assert.equal(await p.locator(root+'textarea').count(),0);
   await go(4);await p.fill('textarea[name=f2]','다음 수업의 연습 목표');
   await p.click('#bkExit');await p.waitForSelector('#acBook',{state:'detached'});
   role=0;await p.goto(base+'academy-desk.html?course='+f.course_id);
   await p.waitForSelector('#acCourse',{state:'attached'});
   if(await p.locator('#ctPanel').isVisible())await p.click('#ctTools [data-view=""]');
   await open();assert.match(await p.innerText('.bk-student'),/첫 연습 기록/);
   await go(4);await p.fill('textarea[name=f0]','시선을 안정적으로 유지했습니다.');
   await p.fill('textarea[name=f1]','경험과 역할을 구분해 보세요.');
   await p.click('#bkSend');await p.waitForFunction(()=>document.querySelector('#bkStatus').textContent==='전달 완료');
   await go(8);await shot('teacher');
   await p.fill('textarea[name=f8]','시선과 표정을 자연스럽게 유지했습니다.');
   await p.click('#bkSend');await p.waitForFunction(()=>document.querySelector('#bkStatus').textContent==='전달 완료');
   await p.click('#bkNext');await p.waitForFunction(()=>!document.querySelector('.bk-prior'));
   assert.equal(await p.inputValue('textarea[name=f8]'),'');
   await p.click('#bkExit');role=4;await p.goto(base+'academy.html');await open();
   assert.equal(await p.inputValue('textarea[name=f0]'),'첫 연습 기록');
   await go(8);assert.ok(await p.locator(root+'[aria-current]:visible').first().evaluate(b=>getComputedStyle(b).backgroundColor==='rgb(27, 58, 107)'));assert.match(await p.innerText('#acBook'),/시선과 표정/);await shot('final');
   await p.click('#bkExit');await p.click('#lrArchive');await open();
   assert.deepEqual(errors,[]);console.log(width,'학생 9개 항목, 자동 저장·재접속, 담당 강사 평가·다음 학생, 중간·최종 비교, 아카이브 통과');
  }catch(e){console.log(errors,(await p.locator('body').innerText()).slice(0,350));throw e}
  finally{await p.close();await f.db.close()}
 }
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
