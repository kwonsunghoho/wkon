// 운영 네트워크를 차단한 가짜 회원·기수와 저장소의 MP4로 실제 재생과 탐색을 검사한다.
// Playwright 및 브라우저가 설치된 환경에서 node scripts/online-course-playback-tests.cjs [playwright 모듈 경로] [chromium|webkit]
'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const playwright=require(process.argv[2]||'playwright'),engine=process.argv[3]||'chromium';
const site=path.resolve(__dirname,'..');
const host='http://127.0.0.1:5521';
const clip=fs.readFileSync(path.join(site,'video/bq-candidate.mp4'));
const lesson='00000000-0000-4000-8000-000000000021';

async function route(r){
 const u=new URL(r.request().url());
 if(u.origin!==host)return r.abort();
 if(u.pathname.endsWith('test-video.mp4')){
  if(u.searchParams.has('broken'))return r.fulfill({status:400,body:'미디어 확인 실패'});
  const range=/bytes=(\d+)-(\d*)/.exec(r.request().headers().range||'');
  const start=Number(range?.[1]||0),end=Math.min(Number(range?.[2]||clip.length-1),clip.length-1);
  if(start>end)return r.fulfill({status:416});
  return r.fulfill({status:206,headers:{'accept-ranges':'bytes','content-range':'bytes '+start+'-'+end+'/'+clip.length},contentType:'video/mp4',body:clip.subarray(start,end+1)});
 }
 const f=path.resolve(site,'.'+u.pathname);
 if(!f.startsWith(site+path.sep)||!fs.existsSync(f)||u.pathname==='/supabase-config.js')return r.abort();
 if(['/classroom-watch.html','/classroom.html'].includes(u.pathname)){
  const html=fs.readFileSync(f,'utf8').replace(/<script[^>]+src="https:[^"]+"[^>]*><\/script>/g,'')
   .replace('src="supabase-config.js"', 'src="scripts/online-course-fixture.js"');
  return r.fulfill({contentType:'text/html; charset=utf-8',body:html});
 }
 return r.fulfill({path:f});
}

