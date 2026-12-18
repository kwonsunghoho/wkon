import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

// 기존 챌린지의 확정 테이블 제약과 참여 권한을 가상 회원으로 검증한다.
export async function installCredit(db) {
  const src=async name=>readFile('supabase/migrations/'+name+'.sql','utf8');
  await db.exec(`create schema challenge_room_data;
    alter table public.applications add column paid boolean, add column refunded boolean;
    create table public.challenge_rounds(id uuid primary key default gen_random_uuid(),challenge text,round int);
    create table challenge_room_data.missions(id uuid primary key default gen_random_uuid(),round_id uuid,day_no int,release_date date,opens_at timestamptz);
    create table challenge_room_data.admin_challenge_entries(member_id uuid,round_id uuid);
    create function challenge_room_data.supports_challenge(text) returns boolean language sql as $$select $1 in ('voice','expression')$$;`);
  for (const [name,re] of [
    ['20261126105000_challenge_room_midnight',/create table challenge_room_data\.answers [\s\S]*?\);/],
    ['20261128152000_admin_voice_participation',/create or replace function challenge_room_data\.eligible[\s\S]*?\$eligible\$;/],
    ['20261202143000_admin_student_challenge_rooms',/create function challenge_room_data\.admin_joined[\s\S]*?\$\$;/],
  ]) await db.exec((await src(name)).match(re)[0]);
  await db.exec(await src('20261218122920_wonder_challenge_credit'));
}

export async function checkCredit({db,json,as,api,ids,yes,deny}) {
  await db.exec('reset role');
  const [admin,student,peer]=ids;
  const program=await json(`insert into wonder_private.programs(slug,name,phase,policy)
    values('credit-test','자동 인정','finished','{"training_start":"2024-01-02","weeks":6,"report_deadlines":[]}') returning id j`);
  const course=await json("insert into academy_private.courses(title) values('미션') returning id j");
  const group=await json("insert into wonder_private.groups(program_id,kind,name,capacity,course_id) values($1,'class','연습',8,$2) returning id j",[program,course]);
  const enrollment=await json("insert into academy_private.enrollments(course_id,member_id,display_name,starts_on,ends_on) values($1,$2,'연습','2024-01-02',current_date+1) returning id j",[course,student]);
  const app=await json('insert into wonder_private.applications(program_id,member_id,class_id,enrollment_id) values($1,$2,$3,$4) returning id j',[program,student,group,enrollment]);
  async function task(day,prompt){
    const id=await json(`insert into academy_private.tasks(course_id,title,prompt,kind,due_at)
      values($1,$2,$2,'video',($3::date+time '23:59') at time zone 'Asia/Seoul') returning id j`,[course,prompt,day]);
    await db.query("insert into wonder_private.mission_slots values ($1,gen_random_uuid(),$2,$3,false)",[group,day,id]);
    return id;
  }
  const first=await task('2024-01-02','[보신각 DAY 1] 연습'),fifth=await task('2024-01-08','[보신각 DAY 5]'),
    last=await task('2024-01-29','[영합각 DAY 10]'),manual=await task('2024-01-30','영상면접 심화');
  async function round(key,n,start,days) {
    const id=await json('insert into public.challenge_rounds(challenge,round) values($1,$2) returning id j',[key,n]);
    await db.query("insert into public.applications(member_id,payment_status,challenges) values($1,'free',$2)",[student,JSON.stringify([{challenge:key,round:n}])]);
    const map={};
    for(const d of days)map[d]=await json(`insert into challenge_room_data.missions(round_id,day_no,release_date,opens_at)
      select $1,$2,x,x::timestamp at time zone 'Asia/Seoul' from (select $3::date+$4::int x) z returning id j`,[id,d,start,d-1+(d>5?2:0)]);
    return map;
  }
  const v=await round('voice',101,'2024-01-01',[1,5]),e=await round('expression',102,'2024-01-15',[1,10]);
  const old=await round('voice',100,'2023-12-25',[1]);
  const answer=(m,at,who=student,audio=false)=>db.query(`insert into challenge_room_data.answers(mission_id,member_id,request_id,body,audio_path,created_at)
    values($1,$2,gen_random_uuid(),$3,$4,$5) on conflict(mission_id,member_id) do nothing`,[m,who,audio?'':'비공개 메모',audio?'private/audio':null,at+'+09']);
  await answer(old[1],'2024-01-01 19:00');await answer(v[1],'2024-01-01 21:00',peer);
  const train=()=>api('training',{app}),get=(r,id)=>r.tasks.find(t=>t.id===id);
  await as(student);
  await deny(()=>json('select wonder_private.challenge_link($1,$2) j',[first,peer]),'다른 회원의 챌린지 조회 차단');
  const before=await train();
  assert.equal(get(before,first).status,'missing');assert.equal(get(before,first).challenge.mission,v[1]);
  assert.equal(get(before,manual).challenge,null);
  await db.exec('reset role');
  await answer(v[1],'2024-01-02 23:59',student,true);await answer(v[1],'2024-01-03 12:00');
  await answer(v[5],'2024-01-08 23:59:00.001');await answer(e[10],'2024-01-26 18:00');
  await as(student);
  const after=await train();
  assert.equal(get(after,first).status,'submitted');assert.equal(get(after,fifth).status,'late');
  assert.equal(get(after,last).status,'submitted');assert.equal(after.tasks_done,before.tasks_done+2);
  const f=await json('select public.wonder_feed($1,$2::jsonb) j',['list',JSON.stringify({app,class:group,day:'2024-01-02'})]);
  assert.equal(get(f,first).challenge.mission,v[1]);assert.equal(f.mine.length,0);
  const ac=action=>json('select public.academy_api($1,$2::jsonb) j',[action,JSON.stringify({enrollment_id:enrollment,task_id:first})]);
  assert.ok((await ac('tasks')).items.find(t=>t.id===first).challenge.at);
  assert.equal((await ac('open')).task.challenge.mission,v[1]);
  assert.doesNotMatch(JSON.stringify([after,f]),/private\/audio|비공개 메모/);
  await as(admin);
  assert.equal(get((await api('training_class',{program,class:group})).students[0],fifth).status,'late');
  await db.exec('reset role');
  await db.query("insert into academy_private.versions(work_id,number,body,request_id,late,submitted_at) select id,1,'재제출',gen_random_uuid(),true,'2024-01-03 19:00+09' from academy_private.work where task_id=$1",[first]);
  await db.query("update academy_private.enrollments set starts_on='2024-01-09' where id=$1",[enrollment]);
  await as(student);
  const moved=await train();
  assert.equal(get(moved,fifth),undefined);assert.equal(get(moved,first).status,'late');
  yes(true,'본인 DAY 최초 확정·재시도·정시 경계·지각·피드 비공개·반 이동·내 수업·관리자 일치');
  await db.exec('reset role');
}
