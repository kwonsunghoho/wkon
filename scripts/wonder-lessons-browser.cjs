// 가상 테스트반에서만 글 제출과 촬영을 확인한다. 외부 통신과 운영 설정 스크립트는 차단한다.
const {chromium}=require(process.env.ACADEMY_RUNTIME_MODULES+'/playwright-core');
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const origin='https://lessons.test',out=process.env.INTRO_OUT;
function session(){
  const mode=new URLSearchParams(location.search).get('task');
  const admin=!mode.startsWith('student'),advanced=mode.includes('advanced'),saved=mode==='advanced-saved';
  window.rangeScopes=[];
  // 외부 서비스 워커 없이 최초 활성화와 등록 차단을 각각 재현한다.
  const sw=new EventTarget();
  sw.register=async (script,{scope})=>{
    rangeScopes.push([script,scope]);
    if(mode==='expression-partial')throw Error('등록 차단');
    setTimeout(()=>{sw.controller={};sw.dispatchEvent(new Event('controllerchange'));},100);
  };
  Object.defineProperty(navigator,'serviceWorker',{value:sw});
  // 공통 자료의 정수 종료 초가 영상보다 0.9초 길 때와 한 초 이상 잘못된 경우를 구분한다.
  if(mode==='expression-end'||mode==='expression-outside'){
    Object.defineProperty(HTMLVideoElement.prototype,'duration',{get:()=>mode==='expression-end'?7.1:7});
  }
  const task={id:mode,course_id:'course',due_at:'2027-01-08T14:59:59Z',
    title:advanced?'3분 실전 영상면접':'영합각 · 글 제출',kind:advanced?'video':'text',
    prompt:advanced?'두 문항에 3분 안에 답해 보세요.':'연습할 답변을 작성해 보세요.',fullbody:advanced};
  if(mode==='student-advanced')Object.assign(task,{title:'영합각 심화 DAY 9',
    advanced:{day:9,topic:'실전 연습',enrollment:'en',lesson:'regular',app:'app',at:40}});
  if(mode==='student-linked')task.challenge={code:'expression',day:3,mission:'linked-day-3'};
  const work={id:'work',revision:0,state:saved?'submitted':'draft',draft:''};
  const versions=saved?[{id:'version',media:{id:'clip'},submitted_at:task.due_at,body:'',reviews:[]}]:[];
  const courseId='expression-advanced';
  window.submits=0;window.catalog=[];window.plays=[];
  window.complete=mode==='expression-complete';
  const lesson=(position,days)=>({id:'lesson-'+position,position,course_id:courseId,published:true,duration_seconds:8,
    chapters:[{title:'강의 소개',seconds:0},...days.map((day,i)=>({title:day+'일차 · 영상면접 연습',seconds:i+1}))]});
  window.MONC={requireSession:async()=>({user:{id:'viewer'}}),requireConsent:async()=>true,sb:{
    rpc:async(name,{act,p_action:a,p_data:d,p})=>{
      if(name==='wonder_submission'&&act==='scope')return {data:{enabled:false}};
      if(name==='challenge_curriculum'){
        catalog.push(name);
        if(!admin||advanced||a!=='admin-curriculum'||d.challenge!=='expression')throw Error('공통자료 조회 범위');
        if(mode==='expression-error'&&catalog.length===1)return {error:{code:'42501'}};
        // 2주차 원본부터 올리고 미션을 순차 저장하는 상황을 재현한다.
        const count=window.complete?10:mode==='expression-partial'?9:5;
        return {data:{ready:window.complete,week_videos:(count>5?[1,2]:[1]).map(week_no=>({week_no,provider:'storage'})),
          days:Array.from({length:count},(_,i)=>({day_no:i+1,title:'영상면접 답변 연습',body:'연습할 답변을 작성해 보세요.',
            chapter_start_seconds:i%5+1,chapter_end_seconds:i%5===4?8:i%5+2}))}};
      }
      if(name!=='academy_api')throw Error(name);
      if(a==='bootstrap')return {data:{courses:[{id:'course',title:admin?'원더몬크 · 관리자 테스트반':'원더몬크'}],
        enrollments:[{id:'en',course_id:'course',starts_on:'2027-01-01'}]}};
      if(a==='open')return {data:structuredClone({task,work,versions,writable:true,video_practice:admin&&advanced})};
      if(a==='draft'){work.draft=p.body;return {data:{revision:++work.revision}};}
      if(a==='submit'&&admin&&!advanced&&p.work_id===work.id&&p.body===work.draft&&!p.media_id){
        window.submits++;work.state='submitted';
        versions.push({id:'v',body:p.body,submitted_at:task.due_at,reviews:[]});
        return {data:{ok:true}};
      }
      if(a==='tasks')return {data:{items:[],more:false}};
      throw Error('예상하지 않은 수업 요청 '+a);
    },
    functions:{invoke:async(name,{body:b})=>{
      if(name==='online-course'&&b.action==='admin-load'){
        catalog.push(name);
        if(!admin||!advanced||b.courseId!==courseId)throw Error('심화 강의 조회 범위');
        const upper=lesson(1,[1,2,3,4,5]),lower=lesson(2,[6,7,8,'9–10']);
        if(mode==='advanced-hidden')lower.published=false;
        const id=mode==='advanced-foreign'?'other-course':courseId;
        return {data:{ok:true,course:{id},lessons:[lower,upper]}};
      }
      window.plays.push(b);
      const valid=advanced?name==='online-course'&&b.action==='admin-preview'&&b.courseId===courseId&&b.kind==='video'&&/^lesson-[12]$/.test(b.lessonId)
        :name==='challenge-week-video'&&b.action==='curriculum-preview'&&b.challenge==='expression'&&
          (b.week_no===1||window.complete&&b.week_no===2);
      if(!admin||!valid)throw Error('강의 재생 범위');
      if(window.failPlay){window.failPlay=false;return {error:true};}
      if(mode==='advanced')return {data:{ok:true,url:location.origin+'/sample.mp4?test='+plays.length}};
      if(mode==='expression-complete')return {data:{ok:true,url:location.origin+'/sample.mp4?test='+plays.length,
        urlExpiresAt:new Date(Date.now()+600000).toISOString()}};
      return {data:{ok:true,url:location.origin+'/sample.mp4'}};
    }}
  }};
  window.MONC_MEDIA={read:async()=>({url:location.origin+'/sample.mp4'})};
}
(async()=>{
  const browser=await chromium.launch({channel:'msedge',headless:true,args:['--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream']});
  try{
    const page=await browser.newPage({viewport:{width:375,height:812},isMobile:true,hasTouch:true,timezoneId:'Asia/Seoul',locale:'ko-KR'});
    const errors=[];
    const clip=fs.readFileSync('scripts/fixtures/wonder-review-sample.mp4');
    page.setDefaultTimeout(20000);
    page.on('pageerror',e=>errors.push(e.message));
    await page.route('**/*',route=>{
      const u=new URL(route.request().url()),f=u.pathname.slice(1);
      if(u.origin!==origin){errors.push('외부 요청 '+u.origin);return route.abort();}
      if(f==='academy.html'){
        const html=fs.readFileSync(f,'utf8').replace(/<script[^>]*>[\s\S]*?<\/script>/gi,
          tag=>/src="(?:academy|wonder-submission|wonder-interview|wonder-intro)\.js[?"]/.test(tag)?tag:'');
        return route.fulfill({contentType:'text/html',body:html});
      }
      if(f==='sample.mp4'){
        // 챕터 시작점이 0초보다 뒤에 있어도 브라우저가 해당 구간부터 읽을 수 있게 한다.
        const range=/^bytes=(\d+)-(\d*)/.exec(route.request().headers().range);
        const headers={'Accept-Ranges':'bytes','Content-Type':'video/mp4'};
        if(!range)return route.fulfill({headers,body:clip});
        const start=Number(range[1]),end=Math.min(Number(range[2]||clip.length-1),clip.length-1);
        headers['Content-Range']='bytes '+start+'-'+end+'/'+clip.length;
        return route.fulfill({status:206,headers,body:clip.subarray(start,end+1)});
      }
      if(!/^(?:[\w-]+\.(?:js|css)|audio\/wonder-camera-guide\.wav|fonts\/[\w./-]+|images\/[\w./-]+)$/.test(f)||f.includes('..')||!fs.existsSync(f))return route.abort();
      return route.fulfill({path:path.resolve(f)});
    });
    await page.addInitScript(session);
    const go=async mode=>{
      await page.goto(origin+'/academy.html?course=course&due=2027-01-08&wonder=00000000-0000-0000-0000-000000000000&task='+mode);
      await page.locator('#acEditor h1').waitFor();
    };
    const panel=page.locator('#wvLesson'),select=panel.locator('select'),play=panel.locator('[data-chapter-play]');
    const expectDays=async (advanced,count=advanced?10:5)=>{
      await play.waitFor();
      assert.equal(await select.getAttribute('aria-label'),advanced?'영합각 심화 영상 일차':'영합각 영상 일차');
      assert.deepEqual(await select.locator('option').evaluateAll(opts=>opts.map(o=>Number(o.value))),
        Array.from({length:count},(_,i)=>i+1));
    };
    const preview=async name=>{
      for(const width of [1280,768,375]){
        await page.setViewportSize({width,height:812});
        await page.evaluate(()=>{window.scrollTo({top:0,behavior:'instant'});return document.fonts.ready;});
        const layout=await panel.evaluate(el=>{
          const frame=el.querySelector('.chapter-screen').getBoundingClientRect(),choice=el.querySelector('select').getBoundingClientRect();
          return document.documentElement.scrollWidth<=innerWidth&&frame.left>=0&&frame.right<=innerWidth&&frame.top>=choice.bottom&&frame.height>100;
        });
        assert(layout,name+' '+width+'px');
        if(out)await page.screenshot({path:path.join(out,name+'-'+width+'.png'),timeout:45000});
      }
    };
    const playing=async start=>{
      try{
        await page.waitForFunction(min=>{
          const v=document.querySelector('#wvLesson video');return v&&!v.paused&&v.currentTime>min&&v.videoWidth>0;
        },start,{timeout:8000});
      }catch(e){
        console.error('재생 확인 실패',await panel.evaluate(el=>{
          const v=el.querySelector('video');
          return [el.innerText,v?.currentTime,v?.duration,v?.readyState,v?.error?.code,v?.paused,window.plays];
        }),errors);throw e;
      }
    };
    const retry=async()=>{
      await page.evaluate(()=>{window.failPlay=true;});
      await play.click();await panel.getByText('다시 시도',{exact:true}).waitFor();await play.click();
    };
    await go('expression');await expectDays(false);
    assert.deepEqual(await page.evaluate(()=>[catalog,plays]),[['challenge_curriculum'],[]]);
    await preview('expression');
    await page.fill('#acBody','내 답변입니다.');
    await select.selectOption('5');await retry();await playing(5);
    await select.selectOption('1');assert.equal(await panel.locator('video').count(),0);
    assert.equal(await page.inputValue('#acBody'),'내 답변입니다.');
    await play.click();await playing(1);await panel.getByText('챕터 다시 보기',{exact:true}).waitFor();
    assert.equal(await page.evaluate(()=>submits),0);
    await select.selectOption('4');await page.click('#acSubmit');await page.waitForSelector('#acSource');
    await expectDays(false);assert.equal(await select.inputValue(),'4');
    assert.equal(await page.inputValue('#acSource'),'내 답변입니다.');
    await play.click();await playing(4);assert.equal(await page.evaluate(()=>submits),1);
    await go('expression-partial');await expectDays(false);
    assert.deepEqual(await page.evaluate(()=>rangeScopes),[['challenge-mission-sw.js','academy.html']]);
    await select.selectOption('4');await page.fill('#acBody','작성 중인 글입니다.');
    await page.evaluate(()=>{window.complete=true;window.dispatchEvent(new Event('focus'));});
    await select.locator('option[value="10"]').waitFor({state:'attached'});
    await expectDays(false,10);
    assert.equal(await select.inputValue(),'4');
    assert.equal(await page.inputValue('#acBody'),'작성 중인 글입니다.');
    assert.deepEqual(await page.evaluate(()=>[plays,submits]),[[],0]);
    await select.selectOption('6');await play.click();await playing(1);
    assert.deepEqual(await page.evaluate(()=>plays.map(p=>p.week_no)),[2]);
    await go('expression-complete');await expectDays(false,10);
    assert.deepEqual(await page.evaluate(()=>rangeScopes),[['challenge-mission-sw.js','academy.html']]);
    for(let day=5;day<=10;day++){
      await select.selectOption(String(day));await play.click();await playing((day-1)%5+1);
      assert.equal(await panel.locator('video').evaluate(v=>new URL(v.src).searchParams.get('test')),day===5?'1':'2');
    }
    assert.deepEqual(await page.evaluate(()=>plays.map(p=>p.week_no)),[1,2,2,2,2,2]);
    await select.selectOption('8');await page.evaluate(()=>{window.failPlay=true;});await play.click();
    await panel.getByText('다시 시도',{exact:true}).waitFor();
    assert.equal(await panel.locator('video').count(),0);
    await go('expression-end');await expectDays(false);
    await select.selectOption('5');await play.click();await playing(5);
    await panel.getByText('챕터 다시 보기',{exact:true}).waitFor();
    await go('expression-outside');await expectDays(false);
    await select.selectOption('5');await play.click();
    await panel.getByText(/설정한 챕터 시간이 영상 길이를 벗어났어요/).waitFor();
    assert.equal(await panel.locator('video').count(),0);
    await go('expression-error');assert(await page.isEnabled('#acSubmit'));
    await panel.getByText('다시 시도',{exact:true}).click();await expectDays(false);

    await go('advanced');await expectDays(true);
    assert.deepEqual(await page.evaluate(()=>rangeScopes),[]);
    assert.deepEqual(await page.evaluate(()=>[catalog,plays]),[['online-course'],[]]);
    await preview('advanced');
    await select.selectOption('5');await play.click();await playing(5);
    await select.selectOption('6');assert.equal(await panel.locator('video').count(),0);
    await retry();await playing(1);
    assert.deepEqual(await page.evaluate(()=>plays.map(p=>p.lessonId)),['lesson-1','lesson-2','lesson-2']);
    // 권한은 매번 확인하되 같은 편을 바로 다시 열면 유효한 재생 주소만 유지한다.
    const currentTest=()=>panel.locator('video').evaluate(v=>new URL(v.src).searchParams.get('test'));
    await select.selectOption('7');await play.click();await playing(2);
    assert.equal(await currentTest(),'3');
    await select.selectOption('8');await page.evaluate(()=>{window.failPlay=true;});await play.click();
    await panel.getByText('다시 시도',{exact:true}).waitFor();
    assert.equal(await panel.locator('video').count(),0);
    await page.evaluate(()=>{const now=Date.now.bind(Date);Date.now=()=>now()+31000;});
    await play.click();await playing(3);assert.equal(await currentTest(),'6');
    assert.equal(await page.evaluate(()=>plays.length),6);
    await select.selectOption('9');
    const range=panel.locator('.chapter-caption span');
    assert.equal(await range.innerText(),'0:04 – 0:08');
    await select.selectOption('10');assert.equal(await range.innerText(),'0:04 – 0:08');
    await page.fill('#wiFirst','저는 관찰을 중요하게 생각합니다. 동아리에서 연습 일정표를 만들었습니다. 참여자에게 일정을 공유했습니다. 승객의 불편을 먼저 알아차리겠습니다.');
    await page.fill('#wiSecond','가장 필요한 자질은 소통입니다. 도서관에서 방문객을 안내했습니다. 큰 글씨 안내판을 제작했습니다. 승객의 질문에 성실히 답하겠습니다.');
    await page.click('#wiSummarize');
    await panel.locator('[data-chapter-full]').click();await playing(0);
    await page.click('#wiPractice');await page.waitForSelector('#wiRotate');
    assert.equal(await panel.locator('video').count(),0);
    await page.click('#wiClose');await play.waitFor();
    assert.equal(await select.inputValue(),'10');assert.equal(await page.evaluate(()=>submits),0);
    await go('advanced-saved');await expectDays(true);assert(await page.isVisible('#wiPlay'));
    await select.selectOption('10');await play.click();await playing(4);
    await page.click('#wiPlay');await page.waitForSelector('#wiPlayer video');
    assert.equal(await panel.locator('video').count(),0);
    await go('advanced-hidden');await expectDays(true,5);
    await go('advanced-foreign');await panel.getByText('다시 시도',{exact:true}).waitFor();
    assert.equal(await play.count(),0);assert(await page.isEnabled('#wiPractice'));
    assert.deepEqual(await page.evaluate(()=>plays),[]);

    for(const mode of ['student','student-linked','student-advanced']){
      await go(mode);assert.equal(await panel.count(),0);
      if(mode==='student-linked')assert.equal(await page.locator('a[href="challenge-mission.html?id=linked-day-3"]').count(),1);
      if(mode==='student-advanced')assert.match(await page.locator('.wa-lesson a').getAttribute('href'),/enrollment=en&lesson=regular&at=40/);
      assert.deepEqual(await page.evaluate(()=>[catalog,plays]),[[],[]]);
      assert.deepEqual(await page.evaluate(()=>rangeScopes),[]);
    }
    assert.deepEqual(errors,[]);
    console.log('영합각 1~5일·완성 후 6~10일 자동 추가·글 유지와 제출·재생 복구, 심화 1~10일·상하편·촬영 시 정지·제출 후 복습, 학생 권한 분리 통과');
  }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1});
