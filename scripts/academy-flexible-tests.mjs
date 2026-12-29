import {flexibleFixture} from './academy-flexible-db.mjs';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
const f=await flexibleFixture(),{post,term,db,staff,student,twin,ac}=f;
try{
 const sales=async()=> (await f.run("select count(*)::int n from operations_private.sales")).n;
 const original=await sales();
 for(const [track,n,time] of [['one3',3,'12:00'],['one6',6,'17:00'],['regular',8,'14:00'],['short',2,'19:00']]){
  const opts={track,title:'시범 수업 '+track,starts:'2027-07-06',time,valid_until:'2027-09-30',slots:Array.from({length:n},()=>({staff:'',subject:''}))};
  await assert.rejects(post(0,'preview',{...opts,slots:opts.slots.map(x=>({...x,staff:randomUUID()}))}),/teacher_required/);
  const {course_id}=await f.create(opts);
  const board=async()=> (await post(0,'board',{show_names:true,direct_books:true})).terms.find(t=>t.course_id===course_id);
  const initial=await board();
  assert.equal(initial.lessons.length,n);assert.ok(initial.lessons.every(x=>!x.staff&&x.teacher==='미배정'));
  assert.equal(initial.lessons[0].subject,track==='regular'?term.slots[0].subject:'과목 미정');
  if(track==='short'){await assert.rejects(post(2,'roster',{course_id}),/forbidden/);continue}
  const ind=track!=='regular';
  const payload={course_id,confirmed:true,request_id:randomUUID(),students:[{member_id:student,months:ind?null:6}]};
  await assert.rejects(post(3,'prepaid',payload),/forbidden/);
  if(ind)await assert.rejects(post(2,'prepaid',{...payload,students:[...payload.students,{member_id:twin}]}),/private_full/);
  else await assert.rejects(post(2,'prepaid',{...payload,students:[{member_id:student}]}),/check_students/);
  await post(2,'prepaid',payload);await post(2,'prepaid',payload);
  const roster=await post(2,'roster',{course_id});
  assert.equal(roster.items.length,1);assert.equal(roster.items[0].ends,ind?opts.valid_until:'2028-01-05');
  assert.equal((await board()).roster.length,1);
  if(ind)await assert.rejects(post(2,'prepaid',{...payload,request_id:randomUUID(),students:[{member_id:twin}]}),/private_full/);
  if(ind){
   const {id}=await post(0,'inquiry',{code:'TEST-'+track.toUpperCase(),channel:'naver'});
   await post(0,'final',{id,revision:0,track,months:0,method:'card'});
   await assert.rejects(post(2,'assign',{id,course_id,revision:1,member_id:twin}),/private_full/);
  }
  assert.equal(await sales(),original);
  const home=async()=> (await ac(student,'learn_home')).courses.find(c=>c.title===opts.title);
  const before=await home();assert.ok(before.training[0].task);
  const submission=await f.upload(student,before.id,before.training[0].task);
  const fill={course_id,revision:initial.revision,slots:opts.slots.map((x,i)=>i?x:{subject:ind?'기초 발성':'',staff:staff[1]})};
  await assert.rejects(post(3,'fill',fill),/forbidden/);
  await post(0,'fill',fill);
  const current=await board();assert.equal(current.lessons[0].staff,staff[1]);assert.equal(current.lessons[1].staff,null);
  assert.equal(current.lessons[0].subject,ind?'기초 발성':term.slots[0].subject);
  assert.equal((await home()).training[0].task,before.training[0].task);
  assert.equal((await home()).training[0].sent_today,true);
  assert.equal((await f.run("select count(*)::int n from academy_private.versions where work_id=$1",submission.work.id)).n,1);
  assert.equal((await ac(1,'learn_class',{course_id})).students.length,1);
  await assert.rejects(post(0,'fill',fill),/slots_changed/);
  console.log(track,'미배정 개설·등록·정원·과제·추가 배정·권한 통과');
 }
}finally{await db.close()}
