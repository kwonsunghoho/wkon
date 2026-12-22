// 메모리 DB의 가상 반으로 학생 공유와 공식 판정이 서로 영향을 주지 않는지 확인한다.
import { randomUUID } from 'node:crypto';
export async function checkDailyFeed({ db, json, q, as, ids, yes, deny, teacherChecks }) {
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
  const parent=(await feed(peer,'list')).posts[0].comments[0].id;
  const reply=(post,parent)=>({post,parent,body:'답글',request:randomUUID()});
  await deny(()=>feed(author,'comment',reply(item.post,parent)),'영상 미션이 아닌 과제에 답글 제한');
  const timed = { ...msg, request:randomUUID(), clip:item.share, second:13 };
  await deny(()=>feed(peer,'comment',timed),'일반 영상은 기존 댓글만 허용');
  await db.exec('reset role');
  await q("update academy_private.tasks set title='1분 자기소개 (가로모드)' where id=$1",[task]);
  const academy = (act,p) => json('select public.academy_api($1,$2) j',[act,JSON.stringify(p)]);
  const openIntro = {task_id:task,enrollment_id:author.enrollment};
  await as(author.id);
  yes((await academy('open',openIntro)).task.intro_app===author.app,'본인 자기소개 반 피드 연결');
  yes((await academy('tasks',{enrollment_id:author.enrollment})).items[0].intro,'학생 목록 촬영 유형');
  await as(ids[0]);
  yes(!(await academy('queue',{course_id:course})).items.length,'강사 검토 목록 제외');
  await deny(()=>academy('open',openIntro),'강사 자기소개 원고·제출본 열람 제한');
  await deny(()=>academy('media_read',{id:media}),'강사 직접 재생 제한');
  await deny(()=>academy('review_save',{work_id:work,version_id:version,body:'피드백'}),'강사 코멘트 차단');
  await deny(()=>feed(outside,'comment',timed),'타 반 시점 댓글 차단');
  await deny(()=>feed(peer,'comment',{...timed,second:61}),'60초 초과 차단');
  await deny(()=>feed(peer,'comment',{...timed,clip:randomUUID()}),'다른 영상 연결 차단');
  await feed(peer,'comment',timed);
  const ownFeed=await feed(author,'list');
  yes(ownFeed.tasks[0].intro,'반 피드 촬영 진입');
  const post=ownFeed.posts[0];
  yes(post.items[0].intro && post.comments.some(c=>c.clip===item.share && c.second===13),'같은 반 시점 댓글');
  await db.exec('reset role');
  const rootId=post.comments.find(c=>c.clip===item.share).id;
  const introReply=reply(item.post,rootId);
  await deny(()=>feed(outside,'comment',introReply),'다른 반의 답글 차단');
  await deny(()=>feed(author,'comment',{...introReply,clip:item.share,second:11}),'답글 시점 변경 차단');
  await feed(author,'comment',introReply);
  await feed(author,'comment',introReply);
  await feed(author,'comment',reply(item.post,parent));
  const replies=(await feed(peer,'list')).posts[0].comments.filter(c=>c.parent);
  yes(replies.length===2 && replies.some(c=>c.parent===parent && !c.clip) &&
    replies.some(c=>c.parent===rootId && c.clip===item.share && c.second===13),'일반 댓글·자기소개 장면 답글과 중복 방지');
  await deny(()=>feed(peer,'comment',reply(item.post,replies[0].id)),'다단계 답글 차단');
  await db.exec('reset role');
  const next=await json("insert into academy_private.tasks(course_id,title,kind,due_at) values($1,'1분 자기소개','video',now()+interval '5 minutes') returning id j",[course]);
  await as(author.id);
  const later=(await academy('open',{...openIntro,task_id:next})).task;
  yes(later.previous.body==='개인 메모' && later.first_clip.media_id===media,'직전 원고와 첫 영상');
  await as(peer.id);
  yes(!(await academy('open',{task_id:next,enrollment_id:peer.enrollment})).task.previous,'다른 학생 원고 분리');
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
  await as(peer.id);
  const opened = await academy('open',{task_id:next,enrollment_id:peer.enrollment});
  const submission = {work_id:opened.work.id,revision:opened.work.revision,request_id:randomUUID(),body:'본인만 볼 원고'};
  const ticket=await academy('media_prepare',{work_id:submission.work_id,name:'자기소개.mp4',mime:'video/mp4',bytes:42});
  submission.media_id=ticket.id;
  await deny(()=>academy('submit',submission),'업로드 미완료 제출 차단');
  await db.exec('reset role');
  await q("insert into storage.objects(bucket_id,name,metadata) values('academy-media',$1,$2)",[ticket.object_path,{size:42,mimetype:'video/mp4'}]);
  await as(peer.id);
  await academy('media_finish',{id:ticket.id});
  yes(opened.task.feed_class===first,'학생에게 자동 공유 대상 반 안내');
  await deny(()=>academy('submit',submission),'자동 공유 안내 전 구버전 화면 차단');
  await deny(()=>academy('submit',{...submission,feed_class:second}),'다른 반에 공유 금지');
  submission.feed_class=opened.task.feed_class;
  const sent=await academy('submit',submission);
  yes(sent.ok && (await academy('submit',submission)).id===sent.id,'제출 재전송은 한 건으로 확정');
  await deny(()=>academy('submit',{...submission,request_id:randomUUID()}),'제출 후 재촬영본 중복 확정 차단');
  const afterSubmit=await feed(peer,'list',{day:new Date(Date.parse(opened.task.due_at)+32400000).toISOString().slice(0,10)});
  const introDay=afterSubmit.day;
  const introPost=afterSubmit.posts.find(p=>p.own);
  yes(afterSubmit.tasks.some(t=>t.id===next&&t.status==='submitted') && introPost?.items.length===1,'제출과 영상 자동 공유 및 재전송 중복 방지');
  const neighbor=await feed(author,'list',{day:introDay});
  yes(neighbor.posts.some(p=>p.items.some(i=>i.id===introPost.items[0].id)) && !JSON.stringify(neighbor).includes('본인만 볼 원고'),'동급생에게 영상만 공개');
  yes(!(await feed(outside,'list',{day:introDay})).posts.length,'다른 반 영상 차단');
  await feed(peer,'withdraw',{share:introPost.items[0].id,day:introDay});
  await academy('submit',submission);
  const withdrawn=await feed(peer,'list',{day:introDay});
  yes(!withdrawn.posts.some(p=>p.own) && withdrawn.tasks.some(t=>t.id===next&&t.status==='submitted'),'재시도해도 철회 유지 및 제출 인정');
  await db.exec('reset role');
  const full=await json("insert into academy_private.tasks(course_id,title,kind,due_at) values($1,'전신 답변 영상','video',now()) returning id j",[course]);
  const openFull={...openIntro,task_id:full};
  await as(author.id);
  const personal=await academy('open',openFull);
  yes(personal.task.fullbody && !personal.task.previous && personal.task.intro_app===author.app,'전신 파일 전용 화면·자기소개 원고 분리');
  const answer=await academy('media_prepare',{work_id:personal.work.id,name:'answer.mp4',mime:'video/mp4',bytes:42});
  await db.exec('reset role');
  await q("insert into storage.objects(bucket_id,name,metadata) values('academy-media',$1,$2)",[answer.object_path,{size:42,mimetype:'video/mp4'}]);
  await as(author.id);
  await academy('media_finish',{id:answer.id});
  const uploaded=await academy('submit',{feed_class:personal.task.feed_class,work_id:personal.work.id,revision:personal.work.revision,request_id:randomUUID(),media_id:answer.id,body:''});
  const own=await feed(author,'list');
  yes(uploaded.ok && own.tasks.some(t=>t.fullbody && t.id===full) && own.posts[0].items.some(t=>t.fullbody),'전신 영상도 같은 날 게시글에 자동 공유');
  await as(ids[0]);
  yes(!(await academy('queue',{course_id:course})).items.length,'전신 강사 목록 제외');
  await deny(()=>academy('open',openFull),'전신 강사 열람 거부');
  await deny(()=>academy('media_read',{id:answer.id}),'전신 강사 재생 거부');
  await deny(()=>academy('review_save',{work_id:personal.work.id,version_id:uploaded.id,body:'피드백'}),'전신 강사 의견 거부');
  const shared={post:own.posts[0].id,share:own.posts[0].items.find(t=>t.fullbody).id};
  const comment={...msg,post:shared.post,request:randomUUID(),clip:shared.share,second:75};
  await deny(()=>feed(outside,'comment',comment),'전신 타 반 댓글 차단');
  await deny(()=>feed(peer,'comment',{...comment,second:-1}),'음수 시각 차단');
  await feed(peer,'comment',comment);
  const both=(await feed(peer,'list')).posts[0];
  yes(both.items.some(t=>t.intro) && both.items.some(t=>t.fullbody && t.id===shared.share)
    && both.comments.some(c=>c.clip===shared.share && c.second===75),'같은 날 두 영상 구분·1분 15초 댓글');
  const answerRoot=both.comments.find(c=>c.clip===shared.share).id;
  if (teacherChecks) {
    await db.exec('reset role');
    const [lead,co,other]=ids.slice(4,7);
    await q('insert into wonder_private.class_teachers(group_id,member_id) values($1,$2),($1,$3),($4,$5)',[first,lead,co,second,other]);
    const teacher=async(id,action='teacher_list',args={})=>{
      await as(id);
      return json('select public.wonder_feed($1,$2) j',[action,JSON.stringify({program,class:first,day,...args})]);
    };
    const play=async(id,share=both.items.find(t=>t.intro).id)=>{
      await as(null,'service_role');
      return json('select public.wonder_feed_media($1,$2) j',[id,share]);
    };
    const stats=async()=>JSON.stringify((await teacher(lead,'desk')).feedback);
    const initialStats=await stats();
    const root={post:shared.post,body:'자세 피드백',request:randomUUID(),clip:shared.share,second:73};
    for(const id of [other,ids[0],peer.id]){
      await deny(()=>teacher(id),'미배정자 목록 차단');
      await deny(()=>teacher(id,'teacher_comment',root),'미배정자 댓글 차단');
      if(id!==peer.id)yes(!(await play(id)),'미배정자 영상 재생 차단');
    }
    for (const id of [lead,co]) {
      const classes=await teacher(id,'teacher_classes');
      yes(classes.length===1 && classes[0].id===first,'각 담당자의 반 선택 범위');
      const list=await teacher(id);
      yes(list.posts.length===1 && list.posts[0].items.length===2 && !/개인 메모|비공개경로|refund|reviews/.test(JSON.stringify(list)),'공동 담당자 공유 영상만 열람');
      yes((await play(id)).bytes===30 && (await play(id,shared.share)).bytes===42,'공동 담당자 자기소개·전신 영상 재생');
      await deny(()=>teacher(id,'teacher_list',{class:second}),'다른 반 조회 차단');
      await deny(()=>teacher(id,'teacher_comment',{...root,class:second}),'다른 반 댓글 차단');
      await deny(()=>teacher(id,'teacher_comment',{...root,clip:both.items.find(t=>t.intro).id,second:61}),'자기소개 시간 범위 확인');
    }
    await teacher(lead,'teacher_comment',root);
    await teacher(lead,'teacher_comment',root);
    const fromTeacher=(await feed(peer,'list')).posts[0].comments.filter(c=>c.teacher);
    yes(fromTeacher.length===1 && fromTeacher[0].second===73,'중복 방지와 선생님 표시');
    const id=fromTeacher[0].id;
    const response={post:shared.post,body:'선생님 답글',parent:id,request:randomUUID()};
    await teacher(co,'teacher_comment',response);
    await teacher(co,'teacher_comment',{...response,request:randomUUID(),parent:answerRoot});
    await feed(peer,'comment',{...response,request:randomUUID(),body:'학생 답글'});
    await teacher(co,'teacher_comment',{post:shared.post,body:'일반 댓글',request:randomUUID()});
    const thread=(await teacher(co)).posts[0].comments;
    const replies=thread.filter(c=>c.parent===id);
    yes(replies.length===2 && replies.every(c=>c.clip===shared.share && c.second===73) &&
      replies.some(c=>c.teacher&&c.own) && replies.some(c=>!c.teacher),'학생과 강사 간 장면 답글');
    yes(thread.some(c=>c.parent===answerRoot&&c.teacher) && thread.some(c=>c.teacher&&!c.parent&&!c.clip),'학생 원댓글 답글과 일반 의견');
    await deny(()=>teacher(co,'teacher_comment',{...response,request:randomUUID(),parent:replies[0].id}),'답글에 다시 답글 금지');
    yes(await stats()===initialStats,'강사 댓글과 답글은 학생 피드백 실적 제외');
    await db.exec('reset role');
    await q('delete from wonder_private.class_teachers where group_id=$1 and member_id=$2',[first,lead]);
    await deny(()=>teacher(lead),'해제 후 접근 차단');
    await deny(()=>teacher(lead,'teacher_comment',root),'해제 후 작성 차단');
    yes(!await play(lead) && !!await play(co),'한 명만 해제하면 다른 강사 권한 유지');
    yes(!(await feed(peer,'list')).posts[0].comments.some(c=>c.id===id||c.parent===id),'배정 해제된 선생님의 댓글과 답글 숨김');
  }
  const answerReply=reply(shared.post,answerRoot);
  await deny(()=>feed(peer,'comment',reply(shared.post,rootId)),'다른 글에 달린 원댓글 참조 차단');
  await deny(()=>feed(peer,'comment',reply(shared.post,randomUUID())),'없는 원댓글 차단');
  await feed(author,'comment',answerReply);
  yes((await feed(peer,'list')).posts[0].comments.some(c=>c.parent===answerRoot && c.clip===shared.share && c.second===75),'전신 답변 대댓글 시점 상속');
  await db.exec('reset role');
  await q('update wonder_private.applications set class_id=$1 where id=$2',[second,peer.app]);
  yes(!(await feed(author,'list')).posts[0].comments.some(c=>c.parent===answerRoot),'반 이동 후 원댓글과 답글 함께 숨김');
  await deny(()=>feed(author,'comment',reply(shared.post,answerRoot)),'반 이동한 작성자의 댓글에 답글 차단');
  await db.exec('reset role');
  await q('update wonder_private.applications set class_id=$1 where id=$2',[first,peer.app]);
  await feed(author,'withdraw',shared);
  if(teacherChecks){
    await as(null,'service_role');
    yes(!(await json('select public.wonder_feed_media($1,$2) j',[ids[5],shared.share])),'공유 철회 후 담당 선생님도 재생 불가');
    const data=await feed({id:ids[5],cls:first},'teacher_list',{program});
    yes(data.posts.length===1 && data.posts[0].items.length===1 && !data.posts[0].comments.some(c=>c.clip===shared.share),'철회 영상과 장면별 답글 숨김');
    await deny(()=>feed({id:ids[5],cls:first},'teacher_comment',{program,...reply(shared.post,answerRoot)}),'철회된 영상의 댓글에 선생님 답글 차단');
  }
  await deny(()=>feed(author,'comment',reply(shared.post,answerRoot)),'다른 영상이 있어도 공유 철회한 영상에는 답글 불가');
  const remaining=(await feed(peer,'list')).posts[0];
  yes(remaining.items.length===1 && remaining.items[0].intro && !remaining.comments.some(c=>c.clip===shared.share),'전신만 철회하면 자기소개 유지');
  await db.exec('reset role');
  const again=await feed(author,'share',{task:full,version:uploaded.id});
  yes(!(await feed(peer,'list')).posts[0].comments.some(c=>c.parent===answerRoot || c.id===answerRoot),'같은 영상을 재공유해도 이전 대화 비공개');
  await feed(author,'withdraw',again);
  await db.exec('reset role');
  await q('update wonder_private.applications set class_id=$1 where id=$2', [second, author.app]);
  yes(!(await feed(peer, 'list')).posts.length && !(await feed(outside, 'list')).posts.length, '반 이동 시 양쪽 모두 종전 공유 비공개');
  await db.exec('reset role');
}
