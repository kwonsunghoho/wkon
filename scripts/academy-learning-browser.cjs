// 로컬 합성 DB와 파일만 사용한다. 외부 네트워크와 운영 설정 파일을 차단한다.
const {chromium}=require('playwright'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
(async()=>{
 const {learningFixture}=await import('./academy-learning-db.mjs');
 for(const width of [375,1280,768]){
 const f=await learningFixture();
 const {ac,student,people}=f;
 const browser=await chromium.launch({channel:'msedge'});
 try{
 await f.at('2027-05-05 15:00');
 const base='http://127.0.0.1:5559/',errors=[];
  const p=await browser.newPage({viewport:{width,height:width===375?812:900},timezoneId:'Asia/Seoul'});
  p.setDefaultTimeout(4400);
  let role=0;await p.clock.setFixedTime(new Date('2027-05-11T15:00:00+09:00'));
  p.on('pageerror',e=>{console.log(e.message);errors.push(e.message)});
  await p.route('**/*',async route=>{
    const url=new URL(route.request().url()),file=url.pathname.slice(1);
    if(!url.href.startsWith(base)||file.includes('..'))return route.abort();
    if(file==='supabase-config.js')return route.fulfill({contentType:'text/javascript',body:`const session={user:{id:"${role===4?student:people[role]}"}};
    window.MONC={requireSession:async()=>session,getSession:async()=>session,requireConsent:async()=>true,getMyProfile:async()=>({name:'김하늘',role:'${role<4?'admin':'member'}'}),sb:{functions:{invoke:async()=>({data:{text:'강점 · 연습 예시입니다. 보완점 · 상황을 덧붙여 주세요.'}})},rpc:async(name,args)=>name==='monc_hub_api'?{data:{plan:false,items:[]}}:name==='academy_api'?window.localAcademy(args):name==='my_study_today'?{data:[{room_id:1,task_id:1,room_title:'면접 연습',task_title:'1분 자기소개 녹음'}]}:{data:[],error:null}}}`});
    if(!/^(monc-hub\.(js|css)|academy(-desk|-term|-learning)?\.(html|js|css)|admin-ui\.(css|js)|media-storage.js|nav\.(js|css)|tokens.css|inapp.js|images\/[\w./-]+|fonts\/[\w./-]+)$/.test(file)||!fs.existsSync(file))return route.abort();
    await route.fulfill({path:path.resolve(file)});
  });
  await p.exposeFunction('localAcademy',async a=>{try{return {data:await ac(role===4?student:people[role],a.p_action,a.p),error:null};}catch(e){console.log(a.p_action,e.message);return {error:{message:e.message}};}});
  const shot=async key=>{
   if(!['archive','expired'].includes(key))assert.equal(await p.locator('.lr-day h2').evaluate(n=>getComputedStyle(n).color),'rgb(255, 255, 255)');
   await p.evaluate(async()=>{await document.fonts.ready;window.scrollTo(0,0);});
   const [n,rects]=await p.evaluate(()=>[document.documentElement.scrollWidth,Array.from(document.querySelectorAll('#learnHub button,#learnHub textarea,#learnHub select,#ctTools button,#ctPanel input,#ctPanel select,#ctPanel button,#acMyTerm li')).filter(e=>e.offsetWidth).map(e=>e.getBoundingClientRect()).map(r=>[r.left,r.right])]);
   assert.ok(n<=width&&rects.every(r=>r[0]>=0&&r[1]<=width+1),key+' '+width+' '+n);
   if(process.env.MONC_TERM_SHOTS){
    const size=p.viewportSize();
    await p.setViewportSize({width,height:Math.max(size.height,await p.evaluate(()=>document.documentElement.scrollHeight))});
    await p.screenshot({path:path.join(process.env.MONC_TERM_SHOTS,'learn-'+key+width+'.png'),fullPage:true});
    await p.setViewportSize(size);
   }
  };
  const visit=async i=>{role=i;await p.goto(base+(i===4?'academy.html':'academy-desk.html'));await p.waitForSelector('#learnHub:visible');};
  await visit(0);await p.click('#learnHub summary');
  for(let i=1;i<=7;i++)await p.fill('#prompt'+i,f.weeks[i-1].prompt);
  await p.selectOption('#kind2','audio');
  await shot('setup');p.on('dialog',d=>d.accept());
  await p.click('#lrStart button');await p.waitForSelector('#follow');
  assert.equal((await f.desk()).count,28);
  await f.at('2027-05-07 21:00');
  const first=(await f.home()).courses[0].tasks[0].task_id;
  const {work}=await ac(student,'open',{task_id:first,enrollment_id:f.eid});
  const v=await ac(student,'submit',{work_id:work.id,revision:0,body:'제 강점은 끝까지 이야기를 듣는 태도입니다.',request_id:require('crypto').randomUUID()});
  await ac(0,'review_publish',{work_id:work.id,version_id:v.id,revision:1,review_revision:0,body:'이 강점을 실제로 발휘한 순간을 한 문장 더해 주세요.',decision:'approved'});
  await f.at('2027-05-10 21:00');
  const second=(await f.home()).courses[0].tasks[0].task_id;
  const w=(await ac(f.twin,'open',{task_id:second,enrollment_id:f.second})).work;
  await ac(f.twin,'submit',{work_id:w.id,revision:0,body:'오늘 연습한 내용입니다.',request_id:require('crypto').randomUUID()});
  await f.at('2027-05-11 15:00');
  await visit(0);await p.selectOption('#owner0',people[0]);await p.click('[data-assign="0"]');await p.fill('#call0','다음 수업 전까지 보완하기로 했어요.');
  await p.click('[data-log] button');await p.waitForSelector('text=최근 연락',{state:'attached'});
  await shot('desk');
  await p.click('#acTasks [data-task]');await p.click('#startDraft');await p.waitForSelector('.mh-ai small:has-text("사실관계")');
  assert.ok((await p.inputValue('#acFeedback')).includes('연습 예시'));
  assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  await p.evaluate(()=>window.scrollTo(0,0));await p.waitForSelector('text=저장됨',{state:'attached',timeout:2600}).catch(()=>{});
  if(process.env.MONC_TERM_SHOTS)await p.screenshot({path:path.join(process.env.MONC_TERM_SHOTS,'hub-draft'+width+'.png'),fullPage:true});
  await p.goBack();await p.waitForSelector('#follow');
  await p.goForward();await p.waitForSelector('#acFeedback');
  assert.match(await p.inputValue('#acFeedback'),/연습 예시/);
  await p.click('#acBack');await p.waitForSelector('#follow');
  await p.click('[data-student="0"]');await p.fill('#lrNote','강점과 근거를 연결하는 연습');await p.click('#lrNotes button');
  await p.waitForSelector('[data-edit]');await p.goBack();await p.waitForSelector('#follow');
  await p.goForward();await p.waitForSelector('#lrNote');await p.click('#lrBack');await p.waitForSelector('#follow');
  await visit(4);await p.waitForSelector('#acTasks li');await shot('student');
  await p.click('#lrArchive');await p.click('.lr-fold summary');await p.waitForSelector('blockquote');await shot('archive');
  assert.equal(await p.locator('#lrNote').count(),0);assert.ok(!await p.isVisible('#acTasks'));
  await p.click('#lrBack');await p.click('.lr-day [data-task-id]');await p.fill('#acBody','오늘의 면접 답변입니다.');await p.click('#acSubmit');await p.waitForSelector('#acBody',{state:'detached'});
  assert.ok((await f.home()).courses[0].tasks[0].submitted_at);
  await f.at('2027-11-06 12:00');await visit(4);await p.click('#lrArchive');await p.click('.lr-fold summary');await p.waitForSelector('article');
  assert.equal(await p.locator('blockquote').count(),0);await shot('expired');
  assert.deepEqual(errors,[]);
  console.log('PASS',width,'setup / teacher / student / submission / expired');
 } finally{await browser.close();await f.db.close();}
 }
})().catch(e=>{console.error(e.message,e.stack?.split('\n').slice(-3));process.exitCode=1;});
