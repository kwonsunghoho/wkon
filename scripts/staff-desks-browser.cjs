// 가상 계정과 메모리 DB만 사용한다. 외부 요청은 모두 차단한다.
const {chromium}=require(process.argv[2]||'playwright'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
(async()=>{
 const {bookFixture,installClassRoster,installBookMemos}=await import('./academy-log-db.mjs');
 const browser=await chromium.launch({channel:'msedge'});
 try{
 for(const width of [375,1280,768]){
  const f=await bookFixture();await installClassRoster(f);
  await installBookMemos(f);
  await f.db.exec("create or replace function public.monc_is_student() returns boolean language sql as $$select auth.uid()='"+f.student+"'::uuid$$");
  const {ac,op,student,people}=f,base='http://127.0.0.1:5821/',errors=[];
  const p=await browser.newPage({viewport:{width,height:width===375?812:900},timezoneId:'Asia/Seoul'});
  try{
   p.setDefaultTimeout(5200);
   let role=0;
   await p.clock.setFixedTime(new Date('2027-05-06T15:00:00+09:00'));
   p.on('pageerror',e=>errors.push(e.stack||e.message));
   p.on('dialog',d=>d.accept());
   const {post,staff}=f;
   await f.db.exec(fs.readFileSync('supabase/migrations/20261222143000_monc_staff_desks.sql','utf8'));
   for(let i=0;i<4;i++)assert.equal((await op(i,'access')).management,i<2);
   const sales=(i,extra={})=>op(i,'work_sales_month',{day:'2027-05-01',...extra});
   const uid=()=>require('node:crypto').randomUUID();
   const req=(i,a,p)=>op(i,a,{...p,request_id:uid()});
   await assert.rejects(sales(student),/staff_required|forbidden/);
   await assert.rejects(req(2,'work_sale',{}),/forbidden/);
   await assert.rejects(req(2,'work_refund',{}),/forbidden/);
   await assert.rejects(post(2,'refund',{}),/forbidden/);
   assert.equal((await ac(3,'term_board',{})).terms.length,0);
   assert.ok((await ac(0,'bootstrap',{scope:'desk'})).courses.length>(await ac(2,'bootstrap',{scope:'desk'})).courses.length);
   await req(0,'work_save',{type:'task',title:'자료 정리',body:'면접',assignees:[staff[2]],due_date:'2027-05-09',due_time:'17:00'});
   const work=async i=>(await op(i,'work_list',{start:'2027-05-01',end:'2027-05-31',query:'자료 정리'})).items;
   const task=(await work(2))[0];
   assert.ok(task);assert.ok((await work(1)).some(x=>x.id===task.id));
   assert.ok(!(await work(3)).some(x=>x.id===task.id));
   await assert.rejects(op(3,'work_detail',{id:task.id}),/not_found/);
   const {id}=await post(3,'inquiry',{channel:'kakao',code:'K-500'});
   await post(3,'final',{id,revision:0,method:'card',months:6});
   const payer=uid();
   await f.run("insert into public.members(id,name,role,agreed_at) values($1,'김하린','member',now())",payer);
   await post(2,'assign',{id,revision:1,course_id:f.course_id,member_id:payer});
   const tx={id,revision:2,amount:1650000,receipt:'TEST-0523',paid_on:'2027-05-05'};
   await assert.rejects(post(3,'paid',tx),/forbidden/);
   const prior=(await sales(3)).net;
   await post(2,'paid',tx);
   assert.equal((await sales(3)).net,prior+tx.amount);
   assert.equal((await sales(2)).net,0);
   assert.ok(!(await post(2,'board',{filter:'all'})).cases.some(x=>x.id===id));
   await post(1,'refund',{id,revision:3,sale_version:0,amount:50000});
   assert.equal((await sales(3)).net,prior+1600000);
   for(const [i,months,amount,day] of [[0,6,1600000,2],[1,12,2800000,3],[2,6,1650000,4],[2,12,2800000,5],[3,6,1650000,6]]){
    await f.run("insert into operations_private.sales(receipt,counselor,months,sold_on,amount,author_id) values($1,$2,$3,$4,$5,$6)",'MOCK-'+uid().slice(0,8).toUpperCase(),staff[i],months,'2027-05-0'+day,amount,staff[1]);
   }
   const personal=await sales(2,{staff_id:staff[1],team:true,counselor:staff[0]});
   assert.equal(personal.net,4450000);assert.equal(personal.registrations,2);assert.deepEqual(personal.people,[]);
   assert.ok(!/receipt|counselor|author_id|TEST-0523/.test(JSON.stringify(personal)));
   assert.equal((await sales(0)).people.length,4);assert.equal((await sales(1)).net,12100000);
   assert.deepEqual((await op(2,'work_report',{span:'month',day:'2027-05-01'})).sales,[]);
   console.log(width,'본인 귀속·결제 대행·환불·직원 분리 검사 통과');
   const pending=(await post(3,'inquiry',{channel:'kakao',code:'K-501'})).id;
   await post(3,'final',{id:pending,revision:0,method:'card',months:12});
   const next=uid();
   await f.run("insert into public.members(id,name,role,agreed_at) values($1,'윤다현','member',now())",next);
   await post(2,'assign',{id:pending,revision:1,course_id:f.course_id,member_id:next});
   await p.exposeFunction('localCall',async (name,a)=>{
    try{
     if(name==='operations_api'&&a.p_action==='schedule_list'){
      const data=await op(role,'schedule_list',a.p);
      data.items=[['14:00','스피치와 보이스','수업'],['17:30','정규반 등록 상담','상담'],['19:00','주간 수업 회의','회의']].map(([start_time,title,category],i)=>({id:String(i),date:'2027-05-06',series_id:i?null:f.course_id,start_time,title,category,staff_ids:i===0?[f.staff[2],f.staff[3]]:i===1?[f.staff[1]]:[]}));
      return {data};
     }
     if(name==='operations_api'&&a.p_action==='work_list'){
      const data=await op(role,'work_list',a.p);
      data.items=(role>0?['보이스 과제 피드백','다음 수업 교안 준비']:['정규반 면접 자료 업데이트','인스타그램 모집 공지 확인']).map((title,i)=>({title,id:String(i),status:'doing',author_id:f.staff[0],visibility:'team',assignee_id:f.staff[role],due_date:'2027-05-06',due_time:i?'20:00':'18:00',type:'task',confirmed_at:'2027-05-06'}));
      return {data};
     }
     if(name==='academy_api'&&a.p_action==='term_board'){
      const data=await ac(role,'term_board',a.p);
      data.terms.forEach(t=>{if(t.course_id===f.course_id)t.book_linked=true});
      return {data};
     }
     if(name==='monc_hub_api')return {data:{plan:false,items:[]}};
     if(!['academy_api','operations_api'].includes(name))return {data:[]};
     return {data:await (name==='academy_api'?ac:op)(role===4?student:people[role],a.p_action,a.p)};
    }catch(e){errors.push(a.p_action+' '+e.message);return {error:{message:e.message}}}
   });
   await p.route('**/*',async r=>{
    const url=new URL(r.request().url()),file=url.pathname.slice(1);
    if(!url.href.startsWith(base)||file.includes('..'))return r.abort();
    // 실제 인증 코드와 외부 요청은 불러오지 않는다.
    if(file==='supabase-config.js')return r.fulfill({contentType:'text/javascript',body:`const session={user:{id:"${role===4?student:people[role]}"}};window.MONC={requireAdmin:async()=>({name:'검수 담당자',role:'admin'}),requireSession:async()=>session,getSession:async()=>session,requireConsent:async()=>true,getMyProfile:async()=>({name:'검수 담당자',role:'admin'}),sb:{rpc:window.localCall,auth:{onAuthStateChange(){}}}};`});
    if(!/^(admin\.html|(?:sojae-common|lecture-common|phone-check|review-rich|community-admin|community-study-delete|refund-details|round-gate|online-course-refunds|online-course-admin|challenge-curriculum-admin|challenge-mission-admin|scroll-keep|ba-audio)\.js|monc-hub\.(js|css)|operations(-header|-nav|-utils|-slots|-team|-center|-calendar)?\.(html|js|css)|academy(-desk|-term|-regular|-learning|-log|-guide)?\.(html|js|css)|admin-(?:ui|short|members)\.(css|js)|wonder-submission.js|media-storage.js|nav\.(js|css)|tokens.css|inapp.js|images\/[\w./-]+|fonts\/[\w./-]+)$/.test(file)||!fs.existsSync(file))return r.abort();
    await r.fulfill({path:path.resolve(file)});
   });
   const layout=[];
   const shot=async key=>{
    await p.waitForTimeout(480);
    await p.evaluate(async()=>{await document.fonts.ready;window.scrollTo({top:0,behavior:'instant'})});
    if(width===375){
     for(const size of [320,360,390,600,768,820,1024,1280,1440,375]){
      await p.setViewportSize({width:size,height:size<600?812:900});
      const bad=await p.evaluate(async()=>{
       await document.fonts.load('16px MoncDesk');
       await document.fonts.ready;
       const problems=[];
       if(![...document.fonts].some(f=>f.family==='MoncDesk'&&f.status==='loaded'))problems.push('글꼴');
       if(document.documentElement.scrollWidth>innerWidth+1)problems.push('본문 폭');
       const controls='#staffNav a,#main button,#main input,#main select,#main textarea,#main .sale-head a,#main .sale-net dd,#main .sale-net strong,#main .sales-list strong,#main .ops-tabs button,.ac-desk button,.ac-desk select,.ac-desk input';
       for(const x of document.querySelectorAll(controls)){
        const r=x.getBoundingClientRect();
        if(!r.width||!r.height||r.width<4||x.closest('dialog:not([open])'))continue;
        if(r.left < -1 || r.right>innerWidth+1 || (x.clientWidth>0&&x.scrollWidth>x.clientWidth+2&&!x.matches('input,select,textarea'))||x.scrollHeight>x.clientHeight+3&&!x.matches('input,select,textarea')){
         problems.push((x.id||x.textContent.trim().slice(0,15))+' '+[r.left,r.right,x.clientWidth,x.scrollWidth,x.clientHeight,x.scrollHeight].map(Math.round).join('/'));
        }
       }
       for(const group of document.querySelectorAll('#staffNav nav,.sale-net dl,.day-top,.sale-head,.job-switch,.ct-actions,#ctTools,.ops-tabs,.rs-buttons')){
        const rects=[...group.children].map(x=>x.getBoundingClientRect()).filter(r=>r.width>0);
        if(rects.some((a,i)=>rects.slice(i+1).some(b=>Math.min(a.right,b.right)>Math.max(a.left,b.left)+1&&Math.min(a.bottom,b.bottom)>Math.max(a.top,b.top)+1)))problems.push(group.className+' 겹침');
       }
       return problems;
      });
      if(bad.length)layout.push([key,size,bad]);
     }
    }
    assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'가로 넘침 '+key);
    if(process.env.MONC_CLASS_SHOTS)await p.screenshot({path:path.join(process.env.MONC_CLASS_SHOTS,key+width+'.png')});
   };
   const show=async selector=>p.waitForSelector(selector,{timeout:8500});
   await ac(0,'set_staff',{course_id:f.course_id,member_id:people[3],enabled:true});
   role=3;
   await p.goto(base+'admin.html');await p.waitForURL('**/operations.html#calendar');await show('#calHome .grid');
   assert.equal(await p.locator('#deskNav').count(),0);
   for(const [idx,key] of [[0,'office'],[2,'staff'],[3,'teacher']]){
    role=idx;
    await p.goto(base+'operations.html?sample='+idx+'#today');await show('#opAddWork');
    if(idx===0)await p.waitForSelector('#deskNav',{state:'attached'});
    await p.waitForSelector('.day-grid');
    await p.evaluate(()=>document.fonts.ready);
    assert.equal(await p.locator('#deskNav').count(),idx===0?1:0);
    await shot(key+'-today');
    await p.click('#staffNav [data-cal=all]');const bucket=idx<2?'office':'home';
    await p.click('#calResults [aria-controls="results-'+bucket+'"]');await p.click('#calResults a[href$="#sales"]');await show('.sale-net');
    await show('#group-'+bucket+'[aria-current=page]');
    if(idx===2){
     assert.equal(await p.locator('.sale-net strong').textContent(),'4,450,000원');
     assert.match(await p.innerText('.sale-head'),/결제 등록/);
     assert.doesNotMatch(await p.innerText('#opsContent'),/윤서진|정다온|한지우|학원 전체|상담자별/);
    }
    if(idx===3)assert.doesNotMatch(await p.innerText('.sale-head'),/결제 등록/);
    if(idx===0)assert.match(await p.innerText('#opsContent'),/12,100,000원/);
    await shot(key+'-sales');
    await p.click('#salePrev');await p.waitForFunction(()=>document.querySelector('.sale-head h2')?.textContent.includes('4월'));
    await p.click('#saleNext');await p.waitForFunction(()=>document.querySelector('.sale-head h2')?.textContent.includes('5월'));
    if(idx===2){
     await p.click('.sale-head a');await show('#ctBody .ct-head, #ctBody [data-term=inquiry]');
     assert.equal(await p.locator('#ctTools').isVisible(),false);await show('[data-term=paid]');await shot('staff-intake');
     await p.click('[data-term=paid]');await show('#ctForm [name=amount]');await shot('staff-paid');
    }
    if(idx===3){await p.click('#group-classes');await p.click('#staffPanel a[href$="#term"]');await show('#ctPick');await show('#staffNav.staff-bar');await shot(key+'-class');continue;}
    await p.goto(base+'operations.html#work');await show('#opSearch');
    assert.equal(await p.locator('[data-scope=all]').count(),idx===0?1:0);await shot(key+'-work');
    await p.click('#group-classes');await p.click('#staffPanel a[href$="#term"]');await show('#ctPick');await show('#staffNav a');
    await show('#staffNav [data-cal=classes][aria-current=page]');
    await shot(key+'-class');
    if(idx===0){
     await p.click('#group-home');await p.click('#staffPanel a[href$="#intake"]');await show('#ctSearch');await show('#staffNav [data-cal=home][aria-current=page]');
     await shot('office-intake');await p.goBack();await show('#staffNav [data-cal=classes][aria-current=page]');
    }
   }
   await p.goto(base+'academy-desk.html#intake');await show('#ctSearch');
   assert.equal(await p.locator('[data-term=paid]').count(),0);
   await post(1,'refund',{id,revision:4,sale_version:1,amount:1600000});
   assert.equal((await sales(3)).net,1650000);
   assert.equal((await sales(3)).registrations,1);
   if(layout.length){
    if(process.env.MONC_CLASS_SHOTS)fs.writeFileSync(path.join(process.env.MONC_CLASS_SHOTS,'layout.json'),JSON.stringify(layout));
    console.log(layout.slice(0,4));throw new Error('배치 오류 '+layout.length);
   }
   assert.deepEqual(errors,[]);console.log(width,'관리자·일반 연구원·결제 담당자 화면 통과');
  }catch(e){console.log(errors,(await p.locator('body').innerText()).slice(-285));throw e;}finally{await p.close();await f.db.close()}
 }
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
