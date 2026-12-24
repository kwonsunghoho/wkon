// 가상 계정과 메모리 DB만 사용한다. 외부 요청은 모두 차단한다.
const {chromium}=require('playwright'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
(async()=>{
 const {bookFixture,installClassRoster,installBookMemos}=await import('./academy-log-db.mjs');
 const browser=await chromium.launch({channel:'msedge'});
 try{
 for(const width of [375,1280,768]){
  const f=await bookFixture();await installClassRoster(f);
  await installBookMemos(f);
  await f.db.exec("create or replace function public.monc_is_student() returns boolean language sql as $$select auth.uid()='"+f.student+"'::uuid$$");
  const {ac,op,student,people}=f,base='http://127.0.0.1:5821/',errors=[];
  const p=await browser.newPage({viewport:{width,height:width===375?812:900},timezoneId:'Asia/Seoul'});
  try{
   p.setDefaultTimeout(5200);
   let role=4,failOnce=false,firstClass=false;
   await p.clock.setFixedTime(new Date('2027-05-06T15:00:00+09:00'));
   p.on('pageerror',e=>errors.push(e.message));
   p.on('dialog',d=>d.accept());
   await p.exposeFunction('localCall',async (name,a)=>{
    try{
     if(failOnce&&a?.p_action==='log_write'){failOnce=false;return {error:{message:'offline'}};}
     if(firstClass&&a?.p_action==='term_board')return {data:{...await ac(0,'term_board',a.p),terms:[]}};
     if(name==='monc_hub_api')return {data:{plan:false,items:[]}};
     if(!['academy_api','operations_api'].includes(name))return {data:[]};
     return {data:await (name==='academy_api'?ac:op)(role===4?student:people[role],a.p_action,a.p)};
    }catch(e){if(a.p_action==='memo_write'&&e.message==='conflict')return {error:{message:e.message}};errors.push(a.p_action+' '+e.message);return {error:{message:e.message}}}
   });
   await p.route('**/*',async r=>{
    const url=new URL(r.request().url()),file=url.pathname.slice(1);
    if(!url.href.startsWith(base)||file.includes('..'))return r.abort();
    // 마이페이지의 수업 카드와 실제 조회 코드를 분리해 비관련 결제·외부 호출은 실행하지 않는다.
    if(file==='mypage.html'){
     const html=fs.readFileSync(file,'utf8');
     const styles=html.match(/<style[^>]*>[\s\S]*?<\/style>/g).join('');
     const top=html.slice(html.indexOf('<main class="v2">'),html.indexOf('<section id="study-today"')).replace('style="display:none;"','');
     const card=html.slice(html.indexOf('<div class="v2-card" id="academyEntry"'),html.indexOf('<details class="v2-fold" id="sec-answers"'));
     const rpc=html.slice(html.indexOf("MONC.sb.rpc('academy_api', { p_action: 'bootstrap'"),html.indexOf('// 승자각 제출 카드가 답변 제목'));
     return r.fulfill({contentType:'text/html',body:'<!doctype html><html lang="ko"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><link rel="stylesheet" href="tokens.css">'+styles+top+card+'<script src="supabase-config.js"></script><script>'+rpc+'</script></div></main></html>'});
    }
    if(file==='supabase-config.js')return r.fulfill({contentType:'text/javascript',body:`const session={user:{id:"${role===4?student:people[role]}"}};window.MONC={requireSession:async()=>session,getSession:async()=>session,requireConsent:async()=>true,getMyProfile:async()=>({name:'검수 담당자',role:'admin'}),sb:{rpc:window.localCall,auth:{onAuthStateChange(){}}}};`});
    if(!/^(monc-hub\.(js|css)|operations-(?:nav|header)\.(js|css)|academy(-desk|-term|-regular|-learning|-log|-guide)?\.(html|js|css)|admin-ui\.(css|js)|media-storage.js|nav\.(js|css)|tokens.css|inapp.js|images\/[\w./-]+|fonts\/[\w./-]+)$/.test(file)||!fs.existsSync(file))return r.abort();
    await r.fulfill({path:path.resolve(file)});
   });
   const root='#acBook ',open=async()=>{
    await p.click('[data-book="'+f.eid+'"]');await p.waitForSelector(root+'.bk-banner');
   };
   const go=async i=>{
    await p.click((width===375?'.bk-controls':'#bkNav')+' [data-bk-to="'+i+'"]');
    await p.waitForSelector((width===375?'.bk-controls':'#bkNav')+' [data-bk-to="'+i+'"][aria-current]');
   };
   const shot=async key=>{
    await p.evaluate(async()=>{await document.fonts.ready;document.querySelector('#acBook').scrollTop=0;});
    const issue=await p.evaluate(()=>[...document.querySelectorAll('#acBook :is(button,textarea,.bk-banner,.bk-read)')].filter(x=>x.offsetWidth&&(x.getBoundingClientRect().right>innerWidth+1||x.getBoundingClientRect().left<0||x.scrollWidth>x.clientWidth+1)).map(x=>x.outerHTML.slice(0,50)));
    assert.deepEqual(issue,[],key+' '+issue);
    if(process.env.MONC_CLASS_SHOTS)await p.screenshot({path:path.join(process.env.MONC_CLASS_SHOTS,'log-'+key+width+'.png')});
   };
   const entry=async(key,selector)=>{
    await p.waitForSelector(selector);
    await p.evaluate(async()=>{await document.fonts.ready;window.scrollTo(0,0)});
    assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),key);
    if(process.env.MONC_CLASS_SHOTS)await p.screenshot({path:path.join(process.env.MONC_CLASS_SHOTS,'log-'+key+width+'.png')});
   };
   await f.at('2027-01-02 15:00');
   await p.clock.setFixedTime(new Date('2027-01-02T15:00:00+09:00'));
   await p.goto(base+'mypage.html');await entry('mypage','#myBookLink');assert.match(await p.innerText('#myBookLink'),/승준로그북/);
   await p.click('#myBookLink');await p.waitForSelector('#acBook .bk-banner');
   assert.match(await p.innerText('.bk-banner'),/자기탐색/);
   await p.fill('#acBook textarea[name=f0]','수업 전 기록');
   await p.click('#bkExit');await p.waitForSelector('#acBook',{state:'detached'});
   await entry('entry','.bk-gate');
   role=0;await p.goto(base+'academy-desk.html?course='+f.course_id+'#term');
   await entry('manager','.rs-roster [data-open-book]');
   await p.click('.rs-roster button:has-text("김하늘")');
   await p.waitForSelector('#acBook .bk-banner');
   await p.getByText('수업 전 기록',{exact:true}).waitFor();
   await p.click('#bkExit');await p.click('#ctTools [data-view=""]');
   await entry('instructor','.bk-gate');await open();await p.click('#bkExit');
   await f.at('2027-05-06 15:00');role=4;
   await p.clock.setFixedTime(new Date('2027-05-06T15:00:00+09:00'));
   await p.goto(base+'academy.html');await open();await shot('first');
   await p.click('#bkAdd');
   await p.fill('#bkTitle','답변 연습');
   await p.fill('#bkBody','오늘의 질문\n좋은 팀워크를 경험한 적이 있나요?\n\n다음 수업 전까지\n내가 먼저 건넨 말과 그 뒤에 달라진 점을 한 문장씩 적어 보기.');
   await p.waitForFunction(()=>document.querySelector('#bkTabList').textContent==='답변 연습');
   await p.click('#bkAdd');await p.waitForFunction(()=>document.querySelector('#bkTitle').value==='');await p.fill('#bkTitle','보이스');
   await p.fill('#bkBody','첫 문장을 천천히 읽기');
   await p.click('#bkTabList button:first-child');
   await p.waitForFunction(()=>document.querySelector('#bkBody').value.includes('팀워크'));
   assert.match(await p.inputValue('#bkBody'),/팀워크/);
   await p.locator('#bkBody').blur();
   const lastWeek=await p.locator((width===375?'.bk-controls':'#bkNav')+' [data-bk-to="8"]').boundingBox();
   const memoRow=await p.locator('#bkTabs').boundingBox();
   const add=await p.locator('#bkAdd').boundingBox();
   assert.ok(add.y<lastWeek.y&&memoRow.y>=lastWeek.y+lastWeek.height-1&&memoRow.y-lastWeek.y-lastWeek.height<32);
   assert.equal(await p.locator('[data-bk-to][aria-current]').count(),0);
   await shot('memo');
   await go(1);await shot('memo-tabs');
   await p.click('#bkTabList button:first-child');await p.waitForSelector('#bkMemo');
   const other=async body=>{
    const {tabs}=await ac(0,'memo_read',{enrollment:f.eid});
    const {memo}=await ac(0,'memo_read',{enrollment:f.eid,id:tabs[0].id});
    return ac(0,'memo_write',{enrollment:f.eid,...memo,body});
   };
   await other('팀워크 · 새로 저장한 글');
   await p.evaluate(()=>window.dispatchEvent(new Event('focus')));
   await p.waitForFunction(()=>document.querySelector('#bkBody').value==='팀워크 · 새로 저장한 글');
   await other('팀워크 · 선생님의 수정');
   await p.fill('#bkBody','학생이 동시에 입력한 글');
   await p.waitForSelector('#bkMemoAlert button');
   assert.equal(await p.inputValue('#bkBody'),'학생이 동시에 입력한 글');
   await p.click('#bkMemoAlert button');
   await p.waitForFunction(()=>document.querySelectorAll('#bkTabList button').length===3);
   assert.equal(await p.inputValue('#bkBody'),'학생이 동시에 입력한 글');
   await p.click('#bkTabList button:first-child');
   await p.waitForFunction(()=>document.querySelector('#bkBody').value==='팀워크 · 선생님의 수정');
   await go(1);
   failOnce=true;await p.fill('textarea[name=f0]','첫 연습 기록');
   await p.waitForSelector('#bkRetry');assert.equal(await p.inputValue('textarea[name=f0]'),'첫 연습 기록');await p.click('#bkRetry');
   await p.waitForFunction(()=>document.querySelector('#bkStatus').textContent==='저장됨');
   if(width===375){await p.click('#bkMenu');await shot('index');await p.click('#bkNav [data-bk-to="0"]');}
   else await go(0);
   assert.equal(await p.locator('.bk-controls [data-bk-to="0"]').textContent(),'주차');
   assert.equal(await p.locator('#bkNav [data-bk-to="0"] b').textContent(),'주차');
   assert.match(await p.innerText('.bk-banner'),/자기탐색/);
   await shot('before');
   for(let i=1;i<=8;i++){await go(i);await shot('week'+i);}
   assert.equal(await p.locator(root+'.bk-week textarea').count(),0);
   await go(4);await p.fill('textarea[name=f2]','다음 수업의 연습 목표');
   await p.click('#bkExit');await p.waitForSelector('#acBook',{state:'detached'});
   role=0;await p.goto(base+'academy-desk.html?course='+f.course_id);
   await p.waitForSelector('#acCourse',{state:'attached'});
   if(await p.locator('#ctPanel').isVisible())await p.click('#ctTools [data-view=""]');
   await open();assert.match(await p.innerText('.bk-student'),/첫 연습 기록/);
   await p.click('#bkTabList button:first-child');
   await p.waitForSelector('#bkMemo');
   assert.match(await p.inputValue('#bkBody'),/팀워크/);
   await p.fill('#bkBody','선생님과 함께 바꾼 문장');
   await go(1);
   await go(4);await p.fill('textarea[name=f0]','시선을 안정적으로 유지했습니다.');
   await p.fill('textarea[name=f1]','경험과 역할을 구분해 보세요.');
   await p.click('#bkTabList button:first-child');await p.waitForSelector('#bkMemo');
   await go(4);
   assert.equal(await p.inputValue('textarea[name=f1]'),'경험과 역할을 구분해 보세요.');
   await p.click('#bkSend');await p.waitForFunction(()=>document.querySelector('#bkStatus').textContent==='전달 완료');
   await go(8);await shot('teacher');
   await p.fill('textarea[name=f8]','시선과 표정을 자연스럽게 유지했습니다.');
   await p.click('#bkSend');await p.waitForFunction(()=>document.querySelector('#bkStatus').textContent==='전달 완료');
   await p.click('#bkTabList button:last-child');await p.waitForSelector('#bkMemo');
   assert.equal(await p.inputValue('#bkBody'),'학생이 동시에 입력한 글');
   await p.fill('#bkBody','휴지와 호흡 확인');
   await p.click('#bkNext');await p.waitForFunction(()=>!document.querySelector('.bk-prior'));
   assert.equal(await p.inputValue('textarea[name=f8]'),'');
   await p.waitForSelector('#bkAdd');
   assert.equal(await p.isVisible('#bkTabs'),false);
   assert.equal(await p.locator('#bkTabList button').count(),0);
   await p.click('#bkExit');role=4;await p.goto(base+'academy.html');await open();
   assert.equal(await p.inputValue('textarea[name=f0]'),'첫 연습 기록');
   await p.click('#bkTabList button:first-child');await p.waitForSelector('#bkMemo');
   assert.equal(await p.inputValue('#bkBody'),'선생님과 함께 바꾼 문장');
   await p.click('#bkTabList button:last-child');await p.waitForFunction(()=>document.querySelector('#bkBody').value==='휴지와 호흡 확인');
   await go(8);assert.ok(await p.locator(root+'[data-bk-to][aria-current]:visible').first().evaluate(b=>getComputedStyle(b).backgroundColor==='rgb(27, 58, 107)'));assert.match(await p.innerText('#acBook'),/시선과 표정/);await shot('final');
   await p.click('#bkExit');await p.click('#lrArchive');await open();
   await p.click('#bkExit');
   await f.at('2027-01-02 15:00');
   await p.clock.setFixedTime(new Date('2027-01-02T15:00:00+09:00'));
   role=0;
   await p.goto(base+'academy-desk.html#term');
   await p.click('[data-view=guide]');
   await p.waitForSelector('#gdTitle');
   const week=i=>p.click('[data-week="'+i+'"]');
   const q=(i)=>p.locator('textarea[data-col=questions]').nth(i);
   await entry('prepare','#gdEdit');
   const prep=p.getByRole('button',{name:/개강 전 준비 · 자기탐색/});
   assert.equal(await prep.getAttribute('aria-current'),'page');
   assert.equal(await p.inputValue('#gdTitle'),'자기탐색');
   const tabs=await p.locator('#gdBody nav button').evaluateAll(nodes=>nodes.map(el=>{
    const {x,y,width,height}=el.getBoundingClientRect();
    return {x,y,width,height,label:el.querySelector('b').innerText};
   }));
   assert.equal(tabs.length,9);
   assert.ok(tabs.every((b,i)=>b.height>=44&&b.label===(i?i+'주차':'개강 전 준비')&&b.x>=0&&b.x+b.width<=width));
   if(width===375)assert.ok(tabs[0].width>300&&tabs[4].y===tabs[1].y&&tabs[5].y>tabs[1].y&&tabs[8].y+44<745);
   await week(1);
   assert.equal(await prep.getAttribute('aria-current'),'false');
   await entry('pickweek','#gdEdit');
   await p.fill('#gdTask','스크립트를 읽고 강조할 단어 세 개를 표시해 보세요.');
   await p.selectOption('#gdKind','audio');
   await q(0).fill('첫 문장에서 어떤 인상을 주고 싶나요?');
   await p.click('[data-add=questions]');
   await q(5).fill('추가 연습');
   await p.click('[data-more=questions-5]');await p.click('#gd-questions-5 [data-move="-1"]');
   assert.equal(await q(4).inputValue(),'추가 연습');
   await p.click('[data-more=questions-4]');await p.click('#gd-questions-4 [data-move="0"]');
   assert.equal(await p.locator('textarea[data-col=questions]').count(),5);
   await week(8);await p.fill('textarea[data-col=teacher][data-index="0"]','최종 질문');
   await week(0);await q(0).fill('나를 설명하는 한 단어는?');
   await week(1);
   await entry('guide','#gdEdit');
   await p.locator('#gdTask').evaluate(el=>el.scrollIntoView({block:'center'}));
   if(process.env.MONC_CLASS_SHOTS)await p.screenshot({path:path.join(process.env.MONC_CLASS_SHOTS,'log-questions'+width+'.png')});
   await p.click('#gdPreview');await p.waitForSelector('#acBook .bk-week-task');
   assert.ok(await p.locator('#acBook textarea').first().getAttribute('readonly')!==null);
   assert.match(await p.innerText('#acBook'),/첫 문장에서/);
   await shot('preview');await p.goBack();await p.waitForSelector('#acBook',{state:'detached'});
   assert.match(await p.inputValue('#gdTask'),/스크립트/);
   await p.click('#gdSave');await p.waitForFunction(()=>document.querySelector('#gdInfo').textContent.includes('저장 완료'));
   await p.reload();await p.waitForSelector('#gdTask');await week(1);
   assert.match(await p.inputValue('#gdTask'),/스크립트/);
   const newClass=async()=>{await p.goto(base+'academy-desk.html?new=1#term');await p.waitForSelector('#ctPlan')};
   const assignment=async key=>{
    await p.locator('#ctAssignTitle').evaluate(e=>window.scrollTo({top:scrollY+e.getBoundingClientRect().top-80,behavior:'instant'}));
    assert.equal(await p.locator('#ctSlots select').count(),8);
    assert.deepEqual(await p.locator('#ctSlots span').allTextContents(),f.term.slots.map(x=>x.subject));
    assert.equal(await p.locator('#ctSlots input:visible').count(),0);
    assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    if(process.env.MONC_CLASS_SHOTS)await p.screenshot({path:path.join(process.env.MONC_CLASS_SHOTS,key+width+'.png')});
   };
   firstClass=true;await newClass();
   await assignment('first');assert.equal(await p.locator('#ctSlots select:invalid').count(),8);
   await p.selectOption('[name=track]','one3');assert.equal(await p.locator('#ctSlots input:visible').count(),3);
   await p.selectOption('[name=track]','regular');
   for(const [i,s] of f.term.slots.entries())await p.locator('#ctSlots select').nth(i).selectOption(s.staff);
   assert.equal(await p.locator('#ctSlots select:invalid').count(),0);
   firstClass=false;await newClass();await assignment('fixed');
   assert.equal(await p.locator('#ctSlots select:invalid').count(),0);
   await p.fill('[name=title]','수요일 정규반');await p.fill('[name=starts]','2026-12-16');
   await p.click('#ctPlan button');await p.waitForSelector('#ctRunning');
   assert.match(await p.innerText('#ctRunning'),/4회차/);
   assert.match(await p.innerText('#ctPractice'),/자동 배정할 과제는 없습니다/);
   await p.evaluate(()=>{document.querySelector('#ctPreview').scrollIntoView({block:'start',behavior:'instant'})});
   if(process.env.MONC_CLASS_SHOTS)await p.screenshot({path:path.join(process.env.MONC_CLASS_SHOTS,'running'+width+'.png')});
   await p.fill('[name=title]','화요일 정규반');await p.fill('[name=starts]',f.term.starts);
   await p.click('#ctPlan button');await p.waitForSelector('#ctPractice');
   assert.match(await p.innerText('#ctPractice'),/1주차 매일 과제 4건/);
   await p.click('[data-term=confirm]');await p.waitForSelector('#ctBody:not([aria-busy]) .rs-steps');
   assert.equal(await p.locator('[data-term=tasks]').count(),0);
   assert.match(await p.innerText('.rs-steps'),/자동 배정 4건/);
   await entry('auto','.rs-steps');
   const cid=await p.getAttribute('#ctPick [aria-pressed=true]','data-course-id');
   const fresh=await f.enroll(student,'연습',cid,f.term.starts,'2027-08-01');
   await p.click('[data-term=feedback]');await p.waitForSelector('#learnHub .lr-day');
   await p.waitForFunction(()=>document.querySelector('#learnHub .lr-day')?.innerText.includes('자동 배정 4건'));
   assert.equal(await p.locator('.rs-open').count(),0);
   role=4;await p.goto(base+'academy.html#logbook');await p.click('[data-book="'+fresh+'"]');
   await p.waitForSelector('.bk-student');assert.match(await p.innerText('.bk-student'),/나를 설명하는 한 단어/);
   await go(1);assert.match(await p.innerText('#acBook'),/스크립트를 읽고/);
   await p.click('#bkExit');await open();assert.doesNotMatch(await p.innerText('#acBook'),/나를 설명하는 한 단어/);
   await p.click('#bkExit');
   role=2;await p.goto(base+'academy-desk.html#term');await p.waitForSelector('#ctPick');
   assert.equal(await p.isVisible('[data-view=guide]'),false);
   assert.deepEqual(errors,[]);console.log(width,'학생 9개 항목, 자동 저장·재접속, 담당 강사 평가·다음 학생, 중간·최종 비교, 아카이브, 편집·미리보기·반 개설 즉시 과제 자동 배정 통과');
  }catch(e){console.log(errors,await p.locator('#bkTabList').allTextContents(),await p.locator('#bkBody').evaluateAll(nodes=>nodes.map(el=>el.value)));throw e}
  finally{await p.close();await f.db.close()}
 }
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
