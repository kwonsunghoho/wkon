// 학생카드에서 수료·기간·명부 처리를 운영 통신 없이 검증한다.
const assert=require('node:assert/strict');
module.exports=async function test(browser,width,open,out){
 const p=await open(browser,width,'admin.html?tab=members',true,d=>{
  window.__accessTest=d;
  window.__periods={x3:{end:'2099-01-01',state:'active',courses:1}};
  for(const s of d.academy_students)s.member_id=null;
  const state={x3:'course'};
  window.__cardTest=b=>{
   const entries={};
   for(const s of d.academy_students){
    if(s.status!=='approved'||!s.valid_until||s.valid_until<'2026-01-01')continue;
    const id=d.members.find(m=>m.phone===s.phone_norm)?.id;
    entries[s.phone_norm]={id,state:state[id]||'missing',revision:'v1'};
   }
   if(b.p_action==='list'){
    if(window.mode==='offline')return {error:{message:'offline'}};
    if(window.mode==='wrong')entries[d.members[0].phone].id='x3';
    return {data:{entries,can_write:window.mode!=='readonly'}};
   }
   const current=entries[b.p_phone];
   if(window.mode==='conflict'||!current||current.id!==b.p_member||current.revision!==b.p_revision||current.state==='course')return {error:{message:'student_changed'}};
   state[b.p_member]=b.p_action==='record'?'manual':'missing';
   return {data:{ok:true}};
  };
 });
 try{
  p.setDefaultTimeout(5500);
  const card='#mrDetailAccess',act=k=>card+' [data-card='+k+']',dlg='#stuCompletionDialog';
  const wait=s=>p.waitForSelector(s),click=s=>p.click(s),set=mode=>p.evaluate(x=>{window.mode=x;return loadStudents()},mode);
  const enter=async i=>{await click('#mlist .minfo[data-id=x'+i+']');await wait(card+' strong')};
  const access=async()=>{await click(act('access'));await click('#mrAccessSave')};
  const complete=async()=>{await click(act('completion'));await click(dlg+' [data-save]')};
  const shot=async name=>{
   await p.evaluate(()=>document.fonts.ready);
   assert(await p.evaluate(()=>[...document.querySelectorAll('#mrDetailAccess *,dialog[open],#detail')].every(e=>!e.offsetWidth||e.scrollWidth<=e.clientWidth+1&&e.getBoundingClientRect().right<=innerWidth+1)));
   if(out)await p.screenshot({path:out+'/'+name+width+'.png',animations:'disabled'});
  };
  await wait('#mlist [data-access=x0]');
  const unaffected=()=>p.evaluate(()=>JSON.stringify([__accessTest.members,__accessTest.applications,__accessTest.program_enrollments]));
  const before=await unaffected();
  await click('[data-fold=stuFold]');await click('[data-stu-card=x0]');
  await wait(act('completion'));await shot('card');
  await p.evaluate(()=>document.querySelector('#mmemoBody').value='미저장 메모');
  await click(act('completion'));await wait(dlg+'[open]');await shot('confirm');
  await click(dlg+' [data-cancel]');
  assert.equal(await p.innerText(act('completion')),'8주 수료 등록');
  const done=act('completion')+':has-text("수료 등록 취소")';
  await complete();await wait(done);
  assert.equal(await p.inputValue('#mmemoBody'),'미저장 메모');
  assert.equal(await p.locator('#stuList .sc-done').count(),1);
  await complete();await wait(act('completion')+':has-text("8주 수료 등록")');
  await click(act('dates'));await p.fill('#mrStartValue','2030-01-10');await click('#mrDateSave');
  await wait(card+' strong:has-text("2030-07-09")');
  await click(act('dates'));await p.check('#mrDateClear');await click('#mrDateSave');
  await wait(act('dates')+':has-text("기간 입력")');
  await set('conflict');await complete();await wait(dlg+' [role=alert]');await click(dlg+' [data-cancel]');
  for(const mode of ['readonly','wrong']){await set(mode);assert.equal(await p.locator(act('completion')).count(),0)}
  await set('offline');await wait(act('retry'));await p.evaluate(()=>window.mode='');await click(act('retry'));await wait(act('completion'));
  await click('#mrNext');await wait(act('access')+':has-text("재학생 승인")');
  assert.equal(await p.locator(act('completion')).count(),0);
  await click('#mrPrev');await wait(act('completion'));
  await click('#mrClose');await click('[data-fold=stuFold]');await enter(3);
  assert.match(await p.innerText(card),/수료 · 정규반/);
  assert.equal(await p.locator(act('dates')+','+act('completion')).count(),0);
  await click('#mrClose');await enter(1);await access();await wait(act('completion'));
  await click(act('completion'));assert.match(await p.innerText(dlg+' strong'),/이지우.*4828/);
  await click(dlg+' [data-save]');await wait(done);
  await access();await wait(act('access')+':has-text("재학생 등록")');
  await access();await wait(done);
  await click(card+' summary');await click(act('remove'));await click('#mrAccessSave');await wait(card+' strong:has-text("일반 회원")');
  await click('#mrClose');await enter(4);
  assert.match(await p.innerText(card),/본인인증/);
  assert.equal(await p.locator(card+' button').count(),0);
  await click('#mrClose');await enter(5);await access();await wait(act('completion'));
  await p.evaluate(()=>{__accessTest.academy_students.find(s=>s.member_id==='x5').status='pending';return loadStudents()});
  await click(act('remove'));await wait('#mrAccessTitle:has-text("신청 거절")');
  await click('#mrAccessSave');await wait(card+' strong:has-text("일반 회원")');
  assert.equal(await unaffected(),before);
  console.log('학생카드 확인',width);
 }finally{await p.close()}
};
