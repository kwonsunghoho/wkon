const fs=require('fs'),path=require('path'),assert=require('node:assert/strict');
const {chromium}=require(process.argv[2]);
const site=path.resolve(__dirname,'..'),out=process.env.PEER_OUT,origin='http://127.0.0.1:43431';
function fixture(){
 const id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
 const m={id:id(1),day_no:1,release_date:'2026-11-30',title:'첫 문장 또렷하게 읽기',body:'문장 사이에 숨을 고르고 소리 내어 읽어 보세요.',challenge:window.fixtureKind,round:12,eligible:true};
 const own={id:id(2),mine:true,body:'',audio_path:'mine.wav',created_at:'2026-11-30T00:00:00Z',shared:false,comments:[]};
 const other={id:id(3),author_label:'구름',round:11,audio_path:'other.wav',created_at:'2026-11-24T00:00:00Z',shared:true,comments:[]};
 const settings={scope:'private',inbox:[]};let submitted=false;window.hasComment=false;window.denyScope=false;
 window.arrive=()=>{own.comments=[{id:id(5),body:'첫 문장이 또렷하게 들렸어요.',author_label:'구름'}];settings.inbox=[{mission_id:m.id,day_no:1,unread:1}];};
 const res=data=>({data:structuredClone(data)}), session={user:{id:id(9)}};
 window.MONC={requireSession:async()=>session,requireConsent:async()=>true,getSession:async()=>session,sb:{
 storage:{from:()=>({upload:async()=>({}),createSignedUrl:async()=>({data:{signedUrl:'/practice.wav'}})})},
 rpc:async(name,args)=>{
  const {p_action:a,p_data:d}=args;
  if(name==='challenge_room'){
    if(a==='home')return res({cohorts:[{...m,missions:[m]}],history:[]});
    if(a==='mission')return res({mission:m,answers:submitted?[own]:[]});
    if(a==='submit'){submitted=true;return res({id:own.id})}
  }else if(name==='challenge_shared_recordings'){
    return res([{...other,commented_by_me:window.hasComment}]);
  }else if(name==='challenge_recording_likes'){
    if(window.rankUser)return window.rankRPC(args);
    return res({top:[],cards:{[other.id]:{likes:0,liked:false}}});
  }else if(name==='challenge_peer_room'){
    if(a==='state')return res(settings);
    if(a==='scope'){if(window.denyScope)return {error:{message:'retry'}};own.shared=d.scope!=='private';settings.scope=d.scope;return res({scope:d.scope})}
    if(a==='others')return res(window.hasComment?[]:[other]);
    if(a==='comment'){window.hasComment=true;return res({id:id(6)})}
    if(a==='read'){settings.inbox=[];return res({ok:true})}
  }
  throw Error(name+' '+a);
 }}};
 if(window.rankUser){
  window.MONC.sb.channel=()=>{const bus=new BroadcastChannel('test-recording');return {on(_type,_filter,fn){bus.onmessage=fn;return this},subscribe(fn){fn('SUBSCRIBED');return this},close(){bus.close()}}};
  window.MONC.sb.removeChannel=c=>c.close();
 }
}
async function recordingRankTest(ctx) {
 const id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
 const names=['구름','하늘','다온','유월','별하','바다','온유','솔','여름','나래','봄빛'];
 const rows=names.map((name,i)=>({id:id(i===0?3:30+i),name,round:i%2?10:11,audio_path:'other.wav',likes:Math.max(1,15-i),voters:new Set()}));
 rows[1].likes=15;
 let fail=false;
 await ctx.exposeBinding('rankRPC',async({page},args)=>{
   const who=await page.evaluate(()=>window.rankUser);
   if(args.p_answer){
     if(fail){fail=false;return {error:{message:'test'}}}
     const r=rows.find(row=>row.id===args.p_answer);
     if(args.p_liked)r.voters.add(who);else r.voters.delete(who);
     await page.evaluate(()=>{const c=new BroadcastChannel('test-recording');c.postMessage('changed');c.close()});
   }
   const state=r=>({likes:r.likes+r.voters.size,liked:r.voters.has(who)});
   const top=rows.map(({id,name,round,audio_path},i)=>({id,name,round,audio_path,mine:false,...state(rows[i])}))
       .filter(r=>r.likes>0).sort((a,b)=>b.likes-a.likes).slice(0,10);
   return {data:{top,cards:Object.fromEntries(rows.filter(r=>args.p_cards.includes(r.id)).map(r=>[r.id,state(r)]))}};
 });
 const first=await ctx.newPage(),second=await ctx.newPage();
 for(const [i,page] of [first,second].entries()){
   await page.addInitScript(n=>{window.fixtureKind='voice';window.rankUser='참가'+n},i);
   await page.goto(origin+'/challenge-mission.html');
   await page.getByRole('button',{name:'동료 피드백',exact:true}).click();
   await page.locator('.recording-row').nth(9).waitFor();
   assert.equal(await page.locator('.recording-row').count(),10);
 }
 const button=first.locator('.recording-row').nth(1).locator('[data-recording-like]');await button.click();
 for(const page of [first,second])await page.waitForFunction(()=>document.querySelector('.rank-author').textContent==='하늘' && document.querySelector('.recording-row .recording-like').textContent.includes('16'),{},{timeout:4000});
 const firstLike=first.locator('.recording-row').first().locator('[data-recording-like]');
 assert.equal(await firstLike.getAttribute('aria-pressed'),'true');
 assert.equal(await second.locator('.recording-row').first().locator('[data-recording-like]').getAttribute('aria-pressed'),'false');
 await firstLike.click();
 await second.waitForFunction(()=>document.querySelector('.rank-author').textContent==='구름',{},{timeout:4000});
 const card=first.locator('.peer-other [data-recording-like]').first();
 await card.waitFor();await card.click();
 await first.waitForFunction(()=>document.querySelector('.peer-other [data-recording-like]')?.getAttribute('aria-pressed')==='true');
 assert.equal(await first.locator('.recording-row').first().locator('[data-recording-like]').getAttribute('aria-pressed'),'true');
 fail=true;await card.click();await first.getByText('좋아요를 저장하지 못했어요. 다시 눌러 주세요.').waitFor();
 assert.equal(await card.getAttribute('aria-pressed'),'true');
 await first.getByRole('button',{name:'다시 불러오기'}).click();
 await first.waitForFunction(()=>document.querySelector('[data-rank-retry]').hidden);
 await first.locator('.recording-row').first().locator('[data-listen-rank]').click();
 await first.waitForFunction(()=>document.querySelector('.rank-player audio')?.readyState>0);
 for(const width of [320,375,768,1280]){
   await first.setViewportSize({width,height:812});
   assert(await first.evaluate(()=>document.documentElement.scrollWidth<=innerWidth && [...document.querySelectorAll('.recording-row')].every(row=>{
      const a=row.children[1].getBoundingClientRect(),b=row.children[2].getBoundingClientRect();return a.right<=b.left && b.width>=44 && b.height>=44;
   })));
 }
 if(out){
   await second.setViewportSize({width:375,height:1080});await second.evaluate(()=>document.fonts.ready);
   await second.evaluate(()=>document.querySelector('.peer-nav').scrollIntoView());
   await second.screenshot({path:path.join(out,'recording-ranking-375.png')});
   await first.setViewportSize({width:375,height:740});
   await first.locator('.recording-board summary').click();
   await first.locator('.peer-nav').evaluate(node=>node.scrollIntoView());
   await first.screenshot({path:path.join(out,'recording-like-375.png')});
 }
 for(const r of rows){r.likes=0;r.voters.clear()}
 await second.evaluate(()=>{const c=new BroadcastChannel('test-recording');c.postMessage('changed');c.close()});
 await second.getByText('아직 좋아요를 받은 녹음이 없어요.').waitFor();
 assert.equal(await second.locator('.recording-row').count(),0);
 await first.close();await second.close();console.log('PASS 실시간 순위 두 참가자, TOP 10, 좋아요·취소·실패, 순위 내 재생, 빈 상태, 4개 화면 폭');
}


