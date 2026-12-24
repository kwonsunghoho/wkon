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
  const today='2027-01-12',now=today+'T15:00:00+09:00';
  Date.now=()=>Date.parse(now);
  const weeks=['01-11','01-18','01-25','02-01','02-15','02-22'].map((day,i)=>({
    week:i+1,deadline:'2027-'+day+'T23:59:59.999999+09:00',
    report_opens_at:'2027-'+['01-05','01-12','01-19','01-26','02-02','02-16'][i]+'T12:00:00+09:00'
  }));
  const tasks=['1분 자기소개','전신 답변','보신각'].map((title,i)=>({id:'task-'+i,course_id:'course',title,status:'upcoming',required:true,due_at:today+'T23:59:00+09:00'}));
  const app='sample';
  const record={own:mode!=='teacher',practice:mode==='practice',receipt:{class:'1반'},baseline:{},student:'연습생',week_count:6,weeks,tasks,outcomes:[],present:1,mission_start:'2027-01-05',mission_now:now};
  const log={book:{student_name:'연습생',grp:'g',editable:true,program_name:'가상 수업'},schema:{sections:weeks.map(({week})=>({id:'w'+week,label:week+'주차',title:'면접 연습',items:[{id:'plan',type:'fields',title:'수업 연습',labels:['느낀 점','다음 연습','피드백','목표']}]}))},rev:0,classID:'g',user:'test',editable:true,changes:[],online:[],teachers:[],opened:now};
  if(mode==='manager'){
    Object.assign(record,{admin:true,can_teach:true,own:false,diagnostics:[],guidance:'',care:{},training_videos:[]});
    Object.assign(tasks[0],{status:'submitted',submitted_at:now,reopen_version:'final'});
  }
  if(mode==='pending')Object.assign(tasks[0],{intro:true,video_pending:true});
  window.saved=[];
  window.MONC={requireSession:async()=>({user:{id:'test'}}),requireConsent:async()=>true,sb:{
    channel:()=>({on(){return this},subscribe(){}}),removeChannel:async()=>{},
    rpc:async(name,{act,p_action:a,p}={})=>{
      if(name==='academy_api'&&a==='reopen_video'){
        if(mode!=='manager'||p.app!==app||p.task_id!==tasks[0].id||p.version_id!=='final')throw Error('다른 제출본');
        tasks[0].reopen_version=null;tasks[0].status='upcoming';tasks[0].submitted_at=null;
        return {data:{reopened:true}};
      }
      if(name==='wonder_api'&&a==='training')return {data:structuredClone(record)};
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
const go=async(mode='')=>{
  await page.goto(origin+'/wonder-training.html?app=sample&mode='+mode);
  await page.locator('#weekReport').waitFor({state:'attached'});
};
const shot=async(name,locator=page)=>{
  if(process.env.WONDER_OUTPUT)await locator.screenshot({path:path.join(process.env.WONDER_OUTPUT,'guide-'+name+'.png')});
};
try{
  await go();
  const guide=page.locator('#wmWeeklyGuide'),select=guide.locator('select'),link=guide.locator('a');
  await page.locator('.wf-mission + #wmWeeklyGuide + .wf-tools').waitFor();
  assert.equal(await select.inputValue(),'2');
  assert.match(await guide.innerText(),/1월 18일.*23:59/);
  for(const width of [1280,768,320,375]){
    await page.setViewportSize({width,height:812});
    await page.evaluate(()=>document.fonts.ready);
    console.log(width,await guide.boundingBox());
    assert(await guide.evaluate(e=>e.clientWidth>=e.scrollWidth&&document.documentElement.scrollWidth<=innerWidth));
    await shot(width);
  }
  await shot('card',guide);
  await guide.locator('button').click();
  await page.fill('#report [name=summary]','연습 중');
  await page.selectOption('#week','1');
  assert.equal(await select.inputValue(),'1');
  for(let i=1;i<=6;i++){
    await select.selectOption(String(i));
    assert.equal(await page.inputValue('#week'),String(i));
    assert.equal(await guide.locator('li').count(),3);
    assert.equal(await link.getAttribute('href'),origin+'/wonder-log.html?app=sample#w'+i);
    assert.equal(await page.locator('#report [name=summary]').isDisabled(),i>2);
    assert.equal(await page.locator('#report button.primary').count(),i>2?0:1);
    const [log]=await Promise.all([ctx.waitForEvent('page'),link.click()]);
    log.setDefaultTimeout(5500);
    await log.locator('#book #w'+i).waitFor();
    await log.waitForFunction(n=>document.getElementById('w'+n).getBoundingClientRect().top<innerHeight/2,i);
    if(i===3)await shot('log',log);
    await log.close();
    await page.bringToFront();
  }
  await page.click('[data-reload]');
  await page.locator('.wf-mission + #wmWeeklyGuide').waitFor();
  assert.equal(await select.inputValue(),'6');
  await select.selectOption('2');
  await guide.locator('button').click();
  assert.equal(await page.inputValue('#report [name=summary]'),'연습 중');
  for(const name of ['review','change','goal'])await page.fill('#report [name='+name+']','가상 입력');
  await page.click('#report button.primary');
  await guide.getByText('제출 확인',{exact:true}).waitFor();
  assert.deepEqual(await page.evaluate(()=>window.saved.map(p=>p.week)),[2]);
  await page.click('[data-mine]');
  await page.locator('dialog[open]').waitFor();
  for(const mode of ['teacher','denied','practice','trial']){
    await go(mode);
    await page.waitForTimeout(100);
    assert.equal(await guide.count(),0);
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
