const assert=require('node:assert/strict');
module.exports=async function test(b,w,open,tag){
 const p=await open(b,w,'admin.html?tab=members&focus=enrolled',true,d=>{
  window.__accessTest=d;
  window.__periods={};
  const until=new Date(Date.now()+110*86400000).toISOString().slice(0,10);
  for(const s of d.academy_students)if(s.valid_until.startsWith('2099'))s.valid_until=until;
  for(const i of [5,6,7]){
   const m=d.members[i];
   d.academy_students.push({name:m.name,phone_norm:m.phone,member_id:m.id,status:'approved',valid_until:until,created_at:m.created_at});
  }
  window.__periods.x7={state:'active',end:until};
 });
 try{
  p.setDefaultTimeout(5500);
  const dates=async()=>p.evaluate(()=>JSON.stringify([__accessTest.academy_students,__accessTest.members,__accessTest.applications]));
  const shot=async name=>{
   assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth &&
    [...document.querySelectorAll('dialog[open],#mlist .mitem')].every(el=>el.scrollWidth<=el.clientWidth+1)));
   if(tag)await p.screenshot({path:tag+'/'+name+w+'.png',animations:'disabled'});
  };
  const click=sel=>p.click(sel);
  const select=async key=>{
   if(key==='ended')return click('[data-school=ended]');
   if(!await p.isVisible('#mrExpiryBar'))await click('[data-school=all]');
   await click('[data-period='+key+']');
  };
  const row=i=>'[data-edit-date=x'+i+']';
  const ids=()=>p.evaluate(()=>[...visibleIds]);
  const save=async()=>{
   await click('#mrDateSave');await p.waitForSelector('#mrDateDialog',{state:'hidden'});
   await p.waitForFunction(()=>!document.querySelector('#mrDateCancel').disabled);
  };
  if(w===375)await p.setViewportSize({width:w,height:812});
  await p.waitForSelector(row(0));
  const before=await dates();
  assert.equal(await p.locator(row(7)).count(),0);
  await select('unknown');
  assert.equal((await ids()).length,4);
  const top=()=>p.locator('#mrExpiryBar').evaluate(el=>window.scrollBy({top:el.getBoundingClientRect().top-80,behavior:'instant'}));
  if(w<=768)await top();
  await shot('missing');
  await click(row(0));
  const choose=months=>click('#mrTerm input[value="'+months+'"]');
  assert.equal(await p.inputValue('#mrStartValue'),'');
  assert(await p.isChecked('#mrTerm input[value="6"]'));
  await p.fill('#mrStartValue','2026-08-31');
  assert.equal(await p.innerText('#mrDatePreview time'),'2027-02-27');
  await choose(12);await p.fill('#mrStartValue','2024-02-29');
  assert.equal(await p.innerText('#mrDatePreview time'),'2025-02-27');
  await choose(0);
  assert.equal(await p.inputValue('#mrDateValue'),'');
  assert(await p.isDisabled('#mrDateSave'));
  await p.fill('#mrDateValue','2026-12-15');await shot('input');
  await click('#mrDateCancel');assert.equal(await dates(),before);
  await click(row(0));await choose(0);await p.fill('#mrDateValue','2026-12-15');await save();
  assert(!(await ids()).includes('x0'));
  assert.equal(await p.innerText('#mrStudents'),'4');
  await select('ended');assert((await ids()).includes('x0'));
  await click(row(0));assert.equal(await p.inputValue('#mrDateValue'),'2026-12-15');
  await p.fill('#mrDateValue','2099-12-01');await save();
  await select('known');assert((await ids()).includes('x0'));
  assert.equal(await p.innerText('#mrStudents'),'5');
  await click(row(0));await p.check('#mrDateClear');await save();
  await select('unknown');assert.equal((await ids()).length,4);
  assert.equal(await dates(),before);
  for(const i of [0,3])await p.check('.mchk[data-id=x'+i+']');
  if(w<=768)await top();
  await shot('multi');await click('#mrDateSelected');
  assert.equal(await p.locator('#mrDateList li').count(),2);
  await p.fill('#mrStartValue','2026-12-11');
  assert.equal(await p.innerText('#mrDatePreview time'),'2027-06-10');await click('#mrDateTitle');await shot('half');
  await choose(12);
  assert.equal(await p.innerText('#mrDatePreview time'),'2027-12-10');await shot('year');
  await p.fill('#mrStartValue','2098-12-11');await save();
  await select('known');
  for(const i of [0,3]){
   await click(row(i));
   assert.equal(await p.inputValue('#mrStartValue'),'2098-12-11');
   assert(await p.isChecked('#mrTerm input[value="12"]'));
   assert.equal(await p.innerText('#mrDatePreview time'),'2099-12-10');
   assert(await p.isDisabled('#mrDateSave'));
   await p.check('#mrDateClear');await save();
  }
  await select('unknown');
  for(const i of [0,3])await p.check('.mchk[data-id=x'+i+']');
  await click('#mrDateSelected');await choose(0);
  await p.fill('#mrDateValue','2026-12-18');await shot('multi-input');await save();
  assert.deepEqual((await ids()).sort(),['x5','x6']);
  await click(row(5));await p.fill('#mrStartValue','2026-11-11');
  await p.evaluate(()=>__periods.x5={end:'2027-04-16',state:'active'});
  await click('#mrDateSave');await p.waitForSelector('#mrDateError:not(:empty)');
  await click('#mrDateCancel');await select('all');
  assert.equal(await p.locator(row(5)).count(),0);
  const expected=JSON.parse(before);
  for(const i of [0,3])expected[0].find(s=>s.phone_norm===expected[1][i].phone).valid_until='2026-12-18';
  assert.deepEqual(JSON.parse(await dates()),expected);
  assert.equal(await p.innerText('#mrStudents'),'3');
  console.log('수강 종료일 단건·복수·수정·초기화·충돌·혜택 동기화',w);
 }finally{await p.close()}
};
