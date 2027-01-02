// MONC_WONDER_CALENDAR=1 node scripts/calendar-home-browser.cjs. 운영 API와 분리한 합성 자료.
const assert=require('node:assert/strict'),fs=require('node:fs'),{randomUUID}=require('node:crypto');
module.exports=async({f,p,base,shot,errors})=>{
 const {db,op,run,people,staff}=f;
 await db.exec(`
   create table wonder_private.programs(id uuid primary key,name text,slug text,phase text);
   alter table wonder_private.groups add column id uuid,add column name text,add column program_id uuid;
   create table wonder_private.class_sessions(id uuid primary key,group_id uuid,starts_at timestamptz,title text,cancelled boolean default false);
   create table wonder_private.class_teachers(group_id uuid,member_id uuid);
 `);
 const migration=fs.readFileSync('supabase/migrations/20270102085053_monc_wonder_schedule.sql','utf8');
 await db.exec(migration);
 await db.exec(migration);
 const program=randomUUID(),groups=[randomUUID(),randomUUID(),randomUUID()];
 await run("insert into wonder_private.programs values($1,'원더몬크 1기','wonder-1','open')",program);
 for(const [i,id] of groups.entries()){
  await run("insert into wonder_private.groups(id,program_id,kind,name) values($1,$2,'class',$3)",id,program,(i+1)+'반');
  for(const teacher of [0,1,3])await run('insert into wonder_private.class_teachers values($1,$2)',id,people[teacher]);
  const days=i?['01-09','01-16','01-23','01-30','02-13','02-20']:['01-05','01-12','01-19','01-26','02-02','02-16'];
  for(const [j,day] of days.entries())await run('insert into wonder_private.class_sessions(id,group_id,starts_at,title) values($1,$2,$3,$4)',
   randomUUID(),id,'2027-'+day+' '+[15,14,19][i]+':00+09','이전 반 이름 '+(j+1)+'주차');
 }
 const range={start:'2027-01-01',end:'2027-02-28',wonder_sessions:true,appointments:true};
 const list=async(i=0,extra={})=>(await op(i,'schedule_list',{...range,...extra})).wonder_sessions;
 const rows=await list();
 assert.equal(rows.length,18);assert.equal(new Set(rows.map(r=>r.id)).size,18);
 assert.equal(rows.filter(r=>['2027-02-06','2027-02-09'].includes(r.date)).length,0);
 assert.equal(rows[1].title,'원더몬크 1기 · 2반');
 assert.equal(rows[1].period,'1주차');assert.equal(rows[1].start_time,'14:00:00');assert.equal(rows[1].end_time,'16:00:00');
 assert.deepEqual(rows[1].staff_ids,[staff[0],staff[1],staff[3]].sort());
 assert.equal((await list(3,{start:'2027-01-09',end:'2027-01-09'})).length,2);
 assert.equal((await list(0,{wonder_sessions:false})).length,0);
 await run('update wonder_private.programs set phase=\'draft\' where id=$1',program);
 assert.equal((await list()).length,0);
 await run('update wonder_private.programs set phase=\'open\' where id=$1',program);
 await run('update wonder_private.class_sessions set cancelled=true where id=$1',rows[0].id);
 assert.equal((await list()).length,17);
 await run("update wonder_private.class_sessions set cancelled=false,starts_at='2027-01-06 13:00+09' where id=$1",rows[0].id);
 assert.equal((await list())[0].date,'2027-01-06');
 await run("update wonder_private.class_sessions set starts_at='2027-01-05 15:00+09' where id=$1",rows[0].id);
 await run('delete from wonder_private.class_teachers where member_id=$1 and group_id=$2',people[1],groups[0]);
 assert.equal((await list())[0].staff_ids.length,2);
 await run('insert into wonder_private.class_teachers values($1,$2)',groups[0],people[1]);
 assert.deepEqual(await list(),rows);
 assert.equal((await run("select count(*)::int n from operations_private.schedule where title like '원더몬크%'")).n,0);
 await assert.rejects(list(f.student),/staff_required|forbidden/);
 await assert.rejects(list(0,{end:'2029-02-01'}),/date_range/);
 console.log('18회·공동 담당·기간·권한·휴강·순연·변경·중복 방지 통과');
 let selected;
 await p.addInitScript(()=>history.replaceState({calendarDate:'2027-01-09'},''));
 for(const width of [1280,375,768]){
  await p.setViewportSize({width,height:width===375?812:900});
  await p.goto(base+'operations.html#calendar');
  const selector='#calHome .entry[data-event^="wonder-"]';
  await p.waitForSelector(selector);
  assert.equal(await p.locator(selector).count(),2);
  await shot('wonder-'+width);
  for(const view of ['month','week','staff','slots']){
   if(view!=='month')await p.click('[data-schedule-view="'+view+'"]');
   if(view==='staff'){
    await p.waitForSelector('.wk-top');
    const matches=p.locator('.wk-event[data-event="wonder-'+rows[1].id+'"]:visible');
    assert.equal(await matches.count(),3);
    await shot('wonder-staff-'+width);
   }else if(view==='slots'){
    await p.waitForSelector('#opWeeks');
   }else{
    if(view==='week')await p.waitForSelector('#calHome .grid.week');
    await p.locator(selector).first().click();
    const modal=p.locator('#opsDialog[open]');
    const href=new URL(await modal.locator('.school-jump').getAttribute('href'),base);
    selected=href;
    assert.equal(href.searchParams.get('classSession'),rows[1].id);
    assert.equal(href.searchParams.get('class'),groups[1]);
    assert.equal(href.searchParams.get('program'),program);
    assert.equal(await modal.locator('#opEditEvent,#opArchiveEvent').count(),0);
    if(view==='month'&&process.env.MONC_CLASS_SHOTS)await p.screenshot({path:process.env.MONC_CLASS_SHOTS+'/wonder-detail-'+width+'.png'});
    await p.click('#opsClose');await modal.waitFor({state:'hidden'});
   }
   assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),view+' 화면 폭 '+width);
  }
  console.log(width+'px 월간·주간·직원별·빈자리와 회차 연결 확인');
 }
 // 실제 출석부 모듈에서 2반의 두 번째 수업을 고르는지 확인한다.
 await p.click('[data-schedule-view=month]');
 await p.click('[data-cal-date="2027-01-16"]');
 await p.locator('#calHome .entry[data-event^="wonder-"]').first().click();
 const link=p.locator('#opsDialog[open] .school-jump');
 const target=new URL(await link.getAttribute('href'),base);
 assert.notEqual(target.searchParams.get('classSession'),selected.searchParams.get('classSession'));
 const sessions=rows.filter(x=>x.group===groups[1]).map(x=>({id:x.id,title:x.period,starts_at:x.date+'T'+x.start_time+'+09:00'}));
 await p.route(base+'**',async route=>{
  const file=new URL(route.request().url()).pathname.slice(1);
  if(file==='supabase-config.js')return route.fulfill({contentType:'text/javascript',body:`
    const session={user:{id:'${people[0]}'}};
    window.MONC={requireSession:async()=>session,requireConsent:async()=>true,getSession:async()=>session,
    sb:{rpc:async(name,{p_action:a,p})=>{
     if(a==='home')return {data:{admin:true,desks:[{id:'${program}',name:'원더몬크 1기',slug:'wonder-1'}]}};
     if(a==='training_classes')return {data:${JSON.stringify(groups.map((id,i)=>({id,name:(i+1)+'반'})))}};
     if(a==='training_class')return {data:{name:'2반',admin:true,attendance:[],sessions:${JSON.stringify(sessions)},current_session:p.session}};
     return {data:[]};
    }}};
  `});
  if(/^[\w-]+\.(js|html|css)$/.test(file)&&fs.existsSync(file))return route.fulfill({path:require('node:path').resolve(file)});
  await route.fallback();
 });
 await link.click();
 await p.waitForSelector('select[data-session]',{state:'attached'});
 assert.equal(await p.inputValue('select[data-class]'),groups[1]);
 assert.equal(await p.inputValue('select[data-session]'),sessions[1].id);
 assert.deepEqual(errors,[]);
 console.log('스케줄에서 2반 두 번째 회차의 출석부로 바로 이동 확인');
};
