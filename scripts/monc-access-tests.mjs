// 실제 회원·연락처 없이 수업·운영 마이그레이션을 함께 올려 비교한다.
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
import {randomUUID} from 'node:crypto';
import {prepareCoursework} from './academy-test-db.mjs';
const {PGlite}=await import(pathToFileURL(process.env.ACADEMY_PGLITE_MODULE).href);
const db=new PGlite();
let n=0;
const check=(a,b)=>{assert.deepEqual(a,b);n++};
const value=async(sql,...args)=>Object.values((await db.query(sql,args)).rows[0])[0];
const login=id=>value("select set_config('request.jwt.claim.sub',$1,false)",id||'');
const allowed=(cap,target=null)=>value('select monc_access.allowed($1,$2)',cap,target);
const deny=async(fn,code='42501')=>{await assert.rejects(fn,{code});n++};
try {
  const [admin,student,twin,other]=await prepareCoursework(db);
  await db.exec('alter table public.members add column archived_at timestamptz');
  for(const file of ['20261016084235_academy_operations.sql','20261217110000_monc_staff_access.sql']){
    await db.exec(await readFile('supabase/migrations/'+file,'utf8'));
  }
  const member=[],staff=[];
  const capabilities=[
    ['assign_all','mvp','finance','personnel','plan_class','consult','teach'],
    ['assign_all','mvp','finance','personnel','plan_class','consult','teach','transfer','refund'],
    ['plan_class','register','card','consult','teach'],
    ['teach','consult'],['teach','consult']
  ];
  for(let i=0;i<5;i++){
    member.push(randomUUID());staff.push(randomUUID());
    await db.query("insert into public.members(id,name,role,agreed_at) values($1,'테스트 직원',$2,now())",[member[i],i<4?'admin':'member']);
    await db.query("insert into operations_private.staff(id,member_id,name,active,schedule,work) values($1,$2,'담당자',$3,true,true)",[staff[i],member[i],i<4]);
    for(const cap of capabilities[i])await db.query('insert into monc_access.grants(staff_id,member_id,capability) values($1,$2,$3)',[staff[i],member[i],cap]);
  }
  await db.query("insert into monc_access.grants(staff_id,member_id,capability,target_staff_id,target_member_id) values($1,$2,'assign_one',$3,$4)",[staff[2],member[2],staff[4],member[4]]);
  for(const role of ['anon','authenticated','service_role']){
    await db.exec('set role '+role);
    await deny(()=>db.query('select * from monc_access.grants'));
    await deny(()=>allowed('finance'));
    await db.exec('reset role');
  }
  await login(admin);
  check(await allowed('work'),false);
  check(await allowed('assign',staff[0]),false);
  check(await allowed('plan_class'),false);
  await login(null);
  check(await allowed('work'),false);
  for(const joined of [false,true]){
    await db.query('update operations_private.staff set active=$1 where id=$2',[joined,staff[4]]);
    for(let i=0;i<5;i++){
      await login(member[i]);
      for(let j=0;j<5;j++){
        const active=joined||(i!==4&&j!==4);
        check(await allowed('assign',staff[j]),active&&(i===j||i<2||(i===2&&j===4)));
      }
    }
  }
  for(let i=0;i<5;i++){
    await login(member[i]);
    for(const cap of ['consult','transfer','refund','card'])check(await allowed(cap),false);
    check(await allowed('mvp'),i<2);
    check(await allowed('personnel'),i<2);
    check(await allowed('finance'),i<2);
    check(await allowed('plan_class'),i<3);
    check(await allowed('register'),i===2);
    check(await allowed('assign_all'),false);
  }
  await db.query("update monc_access.grants set trained_at=now(),trained_by=case when staff_id=$1 then $2::uuid else $1::uuid end where capability in ('consult','card','transfer','refund')",[staff[0],staff[1]]);
  for(let i=0;i<5;i++){
    await login(member[i]);
    check(await allowed('consult'),true);
    check(await allowed('card'),i===2);
    check(await allowed('transfer'),i===1);
    check(await allowed('refund'),i===1);
  }
  await login(member[2]);
  await db.query("update operations_private.staff set member_id=$1 where id=$2",[other,staff[4]]);
  check(await allowed('assign',staff[4]),false);
  await login(other);check(await allowed('teach'),false);
  await db.query('update operations_private.staff set member_id=$1 where id=$2',[member[4],staff[4]]);
  await db.query('update public.members set archived_at=now() where id=$1',[member[4]]);
  await login(member[2]);check(await allowed('assign',staff[4]),false);
  await db.query('update operations_private.staff set work=false where id=$1',[staff[2]]);
  check(await allowed('assign',staff[2]),false);
  await db.query('update operations_private.staff set work=true where id=$1',[staff[2]]);
  const course=await value("insert into academy_private.courses(title) values('일반반') returning id");
  const second=await value("insert into academy_private.courses(title) values('면접반') returning id");
  const enroll=(c,m=student,end='2099-01-01')=>value("select monc_access.enroll($1,$2,'2025-01-01',$3)",c,m,end);
  const review=(c,e)=>value('select monc_access.can_review($1,$2)',c,e);
  await db.query("update public.members set name='동명이인' where id in ($1,$2)",[student,twin]);
  await deny(()=>enroll(course,null),'22023');
  await deny(()=>enroll(course,member[4]),'22023');
  await deny(()=>enroll(course,student,null),'22023');
  await deny(()=>enroll(course,student,'2024-12-01'),'22023');
  const a=await enroll(course),b=await enroll(second);
  check(await enroll(course),a);
  await deny(()=>enroll(course,student,'2099-02-01'),'23505');
  check(await value('select count(*)::int from academy_private.enrollments'),2);
  check(await value('select count(*)::int from academy_private.enrollments where member_id=$1',twin),0);
  await login(member[0]);
  await deny(()=>enroll(course));
  // 기존 관리자 예외와 신규 담당 반 판정을 동일 로그인으로 비교한다.
  check(await value('select academy_private.can_teach($1)',course),true);
  check(await review(course,a),false);
  await db.query('insert into academy_private.staff values($1,$2)',[course,member[0]]);
  check(await review(course,a),true);
  check(await review(second,b),false);
  check(await review(course,b),false);
  await db.query('update operations_private.staff set active=false where id=$1',[staff[0]]);
  check(await review(course,a),false);
  check(await allowed('assign',staff[1]),false);
  await db.query('update operations_private.staff set active=true where id=$1',[staff[0]]);
  await db.query("update academy_private.enrollments set ends_on='2025-01-02' where id=$1",[a]);
  check(await review(course,a),false);
  await db.query("update academy_private.enrollments set ends_on='2099-01-01',status='revoked' where id=$1",[a]);
  check(await review(course,a),false);
  await login(member[2]);await deny(()=>enroll(course),'23505');
  await db.query("update monc_access.grants set revoked_at=now() where capability='register'");
  check(await allowed('register'),false);
  await db.query("update monc_access.grants set granted_at=now()-interval '2 days',expires_at=now()-interval '1 day' where capability='card'");
  check(await allowed('card'),false);
  check(await value('select count(*)::int from operations_private.staff where legacy_key is not null'),0);
  check(await value('select count(*)::int from academy_private.enrollments where legacy_id is not null'),0);
  console.log('PASS:',n,'개 몬크 계정·직원 권한·수강 등록 검사');
} catch(e){console.error(e.message,e.detail||'',e.where||'',e.stack?.slice(-420));process.exitCode=1}
finally {await db.close()}
