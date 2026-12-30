// 홈 권한과 바로가기 동작을 네트워크 없이 확인한다.
import {chromium} from 'playwright-core';
import {existsSync} from 'node:fs';
import {resolve} from 'node:path';
import assert from 'node:assert/strict';
const browser=await chromium.launch({executablePath:process.env.WONDER_CHROME || 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'});
const root=process.env.WL_REPO||process.cwd(), origin='https://monc.example.invalid/';
const touch=process.env.WL_TOUCH==='1';
const page=await browser.newPage({viewport:{width:375,height:812},locale:'ko-KR',isMobile:touch,hasTouch:touch});
page.setDefaultTimeout(5000);
const errors=[];
page.on('pageerror',e=>{ console.error(role, new URL(page.url()).pathname, e.message); errors.push(e.message); });
let role='teacher';
try{
await page.route('**/*',route=>{
  const url=new URL(route.request().url()),p=url.pathname.slice(1);
  if(url.origin+'/'!==origin)return route.abort();
  if(p==='supabase-config.js')return route.fulfill({contentType:'text/javascript',body:`
   window.actor='${role}';window.checks=[];window.listeners=[];
   const session=()=>window.actor==='guest'?null:{user:{id:actor}};
   function query() {
     const q={then:(a,b)=>Promise.resolve({data:[]}).then(a,b),maybeSingle:async()=>({data:null}),single:async()=>({data:null})};
     for(const k of ['select','limit','in','eq','order','filter','neq','not','gt','gte'])q[k]=()=>q;
     return q;
   }
   window.MONC={getSession:async()=>session(),getMyProfile:async()=>({role:['teacher','admin'].includes(actor)?'admin':'member'}),
    requireSession:async()=>session(),requireConsent:async()=>true,loadConfig:async()=>({}),
    sb:{from:query,auth:{onAuthStateChange:f=>{listeners.push(f);return {data:{subscription:{unsubscribe(){}}}}}},
      rpc:async(name,args)=>{
        if(name==='wonder_catalog') return {data:[{slug:'wonder-1',name:'원더몬크 1기',phase:'open',open:true,policy:{course:'wondermonc'}}]};
        if(name==='wonder_api') return {data:{mine:[]}};
        if(name==='wonder_log'){
          checks.push(args.act);
          if(args.act==='list') return {data:[]};
          if(actor==='error') return {data:true,error:{message:'연결 실패'}};
          if(actor==='delayed') {await new Promise(r=>setTimeout(r,500));return {data:true};}
          return {data:actor==='teacher'||actor==='additional'};
        }
        return {data:{items:[]}};
      }}};
  `});
  const path=resolve(existsSync(p)?'.':root,p);
  return existsSync(path)?route.fulfill({path}):route.abort();
});
const link=page.locator('#wonderLogHome a');
const open=async()=>{
  await page.goto(origin+'index.html');
  await page.evaluate(()=>document.fonts.ready);
  await page.waitForTimeout(500);
};
for(role of ['guest','student','admin','error','additional','teacher']){
  await open();
  const allowed=['teacher','additional'].includes(role);
  assert.equal(await link.isVisible(),allowed,role);
  assert.equal(await page.locator('.recruit-panel #wonderLogHome a').count(),allowed?1:0);
  assert.equal(await page.locator('.recruit-panel .recruit-link').isVisible(),!allowed);
  assert.equal(await page.locator('.recruit-panel .wonder-home-mine').isVisible(),true);
  assert.equal(await page.evaluate(()=>checks.includes('list')),false);
  if(role==='guest') assert.equal(await page.evaluate(()=>checks.length),0);
  console.log(role,allowed);
}
for(const width of [320,375,768,1280]){
  await page.setViewportSize({width,height:812});
  await page.waitForTimeout(100);
  const layout=await link.evaluate(a=>{const box=a.getBoundingClientRect();return {width:innerWidth,overflow:document.documentElement.scrollWidth-innerWidth,clip:a.scrollWidth>a.clientWidth,font:getComputedStyle(a).fontFamily,underNav:box.top>=document.querySelector('#navbar').getBoundingClientRect().bottom-1};});
  console.log(layout);
  assert(!layout.overflow && !layout.clip && layout.underNav);
  // MONC Home은 홈에서 사용하는 프리텐다드 서브셋이다.
  assert(/MONC Home|Pretendard/.test(layout.font));
  assert(await link.evaluate(async a=>{
    const style=getComputedStyle(a);
    const faces=await document.fonts.load(style.fontWeight+' 16px '+style.fontFamily,'원더로그');
    return faces.some(f=>f.status==='loaded' && /MONC Home|Pretendard/.test(f.family));
  }));
  await page.screenshot({path:'teacher-home-'+width+'.png'});
}
if (touch) {
  await page.setViewportSize({width:375,height:812});
  await link.tap();
} else await link.click();
await page.getByText('담당 학생 원더로그',{exact:true}).waitFor();
await page.getByText(/아직 배정된 학생/).waitFor();
await page.waitForTimeout(500);
await page.getByText('← 홈').click();
await link.waitFor();
await page.waitForTimeout(500);
await page.evaluate(()=>{window.actor='admin';window.dispatchEvent(new Event('focus'))});
await link.waitFor({state:'hidden'});
assert.equal(await page.locator('.recruit-panel .recruit-link').isVisible(),true);
await page.evaluate(()=>{window.actor='additional';window.dispatchEvent(new Event('focus'))});
await link.waitFor();
await page.evaluate(()=>{window.actor='guest';listeners.forEach(cb=>cb('SIGNED_OUT',null))});
await link.waitFor({state:'hidden'});
role='delayed';await page.goto(origin+'index.html');
await page.waitForFunction(()=>checks.includes('teacher_home'));
await page.evaluate(()=>{window.actor='guest';listeners.forEach(cb=>cb('SIGNED_OUT',null))});
await page.waitForTimeout(600);
assert.equal(await link.isVisible(),false);
assert.deepEqual(errors,[]);
console.log('PASS · 권한 변경, 로그아웃, 지연 응답과 빈 명단');
}finally{await browser.close()}
