// 운영 연결은 모두 차단한다. 실제 페이지와 DB 함수에 가상 회원과 합성 이미지로 검증한다.
const {chromium}=require('playwright'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const base='http://127.0.0.1:5572/';
function fixture({user,rounds}){
 const profile={...user,name:'김하늘',email:'class@example.invalid',role:'admin',verified_at:'2027-01-01'};
 const session={user:profile};
 const sb={
  from:table=>{
   const value={data:table==='recruit_rounds'?rounds:[],count:0,error:null};
   const proxy=new Proxy({}, {get(o,k){
    if(['then','catch','finally'].includes(k)){const promise=Promise.resolve(value);return promise[k].bind(promise);}
    if(k==='single'||k==='maybeSingle')return async()=>({data:table==='members'?profile:null,error:null});
    return ()=>proxy;
   }});return proxy;
  },
  auth:{getSession:async()=>({data:{session}}),onAuthStateChange:()=>({data:{subscription:{unsubscribe(){}}}}),getUser:async()=>({data:{user}})},
  functions:{invoke:async()=>({data:null})},
  rpc:async(name,args)=>{
   if(['flight_api','academy_api','monc_hub_api'].includes(name))return window.localFlight(name,args);
   if(name==='operations_api')return {data:{allowed:false}};
   return {data:[],error:null};
  }
 };
 window.MONC={sb,requireSession:async()=>session,getSession:async()=>session,requireConsent:async()=>true,requireVerified:async()=>true,getMyProfile:async()=>profile,requireAdmin:async()=>profile,studentStatus:async()=>({student:false}),isVerified:()=>true};
}
(async()=>{
 const {fixture:flightFixture}=await import('./hub-db.mjs');
 const b=await chromium.launch({channel:'msedge'});
 try{
 for(const width of [375,1280,768]){
  const f=await flightFixture(),{student,round,api,ac,db}=f;
  const p=await b.newPage({viewport:{width,height:width===375?812:900},timezoneId:'Asia/Seoul'});
  try{
   await f.prepareMonth();await f.at('2027-06-06 13:00');await f.roll();
   const rounds=[round,await f.season('asiana','신입 객실승무원 모집')];
   await p.clock.setFixedTime(new Date('2027-06-06T13:00:00+09:00'));
   let role=student;
   const errors=[];
   p.setDefaultTimeout(6500);
   p.on('pageerror',e=>{console.log('error',e.message.slice(0,160),e.stack?.split('\n')[1]);errors.push(e.message);});
   p.on('dialog',d=>d.accept());
   p.on('requestfailed',r=>{if(/flight|tesseract|traineddata/.test(r.url()))console.log('failed',r.url().slice(0,130));});
   await p.route('**/*',route=>{
    const url=new URL(route.request().url()),file=url.pathname.slice(1);
    if(!url.href.startsWith(base)||file.includes('..'))return route.abort();
    if(file==='supabase-config.js')return route.fulfill({contentType:'text/javascript',body:'('+fixture.toString()+')('+JSON.stringify({user:{id:f.people[role]||role},rounds})+')'});
    if(!/^[a-zA-Z0-9_.\-/]+\.(css|js|mjs|html|png|svg|webp|gz|woff2|jpg)$/.test(file)||!fs.existsSync(file))return route.abort();
    return route.fulfill({path:path.resolve(file)});
   });
   await p.exposeFunction('localFlight',async (name,args)=>{try{
    const data=name==='monc_hub_api'?await f.hub(role,args.action,args.p):name==='academy_api'?await ac(role,args.p_action,args.p):await api(role,args.action,args.p);return {data,error:null};
   }catch(e){console.log('rpc',args.action||args.p_action,e.message);return {error:{message:e.message}};}});
   const shot=async (key,q)=>{
    await p.waitForSelector(q);
    await p.evaluate(async()=>{await document.fonts.ready});
    const loc=p.locator(q).first();
    const size=await loc.boundingBox();
    assert.ok(size.width<=width+1&&size.x>=-1,key+' '+JSON.stringify(size));
    assert.ok(await loc.evaluate(el=>el.scrollWidth<=el.clientWidth+1),key+' 가로 넘침');
    if(process.env.MONC_TERM_SHOTS){
     const file=path.join(process.env.MONC_TERM_SHOTS,'flight-'+key+width+'.png');
     if(q==='dialog[open]')await p.screenshot({path:file});
     else {
      const old=p.viewportSize();
      await p.setViewportSize({width,height:Math.max(1250,Math.ceil(size.height)+440)});
      await loc.evaluate(el=>el.scrollIntoView({block:'center'}));
      const area=await loc.boundingBox();
      await p.screenshot({path:file,clip:{x:0,y:Math.max(0,Math.floor(area.y)-10),width,height:Math.ceil(area.height)+20},animations:'disabled'});await p.setViewportSize(old);
     }
    }
   };
   role=0;
   await p.goto(base+'academy-desk.html');await p.click('#hubNotices summary');
   await p.selectOption('#hubNotices select',{label:'전체 수강생 · 2명'});
   await p.fill('#hubNotices input','면접 연습 안내');
   await p.fill('#hubNotices textarea','이번 주에는 지원 동기를 한 문장으로 정리해 주세요.');
   await shot('compose','#hubNotices');
   await p.click('#hubNotices .mh-main');await p.waitForSelector('.mh-row');
   role=student;await p.goto(base+'academy.html');await p.click('.mh-row summary');
   await p.waitForSelector('.mh-row b:has-text("읽음")');await shot('notice','#hubNotices');
   role=0;await p.goto(base+'academy-desk.html');await p.click('#hubNotices summary');await p.click('.mh-row summary');
   await p.waitForSelector('.mh-row strong:has-text("미확인 1명")');await shot('seen','#hubNotices');
   role=student;
   await p.goto(base+'index.html');
   await p.waitForSelector('[data-season="0"]:has-text("지원 여부")');
   await shot('home','#flightBoard');
   await p.click('[data-season="0"]');await p.click('[data-entry=applied]');await p.waitForSelector('#flStage');
   await p.selectOption('#flStage','1');await p.click('[data-proof]');
   const jpeg=await p.evaluate(()=>{
    const can=document.createElement('canvas');can.width=960;can.height=570;
    const ctx=can.getContext('2d');ctx.fillStyle='#fff';ctx.fillRect(0,0,960,570);ctx.fillStyle='#152434';ctx.font='bold 36px Malgun Gothic';
    ['대한항공','영상 면접 전형 합격을 축하합니다','면접 일시 2027-06-14 15:30','장소 : 교육장','3조'].forEach((s,i)=>ctx.fillText(s,48,80+i*90));
    return can.toDataURL().split(',')[1];
   });
   await p.setInputFiles('#flFile',{name:'sample.png',mimeType:'image/png',buffer:Buffer.from(jpeg,'base64')});
   await p.waitForSelector('#flProof button:enabled',{timeout:38000});
   const scan=await p.innerText('#flScan');console.log(width,scan);
   assert.ok(scan.includes('2027-06-14')&&scan.includes('15:30'));
   await shot('proof','dialog[open]');
   await p.click('#flProof button');await p.waitForSelector('dialog .fl-note:has-text("인증 대기")');
   await p.click('dialog details summary');await p.fill('[name=memo]','답변 시간 조절을 연습하기');
   await p.check('[name=agree]');await p.fill('[name=questions]','다른 의견을 어떻게 조율했나요?');await p.click('#flRecall button');
   await p.waitForSelector('dialog details summary:has-text("저장됨")');
   role=1;await p.goto(base+'admin.html');await p.waitForSelector('[data-tab="reccal"]',{state:'attached'});
   if(width===1280){
    await p.locator('[data-route=labfiles]:visible').first().click();
    await p.locator('[data-tab=reccal]:visible').click();
   }else await p.locator('[data-tab=reccal]').evaluate(el=>el.click());await p.waitForSelector('#flQueue');await p.click('#flQueue summary');
   await shot('admin','#flightAdmin');
   await p.click('[data-check]');await p.waitForSelector('#flConfirm');
   await p.fill('#flConfirm [name=team]','3조');await p.click('#flConfirm button[value=verified]');await p.waitForSelector('#flQueue summary:has-text("0건")');
   await p.selectOption('#flFilter',{label:'영상 면접'});
   await p.click('button:has-text("합격 소식 이미지 만들기")');
   await p.waitForSelector('#flightAdmin canvas');
   assert.equal(await p.locator('#flightAdmin canvas').evaluate(c=>c.width),1080);
   assert.equal(await p.locator('button:has-text("검토한 PNG")').isDisabled(),true);
   await shot('poster','#flightAdmin');
   await p.click('summary:has-text("기출 검수")');await p.click('[data-to=published]');await p.waitForSelector('label:has-text("공개 중")');
   role=student;
   await p.goto(base+'mypage.html');await p.waitForSelector('#flightBoard summary');await p.click('#flightBoard summary');
   await p.waitForSelector('#flightBoard :text("3조")');await shot('mine','#flightBoard');
   await p.goto(base+'academy.html#archive');await p.waitForSelector('#flightArchive .fl-metrics');
   await shot('growth','#flightArchive');
   await p.goto(base+'lab-shelf.html?shelf=airline');await p.click('#flightLibrary summary');
   assert.ok((await p.innerText('#flightLibrary')).includes('의견을 어떻게'));
   rounds.length=0;
   role=0;await p.goto(base+'mypage.html#flightBoard');
   await p.waitForSelector('#flightBoard :text("현재 진행 중인 채용 공고가 없습니다")');
   await p.goto(base+'index.html');
   assert.equal(await p.isVisible('#flightBoard'),false);
   assert.deepEqual(errors,[]);
   console.log('PASS',width);
  }finally{await p.close();await db.close();}
 }
 }finally{await b.close();}
})().catch(e=>{console.log(String(e).slice(0,690),e.stack?.split('\n').slice(-2));process.exitCode=1;});
