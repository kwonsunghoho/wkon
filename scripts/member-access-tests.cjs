const assert=require('node:assert/strict');
module.exports=async function test(b,w,open,tag) {
 const p=await open(b,w,'admin.html?tab=members&focus=enrolled',true,d=>{
  window.__accessTest=d;
  for(const row of d.academy_students)Object.assign(row,{member_id:null,memo:'이전 메모'});
  d.members[8].phone=d.members[7].phone;
  const end=new Date();end.setUTCDate(end.getUTCDate()+75);
  d.academy_students[0].valid_until=window.firstEnd=end.toISOString().slice(0,10);
  end.setUTCDate(end.getUTCDate()+29);d.academy_students[3].valid_until=end.toISOString().slice(0,10);
 });
 const shot=async name=>{
  assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  if(tag)await p.screenshot({path:tag+'/'+name+w+'.png',animations:'disabled'});
 };
 const row=i=>'#mlist [data-access="x'+i+'"]';
 const save=async()=>{await p.click('#mrAccessSave');await p.waitForSelector('#mrAccessDialog',{state:'hidden'})};
 try {
  p.setDefaultTimeout(5500);
  await p.waitForSelector(row(0));
  assert.equal(await p.innerText('#group-classes'),'수업 관리');
  assert.equal(await p.innerText('#group-members'),'회원 관리');
  await p.click('#group-classes');
  await p.waitForSelector('#staffPanel a[href$="academy-desk.html#students"]');
  await p.keyboard.press('Escape');
  await p.click('#layout [data-scope=students]');
  await p.waitForSelector(row(0));
  assert.equal(await p.innerText('#mrStudents'),'2');
  assert.equal(await p.innerText(row(0)),'재학생 해제');
  await p.evaluate(()=>window.scrollTo({top:0,behavior:'instant'}));
  await p.evaluate(()=>window.scrollTo({top:document.documentElement.scrollHeight,behavior:'instant'}));
  assert(await p.locator(row(3)).evaluate(el=>{
   const box=el.getBoundingClientRect();
   return el.contains(document.elementFromPoint(box.x+box.width/2,box.bottom-3));
  }));
  if(w===375)await p.setViewportSize({width:w,height:950});
  await p.evaluate(()=>window.scrollTo({top:0,behavior:'instant'}));
  await shot('students');
  if(w===375)await p.setViewportSize({width:w,height:880});
  await p.click(row(0));await p.waitForSelector('#mrAccessDialog[open]');
  assert(await p.isHidden('#mrAccessUntil'));await shot('revoke');
  await p.click('#mrAccessCancel');
  const other=()=>p.evaluate(()=>JSON.stringify([__accessTest.members,__accessTest.applications,__accessTest.program_enrollments]));
  const before=await other();
  assert(await p.evaluate(()=>__accessTest.academy_students[0].valid_until===firstEnd));
  await p.click(row(0));await save();
  await p.waitForSelector(row(0),{state:'detached'});
  assert.equal(await p.innerText('#mrStudents'),'1');
  assert.deepEqual(await p.evaluate(()=>[__accessTest.academy_students.length,__accessTest.academy_students[0].valid_until,__accessTest.academy_students[0].memo]),[6,null,'이전 메모']);
  await p.click('#layout [data-scope=all]');
  await p.waitForSelector(row(0));
  assert.equal(await p.innerText(row(0)),'재학생 등록');
  await shot('all');
  assert.equal(await p.locator([4,7,8].map(row).join(',')).count(),0);
  await p.click(row(0));
  assert(await p.inputValue('#mrAccessUntil'));await shot('grant');
  await p.fill('#mrAccessUntil','2000-01-01');await p.click('#mrAccessSave');
  assert(await p.isVisible('#mrAccessDialog'));
  await p.fill('#mrAccessUntil','2099-03-02');await save();
  await p.waitForSelector(row(0)+'.is-active');
  assert.equal(await p.innerText('#mrStudents'),'2');
  await p.click('[data-fold=stuFold]');
  await p.selectOption('#stuCompletionFilter','complete');
  await p.waitForSelector('#stuList .sc-done');
  assert.equal(await p.locator('#stuList .stu-row').count(),1);
  assert(!await p.evaluate(()=>calls.some(([key,action])=>key==='admin_student_completions' && action!=='list')));
  await p.selectOption('#stuCompletionFilter','all');
  await p.click('[data-fold=stuFold]');
  assert.equal(await p.innerText(row(1)),'재학생 승인');
  await p.click('#mlist .minfo[data-id=x1]');await p.click('#mrDetailAccess button');
  await save();await p.waitForSelector('#mrDetailAccess .is-active');await p.click('#mrClose');
  for(const i of [2,5]){
   await p.click(row(i));await save();await p.waitForSelector(row(i)+'.is-active');
  }
  assert.equal(await p.innerText('#mrStudents'),'5');
  assert.equal(await other(),before);
  await p.click(row(3));
  await p.evaluate(()=>__accessTest.academy_students[3].valid_until='2099-02-02');
  await p.click('#mrAccessSave');await p.waitForSelector('#mrAccessError:not(:empty)');
  assert.equal(await p.evaluate(()=>__accessTest.academy_students[3].valid_until),'2099-02-02');
  await p.click('#mrAccessCancel');
  await p.click(row(6));
  await p.evaluate(()=>__accessTest.members[6].verified_at=null);
  await p.click('#mrAccessSave');await p.waitForSelector('#mrAccessError:not(:empty)');
  assert(!await p.evaluate(()=>__accessTest.academy_students.some(s=>s.member_id==='x6')));
  console.log('verified access',w);
 } finally {await p.close()}
};
