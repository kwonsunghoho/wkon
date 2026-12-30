// 가상 계정과 메모리 DB만 사용한다. 외부 요청은 모두 차단한다.
const {chromium}=require('playwright'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
(async()=>{
 const {bookFixture,installClassRoster,installBookMemos}=await import('./academy-log-db.mjs');
 const browser=await chromium.launch({channel:'msedge'});
 try{
 for(const width of [375,1280,768]){
  const f=await bookFixture();await installClassRoster(f);
  await installBookMemos(f);
  await f.db.exec(fs.readFileSync('supabase/migrations/20261222143000_monc_staff_desks.sql','utf8'));
  await f.db.exec("create or replace function public.monc_is_student() returns boolean language sql as $$select auth.uid()='"+f.student+"'::uuid$$");
  const {ac,op,student,people}=f,base='http://127.0.0.1:5821/',errors=[];
  const p=await browser.newPage({viewport:{width,height:width===375?812:900},timezoneId:'Asia/Seoul'});
  try{
   p.setDefaultTimeout(5200);
   let role=0,lost=false,fail=false;
   await p.clock.setFixedTime(new Date('2027-05-06T15:00:00+09:00'));
   p.on('pageerror',e=>errors.push(e.message));
   p.on('dialog',d=>d.accept());
   await p.exposeFunction('localCall',async (name,a)=>{
    try{
     if(fail&&a?.p_action==='create_task'){fail=false;return {error:{message:'offline'}};}
     if(lost&&a?.p_action==='memo_create'){
      lost=false;await ac(0,'memo_create',a.p);return {error:{message:'offline'}};
     }
     if(name==='operations_api'&&a.p_action==='schedule_list'){
      const data=await op(0,'schedule_list',a.p);
      data.items=[['14:00','스피치와 보이스','수업'],['17:30','정규반 등록 상담','상담'],['19:00','주간 수업 회의','회의']].map(([start_time,title,category],i)=>({id:String(i),date:'2027-05-06',series_id:i?null:f.course_id,start_time,title,category,staff_ids:[f.staff[i]]}));
      return {data};
     }
     if(name==='operations_api'&&a.p_action==='work_list'){
      const data=await op(0,'work_list',a.p);
      data.items=['정규반 면접 자료 업데이트','인스타그램 모집 공지 확인'].map((title,i)=>({title,id:String(i),status:'doing',assignee_id:f.staff[0],due_date:'2027-05-06',due_time:i?'20:00':'18:00',type:'task',confirmed_at:'2027-05-06'}));
      return {data};
     }
     if(name==='academy_api'&&a.p_action==='term_board'){
      const data=await ac(0,'term_board',a.p);
      data.terms.forEach(t=>{if(t.course_id===f.course_id)t.book_linked=true});
      return {data};
     }
     if(name==='monc_hub_api')return {data:{plan:false,items:[]}};
     if(!['academy_api','operations_api'].includes(name))return {data:[]};
     return {data:await (name==='academy_api'?ac:op)(role===4?student:people[role],a.p_action,a.p)};
    }catch(e){if(a.p_action==='memo_write'&&e.message==='conflict')return {error:{message:e.message}};errors.push(a.p_action+' '+e.message);return {error:{message:e.message}}}
   });
   await p.route('**/*',async r=>{
    const url=new URL(r.request().url()),file=url.pathname.slice(1);
    if(!url.href.startsWith(base)||file.includes('..'))return r.abort();
    // 실제 인증 코드와 외부 요청은 불러오지 않는다.
    if(file==='supabase-config.js')return r.fulfill({contentType:'text/javascript',body:`const session={user:{id:"${role===4?student:people[role]}"}};window.MONC={requireSession:async()=>session,getSession:async()=>session,requireConsent:async()=>true,getMyProfile:async()=>({name:'검수 담당자',role:'admin'}),sb:{rpc:window.localCall,auth:{onAuthStateChange(){}}}};`});
    if(!/^(monc-hub\.(js|css)|operations(-header|-nav|-utils|-slots|-team|-center|-calendar)?\.(html|js|css)|academy(-desk|-term|-regular|-learning|-log|-guide)?\.(html|js|css)|admin-ui\.(css|js)|media-storage.js|nav\.(js|css)|tokens.css|inapp.js|images\/[\w./-]+|fonts\/[\w./-]+)$/.test(file)||!fs.existsSync(file))return r.abort();
    await r.fulfill({path:path.resolve(file)});
   });
   role=0;
   const desk=base+'academy-desk.html';
   const shot=async key=>{
    await p.evaluate(async()=>{await document.fonts.ready;window.scrollTo({top:0,behavior:'instant'})});
    assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'가로 넘침 '+key);
    if(process.env.MONC_CLASS_SHOTS)await p.screenshot({path:path.join(process.env.MONC_CLASS_SHOTS,key+width+'.png')});
   };
   const show=async selector=>p.waitForSelector(selector,{timeout:8500});
   const field='#ctPlan [name=title]';
   await p.goto(desk+'?new=1#term');await show(field);
   await p.fill(field,'화요일 오후반');await p.fill('#ctPlan [name=starts]','2027-06-03');
   await p.reload();await show('#ctPlan,#ctPick');
   if(!await p.isVisible('#ctPlan'))await p.click('[data-term=new]');
   assert.equal(await p.inputValue(field),'화요일 오후반');assert.equal(await p.inputValue('#ctPlan [name=starts]'),'2027-06-03');
   await p.goto(desk+'?audit=1#intake');
   const enter=()=>p.click('[data-term=inquiry]');
   await enter();await p.fill('#ctForm [name=code]','TEST-321');await p.goBack();await enter();
   assert.equal(await p.inputValue('#ctForm [name=code]'),'TEST-321');await shot('inquiry');
   console.log(width,'편성·상담 초안 복원 통과');
   await p.goto(base+'operations.html#today');await show('#opAddWork');
   await p.click('#opAddWork');await p.fill('#opWorkForm [name=title]','수업 자료 확인');
   await p.fill('#opWorkForm [name=body]','주차별 연습 자료를 확인해 주세요.');
   await p.locator('#opWorkForm [name=assignee]').first().check();
   await p.goBack();await p.waitForSelector('#opsDialog',{state:'hidden'});await p.click('#opAddWork');
   assert.equal(await p.inputValue('#opWorkForm [name=body]'),'주차별 연습 자료를 확인해 주세요.');
   assert.equal(await p.locator('#opWorkForm [name=assignee]').first().isChecked(),true);
   await shot('draft');
   await p.click('#opsClose');await p.waitForSelector('#opsDialog',{state:'hidden'});
   await show('.day-grid a[data-jump-class]');
   await shot('today');
   await p.click('.day-top a[href="#calendar"]');await show('#calHome .grid');await p.click('[data-schedule-view=staff]');await show('.team-mode');
   await p.click('#group-home');await p.click('#staffPanel a[href$="#calendar"]');await show('#calHome .grid');
   await p.click('[data-cal=all]');await p.click('#calResults [data-fold="일정·업무"]');await p.click('#calResults a[href="#today"]');await show('.day-grid');
   console.log(width,'직원 업무 이어쓰기·통합 일정 통과');
   await p.click('.day-grid a[data-jump-class]');await show('.rs-roster [data-open-book]');
   assert.equal(await p.getAttribute('#ctPick [aria-pressed=true]','data-course-id'),f.course_id);
   assert.match(await p.innerText('.rs-actions'),/로그북만 사용/);
   await shot('classes');
   await p.click('.rs-roster button:has-text("김하늘")');
   await p.click('#bkAdd');await show('#bkMemo');await p.click('#bkExit');await p.waitForSelector('#acBook',{state:'detached'});
   assert.equal((await ac(0,'memo_read',{enrollment:f.eid})).tabs.length,0);
   await p.click('.rs-roster button:has-text("김하늘")');
   lost=true;await p.click('#bkAdd');await p.fill('#bkTitle','답변 연습');await p.fill('#bkBody','첫 문장에 실제로 했던 행동을 적어 보세요.');
   await show('#bkMemoAlert button');await p.click('#bkMemoAlert button');await show('#bkTabList button');
   assert.equal((await ac(0,'memo_read',{enrollment:f.eid})).tabs.length,1);
   await p.click('#bkArchive');await show('#bkBin summary');await p.click('#bkBin summary');await shot('archive');
   await p.click('#bkBin button');await show('#bkMemo');assert.match(await p.inputValue('#bkBody'),/첫 문장/);
   await p.locator('#bkBody').blur();await shot('memo');await p.click('#bkExit');await p.waitForSelector('#acBook',{state:'detached'});
   console.log(width,'빈 메모 방지·응답 유실 재시도·보관 복구 통과');
   await p.click('[data-term=task-add]');await show('#acTaskTitle');
   const opts=await p.locator('#acCourse option').evaluateAll(els=>els.map(e=>e.value));
   const old=await p.inputValue('#acCourse'),other=opts.find(i=>i!==old);
   assert.equal(old,f.course_id);assert.ok(other);
   await p.fill('#acTaskTitle','1분 자기소개');await p.fill('#acTaskPrompt','첫 문장의 속도와 호흡에 주의해 녹음해 주세요.');
   await p.selectOption('#acTaskKind','audio');await p.fill('#acTaskDue','2027-05-11T21:00');
   await p.selectOption('#acCourse',other);assert.equal(await p.inputValue('#acTaskTitle'),'');
   assert.equal(await p.inputValue('#acTaskDue'),'');await p.fill('#acTaskTitle','다른 반');
   await p.selectOption('#acCourse',old);assert.equal(await p.inputValue('#acTaskTitle'),'1분 자기소개');
   assert.equal(await p.inputValue('#acTaskKind'),'audio');
   await p.locator('#acTaskForm').evaluate(el=>el.closest('details').scrollIntoView({block:'center',behavior:'instant'}));
   if(process.env.MONC_CLASS_SHOTS)await p.screenshot({path:path.join(process.env.MONC_CLASS_SHOTS,'task'+width+'.png')});
   fail=true;await p.click('#acTaskForm [type=submit]');await show('#acTaskMessage:not(:empty)');
   assert.equal(await p.inputValue('#acTaskTitle'),'1분 자기소개');
   await p.click('#acTaskForm [type=submit]');await p.waitForFunction(()=>document.getElementById('acTaskMessage').textContent.includes('등록했어요'));
   assert.match(await p.innerText('#acTaskMessage'),/등록했어요/);
   const count=async id=>(await f.run("select count(*)::int n from academy_private.tasks where course_id=$1 and title='1분 자기소개'",id)).n;
   assert.equal(await count(old),1);assert.equal(await count(other),0);
   await p.goBack();await show('.rs-actions');assert.match(await p.innerText('.rs-actions'),/제출 과제 1건/);
   await shot('assigned');
   console.log(width,'반별 과제 분리·등록 및 건수 통과');assert.deepEqual(errors,[]);
  }catch(e){console.log(errors,(await p.locator('body').innerText()).slice(-285));throw e;}finally{await p.close();await f.db.close()}
 }
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
