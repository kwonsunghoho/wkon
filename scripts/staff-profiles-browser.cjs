// 가상 계정과 메모리 DB만 사용한다. 외부 요청은 모두 차단한다.
const {chromium}=require('playwright'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
(async()=>{
 const {bookFixture,installClassRoster,installBookMemos}=await import('./academy-log-db.mjs');
 const browser=await chromium.launch({channel:'msedge'});
 try{
 for(const width of [375,1280,768]){
  const f=await bookFixture();await installClassRoster(f);
  await installBookMemos(f);
  await f.db.exec("create or replace function public.monc_is_student() returns boolean language sql as $$select auth.uid()='"+f.student+"'::uuid$$");
  const {ac,op,student,people}=f,base='http://127.0.0.1:5823/',errors=[];
  const p=await browser.newPage({viewport:{width,height:width===375?812:900},timezoneId:'Asia/Seoul'});
  try{
   p.setDefaultTimeout(5200);
   let role=0;
   await p.clock.setFixedTime(new Date('2027-05-06T15:00:00+09:00'));
   p.on('pageerror',e=>errors.push(e.stack||e.message));
   p.on('dialog',d=>d.accept());

   await f.db.exec(fs.readFileSync('supabase/migrations/20261222143000_monc_staff_desks.sql','utf8'));
await f.db.exec("create table if not exists public.site_config(key text primary key, value jsonb); create schema if not exists storage;create table if not exists storage.objects(bucket_id text,name text);");
await f.db.exec(fs.readFileSync('supabase/migrations/20261222143100_monc_staff_profiles.sql','utf8').replaceAll("now()","public.class_now()"));
   const {staff}=f;
   await f.run("insert into monc_access.staff_profiles values($1,$2,'teacher',false,false,true)",staff[3],people[3]);
   assert.equal((await op(3,'access')).staff_admin,true);
   await f.db.exec(fs.readFileSync('supabase/migrations/20261222143200_monc_owner_staff_only.sql','utf8').replaceAll("now()","public.class_now()"));
   await f.db.exec(`alter table public.site_config enable row level security;
     grant select,insert,update,delete on public.site_config to authenticated;
     create policy read_config on public.site_config for select using(true);
     create policy full_config on public.site_config for all to authenticated using(public.is_admin()) with check(public.is_admin());`);
   const editHome=(i,key='home_banners')=>f.db.transaction(async tx=>{
    await tx.query("select set_config('request.jwt.claim.sub',$1,true)",[people[i]||i]);
    await tx.exec('set local role authenticated');
    return tx.query("insert into public.site_config(key,value) values($1,'{}') on conflict(key) do update set value=excluded.value returning key",[key]);
   });
   const list=async()=> (await op(0,'staff_profiles')).items;
   const get=async i=>(await list()).find(x=>x.id===staff[i]);
   const form=({name,member_id,revision,grade,caps,targets,master,active})=>({name,member_id,revision,grade,caps,targets,active,expected:{grade,caps,targets,master},request_id:require('node:crypto').randomUUID()});
   const save=(d,i=0)=>op(i,'staff_profile_save',d);
   const admin=await get(0),card=await get(2),normal=await get(3);
   assert.equal(admin.master,true);assert.equal(card.grade,'teacher');assert.ok(card.caps.includes('card'));
   assert.equal((await op(0,'access')).staff_admin,true);
   assert.equal((await op(1,'access')).management,true);
   assert.ok(!(await list()).some(row=>row.caps.includes('delegate')));
   for(const i of [1,2,3]){
    assert.equal((await op(i,'bootstrap')).staff_admin,false);
    assert.equal((await op(i,'access')).staff_admin,false);
    await assert.rejects(op(i,'members',{query:'김하린'}),/forbidden/);
    await assert.rejects(op(i,'staff_profiles'),/forbidden/);
    await assert.rejects(save(form(card),i),/forbidden/);
   }
   await assert.rejects(save({...form(normal),caps:['teach','delegate']}),/bad_profile/);
   await assert.rejects(save({...form(admin),active:false}),/self_disable/);
   await assert.rejects(save({...form(normal),caps:['refund']}),/bad_profile/);
   await save(form(admin));
   const grant={...form(normal),caps:['teach','consult','content','sales_all']};
   await assert.rejects(editHome(3),/row-level security/);
   await save(grant);await save(grant);await editHome(3);
   assert.equal((await op(3,'bootstrap')).staff_admin,false);
   assert.ok((await op(3,'access')).content);assert.equal((await op(3,'work_sales_month')).team,true);
   await assert.rejects(save(form(normal)),/conflict/);
   await assert.rejects(save(form(await get(3)),3),/forbidden/);
   await assert.rejects(save({...form(card),caps:['transfer']},3),/forbidden/);
   await assert.rejects(save(form(admin),3),/forbidden/);
   await assert.rejects(save({...form(card),caps:card.caps.filter(c=>c!=='consult')},3),/forbidden/);
   await save({...form(card),caps:card.caps.filter(c=>c!=='consult')});
   assert.equal((await f.post(2,'board')).consult,false);
   await save({...form(await get(2)),caps:card.caps});
   assert.deepEqual((await get(2)).targets,card.targets);
   await save({...form(await get(3)),caps:normal.caps});
   assert.equal((await op(3,'work_sales_month')).team,false);
   assert.equal((await op(3,'access')).content,false);
   await assert.rejects(editHome(3),/row-level security/);
   const up=await get(3);
   await save({...form(up),grade:'manager',caps:['teach','consult','sales_all','register','assign_all','content']});
   assert.equal((await op(3,'bootstrap')).management,true);
   assert.equal((await op(3,'access')).staff_admin,false);
   await save({...form(await get(3)),grade:'teacher',caps:normal.caps});
   assert.equal((await op(3,'bootstrap')).management,false);
   await save({...form(await get(3)),active:false});
   await assert.rejects(op(3,'bootstrap'),/staff_required/);
   await save({...form(await get(3)),active:true});
   const newId=require('node:crypto').randomUUID();
   await f.run("insert into public.members(id,name,email,role,agreed_at) values($1,'김하린','harin@example.test','member',now())",newId);
   console.log(width,'마스터 전용·과거 위임 차단·충돌·회수 검증 통과');
   await p.exposeFunction('localCall',async (name,a)=>{
    try{
     if(name!=='operations_api')return {data:[]};
     return {data:await op(role,a.p_action,a.p)};
    }catch(e){errors.push(a.p_action+' '+e.message+' '+e.where);return {error:{message:e.message}}}
   });
   await p.route('**/*',async r=>{
    const url=new URL(r.request().url()),file=url.pathname.slice(1);
    if(!url.href.startsWith(base)||file.includes('..'))return r.abort();
    if(file==='supabase-config.js')return r.fulfill({contentType:'text/javascript',body:`const session={user:{id:"${people[role]}"}};window.MONC={requireSession:async()=>session,getSession:async()=>session,requireConsent:async()=>true,getMyProfile:async()=>({name:'한지우',role:'admin',is_owner:${role===0}}),sb:{rpc:window.localCall,from:()=>({select(){return this},eq(){return this},maybeSingle:async()=>({data:null,error:null})}),auth:{onAuthStateChange(){}}}};`});
    if(!/^(operations[-\w]*\.(html|js|css)|admin-ui\.(css|js)|nav\.(js|css)|monc-hub\.(js|css)|home-[\w-]+\.(js|css)|wonder-common\.js|tokens.css|inapp.js|images\/[\w./-]+|fonts\/[\w./-]+)$/.test(file)||!fs.existsSync(file))return r.abort();
    await r.fulfill({path:path.resolve(file)});
   });
   const shot=async key=>{
    await p.waitForTimeout(380);
    await p.evaluate(async()=>{await document.fonts.ready;});
    const bad=await p.evaluate(()=>[...document.querySelectorAll('.pf-person,.pf-editor input,.pf-editor button,.pf-option,.pf-editor select,.pf-save,.pf-editor section,#staffNav a,#pfAdd')].filter(e=>{const r=e.getBoundingClientRect();return r.width>0&&(r.left< -1||r.right>innerWidth+1||e.scrollWidth>e.clientWidth+2&&!e.matches('input,select'))}).map(e=>e.outerHTML.slice(0,90)));
    if(process.env.MONC_CLASS_SHOTS)await p.screenshot({path:path.join(process.env.MONC_CLASS_SHOTS,key+width+'.png')});
    if(width===375)for(const w of [320,360,390,430,600,820,1024,1440,375]){
     await p.setViewportSize({width:w,height:w<600?812:900});
     const overflow=await p.evaluate(()=>[...document.querySelectorAll('#pfTargets label,.pf-editor .pf-option,.pf-editor button,.pf-person,.pf-save,.pf-fields label')].filter(el=>{
      const box=el.getBoundingClientRect();return box.width>1&&(box.right>innerWidth+1||box.left< -1||el.scrollWidth>el.clientWidth+1||el.matches('#pfTargets label')&&box.height>48);
     }).map(x=>x.textContent.slice(0,25)));
     assert.deepEqual(overflow,[],key+' '+w+JSON.stringify(overflow));
    }
    assert.deepEqual(bad,[]);assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
   };
   await p.goto(base+'operations.html#staff');await p.waitForSelector('.pf-person');
   await shot('list');
   assert.equal(await p.locator('[data-tab=staff]').getAttribute('hidden'),null);
   await p.click('[data-person="'+staff[3]+'"]');await p.waitForSelector('#pfName');await shot('edit');
   await p.click('[data-grade=manager]');await shot('manager');
   assert.equal(await p.isChecked('[data-cap=sales_all]'),true);
   assert.equal(await p.isChecked('[data-cap=card]'),false);
   await p.click('[data-grade=teacher]');assert.equal(await p.isChecked('[data-cap=sales_all]'),false);
   await p.click('[data-cap=register]');await p.click('[data-cap=card]');
   await p.selectOption('#pfRange','some');await p.check('#pfTargets input[value="'+staff[2]+'"]');
   await p.evaluate(()=>{const d=document.querySelector('#opsDialog');d.scrollTop=d.scrollHeight;});
   await shot('details');
   assert.equal(await p.locator('[data-cap=delegate]').count(),0);
   await p.click('#pfCheck');await shot('confirm');
   await p.click('#pfSave');await p.waitForSelector('#opsDialog',{state:'hidden'});
   assert.equal((await f.post(3,'board')).card,true);
   assert.equal((await op(3,'access')).register,true);
   assert.deepEqual((await get(3)).targets,[staff[2]]);
   await p.reload();await p.click('[data-person="'+staff[3]+'"]');
   assert.equal(await p.isChecked('[data-cap=card]'),true);
   await p.click('#opsClose');await p.waitForSelector('#opsDialog',{state:'hidden'});
   await p.click('#pfAdd');await p.fill('.pf-find input','김하린');await p.click('.pf-find button');await p.click('#pfMatches button');
   assert.equal(await p.isChecked('[data-cap=teach]'),true);await shot('new');
   await p.click('#pfCheck');await p.click('#pfSave');await p.waitForSelector('#opsDialog',{state:'hidden'});
   assert.equal((await op(newId,'access')).teacher,true);
   assert.equal((await op(newId,'access')).management,false);
   await p.goto(base+'operations.html#content');
   await p.waitForSelector('#hbForm .hb-add');await p.waitForSelector('.ve-foot button:enabled');
   assert.equal(await p.innerText('.ve-foot button'),'목록 새로고침');
   await shot('content');
   assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
   const added=(await list()).find(s=>s.member_id===newId);
   await save({...form(added),caps:['teach','content']});
   await editHome(newId,'home_youtube_videos');await assert.rejects(editHome(newId,'other_key'),/row-level security/);
   for(role of [1,3]){
    await p.goto(base+'operations.html?role='+role+'#staff');
    await p.waitForSelector('.day-grid');
    assert.equal(new URL(p.url()).hash,'#today');
    await p.evaluate(()=>{location.hash='staff'});
    await p.waitForFunction(()=>location.hash==='#today');
    assert.equal(await p.locator('.pf-person,#pfAdd,a[href$="#staff"],[data-tab=staff]:visible').count(),0);
    if(role===3)assert.equal(await p.locator('.pf-links a[href="#content"]').count(),0);
    await shot(role===1?'manager':'teacher');
   }
   assert.deepEqual(errors,[]);console.log(width,'저장·재조회·신규 직원 검증 통과');
  }catch(e){console.log(errors,(await p.locator('body').innerText()).slice(-225));throw e;}finally{await p.close();await f.db.close()}
 }
 }finally{await browser.close()}
})().catch(e=>{console.error(e.message,e.where,e.stack?.slice(0,380));process.exitCode=1});
