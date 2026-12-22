import { readFile } from 'node:fs/promises';
import assert from 'node:assert/strict';

export async function checkQR({db,as,ids,q,json,yes,deny,api}) {
  await db.exec('reset role');
  await db.exec(await readFile('supabase/migrations/20261222114605_wonder_attendance_qr.sql','utf8'));
  const [admin,student,other,teacher,peer]=ids;
  const program=await json("insert into wonder_private.programs(slug,name,policy) values('qr-test','출석 검증',jsonb_build_object('training_start',current_date-1,'weeks',1)) returning id j");
  const course=await json("insert into academy_private.courses(title) values('출석 검증') returning id j");
  const group=await json("insert into wonder_private.groups(program_id,kind,name,capacity,course_id) values($1,'class','1반',9,$2) returning id j",[program,course]);
  await q('insert into wonder_private.class_teachers(group_id,member_id) values($1,$2)',[group,teacher]);
  async function enroll(user) {
    const e=await json("insert into academy_private.enrollments(course_id,member_id,display_name,starts_on,ends_on) values($1,$2,'테스트',current_date-1,current_date+1) returning id j",[course,user]);
    return json("insert into wonder_private.applications(program_id,member_id,draft,version,class_id,enrollment_id,final_result) values($1,$2,'{}',1,$3,$4,'passed') returning id j",[program,user,group,e]);
  }
  const app=await enroll(student), app2=await enroll(peer);
  const session=await json("insert into wonder_private.class_sessions(id,group_id,starts_at,title) values(gen_random_uuid(),$1,now()-interval '5 minutes','1주차') returning id j",[group]);
  const call=(act,ticket=null,sid=null)=>json('select public.wonder_attendance_qr($1,$2,$3) j',[act,sid,ticket]);
  const open=()=>call('open',null,session);
  await as(null,'anon');
  await deny(open,'비로그인 QR 차단');
  await as(student);
  await deny(open,'학생의 QR 발급 차단');
  await deny(()=>q('select * from wonder_private.attendance_windows'),'발급 정보 비공개');
  await as(teacher);
  const {code,expires,now}=await open();
  yes(Date.parse(expires)-Date.parse(now)===600000,'담당 선생님 발급 10분');
  await as(admin);
  assert.equal((await open()).code,code);
  await as(other);
  await deny(()=>call('attend',code),'미배정 회원 출석 차단');
  await deny(()=>call('close',code,session),'권한 없는 종료 차단');
  await as(student);
  assert.equal((await call('preview',code)).status,null);
  assert.equal((await call('attend',code)).status,'present');
  assert.equal((await call('attend',code)).status,'present');
  await as(peer);
  assert.equal((await call('attend',code)).status,'present');
  await as(teacher);
  yes((await call('status',code,session)).present===2,'공통 QR의 두 학생 출석과 중복 방지');
  const save=(revision,changes)=>api('training_attendance_save',{program,class:group,session,revision,changes});
  await deny(()=>save(1,[{app,status:'absent'}]),'동시 저장 충돌 방지');
  await save(3,[{app,status:'absent'},{app:app2,status:'excused',reason:'사유'}]);
  await as(student);
  assert.equal((await call('attend',code)).status,'absent');
  await as(peer);
  assert.equal((await call('attend',code)).status,'excused');
  await as(teacher);
  await call('close',code,session);
  const next=await open();
  assert.notEqual(next.code,code);
  await call('close',code,session);
  await as(student);
  await deny(()=>call('attend',code),'종료된 QR 재사용 차단');
  assert.equal((await call('preview',next.code)).status,'absent');
  await db.exec('reset role');
  assert.equal(await json("select count(*)::int j from wonder_private.events where program_id=$1 and action='qr_attendance'",[program]),2);
  await q("update wonder_private.attendance_windows set expires_at=now()-interval '1 second' where session_id=$1",[session]);
  await as(student);
  await deny(()=>call('attend',next.code),'만료 직후 차단');
  for(const [delta,cancelled] of [['1 hour',false],['-2 hours',false],['-1 hour',true],['-119 minutes',false]]) {
    await db.exec('reset role');
    await q('update wonder_private.class_sessions set starts_at=now()+$2::interval,cancelled=$3 where id=$1',[session,delta,cancelled]);
    await as(teacher);
    if(delta==='-119 minutes') {
      const end=await open();
      yes(Date.parse(end.expires)-Date.parse(end.now)<=60000,'수업 종료 시각 우선');
    } else await deny(open,'수업 전·종료·휴강 차단');
  }
  await db.exec('reset role');
  const manual = await json("insert into wonder_private.class_sessions(id,group_id,starts_at,title) values(gen_random_uuid(),$1,now()-interval '3 hours','수동 출석') returning id j",[group]);
  await as(teacher);
  await deny(()=>call('open',null,manual),'종료된 수업의 QR 차단');
  const saved = await api('training_attendance_save',{program,class:group,session:manual,revision:1,changes:[{app,status:'present'}]});
  const roster = await api('training_class',{program,class:group,session:manual});
  yes(saved.count===1 && roster.attendance.find(x=>x.app===app)?.status==='present','QR 없이 담당 선생님이 수업 종료 후 직접 출석 저장');
  await db.exec('reset role');
}
