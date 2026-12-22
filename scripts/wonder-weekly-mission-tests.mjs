import assert from 'node:assert/strict';

export async function checkWeeklyMission({db,as,ids,q,json,yes,deny,api}) {
  await db.exec('reset role');
  const [admin,student]=ids;
  const old=await json("select id j from wonder_private.programs where slug='wonder-1'");
  await q("update wonder_private.programs set slug='saved-weekly' where id=$1",[old]);
  const program=await json("insert into wonder_private.programs(slug,name,policy) values('wonder-1','검증',jsonb_build_object('training_start','2027-01-05','weeks',6,'refund',490000)) returning id j");
  const course=await json("insert into academy_private.courses(title) values('주간 검증') returning id j");
  const group=await json("insert into wonder_private.groups(program_id,kind,name,capacity,course_id) values($1,'class','1반',9,$2) returning id j",[program,course]);
  const en=await json("insert into academy_private.enrollments(course_id,member_id,display_name,starts_on,ends_on) values($1,$2,'검증','2027-01-05','2027-02-22') returning id j",[course,student]);
  const app=await json("insert into wonder_private.applications(program_id,member_id,draft,version,class_id,enrollment_id,final_result,tuition_pay) values($1,$2,'{}',1,$3,$4,'passed','confirmed') returning id j",[program,student,group,en]);
  const progress=()=>json('select wonder_private.progress(a,g) j from wonder_private.applications a join wonder_private.programs g on g.id=a.program_id where a.id=$1',[app]);
  for (const [dates,due] of [
    [['01-05','01-12','01-19','01-26','02-02','02-16'],['01-11','01-18','01-25','02-01','02-15','02-22']],
    [['01-09','01-16','01-23','01-30','02-13','02-20'],['01-15','01-22','01-29','02-12','02-19','02-26']]
  ]) {
    await q("delete from wonder_private.class_sessions where group_id=$1",[group]);
    await q("insert into wonder_private.class_sessions(id,group_id,starts_at,title) select gen_random_uuid(),$1,('2027-'||d||' 15:00+09')::timestamptz,'주간 검증' from unnest($2::text[]) d",[group,dates]);
    const data=await progress();
    assert.deepEqual(data.weeks.map(x=>new Date(Date.parse(x.deadline)+32400000).toISOString().slice(5,23)),due.map(d=>d+'T23:59:59.999'));
  }
  // 토요일반은 일반 수강 종료 후에도 주간 미션 기한까지 본인의 작성과 정정이 가능하다.
  await q("delete from wonder_private.class_sessions where group_id=$1",[group]);
  await q("insert into wonder_private.class_sessions(id,group_id,starts_at,title) select gen_random_uuid(),$1,now()-interval '4 days'-j*interval '7 days','검증' from generate_series(0,5)j",[group]);
  await q("update academy_private.enrollments set starts_on=current_date-50,ends_on=current_date-2 where id=$1",[en]);
  await as(student);
  const report={summary:'수업 정리',review:'후기',change:'변화',goal:'목표'};
  await api('report',{app,week:6,report});
  await api('report',{app,week:6,report:{...report,goal:'목표 수정'}});
  await db.exec('reset role');
  yes((await progress()).reports===1,'수강 종료 뒤 기한 내 주간 미션 제출과 재제출은 한 번만 인정');
  await q("delete from wonder_private.weeks where app_id=$1",[app]);
  // 지난 기수 상황을 만들어 각 조건을 하나씩 바꾸고 실제 승인 경로를 검증한다.
  await q("update wonder_private.programs set policy=policy||jsonb_build_object('training_start','2023-01-01') where id=$1",[program]);
  await q("update academy_private.enrollments set starts_on='2023-01-01',ends_on='2023-02-11' where id=$1",[en]);
  await q('delete from wonder_private.class_sessions where group_id=$1',[group]);
  await q("insert into wonder_private.class_sessions(id,group_id,starts_at,title) select gen_random_uuid(),$1,'2023-01-07 14:00+09'::timestamptz+j*interval '7 days','과거 수업' from generate_series(0,5)j",[group]);
  await q("insert into wonder_private.session_attendance(session_id,app_id,status) select id,$1,'present' from wonder_private.class_sessions where group_id=$2",[app,group]);
  await q("insert into wonder_private.weeks(app_id,week,report,report_at) select $1,n,'{}',due_at from generate_series(1,6) n cross join lateral wonder_private.weekly_window($2,n,6)",[app,group]);
  await as(admin);
  const task=(await json("select public.academy_api('create_task',$1) j",[JSON.stringify({course_id:course,title:'필수 데일리',kind:'text',due_at:'2023-01-08T00:00:00Z'})])).id;
  const approve=()=>api('refund',{app,value:'approved'});
  await deny(approve,'데일리 미제출 차단');
  await api('task_exception',{app,task,reason:'검증'});
  await db.exec('reset role');
  yes((await progress()).eligible,'토요일반 수강 종료 뒤 마지막 주간 미션 기한 내 제출 인정');
  await q("update wonder_private.weeks set report_at=report_at+interval '1 microsecond' where app_id=$1 and week=6",[app]);
  await as(admin);
  await deny(approve,'마감 다음날 0시부터 주간 미션 미인정');
  await db.exec('reset role');
  await q("update wonder_private.weeks set report_at=report_at-interval '1 second' where app_id=$1 and week=6",[app]);
  await q("update wonder_private.session_attendance set status='absent' where app_id=$1 and session_id=(select id from wonder_private.class_sessions where group_id=$2 limit 1)",[app,group]);
  await as(admin);
  await deny(approve,'결석 1회 환급 차단');
  await db.exec('reset role');
  await q("update wonder_private.session_attendance set status='present' where app_id=$1",[app]);
  await as(admin);
  await approve();
  await db.exec('reset role');
  await q("update wonder_private.programs set slug='weekly-verified' where id=$1",[program]);
  await q("update wonder_private.programs set slug='wonder-1' where id=$1",[old]);
}
