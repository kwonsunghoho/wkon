// 로컬 합성 DB와 파일만 사용한다. 외부 네트워크와 운영 설정 파일을 차단한다.
const {chromium}=require('playwright'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
(async()=>{
 const {termFixture}=await import('./academy-term-db.mjs');
 for(const width of [375,1280,768]){
 const expanded=process.argv.includes('--expanded');
 const f=expanded?await (await import('./flight-db.mjs')).flightFixture():await termFixture();
 if(expanded)await f.db.exec(fs.readFileSync('supabase/migrations/20261218055500_monc_course_expansion.sql','utf8'));
 const {ac,post,term,prepare,create,student,people}=f;
 const browser=await chromium.launch({channel:'msedge'});
 try{
 await prepare();
 const title=expanded?'면접 집중 · 화요일':'객실 정규반 · 목요일 오후';
 const course=expanded?await create({...term,title,track:'one3',slots:term.slots.slice(0,3),starts:'2027-03-02',valid_until:'2027-04-30'}):await create({...term,starts:'2027-05-06',title});
 const {id}=await post(3,'inquiry',{code:'K-1032',channel:'kakao'});
 if(!expanded)await post(0,'final',{id,revision:0,months:6,method:'card'});
 await post(3,'inquiry',{code:'N-1033',channel:'naver'});
 const base='http://127.0.0.1:5559/',errors=[];
  const p=await browser.newPage({viewport:{width,height:width===375?812:900},timezoneId:'Asia/Seoul'});
  p.setDefaultTimeout(4400);
  let role=2;
  p.on('pageerror',e=>{console.log(e.message);errors.push(e.message)});
  await p.route('**/*',async route=>{
    const url=new URL(route.request().url()),file=url.pathname.slice(1);
    if(!url.href.startsWith(base)||file.includes('..'))return route.abort();
    if(file==='supabase-config.js')return route.fulfill({contentType:'text/javascript',body:`const session={user:{id:"${role===4?student:people[role]}"}};
    window.MONC={requireSession:async()=>session,getSession:async()=>session,requireConsent:async()=>true,getMyProfile:async()=>({name:'김하늘',role:'${role<4?'admin':'member'}'}),sb:{rpc:async(name,args)=>name==='academy_api'?window.localAcademy(args):name==='operations_api'?window.localOperations(args):{data:null,error:null}}}`});
    if(!/^(operations-(?:nav|header)\.(js|css)|academy(-desk|-term)?\.(html|js|css)|admin-ui\.(css|js)|media-storage.js|nav\.(js|css)|tokens.css|inapp.js|images\/[\w./-]+|fonts\/[\w./-]+)$/.test(file)||!fs.existsSync(file))return route.abort();
    await route.fulfill({path:path.resolve(file)});
  });
  await p.exposeFunction('localOperations',async a=>({data:await f.op(role,a.p_action,a.p),error:null}));
  await p.exposeFunction('localAcademy',async a=>{try{return {data:await ac(role===4?student:people[role],a.p_action,a.p),error:null};}catch(e){console.log(a.p_action,e.message);return {error:{message:e.message}};}});
  const visit=async(i,k)=>{role=i;await p.goto(base+(i===4?'academy.html':'academy-desk.html?staff='+i+'#'+k));if(i===4){await p.waitForSelector('#acEnrollment option',{state:'attached'});await p.selectOption('#acEnrollment',{label:title});await p.click('#acMyTerm summary');}
  await p.waitForSelector(i===4?'#acMyTerm .ct-days':k==='term'?'#ctPick':'#ctSearch');};
  const shot=async key=>{
   await p.evaluate(async()=>{await document.fonts.ready;window.scrollTo(0,0);});
   const [n,rects]=await p.evaluate(()=>[document.documentElement.scrollWidth,Array.from(document.querySelectorAll('#ctTools button,#ctPanel input,#ctPanel select,#ctPanel button,#acMyTerm li')).filter(e=>e.offsetWidth).map(e=>e.getBoundingClientRect()).map(r=>[r.left,r.right])]);
   assert.ok(n<=width&&rects.every(r=>r[0]>=0&&r[1]<=width+1),key+' '+width+' '+n);
   if(process.env.MONC_TERM_SHOTS){
    const size=p.viewportSize();
    await p.setViewportSize({width,height:Math.max(size.height,await p.evaluate(()=>document.documentElement.scrollHeight))});
    await p.screenshot({path:path.join(process.env.MONC_TERM_SHOTS,(expanded?'expand-':'class-')+key+width+'.png'),fullPage:true});
    await p.setViewportSize(size);
   }
  };
  const click=async k=>p.locator('[data-term="'+k+'"]').first().click();
  await p.goto(base+'academy-desk.html?new=1#term');await p.waitForSelector('#ctPlan');await p.waitForSelector('#staffNav');assert.equal(await p.locator('#ctTools [data-view=intake]').isVisible(),false);await shot('start');
  await visit(2,'term');await shot('plan');
  await click('new');if(expanded){
   await p.selectOption('#ctPlan [name=track]','one3');
   await p.fill('#ctPlan [name=valid_until]','2027-05-31');
   assert.equal(await p.locator('#ctSlots select').count(),3);
  }
  await p.fill('#ctPlan [name=title]',expanded?'면접 집중 · 금요일':'객실 정규반 · 금요일 오후');
  await p.fill('#ctPlan [name=starts]','2027-04-02');
  await p.click('#ctPlan button');await p.waitForSelector('#ctPreview .ct-days');await shot('form');
  {
   await click('confirm');await p.waitForSelector('#ctPick');assert.equal(await p.locator('#ctPick button').count(),expanded?3:2);
   await click('pause');await click('skip');await p.waitForSelector('#ctBody .ct-pause');await click('confirm');await p.waitForSelector('#ctPick');
  }
  if(await p.isVisible('#group-classes')){
   await p.click('#group-classes');
   if(!await p.isVisible('#staffPanel a[href$="#intake"]'))await p.click('#staffPanel [data-fold="상담 · 결제"]');
  }
  await p.click('#staffNav a[href$="#intake"]');await p.waitForSelector('#ctSearch');assert.equal(await p.locator('#ctTools').isVisible(),false);await shot('cases');
  if(expanded){
   await p.locator('.ct-cases li:has-text("K-1032") [data-term=final]').click();
   await p.selectOption('#ctForm [name=months]','one3');
   await p.selectOption('#ctForm [name=method]','card');
   await p.click('#ctSubmit');await p.waitForSelector('[data-term=assign]');
  }
  await p.locator('#ctSearch select').selectOption('all');await p.click('#ctSearch button');
  await p.waitForSelector('#ctBody:not([aria-busy])');
  {
   await click('assign');
   if(expanded)assert.equal(await p.locator('#ctForm [name=course_id] option').count(),3);
   await p.selectOption('#ctForm [name=course_id]',course.course_id);
   await p.fill('#ctFind','김하늘');await click('lookup');await p.waitForSelector('#ctMember option:nth-child(2)',{state:'attached'});
   await p.selectOption('#ctMember',student);await shot('link');await p.click('#ctSubmit');
   await p.waitForSelector('[data-term=paid]');await click('paid');await p.fill('[name=receipt]','TEST-TERM-100');await p.fill('[name=amount]','990000');
   await shot('payment');await p.click('#ctSubmit');await p.waitForSelector('.ct-case:has-text("등록 완료")');
  }
  if(expanded)await f.at('2027-03-02 13:59');await visit(4,'');await shot('student');
  assert.equal(await p.locator('#acMyTerm .ct-days li:not(.ct-pause)').count(),expanded?3:8);
  await visit(3,'intake');assert.equal(await p.locator('[data-term=assign],[data-term=paid]').count(),0);
  await click('inquiry');await p.fill('[name=code]','TEST-'+width);await p.click('#ctSubmit');
  await p.waitForSelector('.ct-case:has-text("TEST-'+width+'")');
  assert.deepEqual(errors,[]);console.log(width,'시간표·상담·학생 확인 통과');await p.close();
 }finally{await browser.close();await f.db.close();}
 }
})().catch(e=>{console.error(e.message,e.stack?.slice(-420));process.exitCode=1;});