(async()=>{
 const browser=await chromium.launch({executablePath:process.argv[3],args:['--no-sandbox']});
 try{
 const ctx=await browser.newContext({viewport:{width:375,height:812},serviceWorkers:'block'});
 await ctx.route('**/*',async route=>{
   const u=new URL(route.request().url());if(u.origin!==origin)return route.abort();
   const f=u.pathname.slice(1);
   if(f==='supabase-config.js')return route.fulfill({body:'('+fixture.toString()+')()',contentType:'application/javascript'});
   if(f==='practice.wav'){const b=Buffer.alloc(16044);b.write('RIFF');b.writeUInt32LE(b.length-8,4);b.write('WAVEfmt ',8);b.writeUInt32LE(16,16);b.writeUInt16LE(1,20);b.writeUInt16LE(1,22);b.writeUInt32LE(8000,24);b.writeUInt32LE(16000,28);b.writeUInt16LE(2,32);b.writeUInt16LE(16,34);b.write('data',36);b.writeUInt32LE(b.length-44,40);return route.fulfill({body:b,contentType:'audio/wav'});}
   if(['nav.js','inapp.js','scroll-keep.js','challenge-push.js'].includes(f))return route.fulfill({body:'',contentType:'application/javascript'});
   const file=path.join(site,f);return fs.existsSync(file)&&fs.statSync(file).isFile()?route.fulfill({path:file}):route.fulfill({status:404,body:''});
 });
 for(const kind of ['voice','spinning','expression','answer','culture']){
 const page=await ctx.newPage(); await page.addInitScript(k=>{window.fixtureKind=k},kind);page.setDefaultTimeout(5000);const errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.goto(origin+'/challenge-mission.html');
 await page.locator('#mission-file').setInputFiles({name:'practice.wav',mimeType:'audio/wav',buffer:Buffer.from('test')});
 await page.locator('#mission-submit [type=submit]').click();
 await page.locator('.peer-scope').waitFor();
 assert(await page.getByLabel('나만 보기',{exact:true}).isChecked());
 await page.evaluate(()=>{document.querySelector('.peer-scope').closest('.mission-card').scrollIntoView({block:'start'});window.scrollBy(0,-85)});
 await page.evaluate(()=>document.fonts.ready);if(out) await page.screenshot({path:out+'/'+kind+'_peer_share_375.png'});
 await page.evaluate(()=>window.denyScope=true);
 await page.getByLabel('같은 미션의 다른 기수까지').click();
 await page.getByText('공유 범위를 저장하지 못했어요.',{exact:false}).waitFor();
 assert(await page.getByLabel('나만 보기',{exact:true}).isChecked());
 await page.evaluate(()=>window.denyScope=false);
 await page.getByLabel('같은 미션의 다른 기수까지').click();
 await page.getByText('공유 범위를 저장했어요.').waitFor();
 await page.getByRole('button',{name:'동료 녹음 듣기'}).click();
 const panel=page.locator('[data-peer-panel]');await panel.getByText('구름 · 11기').waitFor();
 await panel.getByRole('button',{name:'녹음 듣기',exact:true}).click();
 await page.waitForFunction(()=>document.querySelector('[data-peer-panel] audio')?.readyState>0);
 await panel.getByRole('textbox').fill('첫 문장에서 한 박자 쉬니까 끝말이 또렷하게 들렸어요.');
 await panel.getByRole('textbox').blur();
 await page.evaluate(()=>{document.querySelector('.peer-nav').scrollIntoView({block:'start'});window.scrollBy(0,-32)});
 await page.evaluate(()=>document.fonts.ready);if(out) await page.screenshot({path:out+'/'+kind+'_peer_feedback_375.png'});
 await panel.getByRole('button',{name:'피드백 남기기'}).click();await panel.getByText('코멘트를 남겼어요.').waitFor();
 await page.evaluate(()=>window.arrive());await page.getByRole('link',{name:'미션',exact:true}).click();
 await page.getByText('내 녹음에 새 피드백 1개').click();await page.getByRole('link',{name:'DAY 1 · 피드백 1개 읽기'}).click();
 await page.waitForFunction(()=>!document.querySelector('.peer-inbox'));
 assert(await page.getByText('첫 문장이 또렷하게 들렸어요.',{exact:false}).isVisible());
 for(const width of [375,768,1280]){await page.setViewportSize({width,height:812});assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));}
 assert.deepEqual(errors,[]);await page.close();console.log(kind,'PASS 학생 실제 UI: 비공개 제출, 범위 저장 실패 복원, 다른 기수 재생 및 피드백, 새 피드백을 열고 읽음 처리, 화면 3종');
 }
 await recordingRankTest(ctx);
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