async function run(){
 const browser=await playwright[engine].launch(engine==='chromium'&&process.env.BROWSER_CHANNEL?{channel:process.env.BROWSER_CHANNEL}:{});
 try{
  const p=await browser.newPage({viewport:{width:375,height:812},isMobile:true,hasTouch:true,serviceWorkers:'block'});
  const errors=[];
  p.setDefaultTimeout(8000);
  await p.route('**/*',route);
  p.on('pageerror',e=>errors.push(e.message));
  for(const width of [1280,375]){
   const p=await browser.newPage({viewport:{width,height:812},isMobile:width<600,hasTouch:width<600,serviceWorkers:'block'});
   await p.route('**/*',route);
   p.on('pageerror',e=>errors.push(e.message));
   await p.goto(host+'/classroom.html?scenario=short&reset=1');
   await p.locator('.course-period').filter({hasText:'단기 수강'}).first().waitFor();
   assert.equal(await p.locator('.fb-library-link').count(),0);
   await p.locator('.resume-action').first().click();
   await p.locator('#watch-period').filter({hasText:'단기 수강'}).waitFor();
   assert.equal(await p.locator('#course-feedback-link').count(),0);
   await p.evaluate(()=>{document.querySelector('video').muted=true;});
   await p.locator('#oc-start').click();
   await p.waitForFunction(()=>document.querySelector('video').currentTime>.4);
   await p.close();
   console.log(width+'px 단기 수강 재생 및 피드백 제외 통과');
  }
  // 가로로 돌리거나 목차를 접어도 재생하기 전 버튼이 첫 화면에 들어와야 한다.
  await p.goto(host+'/classroom-watch.html?scenario=enrolled&reset=1&enrollment=00000000-0000-4000-8000-000000000010');
  await p.waitForSelector('#oc-start:enabled');
  await p.locator('.oc-test-banner').evaluateAll(nodes=>nodes.forEach(n=>n.remove()));
  for(const [width,height] of [[568,320],[667,375],[844,390],[932,430],[1280,720]]){
   await p.setViewportSize({width,height});
   const outline=p.locator('#oc-outline');
   const coverFits=async()=>{
    const start=await p.locator('#oc-start').boundingBox();
    const cover=await p.locator('#oc-video-cover').boundingBox();
    assert(start&&start.y>=cover.y&&start.y+start.height<=cover.y+cover.height+1&&cover.y+cover.height<=height+1,
      width+'px 재생 전 표지와 버튼');
   };
   await coverFits();
   if(await outline.isVisible()){
    await outline.click();await coverFits();await outline.click();
   }
  }
  const start=async()=>{
   await p.goto(host+'/classroom-watch.html?scenario=enrolled&reset=1&enrollment=00000000-0000-4000-8000-000000000010');
   await p.evaluate(()=>{
    const now=Date.now,original=MONC.sb.functions.invoke;
    window.test={delta:0,calls:0,playing:0,mode:'',reports:[],requests:[],concurrent:0,max:0};
    Date.now=()=>now()+test.delta;
    const v=document.querySelector('video');v.muted=true;
    v.addEventListener('playing',()=>test.playing++);
    window.reportOperation=(...args)=>test.reports.push(args);
    MONC.sb.functions.invoke=async(fn,options)=>{
     const {action,lessonId}=options.body;
     if(action!=='play')return original(fn,options);
     test.calls++;test.concurrent++;test.max=Math.max(test.concurrent,test.max);
     test.requests.push(lessonId);
     try{
      if(test.mode==='hold')await new Promise(resolve=>test.release=resolve);
      if(test.mode==='failed')return {error:{message:'재발급 실패'}};
      if(test.mode==='expired')return {data:{ok:false,error:'access_expired'}};
      const r=await original(fn,options);
      r.data.serverNow=new Date(Date.now()).toISOString();
      r.data.url+='?ticket='+test.calls+(test.mode==='broken'?'&broken=1':'');
      return r;
     }finally{test.concurrent--;}
    };
   });
   await p.locator('#oc-start').click();
   await p.waitForFunction(()=>document.querySelector('video').currentTime>.4);
  };
  const info=()=>p.evaluate(()=>{
   const v=document.querySelector('video');
   return {time:v.currentTime,rate:v.playbackRate,paused:v.paused,source:v.getAttribute('src'),calls:test.calls,max:test.max,reports:test.reports,requests:test.requests};
  });
  const stall=(mode='')=>p.evaluate(mode=>{
   test.mode=mode;test.delta+=93000;
   const v=document.querySelector('video');
   for(let i=0;i<30;i++)v.dispatchEvent(new Event('stalled'));
  },mode);
  const advance=(mode='')=>p.evaluate(mode=>{test.mode=mode;test.delta+=79000;},mode);
  const waitForPlaying=n=>p.waitForFunction(n=>test.playing>=n&&!document.querySelector('video').paused,n).catch(async e=>{console.error(await info(),await p.evaluate(()=>[document.hidden,document.querySelector('video').duration,document.querySelector('#oc-player-notice').textContent,document.querySelector('#oc-play').innerText,document.querySelector('video').readyState]));throw e;});
  await start();
  await p.evaluate(()=>document.querySelector('video').pause());
  const before=await info();
  await stall();await p.waitForTimeout(800);
  const after=await info();
  assert.equal(after.paused,true);
  assert.equal(after.calls,1);
  assert.ok(Math.abs(before.time-after.time)<.05);
  console.log('일시정지 상태에서 만료와 대기 30회',before.time,after.time);
  await p.evaluate(()=>{const seek=document.querySelector('#oc-seek');seek.value=2;seek.dispatchEvent(new Event('change'));});
  await p.waitForFunction(()=>test.calls===2&&document.querySelector('#oc-player-notice').hidden&&!document.querySelector('video').seeking&&Math.abs(document.querySelector('video').currentTime-2)<.05);
  assert.equal((await info()).paused,true);
  await p.locator('#oc-play').click();
  await waitForPlaying(2);
  assert.equal((await info()).calls,2);

  await start();
  await p.selectOption('#oc-speed','1.5');
  await advance();
  await waitForPlaying(2);
  const active=await info();
  assert.equal(active.calls,2);assert.match(active.source,/ticket=2/);
  assert.equal(active.rate,1.5);assert.ok(active.time>.4);
  assert.deepEqual(active.reports,[]);
  console.log('만료 전 위치와 1.5배속 보존',active.time);
  await advance('hold');
  await p.waitForFunction(()=>!!test.release);
  await p.locator('#oc-play').click();
  const stopAt=(await info()).time;
  await p.evaluate(()=>test.release());
  await p.waitForFunction(()=>document.querySelector('video').src.includes('ticket=3'));
  await p.waitForTimeout(500);
  const restored=await info();
  assert.ok(restored.paused&&Math.abs(restored.time-stopAt)<.1);
  assert.equal(restored.max,1);

  await start();
  await stall('failed');
  await p.waitForSelector('#oc-start:enabled');
  const fail=await info();
  assert.equal(fail.calls,2);assert.equal(fail.source,null);
  await stall('broken');
  await p.locator('#oc-start').click();await p.waitForSelector('#oc-start:enabled');
  await p.waitForTimeout(180);
  assert.equal((await info()).calls,3);
  assert.deepEqual((await info()).reports,[['playback',lesson,'open']]);
  if(process.env.COURSE_RETRY_SHOT)await p.screenshot({path:process.env.COURSE_RETRY_SHOT});
  await p.evaluate(()=>test.mode='');
  await p.locator('#oc-start').click();await waitForPlaying(2);
  const recovered=await info();
  assert.equal(recovered.calls,4);assert.equal(recovered.max,1);
  assert.deepEqual(recovered.reports,[['playback',lesson,'open'],['playback',lesson,'ok']]);
  assert.ok(recovered.time>=.35);
  console.log('갱신 실패·파일 400 후 수동 복원, 중복 오류 알림 없음');

  await start();
  await advance('hold');await p.waitForFunction(()=>!!test.release);
  await p.locator('#oc-next').click();
  await p.waitForFunction(()=>document.querySelector('#watch-lesson-number').textContent.startsWith('2'));
  await p.evaluate(()=>{test.mode='';test.release();});
  await p.waitForTimeout(120);
  assert.equal((await info()).source,null);
  await p.locator('#oc-start').click();await waitForPlaying(2);
  assert.equal((await info()).requests.at(-1),'00000000-0000-4000-8000-000000000022');
  console.log('회차 변경 중 이전 갱신 응답 폐기');

  await start();
  await p.evaluate(()=>{
   Object.defineProperty(document,'hidden',{configurable:true,value:true});
   document.dispatchEvent(new Event('visibilitychange'));
  });
  await stall();
  await p.evaluate(()=>{delete document.hidden;document.dispatchEvent(new Event('visibilitychange'));});
  await p.waitForTimeout(200);
  assert.equal((await info()).paused,true);
  assert.equal((await info()).calls,1);
  await p.locator('#oc-play').click();
  await waitForPlaying(2);
  assert.equal((await info()).calls,2);
  await stall('expired');
  await p.waitForFunction(()=>!document.querySelector('#oc-video-cover').hidden&&document.querySelector('#oc-start').disabled);
  assert.equal((await info()).source,null);
  assert.deepEqual((await info()).reports,[]);
  console.log('앱 복귀 후 수동 재생, 기간 만료 즉시 연결 해제');

  await start();
  await p.evaluate(()=>{
   const v=document.querySelector('video');
   Object.defineProperty(v,'readyState',{configurable:true,value:2});
   test.mode='failed';
   for(let n=0;n<15;n++)v.dispatchEvent(new Event('waiting'));
  });
  await p.waitForSelector('#oc-start:enabled');
  const stalled=await info();
  assert.equal(stalled.calls,2);
  assert.equal(stalled.source,null);
  assert.deepEqual(stalled.reports,[['playback',lesson,'open']]);
  console.log('만료 전 버퍼 대기 이벤트 15회에도 재요청 1회 후 중단');
  await start();
  await p.locator('#oc-play').click();
  await p.waitForFunction(()=>document.querySelector('video').paused);
  // 검증용 배너는 실제 강의실에 없다. 메뉴가 차지하는 높이까지 포함해 화면 하단을 검사한다.
  await p.locator('.oc-test-banner').evaluateAll(nodes=>nodes.forEach(n=>n.remove()));
  const sizes=[[320,568],[375,812],[430,932],[480,320],[568,320],[640,360],[640,820],
   [641,850],[667,375],[768,1024],[812,375],[844,390],[881,400],[901,740],[932,430],
   [1024,600],[1280,720],[1440,960],[1920,1080],[2533,1040]];
  for(const [width,height] of sizes){
   await p.setViewportSize({width,height});
   await p.evaluate(()=>{window.scrollTo(0,0);return document.fonts.ready});
   const problems=await p.evaluate(()=>{
    const box=s=>document.querySelector(s).getBoundingClientRect();
    const errors=[];
    if(document.documentElement.scrollWidth>innerWidth)errors.push('문서 너비');
    if(box('#course-video').bottom>box('#oc-controls').top+1)errors.push('자막 겹침');
    if(getComputedStyle(document.querySelector('#course-video')).objectFit!=='contain')errors.push('영상 잘림');
    if(box('#course-video').height<100||box('#oc-controls').bottom>innerHeight+1)errors.push('영상·조작부 높이');
    const buttons=[...document.querySelectorAll('.oc-controls button,.oc-controls input,.oc-controls select,.oc-time')];
    for(const [i,el] of buttons.entries()){
     const b=el.getBoundingClientRect();
     if(el.id!=='oc-time'&&(b.width<43||b.height<43))errors.push(el.id+' 터치');
     if(b.x<0||b.right>innerWidth||b.right>box('.oc-controls').right+.5)errors.push(el.id+' 범위');
     if(buttons.slice(i+1).some(other=>{const a=other.getBoundingClientRect();return a.x<b.right&&a.right>b.x&&a.y<b.bottom&&a.bottom>b.y}))errors.push(el.id+' 겹침');
    }
    return errors;
   });
   assert.deepEqual(problems,[],width+'px '+problems.join(', '));
  }
  await p.locator('#oc-outline').click();
  assert.equal(await p.locator('#lesson-panel').isVisible(),false);
  for(const [width,height] of [[844,390],[1280,720],[1440,960]]){
   await p.setViewportSize({width,height});
   await p.evaluate(()=>window.scrollTo(0,0));
   const bar=await p.locator('#oc-controls').boundingBox();
   assert(bar&&bar.y+bar.height<=height+1,width+'px 목차 접기 후 조작부');
  }
  await p.locator('#oc-outline').click();
  async function checkFullView(mode){
   await p.locator('#oc-fullscreen').click();
   await p.waitForSelector('.oc-video-stage'+mode+' #oc-exit',{timeout:5000});
   for(const [width,height] of [[375,812],[844,390],[320,568],[568,320],[1366,768]]){
    await p.setViewportSize({width,height});
    const video=await p.locator('#course-video').boundingBox(),bar=await p.locator('#oc-controls').boundingBox();
    assert(video.height>0&&Math.abs(video.y)<1&&Math.abs(video.width-width)<1&&video.y+video.height<=bar.y+1&&Math.abs(bar.y+bar.height-height)<1,width+'px 전체 화면 '+mode);
    await p.locator('#oc-exit').click({trial:true,timeout:2500});
   }
   await p.locator('#oc-repeat').click();
   assert.ok(await p.locator('.oc-video-stage'+mode+' #oc-repeat-panel').isVisible());
   await p.locator('#oc-repeat').click();
   await p.locator('#oc-exit').click();
   await p.waitForSelector('.lesson-info #oc-repeat-panel',{state:'attached'});
   assert.equal(await p.locator('#oc-fullscreen').evaluate(b=>!!b.closest('[inert]')),false);
   console.log(mode+' 전체 화면 5종과 종료 통과');
  }
  if(await p.evaluate(()=>document.fullscreenEnabled))await checkFullView(':fullscreen');
  await p.evaluate(()=>{document.querySelector('.oc-video-stage').requestFullscreen=()=>Promise.reject(new TypeError('denied'));});
  await checkFullView('.is-window-full');
  await p.locator('#oc-fullscreen').click();
  await p.waitForSelector('.is-window-full #oc-exit');
  await p.keyboard.press('Escape');
  await p.waitForSelector('#oc-exit',{state:'hidden'});
  assert.ok(await p.locator('#oc-fullscreen').evaluate(b=>b===document.activeElement));
  console.log('화면 '+sizes.length+'종 자막·조작부·목차·전체 화면 검사 통과');
  assert.deepEqual(errors,[]);
 }finally{await browser.close();}
}
run().catch(error=>{console.error(error);process.exitCode=1;});
