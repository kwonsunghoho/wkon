// 합성 계정으로 수료 등록·취소와 정규반 수료를 구분하고 재학생 자격의 보존을 검증한다.
import {readFile} from 'node:fs/promises';
import {randomUUID} from 'node:crypto';
import assert from 'node:assert/strict';
import {consultations} from './consult-db.mjs';

const {ac,at,db,run,course_id}=await consultations();
try{
 const load=async file=>(await readFile('supabase/migrations/'+file,'utf8')).replaceAll('\r','').replaceAll('now()','public.class_now()');
 await db.exec(await load('20261226072055_monc_student_center.sql'));
 await db.exec((await load('20261229002039_legacy_regular_completions.sql')).split('create or replace function')[0]);
 await db.exec(await load('20261230122420_monc_student_workspace.sql'));
 await at('2027-05-21 15:00');
 const center=(role=0)=>ac(role,'student_center',{});
 const ids=[randomUUID(),randomUUID(),randomUUID()];
 for(const [i,id] of ids.entries()){
  const phone='0000000222'+i;
  await run("insert into public.members(id,name,email,role,agreed_at,phone,verified_at) values($1,'김하늘',$2,'member',now(),$3,now())",id,id+'@example.test',phone);
  await run("insert into public.academy_students(phone_norm,member_id,status,valid_until) values($1,$2,'approved','2099-01-01')",phone,id);
 }
 const benefits=async()=> (await db.query("select * from public.academy_students order by phone_norm")).rows;
 const listed=(data,key='unplaced')=>ids.filter(id=>data[key].some(s=>s.member===id));
 await run("insert into academy_private.legacy_regular_completions(member_id,verification_source) values($1,'owner_confirmed_legacy')",ids[1]);
 await run("insert into academy_private.enrollments(member_id,course_id,display_name,starts_on,ends_on,status) values($1,$2,'김하늘','2027-01-01','2027-03-01','completed')",ids[2],course_id);
 const before=await benefits(),old=await center();
 assert.deepEqual(listed(old),ids);
 await db.exec(await load('20261230123907_monc_unplaced_exclude_completed.sql'));
 const current=await center();
 assert.deepEqual(listed(current),ids.slice(0,1));
 assert.deepEqual(listed(current,'reassignable'),ids.slice(1));
 assert.deepEqual(current.students,old.students);
 assert.deepEqual((await center(3)).reassignable,[]);
 await run('update academy_private.legacy_regular_completions set revoked_at=now() where member_id=$1',ids[1]);
 assert.deepEqual(listed(await center()),ids.slice(0,2));
 await run('update academy_private.legacy_regular_completions set revoked_at=null where member_id=$1',ids[1]);
 assert.deepEqual(listed(await center()),ids.slice(0,1));
 assert.deepEqual(await benefits(),before);
 console.log('정규반 수료·직접 수료·취소·재등록·재학생 자격 보존 통과');
}finally{await db.close()}
