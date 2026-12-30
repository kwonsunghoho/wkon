// 375px와 1280px마다 독립적인 로컬 DB를 띄워 실제 서버 호출 없이 검증한다.
const {spawn}=require('node:child_process');
const {chromium}=require('playwright'),assert=require('node:assert/strict');
(async()=>{
const b=await chromium.launch({channel:'msedge',headless:true});
try{
for(const width of [375,1280]){
const port=width===375?5537:5538,url='http://127.0.0.1:'+port+'/';
const child=spawn(process.execPath,['scripts/operations-flow-preview.mjs'],{
 env:{...process.env,PORT:String(port),MONC_SAMPLE_TEAM:'1',MONC_SAMPLE_TIMES:'1'},stdio:['ignore','pipe','inherit'],windowsHide:true
});
try{
 await new Promise((resolve,reject)=>{
  const timeout=setTimeout(()=>reject(Error('프리뷰 준비 지연')),20000);
  child.once('exit',()=>{clearTimeout(timeout);reject(Error('프리뷰 시작 실패'))});
  child.stdout.on('data',s=>{if(String(s).includes(url)){clearTimeout(timeout);resolve();}});
 });
const p=await b.newPage({viewport:{width,height:width>400?900:812},timezoneId:'Asia/Seoul'});
p.setDefaultTimeout(5500);
const date=new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Seoul'}).format(new Date());
const day=n=>new Date(Date.parse(date)+n*86400000).toISOString().slice(0,10);
await p.clock.setFixedTime(new Date(date+'T16:20:00+09:00'));
const errors=[];p.on('pageerror',e=>errors.push(e.message));await p.route('**/*',r=>r.request().url().startsWith(url)?r.continue():r.abort());
const visit=async(role,tab)=>{await p.goto(url+'operations.html?role='+role+'#'+tab);await p.waitForSelector(tab==='work'?'.job-sheet':'.wk-top')};
await p.route('**/supabase-config.js*',async r=>{
 const res=await r.fetch();
 const src=await res.text();
 const meeting=JSON.stringify([{day:date,name:'김하늘',airline:'kal',stage:'영상 면접',place:'교육장',team:'3조',clock:'15:30',mine:true}]);
 await r.fulfill({response:res,body:src.replace("if(name!=='operations_api')","if(name==='monc_hub_api'&&args.action==='calendar')return {data:"+meeting+"};if(name!=='operations_api')")});
});
await visit(0,'schedule');
await p.waitForSelector('#staffNav [aria-current=page]');
assert.equal(await p.locator('.wk-board .wk-event:has-text("김하늘")').count(),1);
assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
if(process.env.MONC_WEEK_SAMPLE==='1'){
 for(const size of (width===1280?[1280,768]:[375])){
  await p.setViewportSize({width:size,height:size===375?812:900});
  await p.evaluate(()=>document.fonts.ready);await p.mouse.move(0,0);
  await p.screenshot({path:require('node:path').join(process.env.MONC_WEEK_DIR,'MONC_통합일정_'+size+'.png'),fullPage:false});
  assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
 }
 await p.setViewportSize({width,height:width===375?812:900});
}
await p.click('.wk-actions summary');await p.click('#opAddEvent');await p.waitForSelector('#opEventForm');
await p.goBack();await p.waitForSelector('#opsDialog',{state:'hidden'});await p.waitForSelector('.wk-top');
assert.equal(new URL(p.url()).hash,'#schedule');
await p.goForward();await p.waitForSelector('#opEventForm');await p.keyboard.press('Escape');await p.waitForSelector('#opsDialog',{state:'hidden'});
await p.click('#tmFilter');await p.selectOption('#tmWho',{label:'한지우'});await p.waitForSelector('.wk-board tbody tr:only-child',{state:'attached'});
await p.selectOption('#tmWho','');
await p.click('[data-unit=day]');await p.waitForSelector('.tm-agenda :text("김하늘")');
assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
if(process.env.MONC_TERM_SHOTS){
 const original=p.viewportSize();await p.setViewportSize({width,height:1800});
 await p.locator('#opsContent').screenshot({path:require('node:path').join(process.env.MONC_TERM_SHOTS,'hub-calendar'+width+'.png')});
 await p.setViewportSize(original);
}
const share=async kind=>{
 await p.click('.wk-actions summary');await p.click('#tmShare');await p.click('.tm-types input[value='+kind+']');
 await p.fill('#tmForm [name=start]',day(1));await p.fill('#tmForm [name=end]',day(1));await p.click('#tmForm button.primary');
 await p.waitForSelector('#opsDialog',{state:'hidden'});await p.waitForFunction(d=>history.state.calendarDate===d,day(1));
};
await share('off');
await p.waitForSelector('.tm-near button:has-text("한지우 개인 휴무")');
await p.click('.tm-agenda .tm-person:has-text("한지우")');await p.click('#tmRemove');await p.waitForSelector('.tm-near button:has-text("한지우 개인 휴무")',{state:'hidden'});
await p.click('.tm-near button:has-text("이가람 개인 휴무")');await p.click('#tmAll');await p.click('#tmNext');
await p.waitForSelector('#tmCompare');
assert.equal(await p.locator('#tmCompare :disabled[type=radio]').count(),2);
await p.locator('#tmCompare label:has-text("윤서진") input').check();await p.fill('#tmCompare textarea','수업 자료는 공유 폴더에 올렸습니다. 상담 전 신청 내용을 확인해 주세요.');
await p.click('#tmReview');await p.click('#tmReturn');assert.equal(await p.inputValue('#tmCompare textarea'),'수업 자료는 공유 폴더에 올렸습니다. 상담 전 신청 내용을 확인해 주세요.');
await p.click('#tmReview');await p.click('#tmCommit');await p.waitForSelector('#opsMessage:has-text("3건을 인계")');
if(!await p.isVisible('#opDate'))await p.click('#tmFilter');
await p.fill('#opDate',day(5));await p.waitForSelector('.tm-agenda button:has-text("롤플레이"):has-text("윤서진")');
assert.equal(await p.locator('.tm-agenda .ops-card:has-text("윤서진")').count(),2);
await p.click('.tm-agenda button:has-text("롤플레이")');await p.waitForSelector('.ops-history:has-text("이가람 → 윤서진")');await p.click('#opsClose');
for(const view of ['staff','slots','week','month']){
 await p.click('[data-schedule-view='+view+']');await p.waitForSelector('[data-schedule-view='+view+'][aria-pressed=true]');
 assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
}
await visit(1,'work');await p.click('.job-row:has-text("주간 면접 자료")');
await p.waitForSelector('#jobConfirm');await p.waitForSelector('.tm-guide:has-text("이가람 → 윤서진")');await p.waitForSelector('.job-log:has-text("수업 자료는 공유 폴더에 올렸습니다. 상담 전 신청 내용을 확인해 주세요.")');
await p.evaluate(()=>{const d=document.querySelector('dialog');d.scrollTop=0;});await p.mouse.move(0,0);
if(process.env.MONC_QA_OUTPUT)await p.screenshot({path:require('node:path').join(process.env.MONC_QA_OUTPUT,'sreceived'+width+'.png')});
await p.goBack();await p.waitForSelector('#opsDialog',{state:'hidden'});await p.waitForSelector('.job-sheet');
await p.click('.job-row:has-text("주간 면접 자료")');await p.click('#jobConfirm');await p.waitForSelector('[data-transition=doing]');await p.click('#opsClose');
await visit(2,'work');assert.equal(await p.locator('.job-row:has-text("주간 면접 자료")').count(),0);
await visit(2,'schedule');await p.click('.wk-actions summary');await p.click('#tmTransfer');await p.waitForSelector('#tmPick');assert.equal(await p.locator('#tmNext').count(),0);
assert.deepEqual(errors,[]);console.log(width,'휴무 등록·취소, 3건 인계·확인, 권한 및 일정 화면 전환 통과');
await p.close();
}finally{child.kill()}
}
}finally{await b.close()}
})().catch(e=>{console.error(e);process.exitCode=1})
