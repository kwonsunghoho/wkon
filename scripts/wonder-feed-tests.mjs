// 메모리 DB의 가상 반으로 학생 공유와 공식 판정이 서로 영향을 주지 않는지 확인한다.
import { randomUUID } from 'node:crypto';
export async function checkDailyFeed({ db, json, q, as, ids, yes, deny }) {
  await db.exec('reset role');
  const program = await json(`insert into wonder_private.programs(slug,name,phase,policy)
    values('feed-test','피드 검증','finished','{}') returning id j`);
  const course = await json("insert into academy_private.courses(title) values('피드 검증') returning id j");
  const group = () => json(`insert into wonder_private.groups(program_id,kind,name,capacity,course_id)
    values($1,'class','연습',5,$2) returning id j`, [program, course]);
  const first = await group(), second = await group();
  const day = await json("select (now() at time zone 'Asia/Seoul')::date::text j");
  const students = [];
  for (const id of ids.slice(1, 4)) {
    const enrollment = await json(`insert into academy_private.enrollments(course_id,member_id,display_name,starts_on,ends_on)
      values($1,$2,'수강생',$3::date-2,$3::date+2) returning id j`, [course, id, day]);
    const cls = students.length === 2 ? second : first;
    const app = await json(`insert into wonder_private.applications(program_id,member_id,class_id,enrollment_id)
      values($1,$2,$3,$4) returning id j`, [program, id, cls, enrollment]);
    students.push({ id, enrollment, app, cls });
  }
  const [author, peer, outside] = students;
  const feed = async (who, action, args = {}) => {
    await as(who.id);
    return json('select public.wonder_feed($1,$2) j', [action, JSON.stringify({
      app: who.app, class: who.cls, day, ...args,
    })]);
  };
  const task = await json(`insert into academy_private.tasks(course_id,title,kind,due_at)
    values($1,'과제','video',now()) returning id j`, [course]);
  const work = await json(`insert into academy_private.work(task_id,enrollment_id,state)
    values($1,$2,'submitted') returning id j`, [task, author.enrollment]);
  const media = await json(`insert into academy_private.media(owner_id,work_id,scope,bucket,object_path,name,mime,bytes,status,expires_at)
    values($1,$2,'academy','academy-media','비공개경로','연습','video/mp4',30,'ready',now()+interval '1 day') returning id j`,
    [author.id, work]);
  const version = await json(`insert into academy_private.versions(work_id,number,body,media_id,request_id,submitted_at,late)
    select $1,1,'개인 메모',$2,gen_random_uuid(),due_at,false from academy_private.tasks where id=$3 returning id j`,
    [work, media, task]);
  const initial = await feed(author, 'list');
  yes(initial.posts.length === 0 && initial.tasks[0].status === 'submitted', '마감 정각 제출·공유 기본 꺼짐');
  await deny(() => feed(peer, 'share', { task, version }), '타인의 버전을 공유할 수 없음');
  await deny(() => feed(peer, 'notice', { body:'변경' }), '학생의 공지 변경 차단');
  const item = await feed(author, 'share', { task, version });
  yes((await feed(author, 'share', { task, version })).share === item.share, '공유 요청 중복 방지');
  const view = await feed(peer, 'list');
  yes(view.posts.length === 1 && !/개인 메모|비공개경로|refund|reviews/.test(JSON.stringify(view)), '반 공유 범위');
  await deny(() => q('select * from wonder_private.feed_visible'), '공유 경로 직접 열람 차단');
  const mediaCheck = (who) => json('select public.wonder_feed_media($1,$2) j', [who.id, item.share]);
  await deny(() => mediaCheck(peer), '학생의 중계 함수 직접 호출 차단');
  await as(null, 'service_role');
  yes((await mediaCheck(peer)).bytes === 30 && !(await mediaCheck(outside)), '파일 중계에서 같은 반만 허용');
  const msg = { post: item.post, request: randomUUID(), body: '의견' };
  await deny(() => feed(outside, 'comment', msg), '다른 반 댓글 차단');
  await feed(peer, 'comment', msg);
  await feed(peer, 'comment', msg);
  yes((await feed(author, 'list')).posts[0].comments.length === 1, '댓글 재시도 중복 방지');
  await db.exec('reset role');
  await q(`insert into academy_private.versions(work_id,number,body,media_id,request_id,submitted_at,late)
    values($1,2,'새 개인 메모',$2,gen_random_uuid(),now()+interval '1 hour',true)`, [work, media]);
  const updated = await feed(author, 'list');
  yes(updated.tasks[0].status === 'submitted' && updated.mine[0].shared_version === version &&
    updated.mine[0].version !== version, '재제출 시 최초 시각·동의한 버전 유지');
  await feed(author, 'withdraw', item);
  const after = await feed(author, 'list');
  yes(!after.posts.length && after.tasks[0].submitted_at === initial.tasks[0].submitted_at, '철회 뒤 공식 제출 유지');
  await as(null, 'service_role');
  yes(!(await mediaCheck(peer)), '철회한 파일 주소 사용 차단');
  await deny(() => feed(peer, 'comment', msg), '철회한 글 댓글 차단');
  await feed(author, 'share', { task, version: updated.mine[0].version });
  await db.exec('reset role');
  await q('update wonder_private.applications set class_id=$1 where id=$2', [second, author.app]);
  yes(!(await feed(peer, 'list')).posts.length && !(await feed(outside, 'list')).posts.length, '반 이동 시 양쪽 모두 종전 공유 비공개');
  await db.exec('reset role');
}
