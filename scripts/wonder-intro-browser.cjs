// 로컬 브라우저에서만 가상 장비·수강 기록으로 확인한다. 운영 스크립트와 모든 외부 요청 차단.
const {chromium}=require(process.env.ACADEMY_RUNTIME_MODULES+'/playwright-core');
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const base='http://localhost:32971';
const out=process.env.INTRO_OUT;
const config=()=>{
  const task={id:'task',title:'1분 자기소개 (가로모드)',kind:'video',intro:true,intro_app:'app',due_at:'2027-01-07T14:59:00Z',
    prompt:'가로 화면으로 1분 자기소개를 촬영해 제출해 주세요. 반에 공유하면 같은 반 친구들과 영상에 댓글을 남길 수 있어요.',
    previous:{body:'안녕하세요. 만나서 반갑습니다.',media_id:'prev',due_at:'2027-01-06T14:59:00Z'},first_clip:{media_id:'first',due_at:'2027-01-05T14:59:00Z'}};
  const versions=[],work={id:'work',draft:'',revision:0,state:'draft'},comments=[];
  window.calls=[];window.requests=[];
  window.MONC={requireSession:async()=>({user:{id:'student'}}),requireConsent:async()=>true,sb:{
    rpc:async(name,{p_action:a,act,p})=>{
      if(name==='wonder_submission'){
        if(act==='scope')return {data:{enabled:true}};
        if(act==='submit'){
          if(p.work!=='work'||p.source!=='daily')throw Error('다른 과제');
          calls.push('wonder_submit');
          const result=await MONC.sb.rpc('academy_api',{p_action:'submit',p:p.payload});
          return {data:{saved:true,result:result.data}};
        }
        return {data:{logged:true}};
      }
      calls.push(a);
      if(a==='bootstrap')return {data:{courses:[{id:'co',title:'원더몬크'}],enrollments:[{id:'en',course_id:'co',starts_on:'2027-01-05'}]}};
      if(a==='open')return {data:structuredClone({task,work,versions,writable:true})};
      if(a==='draft'){work.draft=p.body;return {data:{revision:++work.revision}};}
      if(a==='submit'){
        requests.push(p);
        if(window.failOnce){window.failOnce=false;throw Error('network');}
        work.state='submitted';
        versions.push({id:'v',body:p.body,submitted_at:task.due_at,media:{id:p.media_id},reviews:[]});
        return {data:{ok:true}};
      }
      if(a==='comment'){comments.push({...p,name:'김하늘',own:true,sent:task.due_at});return {data:{}};}
      if(a==='list')return {data:{tasks:[task],day:'2027-01-07',start:'2027-01-05',class:'a',class_name:'원더몬크 1반',now:'2027-01-07T10:00:00Z',
        posts:[{name:'이서윤',id:'post',posted:task.due_at,comments,items:[{...task,id:'share',bytes:clip.size,mime:clip.type}]}]}};
      throw Error(a);
    },functions:{invoke:async(_,{body})=>({data:clip.slice(body.offset,body.offset+4*1024*1024)})}
  }};
  window.MONC_MEDIA={
    prepare:async(_,file)=>{calls.push('prepare');window.clip=file;return {id:'media'};},
    upload:async(_t,_f,progress)=>{calls.push('upload');progress(45);if(window.failUpload){window.failUpload=false;throw Object.assign(Error('중단'),{resume:async()=>calls.push('resume')});}},
    finish:async id=>({id}),read:async()=>({url:URL.createObjectURL(clip)})
  };
};
(async()=>{
 const browser=await chromium.launch({channel:'msedge',headless:true,args:['--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream']});
 const errors=[];
 try{
  const page=await browser.newPage({viewport:{width:375,height:812},hasTouch:true,isMobile:true});
  const click=s=>page.locator(s).click(),wait=(s,timeout=10000)=>page.waitForSelector(s,{timeout});
  const shot=async file=>{if(out)await page.screenshot({path:path.join(out,file+'.png')});};
  page.setDefaultTimeout(5000);
  page.on('pageerror',e=>{errors.push(e.message);console.error(e.message);});
  await page.route('**/*',async route=>{
    const url=new URL(route.request().url());
    if(url.origin!==base)return route.abort();
    const f=decodeURIComponent(url.pathname.slice(1));
    if(!f || f.includes('..') || !fs.existsSync(f))return route.abort();
    if(f==='academy.html'){
      const doc=fs.readFileSync(f,'utf8').replace(/<script[^>]*>[\s\S]*?<\/script>/gi,'');
      return route.fulfill({contentType:'text/html',body:doc+'<script src="wonder-submission.js"></script><script src="wonder-intro.js"></script><script src="academy.js"></script>'});
    }
    if(!/^(wonder-[\w-]+\.js|academy\.js|[\w.-]+\.css|fonts\/.*|images\/.*)$/.test(f))return route.abort();
    return route.fulfill({path:path.resolve(f)});
  });
  await page.addInitScript(config);
  await page.goto(base+'/academy.html?course=co&task=task&due=2027-01-07');
  await wait('#wiOpen');
  assert.equal(await page.locator('#acBody').inputValue(),'안녕하세요. 만나서 반갑습니다.');
  for(const width of [1280,768,375]){
    await page.setViewportSize({width,height:812});
    await page.evaluate(()=>window.scrollTo(0,0));
    await page.evaluate(()=>document.fonts.ready);
    await shot('intro-'+width);
    assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  }
  await page.fill('#acBody','오늘은 조금 천천히 말하겠습니다.');
  await page.evaluate(()=>{window.gum=navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);navigator.mediaDevices.getUserMedia=async()=>{throw new DOMException('','NotAllowedError')};});
  await click('#wiOpen');await wait('#wiStatus.ac-error');await shot('denied');
  await page.evaluate(()=>navigator.mediaDevices.getUserMedia=window.gum);
  await click('#wiOpen');await wait('#wiCheck');await shot('rotate');
  assert(await page.isDisabled('#wiCheck'));
  await page.setViewportSize({width:812,height:375});
  await click('#wiCheck');await wait('#wiStart');
  assert(await page.evaluate(()=>!calls.includes('prepare')));
  await page.evaluate(()=>document.querySelector('#wiTest').play());
  await click('#wiStart');await wait('#wiStop');
  await page.waitForTimeout(1500);await shot('recording');
  assert(await page.evaluate(()=>document.querySelector('#wiStop').getBoundingClientRect().bottom<=innerHeight));
  await click('#wiStop');await wait('#wiSubmit');
  assert(await page.evaluate(()=>!document.querySelector('#wiLive').srcObject && !calls.includes('prepare')));
  await click('#wiOpen');await click('#wiCheck');
  await page.setViewportSize({width:375,height:812});
  await wait('#wiStatus.ac-error');
  assert(await page.evaluate(()=>!document.querySelector('#wiLive').srcObject && document.querySelector('#wiSubmit').textContent==='1번째 영상 제출'));
  await page.setViewportSize({width:812,height:375});
  await click('#wiOpen');await click('#wiCheck');await wait('#wiStart');await click('#wiStart');await wait('#wiStop');
  if(process.env.INTRO_FULL){
    await page.waitForSelector('#wiCamera',{state:'hidden',timeout:70000});
    assert.equal(await page.locator('#wiStatus.ac-error').count(),0);
  }else{
    await page.waitForTimeout(2400);await click('#wiStop');
  }
  await page.waitForSelector('#wiCamera',{state:'hidden'});
  await wait('#wiSubmit');
  await page.setViewportSize({width:375,height:812});
  assert.equal(await page.textContent('#wiSubmit'),'2번째 영상 제출');
  await page.evaluate(()=>{window.scrollTo(0,0);return document.querySelector('#wiReview').play();});
  await page.waitForTimeout(350);
  await shot('review');
  await page.evaluate(()=>{window.failUpload=true;window.failOnce=true;});
  await click('#wiSubmit');await wait('#wiStatus.ac-error');
  assert.equal(await page.evaluate(()=>requests.length),0);
  await click('#wiSubmit');await wait('#wiStatus.ac-error');
  await click('#wiSubmit');await wait('#wiFeed');await shot('submitted');
  const {calls,requests,size,mime,duration}=await page.evaluate(async()=>{
    const v=document.createElement('video');v.src=URL.createObjectURL(clip);await new Promise((y,n)=>{v.onloadedmetadata=y;v.onerror=n;});
    return {calls,requests,size:clip.size,mime:clip.type,duration:v.duration};
  });
  console.log({calls,size,mime,duration});
  assert(size>0&&size<52428800);
  assert.equal(calls.filter(x=>x==='wonder_submit').length,2);
  assert.equal(requests.length,2);assert.deepEqual(requests[0],requests[1]);assert.equal(requests[0].body,'오늘은 조금 천천히 말하겠습니다.');
  assert.equal(calls.filter(x=>x==='prepare').length,1);assert(calls.includes('resume'));
  if(process.env.INTRO_FULL)assert(duration>=59 && duration<61);
  await page.evaluate(async()=>{
    document.body.className='wm';
    document.body.innerHTML='<main class="wm-wrap public wm-training" style="padding-top:12px"><header class="wm-heading"><div><h1>내 원더몬크</h1><p id="student"></p></div></header><div id="wmFeed"></div></main>';
    for(const name of ['wonder.css','wonder-feed.css','wonder-week-manager.css']){
      const link=document.createElement('link');link.rel='stylesheet';link.href=name;document.head.append(link);
    }
    const {dailyFeed}=await import('./wonder-feed.js');
    window.feed=dailyFeed(document.getElementById('wmFeed'),'app',[],()=>'/');
  });
  await click('.wf-post summary');await click('[data-play]');await wait('[data-mark]');
  await page.waitForTimeout(1250);
  await click('[data-mark]');await page.fill('.wf-post textarea','첫인사할 때 시선이 자연스러워요.');
  await click('button[aria-label="댓글 등록"]');await wait('[data-jump]');
  await click('[data-jump]');await wait('.wf-item video');
  await page.waitForTimeout(400);
  assert(await page.evaluate(()=>document.querySelector('.wf-item video').currentTime>=1));
  await shot('peer');
  await page.evaluate(async()=>{
    window.feed.dispose();
    const {weekPlan}=await import('./wonder-week-manager.js');
    MONC.sb.rpc=async()=>({data:{start:'2027-01-05',today:'2027-01-05',weeks:6,items:[]}});
    await weekPlan(document.getElementById('wmFeed'),{groups:[{name:'1반',id:'g',kind:'class'}],program:{id:'p'}});
  });
  await click('[data-intro]');
  assert.equal(await page.locator('[name=kind]').inputValue(),'video');
  assert.equal(await page.locator('[name=time]').inputValue(),'23:59');
  await shot('schedule');
  await click('[data-preview]');await wait('[data-save]');
  assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  assert.deepEqual(errors,[]);
  console.log('원고·권한·가로모드·점검·재촬영·제출 재시도·시점 댓글·편성 확인');
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
