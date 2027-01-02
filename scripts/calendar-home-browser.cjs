// 가상 계정과 메모리 DB만 사용한다. 외부 요청은 모두 차단한다.
const {chromium}=require(process.argv[2]||'playwright'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
(async()=>{
 const {bookFixture,installClassRoster,installBookMemos}=await import('./academy-log-db.mjs');
 const browser=await chromium.launch({channel:'msedge'});
 try{
  const width=1280;
  const f=await bookFixture();await installClassRoster(f);
  await installBookMemos(f);
  await f.db.exec("create or replace function public.monc_is_student() returns boolean language sql as $$select auth.uid()='"+f.student+"'::uuid$$");
  const {ac,op,student,people}=f,base='http://127.0.0.1:5823/',errors=[];
  // 연속 새로고침과 뒤로가기에서 브라우저의 페이지 전환 애니메이션이 서로 취소되지 않도록 한다.
  const p=await browser.newPage({viewport:{width,height:900},timezoneId:'Asia/Seoul',reducedMotion:'reduce'});
  try{
   p.setDefaultTimeout(5200);
   let role=0,failOnce=false;
   await p.clock.install({time:new Date('2027-05-06T15:00:00+09:00')});
   p.on('pageerror',e=>errors.push(e.stack||e.message));
   p.on('dialog',d=>d.accept());

   await f.db.exec(fs.readFileSync('supabase/migrations/20261222143000_monc_staff_desks.sql','utf8'));
await f.db.exec("create table if not exists public.site_config(key text primary key, value jsonb); create schema if not exists storage;create table if not exists storage.objects(bucket_id text,name text);");
await f.db.exec(fs.readFileSync('supabase/migrations/20261222143100_monc_staff_profiles.sql','utf8').replaceAll("now()","public.class_now()"));
   const {staff}=f;
   await f.db.exec(fs.readFileSync('supabase/migrations/20261222143200_monc_owner_staff_only.sql','utf8').replaceAll("now()","public.class_now()"));
 await f.db.exec(fs.readFileSync('supabase/migrations/20261224073322_monc_calendar_access.sql','utf8'));
 await f.db.exec(fs.readFileSync('supabase/migrations/20270102100056_monc_shared_day_reason.sql','utf8'));
 const uid=()=>require('node:crypto').randomUUID();
 const req=(i,a,p)=>op(i,a,{...p,request_id:uid()});
 const names=['한지우','신다은','윤서진','이가람'];
 const caps=['teach','consult','assign_all','plan_class','sales_all','content'];
 const pay=['card','refund','transfer'];
 for(const i of [0,1,2,3]){
  const row=(await op(0,'staff_profiles')).items.find(t=>t.id===staff[i]);
  const {grade,caps:old,targets,master}=row;
  await req(0,'staff_profile_save',{...row,name:names[i],grade:i===3?'teacher':'manager',caps:i===0?[...caps,...pay,'register']:i===1?[...caps,'register']:i===2?[...caps,...pay]:['teach','consult'],targets:[],expected:{grade,caps:old,targets,master}});
 }
 const d='2027-05-06';
 for(const [day,title,category,start_time,idx] of [[6,'인터뷰 촬영','기타','14:30',3],[6,'보이스 수업','수업','14:00',3],[6,'정규반 등록 상담','상담','17:00',1],[6,'주간 회의','기타','19:00',-1],[4,'면접 수업','수업','14:00',0],[7,'기업 분석','수업','15:00',2],[8,'스피치','수업','16:00',3]]){
   await req(0,'schedule_save',{dates:['2027-05-0'+day],category,title,start_time,end_time:(+start_time.slice(0,2)+1)+':00',staff_ids:idx===-1?[]:[staff[idx]],expected:[]});
 }
 for(const start of [5,12,19,26]){
  for (const [offset,title,category,idx] of [[-1,'모의 면접','수업',1],[0,'수강 상담','상담',2],[1,'정규반 보이스','수업',3],[2,'기업 분석','수업',1],[3,'주간 회의','기타',0]]){
   const day=start+offset;
   if(day===6||day===5||day===8||day===7)continue;
   await req(0,'schedule_save',{dates:['2027-05-'+String(day).padStart(2,'0')],category,title,start_time:'18:00',end_time:'19:00',staff_ids:[staff[idx]],expected:[]});
  }
 }
 for(const i of [0,1,2,3]){
  await req(i===3?0:i,'work_save',{type:'task',title:i===3?'보이스 과제 피드백':'다음 주 시간표 확인',body:'테스트',assignees:[staff[i]],due_date:d,due_time:'18:00'});
 }
 // 운영자가 배정한 업무를 시간표에 따로 등록하지 않아도 담당자에게만 표시해야 한다.
 const assign=(title,due_date,due_time,assignee=3)=>req(0,'work_save',{
  type:'task',title,body:'달력 연동 확인',assignees:[staff[assignee]],due_date,due_time
 });
 await assign('모의 면접 질문 정리',d,'20:30');
 await assign('수업안 검토','2027-05-11','16:00');
 await assign('기출 정리','2027-05-19','19:00');
 await assign('영상 검토','2027-05-25','19:30');
 await assign('동료 업무','2027-05-10','14:00',1);
 await p.exposeFunction('localCall',async (name,a)=>{
    try{
     if(failOnce&&a.p_action==='schedule_list'){failOnce=false;return {error:{message:'test_error'}};}
     if(name==='academy_api'&&a.p_action==='bootstrap')return {data:await ac(role,'bootstrap',a.p)};
     if(name!=='operations_api')return {data:[]};
     return {data:await op(role,a.p_action,a.p)};
    }catch(e){errors.push(a.p_action+' '+e.message+' '+e.where);return {error:{message:e.message}}}
   });
   await p.route('**/*',async r=>{
    const url=new URL(r.request().url()),file=url.pathname.slice(1);
    if(!url.href.startsWith(base)||file.includes('..'))return r.abort();
    if(file==='supabase-config.js')return r.fulfill({contentType:'text/javascript',body:`const session={user:{id:"${people[role]}"}};window.MONC={requireAdmin:async()=>({role:'admin',name:'${names[role]}',is_owner:${role===0}}),requireSession:async()=>session,getSession:async()=>session,requireConsent:async()=>true,getMyProfile:async()=>({name:'${names[role]}',role:'admin',is_owner:${role===0}}),sb:{rpc:window.localCall,from:()=>new Proxy(function(){},{get(t,k,r){if(k==='then')return ok=>ok({data:[],error:null});if(k==='maybeSingle')return async()=>({data:null,error:null});return r},apply(t,ctx){return ctx}}),auth:{onAuthStateChange(){}}}};`});
    if(!/^(admin\.html|(?:sojae-common|lecture-common|phone-check|review-rich|community-admin|community-study-delete|refund-details|round-gate|online-course-refunds|online-course-admin|challenge-curriculum-admin|challenge-mission-admin|scroll-keep|ba-audio|media-storage|wonder-submission)\.js|operations[-\w]*\.(html|js|css)|admin-(?:ui|short|members|completion|school)\.(css|js)|nav\.(js|css)|monc-hub\.(js|css)|home-[\w-]+\.(js|css)|wonder-common\.js|tokens.css|inapp.js|images\/[\w./-]+|fonts\/[\w./-]+)$/.test(file)||!fs.existsSync(file))return r.abort();
    await r.fulfill({path:path.resolve(file)});
   });

 const shot=async key=>{
  await p.evaluate(async()=>{await document.fonts.ready;window.scrollTo(0,0)});await p.waitForTimeout(280);
  if(process.env.MONC_CLASS_SHOTS)await p.screenshot({path:path.join(process.env.MONC_CLASS_SHOTS,key+'.png')});
 };
 if(process.env.MONC_QUICK_SCHEDULE){
  await require('./schedule-entry-check.cjs')({f,p,base,shot,errors,req});
  return;
 }
 if(process.env.MONC_WONDER_CALENDAR){
  await require('./wonder-calendar-check.cjs')({f,p,base,shot,errors});
  return;
 }
for(const [idx,label] of [[0,'master'],[3,'teacher'],[1,'manager']]){
   role=idx;
   await p.goto(base+'admin.html');await p.waitForURL('**/operations.html#calendar');await p.waitForSelector('#calHome .grid');
   if(idx===0){
    const pins=async ids=>p.evaluate(([id,values])=>{
     const key='monc:staff:shortcut:'+id;
     window.dispatchEvent(new StorageEvent('storage',{key,newValue:JSON.stringify(values),storageArea:localStorage}));
    },[people[idx],ids]);
    await pins(['#schedule','#calendar']);
    assert.deepEqual(await p.locator('#staffNav .staff-quick a').allTextContents(),['스케줄']);
    await pins([]);
    // 같은 순간 새로고침과 보기 전환을 해도 탭 선택이 사라지면 안 된다.
    await p.evaluate(()=>{
     document.querySelector('#calHome [data-cal=today]').click();
     document.querySelector('[data-schedule-view=week]').click();
    });
    await p.waitForSelector('#calHome .grid.week');
    assert.equal(await p.locator('#calHome .day').count(),7);
    await p.click('[data-schedule-view=month]');
    await p.waitForSelector('#calHome .grid:not(.week)');
   }
   const nav=async current=>{
    await p.waitForSelector('#staffNav nav [data-cal="'+current+'"][aria-current="page"]');
    assert.equal(await p.locator('#deskNav aside:visible,#deskNav .dock:visible,#staffTop:visible,#navbar:visible').count(),0);
    const rect=await p.locator('#staffNav nav').boundingBox(),{width,height}=p.viewportSize();
    assert.ok(width>730?rect.y===0:Math.abs(rect.y+rect.height-height)<1);
    return p.locator('#staffNav nav [data-cal]').evaluateAll(items=>items.map(x=>Math.round(x.getBoundingClientRect().left)));
   };
   const cell=day=>p.locator('#calHome [data-cal-date="'+day+'"]');
   const mark=day=>cell(day).locator('.due-mark');
   const due=p.locator('#calHome .todo [data-work]');
   assert.equal(await due.count(),idx===3?2:1);
   assert.equal(await mark('2027-05-10').count(),idx===1?1:0);
   assert.equal(await mark('2027-05-11').count(),idx===3?1:0);
   assert.equal(await cell(d).locator('.marks .chip').count(),1);
   if(idx===3){
    assert.match(await cell(d).getAttribute('aria-label'),/내 업무 마감 2건/);
    assert.match(await due.first().innerText(),/18:00 마감/);
    assert.match(await due.last().innerText(),/20:30 마감/);
    assert.doesNotMatch(await p.innerText('#calHome'),/동료 업무/);
   }
   for(const w of [1280,375,768,320]){
    await p.setViewportSize({width:w,height:w===375?812:900});
    const pos=await nav('home');
    await shot('dash-'+label+w);
    if(idx===0){
     assert.deepEqual(await p.locator('[data-schedule-view]').allTextContents(),['월간','주간','직원별','빈자리']);
     await cell('2027-05-07').click();
     for(const mode of ['week','staff','slots','month']){
      await p.click('[data-schedule-view='+mode+']');
      await p.waitForSelector('[data-schedule-view='+mode+'][aria-pressed=true]');
      assert.equal(await p.evaluate(()=>history.state.calendarDate),'2027-05-07');
      if(mode==='slots'){
       assert.equal(await p.inputValue('#opDate'),'2027-05-07');
       await p.selectOption('#opWeeks','12');assert.equal(await p.inputValue('#opWeeks'),'12');
      }
      assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'가로 넘침 '+mode+' '+w);
      await shot('unified-'+mode+w);
      await p.click('#opAddEvent');
      assert.equal(await p.inputValue('#opEventForm [name=start]'),'2027-05-07');
      await p.click('#opsClose');await p.waitForSelector('#opsDialog',{state:'hidden'});
     }
     await cell(d).click();
    }
    assert.equal(await p.locator('#staffNav [data-cal=members]').isVisible(),idx!==3);
    assert.equal(await p.locator('#group-office').count(),idx===3?0:1);
    if(idx!==0){
     await p.click('#group-home');
     assert.deepEqual(await p.locator('#staffPanel a:visible').allTextContents(),['스케줄','업무 · 공지','오늘 업무',...(idx===3?['내 실적']:[])]);
     await shot('group-home-'+label+w);
     if(idx===1){
      await p.click('#group-office');
      assert.deepEqual(await p.locator('#staffPanel a:visible').allTextContents(),['운영 홈','매출 관리','인재 채용']);
      await shot('group-office-'+label+w);
     }
     await p.keyboard.press('Escape');
    }
    if(idx===0){
     for(const k of ['home','programs','classes','members','office','manage']){
      await p.click('#group-'+k);
      assert.equal(await p.locator('#staffNav nav [aria-expanded=true]').count(),1);
      await p.waitForSelector('#staffPanel:not([hidden])');
      if(k==='classes'){
       const student=p.locator('#staffPanel a[href="academy.html"]');
       assert.equal(await student.getAttribute('target'),'_blank');
       assert.match(await student.innerText(),/학생 화면/);
      }
      const panel=await p.locator('#staffPanel').boundingBox();
      assert.ok(panel.x>=0&&panel.x+panel.width<=w+1&&panel.y>=0&&panel.y+panel.height<=p.viewportSize().height);
      if(k==='home')assert.deepEqual(await p.locator('#staffPanel a:visible').allTextContents(),['스케줄','업무 · 공지','오늘 업무']);
      if(k==='office')assert.deepEqual(await p.locator('#staffPanel a:visible').allTextContents(),['운영 홈','매출 관리','인재 채용','직원 권한']);
      await shot('group-'+k+w);
      const fold=name=>p.locator('#staffPanel [data-fold="'+name+'"]');
      const split=['members','programs','manage'].includes(k);
      assert.equal(await p.locator('#staffPanel .staff-split').count(),split?1:0);
      if(split){
       const left=await p.locator('#staffPanel [data-fold]').first().boundingBox();
       const right=await p.locator('#staffPanel a:visible').first().boundingBox();
       assert(left.x+left.width<=right.x&&Math.abs(left.y-right.y)<2);
       assert.equal(await p.locator('#staffPanel [data-fold][aria-expanded=true]').count(),1);
      }
      if(k==='classes'){
       assert.equal(await p.locator('#staffPanel a:visible').count(),5);
       assert.equal(await p.locator('#staffPanel a').count(),5);
       assert(await p.isVisible('#staffPanel a[href$="#intake"]'));
       assert(await p.isVisible('#staffPanel a[data-route="members/enrolled"]'));
       assert.equal(await p.locator('#staffPanel [data-fold]').count(),0);
      }
      if(k==='office'){
       await fold('결제 관리').click();
       assert.deepEqual(await p.locator('#staffPanel .staff-fold a:visible').allTextContents(),['신청 · 결제','미입금 확인','크레딧 충전']);
       await shot('payments'+w);
       await fold('결제 관리').click();
      }
      if(k==='members'){
       await fold('관리 도구').click();
       assert.equal(await p.locator('#staffPanel [data-route="members/board"]').innerText().then(s=>s.trim()),'회원 처리 현황');
       await shot('member-tools'+w);
       await fold('회원 조회').click();
      }
      if(k==='manage'){
       if(await fold('학습 도구').getAttribute('aria-expanded')==='false')await fold('학습 도구').click();
       assert(await p.isVisible('#staffPanel [data-route=questions]'));
       await shot('group-tools'+w);
       await fold('홈페이지').click();
       assert.deepEqual(await p.locator('#staffPanel').boundingBox(),panel);
       assert.deepEqual(await p.locator('#staffPanel a:visible').allTextContents(),['홈 편집','수강 후기 관리','후기 승인']);
       await shot('site-home'+w);
       await fold('커뮤니티 · 자료').click();
      }
      if(k==='programs'){
       assert.equal(await p.locator('#staffPanel [data-route=questions]').count(),0);
       await fold('챌린지 · 강의').click();
       assert.deepEqual(await p.locator('#staffPanel a:visible').allTextContents(),['챌린지','오픈 알림','온라인 강의','특강','영상 업로드']);
       await shot('group-courses'+w);
       await fold('원더몬크').click();
       assert.equal(await p.locator('#staffPanel [aria-expanded=true]').count(),1);
       assert.equal(await p.locator('#staffPanel a:visible').count(),6);
       assert(!await p.isVisible('#staffPanel a[href="academy.html"]'));
       await shot('group-wonder'+w);
       await fold('원더몬크').click();
       await p.keyboard.press('Escape');await p.click('#group-programs');
       assert.equal(await p.locator('#staffPanel a:visible').count(),6);
       assert.equal(await fold('원더몬크').getAttribute('aria-expanded'),'true');
       await shot('group-remembered'+w);
      }
     }
     await p.keyboard.press('Escape');assert(!await p.isVisible('#staffPanel'));
    }
    if(idx===0||w!==768){
     await p.click('#staffNav [data-cal=home]');await p.click('#staffPanel [href="#work"]');await p.waitForSelector('#opSearch');
     assert.deepEqual(await nav('home'),pos);
     assert.ok(await p.evaluate(()=>{
      const add=document.querySelector('#opAddWork').getBoundingClientRect();
      return [...document.querySelectorAll('.ops-tabs button,.job-switch button')].filter(b=>b.offsetWidth).every(b=>{
       const t=b.getBoundingClientRect();
       return t.right<=add.left||t.bottom<=add.top||t.left>=add.right||t.top>=add.bottom;
      });
     }),label+w+' 업무 등록과 메뉴 겹침');
     await shot('jobs-'+label+w);
     if(idx===0&&w===1280){
      await p.click('#staffNav [data-cal=all]');
      assert.deepEqual(await p.locator('#calResults [data-fold]').allTextContents(),await p.locator('#staffNav nav [data-cal]').allTextContents());
      await shot('all-master1280');await p.keyboard.press('Escape');
      await p.waitForSelector('#staffMenu',{state:'hidden'});
     }
     await p.click('#staffNav [data-cal=home]');await p.click('#staffPanel [href="#calendar"]');await p.waitForSelector('#calHome .grid');
     assert.deepEqual(await nav('home'),pos);
    }
    assert.ok(await mark(d).isVisible());
    assert.equal(await mark(d).evaluate(el=>el.scrollWidth<=el.clientWidth+1),true);
    assert.equal(await p.locator('#calHome .due-mark').evaluateAll(nodes=>nodes.every(el=>{
     const a=el.getBoundingClientRect(),b=el.closest('.day').getBoundingClientRect();
     return a.left>=b.left-1&&a.right<=b.right+1&&a.bottom<=b.bottom+1;
    })),true);
    assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    assert.deepEqual(await p.locator('#staffNav nav [data-cal]').allTextContents(),idx===3?['일정·업무','재학생 관리']:['일정·업무','프로그램','재학생 관리','회원 관리','운영','사이트']);
   }
   assert.equal(await p.locator('#opsTitle').isVisible(),false);
   await p.setViewportSize({width:375,height:812});
   await p.click('[data-cal=all]');await shot('all-'+label);
   assert.equal(await p.locator('#calResults a:visible').count(),0);
   assert.equal(await p.locator('#calResults [href="#staff"]').count(),idx===0?1:0);
   assert.equal(await p.locator('#calResults a[href*="tab=today"]').count(),idx===3?0:1);
   assert.equal(await p.locator('#results-home a').count(),idx===3?4:5);
   assert.equal(await p.locator('#results-classes [href$="#intake"]').count(),1);
   assert.equal(await p.locator('#results-home [href$="#intake"]').count(),0);
   const menu=await p.locator('#calResults section').evaluateAll(rows=>rows.map(row=>[row.querySelector('h3').innerText,[...row.querySelectorAll('a')].map(a=>[a.textContent,a.getAttribute('href')])]));
   const paths=menu.flatMap(([,links])=>links.map(([,url])=>url));
   assert.equal(new Set(paths).size,paths.length,'같은 메뉴 주소가 중복되었습니다.');
   if(process.env.MONC_CLASS_SHOTS)fs.writeFileSync(path.join(process.env.MONC_CLASS_SHOTS,'menu-'+label+'.json'),JSON.stringify(menu,null,2));
   assert.equal(await p.locator('#results-'+(idx===3?'home':'office')+' a[href$="#sales"]').count(),1);
   if(idx!==3){
    for(const [q,label] of [['홈 유튜브','홈 편집'],['홈페이지 편집','홈 편집'],['업무 보드','회원 처리 현황'],['오픈 알림','오픈 알림']]){
     await p.fill('#calSearch',q);
     assert.deepEqual(await p.locator('#calResults a:visible').allTextContents(),[label]);
    }
   }
   await p.fill('#calSearch','상담·등록');
   assert.deepEqual(await p.locator('#calResults a:visible').allTextContents(),['상담·결제']);
   await p.fill('#calSearch','');
   assert.equal(await p.locator('#results-manage [data-route=questions]').count(),idx===3?0:1);
   assert.equal(await p.locator('#results-office a').count(),idx===3?0:idx===0?7:6);
   await p.click('#staffMenu .staff-title button');await p.waitForSelector('#staffMenu',{state:'hidden'});
   await p.click('#calHome .entry:has-text("정규반 등록 상담")');await p.waitForSelector('#opsDialog[open]');await shot('other-'+label);
   assert.equal(await p.locator('#opEditEvent').count(),idx===3?0:1);
   await p.click('#opsClose');await p.waitForSelector('#opsDialog',{state:'hidden'});
   const done=async()=>{await p.click('#opsClose');await p.waitForSelector('#opsDialog',{state:'hidden'})};
   await p.click('#calHome .flag');await p.waitForSelector('.cal-conflict');
   assert.match(await p.innerText('.cal-conflict'),/30분/);await done();
   await p.click('#calHome [data-cal=self]');
   assert.ok(await mark(d).isVisible());
   if(idx===3)assert.equal(await p.locator('#calHome .entry:has-text("정규반 등록 상담")').count(),0);
   await p.click('#calHome [data-cal=team]');
   await p.click('[data-schedule-view=week]');assert.equal(await p.locator('#calHome .day').count(),7);
   assert.ok(await mark(d).isVisible());
   if(idx===3)await shot('week-teacher375');
   await p.click('[data-schedule-view=month]');await p.click('[data-cal-date="2027-05-07"]');
   await p.click('#calHome .new');await p.click('[data-add=event]');
   assert.equal(await p.inputValue('#opEventForm [name=start]'),'2027-05-07');
   if(idx===3)assert.equal(await p.locator('#opEventForm input[name=staff]').count(),1);
   await done();await p.click('#calHome .new');await p.click('[data-add=off]');
   assert.equal(await p.inputValue('#tmForm [name=start]'),'2027-05-07');await done();
   await p.click('#calHome .new');await p.click('[data-add=work]');
   assert.equal(await p.inputValue('#opWorkForm [name=due_date]'),'2027-05-07');await done();
   await p.click('#staffNav [data-cal=all]');await p.goBack();await p.waitForSelector('#staffMenu',{state:'hidden'});
   await p.waitForSelector('#calHome [data-cal-date="2027-05-07"][aria-pressed=true]');
   await p.click('[data-cal=home]');await p.click('#staffPanel [href="#work"]');await p.waitForSelector('#calHome',{state:'hidden'});
   await p.goBack();await p.waitForSelector('#calHome [data-cal-date="2027-05-07"][aria-pressed=true]');
   await p.click('[data-cal-date="2027-05-06"]');
   await due.first().click();await p.waitForSelector('#opsDialog[open] .job-detail');
   if(idx===3)assert.match(await p.innerText('#opsDialogTitle'),/보이스 과제 피드백/);
   await done();
   await p.click('#calHome .entry:has-text("보이스 수업")');await p.click('#opEditEvent');await p.waitForSelector('#opEventForm');await done();
   await p.click('#calHome .entry:has-text("객실 정규반")');
   await p.waitForSelector('#opsDialog[open]');
   if(idx===0)assert.ok(await p.locator('#opsDialog a[href*="course="]').count());await done();
   await p.click('[data-cal=all]');await p.click('#calResults [data-fold="일정·업무"]');assert.equal(await p.locator('#calResults a[href="#schedule"]').count(),0);
   await p.click('#staffMenu .staff-title button');await p.waitForSelector('#staffMenu',{state:'hidden'});
   await p.click('[data-schedule-view=staff]');
   await p.waitForSelector('.wk-top');await p.click('#staffNav [data-cal=home]');await p.click('#staffPanel [href="#calendar"]');await p.waitForSelector('#calHome .grid');
   if(idx===3){
    // 다른 기기에서 바꾼 업무가 별도의 일정 등록이나 새로고침 없이 반영되는지 확인한다.
    const tick=async()=>{await p.clock.fastForward(60500);};
    const current=async title=>(await op(0,'work_list',{})).items.find(w=>w.title===title);
    const title='운영 공지 검토',oldDay='2027-05-17',newDay='2027-05-24';
    const update=async (day,owner)=>{
     const {id,revision}=await current(title);
     await req(0,'work_save',{id,revision,type:'task',title,body:'배정 변경',assignees:[staff[owner]],due_date:day,due_time:'21:00'});
    };
    await assign(title,oldDay,'17:00');
    await tick();await mark(oldDay).waitFor({state:'visible'});
    await cell(oldDay).click();
    assert.equal(await due.count(),1);
    assert.match(await due.first().innerText(),/17:00 마감/);
    assert.equal(await p.locator('#calHome .none').count(),0);
    await update(newDay,3);
    await tick();await mark(newDay).waitFor({state:'visible'});
    assert.equal(await mark(oldDay).count(),0);
    await cell(newDay).click();
    assert.match(await due.first().innerText(),/21:00 마감/);
    await update(newDay,1);await tick();await mark(newDay).waitFor({state:'detached'});
    await update(newDay,3);await tick();await mark(newDay).waitFor({state:'visible'});
    const record=await current(title);
    await req(0,'work_archive',{id:record.id,revision:record.revision,note:'등록 오류'});
    await tick();await mark(newDay).waitFor({state:'detached'});
    const pending=await current('수업안 검토');
    await op(3,'work_detail',{id:pending.id});
    await req(3,'work_confirm',{id:pending.id,revision:pending.revision});
    await req(3,'work_transition',{id:pending.id,revision:pending.revision+1,to:'doing'});
    await req(3,'work_transition',{id:pending.id,revision:pending.revision+2,to:'done'});
    await tick();await mark('2027-05-11').waitFor({state:'detached'});
    await cell(d).click();
    assert.equal(await due.count(),2);
    assert.match(await p.innerText('#calHome .flag'),/30분/);
    console.log('담당자 자동 표시·기한 이동·재배정·보관·완료·시간 충돌 분리 통과');
    failOnce=true;await p.click('[data-cal=next]');
    await p.waitForSelector('#opsContent:has-text("불러오지 못했습니다")');await p.click('#opsRefresh');
    await p.waitForSelector('#calHome .grid');await p.click('[data-cal=today]');
    await p.waitForSelector('#calHome [data-cal-date="2027-05-06"][aria-pressed=true]');
   }
   if(idx!==3){
    await p.click('[data-cal=all]');await p.fill('#calSearch','운영 홈');await p.click('#calResults a[href*="tab=today"]');
    await p.waitForSelector('#panel-today.active');
    assert.equal(await p.evaluate(()=>history.state?.moncAdminView?.tab),'today');
    // 화면 전환 도중 연속 새로고침으로 브라우저가 전환을 취소하지 않도록 한다.
    const settled=()=>p.evaluate(async()=>{await document.fonts.ready;await document.activeViewTransition?.finished;});
    await settled();await p.reload();await p.waitForSelector('#panel-today.active');
    await settled();await nav('office');await p.goBack();await p.waitForSelector('#calHome .grid');await settled();
    if(idx===0){
     await p.click('#staffNav .staff-member');await p.waitForSelector('#panel-members.active');await nav('members');
     await p.click('#staffNav [data-cal=bell]');await p.waitForSelector('#opsDialog[open] .clock-inbox');
     await done();await nav('home');await p.click('#staffNav [data-cal=home]');await p.click('#staffPanel [href="#calendar"]');await nav('home');
    }
   }
   console.log(label,'관리자 진입·팀/개인·조회·마감·배정·휴무·복귀 검증 통과');
  }
  assert.deepEqual(errors,[]);
 const tomorrow='2027-05-07';
 const list=async i=>(await op(i,'schedule_list',{start:d,end:tomorrow,archived:true})).items;
 const make=(i,title,ids,p={})=>req(i,'schedule_save',{dates:[d],category:'기타',title,staff_ids:ids,expected:[],...p});
 const ref=e=>({id:e.id,revision:e.revision});
 const batch=(i,operation,...rows)=>req(i,'schedule_batch',{expected:rows.map(ref),operation,title:'변경'});
 const deny=q=>assert.rejects(q,/calendar_read_only|forbidden/);
 await make(0,'공동',[staff[3],staff[1]]);await make(1,'팀',[]);await make(0,'상담',[staff[1]]);
 await make(3,'개인',[staff[3]],{dates:[d,tomorrow]});
 const get=async title=>(await list(3)).find(e=>e.title===title);
 const mine=await get('개인'),other=await get('상담'),shared=await get('공동'),all=await get('팀');
 for(const x of [other,shared,all]){
   await deny(batch(3,'title',x));await deny(batch(3,'archive',x));
   await deny(make(3,'대체',[staff[3]],{scope:'single',expected:[ref(x)]}));
   await deny(make(3,'반복',[staff[3]],{scope:'series',expected:[ref(x)]}));
 }
 await deny(make(3,'임의 지정',[staff[0]]));await deny(make(3,'공용',[]));
 await deny(batch(3,'archive',mine,other));assert.equal((await get('개인')).archived_at,null);
 await batch(0,'archive',other);await deny(batch(3,'restore',await get('상담')));await batch(1,'restore',await get('상담'));
 await batch(3,'title',mine);assert.ok(await get('변경'));
 await batch(3,'archive',await get('변경'));await batch(3,'restore',await get('변경'));
 await make(3,'다시 저장',[staff[3]],{scope:'single',expected:[ref(await get('변경'))]});
 assert.ok(await get('다시 저장'));
 await deny(req(3,'schedule_transfer',{source:staff[1],target:staff[3],expected:[{...ref(await get('상담')),kind:'event'}]}));
 await req(1,'schedule_share',{start:tomorrow,end:tomorrow,kind:'off'});
 const sharedDay=(await op(3,'schedule_team',{start:d,end:tomorrow})).days.find(r=>r.owner_id===staff[1]);
 await assert.rejects(req(3,'schedule_unshare',{id:sharedDay.id}),/conflict|forbidden/);
 console.log('개인·공동·타인·공용·일괄·반복·인계·휴무 권한 검증 통과');
   }catch(e){console.log(errors,(await p.locator('body').innerText()).slice(-225));throw e;}finally{await p.close();await f.db.close()}
 }finally{await browser.close()}
})().catch(e=>{console.error(e.message,e.where,e.stack?.slice(0,380));process.exitCode=1});
