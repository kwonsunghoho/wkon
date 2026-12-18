// 기존 정규반과 신규 단기반을 같은 합성 DB에 두고 전환 경계를 검증한다.
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {flightFixture} from './flight-db.mjs';
const {db,prepare,post,term,create,ac,student,twin,at,access,home,api,run,staff,course_id,round}=await flightFixture();
try{
 if(process.env.MONC_EXPANSION!=='1')await db.exec((await readFile('supabase/migrations/20261218055500_monc_course_expansion.sql','utf8')).replaceAll('now()','public.class_now()'));
 await prepare();
 await assert.rejects(create({...term,slots:term.slots.map(s=>({...s,subject:'다른 과목'}))}),/common_curriculum/);
 // 기존 합성 반은 시험 시작 전에 끝나도록 하여 신규 수강권만 따로 확인한다.
 await run("update academy_private.enrollments e set ends_on='2027-02-28' where e.member_id=$1 and not exists(select 1 from academy_private.terms t where t.course_id=e.course_id)",student);
 const plan=(track,n,time='14:00')=>({...term,title:'시험 '+track,starts:'2027-03-02',time,track,valid_until:'2027-04-30',slots:term.slots.slice(0,n)});
 for(const [track,n] of [['one3',3],['one6',6],['ke20',4],['short',1],['pilot',5],['care',8]]){
  const t=plan(track,n);
  assert.equal((await post(0,'preview',t)).lessons.filter(x=>x.seq).length,n);
  await assert.rejects(create({...t,valid_until:'2027-02-28'}),/expiry_short/);
 }
 await assert.rejects(create(plan('one3',4)),/invalid_timetable/);
 await assert.rejects(create(plan('regular',3)),/invalid_timetable/);
 const {course_id:cid}=await create(plan('one3',3));
 const enroll=async(code,member_id)=>{
  const {id}=await post(0,'inquiry',{code,channel:'naver'});
  await assert.rejects(post(0,'final',{id,revision:0,track:'one3',months:6,method:'card'}),/invalid_sale/);
  await post(0,'final',{id,revision:0,track:'one3',months:0,method:'card'});
  const p={id,revision:1,member_id,course_id:cid};
  await assert.rejects(post(2,'assign',{...p,course_id}),/invalid_term/);
  await post(2,'assign',p);
  return id;
 };
 const id=await enroll('TEST-A',student);
 await assert.rejects(enroll('TEST-B',twin),/private_full/);
 const tx={id,revision:2,receipt:'TEST-003',paid_on:'2026-12-20',amount:30000,request_id:randomUUID()};
 await assert.rejects(post(1,'paid',tx),/forbidden/);
 await post(2,'paid',tx);await post(2,'paid',tx);
 const score=()=>run("select sale_points,registrations,revenue::int from operations_private.metrics('2026-12-01','2026-12-31') where staff_id=$1",staff[0]);
 assert.deepEqual(await score(),{sale_points:0,registrations:1,revenue:30000});
 await at('2027-03-02 13:59');
 assert.equal((await access()).active,false);
 assert.equal((await api(student,'mine')).eligible,true);
 await assert.rejects(ac(0,'learn_start',{course_id:cid}),/forbidden/);
 await assert.rejects(ac(3,'learn_class',{course_id:cid}),/forbidden/);
 const h=async()=>(await home()).courses.find(x=>x.track==='one3');
 assert.equal((await h()).sessions,3);
 assert.equal((await h()).ends,'2027-04-30');
 assert.equal((await h()).next.seq,1);
 assert.equal((await post(2,'board')).terms.find(t=>t.track==='one3').lessons.length,3);
 await at('2027-03-16 15:29');assert.equal((await h()).closed,false);
 await at('2027-03-16 15:30');assert.equal((await h()).closed,true);
 await post(1,'refund',{id,amount:30000,revision:3,sale_version:0});
 assert.deepEqual(await score(),{sale_points:0,registrations:0,revenue:0});
 await at('2027-05-01 00:00');assert.equal(await h(),undefined);
 assert.equal((await api(student,'mine')).eligible,false);
 await at('2027-05-06 00:00');assert.equal((await access()).active,true);
 assert.equal(await h(),undefined);
 assert.equal((await api(student,'mine')).eligible,true);
 await at('2027-05-16 12:00');
 await api(student,'entry',{round:round.id,status:'applied'});
 console.log('PASS 과정별 회차·권한·1인 정원·입금·중복·환불·실적·채용·만료·재등록');
}finally{await db.close()}
