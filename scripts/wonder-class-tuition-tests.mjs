import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

export async function checkTuition({db,as,ids,q,json,yes,deny}) {
  await db.exec('reset role');
  await db.exec(await readFile('supabase/migrations/20261222121855_wonder_class_tuition.sql','utf8'));
  const [admin,student,other,teacher]=ids;
  const program=await json("insert into wonder_private.programs(slug,name,policy) values('tuition-test','수강료 검증',jsonb_build_object('tuition',490000)) returning id j");
  const course=await json("insert into academy_private.courses(title) values('수강료 검증') returning id j");
  const group=await json("insert into wonder_private.groups(program_id,kind,name,capacity,course_id) values($1,'class','검증반',4,$2) returning id j",[program,course]);
  await q("insert into wonder_private.class_teachers(group_id,member_id) values($1,$2)",[group,teacher]);
  const rows=[];
  for(const user of [student,other,ids[4]]) {
    const enrollment=await json("insert into academy_private.enrollments(course_id,member_id,display_name,starts_on,ends_on) values($1,$2,'검증',current_date,current_date+40) returning id j",[course,user]);
    const app=await json("insert into wonder_private.applications(program_id,member_id,draft,version,class_id,enrollment_id,final_result) values($1,$2,'{}',1,$3,$4,'passed') returning id j",[program,user,group,enrollment]);
    rows.push({program,group,enrollment,app,amount:'490000'});
  }
  const [card,bank,invite]=rows;
  await q("update wonder_private.applications set tuition_pay='confirmed' where id=$1",[bank.app]);
  await q("update wonder_private.applications set version=0,final_at=now(),direct_joined_at=now() where id=$1",[invite.app]);
  const event=(app,action,detail)=>q('insert into wonder_private.events(program_id,app_id,action,detail) values($1,$2,$3,$4)',[program,app,action,{kind:'tuition',...detail}]);
  await event(card.app,'tuition_payment_plan',{method:'card',planned_on:'2027-01-05',value:'pending'});
  await event(bank.app,'tuition_method',{method:'transfer',value:'confirmed'});
  const call=(p)=>json('select public.wonder_class_tuition($1,$2) j',[p?'confirm':'list',p||{program}]);
  await as(null,'anon');await deny(()=>call(),'비로그인 결제 목록 차단');
  for(const u of [student,teacher]){
    await as(u);await deny(()=>call(),'학생·강사 결제 목록 차단');
    await deny(()=>call({...invite,revision:'0',method:'card'}),'학생·강사 수강료 처리 차단');
  }
  await as(admin);
  const {items,amount}=await call();
  assert.equal(amount,'490000');
  yes(items[card.app].method==='card' && items[card.app].planned==='2027-01-05' && items[bank.app].method==='transfer' && !items[bank.app].can_confirm,'카드 예정과 계좌이체 완료 구분');
  assert.equal(items[invite.app].method,null);
  const args={...card,method:'card',revision:items[card.app].revision};
  for(const wrong of [{revision:'0'},{amount:0},{group:program},{enrollment:bank.enrollment},{method:'invalid'},{program:group}]){
    await deny(()=>call({...args,...wrong}),'오래된 명단·금액·잘못된 요청 차단');
  }
  const saved=(await call(args)).items[card.app];
  yes(saved.status==='confirmed' && saved.method==='card' && !saved.planned && !saved.can_confirm,'완료 후 예정일과 처리 버튼 해제');
  await deny(()=>call(args),'이미 저장한 수강료 중복 처리 차단');
  await deny(()=>call({...bank,method:'card',revision:items[bank.app].revision}),'기존 계좌이체 보호');
  const direct=(await call({...invite,method:'transfer',revision:'0'})).items[invite.app];
  yes(direct.method==='transfer' && direct.status==='confirmed','직접 초대 학생도 확인 가능');
  await db.exec('reset role');
  const audit=await q("select actor,detail from wonder_private.events where app_id=$1 and action='payment'",[card.app]);
  yes(audit.length===1 && audit[0].actor===admin && audit[0].detail.method==='card','저장한 관리자와 수단을 한 번 기록');
  const record=await json("select to_jsonb(a) j from wonder_private.applications a where id=$1",[card.app]);
  assert.ok(record.entry_pay==='pending' && record.enrollment_id===card.enrollment && record.class_id===group && !record.refund_state);
}
