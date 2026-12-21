// 2026-12-21 신청·결제·모집 회귀. 모든 네트워크를 가로채 정적 파일과 합성 응답만 사용한다.
// node scripts/application-flow-browser-tests.cjs <playwright 경로> <Chrome 경로> [캡처 폴더]
const fs=require("fs"),path=require("path");
const assert=require('node:assert/strict');
const {chromium}=require(process.argv[2] || 'playwright');
const root=path.resolve(__dirname,'..');
const origin="http://127.0.0.1:42237";
function fixture(scenario) {
  window.logCalls=[];window.alerts=[];
  const uid="00000000-0000-4000-8000-000000000101";
  window.events=[];window.orders=[];window.roundRequests=0;
  const session={user:{id:uid}};
  const profile={id:uid,name:"테스트회원",phone:"01000000000",role:"member"};
  if(scenario==='badPhone') profile.phone="0100000000";
  const lec={id:"test",title:"점검용 특강",price:45000,visible:true,lecture_date:"2026-12-18",recruit_start:"2026-12-01",recruit_end:null,seats_left:4,capacity:10,show_seats:true,description:"",content:""};
  const slots=[{id:"slot1",lecture_id:"test",slot_date:"2026-12-18",start_time:"10:00",end_time:"12:00",seats_left:4,capacity:10,sort_order:1}];
  if (scenario==='mixed') slots.push({...slots[0],id:'slot2',slot_date:'2026-12-23',seats_left:0,sort_order:2});
  if (['double','lateLecture','slotOffline','reloadLecture'].includes(scenario)) slots[0].slot_date='2026-12-23';
  window.lectureListData={...lec,_slots:slots};
  const rounds=scenario==='empty'?[]:[{challenge:'voice',weekly_voice:true,program_start:'2026-12-21',round:2,recruit_start:'2026-12-15',recruit_end:'2026-12-21'},{challenge:'answer',program_start:'2026-12-28',round:3,recruit_start:'2026-12-22',recruit_end:'2026-12-28'}];
  if(scenario==='guest') rounds.push(...['spinning','expression'].map(challenge=>({...rounds[1],challenge,recruit_start:'2026-12-15'})),{...rounds[1],challenge:'culture',recruit_start:'2026-12-15'});
  let attempts=0;
  const table=name=>{
    if(name==='challenge_rounds')roundRequests++;
    if(name==='applications') {
      const filters={};orders.push(filters);
      const q={select:()=>q,eq:(k,v)=>{filters[k]=v;return q},maybeSingle:async()=>{
        if(scenario.startsWith('late')) await new Promise(resolve=>window.resolveRead=resolve);
        return {data:window.finalOrder||null};
      }};return q;
    }
    const result={data:name==='special_lectures'?(scenario==='past'? [lec] : lec):name==='lecture_slots'?slots:name==='challenge_rounds'?rounds:[],error:name==='challenge_rounds' && scenario==='offline'?{message:'offline'}:null};
    if(scenario==='slotOffline' && name==='lecture_slots')result.error={message:'offline'};
    const obj=new Proxy({}, {get:(_,k)=>k==='then'?(resolve,reject)=>Promise.resolve(result).then(resolve,reject):()=>obj});return obj;
  };
  const methods={
    getMyProfile:async()=>profile,requireConsent:async()=>true,requireSession:async()=>session,getSession:async()=>session,getUser:async()=>session.user,studentStatus:async()=>({student:false}),saveMyProfile:async()=>({ok:true}),requireVerified:async()=>true,
    programKey:x=>x.challenge+'-'+x.round,myAppliedPrograms:async()=>new Set(scenario==='already'?['voice-2']:[]),hotBadge:()=>'',isAdmin:async()=>false,loadChallengePricing:async()=>({price:33000,list:null,off:0}),
    sb:{from:table,rpc:async(name,args)=>{
      if(name==='report_operation'){events.push(args);return {data:null}}
      if(name==='lecture_selection_open')return {data:true};
      if(name==='challenge_start_preview') return {data:scenario==='full'?{voice:[]}:{}};
      if(name==='challenge_start_choice') {
        attempts++;
        if((attempts===1 && scenario.startsWith('retry')) || scenario==='retryError')return {error:{message:'offline'}};
        return {data:['retryOne','lateChallenge','reloadChallenge'].includes(scenario)?[{application:'1',challenge:'voice',options:[{id:'1',round:2,start:'2026-12-21',end:'2027-01-03',opened:1}]}]:[]};
      }
      return {data:[]};
    },functions:{invoke:async(name,{body})=>{
      if(body.probe)return {data:{version:'2026-12-21'}};
      logCalls.push(name);
      if(scenario.startsWith('late')||scenario.startsWith('reload')) await new Promise(resolve=>window.resolveVerify=resolve);
      return {data:{ok:true}};
    }},
      auth:{getSession:async()=>({data:{session}}),getUser:async()=>({data:{user:session.user}}),onAuthStateChange:()=>({data:{subscription:{unsubscribe(){}}}})}}
  };
  if(scenario==='double')methods.requireVerified=async()=>{await new Promise(r=>setTimeout(r,400));return true};
  if(scenario==='guest'||scenario==='anonymous'){methods.getMyProfile=methods.getSession=async()=>null;}
  window.MONC=methods;
  window.moncPay={storeId:'stub',channels:{toss:'stub',kakao:'stub'},kakaoReady:()=>true};
  window.PortOne={requestPayment:async(order)=>{logCalls.push({amount:order.totalAmount,slots:order.customData.slots,...(scenario==='double'?{id:order.paymentId}:{})});if(scenario==='double')await new Promise(r=>setTimeout(r,700));return {code:'STUB_STOP'}}};
  window.alert=(msg)=>alerts.push(msg);
  const paymentId=new URLSearchParams(location.search).get('paymentId');
  if(paymentId && (scenario.startsWith('retry')||scenario.endsWith('Challenge')))localStorage.setItem('monc_pending_pay',JSON.stringify([{paymentId,challenges:[{challenge:'voice',round:2}],applicant:{member_id:uid}}]));
  if(paymentId && ['lateLecture','slotOffline','reloadLecture'].includes(scenario))localStorage.setItem('monc_pending_lecture_pay',JSON.stringify([{paymentId,lectureId:'test',slotIds:['slot1'],applicant:{member_id:uid}}]));
}
async function run(){
  const browser=await chromium.launch({headless:true,executablePath:process.argv[3]});
  try{
    const pid='monc-00000000-0000-4000-8000-000000000102';
    const back='payresult=1&paymentId='+pid;
    const shots=process.argv[4];
    if(shots) fs.mkdirSync(shots,{recursive:true});
    const cases=[
      ['lateChallenge','apply.html?'+back],['lateLecture','lecture.html?id=test&'+back],
      ['slotOffline','lecture.html?id=test&'+back],
      ['reloadChallenge','apply.html?'+back],['reloadLecture','lecture.html?id=test&'+back],
      ['ended','lecture.html?id=test'],['mixed','lecture.html?id=test'],['double','lecture.html?id=test'],['past','lectures.html'],
      ...['empty','full','offline'].map(test=>[test,'challenge-voice.html']),
      ...['retry','retryOne','retryError','anonymous','missing'].map(test=>[test,'apply.html?'+back]),
      ['missingLecture','lecture.html?id=test&'+back],
      ['guest','apply.html?c=spinning'],['badPhone','apply.html?c=voice'],['already','apply.html?c=voice'],['rollover','apply.html']
    ];
    for (const [scenario,file] of cases) {
      if(process.env.CASE && scenario!==process.env.CASE)continue;
      const errors=[];
      const ctx=await browser.newContext({viewport:{width:375,height:812},timezoneId:'Asia/Seoul',serviceWorkers:'block',reducedMotion:'reduce'});
      await ctx.route('**/*',async route=>{
        const u=new URL(route.request().url());if (u.origin!==origin||route.request().method()!=='GET')return route.abort();
        const rel=decodeURIComponent(u.pathname).slice(1);
        if(['pay-methods.js','inapp.js','scroll-keep.js','challenge-reviews.js'].includes(rel))return route.fulfill({contentType:'application/javascript',body:''});
        if(rel==='supabase-config.js')return route.fulfill({contentType:'application/javascript',body:'('+fixture.toString()+')('+JSON.stringify(scenario)+')'});
        const p=path.resolve(root,rel);if(!p.startsWith(root+path.sep)||!fs.existsSync(p)||!fs.statSync(p).isFile())return route.fulfill({status:404,body:''});
        if(rel.endsWith('.html')){
          const html=fs.readFileSync(p,'utf-8').replace(/<script\b[^>]*src="https:[^"]*"[^>]*><\/script>/g,'').replace(/<script\b[^>]*>(?:(?!<\/script>)[\s\S])*?clarity\.ms(?:(?!<\/script>)[\s\S])*?<\/script>/g,'');
          return route.fulfill({contentType:'text/html; charset=utf-8',body:html});
        }
        return route.fulfill({path:p});
      });
      const page=await ctx.newPage();page.setDefaultTimeout(4500);page.on('pageerror',e=>errors.push(e.message));
      if(scenario.startsWith('late'))await page.clock.install({time:new Date('2026-12-21T16:00:00+09:00')});
      else await page.clock.setFixedTime(new Date('2026-12-21T16:00:00+09:00'));
      await page.goto(origin+'/'+file);
      await page.evaluate(()=>document.fonts.ready);
      const find=s=>page.locator(s);
      const screenshot=async()=>{
        if(shots)await page.screenshot({path:path.join(shots,scenario+'-375.png')});
      };
      if(scenario==='slotOffline'){
        assert.deepEqual(await page.evaluate(()=>logCalls),['verify-payment'],'시간대 조회 실패와 결제 검증은 독립');
        assert.match(await find('main').innerText(),/신청 접수|신청이 정상 접수/);
        assert.ok(await find('main a[href="mypage.html#sec-apps"]').isVisible());
        assert.ok(await find('#paymentReview').isHidden());
        assert.equal(await page.evaluate(()=>localStorage.getItem('monc_pending_lecture_pay')),null);
      }else if(scenario.startsWith('late')||scenario.startsWith('reload')){
        await page.waitForFunction(()=>!!window.resolveVerify);
        if(scenario.startsWith('late')){
          await page.clock.fastForward(30500);
          await page.waitForFunction(()=>!!window.resolveRead);
          assert.ok(await find('#paymentReview').isVisible());
        }else{
          assert.equal(await page.evaluate(()=>history.state?.moncPaymentCheck?.id),pid,'검증 중 방문 기록에 식별자 유지');
          assert.equal(new URL(page.url()).searchParams.has('paymentId'),false);
          await page.reload();
          await page.waitForFunction(()=>!!window.resolveVerify);
          assert.ok(await find('main').evaluate(node=>node.inert));
          assert.equal(await page.evaluate(()=>history.state?.moncPaymentCheck?.id),pid);
        }
        await page.evaluate(()=>window.resolveVerify());
        await page.waitForFunction(()=>!document.querySelector('main').inert);
        assert.ok(await find('#paymentReview').isHidden());
        assert.ok(await find('main').isVisible());
        assert.equal(await page.evaluate(()=>history.state?.moncPaymentCheck),undefined);
        if(scenario.endsWith('Challenge'))assert.ok(await find('#startOptions form').isVisible());
        else assert.match(await find('#appliedNote').innerText(),/신청하셨어요/);
        if(scenario.startsWith('late')){
          await page.evaluate(()=>window.resolveRead());
          await page.clock.fastForward(100);
          assert.ok(await find('#paymentReview').isHidden());
          assert.equal(await page.evaluate(()=>events.filter(e=>e.p_stage==='open').length),0);
        }
        assert.deepEqual(await page.evaluate(()=>logCalls),['verify-payment']);
      }else if(scenario==='ended'||scenario==='mixed'){
        const label=scenario==='ended'?'특강 종료':'정원 마감';
        assert.equal(await page.evaluate(()=>LEC.cardState(lectureListData).label),label);
        assert.equal(await find('.lc-badge').innerText(),label);
        assert.equal(await find('#tossBtn, #kakaoBtn, #bankBtn, [name=lcSlot]:checked').count(),0);
        assert.ok(await find('#stickyGo').isDisabled());
      }else if(scenario==='double'){
        await find('#appConsent').check();
        await find('#tossBtn').dblclick({delay:60});
        assert.ok(await find('#kakaoBtn').isDisabled());
        assert.ok(await find('#bankBtn').isDisabled());
        await page.evaluate(()=>document.getElementById('kakaoBtn').click());
        await page.waitForFunction(()=>alerts.length&&!document.getElementById('tossBtn').disabled);
        assert.deepEqual(await page.evaluate(()=>logCalls.map(o=>o.amount)),[45000]);
        assert.ok(await find('#bankBtn').isEnabled());
        await page.evaluate(()=>{MONC.requireVerified=async()=>{throw new Error('offline')}});
        await find('#kakaoBtn').click();
        await page.waitForFunction(()=>alerts.length===2);
        assert.ok(await find('#tossBtn').isEnabled());
        assert.ok(await find('#kakaoBtn').isEnabled());
      }else if(scenario==='past'){
        assert.equal(await find('#lxPast .lx-card').count(),1);
        assert.equal(await find('#lxGrid .lx-card').count(),0);
        assert.match(await find('#lxIntro').innerText(),/지금은 모집 중인 특강이 없습니다/);
        assert.equal(await find('#lxState a').getAttribute('href'),'consult.html');
      }else if(file.startsWith('challenge-')){
        await page.evaluate(()=>window.scrollTo({top:1500,behavior:'instant'}));
        await page.waitForFunction(()=>document.querySelector('.ch-sticky').classList.contains('on'));
        assert.equal(await find('#chStickyGo').innerText(),scenario==='offline'?'신청하기':'오픈 알림 받기');
        if(scenario!=='offline'){
          await find('#chStickyGo').click();
          await find('#wlAgree').waitFor({state:'attached'});
        }
      }else if(scenario.startsWith('retry')){
        const box=find('#startReceipt');
        await box.getByRole('button',{name:'다시 확인',exact:true}).click();
        assert.match(await box.innerText(),/신청 접수 완료/);
        assert.equal(await find('#startHistory').getAttribute('href'),'mypage.html#sec-apps');
        assert.ok(await find('#startBack').isVisible());
        assert.equal(await find('#startOptions form').count(),scenario==='retryOne'?1:0);
        if(scenario==='retry')assert.ok(await find('#startEmpty').isVisible());
        if(scenario==='retryError')assert.match(await box.innerText(),/다시 확인/);
        const scheduleEvents=await page.evaluate(()=>events.filter(e=>e.p_kind==='challenge_schedule'));
        assert.equal(scheduleEvents[0].p_stage,'open');
        if(scenario!=='retryError')assert.equal(scheduleEvents.at(-1).p_stage,'ok');
        assert.ok(scheduleEvents.every(e=>e.p_scope===pid.slice(5)));
        await screenshot();
        await find('#startBack').click();
        assert.ok(await find('#cards').isVisible());
      }else if(['anonymous','missing','missingLecture'].includes(scenario)){
        const box=find('#paymentReview');
        await box.getByRole('button',{name:'다시 확인',exact:true}).waitFor();
        assert.match(await box.innerText(),/다시 결제하지 마세요/);
        assert.equal(await box.locator('a').count(),2);
        assert.ok(await find('#tossBtn').isHidden());
        assert.equal(await page.evaluate(()=>logCalls.length),0);
        const orders=await page.evaluate(()=>window.orders);
        if(scenario==='anonymous'){
          assert.equal(orders.length,0);
          await page.reload();
          await find('#paymentReview button').waitFor();
          assert.ok(await find('#tossBtn').isHidden());
          assert.equal(await page.evaluate(()=>events.length),0);
        }
        else {
          assert.deepEqual(orders,[{member_id:'00000000-0000-4000-8000-000000000101',payment_id:pid}]);
          await screenshot();
          await page.evaluate(()=>{window.finalOrder={payment_status:'paid'}});
          await box.locator('button').click();
          await box.getByText(/결제와 신청 접수가 확인됐어요/).waitFor();
          assert.deepEqual(await page.evaluate(()=>events.filter(e=>e.p_kind==='payment_return').map(e=>e.p_stage)),['open','ok']);
        }
      }else if(scenario==='badPhone'){
        await find('#appConsent').check();
        await find('#tossBtn').click();
        assert.ok(await find('#errPhone').isVisible());
        assert.ok(await find('#appPhone').isVisible());
        assert.match(await find('#errPhone').innerText(),/11자리/);
        await screenshot();
        await find('#appPhone').fill('01000000000');
        await find('#tossBtn').click();
        await page.waitForFunction(()=>logCalls.length===1);
        assert.equal(await page.evaluate(()=>logCalls[0].amount),33000);
        assert.deepEqual(await page.evaluate(()=>selectedIds()),['voice']);
      }else if(scenario==='already'){
        assert.equal(await find('.card[data-id=voice] [data-status]').innerText(),'신청완료');
        assert.equal(await find('.card[data-id=voice] [data-role=select]').getAttribute('aria-disabled'),'true');
      }else if(scenario==='rollover'){
        const head=find('.card[data-id=answer] [data-role=select]');
        assert.equal(await head.getAttribute('aria-disabled'),'true');
        await page.clock.setFixedTime(new Date('2026-12-22T00:01:00+09:00'));
        await page.evaluate(()=>document.dispatchEvent(new Event('visibilitychange')));
        await page.waitForFunction(()=>roundRequests===2 && window._challengeStatuses?.answer==='open');
        await head.press('Enter');
        assert.equal(await head.getAttribute('aria-pressed'),'true');
        await head.click();
        assert.equal(await head.getAttribute('aria-pressed'),'false');
      }else if(scenario==='guest'){
        for(const [code,count] of [['spinning',0],['culture',1],['expression',2]]){
          await find('.card[data-id='+code+'] [data-role=select]').click();
          const data=await page.evaluate(()=>({
            ids:selectedIds(),sum:document.querySelector('#feeTotal').textContent,
            urls:[...document.querySelectorAll('a.js-login-ret, .nav-my, .mm-account a')].map(a=>new URL(a.href).searchParams.get('returnTo'))
          }));
          assert.equal(data.ids.length,count);
          assert.equal(data.sum.replace(/\D/g,''),String(count*33000));
          assert.ok(data.urls.length>=4);
          assert.deepEqual([...new Set(data.urls)],['apply.html'+(count?'?c='+data.ids.join(','):'')]);
        }
        for(const field of ['appName','appPhone']){
          await find('label[for='+field+']').click();
          assert.equal(await page.evaluate(()=>document.activeElement.id),field);
        }
        assert.ok(await page.getByRole('textbox',{name:'전화번호'}).isVisible());
        assert.match(await find('#applyForm').innerText(),/결제할 금액/);
      }
      if(!['retry','retryOne','retryError','badPhone','missing','missingLecture'].includes(scenario))await screenshot();
      for(const width of [375,768,1280]){
        await page.setViewportSize({width,height:812});
        assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),scenario+' 가로 넘침');
      }
      assert.deepEqual(errors,[],scenario);
      console.log('PASS',scenario);
      await ctx.close();
    }
  }finally{await browser.close()}
}
run().catch(e=>{console.error(e);process.exitCode=1});
