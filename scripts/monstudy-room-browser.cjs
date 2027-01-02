// 운영 회원 조회 없이 배포 화면과 로컬 화면의 입장 경로를 확인한다.
const {chromium}=require('playwright'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const published=process.argv.includes('--published');
const site=published?'https://monc.ai.kr':'http://localhost';
const id='00000000-0000-4000-8000-000000000111';
async function run(){
 const browser=await chromium.launch({channel:'msedge'}),issues=[];
 try{
  for(const width of [375,768,1280]){
   const p=await browser.newPage({viewport:{width,height:812}});
   p.setDefaultTimeout(4000);
   p.on('pageerror',e=>issues.push(e.message));
   await p.route('**/*',async r=>{
    const url=new URL(r.request().url()),file=url.pathname.slice(1);
    if(url.origin!==site||r.request().method()!=='GET')return r.abort();
    if(file==='desk.html')return r.fulfill({contentType:'text/html',body:'<body style="margin:0"><iframe class="ca-study-frame" style="width:100%;height:800px;border:0" src="admin-study.html?id='+id+'"></iframe>'});
    if(!/^(community\.html|admin-study\.html|[a-z0-9-]+\.(js|css))$/.test(file)||!fs.existsSync(file))return r.abort();
    if(file.endsWith('.js')&&!file.startsWith('community'))return r.fulfill({body:'',contentType:'text/javascript'});
    if(!published)return r.fulfill({path:path.resolve(file)});
    const response=await r.fetch({maxRedirects:0});
    if(!response.ok()||(await response.text()).replaceAll('\r','')!==fs.readFileSync(file,'utf8').replaceAll('\r','')){
      issues.push(file+' 배포 대기');return r.abort();
    }
    return r.fulfill({response});
   });
   await p.addInitScript(id=>{
    const admin=location.pathname==='/desk.html',joined=!admin&&!location.search.includes('outside');
    const five=location.search.includes('five');
    const s={id,monstudy_kind:'deck',study_category:'interview',title:'1월 몬스터디 · 만능답변 10개 설계반',owner_nickname:'운영자',
      description:'첫 수업 안내',mode:'offline',location:'몬크',schedule:'매주 화요일 · 20:00 ~ 22:00',members:five?5:6,capacity:10,status:'open',
      monthly:{manual_closed:five,decision:null,within_period:true,accepting:!five,closes_at:'2027-01-04T11:00Z',starts_at:'2027-01-05T11:00Z'}};
    window.MONC={getSession:async()=>({user:{id}}),getMyProfile:async()=>({role:admin?'admin':'member'}),requireConsent:async()=>true,
     sb:{rpc:async(fn,{p_action:a})=>{
      if(fn==='study_room_entries')return {data:!five&&(joined||admin)?[{room_id:id}]:[]};
      if(a==='study-state')return {data:{ok:true,item:s,joined,administrator:admin,can_manage:admin,members:[]}};
      if(a==='activity')return {data:{ok:true,studies:joined?[{...s,role:'member'}]:[],applications:[],bookmarks:[],comments:[],posts:[],proofs:[]}};
      if(a==='studies')return {data:{ok:true,items:[s],limit:20}};
      return {data:{ok:true,item:null,items:[]}};
     }}};
   },id);
   for(const view of ['studies','study','activity','desk','outside','five']){
    const desk=view==='desk';
    const missing=['outside','five'].includes(view);
    const query=missing?'study&'+view+'=1&id='+id:view==='study'?'study&id='+id:view;
    await p.goto(site+(desk?'/desk.html':'/community.html?view='+query));
    const frame=desk?p.frameLocator('iframe'):p;
    const link=frame.locator('a[href="study-room.html?id='+id+'"]');
    try{
     if(missing){
      await frame.locator('.cm-study-detail').waitFor();
      assert.equal(await link.count(),0);
      if(view==='five'){
       assert.match(await frame.locator('.cm-month-dates').innerText(),/6명부터/);
       assert(await frame.locator('[data-action=study-leave]').isVisible());
      }
      continue;
     }
     await link.waitFor();
     assert.match(await link.innerText(),/스터디룸/);
     if(view==='study')assert.match(await frame.locator('.cm-month-dates').innerText(),/개강 최소 6명/);
     if(desk)assert.equal(await link.getAttribute('target'),'_top');
     if(view==='study')assert(await frame.locator('[data-action=study-leave]').isVisible());
     assert(await link.evaluate(el=>el.getBoundingClientRect().right<=innerWidth&&document.documentElement.scrollWidth<=innerWidth));
     if(process.env.ROOM_SHOTS)await p.screenshot({path:path.join(process.env.ROOM_SHOTS,view+width+'.png'),fullPage:true});
    }catch(err){console.error(view,issues,(await frame.locator('body').innerText()).slice(-250));throw err;}
   }
   await p.close();console.log(width,'목록·상세·신청 취소 버튼·내 활동·관리자 창·비참여자 확인');
  }
  assert.deepEqual(issues,[]);
 }finally{await browser.close()}
}
run().catch(e=>{console.error(e.message);process.exitCode=1});
