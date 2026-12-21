// 실제 서비스에 연결하지 않고 신규 함수만 독립 PostgreSQL에서 검증한다.
const {PGlite}=require(process.argv[2]||'@electric-sql/pglite');
const fs=require('node:fs'),assert=require('node:assert/strict');
const db=new PGlite();
const id=i=>'00000000-0000-4000-8000-'+String(i).padStart(12,'0');
(async()=>{
 try{
 await db.exec(`create role authenticated;create role anon;create schema auth;create schema monc_community;
 create function auth.uid() returns uuid language sql as $$select '${id(1)}'::uuid$$;
 create function monc_community.actor(uuid) returns uuid language sql as $$select $1$$;
 create table monc_community.operation_alerts(actor_id uuid,kind text,scope_id uuid,stage text,
   failed_at timestamptz default now(),recovered_at timestamptz,primary key(actor_id,kind,scope_id));
 create function public.community_read(text,jsonb) returns jsonb language sql stable as $$
  select case $2->>'topic' when 'hair' then '{"ok":true,"items":[]}'::jsonb when 'prep' then '{"ok":false}'::jsonb
  else '{"ok":true,"items":[{"created_at":"2026-12-18","title":"필터 확인"}]}'::jsonb end$$;
 create function public.community_experience_read(jsonb) returns jsonb language sql stable as $$
  select '{"ok":true,"items":[{"created_at":"2026-12-21"}]}'::jsonb$$;
 create table public.special_lectures (id uuid,visible boolean,lecture_date date,recruit_start date,recruit_end date,seats_left integer);
 create table public.lecture_slots (id uuid,lecture_id uuid,slot_date date,end_time time,seats_left integer);
 set timezone='Asia/Seoul';
 insert into public.special_lectures values('${id(2)}',true,current_date-1,null,null,4),('${id(3)}',true,current_date,null,null,null);
 insert into public.lecture_slots values ('${id(4)}','${id(2)}',current_date-1,null,1),
 ('${id(5)}','${id(2)}',current_date+1,'20:00',1),('${id(6)}','${id(2)}',current_date+1,null,0),
 ('${id(7)}','${id(2)}',current_date,'00:00',1),('${id(8)}','${id(2)}',current_date,null,1);
 grant select on public.special_lectures,public.lecture_slots to authenticated;`);
 for(const file of ['20261221113000_monc_operation_and_board_updates.sql','20261221113100_lecture_selection_open.sql'])
   await db.exec(fs.readFileSync('supabase/migrations/'+file,'utf8'));
 const one=async(sql,params=[])=>(await db.query(sql,params)).rows[0];
 await db.exec('set role anon');
 assert.deepEqual((await one('select public.community_badge_times() as times')).times,{hair:null,free:'2026-12-18',knowhow:'2026-12-21'});
 assert.equal((await one("select has_function_privilege('anon','public.report_operation(text,uuid,text)','execute') ok")).ok,false);
 assert.equal((await one("select has_function_privilege('anon','public.lecture_selection_open(uuid,uuid[])','execute') ok")).ok,false);
 await db.exec('reset role; set role authenticated');
 for(const [lecture,slots,want] of [[2,[4],false],[2,[5],true],[2,[5,5],false],[2,[5,6],false],[2,[7],false],[2,[5,8],true],[2,[],false],[3,[],true],[3,[8],false],[2,[999],false]]){
   assert.equal((await one('select public.lecture_selection_open($1::uuid,$2::uuid[]) ok',[id(lecture),slots.map(id)])).ok,want);
 }
 for(const kind of ['playback','payment_return','challenge_schedule','answer','pdf']){
  for(const stage of ['open','open','ok'])await one('select public.report_operation($1,$2,$3)',[kind,id(2),stage]);
 }
 await assert.rejects(one("select public.report_operation('bad',$1,'open')",[id(2)]),/invalid_operation/);
 await db.exec('reset role');
 assert.deepEqual(await one('select count(*)::int n,count(recovered_at)::int recovered from monc_community.operation_alerts'),{n:5,recovered:5});
 console.log('PASS 3개 함수 · 공개 시각만 반환, 조회 권한, 특강 일정·좌석 10유형, 오류 중복 제거·복구');
 }finally{await db.close()}
})().catch(e=>{console.error(e.message,e.stack?.slice(0,300));process.exitCode=1})
