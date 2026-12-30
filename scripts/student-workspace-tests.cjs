// 외부 통신이 차단된 회원 화면에서 동명이인·반 미배정·승인·수료·카드 연결을 확인한다.
const assert=require('node:assert/strict');
module.exports=async function test(browser,w,open,tag){
 const p=await open(browser,w,'admin.html?tab=members&focus=all',true,d=>{
  window.__accessTest=d;
  d.members[3].name=d.members[0].name;
  for(const s of d.academy_students)s.member_id=null;
  window.__periods={x0:{state:'active',end:'2099-01-01',courses:1},x2:{state:'ended',end:'2000-01-01',courses:0}};
  window.__completionState='missing';
  window.__cardTest=b=>{
   if(b.p_action==='list')return {data:{can_write:true,entries:{
    [d.members[0].phone]:{id:'x0',state:'course',revision:1},
    [d.members[3].phone]:{id:'x3',state:window.__completionState,revision:1}
   }}};
   if(b.p_member!=='x3'||!['record','revoke'].includes(b.p_action))throw Error('잘못된 수료 변경');
   window.__completionState=b.p_action==='record'?'manual':'missing';
   return {data:{ok:true}};
  };
  window.__schoolTest=(action,p)=>{
   if(action==='bootstrap')return {teacher:true,register:true,stage3:true,plan_class:true,courses:[],enrollments:[],staff:[]};
   if(action==='student_center')return {register:true,today:'2027-01-09',students:[{name:'김서연',member:'x0',classes:[
    {title:'금요일 정규반',id:'class-1',course:'a',starts:'2027-01-01',ends:'2027-06-30',book:true,archive:true,total:3,sent:2,late:1,last:'2027-01-09',
     missing:[{title:'모의면접',due:'2027-01-04'}],pending:[{task:'talk',title:'과제',at:'2027-01-06'}]}]}],
     unplaced:[],[window.__completionState==='manual'?'reassignable':'unplaced']:[{name:'김서연',tail:'4830',member:'x3',until:'2099-01-01'}]};
   if(action==='term_board'&&p.desk==='consult'&&p.card_member!=='x0')throw Error('학생 연결 오류');
   if(action==='term_board')return {simple:true,consult_ready:true,consult:true,terms:[{track:'regular',course_id:'t',title:'화요일 정규반',starts:'2098-01-02',lessons:[{day:'2098-02-01'}]}],cases:[]};
   return [];
  };
 });
 try{
  p.setDefaultTimeout(5500);
  const click=s=>p.click(s), wait=s=>p.waitForSelector(s), tab=k=>click('[data-school='+k+']');
  const ids=()=>p.locator('#mlist .minfo').evaluateAll(ns=>ns.map(n=>n.dataset.id).sort());
  const shot=async name=>{
   await p.evaluate(()=>document.fonts.ready);
   if(tag)await p.screenshot({path:tag+'/'+name+w+'.png',animations:'disabled'});
   const overflow=await p.evaluate(()=>[...document.querySelectorAll('#schoolHead *,#schoolCard *,#layout button,#layout .mr-tools,#staffNav nav')].filter(e=>e.offsetWidth&&(e.getBoundingClientRect().right>innerWidth+1||e.getBoundingClientRect().left< -1||e.scrollWidth>e.clientWidth+2)).map(e=>[e.tagName,e.id,e.className,e.innerText.slice(0,16)]));
   assert.deepEqual(overflow,[],JSON.stringify(overflow));
   assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
  };
  await wait('#group-classes');
  assert(!await p.isVisible('[data-fold=stuFold]'));
  await click('#group-members');
  assert.equal(await p.locator('#staffPanel [data-route="members/enrolled"],#staffPanel [data-route="members/students"]').count(),0);
  await click('#group-classes');await wait('#staffPanel [data-route="members/enrolled"]');
  assert.equal(await p.locator('#staffPanel a[href$="#students"]').count(),0);
  await click('#staffPanel [data-route="members/enrolled"]');await wait('#schoolStatus');
  await wait('#mlist .minfo[data-id=x0]');await wait('#group-classes[aria-current=page]');
  assert.deepEqual(await ids(),['x0','x3']);
  await shot('all');
  await p.selectOption('#mrSort','priority');
  await p.selectOption('#schoolStatus','missing');assert.deepEqual(await ids(),['x0']);
  await p.selectOption('#schoolStatus','');await p.selectOption('#mrSort','expiry');
  await p.fill('#search','금요일');assert.deepEqual(await ids(),['x0']);await p.fill('#search','');
  await tab('pending');await wait('#stuList .pend');assert.equal(await p.locator('#stuList .stu-row').count(),1);
  await shot('pending');
  await tab('ended');assert.deepEqual(await ids(),['x2']);
  await tab('complete');assert.deepEqual(await ids(),['x0']);await click('#mlist .minfo');
  await wait('#schoolCard [data-lesson=book]');await wait('#schoolCard [data-lesson=archive]');
  await wait('#schoolCard [data-lesson=work]');await shot('card');
  await click('#schoolCard [data-lesson=consult]');
  await p.frameLocator('#schoolTool iframe').getByText('연결된 상담·결제').waitFor({timeout:7000});
  await click('#schoolTool button');await wait('#schoolCard [data-lesson=work]');
  await click('#mrClose');
  await tab('unplaced');assert.deepEqual(await ids(),['x3']);await click('#mlist .minfo');await wait('#schoolCard [data-lesson=assign]');
  assert.equal(await p.locator('#schoolCard [data-lesson=book]').count(),0);
  await click('#schoolCard [data-lesson=assign]');
  const frame=p.frameLocator('#schoolTool iframe');
  await frame.locator('.sc-pick select').waitFor({timeout:6500});await shot('assign');
  await click('#schoolTool button');await wait('#schoolCard [data-lesson=assign]');
  const before=await p.evaluate(()=>JSON.stringify(__accessTest.academy_students));
  const toggle=async()=>{
   await click('#mrDetailAccess [data-card=completion]');await click('#stuCompletionDialog [data-save]');
   await p.waitForSelector('#stuCompletionDialog',{state:'hidden'});
  };
  await toggle();
  await wait('#schoolCard [data-lesson=assign]:has-text("새 반 배정")');
  assert.equal(await p.innerText('[data-school=unplaced] b'),'0');
  assert.equal(await p.innerText('[data-school=complete] b'),'2');
  assert.deepEqual(await ids(),[]);
  await click('#mrClose');await tab('complete');assert.deepEqual(await ids(),['x0','x3']);
  assert.match(await p.innerText('#mlist [data-id=x3] .mr-class'),/8주 수료/);
  assert.doesNotMatch(await p.innerText('#mlist'),/반 미배정/);
  await click('#mlist .minfo[data-id=x3]');await click('#schoolCard [data-lesson=assign]');
  await frame.locator('.sc-pick select').waitFor({timeout:6500});
  await click('#schoolTool button');await wait('#schoolCard [data-lesson=assign]');
  await toggle();await wait('#schoolCard [data-lesson=assign]:has-text("반 배정")');
  await click('#mrClose');await tab('unplaced');assert.deepEqual(await ids(),['x3']);
  assert.equal(await p.evaluate(()=>JSON.stringify(__accessTest.academy_students)),before);
  await tab('all');await click('[data-fold=stuFold]');await wait('#stuRegister');
  await click('[data-fold=stuFold]');await click('#group-members');await click('#staffPanel [data-route="members/all"]');
  await wait('#group-members[aria-current=page]');assert(!await p.isVisible('#schoolHead'));
  await p.goBack();await wait('#schoolHead');await wait('#group-classes[aria-current=page]');
  console.log('통합 관리 확인',w);
 }finally{await p.close()}
};
