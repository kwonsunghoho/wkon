// 로컬 브라우저에서만 가상 장비·수강 기록으로 확인한다. 운영 스크립트와 모든 외부 요청 차단.
const {chromium}=require(process.env.ACADEMY_RUNTIME_MODULES+'/playwright-core');
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const base='http://localhost:32971';
const out=process.env.INTRO_OUT;
const config=full=>{
  const task={id:'task',title:'1분 자기소개 (가로모드)',kind:'video',intro:true,intro_app:'app',feed_class:'my-class',due_at:'2027-01-07T14:59:00Z',
    prompt:'가로 화면으로 1분 자기소개를 촬영해 제출해 주세요. 반에 공유하면 같은 반 친구들과 영상에 댓글을 남길 수 있어요.',
    previous:{body:'안녕하세요. 만나서 반갑습니다.',media_id:'prev',due_at:'2027-01-06T14:59:00Z'},first_clip:{media_id:'first',due_at:'2027-01-05T14:59:00Z'}};
  if(full){
    Object.assign(task,{due_at:'2027-01-12T14:59:00Z',title:'전신 답변 영상',fullbody:true,intro:false,prompt:'전신이 보이도록 직접 촬영한 답변 영상을 올려 주세요. 반에 공유하면 같은 반 친구들과 영상에 댓글을 남길 수 있어요.',previous:null,first_clip:null});
  }
  if(full==='advanced')Object.assign(task,{title:'영합각 심화 DAY 9',advanced:{day:9,topic:'실전 모의촬영',app:'app',enrollment:'en',lesson:'lesson',at:40},prompt:'실전처럼 처음부터 끝까지 답변해 주세요.'});
  if(full==='interview'){Object.assign(task,{title:'3분 실전 영상면접',prompt:'자기소개와 선택 문항을 이어서 3분 안에 답변해 주세요.'});window.practice=true;}
  const versions=[],work={id:'work',draft:'',revision:0,state:'draft'},comments=[];
  let stage;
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
      if(a==='open')return {data:structuredClone({task,work,versions,writable:true,video_stage:stage,video_practice:!!window.practice,can_remove_video:!!versions.length&&!!window.practice})};
      if(a==='stage_video'){
        if(versions.length||stage||p.revision!==work.revision)throw Error('임시 저장 오류');
        stage={media_id:p.media_id,saved_at:task.due_at};
        work.draft=p.body;work.revision++;
        return {data:{staged:true}};
      }
      if(a==='discard_video'){
        if(!stage||stage.media_id!==p.media_id||p.revision!==work.revision)throw Error('다른 임시 영상');
        stage=null;work.revision++;
        return {data:{removed:true}};
      }
      if(a==='withdraw_video'){
        if(p.version_id!==versions[0]?.id||p.work_id!==work.id||p.revision!==work.revision)throw Error('다른 영상');
        if(window.failRemove){window.failRemove=false;throw Error('network');}
        work.state='draft';work.revision++;task.feed_shared=false;versions.length=0;
        return {data:{removed:true}};
      }
      if(a==='draft'){work.draft=p.body;return {data:{revision:++work.revision}};}
      if(a==='submit'){
        if(!p.confirm_video||!stage||p.media_id!==stage.media_id||p.revision!==work.revision)throw Error('임시 제출 누락');
        if(p.feed_class!=='my-class')throw Error('반 정보 누락');
        requests.push(p);
        if(window.failOnce){window.failOnce=false;throw Error('network');}
        stage=null;task.feed_shared=true;
        work.state='submitted';work.draft=p.body;work.revision++;
        versions.push({id:'v',body:p.body,submitted_at:task.due_at,media:{id:p.media_id},reviews:[]});
        return {data:{ok:true}};
      }
      if(a==='comment'){
        const parent=comments.find(c=>c.id===p.parent);
        if(p.parent){
          window.replyCalls??=[];replyCalls.push(p);
          if(window.failReply){window.failReply=false;throw Error('재시도');}
          if(!parent || p.clip || p.second!=null)throw Error('잘못된 답글');
        }
        comments.push({...p,id:p.request,name:p.parent?'이서윤':'김하늘',own:!p.parent,sent:task.due_at,
          clip:parent?.clip||p.clip,second:parent?.second??p.second});
        return {data:{}};
      }
      if(a==='list')return {data:{tasks:full?[{...task,id:'intro',intro:true,fullbody:false,title:'1분 자기소개 (가로모드)'},task]:[task],day:task.due_at.slice(0,10),start:'2027-01-05',class:'a',class_name:'원더몬크 1반',now:task.due_at.slice(0,10)+'T10:00:00Z',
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
  page.setDefaultTimeout(12000);
  page.on('pageerror',e=>{errors.push(e.message);console.error(e.message);});
  await page.route('**/*',async route=>{
    const url=new URL(route.request().url());
    if(url.origin!==base)return route.abort();
    const f=decodeURIComponent(url.pathname.slice(1));
    if(!f || f.includes('..') || !fs.existsSync(f))return route.abort();
    if(f==='academy.html'){
      const doc=fs.readFileSync(f,'utf8').replace(/<script[^>]*>[\s\S]*?<\/script>/gi,'');
      return route.fulfill({contentType:'text/html',body:doc+'<script src="wonder-submission.js"></script><script src="wonder-interview.js"></script><script src="wonder-intro.js"></script><script src="academy.js"></script>'});
    }
    if(f==='audio/wonder-camera-guide.wav'||f.startsWith('vendor/pdfjs/'))return route.fulfill({path:path.resolve(f)});
    if(f==='vendor/wonder-video-codecs.mjs')return route.fulfill({path:path.resolve(f),contentType:'text/javascript'});
    if(!/^(wonder-[\w-]+\.js|academy\.js|[\w.-]+\.css|fonts\/.*|images\/.*)$/.test(f))return route.abort();
    return route.fulfill({path:path.resolve(f)});
  });
  const full=process.env.INTERVIEW?'interview':process.env.INTRO_DECK?'advanced':!!process.env.FULLBODY;
  await page.addInitScript(config,full);
  await page.goto(base+'/academy.html?course=co&task=task&due='+(full?'2027-01-12':'2027-01-07'));
  await wait('#wiOpen');
  if(process.env.INTRO_BUSY){
    // 실제 네트워크나 파일 처리 속도에 영향받지 않도록 변환이 끝나는 시점을 제어한다.
    const trigger=full?'#wiPractice':'#wiOpen';
    const label=await page.innerText(trigger);
    await page.evaluate(()=>{
      window.processing=signal=>new Promise((resolve,reject)=>{
        window.complete=ok=>{
          delete window.complete;
          if(ok)resolve();else reject(Error('파일을 열지 못했어요.'));
        };
        signal?.addEventListener('abort',()=>window.complete(false),{once:true});
      });
    });
    await page.route(base+'/wonder-slides.js*',route=>route.fulfill({contentType:'text/javascript',body:
      'export async function readSlides(file){await window.processing();return [URL.createObjectURL(file)];}'}));
    await page.route(base+'/wonder-video-file.js*',route=>route.fulfill({contentType:'text/javascript',body:
      'export async function prepareMissionVideo(file,report,signal){report(.3,1);await window.processing(signal);return file;}'}));
    const busy=async (kind,text)=>{
      await page.waitForFunction(()=>!!window.complete);
      assert(await page.isDisabled(trigger));
      assert.equal(await page.innerText(trigger),text);
      assert(await page.isHidden('#wiCamera'));
      await page.locator(trigger).evaluate(b=>b.scrollIntoView({block:'center',behavior:'instant'}));
      assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
      await shot(kind+'-375');
    };
    const finish=async result=>{
      if(result==='cancel')await click('#wiCancel');
      else await page.evaluate(ok=>window.complete(ok),result==='success');
      await wait(trigger+':enabled');
      assert(await page.isHidden('#wiCamera'));
    };
    await click('[data-cue=slides]');
    for(const result of ['error','success']){
      await page.setInputFiles('#wiDeck',path.resolve('images/MONC_Logo_Full_Package/assets/web/monc-logo-transparent-640.webp'));
      await busy('slides-loading','자료 준비 중…');
      await click('[data-cue=script]');
      assert(await page.isEnabled(trigger));
      assert.equal(await page.innerText(trigger),label);
      await click('[data-cue=slides]');
      assert(await page.isDisabled(trigger));
      assert.equal(await page.innerText(trigger),'자료 준비 중…');
      await finish(result);
      assert.equal(await page.innerText(trigger),label);
      assert(await page.isEnabled('#wiPick'));
      if(result==='error')assert.match(await page.innerText('#wiFilename'),/열지 못/);
      else await wait('#wiPreview');
    }
    if(full){
      await click('[data-cue=script]');
      for(const result of ['cancel','error','success']){
        await page.setInputFiles('#wiFile',path.resolve('scripts/fixtures/wonder-review-sample.mp4'));
        await busy('video-compressing','영상 압축 중…');
        assert(await page.isDisabled('#wiOpen'));
        await finish(result);
        assert(await page.isEnabled('#wiOpen'));
        assert.equal(await page.innerText(trigger),result==='success'?'다시 촬영':label);
        assert.equal(await page.isVisible('#wiSubmit'),result==='success');
        if(result==='cancel')assert.match(await page.innerText('#wiStatus'),/취소/);
        if(result==='error')assert.match(await page.innerText('#wiStatus'),/열지 못/);
      }
    }
    assert(await page.evaluate(()=>!calls.includes('prepare')));
    assert.deepEqual(errors,[]);console.log(full?'3분 자료 준비·압축 중 촬영 차단과 취소·오류·완료 복귀 통과':'1분 자료 준비 중 연결 차단과 오류·완료 복귀 통과');return;
  }
  const rotationGuide=async trigger=>{
    await page.setViewportSize({width:375,height:812});
    await page.locator(trigger).scrollIntoViewIfNeeded();
    assert(await page.isVisible('.wi-orient'));
    if(full)await shot('before-rotation');
    await click(trigger);await wait('#wiRotate');
    assert.match(await page.innerText('#wiRotate'),/5초 점검은 가로 화면/);
    assert.match(await page.innerText('#wiTip'),/회전 잠금/);
    assert(await page.isDisabled('#wiCheck') && await page.isHidden('#wiCheck') && await page.isHidden('#wiListen'));
    assert(await page.evaluate(()=>document.querySelector('#wiVoice').paused && document.querySelector('#wiCamera').scrollWidth<=innerWidth));
    await shot('rotate');
    await page.setViewportSize({width:812,height:375});
    await wait('#wiCheck:enabled');
    assert(await page.isHidden('#wiRotate'));
  };
  const rotateAfterCheck=async()=>{
    const devices=()=>page.evaluate(()=>[document.querySelector('#wiLive').srcObject.id,document.querySelector('#wiTest').src]);
    const before=await devices();
    assert.match(before[1],/^blob:/);
    await page.setViewportSize({width:375,height:812});
    await wait('#wiRotate');
    assert(await page.isHidden('#wiNext') && await page.isHidden('#wiCheck'));
    assert.match(await page.innerText('#wiRotate'),/점검 영상.*가로/);
    await shot('rotate-after-check-375');
    await page.setViewportSize({width:812,height:375});
    await wait('#wiNext:enabled');await wait('#wiCheck:enabled');
    assert(await page.isHidden('#wiRotate') && await page.isVisible('#wiTest'));
    assert.deepEqual(await devices(),before);
    assert(await page.evaluate(()=>document.querySelector('#wiLive').srcObject.active));
    await click('#wiNext');await wait('#wiOrientationWarning');
    assert.match(await page.innerText('#wiOrientationWarning'),/세로로 돌리면 촬영이 중단/);
    assert(await page.locator('#wiOrientationWarning').evaluate(el=>{
      const box=el.getBoundingClientRect();
      return box.left>=0 && box.top>=0 && box.right<=innerWidth && box.bottom<=innerHeight;
    }));
    await shot('orientation-warning-375');
  };
  if(full==='interview'){
    assert.equal(await page.locator('[data-cue]').count(),2);
    await click('#wiPractice');assert(await page.isHidden('#wiCamera'));
    await page.selectOption('#wiTopics',{index:2});
    assert.match(await page.inputValue('#wiQ1'),/뉴스룸/);
    await page.selectOption('#wiTopics',{index:0});
    await page.fill('#wiFirst','저는 Caring과 닮았습니다. 120회 이상 촬영 현장에서 근무하며 스태프의 식사를 챙겼습니다. 식사 여부를 확인했습니다. 기내에서도 승객의 작은 불편을 발견하겠습니다.');
    await page.fill('#wiSecond','가장 필요한 자질은 관찰력입니다. 식당에서 일하며 메뉴판 앞에서 망설이시는 고객을 보았습니다. 큰 글씨 메뉴판을 제공했습니다. 기내에서도 승객의 불편을 발견하겠습니다.');
    await page.locator('#wiSummarize').click();
    const check=()=>page.evaluate(()=>[...document.querySelectorAll('#wiOutline input')].map(x=>x.value));
    console.log(await check());
    assert((await check()).includes('Caring'));
    await page.fill('[aria-label="1번 핵심 구절 3"]','한 사람씩 식사 확인');
    for(const width of [1280,768,375]){
      await page.setViewportSize({width,height:812});
      await page.evaluate(()=>window.scrollTo(0,0));
      await page.evaluate(()=>document.fonts.ready);
      assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
      await shot('pair-'+width);
    }
    await rotationGuide('#wiPractice');
    await shot('device');
    await wait('#wiNext',28000);
    await rotateAfterCheck();
    assert.equal(await page.textContent('#wiTime'),'03:00');
    const visible=()=>page.evaluate(()=>{
      const v=document.getElementById('wiLive'),box=v.getBoundingClientRect(),s=getComputedStyle(v);
      const slide=document.querySelector('#wiReference').getBoundingClientRect();
      return v.srcObject?.active && !v.paused && v.videoWidth>0 && s.opacity==='1' && box.x<2 && box.y<2 && box.width>=innerWidth*.12 && box.width<=innerWidth*.16 && box.right<=slide.x+1 && document.querySelectorAll('#wiText>div').length===2 && !/닮았습니다|발견하겠습니다/.test(document.querySelector('#wiCamera').innerText) && !document.querySelector('#wiCamera textarea');
    });
    await page.waitForTimeout(400);
    await shot('pair-preview');
    assert(await visible());
    if(!process.env.INTERVIEW_FULL){
      await click('#wiGaze');await shot('gaze');
      await click('#wiTry');await wait('#wiResults video',15000);
      await click('#wiReturn');await page.selectOption('#wiSpot',{index:3});
      await click('#wiTry');await wait('#wiResults video:nth-child(2)',15000);
      await page.waitForFunction(()=>[...document.querySelectorAll('#wiResults video')].every(v=>v.readyState>=2 && v.duration>9 && v.duration<11));
      await shot('compare');
      assert.equal(await page.locator('#wiResults video').count(),2);
      await click('#wiReturn');await click('#wiReturn');
    }
    await click('#wiStart');await wait('#wiCount');
    assert(await page.isHidden('#wiOrientationWarning'));
    assert(await visible());
    await wait('#wiStop');assert(await visible());
    await shot('pair-recording');
    assert(await page.isHidden('#wiTarget') && await page.isHidden('#wiClose'));
    if(process.env.INTERVIEW_FULL){
      for(let i=0;i<17;i++){await page.waitForTimeout(10000);assert(await visible());}
      await wait('#wiSubmit:enabled',75000);
    }else{
      for(const width of [1280,768,667,568,812]){
        await page.setViewportSize({width,height:width===1280?768:width===568?320:375});
        await page.waitForTimeout(180);
        await shot('record-'+width);
        assert(await visible());
        assert(await page.evaluate(()=>{const el=document.querySelector('#wiText');return el.scrollHeight<=el.clientHeight+1 && el.scrollWidth<=el.clientWidth+1;}));
      }
      await click('#wiStop');await click('#wiContinue');await click('#wiStop');await click('#wiStop');await wait('#wiSubmit:enabled',45000);
    }
    const result=await page.evaluate(async()=>{
      const v=document.querySelector('#wiReview');await v.play();
      const blob=await (await fetch(v.src)).blob(),a=new AudioContext();
      const audio=await a.decodeAudioData(await blob.arrayBuffer());await a.close();
      return {seconds:v.duration,bytes:blob.size,channels:audio.numberOfChannels,volume:audio.getChannelData(0).some(x=>Math.abs(x)>.001)};
    });
    console.log(result);
    await page.locator('#wiReview').evaluate(v=>v.pause());
    await page.setViewportSize({width:375,height:812});
    assert(result.volume && result.bytes<52428800);
    if(process.env.INTERVIEW_FULL)assert(result.seconds>=179 && result.seconds<182);
    await click('#wiSubmit');await wait('#wiFinal');
    assert.match(await page.inputValue('#acBody'),/120회/);
    await click('#wiFinal');await wait('#wiRemove');
    await click('#wiRemove');await click('#wiDelete');await wait('#wiPractice');
    assert.match(await page.inputValue('#wiFirst'),/120회/);
    assert.match(await page.inputValue('#wiSecond'),/관찰력/);
    assert.deepEqual(errors,[]);console.log('3분 실전·실시간 카메라·원고 보존·테스트반 재제출 통과');return;
  }
  if(full==='advanced'){
    await click('[data-cue=slides]');
    await page.setInputFiles('#wiDeck',process.env.INTRO_DECK);
    await wait('#wiPreview',15000);await wait('#wiBrowse');await shot(process.env.INTRO_DECK.endsWith('.pdf')?'slides-pdf':'slides');
    await click('#wiBrowse button:last-child');
    await page.setViewportSize({width:812,height:375});
    await click('#wiPractice');await click('#wiCheck');await wait('#wiNext');await click('#wiNext');await click('#wiStart');await wait('#wiStop');
    assert.equal(await page.textContent('#wiPager span'),'2 / 2');
    await page.keyboard.press('ArrowLeft');
    assert.equal(await page.textContent('#wiPager span'),'1 / 2');
    await page.locator('#wiPage').evaluate(el=>el.decode());
    await shot(process.env.INTRO_DECK.endsWith('.pdf')?'presenting-pdf':'presenting');await click('#wiPager button:last-child');
    assert.equal(await page.textContent('#wiPager span'),'2 / 2');
    assert((await page.textContent('#wiTime')).startsWith('02:')||(await page.textContent('#wiTime'))==='03:00');
    await page.waitForTimeout(2100);await click('#wiStop');await click('#wiStop');await wait('#wiSubmit:enabled',30000);
    assert(await page.evaluate(()=>!calls.includes('prepare')&&!document.getElementById('wiLive').srcObject));
    assert.deepEqual(errors,[]);console.log('심화 영상 자료 전환·가로 촬영·미리보기 통과');return;
  }
  if(full){
    assert.equal(await page.locator('#wiCamera,#acBody').count(),0);
    for(const width of [1280,768,375]){
      await page.setViewportSize({width,height:812});
      await page.evaluate(()=>{window.scrollTo(0,0);return document.fonts.ready;});
      await shot('full-'+width);
      assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    }
    await page.setInputFiles('#wiFile',{name:'error.mp4',mimeType:'video/mp4',buffer:Buffer.from('error')});
    await wait('#wiStatus.ac-error');
    assert(await page.isHidden('#wiSubmit'));
    const original=await page.evaluate(async duration=>{
      const logo=new Image();logo.src='images/MONC_Logo_Full_Package/assets/web/monc-logo-transparent-640.webp';await logo.decode();
      const canvas=document.createElement('canvas');
      canvas.width=900;canvas.height=1600;
      const ctx=canvas.getContext('2d'),stream=canvas.captureStream(25);
      const audio=new AudioContext(),osc=audio.createOscillator(),sink=audio.createMediaStreamDestination();
      osc.connect(sink);osc.start();stream.addTrack(sink.stream.getAudioTracks()[0]);
      const recorder=new MediaRecorder(stream,{mimeType:'video/mp4;codecs=avc1.42E028,mp4a.40.2',videoBitsPerSecond:12000000});
      const parts=[];
      recorder.ondataavailable=e=>parts.push(e.data);
      const done=new Promise(y=>recorder.onstop=y);
      recorder.start();
      const draw=setInterval(()=>{
        const sky=ctx.createLinearGradient(0,0,0,1600+250*Math.sin(performance.now()/1300));
        sky.addColorStop(0,'#91badf');sky.addColorStop(.4,'#ffe0bc');sky.addColorStop(1,'#193d6b');
        ctx.fillStyle=sky;ctx.fillRect(0,0,900,1600);
        ctx.globalAlpha=.48;
        const logoWidth=canvas.width*.92;
        const logoHeight=logoWidth*logo.naturalHeight/logo.naturalWidth;
        ctx.drawImage(logo,(canvas.width-logoWidth)/2,(canvas.height-logoHeight)/2,logoWidth,logoHeight);
        ctx.globalAlpha=.25;
        for(let i=0;duration>60000 && i<500;i++){
          ctx.fillStyle=i%2?'#60a5fa':'#e2e8f0';ctx.fillRect(Math.random()*900,Math.random()*1600,12,12);
        }
        ctx.globalAlpha=1;
      },40);
      await new Promise(y=>setTimeout(y,duration));clearInterval(draw);recorder.stop();await done;
      stream.getTracks().forEach(t=>t.stop());await audio.close();
      window.sourceFile=new File(parts,'sample.mp4',{type:'video/mp4'});
      window.pick=()=>{
        const transfer=new DataTransfer();transfer.items.add(sourceFile);
        const input=document.querySelector('#wiFile');input.files=transfer.files;input.dispatchEvent(new Event('change'));
      };
      pick();document.querySelector('#wiCancel').click();
      return sourceFile.size;
    },process.env.LONG_VIDEO?78500:4400);
    if(process.env.LONG_VIDEO)assert(original>52428800);
    await wait('#wiOpen:enabled');
    assert(await page.isHidden('#wiSubmit'));
    await page.evaluate(()=>pick());
    await wait('#wiSubmit:enabled,#wiStatus.ac-error',60000);
    assert(await page.isVisible('#wiSubmit'),await page.textContent('#wiStatus'));
    const result=await page.evaluate(async()=>{
      const v=document.querySelector('#wiReview');await v.play();
      const blob=await (await fetch(v.src)).blob();
      const {Input,BlobSource,MP4}=await import('./vendor/wonder-video-codecs.mjs?v=1.66.5');
      const input=new Input({source:new BlobSource(blob),formats:[MP4]});
      const audio=await (await input.getPrimaryAudioTrack()).getCodec();
      input.dispose();
      return {size:blob.size,audio,width:v.videoWidth,height:v.videoHeight,duration:v.duration,private:!calls.includes('prepare')};
    });
    console.log({original,...result});
    assert(result.private && result.size<original && result.audio==='aac' && result.width===720 && result.height===1280 && result.duration>=4);
    await page.waitForTimeout(500);
    await page.locator('#wiReview').evaluate(v=>v.scrollIntoView({block:'start'}));
    await page.waitForTimeout(450);
    assert(await page.locator('#wiReview').evaluate(v=>Math.abs(v.clientHeight-v.clientWidth*v.videoHeight/v.videoWidth)<2 && v.clientWidth===innerWidth && document.documentElement.scrollWidth<=innerWidth));
    await shot('full-ready');
    await click('#wiSubmit');await wait('#wiFinal');
    assert.equal(await page.evaluate(()=>requests.length),0);
    assert.equal(await page.locator('#wiFeed').count(),0);
    await shot('stage-full-375');
    await click('#wiRemove');await click('#wiDelete');await wait('#wiOpen');
    await page.evaluate(()=>{window.practice=true;pick();});
    await wait('#wiSubmit:enabled',60000);
    await click('#wiSubmit');await wait('#wiFinal');
    await shot('stage-practice-375');
    await click('#wiFinal');await wait('#wiFeed');assert.match(await page.innerText('.wi-result'),/같은 반 피드에 영상을 공유했어요/);
    assert(await page.evaluate(size=>clip.size>0 && requests[0].body==='' && !calls.includes('draft'),result.size));
    await shot('full-sent');
    await click('#wiPlay');
    await page.waitForFunction(()=>document.querySelector('#wiPlayer video')?.readyState>=2);
    assert(await page.locator('#wiPlayer video').evaluate(v=>Math.abs(v.clientHeight-v.clientWidth*v.videoHeight/v.videoWidth)<2 && v.clientWidth===innerWidth && document.documentElement.scrollWidth<=innerWidth));
  }else{
    assert.match(await page.textContent('.wi-copy'),/최대 100초/);
    assert.match(await page.textContent('#wiHelp'),/최대 100초/);
    assert.equal(await page.locator('#acBody').inputValue(),'안녕하세요. 만나서 반갑습니다.');
    for(const width of [1280,768,375]){
      await page.setViewportSize({width,height:812});
      await page.evaluate(()=>window.scrollTo(0,0));
      await page.evaluate(()=>document.fonts.ready);
      await shot('intro-'+width);
      assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    }
    await page.fill('#acBody','저는 경청과 관찰력을 중요하게 생각합니다. 도서관에서 30명의 방문객을 안내했습니다. 글씨가 큰 안내판을 제작했습니다. 먼저 불편을 발견하겠습니다.');
    await click('#wiSummarize');await page.fill('.wi-key','경청과 관찰력');
    await shot('keywords');
    await page.locator('#wiOpen').evaluate(b=>b.scrollIntoView({block:'center',behavior:'instant'}));
    await shot('before-rotation');
    await page.evaluate(()=>{window.gum=navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);navigator.mediaDevices.getUserMedia=async()=>{throw new DOMException('','NotAllowedError')};});
    await click('#wiOpen');await wait('#wiStatus.ac-error');await shot('denied');
    await page.evaluate(()=>navigator.mediaDevices.getUserMedia=window.gum);
    await rotationGuide('#wiOpen');
    await click('#wiCheck');await wait('#wiNext');
    assert(await page.evaluate(()=>!calls.includes('prepare')));
    await page.waitForFunction(()=>{const v=document.getElementById('wiTest');return !v.paused && !v.muted && v.currentTime>.2});
    await shot('sound');
    await click('#wiListen');
    const volume=await page.evaluate(async()=>{
      const a=new AudioContext();
      try{
        const get=async src=>{
          const buffer=await a.decodeAudioData(await (await fetch(src)).arrayBuffer());
          let peak=0;for(const x of buffer.getChannelData(0))peak=Math.max(peak,Math.abs(x));
          return {duration:buffer.duration,peak};
        };
        return [await get(document.getElementById('wiTest').src),await get(document.getElementById('wiVoice').src)];
      }finally{await a.close()}
    });
    console.log('점검 녹음 및 안내 음성',volume);
    assert(volume.every(v=>v.peak>.001&&v.duration>4));
    await rotateAfterCheck();
    assert.equal(await page.textContent('#wiTime'),'01:40');
    await click('#wiStart');await wait('#wiCount');
    assert(await page.isHidden('#wiOrientationWarning'));
    await wait('#wiStop');
    await page.waitForTimeout(1500);await shot('recording');
    assert.equal(await page.locator('#wiLive').evaluate(v=>getComputedStyle(v).opacity),'1');
    assert((await page.innerText('#wiText')).includes('경청과 관찰력'));
    assert(await page.evaluate(()=>document.getElementById('wiTest').paused && document.getElementById('wiVoice').paused));
    assert(await page.evaluate(()=>document.querySelector('#wiStop').getBoundingClientRect().bottom<=innerHeight));
    await click('#wiStop');await click('#wiStop');await wait('#wiSubmit');
    assert(await page.evaluate(()=>!document.querySelector('#wiLive').srcObject && !calls.includes('prepare')));
    await click('#wiOpen');await click('#wiCheck');
    await page.setViewportSize({width:375,height:812});
    await wait('#wiStatus.ac-error');
    assert(await page.evaluate(()=>!document.querySelector('#wiLive').srcObject && document.querySelector('#wiSubmit').textContent==='1번째 영상 임시 제출'));
    await page.setViewportSize({width:812,height:375});
    await page.evaluate(()=>{
      const v=document.getElementById('wiTest'),play=v.play.bind(v);
      v.play=()=>{v.play=play;return Promise.reject(new DOMException('','NotAllowedError'));};
    });
    await click('#wiOpen');await click('#wiCheck');await wait('#wiNext');
    await page.waitForFunction(()=>document.getElementById('wiTip').textContent.includes('내 목소리 듣기'));
    await click('#wiListen');
    await page.waitForFunction(()=>!document.getElementById('wiTest').paused);
    await click('#wiNext');await click('#wiStart');await wait('#wiStop');
    if(process.env.INTRO_FULL){
      await page.waitForSelector('#wiCamera',{state:'hidden',timeout:115000});
      assert.equal(await page.locator('#wiStatus.ac-error').count(),0);
    }else{
      await page.waitForTimeout(2400);await click('#wiStop');await click('#wiStop');
    }
    await page.waitForSelector('#wiCamera',{state:'hidden'});
    await wait('#wiSubmit:enabled',45000);
    await page.setViewportSize({width:375,height:812});
    assert.equal(await page.textContent('#wiSubmit'),'2번째 영상 임시 제출');
    await page.evaluate(()=>{window.scrollTo(0,0);return document.querySelector('#wiReview').play();});
    await page.waitForTimeout(350);
    assert.match(await page.innerText('#wiSharing'),/개인 원고와 원더로그/);
    await shot('review');
    await page.evaluate(()=>{window.failUpload=true;window.failOnce=true;});
    await click('#wiSubmit');await wait('#wiStatus.ac-error');
    assert.equal(await page.evaluate(()=>requests.length),0);
    await click('#wiSubmit');await wait('#wiFinal');
    assert.equal(await page.evaluate(()=>requests.length),0);
    assert.equal(await page.locator('#wiFeed').count(),0);
    await page.evaluate(()=>window.scrollTo(0,0));
    await shot('stage-intro-375');
    await click('#wiRemove');await wait('#wiDelete');await click('#wiKeep');
    await click('#wiFinal');await wait('#wiStatus.ac-error');
    await click('#wiFinal');await wait('#wiFeed');assert.match(await page.innerText('.wi-result'),/같은 반 피드에 영상을 공유했어요/);await shot('submitted');
    const {calls,requests,size,mime,duration}=await page.evaluate(async()=>{
      const v=document.createElement('video');v.src=URL.createObjectURL(clip);await new Promise((y,n)=>{v.onloadedmetadata=y;v.onerror=n;});
      return {calls,requests,size:clip.size,mime:clip.type,duration:v.duration};
    });
    console.log({calls,size,mime,duration});
    assert(size>0&&size<52428800);
    assert.equal(calls.filter(x=>x==='wonder_submit').length,2);
    assert.equal(requests.length,2);assert.deepEqual(requests[0],requests[1]);assert.equal(requests[0].body,'저는 경청과 관찰력을 중요하게 생각합니다. 도서관에서 30명의 방문객을 안내했습니다. 글씨가 큰 안내판을 제작했습니다. 먼저 불편을 발견하겠습니다.');
    assert.equal(calls.filter(x=>x==='prepare').length,1);assert(calls.includes('resume'));
    if(process.env.INTRO_FULL)assert(duration>=99 && duration<101);
  }
  await page.setViewportSize({width:375,height:812});
  await page.evaluate(()=>{document.querySelector('#wiPlayer').replaceChildren();window.scrollTo(0,0);});
  await shot(full?'full-result-375':'result-375');
  if(!full){
    assert.equal(await page.locator('#wiRemove,#wiDelete,#wiFinal').count(),0);
    assert.match(await page.innerText('.wi-result'),/관리자에게 확정 해제/);
  }else{
  await click('#wiRemove');await wait('#wiDelete');
  await shot('full-delete-375');
  for(const width of [320,768,1280,375]){
    await page.setViewportSize({width,height:812});
    assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  }
  await click('#wiKeep');
  assert.equal(await page.evaluate(()=>calls.includes('withdraw_video')),false);
  await click('#wiRemove');
  await page.evaluate(()=>window.failRemove=true);
  await click('#wiDelete');await wait('#wiStatus.ac-error');
  await click('#wiDelete');await wait('#wiOpen');
  assert.equal(await page.locator('#wiDelete,#wiFeed,#wiPlay').count(),0);
    await page.evaluate(()=>pick());await wait('#wiSubmit:enabled',60000);
    await click('#wiSubmit');await wait('#wiFinal');await click('#wiFinal');await wait('#wiFeed');
    assert(await page.evaluate(()=>requests.at(-1).request_id!==requests[0].request_id));
  }
  await page.evaluate(async()=>{
    document.body.className='wm';
    document.body.innerHTML='<main class="wm-wrap public wm-training" style="padding-top:12px"><header class="wm-heading"><div><h1>내 원더몬크</h1><p id="student"></p></div></header><div id="wmFeed"></div></main>';
    for(const name of ['wonder.css','wonder-feed.css','wonder-week-manager.css']){
      const link=document.createElement('link');link.rel='stylesheet';link.href=name;document.head.append(link);
    }
    const {dailyFeed}=await import('./wonder-feed.js');
    window.feed=dailyFeed(document.getElementById('wmFeed'),'app',[],()=>'/');
  });
  await wait('.wf-project-logo');
  await page.locator('.wf-project-logo').evaluate(img=>img.decode());
  assert.equal(await page.locator('.wf-project-logo').getAttribute('src'),'images/MONC_Logo_Full_Package/assets/web/monc-logo-transparent-640.webp');
  for(const width of [1280,768,375]){
    await page.setViewportSize({width,height:812});
    await page.evaluate(()=>window.scrollTo(0,0));
    assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    await shot((full?'full-bg-':'intro-bg-')+width);
  }
  await click('.wf-post summary');await click('[data-play]');await wait('[data-mark]');
  const at=(full?process.env.LONG_VIDEO:process.env.INTRO_FULL)?75:1;
  const reached=()=>page.waitForFunction(sec=>{
    const video=document.querySelector('.wf-item video');
    return video?.readyState>=2 && !video.seeking && video.currentTime>=sec;
  },at,{timeout:12000});
  if(at>1)await page.locator('.wf-item video').evaluate(async v=>{
    await v.play();v.pause();v.currentTime=75.25;
  });
  await reached();
  await click('[data-mark]');
  const good='[data-comment] [name=good]', improve='[data-comment] [name=improve]';
  await page.evaluate(()=>document.fonts.ready);
  assert.match(await page.locator(good).evaluate(e=>getComputedStyle(e).fontFamily),/MONC Home/);
  await page.evaluate(()=>window.scrollTo(0,document.body.scrollHeight));
  await shot(full?'full-form-375':'form-375');
  await click('[aria-label="댓글 등록"]');
  await wait('.wf-error:not(:empty)');
  await page.fill(good,'가'.repeat(1199));
  await click('[aria-label="댓글 등록"]');
  assert.match(await page.textContent('.wf-error'),/1,200/);
  await page.fill(good,'첫인사할 때 미소가 자연스러워요.');
  await page.fill(improve,'마지막 문장은 조금 더 천천히 말해 보세요.');
  await click('button[aria-label="댓글 등록"]');await wait('[data-jump]');
  assert.deepEqual(await page.locator('.wf-comment .wf-point strong').allTextContents(),['1) 좋은 점','2) 보완할 점']);
  assert.equal(await page.locator('.wf-comment').count(),1);
  await page.locator('.wf-comment').evaluate(e=>e.scrollIntoView({block:'center'}));
  await shot(full?'full-post-375':'post-375');
  await click('[data-jump]');await wait('.wf-item video');
  if(at>1)assert((await page.textContent('[data-jump]')).includes('01:15'));
  await reached();
  assert((await page.textContent('[data-jump]')).includes(full?'전신 답변 영상':'1분 자기소개'));
  if(full)assert(await page.locator('.wf-item video').evaluate(v=>Math.abs(v.clientHeight-v.clientWidth*v.videoHeight/v.videoWidth)<2));
  await page.locator('[data-jump]').scrollIntoViewIfNeeded();
  await shot(full?'full-peer':'peer');
  const reply='[data-reply]', field='[data-parent] textarea', send='[aria-label="답글 등록"]';
  await page.fill(good,'작성 중인 새 댓글');
  await page.fill(improve,'작성 중인 보완할 점');
  await click(reply);
  await page.fill(field,'고마워요! 다음에는 조금 더 천천히 말해 볼게요.');
  await click(reply);
  assert.equal(await page.locator(field).count(),0);
  await click(reply);
  assert.match(await page.inputValue(field),/고마워요/);
  await page.evaluate(()=>{window.failReply=true;});
  await click(send);await wait('.wf-reply-editor .wf-error:not(:empty)');
  assert.match(await page.inputValue(field),/고마워요/);
  await click(send);await wait('.wf-reply');
  assert(await page.evaluate(()=>replyCalls.length===2 && replyCalls[0].request===replyCalls[1].request && replyCalls[0].parent && !replyCalls[0].clip));
  assert.equal(await page.inputValue(good),'작성 중인 새 댓글');
  assert.equal(await page.inputValue(improve),'작성 중인 보완할 점');
  assert.equal(await page.locator('[data-jump]').count(),1);
  assert.equal(await page.locator('.wf-reply [data-reply]').count(),0);
  for(const width of [1280,768,375]){
    await page.setViewportSize({width,height:812});
    await page.evaluate(()=>window.scrollTo(0,document.body.scrollHeight));
    assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    await shot((full?'answer-thread-':'intro-thread-')+width);
  }
  await page.fill(improve,'');
  await page.fill(good,'목소리가 또렷해서 듣기 편했어요.');
  await click('[aria-label="댓글 등록"]');await page.locator('[data-reply]').nth(1).waitFor();
  assert.equal(await page.locator('.wf-comment').nth(1).locator('.wf-point').count(),1);
  const normal=page.locator('.wf-comment').nth(1);
  assert.equal(await normal.locator('[data-jump]').count(),0);
  await normal.evaluate(e=>e.scrollIntoView({block:'center'}));
  await shot(full?'full-normal-375':'normal-375');
  await page.locator('[data-reply]').nth(1).click();
  await page.fill(field,'고마워요!');
  await click(send);await page.locator('.wf-reply').nth(1).waitFor();
  assert.equal(await page.locator('.wf-comment').nth(1).locator('.wf-reply p').textContent(),'고마워요!');
  await page.locator('[data-reply]').first().click();
  await page.locator(field).scrollIntoViewIfNeeded();
  await shot(full?'answer-writing':'intro-writing');
  await page.evaluate(async()=>{
    window.feed.dispose();
    const {weekPlan}=await import('./wonder-week-manager.js');
    MONC.sb.rpc=async()=>({data:{start:'2027-01-05',today:'2027-01-05',weeks:6,items:[]}});
    await weekPlan(document.getElementById('wmFeed'),{groups:[{name:'1반',id:'g',kind:'class'}],program:{id:'p'}});
  });
  assert(await page.isHidden('[data-fullbody]'));
  if(full)await click('[data-planned="2027-01-12"]');
  await click(full?'[data-fullbody]':'[data-intro]');
  assert.equal(await page.locator('[name=kind]').inputValue(),'video');
  assert.equal(await page.locator('[name=time]').inputValue(),'23:59');
  await shot(full?'full-plan':'schedule');
  await click('[data-preview]');await wait('[data-save]');
  assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  assert.deepEqual(errors,[]);
  console.log(full?'개인 파일·압축 취소·음성·재생·전신 제출·장면 댓글·편성 확인':'원고·권한·가로모드·점검·재촬영·제출 재시도·시점 댓글·편성 확인');
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
