// 관리자 테스트의 격리된 가상 회원과 운영 호출 차단 경로를 재사용한다.
const assert=require('node:assert/strict');
function seedPrograms(d) {
 const day=n=>new Date(Date.now()+86400000*n).toISOString().slice(0,10);
 d.challenge_rounds=[['voice',12],['expression',7],['voice',11],['answer',5]].map(([challenge,round],i)=>({
  id:'round-'+i,challenge,round,weekly_voice:i===0,recruit_start:day(i===2?-90:-4),recruit_end:day(i===2?-74:5),program_start:day(i===2?-73:6)
 }));
 d.special_lectures=['영상 면접 실전 특강','객실 승무원 영어 면접','영상 면접 실전 특강'].map((title,i)=>({
  id:'l'+i,title,price:40000,capacity:18,visible:true,lecture_date:day(i===2?-40:9),recruit_start:day(-3),recruit_end:day(i===2?-44:7)
 }));
 d.lecture_slots=[14,17].map((h,i)=>({id:'s'+i,slot_date:day(9),start_time:h+':00',end_time:(h+2)+':00',capacity:9,lecture_id:'l0'}));
 const names=['김서연','이하은','정민서','박소윤','최유진','한지우','윤지안','백수빈'];
 const app=(i,details)=>({id:'row-'+i,name:names[i%8],phone:'0100000'+(9210+i),paid:false,refunded:false,wonder_included:false,total_price:40000,payment_id:'pay'+i,paid_amount:40000,pay_method:'kakaopay',payment_status:'paid',created_at:new Date(Date.now()-[9,54,146,435,1437,2463,3405,82000][i%8]*60000).toISOString(),...details});
 d.applications=names.map((_,i)=>app(i,{
   challenges:[{challenge:'voice',round:i===6?11:'12'},{challenge:'expression',round:i===6?7:6}],
   payment_status:['paid','free','paid','pending','paid','refunded','paid','paid'][i],
   ...(i===2?{payment_status:'pending',paid:true}:{}),
   ...([1,2,3].includes(i)?{paid_amount:null,payment_id:null,pay_method:null}:{}),
   refunded_amount:i===5?40000:0,
   challenge_starts:i===4?{voice:{booked:12}}:undefined
 }));
 d.applications.push(...names.slice(0,6).map((_,i)=>app(i+8,{
  lecture_id:'l0',challenges:[{type:'lecture',lecture_id:'l0',name:'영상 면접 실전 특강',slot_id:i===3?'s1':'s0'}],
  slot_ids:i===0?['s0','s1']:undefined,slot_id:i===3?'s1':'s0',
  payment_status:['paid','free','pending','paid','cancelled','partial_refunded'][i],
  paid_amount:[80000,null,null,40000,0,40000][i],
  ...([1,2].includes(i)?{payment_id:null,pay_method:null}:{}),refunded_amount:i===5?12000:0
 })),app(14,{lecture_id:'l2',challenges:[],paid:true,payment_id:null,pay_method:null,payment_status:'pending',refunded:true,paid_amount:0}));
 // 명단의 복사본을 서버 상태와 분리해 다른 직원의 선처리와 거절 응답을 재현한다.
 window.__bankRows=d.applications;
 d.applications.forEach((a,i)=>{a.member_id='x'+(i%8)});
 d.applications[9].member_id='x0';
 d.applications[11].member_id='x4';
 d.applications[11].phone=d.members[4].phone;
 d.applications[12].member_id='x6';
 // 0원 대기 네 건 중 한 건은 번호만 일치한다. 기존 무료 11건과 구분한다.
 for(let i=0;i<15;i++) {
   const n=i===3?4:i%2?3:0;
   d.applications.push(app(100+i,{created_at:new Date(Date.now()-i*60000).toISOString(),lecture_id:'l1',member_id:'x'+n,phone:d.members[n].phone,
     challenges:[{type:'lecture',lecture_id:'l1',name:d.special_lectures[1].title}],
     total_price:0,payment_status:i<4?'pending':'free',payment_id:null,paid_amount:null,pay_method:null,refunded_amount:0}));
 }
 window.__bankChanges=[];
 window.__bankTest=(patch,rows)=>{
   window.__bankChanges.push([patch,rows.map(a=>a.id)]);
   if(window.__bankFail)return {code:window.__bankFail};
 };
 window.__onlineOrders=[{payment_id:'order-1',amount:120000,course_id:'expression-advanced',memberName:'김서연',memberPhone:'01000009210',state:'paid',created_at:new Date().toISOString(),title:'예시 강의'},
  {payment_id:'order-2',course_id:'other',memberName:'다른 과정 회원',state:'paid'}];
}
async function check(b,w,open,tag){
 const p=await open(b,w,'admin.html?tab=rounds',true,seedPrograms);
 try{
  p.setDefaultTimeout(6500);
  await p.setViewportSize({width:w,height:w<400?812:900});
  const dlg=p.locator('#programRoster'),rows=dlg.locator('li');
  const wait=async n=>{await p.waitForFunction(n=>document.querySelectorAll('#programRoster li').length===n,n);};
  const close=async()=>{await dlg.locator('.pr-close').click();await p.waitForFunction(()=>!history.state?.programRoster)};
  const shot=async(name,selector='#programRoster')=>{
   await p.evaluate(()=>document.fonts.ready);
   const issues=await p.evaluate(s=>[...document.querySelectorAll(s+' button,'+s+' li,'+s+' .ri-actions')].filter(e=>e.offsetWidth&&(e.getBoundingClientRect().right>innerWidth+1||e.scrollWidth>e.clientWidth+1)).map(e=>e.outerHTML.slice(0,80)),selector);
   assert.deepEqual(issues,[],name+' '+w);
   if(tag)await p.screenshot({path:tag+'/'+name+w+'.png',animations:'disabled'});
  };
  const first=p.locator('#roundList [data-code=voice][data-round="12"]');
  await first.waitFor();await first.evaluate(e=>e.scrollIntoView({block:'center',behavior:'instant'}));
  await shot('rounds','#roundList');
  assert.deepEqual(await first.evaluate(e=>Array.from(e.closest('.round-item').querySelectorAll('.pr-summary span'),s=>s.textContent)),['신청 7건','결제 완료 4','미결제 1','무료·포함 1','취소·환불 1']);
  const y=await p.evaluate(()=>window.scrollY);await first.click();await wait(7);await shot('challenge');
  assert(!await dlg.getByText('윤지안').count());
  const byName=name=>rows.filter({hasText:name});
  assert.match(await byName('최유진').innerText(),/결제 완료[\s\S]*기수 미확정/);
  assert.match(await byName('김서연').innerText(),/카카오페이[\s\S]*묶음 주문 40,000원/);
  assert.match(await byName('정민서').innerText(),/입금 완료[\s\S]*계좌이체/);
  const transfer=(name,action)=>byName(name).getByRole('button',{name:action,exact:true});
  const info=dlg.locator('.pr-info');
  assert.equal(await dlg.locator('.pr-transfer').count(),2);
  await p.evaluate(()=>{window.confirm=text=>{window.lastPrompt=text;return window.bankOK===true}});
  await transfer('박소윤','입금 확인').click();
  assert.match(await p.evaluate(()=>window.lastPrompt),/묶음 주문의 모든 프로그램/);
  assert.deepEqual(await p.evaluate(()=>window.__bankChanges),[]);
  await p.evaluate(()=>{window.bankOK=true});
  await dlg.locator('[data-group="4"]').click();await wait(1);assert.equal(await rows.locator('.pr-amount').count(),0);assert.equal(await rows.locator('.pr-student').innerText(),'승인 대기');
  await dlg.locator('[data-group="3"]').click();await wait(1);assert.match(await rows.innerText(),/환불 완료/);
  await dlg.locator('[data-group="2"]').click();await wait(1);assert.match(await rows.innerText(),/미입금/);
  assert.equal(await rows.locator('.pr-student').innerText(),'재학생');
  await shot('transfer');
  await transfer('박소윤','입금 확인').click();
  await info.getByText(/입금 확인 완료/).waitFor();
  assert.equal(await rows.count(),0);
  assert.equal(await dlg.locator('select').inputValue(),'12');
  assert.match(await first.evaluate(e=>e.closest('.round-item').innerText),/결제 완료 5/);
  await dlg.locator('[data-group="1"]').click();await wait(5);
  await dlg.locator('input').fill('박소윤');await wait(1);
  assert.equal(await rows.locator('.pr-student').innerText(),'재학생');
  await shot('paid');
  await transfer('박소윤','입금 확인 취소').click();
  await info.getByText(/입금 확인 취소 완료/).waitFor();
  assert.match(await p.evaluate(()=>window.lastPrompt),/실제 환불이나 신청 취소는 진행되지 않습니다/);
  assert.deepEqual(await p.evaluate(()=>window.__bankChanges),[[{paid:true},['row-3']],[{paid:false},['row-3']]]);
  assert.equal(await dlg.locator('input').inputValue(),'박소윤');
  await dlg.locator('input').fill('');
  await dlg.locator('[data-group="0"]').click();await wait(7);
  await dlg.locator('input').fill('010-0000-9217');await wait(1);assert.match(await rows.innerText(),/백수빈/);
  await dlg.locator('input').fill('');await dlg.locator('select').selectOption('11');await wait(1);assert.match(await rows.innerText(),/윤지안/);
  await p.goBack();await dlg.waitFor({state:'hidden'});assert(await first.isVisible());assert(Math.abs(await p.evaluate(()=>window.scrollY)-y)<3);
  await p.goForward();await wait(7);await close();
  await p.click('.rl-past summary');await p.click('#roundList [data-code=voice][data-round="11"]');await wait(1);await close();
  assert(await p.locator('.rl-past').evaluate(e=>e.open));
  await p.click('#roundList [data-code=expression][data-round="7"]');await wait(1);assert.match(await rows.innerText(),/윤지안/);await close();
  await p.click('#roundList [data-code=answer][data-round="5"]');await dlg.getByText('아직 신청 내역이 없습니다.').waitFor();await close();
  await p.evaluate(()=>activateTab('lectures'));
  const lecture=p.locator('[data-lecture=l0].pr-open');await lecture.waitFor();
  await lecture.evaluate(e=>e.scrollIntoView({block:'center',behavior:'instant'}));await shot('lectures','#lectureList');
  await lecture.click();await wait(6);await shot('lecture');
  assert.deepEqual(await rows.locator('.pr-student').allInnerTexts(),['재학생','재학생','기간 만료','번호 일치','미등록','미등록']);
  assert.match(await info.innerText(),/재학생 2건/);
  assert.equal(await dlg.locator('.pr-transfer').count(),1);
  await dlg.locator('input').fill('정민서');await wait(1);
  await transfer('정민서','입금 확인').click();
  await info.getByText(/입금 확인 완료/).waitFor();
  await dlg.locator('.pr-sync').click();await wait(1);
  await transfer('정민서','입금 확인 취소').click();
  await info.getByText(/입금 확인 취소 완료/).waitFor();
  await p.evaluate(()=>window.__bankFail='42501');
  await transfer('정민서','입금 확인').click();await info.getByText(/권한/).waitFor();
  assert.equal(await transfer('정민서','입금 확인').count(),1);
  await p.evaluate(()=>{window.__bankFail=null;window.__bankRows.find(x=>x.id==='row-10').refunded=true});
  await transfer('정민서','입금 확인').click();await info.getByText(/저장하지 않았습니다/).waitFor();
  assert.equal(await dlg.locator('.pr-transfer').count(),0);
  assert.deepEqual(await p.evaluate(()=>window.__bankChanges.at(-1)),[{paid:true},[]]);
  await p.evaluate(()=>Object.assign(window.__bankRows.find(x=>x.id==='row-10'),{refunded:false,total_price:0}));
  await dlg.locator('.pr-sync').click();await wait(1);
  await shot('check-price');
  assert.match(await rows.innerText(),/금액 확인/);assert.doesNotMatch(await rows.innerText(),/미입금/);
  assert.equal(await dlg.locator('.pr-student-free').count(),1);
  assert.equal(await dlg.locator('.pr-transfer').count(),0);
  await p.evaluate(()=>Object.assign(window.__bankRows.find(x=>x.id==='row-10'),{total_price:40000,pay_method:'tosspay'}));
  await dlg.locator('.pr-sync').click();await wait(1);
  assert.equal(await dlg.locator('.pr-transfer').count(),0);
  await p.evaluate(()=>window.__bankRows.find(x=>x.id==='row-10').pay_method=null);
  await dlg.locator('.pr-sync').click();await transfer('정민서','입금 확인').waitFor();
  await dlg.locator('input').fill('');await wait(6);
  assert.match(await byName('한지우').innerText(),/부분 환불[\s\S]*12,000원 환불 · 잔액 28,000원/);
  await dlg.locator('select').selectOption({index:2});await wait(2);
  assert.match(await rows.first().innerText(),/김서연/);
  await p.keyboard.press('Escape');await p.waitForFunction(()=>!history.state?.programRoster);
  await p.click('#lec-group-ended summary');await p.click('[data-lecture=l2].pr-open');await wait(1);
  assert.match(await rows.innerText(),/윤지안/);assert.match(await rows.innerText(),/환불 완료/);await close();assert(await p.locator('#lec-group-ended').evaluate(e=>e.open));
  await p.click('[data-lecture=l1].pr-open');await wait(15);
  const free=dlg.getByRole('button',{name:'재학생 무료 처리',exact:true});
  assert.equal(await free.count(),4);
  await dlg.locator('[data-group="2"]').click();await wait(4);
  await shot('student-free');
  const exception=rows.filter({hasText:'번호 일치'}).getByRole('button',{name:'재학생 무료 처리'});
  await p.evaluate(()=>{window.bankOK=false;window.__bankChanges=[]});
  await exception.click();
  assert.match(await p.evaluate(()=>window.lastPrompt),/직접 확인/);
  assert.deepEqual(await p.evaluate(()=>window.__bankChanges),[]);
  await p.evaluate(()=>{window.bankOK=true;window.__bankFail='42501'});
  await exception.click();await info.getByText(/권한/).waitFor();
  assert.equal(await free.count(),4);
  await p.evaluate(()=>window.__bankFail=null);
  await exception.click();await wait(3);
  assert.match(await info.innerText(),/재학생 무료 처리 완료/);
  assert.deepEqual(await p.evaluate(()=>window.__bankChanges.at(-1)),[{payment_status:'free'},['row-103']]);
  assert.match(await dlg.locator('[data-group="4"]').innerText(),/12/);
  await p.evaluate(()=>window.__bankRows.find(r=>r.id==='row-100').paid=true);
  await rows.filter({hasText:'최유진'}).getByRole('button',{name:'재학생 무료 처리'}).click();
  await info.getByText(/저장하지 않았습니다/).waitFor();
  assert.deepEqual(await p.evaluate(()=>window.__bankChanges.at(-1)),[{payment_status:'free'},[]]);
  await p.evaluate(()=>window.__bankRows.find(r=>r.id==='row-100').paid=false);
  await dlg.locator('.pr-sync').click();await wait(3);
  for(const left of [2,1,0]){await free.first().click();await wait(left)}
  await dlg.locator('[data-group="4"]').click();await wait(15);
  assert.equal(await dlg.locator('.pr-action').count(),0);
  await dlg.locator('.pr-sync').click();await wait(15);
  assert.equal(await rows.filter({hasText:'번호 일치'}).count(),1);
  await shot('student-done');await close();
  await p.evaluate(()=>activateTab('apps'));await p.click('#afKind [data-kind=lecture]');await p.selectOption('#afSub','l1');
  await p.waitForFunction(()=>document.querySelectorAll('#appsBody .apl-row [data-field=free][aria-pressed=true]').length===15);
  await p.evaluate(()=>activateTab('onlinecourses'));await p.click('.pr-open[data-program=online]');await wait(1);
  assert.match(await rows.innerText(),/김서연/);assert.match(await rows.innerText(),/120,000원/);await shot('online');assert.equal(await dlg.locator('.pr-transfer').count(),0);await close();
  await p.evaluate(()=>activateTab('lectures'));
  await lecture.click();await wait(6);
  await p.evaluate(()=>{window.oldFrom=MONC.sb.from;MONC.sb.from=k=>{if(k==='academy_students')throw Error('offline');return window.oldFrom(k)}});
  await dlg.locator('.pr-sync').click();await wait(6);
  assert.equal(await dlg.getByText('조회 불가',{exact:true}).count(),6);
  await p.evaluate(()=>MONC.sb.from=window.oldFrom);
  await p.evaluate(()=>{window.oldFrom=MONC.sb.from;MONC.sb.from=k=>{if(k==='applications')throw Error('offline');return window.oldFrom(k)}});
  await dlg.locator('.pr-sync').click();await dlg.getByRole('alert').waitFor();
  assert.equal(await rows.count(),0);
  await p.evaluate(()=>MONC.sb.from=window.oldFrom);
  await dlg.locator('.pr-sync').click();await wait(6);
  assert.equal(await dlg.locator('button:has-text("삭제"),button:has-text("환불 처리")').count(),0);
  await close();
  await lecture.click();await wait(6);
  const previousWrites=await p.evaluate(()=>window.__bankChanges.length);
  await p.evaluate(()=>{MONC.getSession=async()=>({user:{id:'another'}})});
  await transfer('정민서','입금 확인').click();
  await dlg.waitFor({state:'hidden'});await p.waitForFunction(()=>!history.state?.programRoster);
  assert.equal(await p.evaluate(()=>window.__bankChanges.length),previousWrites);
  await lecture.click();await dlg.getByRole('alert').waitFor();assert.equal(await rows.count(),0);
  await close();
  console.log(w,'금액 확인 4건·재학생 무료 처리·운영 대조·입금 확인·확인 취소·동시 처리·거절·챌린지 기수·중복 종목·기간·상태·검색·복귀·특강 회차·같은 이름의 특강·온라인 과정 확인');
 }catch(e){console.log((await p.locator('body').innerText()).slice(-390));throw e;}
 finally{await p.close()}
}
module.exports=check;
