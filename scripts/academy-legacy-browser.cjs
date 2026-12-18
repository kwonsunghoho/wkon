// 가상 계정과 메모리 DB만 사용한다. 외부 요청은 모두 차단한다.
const {chromium}=require('playwright'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
(async()=>{
 const {bookFixture}=await import('./academy-log-db.mjs');
 const browser=await chromium.launch({channel:'msedge'});
 try{
 for(const width of [375,1280,768]){
  const f=await bookFixture();
  const {ac,op,student,people}=f,base='http://127.0.0.1:5821/',errors=[];
  const p=await browser.newPage({viewport:{width,height:width===375?812:900},timezoneId:'Asia/Seoul'});
  try{
   p.setDefaultTimeout(5200);
   let notes={},role=4,failOnce=false;
   await p.clock.setFixedTime(new Date('2027-05-06T15:00:00+09:00'));
   p.on('pageerror',e=>errors.push(e.message));
   p.on('dialog',d=>d.accept());
   await p.exposeFunction('localCall',async (name,a)=>{
    try{
     if(failOnce&&a?.p_action==='log_write'){failOnce=false;return {error:{message:'offline'}};}
     if(a?.p_action==='bootstrap')return {data:{learning:true,legacy:true,teacher:false,enrollments:[],courses:[],timetables:{}}};
     if(a?.p_action==='learn_home')return {data:{courses:[]}};
     if(a?.p_action==='legacy_read')return {data:{file:'UEsDBBQAAAAIAI2Zkl3RcmiBxgEAAAUEAAARAAAAd29yZC9kb2N1bWVudC54bWydU8tO41AM/RWLBRoWEA3LTqf/wmtHS1WKCrvCBFSSIIIgNDC5VSrKOyNdSioSKfxQ7PwDvikUwRQh2DiSY/uec3xcbBQWVxbWykuVOqyXlyurhcbvibVaRWUnSsVGYX5lcUN9qyrUVKiXftJZQvIKpoGMXnaUUOzC5Fy5+gvwPiQRcjb/sxngxWNmREVNdalYy2P1/UDSffoj0HSBp+Ghh/JubE99fjn/DNsW/hvzgmZMs/bSMKatfwsYRNQ5J6EDujb6D5njpn0LyPSoc5Adt+g4pNOjGaDdJDvwqG2T7kHmeIDSoY7N+YBLcv56pCo/hqCNCHxAYyTi12gMKQBuijS26LIJqTwh0QReQxpJ7HpAOxZeBHieAHk+V2TOlxBrowW8UU+E2G+xI4BaLrW3lYbZziCfbdi41STfZpX2Ac0eCYsLn+HhlouXFgkX8OaaRQXSe+Q7SvlIfmqZH2nyD3g3pN/xU8qQOYup7/gGt2NGlm/z5vpVJDzs8U5ZIDRbkEbhyCQJM8WuYD33cF9PJXOJr5DTXYtJflfI2eerSqUglsqIMQjpr80u09V75gDvm59fUluSMYB84WI8kOFFa6+HX3oCUEsDBBQAAAAIAI2Zkl2C2RzVEgAAABAAAAAcAAAAd29yZC9fcmVscy9kb2N1bWVudC54bWwucmVsc7MJSs1JLMnMzyvOyCwo1rcDAFBLAQIUABQAAAAIAI2Zkl3RcmiBxgEAAAUEAAARAAAAAAAAAAAAAACAAQAAAAB3b3JkL2RvY3VtZW50LnhtbFBLAQIUABQAAAAIAI2Zkl2C2RzVEgAAABAAAAAcAAAAAAAAAAAAAACAAfUBAAB3b3JkL19yZWxzL2RvY3VtZW50LnhtbC5yZWxzUEsFBgAAAAACAAIAiQAAAEECAAAAAA==',editable:true,notes,source:'test'}};
     if(a?.p_action==='legacy_write'){notes[a.p.anchor]={revision:1,value:a.p.value};return {data:{revision:1}}}
     if(name==='monc_hub_api')return {data:{plan:false,items:[]}};
     if(!['academy_api','operations_api'].includes(name))return {data:[]};
     return {data:await (name==='academy_api'?ac:op)(role===4?student:people[role],a.p_action,a.p)};
    }catch(e){errors.push(a.p_action+' '+e.message);return {error:{message:e.message}}}
   });
   await p.route('**/*',async r=>{
    const url=new URL(r.request().url()),file=url.pathname.slice(1);
    if(!url.href.startsWith(base)||file.includes('..'))return r.abort();
    // 마이페이지의 수업 카드와 실제 조회 코드를 분리해 비관련 결제·외부 호출은 실행하지 않는다.
    if(file==='mypage.html'){
     const html=fs.readFileSync(file,'utf8');
     const styles=html.match(/<style[^>]*>[\s\S]*?<\/style>/g).join('');
     const top=html.slice(html.indexOf('<main class="v2">'),html.indexOf('<section id="study-today"')).replace('style="display:none;"','');
     const card=html.slice(html.indexOf('<div class="v2-card" id="academyEntry"'),html.indexOf('<div class="v2-card" id="operationsEntry"'));
     const rpc=html.slice(html.indexOf("MONC.sb.rpc('academy_api', { p_action: 'bootstrap'"),html.indexOf('// 직원 입구만 확인'));
     return r.fulfill({contentType:'text/html',body:'<!doctype html><html lang="ko"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><link rel="stylesheet" href="tokens.css">'+styles+top+card+'<div id="operationsEntry" hidden></div><script src="supabase-config.js"></script><script>'+rpc+'</script></div></main></html>'});
    }
    if(file==='supabase-config.js')return r.fulfill({contentType:'text/javascript',body:`const session={user:{id:"${role===4?student:people[role]}"}};window.MONC={requireSession:async()=>session,getSession:async()=>session,requireConsent:async()=>true,getMyProfile:async()=>({name:'검수 담당자',role:'admin'}),sb:{rpc:window.localCall,auth:{onAuthStateChange(){}}}};`});
    if(!/^(monc-hub\.(js|css)|operations-nav\.(js|css)|academy(-desk|-term|-regular|-learning|-legacy|-log|-guide)?\.(html|js|css)|admin-ui\.(css|js)|media-storage.js|nav\.(js|css)|tokens.css|inapp.js|images\/[\w./-]+|fonts\/[\w./-]+)$/.test(file)||!fs.existsSync(file))return r.abort();
    await r.fulfill({path:path.resolve(file)});
   });
   const root='#acBook ',open=async()=>{
    await p.click('[data-book="'+f.eid+'"]');await p.waitForSelector(root+'.bk-banner');
   };
   const go=async i=>{
    await p.click((width===375?'.bk-controls':'#bkNav')+' [data-bk-to="'+i+'"]');
    await p.waitForSelector((width===375?'.bk-controls':'#bkNav')+' [data-bk-to="'+i+'"][aria-current]');
   };
   const shot=async key=>{
    await p.evaluate(async()=>{await document.fonts.ready;document.querySelector('#acBook').scrollTop=0;});
    const issue=await p.evaluate(()=>[...document.querySelectorAll('#acBook :is(button,textarea,.bk-banner,.bk-read)')].filter(x=>x.offsetWidth&&(x.getBoundingClientRect().right>innerWidth+1||x.getBoundingClientRect().left<0||x.scrollWidth>x.clientWidth+1)).map(x=>x.outerHTML.slice(0,50)));
    assert.deepEqual(issue,[],key+' '+issue);
    if(process.env.MONC_CLASS_SHOTS)await p.screenshot({path:path.join(process.env.MONC_CLASS_SHOTS,'log-'+key+width+'.png')});
   };
   const entry=async(key,selector)=>{
    await p.waitForSelector(selector);
    await p.evaluate(async()=>{await document.fonts.ready;window.scrollTo(0,0)});
    assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),key);
    if(process.env.MONC_CLASS_SHOTS)await p.screenshot({path:path.join(process.env.MONC_CLASS_SHOTS,'log-'+key+width+'.png')});
   };
   await f.at('2027-01-02 15:00');
   await p.clock.setFixedTime(new Date('2027-01-02T15:00:00+09:00'));
   await p.goto(base+'mypage.html');await entry('mypage','#myBookLink');assert.match(await p.innerText('#myBookLink'),/승준로그북/);

   await p.click('#myBookLink');await p.waitForSelector('#legacyBook .lg-unit');
   await p.locator('.lg-table .lg-add').last().click();
   await p.fill('#legacyBook textarea','다음 수업까지 문장마다 쉬는 지점을 표시해서 읽어 봐야겠다.');
   await p.waitForSelector('.lg-status:text("저장됨")');await p.click('.lg-close');
   await p.click('#lrLegacy');await p.waitForSelector('#legacyBook textarea');
   assert.match(await p.inputValue('#legacyBook textarea'),/다음 수업/);
   await p.evaluate(()=>document.fonts.ready);
   await p.screenshot({path:path.join(process.env.MONC_CLASS_SHOTS,'legacy'+width+'.png')});console.log(width,errors)
   await p.selectOption('.lg-bar select','1');await p.selectOption('.lg-bar select','0');
   assert.match(await p.innerText('.lg-table >> nth=0'),/첫 문장을/);
   await p.click('.lg-close');
  }catch(e){console.log(errors,p.url(),(await p.locator('body').innerText()).slice(0,350));throw e}finally{await p.close();await f.db.close()}
 }
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
