// 보신각 테스트반에서 가상 수강 기록과 로컬 검증 영상만 사용한다.
const {chromium}=require(process.env.ACADEMY_RUNTIME_MODULES+'/playwright-core');
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const origin='https://lesson.test',out=process.env.INTRO_OUT;
(async()=>{
  const b=await chromium.launch({channel:'msedge',headless:true,args:['--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream']});
  try{
    const page=await b.newPage({viewport:{width:375,height:812},isMobile:true,hasTouch:true,timezoneId:'Asia/Seoul',locale:'ko-KR'});
    const errors=[],external=[];
    page.setDefaultTimeout(8500);
    page.on('pageerror',e=>{errors.push(e.message);console.error(e.message);});
    await page.route('**/*',route=>{
      const u=new URL(route.request().url()),f=u.pathname.slice(1);
      if(u.origin!==origin){external.push(u.origin);return route.abort();}
      if(f==='academy.html'){
        const html=fs.readFileSync(f,'utf8').replace(/<script[^>]*>[\s\S]*?<\/script>/gi,'');
        return route.fulfill({contentType:'text/html',body:html+'<script src="academy.js"></script>'});
      }
      if(f==='sample.mp4')return route.fulfill({path:path.resolve('scripts/fixtures/wonder-review-sample.mp4'),contentType:'video/mp4'});
      if(!/^(?:[\w-]+\.(?:js|css)|fonts\/[\w./-]+|images\/[\w./-]+)$/.test(f)||f.includes('..')||!fs.existsSync(f))return route.abort();
      return route.fulfill({path:path.resolve(f)});
    });
    await page.addInitScript(()=>{
      const mode=new URLSearchParams(location.search).get('mode');
      const admin=mode==='test'||mode==='error';
      const task={id:'task',title:admin?'보신각 · 음성 제출':'보신각 DAY 4',course_id:'course',kind:'audio',due_at:'2027-01-08T14:59:59Z',
        challenge:admin?null:{code:'voice',day:4,mission:mode==='locked'?null:'real-day-4'},prompt:'영상을 보고 음성 과제를 제출해 주세요.'};
      const work={id:'work',revision:0,draft:'',state:'draft'},versions=[];
      window.requests=[];window.previews=[];window.submits=0;
      let fail=mode==='error';
      window.MONC={requireSession:async()=>({user:{id:'test'}}),requireConsent:async()=>true,sb:{
        rpc:async(name,{p_action:a,p_data:d,p})=>{
          if(name==='challenge_room'){
            requests.push({a,d});
            if(!admin||a!=='admin-list'||d.challenge!=='voice'||d.round!==13)throw Error('미션 조회 확인');
            if(fail){fail=false;return {error:{code:'42501'}};}
            return {data:{week_videos:[1,2].map(week_no=>({week_no,provider:'storage'})),
              missions:Array.from({length:10},(_,i)=>({day_no:i+1,title:i?'발음과 호흡 연습':'편안한 목소리로 인사하기',body:'연습할 문장입니다.',chapter_start_seconds:0,chapter_end_seconds:i===0?519:1}))}};
          }
          if(name!=='academy_api')throw Error(name);
          if(a==='bootstrap')return {data:{courses:[{id:'course',title:admin?'원더몬크 · 관리자 테스트반':'원더몬크'}],enrollments:[{id:'en',course_id:'course',starts_on:'2027-01-01'}]}};
          if(a==='open')return {data:structuredClone({task,work,versions,writable:true})};
          if(a==='draft'){work.draft=p.body;return {data:{revision:++work.revision}};}
          if(a==='submit'){
            if(p.media_id!=='audio'||p.work_id!==work.id||!window.audio?.size)throw Error('미디어 확인');
            window.submits++;work.state='submitted';
            versions.push({id:'v',body:p.body,submitted_at:task.due_at,media:{id:'audio',name:'녹음.m4a',expires_at:'2027-03-01'},reviews:[]});
            return {data:{ok:true}};
          }
          if(a==='tasks')return {data:{items:[],more:false}};
          throw Error(a);
        },
        functions:{invoke:async(name,{body})=>{
          if(name!=='challenge-week-video'||!admin||body.action!=='admin-preview'||body.challenge!=='voice'||body.round!==13)throw Error('영상 권한 확인');
          previews.push(body.week_no);
          if(window.block){window.block=false;return {error:true};}
          return {data:{ok:true,url:location.origin+'/sample.mp4'}};
        }}
      }};
      window.MONC_MEDIA={prepare:async(_,f)=>{window.audio=f;return {id:'audio'};},upload:async()=>{},finish:async id=>({id}),read:async()=>({url:URL.createObjectURL(window.audio)})};
    });
    const go=async mode=>{
      await page.goto(origin+'/academy.html?course=course&task=task&due=2027-01-08&wonder=00000000-0000-0000-0000-000000000000&mode='+mode);
      await page.locator('#acBack').waitFor();
    };
    const shot=async name=>{if(out)await page.screenshot({path:path.join(out,name+'.png')})};
    const checkHint=async (pattern,name)=>{
      const status=page.locator('#acUploadStatus');
      assert.match(await status.innerText(),pattern);
      assert(await status.evaluate(el=>el.scrollWidth<=el.clientWidth && el.getBoundingClientRect().bottom<=innerHeight));
      assert.equal(await page.evaluate(()=>submits),0);
      await shot(name);
    };
    const button='[data-chapter-play]',select='#wvLesson select';
    await go('test');await page.waitForSelector(button);
    assert.equal(await page.locator(select+' option').count(),10);
    assert.deepEqual(await page.evaluate(()=>previews),[]);
    for(const width of [1280,768,375]){
      await page.setViewportSize({width,height:812});
      await page.evaluate(()=>{window.scrollTo(0,0);return document.fonts.ready;});await page.waitForTimeout(300);
      await shot('lesson-'+width);
      assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth && document.querySelector('.chapter-screen').getBoundingClientRect().right<=innerWidth));
    }
    await page.evaluate(()=>{
      const mic=navigator.mediaDevices, gum=mic.getUserMedia.bind(mic);
      mic.getUserMedia=()=>new Promise((_,reject)=>{
        window.denyMic=()=>{mic.getUserMedia=gum;reject(new DOMException('','NotAllowedError'));};
      });
    });
    await page.click('#acRecord');
    assert(await page.isDisabled('#acRecord')&&await page.isDisabled('#acFile'));
    await page.click('#acSubmit');
    await checkHint(/마이크 사용을 허용/,'mic-pending-375');
    await page.evaluate(()=>denyMic());
    await page.waitForSelector('#acRecord:enabled');
    await checkHint(/사이트 설정.*마이크.*허용.*음성 파일/,'mic-denied-375');
    assert(await page.isEnabled(select)&&await page.isEnabled('#acFile'));
    await page.selectOption(select,'5');
    await page.click('summary');await page.getByText('연습할 문장입니다.').waitFor();
    await page.click(button);
    await page.waitForFunction(()=>document.querySelector('#wvLesson video')?.currentTime>0);
    await page.locator('[data-chapter-play]').getByText('챕터 다시 보기').waitFor();
    await page.selectOption(select,'6');await page.evaluate(()=>{window.block=true;});await page.click(button);
    await page.getByText('다시 시도',{exact:true}).waitFor();
    await page.click(button);await page.waitForSelector('#wvLesson video');
    await page.click('[data-chapter-full]');await page.waitForSelector('#wvLesson video[aria-label="이번 주 전체 영상"]');
    assert.deepEqual(await page.evaluate(()=>previews),[1,2,2,2]);
    await page.click('#acRecord');await page.waitForSelector('#acStopRecord:enabled');
    assert.equal(await page.locator('#wvLesson video').count(),0);
    assert(await page.isDisabled(select));await page.waitForTimeout(950);
    await page.click('#acSubmit');
    await checkHint(/녹음 종료.*업로드가 끝나면 제출/,'stop-first-375');
    assert(await page.isEnabled('#acStopRecord')&&await page.isDisabled('#acFile'));
    await page.evaluate(()=>{MONC_MEDIA.upload=()=>new Promise(resolve=>{window.finishUpload=resolve;});});
    await page.click('#acStopRecord');await page.waitForFunction(()=>!!window.finishUpload);
    assert(await page.isDisabled('#acRecord')&&await page.isDisabled('#acFile'));
    await page.click('#acSubmit');
    await checkHint(/업로드가 끝나면 제출/,'upload-wait-375');
    await page.evaluate(()=>finishUpload());
    await page.waitForFunction(()=>acUploadStatus.textContent.includes('업로드 완료'));
    assert(await page.isEnabled('#acRecord')&&await page.isEnabled('#acFile'));
    await page.click('#acSubmit');await page.waitForSelector('#acPlay');await page.waitForSelector(button);
    assert.equal(await page.inputValue(select),'6');
    await page.selectOption(select,'10');await page.click(button);
    await page.waitForSelector('#wvLesson video');await page.click('#acPlay');await page.waitForSelector('#acPlayer audio');
    assert.equal(await page.locator('#wvLesson video').count(),0);
    assert.equal(await page.evaluate(()=>submits),1);
    await go('error');assert(await page.isEnabled('#acRecord'));await page.getByText('다시 시도',{exact:true}).click();await page.waitForSelector(button);
    await go('student');
    assert.equal(await page.locator('a[href="challenge-mission.html?id=real-day-4"]').count(),1);
    assert.equal(await page.locator('#acSubmit,#wvLesson').count(),0);
    assert.deepEqual(await page.evaluate(()=>requests),[]);
    await go('locked');assert.equal(await page.locator('#wvLesson,a[href*="challenge-mission"]').count(),0);
    assert.deepEqual(await page.evaluate(()=>requests),[]);
    assert.deepEqual(errors,[]);assert.deepEqual(external,[]);
    console.log('보신각 10일 선택, 두 주차 재생, 주간 전체, 마이크 권한·녹음·업로드 중 제출 안내, 실패 복구, 녹음 제출·복습, 학생 공개일 분리 통과');
  }finally{await b.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
