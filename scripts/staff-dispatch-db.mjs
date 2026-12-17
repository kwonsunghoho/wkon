// 권한 연결 검증용. 실제 로그인·운영 API와 연결하지 않는다.
import {readFile} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
import {randomUUID} from 'node:crypto';
import {prepareCoursework} from './academy-test-db.mjs';

export async function staffFixture({definitions,names}={}){
 const {PGlite}=await import(pathToFileURL(process.env.ACADEMY_PGLITE_MODULE).href);
 const db=new PGlite(), run=async(sql,...params)=>(await db.query(sql,params)).rows[0];
 const [other,student,twin]=await prepareCoursework(db);
 const sql=name=>readFile('supabase/migrations/'+name+'.sql','utf8');
 await db.exec(`alter table public.members add column archived_at timestamptz,add column is_owner boolean default false;
 create schema wonder_private;
 create table wonder_private.groups(course_id uuid,kind text);
 create function wonder_private.mission_released(uuid,date) returns boolean language sql as $$select true$$;`);
 await db.exec(await sql('20261016084235_academy_operations'));
 if(definitions)await db.exec(definitions);
 await db.exec(await sql('20261217110000_monc_staff_access'));
 const people=[],staff=[],roles=[
  ['personnel','assign_all','plan_class','teach','finance','mvp'],
  ['personnel','assign_all','plan_class','teach','finance','mvp','transfer','refund'],
  ['plan_class','register','teach','card'],['teach'],['teach']
 ];
 for(let i=0;i<5;i++){
  const id=randomUUID(),s=randomUUID(),name=names?.[i]||('선생님 '+(i+1));
  people.push(id);staff.push(s);
  await run('insert into public.members(id,name,role,agreed_at,is_owner) values($1,$2,$3,now(),$4)',id,name,i<4?'admin':'member',i===0);
  await run('insert into operations_private.staff(id,member_id,name,active,work,schedule) values($1,$2,$3,$4,true,true)',s,id,name,i<4);
  for(const action of [...roles[i],'consult'])await run('insert into monc_access.grants(staff_id,member_id,capability) values($1,$2,$3)',s,id,action);
 }
 await run("insert into monc_access.grants(staff_id,member_id,capability,target_staff_id,target_member_id) values($1,$2,'assign_one',$3,$4)",staff[2],people[2],staff[4],people[4]);
 await db.exec(await sql('20261217120000_monc_staff_dispatch'));
 const rpc=async(id,fn,action,p={})=>{
  if(!['academy_api','operations_api'].includes(fn))throw Error('unsupported');
  return db.transaction(async tx=>{
   await tx.query("select set_config('request.jwt.claim.sub',$1,true),set_config('request.jwt.claim.role','authenticated',true)",[id]);
   await tx.exec('set local role authenticated');
   return (await tx.query('select public.'+fn+'($1,$2) as answer',[action,p])).rows[0].answer;
  });
 };
 const ac=(i,a,p)=>rpc(people[i]||i,'academy_api',a,p);
 const op=(i,a,p)=>rpc(people[i]||i,'operations_api',a,p);
 const classes=[];
 for(const [i,title] of ['객실 A반 · 스피치','객실 B반 · 영상면접','객실 C반 · 롤플레이','운항 A반 · 면접'].entries()){
  const course_id=(await ac(0,'create_course',{title})).id;
  await ac((i+1)%3,'set_staff',{course_id,member_id:people[i],enabled:true});
  const enrollment_id=(await ac(2,'enroll',{course_id,member_id:student,starts_on:'2025-01-01',ends_on:'2099-12-31'})).id;
  const task_id=(await ac(i,'create_task',{course_id,title:['나를 소개하는 1분 스피치','영상면접 첫 답변 구성','기내 상황별 고객 응대','운항 직무 지원 동기'][i],kind:'text',due_at:'2030-01-01T23:59:00+09:00'})).id;
  const {work}=await ac(student,'open',{task_id,enrollment_id});
  const {id}=await ac(student,'submit',{work_id:work.id,revision:0,body:'연습용 제출 답변입니다.',request_id:randomUUID()});
  classes.push({course_id,enrollment_id,task_id,work_id:work.id,version_id:id});
 }
 return {db,run,ac,op,people,staff,other,student,twin,classes};
}
