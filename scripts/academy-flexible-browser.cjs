// 로컬 전용. 운영 API와 외부 전송 없이 동일 수업 화면을 검증한다.
const {chromium}=require('playwright'),fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
(async()=>{
 const {flexibleFixture}=await import('./academy-flexible-db.mjs');
 const f=await flexibleFixture(),{ac,student,twin,people,op,at,run}=f;
 const browser=await chromium.launch({channel:'msedge',args:['--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream']}),dest=process.env.MONC_TERM_SHOTS;
 const base='http://127.0.0.1:5821/';
 try{
  for(const width of [375,1280,768]){
   const errors=[];
   let role=0;
   const p=await browser.newPage({viewport:{width,height:width===375?812:900},timezoneId:'Asia/Seoul'});
   p.setDefaultTimeout(4800);
   await p.clock.setFixedTime(new Date('2027-07-07T15:00:00+09:00'));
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
   const shot=async(name,focus)=>{
    await p.evaluate(async focus=>{await document.fonts.ready;
     window.scrollTo({top:Math.max(0,document.querySelector(focus).getBoundingClientRect().top+scrollY-82),behavior:'instant'});
    },focus);
    if(dest)await p.screenshot({path:path.join(dest,name+width+'.png'),animations:'disabled'});
    const bad=await p.evaluate(()=>[...document.querySelectorAll('#ctBody input,#ctBody select,#ctBody button,#ctBody small,.vt-card')].filter(n=>n.offsetWidth&&(n.getBoundingClientRect().right>innerWidth+1||n.getBoundingClientRect().left<0)).map(n=>n.className));
    assert.deepEqual(bad,[]);
   };
   try{
    await p.goto(base+'academy-desk.html#term');
    await p.click('[data-term=new]');
    await p.selectOption('[name=track]','one6');
    await p.fill('[name=title]','1:1 보이스 '+width);
    await p.fill('[name=valid_until]','2027-09-30');
    await p.fill('[name=starts]','2027-07-06');
    await shot('new','#ctBody');await shot('optional','#ctRule');
    await p.click('#ctOptional summary');await shot('fields','#ctOptional');await p.click('#ctOptional summary');
    await p.click('#ctPlan .ac-primary');await p.waitForSelector('[data-term=confirm]');
    await p.click('[data-term=confirm]');
    await p.waitForSelector('[data-term=roster]');
    await shot('roster','#ctBody');
    await p.click('[data-term=roster]');
    await p.waitForSelector('#rsQuery');await shot('choose','#ctBody');await p.fill('#rsQuery','김하늘');
    await p.click('[data-pick-student]');await p.check('#rsConfirmed');
    assert.equal(await p.locator('[data-period]').count(),0);
    await shot('add','#ctBody');
    await p.click('#rsAdd');await p.waitForSelector('.rs-roster li');
    await p.click('[data-term=fill]');
    await p.fill('#ctFill input[aria-label="1회 과목"]','기초 발성');
    await p.selectOption('#ctFill select[aria-label="1회 담당자"]',f.staff[1]);
    await shot('fill','#ctBody');await p.click('#ctFill .ac-primary');
    await p.waitForSelector('.rs-roster li');await p.click('.rs-lessons summary');
    await p.waitForSelector('.rs-lessons[open]');assert.match(await p.innerText('.rs-lessons'),/기초 발성/);
    await shot('saved','.rs-roster');
    role=4;await p.goto(base+'academy.html');await p.waitForSelector('.vt-card');
    const course=p.locator('.vt-card').filter({hasText:'1:1 보이스 '+width});
    await course.locator('.vt-cta').click();await p.waitForSelector('.vt-recorder');
    assert.deepEqual(errors,[]);console.log(width,'1:1 빈 편성·학생 등록·나중 배정·녹음 화면 통과');
   }catch(e){console.log((await p.locator('body').innerText()).slice(0,590));throw e}
   finally{await p.close()}
  }
 }finally{await browser.close();await f.db.close()}
})().catch(e=>{console.error(e.message,e.where,e.stack?.slice(0,550));process.exitCode=1});
