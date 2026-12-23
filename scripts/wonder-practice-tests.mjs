// 실계정 없이 학생 제출 권한, 서로의 영상, 권한 회수와 기수 분리를 검증한다.
import { randomUUID } from 'node:crypto';
export async function checkPractice({db,as,api,json,q,ids,yes,deny}) {
  const [admin,student,peer]=ids;
  const enter=()=>json('select public.wonder_admin_practice() j');
  const academy=(a,p)=>json('select public.academy_api($1,$2) j',[a,JSON.stringify(p)]);
  const feed=(app,action='list',args={})=>json('select public.wonder_feed($1,$2) j',[action,JSON.stringify({app,...args})]);
  await db.exec('reset role');
  const counts=()=>json(`select jsonb_build_array((select count(*) from public.applications),
    (select count(*) from wonder_private.applications a join wonder_private.programs pg on pg.id=a.program_id where pg.slug='wonder-1'),
    (select count(*) from academy_private.versions v join academy_private.work w on w.id=v.work_id join academy_private.tasks t on t.id=w.task_id
      join wonder_private.groups g on g.course_id=t.course_id join wonder_private.programs pg on pg.id=g.program_id where pg.slug='wonder-1')) j`);
  const before=await counts();
  await q("update public.members set role='admin',agreed_at=now() where id=any($1::uuid[])",[[admin,peer]]);
  await as(null,'anon');await deny(enter,'비로그인 접근 제한');
  await as(student);await deny(enter,'일반 회원 입장 제한');
  await as(admin);
  const app=await enter();
  yes(app && app===await enter(),'중복 입장 방지');
  yes(!JSON.stringify(await api('home')).includes('wonder-qa-missions'),'실제 지원 내역과 기수 선택에서 제외');
  yes(!(await json("select public.wonder_catalog('wonder-qa-missions') j")).length,'공개 모집 목록 제외');
  const d=await api('training',{app});
  yes(d.practice && d.own && !d.admin && !d.can_teach && d.tasks.length===4 && d.weeks.length===6,'학생용 화면과 오늘 과제');
  const view=await feed(app);
  yes(view.tasks.length===4,'테스트반 피드');
  await db.exec('reset role');
  const en=await json('select enrollment_id j from wonder_private.applications where id=$1',[app]);
  await deny(()=>q("insert into academy_private.enrollments(course_id,member_id,display_name,starts_on) values($1,$2,'학생',current_date)",[d.tasks[0].course_id,student]),'일반 수강생 등록 차단');
  await as(admin);
  for(const t of d.tasks) {
    const {work,task,writable}=await academy('open',{task_id:t.id,enrollment_id:en});
    yes(writable && (!task.intro && !task.fullbody || task.intro_app===app),'본인만 제출 가능');
    const packet={work_id:work.id,body:'테스트',revision:work.revision,request_id:randomUUID(),feed_class:task.feed_class};
    if(task.kind!=='text') {
      const mime=task.kind+'/mp4';
      const m=await academy('media_prepare',{work_id:work.id,name:'test.mp4',mime,bytes:42});
      await db.exec('reset role');
      await q("insert into storage.objects(bucket_id,name,metadata) values('academy-media',$1,$2)",[m.object_path,{size:42,mimetype:mime}]);
      await as(admin);
      await academy('media_finish',{id:m.id});
      packet.media_id=m.id;
    }
    yes((await academy('submit',packet)).ok,'기존 학생 제출 경로');
  }
  await api('report',{app,week:1,report:{summary:'정리',goal:'목표',review:'후기',change:'변화'},consent:true});
  const after=await api('training',{app});
  yes(after.weeks[0].report_at && !after.weeks[0].consent_at && after.tasks.every(t=>t.submitted_at),'주간 미션과 일일 미션 제출, 홍보 제외');
  await deny(()=>api('complete',{app,reason:'테스트'}),'완주 처리 차단');
  await as(peer);
  const other=await enter();
  const board=await feed(other);
  yes(app!==other && board.posts[0]?.items.length===2 && board.tasks.every(t=>!t.submitted_at),'다른 관리자와 영상만 공유');
  const post=board.posts[0].id;
  await feed(other,'comment',{class:board.class,day:board.day,post,body:'테스트 댓글',request:randomUUID()});
  await as(admin);
  const parent=(await feed(app)).posts[0].comments[0].id;
  await feed(app,'comment',{class:board.class,day:board.day,post,body:'답글',parent,request:randomUUID()});
  yes((await feed(app)).posts[0].comments.length===2,'관리자끼리 댓글과 답글');
  await as(student);await deny(()=>feed(app),'학생에게 테스트 피드 비공개');
  await db.exec('reset role');
  await q("update public.members set role='student' where id=$1",[peer]);
  yes(JSON.stringify(before)===JSON.stringify(await counts()),'실제 신청과 수강 기록 분리');
  await as(peer);
  await deny(()=>feed(other),'관리자 권한 회수 후 피드 차단');
  await deny(()=>api('training',{app:other}),'관리자 권한 회수 후 미션 차단');
}
