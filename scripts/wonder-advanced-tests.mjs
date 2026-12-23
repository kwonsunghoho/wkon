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
  yes(await json("select count(*)=30 and bool_and(planned_on not between break_start and break_start+6) j from wonder_private.advanced_days d join wonder_private.groups g on g.id=d.group_id"),'휴강과 중복 없이 30회');
  yes(await json("select count(*)=3 and min(ends_on-opens_on)=13 and max(ends_on-opens_on)=20 j from wonder_private.advanced_passes where not cancelled"),'반별 14일과 21일');
  await db.exec('select wonder_private.sync_advanced()');
  yes(await json("select count(*) filter(where wonder_free)=3 and count(*) filter(where public.oc_feedback_eligible(member_id,id))=1 j from public.online_enrollments"),'무료 중복 발급 방지와 유료 피드백 보존');
  const academy=(action,p)=>json('select public.academy_api($1,$2) j',[action,JSON.stringify(p)]);
  const days=await q('select * from wonder_private.advanced_days d join wonder_private.advanced_passes p using(group_id) where p.app_id=$1 order by day_no',[app]);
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
    yes((await academy('submit',send)).ok && (await open(d.task_id)).versions.length===1,'제출과 동시 인정');
    if(d.day_no>=9)yes(task.fullbody && (await open(d.task_id)).task.feed_shared,'실전 영상 피드 공유');
  }
  await as(ids[0]);
  await deny(()=>academy('open',{task_id:days[4].task_id,enrollment_id:en}),'강사 사진 열람과 피드백 차단');
  await db.exec('reset role');
  const {checkProgramAccess}=await import('./wonder-program-access-tests.mjs');
  await checkProgramAccess({db,json,q,as,ids,yes,deny,pid,app,student,en,start});
  await q("update academy_private.enrollments set status='revoked' where id=$1",[en]);
  yes(await json("select count(*)=1 and bool_and(payment_id='paid') j from public.online_enrollments where member_id=$1 and revoked_at is null",[student]),'취소 시 기존 구매 보호');
}
