/* 격리 DB에서 결제 직후·수동 입금·다중 상품·비회원과 미션 권한을 확인한다. */
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {randomUUID:id,createHash}=require('node:crypto');
const {PGlite}=require('@electric-sql/pglite');
async function run(){
 const db=new PGlite(),root=path.join(__dirname,'..');
 const q=async(s,args=[]) =>(await db.query(s,args)).rows;
 const one=async(s,args=[])=>Object.values((await q(s,args))[0])[0];
 const admin=()=>db.exec('reset role');
 async function user(actor){
   await admin();await one("select set_config('request.jwt.claim.sub',$1,false)",[actor||'']);
   await db.exec(actor?'set role authenticated':'set role anon');
 }
 const call=(app=null,ch=null,round=null,secret=null,pay=null)=>one('select public.challenge_start_choice($1,$2,$3,$4,$5)',[app,ch,round,secret,pay]);
 const eligible=(u,r)=>one('select challenge_room_data.eligible($1,$2)',[u,r]);
 try{
   await db.exec(fs.readFileSync(path.join(__dirname,'fixtures/challenge-room-schema.sql'),'utf8'));
   await db.exec(`alter table public.applications add phone text,add created_at timestamptz default now(),add voice_paid_at timestamptz,add payment_id text;
     alter table public.challenge_rounds add recruit_start date,add recruit_end date,add weekly_voice boolean default false;
     create table public.refunds(application_id uuid,items jsonb);
     create function public.monc_norm_phone(text) returns text language sql immutable as 'select nullif($1,'''')';
     create function public.monc_app_live(boolean,text) returns boolean language sql immutable as $$select not coalesce($1,false) and coalesce($2,'') not in ('failed','refunded','cancelled','canceled')$$;`);
   for (const file of ['20261126105000_challenge_room_midnight','20261127090000_challenge_mission_weekly_chapters','20261127110000_challenge_week_video_storage']) await db.exec(fs.readFileSync(path.join(root,'supabase/migrations',file+'.sql'),'utf8'));
   await db.exec(`create table challenge_room_data.admin_challenge_entries(member_id uuid,round_id uuid);
    create function challenge_room_data.supports_challenge(text) returns boolean language sql immutable as $$select $1 in ('voice','expression','spinning','answer','culture')$$;`);
   const prior=id(),person=id(),other=id(),bundle=id();
   for(const u of [person,other])await q("insert into public.members values($1,now(),'member')",[u]);
   const kinds=['voice','expression','spinning','answer','culture'], groups={};
   const today="(now() at time zone 'Asia/Seoul')::date";
   for(const ch of kinds){
     groups[ch]=[id(),id()];
     for(const [i,group] of groups[ch].entries()){
       const start=i===0 ? "date_trunc('week',("+today+"-1)::timestamp)::date" : today+'+(8-extract(isodow from '+today+')::int)';
       await q('insert into public.challenge_rounds(id,challenge,round,program_start,weekly_voice) values($1,$2,$3,'+start+',$4)',[group,ch,i+1,ch==='voice']);
       await q("insert into challenge_room_data.week_videos(round_id,week_no,video_id) values($1,1,'12345678901'),($1,2,'12345678901')",[group]);
       await q(`with ins as (insert into challenge_room_data.missions(id,round_id,day_no,release_date,title,body)
         select gen_random_uuid(),$1,g,(`+start+`)+g-1+(case when g>5 then 2 else 0 end),'훈련','연습' from generate_series(1,10) g returning id)
         insert into challenge_room_data.mission_chapters select id,0,8 from ins`,[group]);
     }
   }
   const items=codes=>JSON.stringify(codes.map(ch=>({challenge:ch,round:2,price:30000})));
   await q("insert into public.applications(id,member_id,paid,challenges) values($1,$2,true,$3)",[prior,other,items(['voice'])]);
   await db.exec(fs.readFileSync(path.join(root,'supabase/migrations/20261202123000_challenge_start_choice.sql'),'utf8'));
   assert.equal(await eligible(other,groups.voice[1]),true);
   const preview=await one("select public.challenge_start_preview($1)",[Object.fromEntries(kinds.map(ch=>[ch,2]))]);
   assert.deepEqual(Object.keys(preview).sort(),kinds.slice().sort());
   const opened=await one('select count(*)::int from challenge_room_data.missions where round_id=$1 and release_date<='+today,[groups.voice[0]]);
   for(const ch of kinds){assert.deepEqual(preview[ch].map(o=>o.mode),['now','monday']);assert.deepEqual(preview[ch].map(o=>o.opened),[opened,0]);}
   await q("insert into public.applications(id,member_id,paid,challenges,payment_id) values($1,$2,false,$3,'multi')",[bundle,person,items(kinds)]);
   await user(person);assert.deepEqual(await call(),[]);await admin();
   await q("update public.applications set paid=true where id=$1",[bundle]);
   for(const ch of kinds){assert.equal(await eligible(person,groups[ch][0]),false);assert.equal(await eligible(person,groups[ch][1]),false);}
   await admin();await q("update public.applications set paid=false where id=$1",[bundle]);
   await user(person);await assert.rejects(call(bundle,'voice',groups.voice[0]),/forbidden/);
   await admin();await q("update public.applications set paid=true where id=$1",[bundle]);
   await user(other);await assert.rejects(call(bundle,'voice',groups.voice[0]),/forbidden/);
   await user(person);assert.equal((await call()).length,5);
   await assert.rejects(call(bundle,'voice',groups.culture[0]),/unavailable/);
   await assert.rejects(one("select public.challenge_start_choice($1,'voice',$2,null,null,date '2000-01-01')",[bundle,groups.voice[0]]),/unavailable/);
   for(const [i,ch] of kinds.entries()){
     const dest=groups[ch][i%2];
     assert.equal(await one('select public.is_challenge_participant($1)',[ch]),false);
     assert.equal((await call(bundle,ch,dest)).id,dest);assert.equal((await call(bundle,ch,dest)).id,dest);
     await assert.rejects(call(bundle,ch,groups[ch][1-i%2]),/locked/);
     assert.equal(await one('select public.is_challenge_participant($1)',[ch]),i%2===0);
     await admin();assert.equal(await eligible(person,dest),true);assert.equal(await eligible(person,groups[ch][1-i%2]),false);await user(person);
   }
   assert.equal((await call(null,null,null,null,'multi')).length,5);
   await admin();const original=await one('select challenges from public.applications where id=$1',[bundle]);
   assert.deepEqual(original.map(x=>x.price),kinds.map(()=>30000));assert.deepEqual(original.map(x=>x.challenge),kinds);
   const guest=id(),secret='ab'.repeat(32),hash=createHash('sha256').update(secret).digest('hex');
   await q("insert into public.applications(id,paid,challenges,start_receipt_digest) values($1,true,$2,$3)",[guest,items(['culture']),hash]);
   await user(null);await assert.rejects(call(),/forbidden/);assert.deepEqual(await call(null,null,null,'01'.repeat(32)),[]);
   assert.equal((await call(null,null,null,secret))[0].application,guest);await assert.rejects(call(bundle,'voice',groups.voice[0],secret),/forbidden/);
   assert.equal((await call(guest,'culture',groups.culture[0],secret)).round,1);
   await admin();await q("update public.applications set member_id=$1 where id=$2",[other,guest]);
   await user(null);assert.deepEqual(await call(null,null,null,secret),[]);
   await admin();await q("update public.applications set payment_status='partial_refunded' where id=$1",[bundle]);
   await q("insert into public.refunds values($1,'[{\"challenge\":\"culture\"}]')",[bundle]);
   assert.equal(await eligible(person,groups.culture[0]),false);assert.equal(await eligible(person,groups.voice[0]),true);
   await q('update public.challenge_rounds set admission_capacity=1 where id=$1',[groups.voice[0]]);
   assert.deepEqual((await one("select public.challenge_start_preview('{\"voice\":2}')")).voice.map(x=>x.mode),['monday']);
   await q("update public.applications set refunded=true where id=$1",[bundle]);assert.equal(await eligible(person,groups.voice[0]),false);
   console.log('PASS 다섯 챌린지·기존 결제·입금 확인·미확정 차단·기수별 개방·본인·비회원 영수증·재시도·변경 차단·묶음·환불·정원');
 }finally{await db.close()}
}
run().catch(e=>{console.error(e);process.exitCode=1});
