// 가상 계정과 메모리 DB만 사용한다. 외부 요청은 모두 차단한다.
const {chromium}=require('playwright'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
(async()=>{
 const {bookFixture,installClassRoster,installBookMemos}=await import('./academy-log-db.mjs');
 const browser=await chromium.launch({channel:'msedge'});
 try{
 for(const width of [375,1280,768]){
  const f=await bookFixture();await f.at('2027-01-02 15:00');
  for(const [i,uid] of [f.student,f.twin].entries()){
   await f.run("update public.members set phone=$1,verified_at=now() where id=$2",'0000000110'+i,uid);
   await f.run("insert into public.academy_students(phone_norm,member_id,status,valid_until) values($1,$2,'approved',current_date+360)",'0000000110'+i,uid);
  }
  await installClassRoster(f);await installBookMemos(f);
  // 상담 허용과 반 등록 권한을 분리하는 운영 화면의 권한 조회를 함께 검증한다.
  await f.db.exec(fs.readFileSync('supabase/migrations/20261222143000_monc_staff_desks.sql','utf8'));
  const {ac,op,student,people}=f,base='http://127.0.0.1:5821/',errors=[];
  const p=await browser.newPage({viewport:{width,height:width===375?812:900},timezoneId:'Asia/Seoul'});
  try{
   // 연속 뒤로·앞으로 이동 중 문서 전환 애니메이션이 중첩되지 않도록 한다.
   await p.emulateMedia({reducedMotion:'reduce'});
   p.setDefaultTimeout(5200);
   let role=2,sample=false,lastRead;
   await p.clock.setFixedTime(new Date('2027-01-02T15:00:00+09:00'));
   p.on('pageerror',e=>errors.push(e.message));
   let keepFeedback=false;
   p.on('dialog',d=>keepFeedback?d.dismiss():d.accept());
   await p.exposeFunction('localCall',async (name,a)=>{
    try{
     if(a?.p_action==='log_read')lastRead=a.p.enrollment;
     if(name==='monc_hub_api')return {data:{plan:false,items:[]}};
     if(sample&&name==='academy_api'&&a.p_action==='term_board'){
      // 반이 여러 개인 화면에서 줄바꿈과 선택 상태를 확인하기 위한 합성 명단이다.
      const data=await ac(people[0],'term_board',a.p);
      const source=data.terms.find(t=>t.track==='regular');
      const groups=[
       ['261223반','2026-12-23','16:00',['강하윤','송지유','유하람']],
       ['261211반','2026-12-11','14:00',['김하늘','박서진','오수민','윤다현','이가온','최지우']],
       ['261126반','2026-11-26','15:00',['김연두','박나리','서지민','이도윤']],
       ['261114반','2026-11-14','17:00',['김서우','한이슬']]
      ];
      data.terms=groups.map(([title,starts,time,roster_names],index)=>{
       const date=new Date(starts),lessons=[];
       for(const lesson of source.lessons.filter(l=>!l.pause)){
        const day=()=>date.toISOString().slice(0,10),week=()=>date.setUTCDate(date.getUTCDate()+7);
        while(['2026-12-25','2027-01-01'].includes(day())){lessons.push({day:day(),pause:'공휴일'});week();}
        lessons.push({...lesson,day:day(),end:null});week();
       }
       return {...source,title,starts,time,lessons,pauses:[],course_id:'demo'+index,roster:roster_names.map((name,i)=>({name,id:'sample'+i})),
        enrolled:roster_names.length,teach:true,book_count:roster_names.length,book_linked:true,tasks:0,task_total:0};
      });
      return {data};
     }
     if(!['academy_api','operations_api'].includes(name))return {data:[]};
     return {data:await (name==='academy_api'?ac:op)(role===4?student:people[role],a.p_action,a.p)};
    }catch(e){errors.push(a.p_action+' '+e.message);return {error:{message:e.message}}}
   });
   await p.route('**/*',async r=>{
    const url=new URL(r.request().url()),file=url.pathname.slice(1);
    if(!url.href.startsWith(base)||file.includes('..'))return r.abort();
    if(file==='operations.html')return r.fulfill({contentType:'text/html',body:'<meta charset="utf-8"><link rel="stylesheet" href="tokens.css"><h1>통합 일정</h1>'});
    if(file==='supabase-config.js')return r.fulfill({contentType:'text/javascript',body:`const session={user:{id:"${role===4?student:people[role]}"}};window.MONC={requireSession:async()=>session,getSession:async()=>session,requireConsent:async()=>true,getMyProfile:async()=>({name:'검수 담당자',role:'admin'}),sb:{rpc:window.localCall,auth:{onAuthStateChange(){}}}};`});
    if(!/^(monc-hub\.(js|css)|operations-(?:nav|header)\.(js|css)|academy(-desk|-term|-regular|-learning|-log|-guide)?\.(html|js|css)|admin-ui\.(css|js)|media-storage.js|nav\.(js|css)|tokens.css|inapp.js|images\/[\w./-]+|fonts\/[\w./-]+)$/.test(file)||!fs.existsSync(file))return r.abort();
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
   await p.goto(base+'operations.html#schedule');
   await visit('?new=1#term');await p.waitForSelector('#ctPlan');await p.waitForSelector('#staffNav');
   assert.equal(await p.inputValue('#ctSlots input[name=subject]'),f.term.slots[0].subject);
   await p.fill('[name=title]','화요일 오후 정규반');await p.fill('[name=starts]','2027-02-02');
   assert.equal(await p.locator('[data-term=books]').count(),0);
   const returnTo=async selector=>{await p.goBack();await p.waitForSelector(selector);};
   const forwardTo=async selector=>{await p.goForward();await p.waitForSelector(selector);};
   await shot('create');await p.click('#ctPlan button');await p.waitForSelector('#ctPreview .ct-days');
   await returnTo('#ctPlan');await p.waitForSelector('#ctPreview:empty',{state:'attached'});
   assert.equal(await p.inputValue('[name=title]'),'화요일 오후 정규반');
   assert.equal(await p.inputValue('[name=starts]'),'2027-02-02');
   await returnTo('#ctPick');await forwardTo('#ctPlan');
   assert.equal(await p.inputValue('[name=title]'),'화요일 오후 정규반');
   await forwardTo('#ctPreview .ct-days');await click('confirm');await ready();await shot('start');
   const selectedClass=()=>p.getAttribute('#ctPick [aria-pressed=true]','data-course-id');
   const choose=id=>p.click('#ctPick [data-course-id="'+id+'"]');
   const created=await selectedClass();
   await returnTo('h1:has-text("통합 일정")');await forwardTo('#ctPick');
   await choose(created);
   const sameClass=async()=>{await returnTo('#ctPick');assert.equal(await selectedClass(),created);};
   await click('new');await p.waitForSelector('#ctPlan');await sameClass();
   await p.click('[data-view=""]');await p.waitForSelector('#acTools');await sameClass();
   await click('pause');await p.waitForSelector('#ctPause');await click('skip');await p.waitForSelector('[data-term=confirm]');
   await returnTo('#ctPause');await sameClass();
   await click('roster');await p.waitForSelector('#rsQuery');await sameClass();
   await click('tasks');await p.waitForSelector('#rsPractice');await sameClass();
   if(await p.isVisible('#group-classes')){
    await p.click('#group-classes');
    if(!await p.isVisible('#staffPanel a[href$="#intake"]'))await p.click('#staffPanel [data-fold="상담 · 결제"]');
   }
   await p.click('#staffNav a[href$="#intake"]');await p.waitForSelector('#ctSearch');
   await click('inquiry');await p.waitForSelector('#ctForm');await returnTo('#ctSearch');await sameClass();
   assert.equal(await p.locator('[data-term=books]').count(),0);
   await click('roster');await p.waitForSelector('#rsQuery');
   for(const [q,d] of [['김하늘','6'],['이가온','12']]){
    await p.fill('#rsQuery',q);await p.click('#rsSearch button');await p.click('#rsFound button');
    await p.locator('#rsList select').last().selectOption(d);
   }
   await p.check('#rsConfirmed');await shot('add');await p.click('#rsAdd');await ready();
   assert.match(await p.innerText('.rs-steps'),/수강생 2명/);
   assert.deepEqual((await p.locator('.rs-roster li').allTextContents()).sort(),['김하늘','이가온']);
   assert.match(await p.innerText('#ctPick [aria-pressed=true]'),/2명/);
   await shot('names');
   await choose(f.course_id);assert.equal(await p.locator('#ctPick [aria-pressed=true]').count(),1);
   await choose(created);assert.equal(await p.locator('.rs-roster li').count(),2);
   const named=async i=>(await f.post(i,'board',{show_names:true})).terms.find(t=>t.course_id===created);
   assert.equal((await f.post(0,'board')).terms.find(t=>t.course_id===created).roster_names,undefined);
   assert.equal((await named(0)).roster_names.length,2);
   assert.equal((await named(1)).roster_names.length,2);
   assert.equal((await named(3))?.roster_names,undefined);
   const rosterOf=async i=>(await f.post(i,'board',{show_names:true,direct_books:true})).terms.find(t=>t.course_id===created)?.roster;
   const initial=await rosterOf(2);
   assert.equal((await rosterOf(3)),undefined);
   assert.equal(initial.length,2);assert.ok(initial.every(s=>s.id));
   assert.equal(await p.locator('[data-term=books]').count(),0);
   assert.equal(await p.locator('.rs-roster [data-open-book]').count(),2);
   const listUrl=p.url();
   const openStudent=async()=>{await p.click('[data-open-book="0"]');await p.waitForSelector('#acBook .bk-banner');};
   const checkNames=async()=>{
    await p.waitForSelector('#acBook',{state:'detached'});
    assert.equal(p.url(),listUrl,'뒤로가면 일정으로 빠지지 않고 학생 명단으로 돌아와야 합니다.');
    assert.equal(await p.locator('.rs-roster [data-open-book]').count(),2);
    assert.equal(await selectedClass(),created);
   };
   await p.click('.rs-roster button:has-text("이가온")');await p.waitForSelector('#acBook .bk-banner');
   assert.equal(lastRead,initial.find(s=>s.name==='이가온').id);
   assert.match(await p.innerText('#acBook .bk-sub'),/이가온/);
   await p.goBack();await checkNames();
   await forwardTo('#acBook .bk-banner');await p.goBack();await checkNames();
   await openStudent();await p.click('#bkNext');await p.waitForSelector('#acBook .bk-banner');
   await p.keyboard.press('Escape');await checkNames();
   await openStudent();await p.click('#bkExit');await checkNames();
   await openStudent();await p.click('[data-bk-to="1"]:visible');
   await p.fill('#acBook .bk-teacher textarea[name="f0"]','보내지 않은 피드백');
   keepFeedback=true;await p.goBack();
   await p.waitForFunction(()=>history.state?.moncStudentBook===true);
   assert.equal(await p.inputValue('#acBook .bk-teacher textarea[name="f0"]'),'보내지 않은 피드백');
   keepFeedback=false;await p.goBack();await checkNames();
   // 같은 반의 동명이인을 각각 눌렀을 때 정확한 수강 기록 하나만 연다.
   await f.run("update academy_private.enrollments set display_name='김하늘' where course_id=$1",created);
   await visit('?course='+created+'#term');await ready();
   const twins=await rosterOf(2);
   assert.notEqual(twins[0].id,twins[1].id);
   for(const [i,s] of twins.entries()){
    await p.getByRole('button',{name:new RegExp('김하늘 '+(i+1)+' 승준로그북')}).click();
    await p.waitForSelector('#acBook .bk-banner');assert.equal(lastRead,s.id);
    assert.ok((await p.innerText('#acBook .bk-sub')).includes('김하늘 '+(i+1)));
    await p.goBack();await p.waitForSelector('#acBook',{state:'detached'});
    assert.equal(await selectedClass(),created);
   }
   const other=initial.find(s=>s.name==='이가온').id;
   await f.run("update academy_private.enrollments set display_name='이가온',status='completed' where id=$1",other);
   const listed=await rosterOf(2);
   assert.deepEqual(listed.find(s=>s.name==='이가온'),{name:'이가온'});
   await p.reload();await ready();
   assert.equal(await p.locator('.rs-roster [data-open-book]').count(),1);
   assert.equal(await p.locator('.rs-roster li>span').innerText(),'이가온');
   await openStudent();assert.equal(await p.locator('#bkNext').count(),0);
   await p.goBack();await p.waitForSelector('#acBook',{state:'detached'});
   await f.run("update academy_private.enrollments set status='active' where id=$1",other);
   await click('tasks');await p.waitForSelector('#rsPractice');
   for(const [i,w] of f.weeks.entries()){
    await p.fill('#rsText'+i,w.prompt);await p.selectOption('#rsKind'+i,w.kind);
   }
   await shot('tasks');await p.click('#rsPractice button');await ready();await shot('done');
   assert.match(await p.innerText('.rs-steps'),/28건/);await click('feedback');
   await p.waitForSelector('#learnHub .lr-day');assert.match(await p.innerText('#learnHub'),/28건/);
   await p.click('#acPlan');await p.waitForSelector('#acPlanning');await p.goBack();
   await p.waitForSelector('#acAdmin',{state:'hidden'});
   await sameClass();
   await visit('#term');await ready();await choose(f.course_id);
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
   assert.equal(await p.locator('[data-term=roster]').count(),1);
   await f.at('2027-02-22 15:00');
   await p.clock.setFixedTime(new Date('2027-02-22T15:00:00+09:00'));
   await visit('?course='+third.course_id+'#term');await ready();
   assert.equal((await f.post(0,'board')).register,false);
   await assert.rejects(f.ac(0,'members',{query:'김하늘'}),/forbidden/);
   await assert.rejects(f.ac(3,'members',{query:'김하늘',course_id:third.course_id}),/forbidden/);
   await assert.rejects(f.post(3,'roster',{course_id:third.course_id}),/forbidden/);
   await shot('owner');await click('roster');await p.waitForSelector('#rsFound button');
   assert.equal(await p.locator('#rsFound button').count(),2);await shot('active');await p.fill('#rsQuery','김하늘');
   await p.click('#rsSearch button');await p.click('#rsFound button');await p.selectOption('#rsList select','6');
   await p.check('#rsConfirmed');await shot('owner-add');await p.click('#rsAdd');await ready();
   assert.match(await p.innerText('.rs-roster'),/수강생 1명/);
   assert.equal((await f.post(0,'roster',{course_id:third.course_id})).items.length,1);
   assert.equal((await f.run('select count(*)::int n from operations_private.sales')).n,0);
   await p.waitForSelector('.rs-roster [data-open-book]');await shot('readers');
   await p.click('[data-open-book="0"]');await p.waitForSelector('#acBook .bk-banner');await p.click('#bkExit');await p.waitForSelector('#acBook',{state:'detached'});await ready();
   assert.equal(await p.locator('[data-term=feedback]').count(),1);
   if(await p.isVisible('#group-classes')){
    await p.click('#group-classes');
    if(!await p.isVisible('#staffPanel a[href$="#intake"]'))await p.click('#staffPanel [data-fold="상담 · 결제"]');
   }
   await p.click('#staffNav a[href$="#intake"]');await p.waitForSelector('[data-term=inquiry]');
   assert.equal(await p.locator('.ct-hint').count(),0);
   const legacy=(await f.ac(0,'create_course',{title:'이전 일반반'})).id;
   const toggle=(i,course_id)=>f.ac(i,'legacy_course_list',{course_id,removed:true});
   await assert.rejects(toggle(1,legacy),/forbidden/);
   await assert.rejects(toggle(0,third.course_id),/forbidden/);
   await visit('?legacy=1');await p.click('#acPlan');await p.waitForSelector('#acManageCourse');
   await p.selectOption('#acManageCourse',legacy);await p.waitForSelector('#acRemoveClass');
   await p.locator('#acAdmin').screenshot({path:process.env.MONC_CLASS_SHOTS?path.join(process.env.MONC_CLASS_SHOTS,'regular-remove'+width+'.png'):undefined});
   await p.click('#acRemoveClass');await p.waitForSelector('#acRemoved summary');
   assert.equal(await p.locator('#acManageCourse option[value="'+legacy+'"]').count(),0);
   await p.click('#acRemoved summary');await p.click('[data-restore="'+legacy+'"]');
   await p.waitForSelector('#acRemoved',{state:'hidden'});
   assert.equal(await p.inputValue('#acManageCourse'),legacy);
   const d=await f.ac(1,'learn_class',{course_id:third.course_id});
   assert.equal(d.book_students.length,1);
   assert.equal((await f.ac(1,'log_read',{enrollment:d.book_students[0].id})).teacher,true);
   await assert.rejects(f.ac(3,'log_read',{enrollment:d.book_students[0].id}),/forbidden/);
   sample=true;role=0;
   await p.clock.setFixedTime(new Date('2026-12-18T15:00:00+09:00'));
   await visit('?sample=1#term');await ready();await choose('demo1');
   assert.equal(await p.locator('.rs-roster [data-open-book]').count(),6);
   assert.equal(await p.locator('[data-term=books]').count(),0);
   assert.match(await p.innerText('.ct-overview'),/8회/);
   assert.equal(await p.locator('.ct-days .ct-pause').count(),2);
   assert.match(await p.innerText('.rs-roster'),/학생 추가/);
   assert.equal(await p.locator('#ctPick button').count(),4);
   const coords=await p.locator('#ctPick button').evaluateAll(els=>els.map(e=>[e.offsetTop,e.offsetHeight]));
   assert.ok(coords.every(([,height])=>height>=44));
   assert.equal(new Set(coords.map(([top])=>top)).size,width===375?2:1);
   await shot('pills');
   if(process.env.MONC_CLASS_SHOTS)await p.screenshot({path:path.join(process.env.MONC_CLASS_SHOTS,'classes-'+width+'.png')});
   await p.keyboard.press('Tab');await p.keyboard.press('Enter');
   assert.equal(await selectedClass(),'demo2');
   assert.equal(await p.locator('.rs-roster li').count(),4);
   assert.doesNotMatch(await p.innerText('.rs-roster'),/김하늘/);
   assert.deepEqual(errors,[]);
   console.log(width,'뒤로·앞으로, 편성 → 2명 추가 → 과제 적용·피드백 → 다음 반 재사용, 담당자별 메뉴 통과');
  }catch(e){console.log(errors,await p.locator('#ctNotice').textContent({timeout:500}).catch(()=>''),await p.locator('#acMessage').textContent({timeout:500}).catch(()=>''));throw e}
  finally{await p.close();await f.db.close()}
 }
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
