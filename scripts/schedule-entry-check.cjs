// 실제 운영 일정을 변경하지 않고 다른 직원의 조회 결과까지 확인한다.
const assert=require('node:assert/strict');
module.exports=async function({f,p,base,shot,errors,req}){
 const start='2027-05-07',end='2027-05-08',reason='대체 휴무 · 다음 근무일에 복귀합니다.';
 const shared=async()=> (await f.op(3,'schedule_team',{start,end})).days;
 const closed=()=>p.waitForSelector('#opsDialog',{state:'hidden'});
 const visible=s=>p.waitForSelector(s);
 const day=d=>'#calHome [data-cal-date="2027-05-0'+d+'"]';
 await req(0,'schedule_save',{title:'이전 외부일정',dates:[start],category:'외부일정',staff_ids:[],expected:[]});
 const view=v=>'#scheduleViews [data-schedule-view="'+v+'"]';
 const fits=async()=>assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth&&
  [...document.querySelectorAll('.schedule-actions>button,.schedule-actions summary')].every(b=>{
   const r=b.getBoundingClientRect();return r.left>=0&&r.right<=innerWidth&&r.top>=0&&r.bottom<innerHeight;
  })));
 for(const width of [375,1440,320,768]){
  await p.setViewportSize({width,height:width===375?812:900});
  await p.goto(base+'operations.html?width='+width+'#calendar');await visible('#calHome .grid');
  await fits();await shot('schedule-'+width);
  await p.click(day(7));
  await p.click(view('week'));await p.click(view('staff'));await visible('[data-unit=day]');
  await p.click(view('slots'));await visible('#opWeeks');
  for(const mode of ['staff','week','month']){
   await p.goBack();await visible(view(mode)+'[aria-pressed=true]');await fits();
   assert.equal(await p.evaluate(()=>history.state.calendarDate),start);
  }
  await p.goBack();await visible(day(6)+'[aria-pressed=true]');
  await p.click('#calHome .entry:has-text("보이스 수업")');await p.click('#opEditEvent');
  await visible('#opEventForm');await p.goBack();await visible('#opEditEvent');
  await p.click('#opsClose');await closed();
  await p.click(day(7));await p.click('#opAddEvent');
  assert.equal(await p.inputValue('#opEventForm [name=start]'),start);
  await p.goBack();await closed();await visible(day(7)+'[aria-pressed=true]');
  await p.click('#calHome .entry:has-text("이전 외부일정")');await p.click('#opEditEvent');
  assert.equal(await p.inputValue('#efCategory'),'외부일정');
  await p.click('#opsClose');await closed();
  await p.click('#calHome .new');await p.click('[data-add=event]');
  await visible('#opEventForm');await shot('previous-'+width);
  await p.click('#opsBack');await visible('.cal-add');await p.click('[data-add=off]');
  await visible('#tmForm');await p.goBack();await visible('.cal-add');await p.goBack();await closed();
  await p.click('#tmShare');await p.fill('#tmReason textarea',reason);
  await p.check('#tmForm [value=early]');assert.equal(await p.isVisible('#tmReason'),false);
  assert.equal(await p.evaluate(()=>new FormData(document.querySelector('#tmForm')).has('reason')),false);
  await p.check('#tmForm [value=off]');await p.fill('#tmForm [name=end]',end);
  await p.click('#opsDialogTitle');await shot('share-'+width);
  await p.click('#tmForm .primary');await closed();await visible('#calHome .shared-reason');
  await req(1,'schedule_share',{start,end:start,kind:'field',reason:'거래처 방문'});
  await req(2,'schedule_share',{start:end,end,kind:'off'});
  await p.reload();await visible(day(7)+' .staff-mark');
  for(const mode of ['month','week','month']){
   await p.click(view(mode));
   const marks=p.locator(day(7)+' .staff-mark');
   assert.deepEqual((await marks.allTextContents()).sort(),['신다은 외근','한지우 휴무']);
   assert.match(await p.getAttribute(day(7),'aria-label'),/한지우 휴무/);
   assert.deepEqual((await p.locator(day(8)+' .staff-mark').allTextContents()).sort(),['윤서진 휴무','한지우 휴무']);
   assert.ok(await marks.evaluateAll(xs=>xs.every(x=>x.offsetHeight>0&&x.scrollWidth<=x.clientWidth)));
   await fits();if(mode==='month')await shot('names-'+width);
  }
  await p.click('#calHome [data-cal=self]');
  assert.deepEqual(await p.locator(day(7)+' .staff-mark').allTextContents(),['한지우 휴무']);
  await p.click('#calHome [data-cal=team]');
  const colleague=(await shared()).find(x=>x.owner_id===f.staff[1]&&x.day===start);
  await req(1,'schedule_unshare',{id:colleague.id});
  await req(2,'schedule_unshare',{id:(await shared()).find(x=>x.owner_id===f.staff[2]&&x.day===end).id});
  await p.reload();await visible('#calHome .shared-reason');
  await p.click('#calHome .entry[data-cover]');await visible('.tm-reason');
  assert.equal(await p.textContent('.tm-reason p'),reason);
  await shot('detail-'+width);
  const rows=(await shared()).filter(x=>x.owner_id===f.staff[0]);
  assert.deepEqual(rows.map(x=>[x.day,x.reason]),[[start,reason],[end,reason]]);
  await p.click('#tmRemove');await closed();
  assert.equal((await shared()).some(x=>x.id===rows[0].id),false);
  await req(0,'schedule_unshare',{id:rows[1].id});
  await p.click('#opAddEvent');
  const title='팀 일정 등록 '+width;
  assert.equal(await p.locator('#efCategory option[value="외부일정"]').count(),0);
  await p.fill('#opEventForm [name=title]',title);
  await p.selectOption('#efCategory','기타');
  await p.click('#opEventForm .primary');
  assert.match(await p.innerText('#efPreview'),/1건 적용: 2027-05-07/);
  await p.click('#opEventForm .primary');await closed();
  await visible('#calHome .entry:has-text("'+title+'")');
  await p.reload();await visible('#calHome .entry:has-text("'+title+'")');
  assert.equal(await p.locator('#calHome .entry:has-text("'+title+'")').count(),1);
  const entry='#calHome .entry:has-text("'+title+'")';
  await p.click(entry);await visible('#opArchiveEvent');await p.click('#opArchiveEvent');await closed();
  await p.waitForSelector(entry,{state:'hidden'});
  await p.click('#scheduleViews summary');await p.click('#tmArchive');
  const stored='.ops-archive button:has-text("'+title+'")';
  await visible(stored);await shot('archive-'+width);
  await p.click(stored);await visible('#opArchiveEvent');
  assert.equal(await p.innerText('#opArchiveEvent'),'일정 복원');
  await p.click('#opsBack');await visible(stored);await p.click(stored);
  await p.click('#opArchiveEvent');await closed();await visible(entry);
  console.log(width,'스케줄 이동·등록·휴무 공유·타 직원 조회·취소 정상');
 }
 const save=(kind,reason)=>req(0,'schedule_share',{start,end:start,kind,reason});
 await assert.rejects(save('off','가'.repeat(201)),/reason_too_long/);
 for(const [kind,value,expected] of [['off','   ',null],['early','숨김',null],['field',' 미팅 ','미팅'],['trip','출장','출장']]){
  await save(kind,value);
  const row=(await shared()).find(x=>x.owner_id===f.staff[0]);
  assert.equal(row.reason,expected);
  await assert.rejects(save(kind,value),/already_shared/);
  await assert.rejects(req(3,'schedule_unshare',{id:row.id}));
  await req(0,'schedule_unshare',{id:row.id});
 }
 assert.deepEqual(errors,[]);
 console.log('선택 입력·글자 수·탄력근무·중복 등록·타인 취소 방지 정상');
};
