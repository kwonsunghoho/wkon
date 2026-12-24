/* 운영 요청을 차단하고 신청 카드에서 학생용 수업·공식 과제까지 실제 링크를 따라간다. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {chromium} = require(process.argv[2] || 'playwright');
const root = path.join(__dirname,'..');
const origin = 'http://127.0.0.1:42412';
const codes = ['culture','voice','expression','spinning','answer'];
const labels = ['댄특완','보신각','영합각','스피닝','승자각'];
function setup({staff,codes}) {
  const grant = new URLSearchParams(location.search).get('grant');
  function table(name) {
    const data=grant?.startsWith('short')?[]:grant && name==='applications'?[{id:'wonder',payment_status:'free',wonder_included:true,challenges:[{challenge:'voice',round:13}]}]:
      !staff && name==='applications'?[{paid:true,challenges:[{challenge:'culture',round:3}]}]:[];
    const chain=new Proxy({}, {get:(_,key)=>key==='then'?(ok,fail)=>Promise.resolve({data}).then(ok,fail):()=>chain}); return chain;
  }
  const user={id:'00000000-0000-4000-8000-000000000777'};
  const id=(code,n)=>'00000000-0000-4000-8000-'+String((codes.indexOf(code)+1)*100+n).padStart(12,'0');
  const day=(code,n)=>({id:id(code,n),day_no:n,release_date:n===1?'2099-01-05':'2099-01-12',title:code+' DAY '+n});
  const methods={
    getMyProfile:async()=>({...user,role:staff?'admin':'member'}),getUser:async()=>user,getSession:async()=>({user}),
    requireSession:async()=>({user}),requireConsent:async()=>true,isAdmin:async()=>staff,studentStatus:async()=>({}),
    myAppliedPrograms:async()=>new Set(),programKey:x=>x.challenge+'-'+x.round,
    sb:{from:table,auth:{getSession:async()=>({data:{session:{user}}}),onAuthStateChange:()=>({data:{subscription:{unsubscribe(){}}}})},
      rpc:async(name,args={})=>{
        if(name==='short_programs')return {data:grant?.startsWith('short')?[{id:'s',name:'면접 캠프',cohort:'1기',challenge:'voice',round:13,active:grant==='shortActive',start:'2001-01-05',end:grant==='shortActive'?'2099-02-22':'2001-02-22'}]:[]};
        if(name==='my_program_access')return grant==='error'?{error:{}}:{data:[{id:'wonder',active:grant==='open',start:grant==='future'?'2099-01-05':'2001-01-05',end:grant==='expired'?'2001-02-22':'2099-02-22'}]};
        if(name==='admin_challenge_participation')return {data:staff?codes.map(challenge=>({challenge,round:3})):[]};
        if(name==='admin_enter_challenge') {
          if(!staff)return {error:{code:'42501'}};
          const code=args.p_challenge;if(!codes.includes(code))throw Error('잘못된 종목');
          return {data:{challenge:code,round:3,mission_room:!['spinning','answer'].includes(code)}};
        }
        if(name==='challenge_room' && args.p_action==='home')return {data:{server_now:'2026-12-02T11:00:00Z',history:[],
          cohorts:codes.map(code=>({challenge:code,round:3,cohort_start:'2099-01-05',missions:[],admin_upcoming:staff?[day(code,1),day(code,6)]:[]}))}};
        if(name==='challenge_room' && args.p_action==='mission' && staff){
          for(const code of codes)for(const n of [1,6])if(args.p_data.id===id(code,n))return {data:{answers:[],mission:{
            ...day(code,n),body:'등록된 미션 내용',challenge:code,round:3,eligible:true,admin_preview:true,
            chapter:{week_no:n===1?1:2,provider:'storage',start_seconds:15,end_seconds:80}}}};
        }
        return {data:[]};
      },functions:{invoke:async(name,{body})=>{window.lastVideo=body;return {error:{message:'테스트 종료'}};}}}
  };
  window.MONC=new Proxy(methods,{get:(o,k)=>k in o?o[k]:async()=>null});
}
(async()=>{
 const browser=await chromium.launch({executablePath:process.argv[3],args:['--no-sandbox']});
 try{
  for(const staff of [true,false]){
   const ctx=await browser.newContext({viewport:{width:375,height:812},serviceWorkers:'block'});
   await ctx.addInitScript(setup,{staff,codes});
   await ctx.route('**/*',async route=>{
     const url=new URL(route.request().url());if(url.origin!==origin)return route.abort();
     const rel=url.pathname.slice(1);
     if(['supabase-config.js','nav.js','inapp.js','challenge-push.js','waitlist.js','scroll-keep.js'].includes(rel))return route.fulfill({contentType:'text/javascript',body:''});
     if(rel==='round-gate.js'&&!route.request().frame().url().includes('grant='))return route.fulfill({contentType:'text/javascript',body:"window.MONC_GATE={loadRoundStartMap:async()=>({}),pickContentRound:(ch,rounds)=>({round:rounds[0],locked:true,start:'2099-01-05'})}"});
     if(rel==='recruit.js')return route.fulfill({contentType:'text/javascript',body:fs.readFileSync(path.join(root,'recruit.js'),'utf8')+'\n'+"window.loadChallengeStatuses=async()=>{window._challengeStatuses={culture:'open',voice:'open',expression:'upcoming',spinning:'closed',answer:'none'};window._challengeRounds={culture:3,voice:3};}"});
     const file=path.resolve(root,rel);
     return file.startsWith(root+path.sep)&&fs.existsSync(file)&&fs.statSync(file).isFile()?route.fulfill({path:file}):route.fulfill({status:404,body:''});
   });
   const errors=[];const page=await ctx.newPage();page.on('pageerror',e=>errors.push(String(e)));page.setDefaultTimeout(6500);
   await page.goto(origin+'/apply.html?c=culture');
   const links=page.locator('.admin-room-entry');
   await links.first().waitFor({state:'attached'});
   if(!staff){
     assert.equal(await page.locator('.admin-room-entry:visible').count(),0);
     await page.goto(origin+'/challenge-mission.html?challenge=culture&access=admin');
     await page.getByText(/관리자 계정으로 로그인해야/).waitFor();
     await page.goto(origin+'/submit.html?ch=culture&round=3'); await page.getByText(/문항과 제출 칸은 시작일에 열려요/).waitFor();
     assert.equal(await page.locator('#sbCards a[href^="answers.html"]').count(),0);
     for(const width of [375,1280]){
       await page.setViewportSize({width,height:812});
       for(const [grant,label] of [['future','개강 예정'],['expired','수강 종료'],['error','권한 확인 필요'],['open','수강 중'],['shortActive','수강 중'],['shortDone','수강 종료']]){
         await page.goto(origin+'/submit.html?ch=voice&grant='+grant);
         if(grant==='open'||grant==='shortActive')await page.locator('#sbCards [data-cs]').first().waitFor();
         else {
           await page.locator('#sbCards').getByText((grant.startsWith('short')?'면접 캠프 1기':'원더몬크')+' · '+label).waitFor();
           assert.equal(await page.locator('#sbCards [data-cs]').count(),0);
         }
         await page.goto(origin+'/mypage.html?grant='+grant);
         await page.locator('#myApps .v2-chip').first().waitFor({state:'attached'});
         assert.equal(await page.locator('#myApps .v2-chip').first().textContent(),label);
         if(grant.startsWith('short'))assert.match(await page.locator('#myApps').textContent(),/보신각 13기/);
         assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
       }
     }
     assert.deepEqual(errors,[]);await ctx.close();continue;
   }
   await links.first().waitFor();
   for(const [i,code] of codes.entries()){
     await page.goto(origin+'/apply.html?c='+code);
     const link=page.locator('.card[data-id="'+code+'"] .admin-room-entry');
     await link.waitFor();assert.equal(await link.innerText(),labels[i]+' 학생 화면 열기');
     for(const width of [375,768,1280]){
       await page.setViewportSize({width,height:812});
       const rect=await link.boundingBox();assert(rect.height>=44 && rect.x>=0 && rect.x+rect.width<=width);
     }
     await page.setViewportSize({width:375,height:812});
     if(code==='culture' && process.argv[4]) { await link.locator('..').evaluate(n=>n.scrollIntoView({block:'start'})); await page.screenshot({path:process.argv[4]}); }
     await link.click();
     if(['spinning','answer'].includes(code)){
       await page.waitForURL(u=>u.pathname==='/submit.html'&&u.searchParams.get('ch')===code);
       await page.locator('#sbCards .sb-h').waitFor();
       assert(await page.locator(code==='answer'?'#sbCards a[href^="answers.html"]':'#sbCards [data-cs="spinning"]').first().isVisible());continue;
     }
     await page.getByRole('heading',{name:code+' DAY 1'}).waitFor().catch(async e=>{console.error(page.url(),(await page.locator('body').innerText()).slice(-1350));throw e;});
     assert.equal(await page.locator('.mission-heading h1').innerText(),labels[i]+' 미션');
     assert.equal(new URL(page.url()).searchParams.get('challenge'),code);
     await page.getByRole('button',{name:'2주차',exact:true}).click();
     await page.getByRole('heading',{name:code+' DAY 6'}).waitFor();
     const url=await page.locator('.mission-link[href^="submit.html"]').getAttribute('href');
     assert.equal(new URL(url,origin).searchParams.get('ch'),code);
     
     await page.locator('[data-chapter-play]').first().click();
     await page.waitForFunction(()=>Boolean(window.lastVideo));
     assert.deepEqual(await page.evaluate(()=>lastVideo),{action:'admin-preview',challenge:code,round:3,week_no:2});
     if(code==='culture') { await page.locator('.mission-link[href^="submit.html"]').click(); await page.locator('#sbCards a[href^="answers.html"]').first().waitFor(); assert.equal(new URL(page.url()).searchParams.get('round'),'3'); }
   }
   assert.deepEqual(errors,[]); await ctx.close();
  }
  console.log('PASS 5개 카드 → 같은 종목 학생 화면, 모집 전·마감, 주차별 영상, 일반 회원 차단 (375·768·1280px)');
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1});
