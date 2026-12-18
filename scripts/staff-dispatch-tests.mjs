import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {staffFixture} from './staff-dispatch-db.mjs';

const definitions=process.env.MONC_TEST_DEFINITIONS?await readFile(process.env.MONC_TEST_DEFINITIONS,'utf8'):null;
let n=0;
const check=(a,b)=>{assert.deepEqual(a,b);n++};
const deny=async(a,code='42501')=>{await assert.rejects(a,{code});n++};
const f=await staffFixture({definitions});
const {db,op,ac,run,people,staff,classes,student,twin,other}=f;
try{
 if(process.env.MONC_TEST_WORK_FLOW==='1')await db.exec(await readFile('supabase/migrations/20261217155212_monc_work_flow.sql','utf8'));
 if(process.env.MONC_TEST_WORK_FLOW==='1')await db.exec(await readFile('supabase/migrations/20261217201151_monc_work_deadlines.sql','utf8'));
 if(process.env.MONC_TEST_WORK_FLOW==='1')await db.exec(await readFile('supabase/migrations/20261217203207_monc_staff_handover.sql','utf8'));
 if(process.env.MONC_TEST_WORK_FLOW==='1')await db.exec(await readFile('supabase/migrations/20261217210557_monc_work_library.sql','utf8'));
 if(process.env.MONC_TEST_WORK_FLOW==='1')await db.exec(await readFile('supabase/migrations/20261217210616_monc_work_performance.sql','utf8'));
 if(process.env.MONC_TEST_WORK_FLOW==='1')await db.exec(await readFile('supabase/migrations/20261218031905_monc_academy_intake.sql','utf8'));
 const job=(i,j,extra={})=>op(i,'work_save',{type:'task',title:'공유 업무',body:'자료 확인',assignees:[staff[j]],due_date:'2030-01-01',request_id:randomUUID(),...extra});
 const first=classes[0],next=classes[1];
 for(let i=0;i<4;i++){
  const home=await op(i,'access'),boot=await op(i,'bootstrap'),school=await ac(i,'bootstrap');
  check(home.courses.length,1);check(boot.staff_admin,i===0);check(boot.admin,i<2);
  check(boot.staff.filter(x=>x.assignable).length,i<2?4:1);
  check(school.plan_class,i<3);check(school.register,i===2);
  check(school.courses.filter(c=>c.can_teach).map(c=>c.id),[classes[i].course_id]);
  check((await ac(i,'queue',classes[i])).items.length,1);
  check((await ac(i,'open',classes[i])).versions[0].id,classes[i].version_id);
  const wrong=classes[(i+1)%4];
  for(const action of ['queue','open','create_task','review_publish'])await deny(ac(i,action,wrong));
  if(i!==2)for(const a of ['members','roster','enroll'])await deny(ac(i,a,first));
  if(i!==0)for(const a of ['members','staff_save'])await deny(op(i,a,{}));
  for(let j=0;j<5;j++){
    if(j<4&&(i<2||i===j)){await job(i,j);n++}
    else await deny(job(i,j));
  }
 }
 check((await op(other,'access')).allowed,false);
 for(const who of [4,other,twin]){
  await deny(op(who,'bootstrap'));await deny(ac(who,'open',first));
  check((await ac(who,'bootstrap')).teacher,false);
 }
 check((await run("select count(*)::int n from operations_private.staff")).n,5);
 await deny(job(2,2,{assignees:[staff[2],staff[1]]}));
 await deny(job(3,1,{type:'notice'}));
 const mine=(await op(3,'work_list',{start:'2029-01-01',end:'2030-12-31'})).items.find(w=>w.author_id===staff[3]);
 await deny(job(3,1,{id:mine.id,revision:mine.revision}));
 await run('update operations_private.staff set active=true where id=$1',staff[4]);
 await job(2,4);
 check((await op(2,'access')).targets,2);
 await deny(job(4,2));
 await deny(ac(3,'create_course',{title:'열 수 없음'}));
 await deny(ac(3,'teachers',first));
 await deny(ac(3,'set_staff',{...first,enabled:true,member_id:people[3]}));
 await deny(ac(1,'set_staff',{...first,enabled:true,member_id:student}));
 check((await ac(1,'teachers',first)).items.length,5);
 await ac(1,'set_staff',{...first,enabled:false,member_id:people[0]});
 await deny(ac(0,'open',first));
 await ac(1,'set_staff',{...first,enabled:true,member_id:people[0]});
 check((await ac(2,'members',{query:'학생'})).items.length,2);
 const existing=await ac(2,'enroll',{...first,member_id:student,starts_on:'2025-01-01',ends_on:'2099-12-31'});
 check(existing.id,first.enrollment_id);
 await deny(ac(2,'enroll',{...first,member_id:student,starts_on:'2025-01-01',ends_on:'2099-11-30'}),'23505');
 await deny(ac(2,'enroll',{...first,member_id:null,starts_on:'2025-01-01',ends_on:'2099-12-31'}),'22023');
 const media=await run("insert into academy_private.media(owner_id,work_id,scope,bucket,object_path,name,mime,bytes,expires_at,status) values($1,$2,'academy','academy-media','temp','test','audio/mp4',1,now()+interval '1 hour','ready') returning id",student,first.work_id);
 await run('update academy_private.versions set media_id=$1 where id=$2',media.id,first.version_id);
 check((await ac(0,'media_read',media)).id,media.id);
 await deny(ac(1,'media_read',media));
 const review={...first,body:'구체적인 경험을 더해 보세요.',review_revision:0,revision:1,decision:'approved'};
 check((await ac(0,'review_publish',review)).ok,true);
 check((await ac(student,'open',first)).versions[0].reviews.length,1);
 await run("update academy_private.enrollments set ends_on='2025-02-01' where id=$1",first.enrollment_id);
 check((await ac(0,'queue',first)).items.length,0);
 await deny(ac(0,'media_read',media));await deny(ac(0,'review_publish',review));
 await run("insert into wonder_private.groups values($1,'class')",next.course_id);
 for(let i=0;i<4;i++){
  const regular=await ac(i,'bootstrap',{scope:'desk'});
  check(regular.courses.map(x=>x.id),i===1?[]:[classes[i].course_id]);
  check(regular.management_courses.length,i===3?0:3);
  const program=await ac(i,'bootstrap',{scope:'wonder'});
  check(program.courses.map(x=>x.id),[next.course_id]);
  check(program.plan_class||program.register,false);
 }
 check((await ac(0,'open',next)).versions.length,1);
 await deny(ac(2,'enroll',{...next,member_id:twin,starts_on:'2025-01-01',ends_on:'2099-12-31'}));
 await deny(ac(2,'set_staff',{...next,enabled:true,member_id:people[2]}));
 await run("update operations_private.staff set active=false where id=$1",staff[3]);
 await deny(op(3,'bootstrap'));await deny(job(2,3));await deny(ac(3,'open',classes[3]));
 check((await op(3,'access')).allowed,false);
 console.log('PASS',n,'관리자·수업·직원 RPC 검사');
}finally{await db.close()}
