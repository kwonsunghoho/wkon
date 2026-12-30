// 운영 통신을 차단하고 관리자 화면의 회원 탭을 검증한다.
// node scripts/admin-members-tests.cjs [playwright 모듈 경로] [브라우저 채널] [화면 저장 폴더]
'use strict';
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {chromium}=require(process.argv[2]||'playwright');
const tag=process.argv[4],root=path.resolve(__dirname,'..');
const read=f=>fs.readFileSync(path.join(root,f),'utf8');
const base='http://127.0.0.1:5531';
const fx=read('scripts/online-course-admin-fixture.js').split(" document.addEventListener('DOMContentLoaded'")[0]+'})();';
function seed(schedule=true,extra){
window.calls=[];MONC.requireSession=MONC.getSession;MONC.getProfile=MONC.getMyProfile;
MONC.applicationProgramKeys=()=>[];MONC.isLiveApplication=a=>true;
const date=new Date().toISOString();
const old=MONC.sb.from;
const d={member_tags:[],member_notes:[]};
const names='김서연 이지우 박하은 최유진 정민서 윤지민 장유나 한지율 강서현 조아린 박유림 임가은 한예슬 오유나'.split(' ');
const when=i=>new Date(Date.now()-i*790000).toISOString();
d.members=Array.from({length:126},(_,i)=>({id:'x'+i,name:names[i%names.length],phone:'0100000'+(4827+i),email:'member'+(i+1)+'@example.org',agreed_at:date,role:i===17?'admin':'member',verified_at:i===4?null:date,cohort_id:i%7===1||i%7===2?null:'c'+i%2,archived_at:i===125?date:null,created_at:when(i)}));
d.cohorts=[{id:'c0',name:'보신각 12기'},{id:'c1',name:'댄특완 6기'}];
d.academy_students=[0,1,2,3,4,125].map(i=>({name:names[i%14],phone_norm:d.members[i].phone,status:i===1?'pending':'approved',valid_until:i===2?'2000-01-01':'2099-01-01',created_at:when(i)}));
d.applications=d.members.filter((m,i)=>i<6||i%7===1).map((m,i)=>({id:'a'+i,member_id:i===5?null:m.id,phone:m.phone,name:m.name,challenges:[{challenge:'expression',round:'4'}],created_at:m.created_at,total_price:i===3?0:79000,paid:i===0,payment_status:['paid','pending','refunded','free','pending','paid'][i]||'pending'}));
d.applications[0].challenges.push({challenge:'voice',round:11},{challenge:'culture',round:5});
d.applications[0].challenge_starts={voice:{selected:{round:11}},culture:{selected:{round:5}}};
d.applications.push({id:'history',member_id:'x0',payment_status:'free',challenges:[{challenge:'voice',round:13}],wonder_included:true,created_at:date},
 {id:'prior',member_id:'x0',payment_status:'free',challenges:[{challenge:'voice',round:10}],created_at:when(52)},
 {id:'wait',member_id:'x17',payment_status:'free',challenges:[{challenge:'culture',round:5}],challenge_starts:{culture:{}}},
 {id:'cancel',member_id:'x18',payment_status:'cancelled',challenges:[{challenge:'voice',round:11}]},
 {id:'future',member_id:'x19',payment_status:'free',challenges:[{challenge:'voice',round:12}]});
d.credit_ledger=d.members.map((m,i)=>({member_id:m.id,delta:i%4*8+3,reason:i===6?'purchase':'admin_grant',created_at:m.created_at}));
d.lab_purchases=[{user_id:'x7',amount:4900},{user_id:'x8',amount:0}];
d.challenge_submissions=d.members.filter((m,i)=>i%3===0).map(m=>({member_id:m.id,challenge:'voice',round:11,created_at:m.created_at}));
d.answers=d.members.flatMap((m,i)=>Array.from({length:i%4},()=>({member_id:m.id,updated_at:m.created_at})));
d.member_segments=[{id:'s1',name:'미입금 확인',rule:{all:[{k:'unpaid',op:'eq',v:true}]}}];
window.__onlineOrders=Array.from({length:22},(_,i)=>({payment_id:'o'+i,member_id:'x'+(i===21?9:10),state:i===21?'paid':'pending',amount:59000,title:'시범 강의',created_at:date}));
d.program_enrollments=[{member_id:'x11',source:'purchase'},{member_id:'x12',source:'admin'}];
d.applications.push(...[{member_id:'x13',pay_method:'test',payment_status:'paid',total_price:3000},{member_id:'x14',payment_status:'failed',total_price:4000},{member_id:'x15',payment_status:'partial_refunded',total_price:8000},{member_id:'x16',payment_status:'paid',total_price:0}].map((a,i)=>({...a,id:'other'+i,created_at:when(13+i),challenges:[]})));

extra?.(d);
MONC.sb.from=k=>{
 if(!d[k])return old(k);
 let rows=d[k],patch,remove;
 const q=new Proxy({}, {get(_,key){
   if(key==='eq'||key==='is')return (col,v)=>{rows=rows.filter(r=>r[col]===v);return q};
   if(key==='in')return (col,vs)=>{rows=rows.filter(r=>vs.includes(r[col]));return q};
   if(key==='insert')return row=>{rows=[{id:'new-'+k,...row,created_at:date}];d[k].push(...rows);return q};
   if(key==='delete')return ()=>{remove=true;return q};
   if(key==='upsert')return list=>{d[k].push(...list);return q};
   if(key==='update')return obj=>{patch=obj;return q};
   if(key==='then')return resolve=>{
     if(patch&&k==='applications'&&window.__bankTest) {
       const err=window.__bankTest(patch,rows);
       if(err){resolve({data:null,error:err});return;}
     }
     if(remove)d[k]=d[k].filter(r=>!rows.includes(r));if(patch)rows.forEach(r=>Object.assign(r,patch));
     resolve({data:(k==='applications'&&window.__bankTest)||window.__accessTest?structuredClone(rows):rows,error:null,count:rows.length});
   };
   return ()=>q;
 }});
 return q;
};
const shift=n=>new Date(Date.now()+n*86400000+9*3600000).toISOString().slice(0,10);
const enroll=(ids,start,end)=>ids.map(id=>({id:'x'+id,start,end}));
const short={courses:[{id:'expression-advanced',title:'영합각 심화'}],
 rounds:[{id:'r1',challenge:'voice',round:13,start:'2027-01-04'},
 {id:'r2',challenge:'expression',round:7,start:'2027-01-18',reserved:true},
 {id:'r3',challenge:'culture',round:6,start:'2026-12-28'}],
 offers:[
 {id:'w',name:'원더몬크',cohort:'1기',revision:1,linked:true,originalStart:'2027-01-05',originalEnd:'2027-02-22',available:['r1','r2'],rounds:['r1','r2'],courses:['expression-advanced'],people:enroll([0,3,4,17,20,22],'2027-01-05','2027-02-22')},
 {id:'c2',name:'영상면접 집중반',cohort:'2기',revision:1,start:shift(-2),end:shift(11),rounds:[],courses:['expression-advanced'],people:enroll([0,2,5,9,10,12,13,14],shift(-2),shift(11))},
 {id:'c1',name:'영상면접 집중반',cohort:'1기',revision:1,start:shift(-29),end:shift(-16),rounds:[],courses:['expression-advanced'],people:enroll([7,9,12,15,19],shift(-29),shift(-16))}
 ]};
window.testShort=short;
MONC.sb.rpc=async(k,b={})=>{
window.calls.push([k,b.p_action||b.action]);
let data=[];
if(k==='operations_api')data={allowed:true,work:true,management:true,register:true,plan_class:true,teacher:true,intake:true,revenue:true,targets:3};
if(k==='admin_activity_series')data=Array.from({length:90},(_,i)=>({day:new Date(Date.now()+(i-89)*86400000).toISOString().slice(0,10),materials:i%8,applications:i%4,moderation:i%7,signups:i%5}));
if(k==='wonder_catalog')data=[{slug:'wonder-1',name:'원더몬크 1기',phase:'closed',open:false},{slug:'next-2',name:'면접 실전반',phase:'open',open:true}];
if(k.includes('community'))data={ok:true,items:[],proofs:7,reports:12,posts:3246,assessed:265,studies:24};
const prog={id:'w1',slug:'wonder-1',name:'원더몬크 1기',policy:{course:'wondermonc'},phase:'closed'};
if(k==='admin_challenge_progress')data={
 rounds:[['voice',11],['voice',10],['expression',4],['culture',5],['voice',12],['voice',13]].map(([challenge,round])=>({challenge,round,start:round>=12?'2099-01-01':'2020-01-01',end:round===10?'2021-01-01':'2099-02-01',opened:true})),
 answers:[{member_id:'x3',challenge:'expression',round:4,n:1}],blocked:[],partial:[],passes:[{member_id:'x0',start:'2027-01-05',end:'2027-02-22'}]};
if(k==='admin_student_expiry'){
 const spec=window.__periods||{};
 const entries={};
 for(const m of d.members){
  const s=d.academy_students.find(r=>r.phone_norm===m.phone);
  if(m.archived_at||!m.verified_at||!s?.valid_until||s.status!=='approved')continue;
  entries[m.id]={phone:m.phone,until:s.valid_until,linked:s.member_id,created:s.created_at,end:null,state:'unknown',courses:spec[m.id]?.courses??(spec[m.id]?.end?1:0),manual_at:null,...spec[m.id]};
 }
 if(b.p_action==='list')return {data:entries,error:null};
 if(['set_end','set_term','clear_end'].includes(b.p_action)){
  const {rows,end}=b.p_expected, ids=Object.keys(rows);
  if(ids.some(id=>JSON.stringify(entries[id])!==JSON.stringify(rows[id])))return {error:{message:'selection_changed'}};
  const today=new Date(Date.now()+9*3600000).toISOString().slice(0,10);
  for(const id of ids){
   const old=entries[id];
   d.academy_students.find(s=>s.phone_norm===old.phone).valid_until=end||old.restore;
   spec[id]={courses:0,end,start:b.p_expected.start,months:b.p_expected.months,state:!end?'unknown':end<today?'ended':'known',manual_at:end?new Date().toISOString():null,restore:end?(old.restore||old.until):null};
  }
  return {data:{changed:ids.length},error:null};
 }
 const ids=Object.keys(b.p_expected);
 if(ids.some(id=>JSON.stringify(entries[id])!==JSON.stringify(b.p_expected[id])))return {error:{message:'selection_changed'}};
 for(const id of ids)d.academy_students.find(s=>s.phone_norm===entries[id].phone).valid_until=null;
 return {data:{changed:ids.length},error:null};
}
if(k==='admin_student_completions' && window.__cardTest)return window.__cardTest(b);
if(k==='admin_student_completions' && window.__accessTest && b.p_action==='list') {
 data={can_write:true,entries:{[d.members[0].phone]:{id:'x0',state:'manual',revision:1}}};
}
if(k==='is_admin')data=true;
if(k==='short_programs'){
 if(b.p_action==='save'){
   const input=b.p_data;
   const o={...input,id:input.id||'saved',revision:(input.revision||0)+1,people:input.members.map(id=>({id,start:input.start,end:input.end}))};
   short.offers=[o,...short.offers.filter(r=>r.id!==o.id)];short.saved=o.id;
 }
 data=structuredClone(short);
}
if(k==='flight_api')data={eligible:12,rounds:[]};
if(k==='operations_api'){
if(b.p_action==='access')Object.assign(data,{staff_admin:schedule,courses:['원더몬크','정규반'],schedule});
else if(b.p_action==='bootstrap')data={allowed:true,management:true,plan_class:true,register:true,teacher:true,schedule:true,me:'m1',staff:[{id:'m1',name:'박선생'}]};
else data={items:[],days:[],staff:[]};
}
if(k==='academy_api'&&window.__schoolTest)return {data:window.__schoolTest(b.p_action,b.p),error:null};
if(k==='academy_api')data=b.p_action==='bootstrap'?{teacher:true,plan_class:true,register:true,courses:[],enrollments:[],staff:[]}:Object.assign([],{items:[]});
if(k==='wonder_api')data=b.p_action==='home'?{admin:true,desks:[prog],programs:[prog]}:b.p_action==='desk'?{program:prog,rows:[],groups:[],staff:[],judges:[],applications:[],teachers:[]}:[];
return {data,error:null};
};
}
const errors=[];
// 기본 주소는 스케줄으로 이동하므로 운영 홈을 명시한 뒤 회원 메뉴로 들어간다.
async function open(b,w,site='admin.html?tab=today',schedule=true,extra){
const p=await b.newPage({viewport:{width:w,height:880},locale:'ko-KR',reducedMotion:'reduce'});
p.setDefaultTimeout(20000);p.on('pageerror',err=>{console.log('ERROR',w,err.stack?.slice(0,220));errors.push(err.message)});p.on('dialog',d=>d.dismiss());
await p.route('**/*',r=>{
let u=new URL(r.request().url()),f=decodeURIComponent(u.pathname.slice(1));
if(u.origin!==base||f.includes('..')||f.includes('supabase-config')||r.request().method()!=='GET')return r.abort();
if(f.endsWith('.html')&&fs.existsSync(path.join(root,f))){
const src=read(f).replace(/<script\b[^>]*src="(?:https:[^"]+|supabase-config\.js[^"]*|pay-methods\.js[^"]*)"[^>]*><\/script>/g,'');
return r.fulfill({contentType:'text/html',body:src.replace('<head>',()=>'<head><script>'+fx+';('+seed.toString()+')('+JSON.stringify(schedule)+','+(extra?.toString()||'null')+')</script>')})
}
if(fs.existsSync(path.join(root,f))&&fs.statSync(path.join(root,f)).isFile())return r.fulfill({path:path.join(root,f)});return r.abort();
});
await p.goto(base+'/'+site);
await p.locator('.tabbtn[data-tab="members"]').first().waitFor({state:'attached'});
await p.evaluate(()=>document.fonts.ready);return p;
}
async function favorites(b,w){
 const p=await open(b,w);
 try{
  p.setDefaultTimeout(5000);
  const top=p.locator('#staffNav .staff-member'),show=p.locator('#staffNav [data-cal=favorites]');
  const box=p.locator('#staffMenu'),list=box.locator('.fav-list');
  const pin=name=>p.locator('#staffPanel [aria-label="'+name+' 즐겨찾기"]');
  const snap=async name=>{if(tag)await p.screenshot({path:tag+'/'+w+'-favorites-'+name+'.png'})};
  await show.waitFor();
  const key=await p.evaluate(async()=>'monc:staff:shortcut:'+(await MONC.getSession()).user.id);
  await p.evaluate(k=>localStorage.setItem(k,'members/enrolled'),key);
  await p.reload();await show.waitFor();
  assert.equal(await top.innerText(),'재학생 통합 관리');
  await p.click('#group-members');
  for(const name of ['결제 이력','단기 수강생'])await pin(name).click();
  assert.equal(await p.locator('#staffPanel [data-pin][aria-pressed=true]').count(),2);
  await snap('panel');
  await show.click();
  assert.equal(await list.locator('a').count(),3);
  await box.locator('[data-fav=add]').click();
  await box.locator('#staffFavorites input').fill('오늘업무');
  await list.locator('[data-fav=star]').click();
  await box.locator('[data-fav=edit]').click();
  assert.equal(await list.locator('a').count(),4);
  await snap('list');
  await box.locator('[data-fav=edit]').click();
  await list.locator('[aria-label="결제 이력 위로"]').click();
  await list.locator('[aria-label="단기 수강생 즐겨찾기"]').click();
  assert.equal(await top.innerText(),'결제 이력');
  await snap('edit');
  await p.keyboard.press('Escape');
  await p.reload();await show.waitFor();
  assert.equal(await top.innerText(),'결제 이력');
  await show.click();
  assert.deepEqual(await list.locator('a').evaluateAll(nodes=>nodes.map(a=>a.dataset.route||a.getAttribute('href'))),['members/paid','members/enrolled','operations.html#today']);
  await list.locator('[data-route="members/enrolled"]').click();
  await p.waitForSelector('#layout [data-school=all][aria-pressed=true]');
  await top.click();await p.waitForSelector('#layout [data-scope=paid][aria-pressed=true]');
  await p.click('#staffNav [data-cal=all]');await p.fill('#calSearch','영상 업로드');
  await p.waitForSelector('#calResults a[data-route="rounds/upload"]');await p.keyboard.press('Escape');
  await p.evaluate(k=>localStorage.setItem(k,JSON.stringify(['bad-route','members/paid','members/paid','homevideos','homebanners'])),key);
  await p.reload();await show.waitFor();await show.click();
  assert.equal(await list.locator('a').count(),2);
  assert.equal(await list.locator('[data-route=homebanners]').count(),1);
  await box.locator('[data-fav=edit]').click();
  await list.locator('[data-fav=star]').first().click();
  await list.locator('[data-fav=star]').first().click();
  assert.equal(await top.innerText(),'전체 회원');
  assert.equal(await show.innerText(),'');
  await p.keyboard.press('Escape');
  const restricted=await open(b,w,'admin.html?tab=today',false);
  try{
   await restricted.waitForSelector('#staffNav [data-cal=favorites]');
   await restricted.evaluate(k=>localStorage.setItem(k,JSON.stringify(['#calendar','members/paid','#schedule'])),key);
   await restricted.reload();
   await restricted.click('#staffNav [data-cal=favorites]');
   assert.equal(await restricted.locator('#staffFavorites a').count(),1);
   assert.equal(await restricted.locator('#staffFavorites a').getAttribute('data-route'),'members/paid');
   await restricted.click('#staffMenu [data-fav=add]');
   assert.equal(await restricted.locator('#staffFavorites .fav-row').filter({hasText:/스케줄|주간표/}).count(),0);
  }finally{await restricted.close()}
  assert.deepEqual(errors,[]);
  console.log(w,'기존 고정값·복수 등록·검색·순서·저장·이동·중복 제거·전체 해제 통과');
 }finally{await p.close()}
}
async function officeOnly(b,w){
 const p=await open(b,w,'admin.html?tab=today',false);
 await p.waitForSelector('body.authed #group-office[aria-current=page]');
 assert.deepEqual(await p.locator('#staffNav nav [data-cal]').allTextContents(),['업무','프로그램','재학생 관리','회원 관리','운영','사이트']);
 await p.click('#group-office');
 assert.deepEqual(await p.locator('#staffPanel a:visible').allTextContents(),['운영 홈','매출 관리','인재 채용']);
 if(tag)await p.screenshot({path:tag+'/'+w+'-office-only.png'});
 await p.click('#staffNav [data-cal=all]');
 assert.equal(await p.locator('#calResults a[href*="#calendar"],#calResults a[href*="#schedule"]').count(),0);
 await p.click('#staffMenu [data-tool=find]');await p.fill('#opsSearch input','일정');
 assert.equal(await p.locator('#opsSearch [data-route=ops],#opsSearch a[href*="#calendar"],#opsSearch a[href*="#schedule"]').count(),0);
 await p.keyboard.press('Escape');
 await p.click('#staffNav .staff-member');await p.waitForSelector('#panel-members.active');
 await p.click('#group-office');await p.click('#staffPanel a[data-route=today]');
 await p.waitForSelector('#panel-today.active');await p.waitForSelector('#group-office[aria-current=page]');
 await p.close();console.log(w,'일정 없는 운영 관리자 통과');
}
// 메뉴와 실제 도착 화면, 뒤로가기의 선택 표시가 일치해야 한다.
async function movedMenus(b,w){
 const p=await open(b,w);
 try{
  p.setDefaultTimeout(7000);
  await p.setViewportSize({width:w,height:w===375?812:900});
  await p.waitForSelector('body.authed #group-office');
  async function visit(group,fold,route){
   await p.click('#group-'+group);
   const item=p.locator('#staffPanel [data-route="'+route+'"]');
   if(!await item.isVisible())await p.click('#staffPanel [data-fold="'+fold+'"]');
   if(fold){
    const distinct=await item.evaluate(a=>{
     const toggle=a.closest('.staff-fold').querySelector('[data-fold]');
     return toggle.getAttribute('aria-expanded')==='true'&&toggle.getAttribute('aria-controls')===a.closest('.staff-fold>div').id&&
      Number(getComputedStyle(toggle).fontWeight)>Number(getComputedStyle(a).fontWeight)&&
      toggle.querySelector('svg').getBoundingClientRect().width>0&&a.nextElementSibling.matches('[data-pin]');
    });
    assert(distinct,w+'px '+route+' 묶음 제목·펼침 표시와 바로가기 구분');
   }
   await item.click();
   await p.waitForSelector('#panel-'+route.split('/')[0]+'.active');
   await p.waitForSelector('#group-'+group+'[aria-current=page]');
   assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),route+' 화면 넘침');
  }
  await visit('office','결제 관리','apps');
  await visit('office','결제 관리','apps/unpaid');
  await p.waitForFunction(()=>document.querySelector('#afUnpaid').checked);
  await visit('office','결제 관리','creditpay');
  await visit('programs','챌린지 · 강의','waitlist');
  assert(await p.isVisible('[data-section=rounds] [data-tab=waitlist]'));
  await visit('manage','홈페이지','homebanners');
  await p.click('#opsSections [data-tab=homevideos]');
  await p.waitForSelector('#panel-homevideos.active');
  await p.waitForSelector('#group-manage[aria-current=page]');
  await p.goBack();await p.waitForSelector('#panel-homebanners.active');
  await p.goBack();await p.waitForSelector('#panel-waitlist.active');
  await p.waitForSelector('#group-programs[aria-current=page]');
  await visit('members','관리 도구','members/board');
  await p.waitForSelector('#layout [data-view=board][aria-pressed=true]');
  assert.equal(await p.locator('#layout [data-view=board] span').textContent(),'회원 처리 현황');
  console.log(w,'결제·미입금·충전·오픈 알림·홈 편집 전환·뒤로가기·회원 처리 현황 통과');
 }finally{await p.close()}
}
// 제목과 본문이 서로 다른 폭으로 좌측에 붙거나, 넓은 명단에서 복귀한 뒤 폭이 남지 않아야 한다.
async function deskWidths(b){
 const p=await open(b,2533,'admin.html?tab=rounds');
 try{
  await p.waitForSelector('body.staff-layout #panel-rounds.active');
  for(const width of [2533,1280,768,375,320]){
   await p.setViewportSize({width,height:900});
   const box=async s=>p.locator(s).first().boundingBox();
   const check=async s=>{
    const rect=await box(s);
    assert(rect && Math.abs(rect.x*2+rect.width-width)<2, width+'px 가운데 정렬 '+s);
    return rect;
   };
   const form=await check('#roundForm'), heading=await box('#opsSections h1:visible');
   assert.equal(form.x,heading.x);
   assert.equal(form.x,(await box('#opsSections .tabs:visible')).x);
   assert.equal((await check('#main')).width,Math.min(1152,width));
   const dates=await Promise.all(['#rfStart','#rfEnd','#rfProgram'].map(box));
   assert.equal(new Set(dates.map(r=>r.y)).size,width<600?3:1);
   assert(dates.every(r=>r.width>=170 && r.x+r.width<=form.x+form.width));
   assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  }
  await p.setViewportSize({width:2533,height:900});
  await p.click('#staffNav .staff-member');await p.waitForSelector('#panel-members.active');
  assert.equal((await p.locator('#main').boundingBox()).width,1680);
  await p.goBack();await p.waitForSelector('#panel-rounds.active');
  assert.equal((await p.locator('#main').boundingBox()).width,1152);
 }finally{await p.close()}
}
const selectScope=p=>async s=>{
 if(s==='students'){await p.click('#group-classes');await p.click('#staffPanel [data-route="members/enrolled"]');return;}
 if(await p.isVisible('#schoolHead')){await p.click('#group-members');await p.click('#staffPanel [data-route="members/all"]');}
 await p.click('[data-scope='+s+']');
};
async function run(b,w){
const p=await open(b,w);p.setDefaultTimeout(5000);
const ids=()=>p.evaluate(()=>[...visibleIds].sort());
const view=v=>p.click('[data-view='+v+']');
const scope=selectScope(p);
await p.waitForSelector('body.authed #staffNav .staff-member');
assert.equal(await p.locator('#tabs aside:visible,#tabs .dock:visible,#tabs .phone:visible').count(),0);
assert.deepEqual(await p.locator('#staffNav nav [data-cal]').allTextContents(),['일정·업무','프로그램','재학생 관리','회원 관리','운영','사이트']);
const menu=()=>p.click('#staffNav [data-cal=all]');
if(w===375||w===1280){
 assert.equal(await p.locator('[data-section=rounds] [data-tab=questions]').count(),0);
 await p.click('#group-manage');await p.click('#staffPanel [data-fold="학습 도구"]');
 await p.click('#staffPanel [data-route=questions]');await p.waitForSelector('#panel-questions.active');
 await p.waitForSelector('#group-manage[aria-current=page]');
 assert.deepEqual(await p.locator('[data-section=questions] .tabbtn').allTextContents(),['소재 문제','첨삭 표현 사전']);
 await p.goBack();await p.waitForSelector('#panel-today.active');
 await menu();await p.click('#staffMenu [data-tool=guide]');await p.click('#opsSearch .close');
 await menu();await p.click('#staffMenu [data-tool=find]');await p.fill('#opsSearch input','재학생 승인');
 assert(await p.isVisible('#opsSearch [data-route="members/students"]'));await p.keyboard.press('Escape');
 await menu();await p.fill('#calSearch','전체 회원');await p.click('#calResults [data-route="members/all"]');
 await p.waitForSelector('#panel-members.active');await p.goBack();await p.waitForSelector('#panel-today.active');
}
await p.click('#staffNav .staff-member');
await p.waitForFunction(()=>roster.finished&&tierReady());
assert(await p.isVisible('#staffNav .staff-member.selected'));
const snap=async name=>{
await p.evaluate(()=>scrollTo({top:0,behavior:'instant'}));
if(tag)await p.screenshot({path:tag+'/'+w+'-'+name+'.png'});
const r=await p.evaluate(()=>{const table=document.querySelector('#mlist'), row=document.querySelector('.minfo'),d=document.querySelector('#mrDrawer');const list=[...document.querySelectorAll(d.open?'#mrDrawer *':'#layout>.side *')].filter(e=>e.offsetWidth&&e.scrollWidth>e.clientWidth+2&&e.clientWidth&&getComputedStyle(e).overflowX==='visible'&&!e.matches('input,select')&&!e.closest('details:not([open])'));return [document.documentElement.scrollWidth-innerWidth,table.clientWidth,row?.clientWidth,list.slice(0,5).map(e=>e.tagName+'.'+(e.id||e.className)+':'+(e.scrollWidth-e.clientWidth))]});
assert.equal(r[0],0);assert.deepEqual(r[3],[],w+" "+name+" 넘침");
};
assert.equal(await p.locator('.mitem').count(),100);
await snap('A');
if(w===375||w===1280){
 const jump=async focus=>{
  await p.click(focus==='enrolled'?'#group-classes':'#group-members');
  const target=p.locator('#staffPanel [data-route="members/'+focus+'"]');
  if(!await target.isVisible())await p.click('#staffPanel [data-fold="관리 도구"]');
  await target.click();
 };
 for(const [focus,target] of [['enrolled','students'],['paid','paid'],['short','short']]){
  await jump(focus);await p.waitForSelector(target==='students'?'#schoolHead':'#layout [data-scope='+target+'][aria-pressed=true]');
 }
 await jump('board');await p.waitForSelector('#layout [data-view=board][aria-pressed=true]');
 await p.goBack();await p.waitForSelector('#layout [data-view=table][aria-pressed=true]');
 await jump('programs');await p.waitForSelector('#spDialog[open]');await p.keyboard.press('Escape');
 await p.waitForSelector('#spDialog',{state:'hidden'});
 await p.click('#group-members');
 assert(await p.isVisible('#staffPanel [data-route="members/programs"]'));
 await p.click('#staffPanel [data-fold="회원 조회"]');
 const pin='#staffPanel button[aria-label="결제 이력 즐겨찾기"]';
 await p.click(pin);await p.click('#staffNav .staff-member');
 await p.waitForSelector('#layout [data-scope=paid][aria-pressed=true]');
 await p.click('#group-members');await p.click(pin);await p.click('#staffPanel [data-route="members/all"]');
 await p.waitForSelector('#layout [data-scope=all][aria-pressed=true]');
}
await p.evaluate(()=>{mrPending.textContent='대기 123';mrArchive.textContent='1,234'});
assert(await p.locator('.mr-options button').evaluateAll(nodes=>nodes.every(b=>b.scrollWidth<=b.clientWidth+1)),w+' 관리 버튼 숫자 넘침');
await p.evaluate(()=>renderMemberList());
assert(!await p.isVisible('#mrRound'));
assert.equal(await p.locator('.mr-options button:visible').count(),4);
assert(await p.locator('.mr-options button, #mrFilters').evaluateAll(elements=>elements.every(b=>{
 const r=b.getBoundingClientRect(),s=getComputedStyle(b);
 return r.height>=44 && b.scrollWidth<=b.clientWidth+1 && s.boxShadow!=='none' && parseFloat(s.borderTopWidth)>0;
})));
await p.click('[data-fold=mrDistFold]');await p.waitForSelector('#mDistRows .dist-row');await snap('stats');
await p.click('[data-fold=mrCohortFold]');await p.waitForSelector('#mrDistFold',{state:'hidden'});
assert(await p.isVisible('#cohortName'));await snap('groups');await p.click('[data-fold=mrCohortFold]');
await scope('archive');await snap('archive');await scope('all');
await p.click('#mrFilters');await snap('filters');await p.selectOption('#mrRound','voice:11');
assert.equal(await p.innerText('#mSegOn'),'1');
await p.click('#mrFilters');assert(await p.isVisible('#mrRoundClear'));
assert.deepEqual(await ids(),['x0']);await snap('filtered-round');
await p.click('#mrRoundClear');assert.equal((await ids()).length,125);
assert(!await p.isVisible('#mSegOn'));
await p.click('#mrFilters');await p.selectOption('#mrRound','voice:11');await p.click('#mSegClear');
assert.equal(await p.inputValue('#mrRound'),'');assert.equal((await ids()).length,125);
await p.click('#mrFilters');
await scope('short');assert.equal((await ids()).length,16);await snap('short');
await p.selectOption('#spProgram','영상면접 집중반');
assert.equal((await ids()).length,11);
await p.selectOption('#spPhase','수강 종료');assert.equal((await ids()).length,5);
await p.selectOption('#spBatch','c2');assert.deepEqual(await ids(),[]);
await p.selectOption('#spPhase','수강 중');assert.equal((await ids()).length,8);
await snap('filtered');
await view('board');assert.equal((await ids()).length,8);await snap('short-board');await view('table');
await p.selectOption('#spProgram','원더몬크');await p.selectOption('#spPhase','');await p.selectOption('#spBatch','w');
assert.equal((await ids()).length,6);
await p.click('#spManage');
assert(await p.isChecked('#spAuto'));assert(await p.isDisabled('#spStart'));assert(!await p.isVisible('#spPeople'));
const dialogShot=async name=>{
 const dims=await p.evaluate(()=>[spDialog.scrollWidth-spDialog.clientWidth,spBody.scrollWidth-spBody.clientWidth,
  spDialog.getBoundingClientRect().right-innerWidth,spNext.getBoundingClientRect().bottom-innerHeight]);
 assert(dims.every(x=>x<=1),name+' dialog overflow '+dims);
 if(tag)await p.screenshot({path:tag+'/'+w+'-'+name+'.png'});
};
await dialogShot('automatic');
await p.uncheck('#spAuto');assert(await p.isEnabled('#spEnd'));await p.click('#spBack');await dialogShot('programs');
await p.click('#spNext');await p.fill('#spName','면접 실전 캠프');await p.fill('#spLabel','1기');
await p.fill('#spStart','2027-02-01');await p.fill('#spEnd','2027-01-31');
await p.click('#spNext');assert(await p.isVisible('#spForm'));assert(!(await p.locator('#spEnd').evaluate(el=>el.validity.valid)));
await p.fill('#spEnd','2027-02-14');
assert.equal(await p.innerText('#spDays'),'14일');
await p.check('#spCourses input');await p.selectOption('#spAdd','r1');await p.selectOption('#spAdd','r3');
assert.equal(await p.locator('#spPicked button').count(),2);
assert.equal(await p.locator('#spAdd option[value=r2]').count(),0);
await p.check('#spRows input[value=x6]');await p.fill('#spQuery','member9@example.org');
await p.check('#spRows input[value=x8]');await p.fill('#spQuery','');await p.click('#spOnly');assert.equal(await p.locator('#spRows input').count(),2);
await p.evaluate(()=>spBody.scrollTop=0);await dialogShot('settings');
await p.click('#spNext');assert.match(await p.innerText('#spReview'),/2명 추가/);await dialogShot('review');
await p.click('#spBack');await p.click('#spNext');await p.click('#spNext');
await p.waitForSelector('#spDialog',{state:'hidden'});assert.deepEqual(await ids(),['x6','x8']);
await p.click('#spManage');await p.click('#spPicked [data-remove=r1]');await p.uncheck('#spRows input[value=x6]');await p.click('#spNext');
assert.match(await p.innerText('#spReview'),/1명 제외/);await p.click('#spNext');
await p.waitForSelector('#spDialog',{state:'hidden'});assert.deepEqual(await ids(),['x8']);await p.click('#mrReset');

await p.fill('#search','no-match-4827');assert.deepEqual(await ids(),[]);
await p.fill('#search','member1@example.org');assert.deepEqual(await ids(),['x0']);
await p.fill('#search','010-0000-4827');assert.deepEqual(await ids(),['x0']);
await p.fill('#search','');
await p.check('#selAll');assert.equal(await p.evaluate(()=>selected.size),125);
await view('board');assert.equal(await p.evaluate(()=>selected.size),125);
await p.uncheck('#selAll');
await snap('C');
const lane=async i=>p.locator('#mrLane'+i+' .minfo').evaluateAll(nodes=>nodes.map(n=>n.dataset.id).sort());
assert.deepEqual(await lane(1),['x17']);
assert.deepEqual(await lane(2),['x0','x5']);
assert.match(await p.innerText('#mrLane2 [data-id=x0]'),/영합각 4기/);
assert.match(await p.innerText('#mrLane2 [data-id=x0]'),/댄특완 5기/);
await p.click('#mrFilters');await p.selectOption('#mrRound','wonder');assert.deepEqual(await ids(),['x0']);
await p.selectOption('#mrRound','multi');assert.deepEqual(await ids(),['x0']);
await p.click('#mrLane2 .minfo');await p.waitForSelector('#mrHistory strong');
assert.equal(await p.locator('#mrHistory span').count(),5);
assert.match(await p.innerText('.app-card[data-app=history]'),/원더몬크 수강 포함/);
assert.equal(await p.locator('.app-card[data-app=history] button').count(),0);
await snap('history');await p.click('#mrClose');
await p.selectOption('#mrRound','voice:13');assert.deepEqual(await lane(3),['x0']);
await p.selectOption('#mrRound','voice:11');assert.deepEqual(await lane(3),['x0']);
await p.selectOption('#mrRound','voice:10');assert.deepEqual(await lane(3),['x0']);
await p.selectOption('#mrRound','voice:12');assert.deepEqual(await lane(3),['x19']);
await p.selectOption('#mrRound','wait');assert.deepEqual(await ids(),['x17']);
await p.selectOption('#mrRound','culture:5');assert.deepEqual(await ids(),['x0']);await p.click('#mrFilters');await snap('round');
if(w===375)assert.equal(await p.locator('.mr-lane:visible').count(),1);
await p.click('#mrReset');
assert.equal(await p.evaluate(()=>new Set(Array.from(document.querySelectorAll('.mitem'),e=>e.dataset.id)).size===document.querySelectorAll('.mitem').length),true);
await p.locator('[data-more]').first().click();
await p.locator('.mchk').first().check();
assert.equal(await p.evaluate(()=>selected.size),1);
await view('table');assert.equal(await p.locator('.mchk:checked').count(),1);
await p.click('#mMoreBtn');assert.equal(await p.locator('.mitem').count(),125);
await scope('students');assert.deepEqual(await ids(),['x0','x3']);await snap('students');
await scope('paid');assert.deepEqual(await ids(),['x0','x2','x5','x6','x7','x9','x11','x15'].sort());await snap('paid');
await p.fill('#search','4829');assert.deepEqual(await ids(),['x2']);
await view('board');assert.deepEqual(await ids(),['x2']);
await p.click('#mrReset');
await p.locator('#mrLane0 .minfo').first().click();
assert.equal(await p.getAttribute('#mrPeople [aria-current=true]','data-person'),await p.locator('#mrLane0 .minfo').first().getAttribute('data-id'));
await p.click('#mrNext');
assert.equal(await p.getAttribute('#mrPeople [aria-current=true]','data-person'),await p.locator('#mrLane0 .minfo').nth(1).getAttribute('data-id'));
await p.click('#mrClose');
await view('table');
await p.click('[data-fold=mSegFold]');await p.selectOption('#mSegCohort','c0');
assert.equal(await p.evaluate(()=>visibleIds.every(id=>members.find(m=>m.id===id).cohort_id==='c0')),true);
await p.click('#mrReset');
await p.selectOption('#mFilter','seg:s1');
assert.equal(await p.isChecked('#mSegUnpaid'),true);
await p.click('#mrFilters');await p.fill('#search','김');
assert(!await p.isVisible('#mrRound'));assert(await p.isVisible('#mSegOn'));
await p.click('#mrReset');
await scope('archive');assert.deepEqual(await ids(),['x125']);await p.check('#selAll');assert(await p.isVisible('#bulkUnarchive'));
await scope('all');assert.equal(await p.evaluate(()=>selected.size),0);
await scope('students');
await p.click('[data-fold=stuFold]');await p.waitForSelector('[data-stu-del]');await snap('approval');
assert(await p.evaluate(()=>stuList.clientHeight===stuList.scrollHeight && stuBody.clientWidth===stuBody.scrollWidth));
if(tag)await p.locator('#stuFold').screenshot({path:tag+'/'+w+'-approval-panel.png',style:'.ops .dock,.ops .phone{visibility:hidden!important}'});
await p.evaluate(()=>{
 window.savedStudents = _students.slice();
 _students.push(...members.slice(20,40).map(m=>({phone_norm:m.phone,name:m.name,status:'approved',valid_until:'2099-01-01'})));
 renderStudents();
});
assert.equal(await p.locator('.stu-row').count(),10);
await p.click('#stuMore');assert.equal(await p.locator('.stu-row').count(),20);
await p.fill('#stuSearch','no-match-4828');assert.equal(await p.locator('.stu-row').count(),0);
await p.fill('#stuSearch','4828');assert.equal(await p.locator('.stu-row').count(),1);
await p.fill('#stuSearch','');
await p.evaluate(()=>{_students=window.savedStudents;renderStudents()});
await p.click('[data-fold=stuFold]');await scope('all');
await p.click('.minfo[data-id=x0]');await p.waitForSelector('#fName',{state:'attached'});await snap('detail');
assert(!await p.locator('#detail').innerText().then(t=>t.includes('undefined')));
if(w<820){await p.click('#mrSwitch');await snap('rail')}
assert(await p.isVisible('#mrPeople'));
assert.equal(await p.getAttribute('#mrPeople [aria-current=true]','data-person'),'x0');
await p.evaluate(()=>{mrPeople.scrollTop=mrPeople.scrollHeight});
await p.waitForSelector('[data-person="x112"]');
await p.locator('[data-person="x112"]').scrollIntoViewIfNeeded();
const y=await p.locator('#mrPeople').evaluate(el=>el.scrollTop);
await p.click('[data-person="x112"]');
await p.waitForFunction(()=>currentId==='x112' && document.querySelector('#fPhone')?.value.endsWith('4939'));
assert(await p.isVisible('#detail'));
assert.equal(await p.getAttribute('#mrPeople [aria-current=true]','data-person'),'x112');
await p.evaluate(()=>{detail.scrollTop=320});
if(w<820) await p.click('#mrSwitch');
assert(Math.abs((await p.locator('#mrPeople').evaluate(el=>el.scrollTop))-y)<2);
await p.fill('#mrFind','no-match-4827');assert.equal(await p.locator('[data-person]').count(),0);
await p.fill('#mrFind','4827');assert.equal(await p.locator('[data-person]').count(),1);
await p.click('[data-person="x0"]');
await p.waitForFunction(()=>document.querySelector('#fName')?.value==='김서연');
assert.equal(await p.locator('#detail').evaluate(el=>el.scrollTop),0);
await p.click('#mrNext');await p.waitForFunction(()=>document.querySelector('#fName')?.value==='이지우');
await p.click('#mrPrev');await p.waitForFunction(()=>document.querySelector('#fName')?.value==='김서연');
await p.keyboard.press('Escape');assert(!await p.isVisible('#mrDrawer'));
await p.selectOption('#mrSort','name');await p.fill('#search','가짜회원');assert(await p.isDisabled('#selAll'));await p.click('#mrReset');

await scope('students');
await p.click('[data-fold=stuFold]');await p.click('[data-stu-ok]');
await p.waitForFunction(()=>document.querySelector('#mrStudents').textContent==='3');
await p.click('[data-fold=stuFold]');await scope('all');
await p.click('.minfo[data-id=x1]');await p.waitForSelector('#fName',{state:'attached'});
await p.click('#appsInDetail [data-appfield=paid]');
await p.waitForFunction(()=>document.querySelector('#mrPaid').textContent==='9');
await p.fill('#mtagNew','상담');await p.click('#mtagAdd');
await p.waitForSelector('[data-tagdel]');
await p.fill('#mmemoBody','상담 완료');await p.click('#mmemoSave');
await p.waitForSelector('[data-notedel]');
await p.evaluate(()=>{document.querySelector('#fName').value='수정 확인';document.querySelector('#saveProfile').click()});
await p.waitForFunction(()=>members.find(m=>m.id==='x1').name==='수정 확인');
await p.click('#mrClose');
await p.fill('#search','수정 확인');assert.deepEqual(await ids(),['x1']);
await p.click('#mrReset');
// 확인 창을 수락해도 위의 가상 표에만 반영된다.
p.removeAllListeners('dialog');
p.on('dialog', d=>d.accept());
await p.fill('#search','수정 확인');
await p.check('#selAll');
await p.selectOption('#bulkCohort','c0');
await p.click('#bulkAssign');
await p.waitForFunction(()=>members.find(m=>m.id==='x1').cohort_id==='c0');
await p.check('#selAll');await p.click('#bulkArchive');
await p.waitForFunction(()=>!!members.find(m=>m.id==='x1').archived_at);
await scope('archive');assert.deepEqual(await ids(),['x1','x125']);
await p.check('.mchk[data-id="x1"]');await p.click('#bulkUnarchive');
await p.waitForFunction(()=>!members.find(m=>m.id==='x1').archived_at);
await scope('all');
await p.fill('#search','4844');assert.deepEqual(await ids(),['x17']);
await p.check('#selAll');await p.click('#bulkArchive');
assert.equal(await p.evaluate(()=>members.find(m=>m.id==='x17').archived_at),null);
await p.click('#mrReset');
await p.evaluate(()=>{roster.studentError=true;_appLabTrunc=true;renderMemberList()});
await scope('paid');assert(await p.isVisible('#mrStatus'));assert(await p.isDisabled('#selAll'));
await scope('students');assert(await p.isDisabled('#selAll'));
assert.deepEqual(errors,[]);await p.close();console.log(w,'passed');
}
async function extended(b,w){
const p=await open(b,w);p.setDefaultTimeout(5000);
const scope=selectScope(p);
const ids=()=>p.evaluate(()=>[...visibleIds].sort());
await p.evaluate(()=>document.querySelector('.tabbtn[data-tab="members"]').click());
await p.waitForFunction(()=>roster.finished&&tierReady());
p.removeAllListeners('dialog');p.on('dialog',d=>d.accept());
await p.click('[data-fold=mSegFold]');
await p.check('#mSegNoSub');assert.equal((await ids()).length,83);
await p.click('#mSegSave');assert(await p.isDisabled('#mrSegmentApply'));
await p.fill('#mrSegmentName','취소 테스트');await p.click('#mrSegmentCancel');
assert.equal(await p.evaluate(()=>_segs.length),1);
await p.click('#mSegSave');await p.fill('#mrSegmentName','신규 조건');
assert(await p.evaluate(()=>mrSegment.scrollWidth===mrSegment.clientWidth));
if(tag)await p.screenshot({path:tag+'/'+w+'-segment.png'});
await p.click('#mrSegmentApply');await p.waitForFunction(()=>_mFilter==='seg:new-member_segments');
await p.check('#mSegFup');await p.waitForFunction(()=>_segs.some(x=>x.followup));
await p.selectOption('#mFilter','all');assert(!await p.isVisible('#mSegFup'));assert.equal((await ids()).length,125);
await p.selectOption('#mFilter','seg:new-member_segments');assert(await p.isChecked('#mSegFup'));
await p.uncheck('#mSegNoSub');assert(!await p.isVisible('#mSegFup'));
await p.selectOption('#mFilter','seg:new-member_segments');assert.equal((await ids()).length,83);
await p.selectOption('#mFilter','seg:del');assert(await p.isDisabled('#mrSegmentApply'));
await p.selectOption('#mrSegmentPick','new-member_segments');await p.click('#mrSegmentApply');await p.waitForFunction(()=>_segs.length===1);
assert.equal((await ids()).length,125);await p.click('#mrReset');console.log(w,'segments ok');
await p.click('[data-fold=mrCohortFold]');await p.fill('#cohortName','가상 3기');await p.click('#addCohortBtn');await p.waitForFunction(()=>cohorts.length===3);
await p.click('[data-fold=mrCohortFold]');
await scope('students');
await p.click('[data-fold=stuFold]');await p.fill('#stuPaste','가상 010-0000-4834');await p.fill('#stuUntil','2099-12-31');await p.click('#stuAdd');
await p.waitForFunction(()=>_students.length===7);
await p.click('[data-stu-del="01000004834"]');await p.waitForFunction(()=>_students.length===6);
await p.click('[data-stu-del="01000004828"]');await p.waitForFunction(()=>_students.length===5);
await p.click('[data-fold=stuFold]');await scope('all');console.log(w,'cohort, student add remove reject ok');
await p.click('.minfo[data-id=x1]');
await p.click('[data-appfield=free]');await p.waitForFunction(()=>_apps.some(a=>a.member_id==='x1'&&a.payment_status==='free'));
await p.click('[data-appfield=free]');await p.click('[data-appfield=paid]');await p.click('[data-appfield=refunded]');await p.waitForFunction(()=>_apps.some(a=>a.member_id==='x1'&&a.refunded));
await p.fill('#mtagNew','상담');await p.click('#mtagAdd');await p.click('[data-tagdel]');await p.waitForFunction(()=>!document.querySelector('[data-tagdel]'));
await p.fill('#mmemoBody','상담 확인');await p.click('#mmemoSave');await p.click('[data-notedel]');await p.waitForFunction(()=>!document.querySelector('[data-notedel]'));
await p.evaluate(()=>document.querySelector('#roleToggle').click());await p.waitForFunction(()=>members.find(m=>m.id==='x1').role==='admin');
await p.evaluate(()=>document.querySelector('#roleToggle').click());await p.waitForFunction(()=>members.find(m=>m.id==='x1').role==='member');
await p.click('#mrClose');console.log(w,'toggle, role, tag and memo ok');
await p.evaluate(()=>document.querySelector('.tabbtn[data-tab="credits"]').click());
await p.fill('#credSearch','member2@example.org');await p.check('#credHasOnly');
assert((await p.innerText('#credList')).includes('이지우'));
await p.click('#credLogFold summary');await p.check('#credLogFree');assert(await p.isVisible('#credLog'));
assert.deepEqual(errors,[]);await p.close();console.log(w,'credits ok')
}

