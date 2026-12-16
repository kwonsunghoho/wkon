import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

// 실제 시각을 바꾸지 않고 한국 날짜와 기수 개강일을 이동해 주차를 재현한다.
export async function checkWeekRelease({ db, json, as, api, ids, yes, deny }) {
  const [admin,student] = ids;
  await db.exec('reset role');
  const today = await json("select (now() at time zone 'Asia/Seoul')::date::text j");
  const date = n => new Date(Date.parse(today)+86400000*n).toISOString().slice(0,10);
  const program = await json(`insert into wonder_private.programs(slug,name,phase,policy)
    values('weekly-release','공개 검증','finished',jsonb_build_object('training_start',$1::date,'weeks',4,'report_deadlines','[]'::jsonb))
    returning id j`,[date(-7)]);
  const course = await json("insert into academy_private.courses(title) values('공개 검증') returning id j");
  const group = await json("insert into wonder_private.groups(program_id,kind,name,capacity,course_id) values($1,'class','연습반',8,$2) returning id j",[program,course]);
  const enrollment = await json(`insert into academy_private.enrollments(course_id,member_id,display_name,starts_on,ends_on)
    values($1,$2,'연습생',$3,$4) returning id j`,[course,student,date(-7),date(20)]);
  const app = await json('insert into wonder_private.applications(program_id,member_id,class_id,enrollment_id) values($1,$2,$3,$4) returning id j',[program,student,group,enrollment]);
  const task = (n,title,kind='text') => json(`insert into academy_private.tasks(course_id,title,prompt,kind,due_at)
    values($1,$2,$2,$3,($4::date+time '23:59') at time zone 'Asia/Seoul') returning id j`,[course,title,kind,date(n)]);
  const former=await task(-1,'지난 주'), current=await task(6,'이번 주'), future=await task(7,'다음 주'), video=await task(8,'미공개 영상','video');
  for(let i=0;i<31;i++) await task(15,'4주차 '+i);
  const work = await json('insert into academy_private.work(task_id,enrollment_id) values($1,$2) returning id j',[video,enrollment]);
  const media = await json(`insert into academy_private.media(owner_id,work_id,scope,bucket,object_path,name,mime,bytes,status,expires_at)
    values($1,$2,'academy','academy-media','week-release-test','연습','video/mp4',30,'ready',now()+interval '1 day') returning id j`,[student,work]);
  const version = await json("insert into academy_private.versions(work_id,number,body,media_id,request_id,late) values($1,1,'검증',$2,gen_random_uuid(),false) returning id j",[work,media]);
  const post = await json("insert into wonder_private.feed_posts(app_id,class_id,enrollment_id,day) values($1,$2,$3,$4) returning id j",[app,group,enrollment,date(8)]);
  const share = await json('insert into wonder_private.feed_shares(post_id,task_id,version_id) values($1,$2,$3) returning id j',[post,video,version]);
  const academy=(action,args={})=>json('select public.academy_api($1,$2::jsonb) j',[action,JSON.stringify({enrollment_id:enrollment,...args})]);
  const feed=(n,action='list',args={})=>json('select public.wonder_feed($1,$2::jsonb) j',[action,JSON.stringify({app,class:group,day:date(n),...args})]);
  const getMedia=()=>json('select public.wonder_feed_media($1,$2) j',[student,share]);
  const train=()=>api('training',{app});
  const idsFor=rows=>rows.map(t=>t.id);
  await as(admin);
  const full=await train();
  assert.equal(full.tasks.length,35);
  assert.equal((await api('training_class',{program,class:group})).students[0].tasks.length,35);
  await as(student);
  const result=await train();
  assert.deepEqual(idsFor(result.tasks),[former,current]);
  assert.equal(result.training_videos.length,0);
  for(const k of ['eligible','tasks_total','tasks_done']) assert.equal(result[k],full[k]);
  yes(!JSON.stringify(result).includes('다음 주'),'학생 응답의 미래 과제·영상 제외 및 집계 유지');
  const list = await academy('tasks');
  assert(list.mission_now);
  assert.deepEqual(idsFor(list.items),[current,former]);
  yes((await feed(6)).tasks[0].id===current && (await feed(-1)).tasks[0].id===former,'이번 주 전체와 과거 주차 열람');
  const closed=async fn=>assert.rejects(fn,e=>e.code==='42501' && e.message.includes('mission_unreleased'));
  await closed(()=>academy('open',{task_id:future}));
  await closed(()=>academy('draft',{work_id:work,body:'검증',revision:0}));
  await closed(()=>academy('submit',{work_id:work,media_id:media,request_id:randomUUID(),revision:0}));
  await closed(()=>academy('media_read',{id:media}));
  await closed(()=>feed(7));
  await closed(()=>feed(8,'share',{task:video,version}));
  await closed(()=>feed(8,'comment',{post,request:randomUUID(),body:'댓글'}));
  await as(null,'service_role');
  yes(!(await getMedia()),'공개 전 영상 직접 접근 차단');
  await db.exec('reset role');
  yes(!(await json('select exists(select 1 from academy_private.work where task_id=$1) j',[future])),'비공개 과제 열기 시 초안 생성 방지');
  await deny(()=>as(student).then(()=>json("select wonder_private.training_records('training',$1::jsonb,$2) j",[JSON.stringify({app}),student])),'내부 원장 우회 차단');
  await db.exec('reset role');
  const start=async n=>db.query("update wonder_private.programs set policy=jsonb_set(policy,'{training_start}',to_jsonb($1::date)) where id=$2",[date(n),program]);
  await start(1);
  await as(student);assert.equal((await train()).tasks.length,0);
  await db.exec('reset role');
  await start(-6);
  await as(student);
  assert.equal((await train()).tasks.length,1);
  await db.exec('reset role');
  await start(-7);
  await as(student);assert.equal((await train()).tasks.length,2);
  await db.exec('reset role');
  // 과제와 기존 공유를 다음 공개 주차 안으로 옮겨 원본 복구 및 별도 예약 작업 불필요 확인
  await db.query("update academy_private.tasks set due_at=due_at-interval '7 days' where id in ($1,$2)",[future,video]);
  await db.query("update wonder_private.feed_posts set day=$1 where id=$2",[date(1),post]);
  await as(student);
  assert.equal((await academy('open',{task_id:future})).task.id,future);
  assert.equal((await train()).training_videos.length,1);
  assert.equal((await feed(1)).posts.length,1);
  await as(null,'service_role');assert.equal((await getMedia()).bytes,30);
  await db.exec('reset role');
  const other=await json("insert into academy_private.courses(title) values('일반 수업') returning id j");
  assert.equal(await json('select wonder_private.mission_released($1,$2) j',[other,date(31)]),true);
  const normal=await json("insert into academy_private.enrollments(course_id,member_id,display_name,starts_on) values($1,$2,'수강생',$3) returning id j",[other,student,date(0)]);
  const normalTask=await json("insert into academy_private.tasks(course_id,title,kind,due_at) values($1,'일반 과제','text',now()+interval '31 days') returning id j",[other]);
  await as(student);
  const regular=await academy('tasks',{enrollment_id:normal});
  assert.equal(regular.mission_now,undefined);
  assert.deepEqual(idsFor(regular.items),[normalTask]);
  assert.equal((await academy('open',{enrollment_id:normal,task_id:normalTask})).task.id,normalTask);
  await db.exec('reset role');
  assert.equal(await json("select wonder_private.mission_week_start('2026-12-29','2027-01-05')::text j"),'2027-01-05');
  for(const [utc,visible] of [['2027-01-04T14:59:59.999Z',false],['2027-01-04T15:00:00Z',true]]){
    assert.equal(await json(`select wonder_private.mission_week_start('2026-12-29','2027-01-11')
      <= ($1::timestamptz at time zone 'Asia/Seoul')::date j`,[utc]),visible);
  }
  yes(true,'화요일 개강 기준 한국 자정 직전과 정각 공개');
  yes(true,'개강 전·연말 경계·주차 자동 공개·일반 수업 유지');
}
