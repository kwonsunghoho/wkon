// 5521 합성 프리뷰 전용. 운영 호출은 차단한다.
const {chromium}=require('playwright'),assert=require('node:assert/strict');
(async()=>{
const b=await chromium.launch({channel:process.env.MONC_BROWSER||'msedge',headless:true});
try{for(const width of [375,1280]){
const pages=[],errors=[];
for(let role=0;role<3;role++){
 const p=await b.newPage({viewport:{width,height:width===375?812:900},timezoneId:'Asia/Seoul'});
 p.setDefaultTimeout(6500);
 await p.route('**/*',r=>r.request().url().startsWith('http://127.0.0.1:5521/')?r.continue():r.abort());
 p.on('pageerror',e=>{console.log(e.message);errors.push(e.message)});pages.push(p);
 await p.goto('http://127.0.0.1:5521/operations.html?role='+role+'#work');
 await p.waitForSelector('.job-sheet');
}
const [a,v,t]=pages,title='실습 안내 '+width+' '+Date.now();
const row='.job-row:has-text("'+title+'")';
const scope=async(p,k)=>{await p.click('[data-scope='+k+']');await p.waitForSelector('#opsTools:not([aria-busy]) [data-scope='+k+'][aria-pressed=true]');};
const open=async(p)=>{await p.click(row);await p.waitForSelector('.job-detail')};
const close=async p=>{await p.click('#opsClose');await p.waitForSelector('#opsDialog',{state:'hidden'})};
const go=async(p,to)=>p.click('[data-transition='+to+']');
await a.click('#opAddWork');
await a.fill('#opWorkForm [name=title]',title);await a.fill('#opWorkForm [name=body]','실습 자료를 정리합니다.');
await a.selectOption('#wfVisibility','finance');
assert.equal(await a.locator('#opWorkForm .ops-checkrow:visible').count(),2);
await a.selectOption('#wfVisibility','team');
await a.locator('#opWorkForm label:has-text("이가람") input').check();
await a.selectOption('#wfReviewer',{label:'윤서진'});
await a.click('#opWorkForm button.primary');await a.waitForSelector('#opsDialog',{state:'hidden'});
await scope(a,'all');await open(a);assert.equal(await a.locator('#jobConfirm').count(),0);await close(a);
await scope(t,'mine');await open(t);
await t.click('#jobConfirm');await go(t,'doing');await t.fill('#jobResult','제출 결과');await go(t,'review');await t.waitForSelector('.jb-review');await close(t);
await scope(v,'review');await open(v);await v.click('#jobReturn');await v.fill('#opReject','보완 사유 '+width);
await v.click('#jobReject button');assert.equal(await v.locator('#jobReject [name=date]').evaluate(e=>e.validity.valueMissing),true);
await v.fill('#jobReject [name=date]','2099-12-19');await v.click('#jobReject button');await v.waitForSelector('.job-note:has-text("보완 사유")');await close(v);
await scope(t,'mine');await open(t);await go(t,'doing');await t.fill('#jobResult','재작업 완료');await go(t,'review');await t.waitForSelector('.job-note:has-text("재작업 완료")');await close(t);
await scope(v,'review');await open(v);await go(v,'done');await v.waitForSelector('.job-log:has-text("자동 보관")');await close(v);
await scope(a,'all');await a.fill('#opSearch','보완 사유 '+width);await a.press('#opSearch','Enter');await a.waitForSelector('#jobClear');await open(a);assert.equal(await a.locator('.job-log li:has-text("검수 요청")').count(),2);
await a.click('#opArchiveWork');await go(a,'todo');await a.waitForSelector('.job-detail .jb-new');
await a.click('#opArchiveWork');await a.fill('#jobArchive textarea','중복 등록');await a.click('#jobArchive button');await a.waitForSelector('.job-log:has-text("중복 등록")');await close(a);
await scope(a,'archive');await open(a);await a.click('#opArchiveWork');await a.waitForSelector('#opEditWork');await close(a);
await scope(a,'all');await a.focus(row);await a.keyboard.press('Enter');await a.waitForSelector('.job-detail');await a.keyboard.press('Escape');await a.waitForSelector('#opsDialog',{state:'hidden'});assert.equal(await a.locator(row).evaluate(e=>document.activeElement===e),true);
assert.deepEqual(errors,[]);
console.log(width,'담당자·배정자·검수자 처리와 검색, 보관·복원, 키보드 포커스 통과');
for(const p of pages)await p.close();
}
}finally{await b.close()}
})().catch(e=>{console.error(e);process.exitCode=1})
