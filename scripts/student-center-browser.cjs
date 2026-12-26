// 합성 재학생과 수업으로 실제 권한과 통합 화면 동작을 함께 확인한다.
const {chromium}=require('playwright'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const uuid=require('node:crypto').randomUUID;
async function main(){
 const {consultations}=await import('./consult-db.mjs');
 const f=await consultations(),out=process.env.MONC_STUDENT_SHOTS;
 let p,browser;
 try{
  const {ac,op,people,at,run,course_id,eid,db}=f;
  await db.exec(fs.readFileSync('supabase/migrations/20261226072055_monc_student_center.sql','utf8').replaceAll('now()','public.class_now()'));
  const get=(r=0)=>ac(r,'student_center',{});
  await assert.rejects(get(f.student),/forbidden/);
  await at('2027-01-01 15:00');
  assert((await get()).students.some(s=>s.classes.some(c=>c.id===eid&&c.book&&!c.archive)));
  await at('2027-05-21 15:00');
  assert(!(await get(3)).students.some(s=>s.classes.some(c=>c.course===course_id)));
  const ids=[eid,f.second],members=[];
  for(const [i,name] of ['한지수','김민서','윤서진','박소은','이수빈','정유나','김하늘','최서우'].entries()){
   const uid=uuid(),phone='0000000210'+i;members.push(uid);
   await run("insert into public.members(id,name,email,role,agreed_at,phone,verified_at) values($1,$2,$3,'member',now(),$4,now())",uid,name,uid+'@example.test',phone);
   await run("insert into public.academy_students(phone_norm,member_id,status,valid_until) values($1,$2,'approved',current_date+365)",phone,uid);
   if(i>=6)continue;
   const id=uuid();ids.push(id);
   await run("insert into academy_private.enrollments(id,member_id,course_id,display_name,starts_on,ends_on,status) values($1,$2,$3,$4,'2027-05-06',$5,'active')",id,uid,course_id,name,i===2?'2027-05-30':'2027-11-05');
  }
  const extra=uuid();
  await run('insert into academy_private.courses(id,title) values($1,$2)',extra,'영상 면접 집중반');
  await run("insert into academy_private.enrollments(member_id,course_id,display_name,starts_on,ends_on,status) values($1,$2,'한지수','2027-05-08','2027-06-01','active')",members[0],extra);
  for(const [i,u] of [f.student,...members.slice(0,5)].entries()){
   await at('2027-05-'+(16+i)+' 14:00');
   await run("insert into academy_private.log_pages(enrollment_id,unit,teacher,content,author,saved_at) values($1,0,false,'{}',$2,public.class_now())",i?ids[i+1]:eid,u);
  }
  await at('2027-05-21 15:00');
  const before=await get();
  let withoutTasks=false;
  for(let k=0;k<6;k++){
   const task=uuid(),due='2027-05-'+(k===5?'29':String(14+k))+' 23:59+09';
   await run("insert into academy_private.tasks(id,course_id,title,prompt,kind,due_at) values($1,$2,$3,'수업에서 연습한 내용을 작성해 주세요.','text',$4)",task,course_id,['지원 동기','자기소개','첫인상 연습','말하기 속도','1분 답변','새 과제'][k],due);
   for(const [i,id] of ids.entries()){
    if(k>=5||i===0&&k===2||i===3&&k>2||i===4&&k===4)continue;
    const wid=uuid(),stamp='2027-05-'+(14+k+i%2)+' 15:15+09';
    await run('insert into academy_private.work(id,task_id,enrollment_id,state) values($1,$2,$3,$4)',wid,task,id,(i===0&&k>=3)||(i===2&&k===4)?'submitted':'approved');
    await run("insert into academy_private.versions(work_id,number,body,request_id,submitted_at,late) values($1,1,'검증용 제출 내용',gen_random_uuid(),$2,$3)",wid,stamp,i%2!==0);
   }
  }
  const data=await get(),row=data.students.find(s=>s.classes.some(c=>c.id===eid));
  assert.equal(row.classes[0].pending.length,2);
  assert.equal(row.classes[0].missing.length,1);
  assert.equal(row.classes[0].sent,4);
  assert.equal(data.students.filter(s=>s.name==='한지수').length,1);
  assert.equal(data.students.find(s=>s.name==='한지수').classes.length,2);
  assert(data.unplaced.some(s=>s.member===members[6]));
  assert.equal((await get(3)).unplaced.length,0);
  console.log('수강 권한·개강 전·복수 수강·미제출·피드백 대기 확인');
  const base='http://127.0.0.1:5828/',errors=[];
  let role=0;
  browser=await chromium.launch({channel:'msedge'});
  p=await browser.newPage({viewport:{width:375,height:812},timezoneId:'Asia/Seoul'});
  p.setDefaultTimeout(6200);
  await p.clock.setFixedTime(new Date('2027-05-21T15:07:00+09:00'));
  p.on('pageerror',e=>errors.push(e.message));
  p.on('dialog',d=>d.accept());
  await p.exposeFunction('localCall',async(name,a)=>{
   try{
    if(withoutTasks&&a.p_action==='student_center')return {data:before};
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
  const shot=async (key,w)=>{
   await p.evaluate(async()=>{await document.fonts.ready;window.scrollTo({top:0,behavior:'instant'})});
   await p.waitForTimeout(210);
   if(out){fs.mkdirSync(out,{recursive:true});await p.screenshot({path:path.join(out,key+w+'.png'),animations:'disabled'})}
   const bad=await p.evaluate(()=>[...document.querySelectorAll('.sc button,.sc strong,.sc select,.sc-grid,.sc-name small')].filter(el=>el.offsetWidth&&(el.scrollWidth>el.clientWidth+1||el.getBoundingClientRect().right>innerWidth+1)).map(el=>el.outerHTML.slice(0,75)));
   assert.deepEqual(bad,[],key+w+JSON.stringify(bad));
   assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
  };
  withoutTasks=true;
  for(const width of [375,1280,768,320]){
   await p.setViewportSize({width,height:width<400?812:900});
   await p.goto(base+'academy-desk.html?books='+width+'#students');await show('.books-only .sc-name');await show('#group-classes');
   await shot('logbook',width);
   assert(!await p.isVisible('[data-key=pending]'));
   assert.equal(await p.isVisible('.sc-labels'),width>720);
   await click('.sc-name:has-text("김하늘")');await click('.sc-detail [data-sc=book]');await show('#bkExit');
   await p.goBack();await p.waitForSelector('#acBook',{state:'detached'});await show('#scQuery');
   await click('.sc-name:has-text("김하늘")');
   await p.fill('#scQuery','김하늘');
   await click('.sc-cross');await show('.sc-free');
   assert.equal(await p.inputValue('#scQuery'),'김하늘');
  }
  withoutTasks=false;
  for(const width of [375,1280,768]){
   await p.setViewportSize({width,height:width===375?812:900});
   await p.goto(base+'academy-desk.html?size='+width+'#term');await show('#ctPick');await click('#group-classes');await show('#staffPanel a[href$="#students"]');
   await shot('menu',width);await click('#staffPanel a[href$="#students"]');await show('#scQuery');
   await shot('students',width);
   await click('.sc-name:has-text("김하늘")');await show('.sc-detail');await shot('detail',width);
   await click('.sc-detail [data-sc=book]');await show('#acBook .bk-banner');await click('#bkExit');await show('#scQuery');
   await click('.sc-detail [data-sc=archive]');await show('#lrBack');await click('#lrBack');await show('#scQuery');
   await p.fill('#scQuery','김하늘');
   await click('.sc-line [data-sc=work]');await show('#acBack');
   assert.match(await p.innerText('#acEditor'),/말하기 속도/);
   await click('#acBack');await show('#scQuery');assert.equal(await p.inputValue('#scQuery'),'김하늘');
   await p.fill('#scQuery','');await click('[data-key=missing]');assert.equal(await p.locator('.sc-line').count(),3);
   await click('[data-key=pending]');assert.equal(await p.locator('.sc-line').count(),2);
   await click('[data-key=expiry]');assert(await p.isVisible('.sc-name:has-text("한지수")'));
   await click('[data-sc=waiting]');await show('.sc-free');await shot('waiting',width);
   await p.fill('#scQuery','2106');assert.equal(await p.locator('.sc-free').count(),1);
   await click('[data-sc=assign]');await show('.sc-pick select');
   await p.selectOption('.sc-pick select',{label:'객실 정규반 · 목요일 · 5월 6일 개강'});
   await show('#rsList select');await shot('assign',width);assert.match(await p.innerText('#rsList'),/김하늘/);assert.equal(await p.isChecked('#rsConfirmed'),false);
   if(width!==768){await p.goBack();await show('#scQuery');assert.equal(await p.inputValue('#scQuery'),'2106');}
   console.log(width,'명단 · 로그북 · 아카이브 · 피드백 · 반 배정 경로 통과');
  }
  await p.selectOption('#rsList select','6');await p.check('#rsConfirmed');await click('#rsAdd');await show('#scQuery');
  assert(!(await get()).unplaced.some(s=>s.member===members[6]));
  assert.equal((await get()).students.filter(s=>s.name==='김하늘').length,2);
  role=3;await p.goto(base+'academy-desk.html?staff=3#students');await show('#scQuery');assert.equal(await p.locator('[data-sc=waiting]').count(),0);
  assert(!await p.isVisible('.sc-name:has-text("김하늘")'));
  assert.deepEqual(errors,[]);
 }catch(e){console.log(e.message,e.stack?.slice(0,310),e.where?.slice(0,180));if(p)console.log((await p.locator('body').innerText()).slice(0,270));process.exitCode=1;}
 finally{await browser?.close();await f.db.close()}
}
main();
