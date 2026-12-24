// 기존 권한·제출·피드 검증에 온라인 강의와 반별 휴강이 있는 가상 1기를 덧붙인다.
import { readFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
export async function checkAdvanced({db,json,q,as,ids,yes,deny}) {
  await db.exec('reset role');
  await db.exec(`
    create schema if not exists cron;
    create function cron.schedule(text,text,text) returns integer language sql as $$select 1$$;
    create table public.online_enrollments(id uuid primary key default gen_random_uuid(),member_id uuid,course_id text,
      payment_id text,started_at timestamptz,expires_at timestamptz,revoked_at timestamptz,access_days integer,
      admin_preview boolean default false,academy_free boolean default false,constraint online_enrollment_origin check(true));
    create function public.oc_feedback_eligible(p_member uuid,p_enrollment uuid) returns boolean language sql as $$
      select exists(select 1 from public.online_enrollments e where e.id=p_enrollment and e.member_id=p_member)$$;
    create table public.online_lessons(id uuid primary key default gen_random_uuid(),course_id text,position int,published boolean,chapters jsonb);
    insert into public.online_lessons(course_id,position,published,chapters) select 'expression-advanced',case when i<6 then 1 else 2 end,true,
      jsonb_agg(jsonb_build_object('title',case when i=9 then '9–10일차' else i||'일차' end||' · 연습','seconds',i*10) order by i)
      from generate_series(0,9) i group by 2;
    alter table wonder_private.groups add column if not exists break_start date;
    update wonder_private.programs set slug='saved-before-advanced' where slug='wonder-1';`);
  const start=await json("select (date_trunc('week',(now() at time zone 'Asia/Seoul')-interval '1 day')::date-41)::text j");
  const pid=await json("insert into wonder_private.programs(slug,name,policy) values('wonder-1','연습',jsonb_build_object('training_start',$1::text,'weeks',6)) returning id j",[start]);
  let en,app,student=ids[1];
  for(let i=1;i<=3;i++){
    const course=await json("insert into academy_private.courses(title) values('반') returning id j");
    const group=await json("insert into wonder_private.groups(program_id,kind,name,capacity,course_id,break_start) values($1,'class','연습'||$2::text,10,$3,$4::date+$5::int) returning id j",[pid,i,course,start,i===1?35:28]);
    await q(`insert into academy_private.tasks(course_id,title,kind,due_at)
      select $1,title,'video',(($2::date+n)+time '23:59:59') at time zone 'Asia/Seoul'
      from generate_series(0,48) n,unnest(array['1분 자기소개','전신 답변 영상']) title
      where extract(isodow from $2::date+n)<=5 and n/7<>$3::int`,[course,start,i===1?5:4]);
    const e=await json("insert into academy_private.enrollments(course_id,member_id,display_name,starts_on,ends_on) values($1,$2,'학생',$3::date,$3::date+48) returning id j",[course,ids[i],start]);
    const a=await json("insert into wonder_private.applications(program_id,member_id,class_id,enrollment_id,final_result) values($1,$2,$3,$4,'passed') returning id j",[pid,ids[i],group,e]);
    if(i===1){en=e;app=a;}
  }
  await q("insert into public.online_enrollments(member_id,course_id,payment_id) values($1,'expression-advanced','paid')",[student]);
  await db.exec(await readFile('supabase/migrations/20261223112231_wonder_advanced.sql','utf8'));
  await db.exec(await readFile('supabase/migrations/20261223120500_wonder_video_withdraw.sql','utf8'));
  yes(await json("select count(*)=30 and bool_and(planned_on not between break_start and break_start+6) j from wonder_private.advanced_days d join wonder_private.groups g on g.id=d.group_id"),'휴강과 중복 없이 30회');
  yes(await json("select count(*)=3 and min(ends_on-opens_on)=13 and max(ends_on-opens_on)=20 j from wonder_private.advanced_passes where not cancelled"),'반별 14일과 21일');
  await db.exec('select wonder_private.sync_advanced()');
  yes(await json("select count(*) filter(where wonder_free)=3 and count(*) filter(where public.oc_feedback_eligible(member_id,id))=1 j from public.online_enrollments"),'무료 중복 발급 방지와 유료 피드백 보존');
  const academy=(action,p)=>json('select public.academy_api($1,$2) j',[action,JSON.stringify(p)]);
  const days=await q('select * from wonder_private.advanced_days d join wonder_private.advanced_passes p using(group_id) where p.app_id=$1 order by day_no',[app]);
  await db.exec(await readFile('supabase/migrations/20261223124500_wonder_video_confirmation.sql','utf8'));
  const training=()=>json("select public.wonder_api('training',$1) j",[JSON.stringify({app})]);
  const removed=[],kept=[],claimed=[];
  for(const d of days){
    await as(student);
    const open=task_id=>academy('open',{task_id,enrollment_id:en});
    const {task,work}=await open(d.task_id);
    const v=task.advanced;
    yes(v.day===d.day_no && v.at===Math.min(9,v.day)*10 && v.enrollment && v.app===app,'당일 강의 구간');
    const send={work_id:work.id,request_id:randomUUID(),revision:work.revision,body:'작성',feed_class:task.feed_class};
    if(d.source_task){
      await deny(()=>academy('submit',send),'직접 글 제출로 대체 차단');
      const src=await open(d.source_task);
      Object.assign(send,{work_id:src.work.id,revision:src.work.revision,feed_class:src.task.feed_class});
    }
    if(task.kind!=='text'||d.source_task){
      const mime=task.kind==='image'?'image/jpeg':task.kind==='audio'?'audio/mp4':'video/mp4';
      const prep=mime=>academy('media_prepare',{work_id:send.work_id,name:'연습',mime,bytes:42});
      if(task.kind==='image')await deny(()=>prep('image/svg+xml'),'기타 형식 차단');
      const m=await prep(mime);
      await db.exec('reset role');
      await q("insert into storage.objects(bucket_id,name,metadata) values('academy-media',$1,$2)",[m.object_path,{size:42,mimetype:mime}]);
      await as(student);await academy('media_finish',{id:m.id});send.media_id=m.id;
    }
    if(d.source_task || d.day_no>=9){
      await deny(()=>academy('submit',send),'임시 저장 없는 구버전 확정 거부');
      yes((await academy('stage_video',send)).staged && (await academy('stage_video',send)).staged,'비공개 임시 제출 재시도');
      const staged=await open(d.source_task||d.task_id);
      yes(!staged.versions.length && staged.video_stage.media_id===send.media_id && !staged.task.feed_shared && !(await open(d.task_id)).versions.length,'확정 전 비공개와 미제출 유지');
      yes((await training()).tasks.find(t=>t.id===(d.source_task||d.task_id)).video_pending,'본인 미션에서 임시 제출 확인');
      if(d.day_no===9){
        await db.exec('reset role');
        await q("update academy_private.media set uploaded_at=now()-interval '2 days' where id=$1",[send.media_id]);
        await as(null,'service_role');
        claimed.push(...(await academy('cleanup_claim',{})).items);
        yes(!claimed.some(m=>m.id===send.media_id),'하루 넘은 임시 영상 정리 제외');
        await as(student);
        await deny(()=>academy('discard_video',send),'이전 탭의 임시 삭제 차단');
      }
      send.revision=staged.work.revision;
      await deny(()=>academy('submit',send),'명시적인 최종 확정 필요');
      send.confirm_video=true;
    }
    yes((await academy('submit',send)).ok && (await open(d.task_id)).versions.length===1,'제출과 동시 인정');
    if(d.day_no>=9)yes(task.fullbody && (await open(d.task_id)).task.feed_shared,'실전 영상 피드 공유');
    const source=d.source_task||d.task_id;
    const before=await open(source);
    const args={work_id:before.work.id,version_id:before.versions[0].id,revision:before.work.revision};
    const remove=()=>academy('withdraw_video',args);
    if(!d.source_task && d.day_no<9){
      yes(!before.can_remove_video,'사진·음성·글 삭제 버튼 제외');
      await deny(remove,'영상 외 취소 차단');
      continue;
    }
    yes(!before.can_remove_video && !before.video_stage && (!d.source_task||before.credit_day===d.day_no),'확정 후 삭제 잠금과 연결 과제 안내');
    const unlock={app,task_id:source,version_id:args.version_id};
    await deny(remove,'본인 확정본 삭제 차단');
    await deny(()=>academy('discard_video',{...args,media_id:send.media_id}),'임시 삭제로 확정본 삭제 차단');
    await deny(()=>academy('reopen_video',unlock),'학생 확정 해제 차단');
    yes((await academy('submit',send)).id===args.version_id,'확정 중복 방지');
    await as(ids[0]);await deny(remove,'관리자도 타인 영상 삭제 불가');
    yes((await training()).tasks.find(t=>t.id===source)?.reopen_version===args.version_id,'관리자에게 해제할 확정본 표시');
    await deny(()=>academy('reopen_video',{...unlock,version_id:randomUUID()}),'다른 창의 변경 보호');
    yes((await academy('reopen_video',unlock)).reopened,'관리자만 학생 확정 해제');
    yes(!(await training()).tasks.find(t=>t.id===source)?.video_pending,'관리자에게 임시 상태 비공개');
    await deny(()=>academy('media_read',{id:send.media_id}),'관리자에게 임시 영상 비공개');
    await as(student);
    const back=await open(source);
    yes(back.video_stage.media_id===send.media_id && !back.versions.length && !back.task.feed_shared,'해제 후 비공개 영상 보존');
    let rev=back.work.revision;
    if(d.day_no===3){
      const restored=await academy('submit',{...send,revision:rev,request_id:randomUUID()});
      yes(restored.ok && (await open(d.task_id)).versions.length===1,'해제한 영상을 재업로드 없이 다시 확정');
      await as(ids[0]);await academy('reopen_video',{...unlock,version_id:restored.id});await as(student);
      rev=(await open(source)).work.revision;
    }
    yes((await academy('discard_video',{...send,revision:rev})).removed,'본인 임시 제출 삭제');
    const next=await open(source);
    yes(next.work.state==='draft' && next.work.draft===send.body && !next.versions.length && !next.task.feed_shared,'원고 유지와 공유 해제');
    yes(!(await open(d.task_id)).versions.length,'심화 자동 인정 취소');
    yes((await academy('media_read',{id:send.media_id})).expired,'삭제된 원본 재생 차단');
    await deny(()=>academy('submit',{...send,revision:next.work.revision}),'기존 영상 재사용 차단');
    const m=await academy('media_prepare',{work_id:send.work_id,name:'다시 촬영',mime:'video/mp4',bytes:43});
    await db.exec('reset role');
    await q("insert into storage.objects(bucket_id,name,metadata) values('academy-media',$1,$2)",[m.object_path,{size:43,mimetype:'video/mp4'}]);
    await as(student);await academy('media_finish',{id:m.id});
    await academy('stage_video',{...send,media_id:m.id,revision:next.work.revision});
    await academy('submit',{...send,request_id:randomUUID(),media_id:m.id,revision:(await open(source)).work.revision});
    removed.push(send.media_id);kept.push(m.id);
    const latest=await open(source);
    yes(latest.versions.length===1 && latest.versions[0].media.id===m.id && latest.task.feed_shared,'새 영상만 반 피드에 공유');
    yes((await open(d.task_id)).versions[0].submitted_at===latest.versions[0].submitted_at,'심화 새 제출 시각 반영');
    await as(ids[0]);
    await deny(()=>academy('reopen_video',unlock),'이전 해제 요청 재시도로 새 영상 해제 방지');
  }
  await as(ids[0]);
  await deny(()=>academy('cleanup_claim',{}),'사용자가 직접 정리 불가');
  await as(null,'service_role');
  claimed.push(...(await academy('cleanup_claim',{})).items);
  yes(removed.every(id=>claimed.some(m=>m.id===id)) && !claimed.some(m=>kept.includes(m.id)),'삭제된 영상만 정리 대상으로 회수');
  await as(ids[0]);
  await db.exec('reset role');
  await db.exec(await readFile('supabase/migrations/20261224095101_wonder_interview_practice.sql','utf8'));
  await as(ids[0]);
  const practice=await json('select public.wonder_admin_practice() j');
  yes(practice===await json('select public.wonder_admin_practice() j'),'테스트반 재입장');
  const feed=(action='list',extra={})=>json('select public.wonder_feed($1,$2) j',[action,JSON.stringify({app:practice,...extra})]);
  const board=await feed();
  const interview=board.tasks.find(t=>t.title==='3분 실전 영상면접');
  yes(board.tasks.length===5 && interview?.fullbody && !interview.intro,'관리자 3분 면접 중복 없이 추가');
  const qaTraining=await json("select public.wonder_api('training',$1) j",[JSON.stringify({app:practice})]);
  yes(qaTraining.tasks.some(t=>t.id===interview.id && t.fullbody),'미션 목록에도 3분 표시');
  const original=board.posts[0],clip=original.items.find(i=>i.intro);
  await feed('comment',{post:original.id,class:board.class,day:board.day,clip:clip.id,second:0,body:'시점 의견',request:randomUUID()});
  await db.exec('reset role');
  const mine=await json('select enrollment_id j from wonder_private.applications where id=$1',[practice]);
  await as(ids[0]);
  const qa=()=>academy('open',{task_id:interview.id,enrollment_id:mine});
  const live=await qa();
  yes(live.writable && live.video_practice && live.task.fullbody && !live.task.advanced && live.task.intro_app===practice,'테스트 영상은 실전 강의와 분리');
  const draft={work_id:live.work.id,revision:live.work.revision,body:'비공개 3분 원고',feed_class:live.task.feed_class};
  const file=await academy('media_prepare',{work_id:draft.work_id,name:'면접',mime:'video/mp4',bytes:120});
  await db.exec('reset role');
  await q("insert into storage.objects(bucket_id,name,metadata) values('academy-media',$1,$2)",[file.object_path,{size:120,mimetype:'video/mp4'}]);
  await as(ids[0]);await academy('media_finish',{id:file.id});
  await academy('stage_video',{...draft,media_id:file.id});
  const tmp=await qa();
  yes(tmp.video_stage && (await feed()).posts[0].items.length===2,'3분 임시 제출 비공개');
  await academy('submit',{...draft,media_id:file.id,revision:tmp.work.revision,confirm_video:true,request_id:randomUUID()});
  const published=await qa(),shared=await feed();
  const long=shared.posts[0].items.find(i=>i.title===interview.title);
  yes(published.can_remove_video && long.fullbody && !JSON.stringify(shared).includes(draft.body),'테스트반 영상만 공유하고 개인 원고 보호');
  await feed('comment',{post:original.id,class:board.class,day:board.day,clip:long.id,second:165,body:'후반부 의견',request:randomUUID()});
  await academy('withdraw_video',{work_id:draft.work_id,version_id:published.versions[0].id,revision:published.work.revision});
  yes((await qa()).work.draft===draft.body && !(await feed()).posts[0].comments.some(c=>c.clip===long.id),'3분 확정 삭제와 원고 보존');
  await feed('comment',{post:original.id,class:board.class,day:board.day,body:'오늘의 일반 의견',request:randomUUID()});
  yes((await feed()).posts[0].comments.some(c=>c.clip===clip.id),'삭제 전 장면 댓글 노출');
  for(const item of [clip, original.items.find(i=>i.fullbody)]){
    const p=await academy('open',{task_id:board.tasks.find(t=>t.title===item.title).id,enrollment_id:mine});
    yes(p.can_remove_video,'관리자 테스트반 본인 영상');
    await academy('withdraw_video',{work_id:p.work.id,version_id:p.versions[0].id,revision:p.work.revision});
    const empty=await academy('open',{task_id:p.task.id,enrollment_id:mine});
    const fresh={work_id:empty.work.id,revision:empty.work.revision,feed_class:empty.task.feed_class,body:'다시 연습',request_id:randomUUID()};
    const m=await academy('media_prepare',{work_id:fresh.work_id,name:'테스트',mime:'video/mp4',bytes:43});
    await db.exec('reset role');
    await q("insert into storage.objects(bucket_id,name,metadata) values('academy-media',$1,$2)",[m.object_path,{size:43,mimetype:'video/mp4'}]);
    await as(ids[0]);await academy('media_finish',{id:m.id});
    await academy('stage_video',{...fresh,media_id:m.id});
    const staged=await academy('open',{task_id:p.task.id,enrollment_id:mine});
    yes(staged.video_practice && staged.video_stage && !staged.versions.length,'관리자 테스트반 비공개 임시 제출');
    const final=await academy('submit',{...fresh,media_id:m.id,revision:staged.work.revision,confirm_video:true});
    const saved=await academy('open',{task_id:p.task.id,enrollment_id:mine});
    yes(saved.can_remove_video && final.id===saved.versions[0].id,'관리자 테스트반 재확정 후 삭제 허용');
    await academy('withdraw_video',{work_id:p.work.id,version_id:final.id,revision:saved.work.revision});
    const left=await feed();
    if(left.posts.length)yes(left.posts[0].items.length===1 && left.posts[0].comments.some(c=>c.body==='오늘의 일반 의견') && !left.posts[0].comments.some(c=>c.clip===clip.id),'다른 과제와 일반 댓글 유지, 삭제된 장면 댓글 숨김');
  }
  yes(!(await feed()).posts.length,'마지막 영상 삭제 시 빈 게시글 숨김');
  await deny(()=>academy('open',{task_id:days[4].task_id,enrollment_id:en}),'강사 사진 열람과 피드백 차단');
  await db.exec('reset role');
  const {checkProgramAccess}=await import('./wonder-program-access-tests.mjs');
  await checkProgramAccess({db,json,q,as,ids,yes,deny,pid,app,student,en,start});
  await q("update academy_private.enrollments set status='revoked' where id=$1",[en]);
  yes(await json("select count(*)=1 and bool_and(payment_id='paid') j from public.online_enrollments where member_id=$1 and revoked_at is null",[student]),'취소 시 기존 구매 보호');
}
