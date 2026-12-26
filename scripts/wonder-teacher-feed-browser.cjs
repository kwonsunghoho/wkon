// 테스트 계정과 기기에서 만든 짧은 테스트 영상만 사용한다.
const {chromium}=require(process.env.ACADEMY_RUNTIME_MODULES+'/playwright-core');
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
function stub(){
 const session={user:{id:'test'}},profile={id:'test',name:'김하늘',role:window.testAdmin?'admin':'member',is_owner:false};
 const program={id:'p',name:'원더몬크 1기',slug:'wonder-1',policy:{training_start:'2027-01-05'}};
 const groups=[1,2,3].map(n=>({id:'g'+n,name:n+'반'}));
 const at='2027-01-12T04:00:00Z';
 const comments=[{id:'c1',name:'이서우',body:'첫 문장에서 웃는 표정이 자연스러워요.',sent:at,clip:'v1',second:0},
  {id:'c2',name:'김하늘',teacher:true,own:true,body:'맞아요. 마지막 인사까지 그 표정을 유지해 봐요.',sent:at,parent:'c1',clip:'v1',second:0}];
 window.sent=[];
 window.studentRequests=[];
 window.makeVideo=async()=>{
   const canvas=document.createElement('canvas');canvas.width=320;canvas.height=180;
   const ctx=canvas.getContext('2d'),stream=canvas.captureStream(15),rec=new MediaRecorder(stream,{mimeType:'video/webm'});
   const frames=[];rec.ondataavailable=e=>frames.push(e.data);
   const result=new Promise(resolve=>rec.onstop=()=>resolve(new Blob(frames,{type:'video/webm'})));
   rec.start();
   for(let i=0;i<15;i++){ctx.fillStyle='#16385d';ctx.fillRect(0,0,320,180);ctx.fillStyle='#fff';ctx.fillRect(i*6,90,20,20);await new Promise(r=>setTimeout(r,100));}
   rec.stop();window.testVideo=await result;stream.getTracks().forEach(t=>t.stop());
 };
 window.MONC={getMyProfile:async()=>profile,requireAdmin:async()=>profile,getSession:async()=>session,requireSession:async()=>session,requireConsent:async()=>true,loadConfig:async()=>({}),sb:{
  from:()=>{const q=new Proxy({},{get(_,k){return k==='then'?ok=>ok({data:[],count:0}):()=>q}});return q},
  auth:{onAuthStateChange:()=>({data:{subscription:{unsubscribe(){}}}}),getSession:async()=>({data:{session}})},
  functions:{invoke:async(action,{body})=>{if(action!=='wonder-feed-media'||body.share!=='v1')throw Error('재생 경로');return {data:testVideo};}},
  rpc:async(name,{p_action:a,p}={})=>{
   if(name==='wonder_api'&&a==='home')return {data:{admin:!!window.testAdmin,desks:[program],programs:[program]}};
   if(name==='wonder_api'&&a==='desk')return {data:{program,rows:[]}};
   if(name==='wonder_api'&&a==='students'){
     const attempt=window.studentRequests.push(p.program);
     if(attempt===1)return {error:{code:'57014',message:'canceling statement due to statement timeout'}};
     if(attempt===2)return {data:[{id:'a1',class:'1반',name:'강지안',eligible:false,completed:false}]};
     return {data:[]};
   }
   if(name!=='wonder_feed')return {data:[]};
   if(a==='teacher_classes')return {data:groups};
   if(p.program!=='p'||window.revoked)return {error:{code:'42501'}};
   if(a==='teacher_comment'){
     sent.push(p);
     comments.push({...p,id:'c'+(comments.length+1),teacher:true,own:true,sent:at,name:'김하늘'});
     return {data:{}};
   }
   if(a!=='teacher_list')throw Error(a);
   const day=p.day||'2027-01-12';
   const post={name:'강지안',id:'a1',posted:at,comments,items:[{id:'v1',kind:'video',intro:true,bytes:window.testVideo?.size||8400000,mime:'video/webm',title:'1분 자기소개'},{id:'v2',kind:'video',fullbody:true,bytes:14300000,title:'전신 답변 영상'}]};
   return {data:structuredClone({day,days:['2027-01-12','2027-01-11'],now:at,class:p.class,tasks:[],posts:p.class==='g1'&&day==='2027-01-12'?[post,{...post,id:'a2',name:'최가온',comments:[],items:[{kind:'text',title:'답변',body:'연습입니다.'},{id:'a',kind:'audio',title:'보이스',bytes:13200}]}]:[]})};
  }
 }};
}
async function checkStudents(page,base){
 const content=page.locator('#content');
 const alert=content.getByRole('alert');
 const retry=content.getByRole('button',{name:'다시 시도',exact:true});
 const links=content.locator('a[href^="wonder-training.html"]');
 const empty=content.getByText('등록된 수강생이 없습니다.',{exact:true});
 const students=page.locator('#deskViews [data-tab=students]');
 for(const width of [375,1280]){
   await page.setViewportSize({width,height:812});
   if(width===375){
     await page.goto(base+'/wonder-desk.html?program=p&tab=class-feed');
     await content.locator('[data-post=a1]').waitFor();
     await students.click();
   }else{
     await page.goto(base+'/wonder-desk.html?program=p&tab=students');
   }
   await alert.waitFor();
   assert.equal(await empty.count(),0);
   assert.equal(await links.count(),0);
   assert.equal(await content.locator('[data-post]').count(),0);
   assert.deepEqual(await page.evaluate(()=>window.studentRequests),['p']);
   await retry.click();
   await content.getByRole('heading',{level:2,name:'수강생 훈련 기록',exact:true}).waitFor();
   await links.waitFor();
   assert.equal(await links.getAttribute('href'),'wonder-training.html?app=a1');
   assert.match(await links.innerText(),/강지안/);
   assert.equal(await alert.count(),0);
   assert.equal(await retry.count(),0);
   assert.equal(await empty.count(),0);
   await page.locator('#deskViews [data-tab=class-feed]').click();
   await content.locator('[data-post=a1]').waitFor();
   await students.click();
   await empty.waitFor();
   assert.equal(await links.count(),0);
   assert.equal(await alert.count(),0);
   assert.deepEqual(await page.evaluate(()=>window.studentRequests),['p','p','p']);
 }
 console.log('교육·환급 · 조회 실패, 다시 시도, 수강생 기록 링크, 빈 명단 검증 통과 (375px, 1280px)');
}
(async()=>{
 const browser=await chromium.launch({channel:'msedge',headless:true});
 const page=await browser.newPage({viewport:{width:375,height:812},locale:'ko-KR'});
 page.setDefaultTimeout(8500);
 const errors=[];
 page.on('pageerror',e=>{console.error(e.message);errors.push(e.message)});
 const base='https://monc.example.invalid';
 try{
 await page.route('**/*',route=>{
   const url=new URL(route.request().url()),file=decodeURIComponent(url.pathname.slice(1));
   if(url.origin!==base||file.includes('..')||!file||route.request().method()!=='GET')return route.abort();
   if(file==='supabase-config.js')return route.fulfill({contentType:'application/javascript',body:'('+stub.toString()+')()'});
   return fs.existsSync(file)?route.fulfill({path:path.resolve(file)}):route.abort();
 });
 if(process.env.TEST_ADMIN)await page.addInitScript(()=>{window.testAdmin=true});
 await page.goto(base+'/wonder-desk.html?tab=class-feed&program=p');
 const first=page.locator('[data-post=a1]');
 await first.locator('summary').click();
 await page.evaluate(()=>document.fonts.ready);
 assert.equal(await first.locator('.wf-teacher').count(),1);
 assert.equal(await page.locator('[data-mine],[data-toggle]').count(),0);
 for(const width of [1280,768,320,375]){
   await page.setViewportSize({width,height:812});
   const size=await page.evaluate(()=>document.documentElement.scrollWidth);
   assert.equal(size,width);
   if(process.env.INTRO_OUT)await page.screenshot({path:path.join(process.env.INTRO_OUT,(process.env.TEST_ADMIN?'admin-':'feed-')+width+'.png')});
 }
 if(process.env.INTRO_OUT){
   await first.evaluate(el=>el.scrollIntoView({block:'start',behavior:'instant'}));
   await page.screenshot({path:path.join(process.env.INTRO_OUT,process.env.TEST_ADMIN?'admin-thread-375.png':'thread-375.png')});
 }
 await first.locator('[data-reply]').click();
 await first.locator('[data-parent] textarea').fill('호흡을 한 번 쉬어 볼까요?');
 await first.locator('[data-parent] button').click();
 await first.getByText('호흡을 한 번 쉬어 볼까요?').waitFor();
 await page.evaluate(()=>makeVideo());
 await page.locator('[data-reload]').click();
 await page.waitForFunction(()=>document.querySelector('[data-play=v1]').innerText.includes('0.0'));
 await first.locator('[data-play=v1]').click();
 await page.waitForFunction(()=>document.querySelector('video')?.currentTime>0);
 await first.locator('[data-mark=v1]').click();
 await first.locator('[name=good]').fill('첫인사가 또렷해요.');
 await first.locator('[name=improve]').fill('마지막 문장은 조금 천천히 말해 봐요.');
 await first.locator('[data-comment] button').click();
 await first.getByText('마지막 문장은 조금 천천히 말해 봐요.').waitFor();
 const sent=await page.evaluate(()=>window.sent);
 assert.equal(sent[1].body,'1) 좋은 점\n첫인사가 또렷해요.\n\n2) 보완할 점\n마지막 문장은 조금 천천히 말해 봐요.');
 assert.equal(sent[0].parent,'c1');assert.equal(sent[1].clip,'v1');
 assert(sent.every(p=>p.class==='g1'&&p.program==='p'&&!p.app&&!p.teacher));
 await first.locator('[name=improve]').fill('호흡을 <한 번> 쉬어 보세요.');
 await first.locator('[data-comment] button').click();
 await first.getByText('호흡을 <한 번> 쉬어 보세요.').waitFor();
 assert.equal(await first.locator('.wf-comment').last().locator('.wf-point strong').textContent(),'2) 보완할 점');
 assert.equal(await first.locator('.wf-comment').last().locator('[data-jump]').count(),0);
 const plain=page.locator('[data-post=a2]');
 await plain.locator('summary').click();
 assert.equal(await plain.locator('textarea').count(),1);
 await plain.locator('textarea').fill('자유 댓글');
 await plain.locator('[data-comment] button').click();
 await page.waitForFunction(()=>sent.length===4);
 assert.equal(await page.evaluate(()=>sent[3].body),'자유 댓글');
 await page.locator('.wf-tools select').selectOption('2027-01-11');
 await page.locator('.wf-empty').waitFor();
 await page.locator('[data-feed-class=g2]').click();
 await page.locator('[data-feed-class=g2][aria-pressed=true]').waitFor();
 await page.locator('[data-feed-class=g1]').click();
 await first.waitFor();
 await page.evaluate(()=>window.revoked=true);await page.locator('[data-reload]').click();
 await page.getByText(/접근할 수 없습니다/).waitFor();
 assert.equal(await page.locator('[data-post]').count(),0);
 if(process.env.TEST_ADMIN)await checkStudents(page,base);
 assert.deepEqual(errors,[]);
 console.log('선생님 반 피드 · 반/날짜 전환, 재생, 장면 댓글, 답글, 권한 회수, 화면 크기 검증 통과');
 }catch(e){console.error((await page.locator('body').innerText()).slice(0,500));throw e}
 finally{await browser.close()}
})();
