// 훈련 화면과 원더로그를 가상 회원으로 연결한다. 외부 서버 요청은 모두 차단한다.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
const {chromium} = await import(pathToFileURL(process.env.WONDER_PLAYWRIGHT).href);
const origin = 'https://wonder.test';
const browser = await chromium.launch({executablePath:process.env.WONDER_CHROME});
const ctx = await browser.newContext({viewport:{width:375,height:812},locale:'ko-KR',timezoneId:'America/Los_Angeles',reducedMotion:'reduce'});
const errors=[],outside=[];
ctx.on('page',page=>page.on('pageerror',e=>errors.push(e.message)));
await ctx.route('**/*',async route=>{
  const url=new URL(route.request().url());
  if(url.origin!==origin){outside.push(url.origin);return route.abort()}
  const file=url.pathname.slice(1);
  if(!/^(?:[a-zA-Z0-9_-]+\/)*[a-zA-Z0-9_.-]+$/.test(file))return route.abort();
  if(file.endsWith('.html')){
    const html=(await fs.readFile(file,'utf8')).replace(/<script[^>]+src="(?:https:|supabase-config|vendor\/wonder-log-auth|nav\.js|inapp\.js|wonder-submission)[^"]*".*?<\/script>/g,'');
    assert(!html.includes('supabase-config.js'));
    return route.fulfill({contentType:'text/html',body:html});
  }
  return route.fulfill({path:path.resolve(file)});
});
await ctx.addInitScript(()=>{
  const mode=new URLSearchParams(location.search).get('mode');
  let now=new URLSearchParams(location.search).get('at')||'2027-01-12T15:00:00+09:00';
  const today=now.slice(0,10);
  Date.now=()=>Date.parse(now);
  const sat=mode==='saturday';
  const days=sat?['01-15','01-22','01-29','02-12','02-19','02-26']:['01-11','01-18','01-25','02-01','02-15','02-22'];
  const starts=sat?['01-09','01-16','01-23','01-30','02-13','02-20']:['01-05','01-12','01-19','01-26','02-02','02-16'];
  const weeks=days.map((day,i)=>({
    week:i+1,deadline:'2027-'+day+'T23:59:59.999999+09:00',
    report_opens_at:'2027-'+starts[i]+(sat?'T14':'T15')+':00:00+09:00'
  }));
  const tasks=['1분 자기소개','전신 답변','보신각'].map((title,i)=>({id:'task-'+i,course_id:'course',title,status:'upcoming',required:true,due_at:today+'T23:59:00+09:00'}));
  if(mode==='practice'){
    tasks[2].title='보신각 · 음성 제출';
    tasks.push({...tasks[2],id:'task-3',title:'영합각 · 글 제출'},
      {...tasks[2],id:'task-4',title:'3분 실전 영상면접',fullbody:true});
  }
  if(mode==='voice')tasks[2].challenge={code:'voice',mission:'published',day:1};
  const app='sample';
  const record={own:mode!=='teacher',practice:mode==='practice',receipt:{class:'1반'},baseline:{},student:'연습생',week_count:6,weeks,tasks,outcomes:[],present:1,mission_start:'2027-01-05',mission_now:now};
  const log={book:{student_name:'연습생',grp:'g',editable:true,program_name:'가상 수업'},schema:{sections:weeks.map(({week})=>({id:'w'+week,label:week+'주차',title:'면접 연습',items:[{id:'plan',type:'fields',title:'수업 연습',labels:['느낀 점','다음 연습','피드백','목표']}]}))},rev:0,classID:'g',user:'test',editable:true,changes:[],online:[],teachers:[],opened:now};
  if(mode==='manager'){
    Object.assign(record,{admin:true,can_teach:true,own:false,diagnostics:[],guidance:'',care:{},training_videos:[]});
    Object.assign(tasks[0],{status:'submitted',submitted_at:now,reopen_version:'final'});
  }
  if(mode==='pending')Object.assign(tasks[0],{intro:true,video_pending:true});
  window.saved=[];
  window.advance=value=>{
    now=record.mission_now=value;
    document.dispatchEvent(new Event('visibilitychange'));
  };
  window.MONC={requireSession:async()=>({user:{id:'test'}}),requireConsent:async()=>true,sb:{
    channel:()=>({on(){return this},subscribe(){}}),removeChannel:async()=>{},
    rpc:async(name,{act,p_action:a,p}={})=>{
      if(name==='wonder_api'&&a==='training'){
        if(window.nextClock){now=record.mission_now=window.nextClock;delete window.nextClock}
        return {data:structuredClone(record)};
      }
      if(name==='wonder_api'&&a==='consent'){
        weeks[p.week-1].consent_at=p.consent?now:null;
        return {data:{}};
      }
      if(name==='academy_api'&&a==='reopen_video'){
        if(mode!=='manager'||p.app!==app||p.task_id!==tasks[0].id||p.version_id!=='final')throw Error('다른 제출본');
        tasks[0].reopen_version=null;tasks[0].status='upcoming';tasks[0].submitted_at=null;
        return {data:{reopened:true}};
      }
      if(name==='wonder_api'&&a==='report'){
        window.saved.push(p);
        const w=weeks[p.week-1];w.report=p.report;w.report_at=now;
        return {data:{}};
      }
      if(name==='wonder_log'){
        if(act==='entry')return {data:{app,teacher:mode==='teacher',trial:mode==='trial',enabled:mode!=='denied'}};
        if(act==='list')return {data:[{app,mine:true}]};
        if(['open','sync'].includes(act))return {data:log};
      }
      if(name==='wonder_feed')return mode==='closed'?{error:{code:'42501'}}:{data:{now,day:today,class_name:'1반',class:'g',course:'course',start:'2027-01-05',tasks,notice:'주간 훈련 안내',posts:[],mine:[]}};
      throw Error(name+' '+(a||act));
    }
  }};
});
const page=await ctx.newPage();
page.setDefaultTimeout(5500);
const go=async(mode='',at='')=>{
  await page.goto(origin+'/wonder-training.html?app=sample&mode='+mode+'&at='+encodeURIComponent(at));
  await page.locator('#weekReport').waitFor({state:'attached'});
};
const shot=async(name,locator=page)=>{
  if(process.env.WONDER_OUTPUT)await locator.screenshot({path:path.join(process.env.WONDER_OUTPUT,'guide-'+name+'.png')});
};
try{
  await go();
  const guide=page.locator('#wmWeeklyGuide'),link=guide.locator('a');
  const report=page.locator('#weekReport'),submit=guide.locator('button');
  const checkWeek=async week=>{
    await guide.locator('h2').getByText(week+'주차 주간 미션',{exact:true}).waitFor();
    assert.equal(await page.locator('#week,#wmWeeklyGuide select').count(),0);
    assert.equal(await link.getAttribute('href'),origin+'/wonder-log.html?app=sample#w'+week);
  };
  await page.locator('.wf-mission + #wmWeeklyGuide + .wf-tools').waitFor();
  await checkWeek(2);
  assert.match(await guide.innerText(),/1월 18일.*23:59/);
  for(const width of [1280,768,320,375]){
    await page.setViewportSize({width,height:812});
    await page.evaluate(()=>document.fonts.ready);
    console.log(width,await guide.boundingBox());
    assert(await guide.evaluate(e=>e.clientWidth>=e.scrollWidth&&document.documentElement.scrollWidth<=innerWidth));
    await shot('auto'+width);
  }
  await shot('weekday',guide);
  await page.click('[data-reload]');
  await page.locator('.wf-mission + #wmWeeklyGuide').waitFor();
  await checkWeek(2);
  await go('','2027-01-15T23:59:57+09:00');
  await checkWeek(2);
  await submit.click();
  await page.fill('#report [name=summary]','연습 중');
  // 수동 새로고침과 탭 복귀 없이 0시 예약 조회를 기다린다.
  await page.evaluate(()=>{window.nextClock='2027-01-16T00:00:00+09:00'});
  await checkWeek(3);
  assert(await submit.isHidden());
  assert(await guide.locator('.ww-preview').isVisible());
  assert.match(await report.locator('summary').innerText(),/2주차/);
  assert.equal(await page.inputValue('#report [name=summary]'),'연습 중');
  await shot('sat',guide);
  for(const name of ['review','change','goal'])await page.fill('#report [name='+name+']','가상 입력');
  await page.click('#report button.primary');
  await report.locator('summary').getByText(/2주차 · 제출 완료/).waitFor();
  assert.deepEqual(await page.evaluate(()=>window.saved.map(p=>p.week)),[2]);
  await checkWeek(3);
  await page.evaluate(()=>window.advance('2027-01-19T00:00:00+09:00'));
  await report.locator('summary').getByText(/3주차 · 수업 예정/).waitFor();
  assert(await page.locator('#report [name=summary]').isDisabled());
  await page.evaluate(()=>window.advance('2027-01-19T15:00:00+09:00'));
  await submit.waitFor();
  await submit.click();
  assert.equal(await page.inputValue('#report [name=summary]'),'');
  await page.locator('#myRefund > summary').click();
  const consent=page.locator('#closedReportActions [data-week="2"]');
  await consent.locator('summary').click();
  await consent.locator('input').check();
  await consent.locator('button').click();
  await page.locator('#notice').filter({hasText:/동의를 변경했습니다/}).waitFor();
  await checkWeek(3);
  await go('saturday','2027-01-15T22:00:00+09:00');
  await submit.click();
  await page.fill('#report [name=summary]','마감 직전 초안');
  await page.evaluate(()=>window.advance('2027-01-16T00:00:00+09:00'));
  await checkWeek(2);
  const late=page.locator('#closedReportActions [data-week="1"]');
  await page.locator('#myRefund > summary').click();
  await late.locator('summary').click();
  assert.equal(await late.locator('[name=summary]').inputValue(),'마감 직전 초안');
  for(const name of ['review','change','goal'])await late.locator('[name='+name+']').fill('가상 입력');
  await late.locator('button').click();
  await late.locator('summary').filter({hasText:/후기 홍보 동의 변경/}).waitFor();
  assert.deepEqual(await page.evaluate(()=>window.saved.map(p=>p.week)),[1]);
  await checkWeek(2);
  for(let i=1;i<=6;i++){
    const date=['01-05','01-12','01-19','01-26','02-02','02-16'][i-1];
    await go('','2027-'+date+'T15:00:00+09:00');
    await checkWeek(i);
    assert.equal(await guide.locator('li').count(),3);
    assert(await guide.locator('.ww-preview').isHidden());
    assert(await page.locator('#report [name=summary]').isEnabled());
    assert.equal(await page.locator('#report button.primary').count(),1);
    const [log]=await Promise.all([ctx.waitForEvent('page'),link.click()]);
    log.setDefaultTimeout(5500);
    await log.locator('#book #w'+i).waitFor();
    await log.waitForFunction(n=>document.getElementById('w'+n).getBoundingClientRect().top<innerHeight/2,i);
    if(i===3)await shot('log',log);
    await log.close();
    await page.bringToFront();
    if(i===1){
      // 첫 주 원더로그를 보고 돌아와도 주간 미션은 별도 제출해야 한다.
      assert.deepEqual(await page.evaluate(()=>window.saved),[]);
      await submit.click();
      for(const name of ['summary','review','change','goal']){
        await page.fill('#report [name='+name+']','첫 주 연습 '+name);
      }
      await page.click('#report button.primary');
      await submit.filter({hasText:'제출 확인'}).waitFor();
      assert.deepEqual(await page.evaluate(()=>window.saved.map(p=>p.week)),[1]);
      await submit.click();
      assert.equal(await page.inputValue('#report [name=goal]'),'첫 주 연습 goal');
      await page.evaluate(()=>window.advance('2027-01-09T00:00:00+09:00'));
      await checkWeek(2);
      assert(await submit.isHidden());
      assert.match(await report.locator('summary').innerText(),/1주차 · 제출 완료/);
      assert.deepEqual(await page.evaluate(()=>window.saved.map(p=>p.week)),[1]);
      console.log('1주차 원더로그 열람 후 별도 제출 1건, 토요일 2주차 안내와 1주차 제출 유지 확인');
    }
  }
  for(const [mode,date,week] of [['','01-02',1],['','02-06',5],['','02-13',6],
    ['saturday','01-09',1],['saturday','01-16',2],['saturday','02-06',4],['saturday','02-13',5],['saturday','02-20',6]]){
    await go(mode,'2027-'+date+'T00:00:00+09:00');
    await checkWeek(week);
    assert.equal(await submit.isVisible(),date==='02-06');
  }
  for(const [mode,date] of [['','01-01'],['','02-23'],['saturday','02-27']]){
    await go(mode,'2027-'+date+'T15:00:00+09:00');
    await guide.waitFor({state:'attached'});
    assert(await guide.isHidden());
    assert(await report.isHidden());
  }
  await go();
  await page.click('[data-mine]');
  await page.locator('dialog[open]').waitFor();
  for(const mode of ['teacher','denied','practice','trial']){
    await go(mode);
    await page.waitForTimeout(100);
    assert.equal(await guide.count(),0);
    if(mode==='teacher'||mode==='practice')assert.equal(await page.locator('#week').count(),1);
  }
  for(const mode of ['voice','practice']){
    await go(mode);
    const targets=mode==='voice'?['challenge-mission.html?id=published']:[2,3,4].map(i=>'academy.html?course=course&task=task-'+i);
    const checkLinks=async selector=>{
      const links=page.locator(selector).filter({hasText:'영상 보기'});
      assert.equal(await links.count(),targets.length);
      for(const target of targets)assert.equal(await links.and(page.locator('a[href^="'+target+'"]')).count(),1);
    };
    await checkLinks('.wm-mission-action');
    await page.click('[data-mine]');
    await checkLinks('dialog[open] .wf-link');
    if(mode==='practice'){
      await page.locator('dialog[open]').getByText('영합각 · 영상과 글 제출',{exact:false}).waitFor();
      await page.locator('dialog[open]').getByText('영합각 심화 · 3분 실전 영상면접',{exact:false}).waitFor();
    }
    await shot('voice-'+mode+'-375',page.locator('dialog[open]'));
  }
  await go('pending');
  await page.getByText('임시 영상 확인',{exact:true}).waitFor();
  assert.equal(await page.locator('[data-reopen-video]').count(),0);
  await go('manager');
  const unlock=page.locator('[data-reopen-video]');
  await unlock.waitFor();
  await unlock.evaluate(el=>el.scrollIntoView({block:'center'}));
  await shot('admin-confirm-375');
  page.once('dialog',d=>d.dismiss());await unlock.click();
  assert.equal(await unlock.count(),1);
  page.once('dialog',d=>d.accept());await unlock.click();
  await unlock.waitFor({state:'detached'});
  await go('closed');
  await guide.waitFor();
  assert.deepEqual(outside,[]);assert.deepEqual(errors,[]);
  console.log('주간 미션 안내와 6개 원더로그 이동 검증 통과');
} catch (e) {for(const p of ctx.pages())console.log(p.url(),(await p.locator('body').innerText()).slice(0,180));throw e}
finally{console.log(errors,outside);await browser.close()}