(async()=>{
 if(tag)fs.mkdirSync(tag,{recursive:true});
 const b=await chromium.launch({headless:true,channel:process.argv[3]||undefined});
 try{
  if(process.env.MONC_SCHOOL_ONLY){
   const test=require('./student-workspace-tests.cjs');
   for(const w of [375,1280,768,320])await test(b,w,open,tag);
   assert.deepEqual(errors,[]);return;
  }
  if(process.env.MONC_CARD_ONLY){
   const test=require('./member-card-tests.cjs');
   for(const w of [375,1280,768,320])await test(b,w,open,tag);
   assert.deepEqual(errors,[]);return;
  }
  if(process.env.MONC_ACCESS_ONLY){
   const test=process.env.MONC_DATES_ONLY?require('./member-dates-tests.cjs'):require('./member-access-tests.cjs');
   for(const w of [375,1280,768,320])await test(b,w,open,tag);
   assert.deepEqual(errors,[]);return;
  }
  if(process.env.MONC_ROSTERS_ONLY){
   const test=require('./program-rosters-tests.cjs');
   for(const w of [375,1280,768,320])await test(b,w,open,tag);
   assert.deepEqual(errors,[]);return;
  }
  const widths=[375,768,1280,320,1024,1440];
  for(const w of [375,1280])await favorites(b,w);
  for(const w of [375,768,1280])await movedMenus(b,w);
  if(process.env.MONC_MENU_ONLY)return;
  await deskWidths(b);
  await Promise.all([375,1280].map(w=>officeOnly(b,w)));
  for(let i=0;i<widths.length;i+=3)await Promise.all(widths.slice(i,i+3).map(w=>run(b,w)));
  await Promise.all([1280,375].map(w=>extended(b,w)));
 }finally{await b.close()}
})();
