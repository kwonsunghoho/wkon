// 375px와 1280px마다 독립적인 로컬 DB를 띄워 실제 서버 호출 없이 검증한다.
const {spawn}=require('node:child_process');
const {chromium}=require('playwright'),assert=require('node:assert/strict');
(async()=>{
const b=await chromium.launch({channel:'msedge',headless:true});
try{
for(const width of [375,1280]){
const port=width===375?5543:5544,url='http://127.0.0.1:'+port+'/';
const child=spawn(process.execPath,['scripts/operations-flow-preview.mjs'],{
 env:{...process.env,PORT:String(port),MONC_SAMPLE_CENTER:'1',MONC_SAMPLE_TEAM:'1',MONC_SAMPLE_TIMES:'1'},stdio:['ignore','pipe','inherit'],windowsHide:true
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
const click=async t=>p.getByRole('button',{name:t,exact:true}).first().click();
const visit=async(role,tab)=>{await p.goto(url+'operations.html?role='+role+'#'+tab);await p.waitForSelector('.oc-block');};
const saved=async t=>{await p.locator('#ocForm').getByRole('button',{name:t,exact:true}).click();await p.waitForSelector('#opsDialog',{state:'hidden'});await p.waitForSelector('#opsTools:not([aria-busy])');};
const fits=async()=>assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth&&[...document.querySelectorAll('dialog[open]')].every(x=>x.scrollWidth<=x.clientWidth+1)));
await visit(0,'learn');await fits();
await click('검토');await fits();await saved('교육 승인 및 직무 권한 열기');
await visit(2,'learn');
assert.ok((await p.locator('.oc-line:has-text("카드 결제")').innerText()).includes('이수 완료'));
await click('시작');await fits();
for(const el of await p.locator('#ocForm input[type=checkbox]').all())await el.check();
await p.locator('#ocForm button').click();await p.waitForSelector('#opsDialog',{state:'hidden'});
await visit(0,'learn');await click('매뉴얼');await click('새 매뉴얼');
await p.fill('#ocForm [name=title]','수업 홍보');await p.fill('[name=instructions]','자료 확인');
await p.fill('[name=steps]','원고 확인\n검토 요청');await p.selectOption('#ocWeight','5');
await saved('매뉴얼 저장');
await p.locator('.oc-line:has-text("수업 홍보") button').click();
await click('버전 이력');await p.waitForSelector('#opsDialog details');await p.click('#opsClose');
await click('반복 배정');await click('새 반복 업무');await fits();await p.fill('#ocForm [name=title]','반복 확인');
await p.selectOption('#ocChannel','youtube');assert.ok((await p.locator('#ocGuide option:checked').innerText()).includes('콘텐츠'));await p.fill('#ocMatch input','면접 연습');
await p.check('[name=days][value="3"]');await fits();
await p.locator('#opsDialog').evaluate(el=>el.scrollTop=0);
if(process.env.MONC_TERM_SHOTS)await p.screenshot({path:require('node:path').join(process.env.MONC_TERM_SHOTS,'hub-routine'+width+'.png')});
await saved('반복 업무 저장');
await p.locator('.oc-line:has-text("반복 확인") button').click();await saved('배정 일시 정지');
await visit(0,'report');await fits();await click('검토');await saved('실적 인정');
await click('실적 연결');await p.fill('[name=receipt]','TEST-NEW');await p.selectOption('#ocCounselor',{index:1});await p.fill('[name=amount]','120000');await fits();await saved('실적 연결');
await p.locator('.oc-line:has-text("TEST-NEW") button').click();await p.fill('[name=amount]','120000');await saved('실적에 반영');
await p.waitForSelector('.oc-line:has-text("TEST-NEW"):has-text("전액 환불")');
for(const t of ['일간','주간','월간']){await click(t);await p.waitForSelector('.oc-banner:has-text("'+t+'")');await fits();}
await visit(3,'report');await fits();
assert.equal(await p.locator('[data-center=sale],[data-center=accept]').count(),0);
assert.deepEqual(errors,[]);console.log(width,'교육 승인·본인 이수·매뉴얼·반복 배정·월간 승인·환불·보고 공개 범위 통과');
await p.close();
}finally{child.kill()}
}
}finally{await b.close()}
})().catch(e=>{console.error(e);process.exitCode=1})
