// 로컬 전용. 운영 API와 외부 전송 없이 동일 수업 화면을 검증한다.
const {chromium}=require('playwright'),fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
(async()=>{
 const {trainingFixture}=await import('./academy-training-db.mjs');
 const f=await trainingFixture(),{ac,student,twin,people,op,at,run}=f;
 const browser=await chromium.launch({channel:'msedge',args:['--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream']}),dest=process.env.MONC_TERM_SHOTS;
 const base='http://127.0.0.1:5821/';
 try{
  for(const day of ['07','10','11','12','20','21','24','25','26','27','28','31']){
   await at('2027-05-'+day+' 16:00');
   const x=await f.training();if(!x.task)continue;
   const {v,work}=await f.upload(student,f.eid,x.task);
   await ac(0,'review_publish',{work_id:work.id,version_id:v.id,revision:1,review_revision:0,body:'문장 끝까지 호흡이 안정적이에요.',decision:'approved'});
   if(day<'25')await f.upload(twin,f.second,x.task);
  }
  await at('2027-06-01 15:00');
  const today=(await f.training()).task;
  await f.upload(twin,f.second,today);
  for(const width of [375,1280,768,320]){
   const errors=[];
   let role=4;
   const p=await browser.newPage({viewport:{width,height:width===375?812:900},timezoneId:'Asia/Seoul'});
   p.setDefaultTimeout(4800);
   await p.clock.setFixedTime(new Date('2027-06-01T15:00:00+09:00'));
   p.on('pageerror',e=>{errors.push(e.message);console.error(e.message)});
   p.on('dialog',d=>d.accept());
   await p.exposeFunction('localCall',async(name,a)=>{
    try{
     if(name==='monc_hub_api')return {data:{plan:false,items:[]}};
     if(!['academy_api','operations_api'].includes(name))return {data:[]};
     return {data:await (name==='academy_api'?ac:op)(role===4?student:people[role],a.p_action,a.p)};
    }catch(e){console.log(a?.p_action,e.message);return {error:{message:e.message}}}
   });
   await p.exposeFunction('testStorage',async t=>run(`insert into storage.objects(bucket_id,name,metadata) values($1,$2,$3)`,t.bucket,t.object_path,JSON.stringify({size:t.bytes,mimetype:t.mime})));
   await p.route('**/*',async r=>{
    const url=new URL(r.request().url()),file=url.pathname.slice(1);
    if(!url.href.startsWith(base)||file.includes('..'))return r.abort();
    if(file==='supabase-config.js')return r.fulfill({contentType:'text/javascript',body:`const session={user:{id:"${role===4?student:people[role]}"}};window.MONC={requireSession:async()=>session,getSession:async()=>session,requireConsent:async()=>true,getMyProfile:async()=>({name:'검수 담당자',role:'${role===4?'member':'admin'}'}),sb:{rpc:window.localCall,auth:{onAuthStateChange(){}}}};`});
    if(file==='media-storage.js')return r.fulfill({contentType:'text/javascript',body:`window.MONC_MEDIA={prepare:async(work_id,f)=>(await localCall('academy_api',{p_action:'media_prepare',p:{work_id,name:f.name,mime:f.type,bytes:f.size}})).data,upload:async t=>testStorage(t),finish:async id=>(await localCall('academy_api',{p_action:'media_finish',p:{id}})).data};`});
    if(!/^(monc-hub\.(js|css)|operations-(?:nav|header)\.(js|css)|academy(-desk|-training|-term|-regular|-learning|-log|-legacy|-guide|-students)?\.(html|js|css)|course-font.css|monc-type.css|member-ui.css|admin-ui\.(css|js)|media-storage.js|nav\.(js|css)|tokens.css|inapp.js|images\/[\w./-]+|fonts\/[\w./-]+)$/.test(file)||!fs.existsSync(file))return r.abort();
    return r.fulfill({path:path.resolve(file)});
   });
   const go=async i=>{
    role=i;
    await p.goto(base+(i===4?'academy.html':'academy-desk.html'));
    await p.waitForSelector(i===4?'.vt-card':'.vt-board');
   };
   const shot=async(name,focus,width=p.viewportSize().width)=>{
    await p.evaluate(async focus=>{await document.fonts.ready;
      if(focus)window.scrollTo({top:Math.max(0,document.querySelector(focus).getBoundingClientRect().top+scrollY-(focus==='#acEditor'?(innerWidth<700?62:76):(innerWidth<700?264:191))),behavior:'instant'});
      else if(!document.querySelector('dialog[open]'))window.scrollTo({top:0,behavior:'instant'});
    },focus);
    const out=await p.evaluate(()=>[document.documentElement.scrollWidth, ...[...document.querySelectorAll('.vt-board,.vt-card,.vt-dialog,.vt-recorder,.vt-card button,.vt-board button,.vt-dialog button')].filter(n=>n.offsetWidth&&(n.scrollWidth>n.clientWidth+1||n.getBoundingClientRect().right>innerWidth+1)).map(n=>n.className)]);
    if(dest)await p.screenshot({path:path.join(dest,name+width+'.png'),animations:'disabled'});
    assert.deepEqual(out,[width],name+JSON.stringify(out));
   };
   try{
    await go(4);await shot('student');
    await p.click('.vt-cta');await p.waitForSelector('.vt-recorder');await shot('record','#acEditor');
    if(width===375){
     await p.click('#acRecord');await p.waitForSelector('#acStopRecord:enabled');
     await p.waitForFunction(()=>document.querySelector('#acUploadStatus').innerText.includes('녹음 중'));
     await p.waitForTimeout(1200);
     await p.click('#acStopRecord');await p.waitForSelector('#vtPlayback:visible');
     await p.waitForSelector('text=업로드 완료');await shot('playback','#acEditor');
    }
    await go(0);await shot('teacher','.vt-board');
    await p.click('.vt-board .vt-link');
    await p.waitForSelector('#acPlay');assert.equal(await p.innerText('#acPlay'),'녹음 듣기');
    await go(0);await p.locator('.vt-board').evaluate(n=>window.scrollTo({top:n.getBoundingClientRect().top+scrollY-(innerWidth<700?264:191),behavior:'instant'}));
    const who='[data-trainee="'+f.eid+'"]';
    await p.click(who);await p.fill('.vt-dialog textarea','호흡이 안정적이고 문장 끝까지 소리가 잘 이어져요. 이제 답변에 집중해 보세요.');
    await shot('graduate');
    await p.click('.vt-dialog [type=submit]');await p.waitForSelector('.vt-dialog',{state:'detached'});
    assert.equal(await p.innerText(who),'훈련 재개');
    await shot('completed','.vt-board');
    await go(4);await p.waitForSelector('.vt-awarded');await shot('award');
    await go(0);await p.click(who);await p.click('.vt-dialog [type=submit]');await p.waitForSelector('.vt-dialog',{state:'detached'});
    assert.equal(await p.innerText(who),'졸업 처리');
    if(width===320){
     await go(4);await p.click('.vt-cta');await p.setInputFiles('#acFile',{name:'발성.m4a',mimeType:'audio/mp4',buffer:Buffer.alloc(500)});
     await p.waitForSelector('text=업로드 완료',{state:'visible'});await p.click('#acSubmit');
     await p.waitForSelector('#acPlay');assert.ok((await f.training()).sent_today);
    }
    if(width===320){
     for(const [track,n,time] of [['one3',3,'12:00'],['one6',6,'18:00']]){
      await at('2027-05-24 15:00');
      const plan={...f.term,title:'1:1 보이스 · '+n+'회',track,starts:'2027-05-25',time,valid_until:'2027-08-30',slots:f.term.slots.slice(0,n)};
      const one=await f.create(plan);
      const sid=await f.enroll(student,'김하늘',one.course_id,plan.starts,plan.valid_until);
      await at('2027-06-01 15:00');
      for(const w of [375,1280]){
       await p.setViewportSize({width:w,height:w===375?812:900});
       await go(4);
       const cta='.vt-cta[data-enr="'+sid+'"]';
       await p.click('.lr-tabs [data-course="'+sid+'"]',{timeout:5000});
       await p.waitForSelector(cta,{timeout:5000});await shot(track+'-student');
       await p.click(cta);await p.waitForSelector('.vt-recorder',{timeout:5000});
       await go(0);await p.selectOption('#acCourse',one.course_id);
       const btn='[data-trainee="'+sid+'"]';
       await p.waitForSelector(btn,{timeout:5000});await shot(track+'-teacher','.vt-board');
       await p.click(btn);await p.waitForSelector('.vt-dialog');await p.keyboard.press('Escape');
       console.log(w,track,'학생·강사·졸업 창 통과');
      }
     }
    }
    assert.deepEqual(errors,[]);
    console.log(width,'학생·녹음·강사·졸업·복귀 통과');
   }catch(e){console.log((await p.locator('body').innerText()).slice(0,500));throw e}
   finally{await p.close()}
  }
 }finally{await browser.close();await f.db.close()}
})().catch(e=>{console.error(e.stack?.slice(0,580));process.exitCode=1});
