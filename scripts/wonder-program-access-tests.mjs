// 격리된 원더몬크 DB에 실제 챌린지 등록·기간 판정 함수를 설치한다.
import {readFile} from 'node:fs/promises';
import assert from 'node:assert/strict';
export async function checkProgramAccess({db,json,q,as,ids,yes,deny,pid,app,student,en,start}) {
  const src=name=>readFile('supabase/migrations/'+name+'.sql','utf8');
  await db.exec(`
    alter table public.members add column if not exists archived_at timestamptz;
    alter table public.applications add column id uuid primary key default gen_random_uuid(),add column challenge_starts jsonb default '{}',
      add column memo text,add column name text,add column phone text,add column total_price int,add column payment_id text;
    alter table public.challenge_rounds add column program_start date,add column admission_capacity int;
    create table public.refunds(application_id uuid,items jsonb);
    create table challenge_room_data.curricula(challenge text,revision int);
    create function public.monc_app_live(boolean,text) returns boolean language sql as $$select not coalesce($1,false) and $2 in ('free','paid')$$;`);
  const choice=await src('20261202123000_challenge_start_choice');
  await db.exec(choice.slice(choice.indexOf('create function challenge_room_data.start_item_valid'),choice.indexOf('create function challenge_room_data.other_start_booking')));
  await db.exec(choice.slice(choice.indexOf('CREATE OR REPLACE FUNCTION challenge_room_data.eligible'),choice.indexOf('create or replace function public.apply_free_challenges')));
  await db.exec(await src('20261223103917_wonder_included_challenges'));
  const requests=await src('20260916120000_academy_student_requests');
  const academy=await src('20260909120000_academy_students');
  await db.exec(requests.match(/create or replace function public\.monc_is_student\(\)[\s\S]*?\$\$;/)[0]);
  await db.exec(academy.match(/create or replace function public\.claim_free_resource\(p_resource uuid\)[\s\S]*?\$\$;/)[0]);
  const students=await json('select count(*) j from public.academy_students');
  const rid=await json("insert into public.challenge_rounds(challenge,round,program_start) values('voice',713,$1::date-1) returning id j",[start]);
  await q("insert into wonder_private.included_rounds(program_id,code,round_id,first_day) values($1,'voice',$2,$3::date-1)",[pid,rid,start]);
  const group=await json("select class_id j from wonder_private.applications where id=$1",[app]);
  const task=await json(`insert into academy_private.tasks(course_id,title,prompt,kind,due_at)
    select course_id,'보신각','[보신각 DAY 1] 연습','video',($2::date+time '23:59') at time zone 'Asia/Seoul'
    from wonder_private.groups where id=$1 returning id j`,[group,start]);
  await q('insert into wonder_private.mission_slots values($1,gen_random_uuid(),$2,$3,false)',[group,start,task]);
  const mission=await json(`insert into challenge_room_data.missions(round_id,day_no,release_date,opens_at)
    values($1,1,$2::date-1,($2::date-1)::timestamp at time zone 'Asia/Seoul') returning id j`,[rid,start]);
  await q("insert into challenge_room_data.answers(mission_id,member_id,request_id,body) values($1,$2,gen_random_uuid(),'제출')",[mission,student]);
  await q("update public.applications set refunded=true where member_id=$1 and challenges @> '[{\"challenge\":\"voice\"}]'",[student]);
  const reg=await json('select gen_random_uuid() j');
  await q(`with x as (insert into wonder_private.included_registrations values($1,$2,$3,$4) returning registration_id)
    insert into public.applications(id,member_id,payment_status,paid,total_price,memo,challenges)
    select registration_id,$5,'free',false,0,'원더몬크 수강 포함','[]' from x`,[pid,rid,app,reg,student]);
  await db.exec(await src('20261223122251_wonder_member_access'));
  yes(await json("select count(*)=3 and bool_and(ends_on-opens_on=48) j from wonder_private.advanced_passes where not cancelled"),'휴강 1주를 포함한 49일');
  yes(await json("select count(*)=3 and bool_and(access_days=49 and expires_at-started_at=interval '49 days') j from public.online_enrollments where wonder_free"),'강의 기간 동기화');
  const allowed=()=>json('select challenge_room_data.eligible($1,$2) j',[student,rid]);
  yes(await allowed(),'기간 중 지정 기수 입장');
  await as(student);
  const mine=()=>json('select public.my_program_access() j');
  yes(await json('select public.monc_is_student() j'),'별도 재학생 승인 유지');
  yes((await mine())[0]?.active,'학생 본인 기간 확인');
  await deny(()=>json('select public.admin_challenge_progress() j'),'학생의 전체 명단 조회 거부');
  await as(ids[3]);yes(!(await mine()).length,'다른 회원의 등록 비공개');
  yes(!await json('select public.monc_is_student() j'),'심화 수강권으로 재학생 자격을 받지 않음');
  yes((await json('select public.claim_free_resource(gen_random_uuid()) j')).code==='not_student','유료 자료 무료 신청 거부');
  await as(ids[0]);
  yes((await json('select public.admin_challenge_progress() j')).passes.length===3,'관리자 권한 표시');
  await db.exec('reset role');
  const {checkShort}=await import('./short-program-tests.mjs');
  await checkShort({db,json,q,as,ids,yes,deny,student,rid,allowed});
  // 교육·환급 명단과 개별 제출 판정이 기존 결과를 보존하는지 확인한다.
  const roster=()=>json("select public.wonder_api('students',jsonb_build_object('program',$1::uuid)) j",[pid]);
  const link=()=>json('select wonder_private.challenge_link($1,$2) j',[task,student]);
  await db.exec('reset role');
  const priorLink=await link();
  await as(ids[0]);
  const priorStudents=await roster();
  await db.exec('reset role');
  await db.exec(await src('20261226054316_wonder_students'));
  assert.deepEqual(await link(),priorLink);
  yes(priorLink.mission===mission && priorLink.at,'지정된 기수의 DAY 제출만 인정');
  await as(ids[0]);
  assert.deepEqual(await roster(),priorStudents);
  yes(priorStudents.length===3 && priorStudents.some(s=>s.id===app),'관리자 교육·환급 명단과 조건 유지');
  await as(student);
  yes(!(await roster()).length,'수강생에게 교육·환급 명단 비공개');
  await deny(link,'개별 챌린지 판정 함수 직접 실행 차단');
  // 실행 시간에 의존하지 않고 실제 권한 검사 횟수를 격리된 트랜잭션에서 센다.
  await db.exec('reset role');
  await db.exec(`begin;
    create temporary sequence candidate_checks;
    create or replace function challenge_room_data.eligible(p_member uuid,p_round uuid)
    returns boolean language plpgsql stable set search_path='' as $$
    begin perform nextval('pg_temp.candidate_checks'); return true; end $$;`);
  yes((await link()).mission===mission && await json("select currval('pg_temp.candidate_checks')=1 j"),
    '다른 날짜·기수 권한을 반복 검사하지 않음');
  await db.exec('rollback');
  await db.exec('begin');
  await q('insert into wonder_private.class_teachers(group_id,member_id) values($1,$2)',[group,ids[3]]);
  await as(ids[3]);
  assert.deepEqual(await roster(),priorStudents.filter(s=>s.id===app));
  await db.exec('rollback');
  const shift=async (offset,rest)=>{
    await q(`update wonder_private.programs set policy=jsonb_set(policy,'{training_start}',to_jsonb((now() at time zone 'Asia/Seoul')::date+$2::int)) where id=$1`,[pid,offset]);
    await q(`update wonder_private.groups set break_start=case when $3::boolean then (now() at time zone 'Asia/Seoul')::date+$2::int+28 end where program_id=$1`,[pid,offset,rest]);
    await q(`update academy_private.enrollments set starts_on=(now() at time zone 'Asia/Seoul')::date+$2::int,ends_on=(now() at time zone 'Asia/Seoul')::date+$2::int+60 where id=$1`,[en,offset]);
    await q('select wonder_private.sync_advanced($1)',[app]);
  };
  for(const [offset,rest,expected] of [[1,true,false],[0,true,true],[-48,true,true],[-49,true,false],[-41,false,true],[-42,false,false],[0,true,true]]){
    await shift(offset,rest);
    yes((await allowed())===expected,'챌린지 경계 '+offset);
    await as(student);
    yes((await json("select public.is_challenge_participant('voice') j"))===expected,'업로드 권한 경계 '+offset);
    await db.exec('reset role');
    yes((await json(`select exists(select from public.online_enrollments where member_id=$1 and wonder_free and revoked_at is null and now()>=started_at and now()<expires_at) j`,[student]))===expected,'영합각 심화 경계 '+offset);
  }
  yes(await json('select count(*) j from public.academy_students')===students,'재학생 자동 추가 없음');
  await q("update academy_private.enrollments set status='revoked' where id=$1",[en]);
  yes(!await allowed(),'중도 취소 즉시 기수 회수');
  await q("update wonder_private.programs set policy=jsonb_set(policy,'{training_start}',to_jsonb($2::text)) where id=$1",[pid,start]);
  yes((await json("select wonder_private.challenge_link($1,$2) j",[task,student])).at,'권한 회수 후 이미 제출한 과제 인정 유지');
  await q(`insert into public.applications(member_id,payment_status,challenges) values($1,'paid','[{"challenge":"voice","round":713}]')`,[student]);
  yes(await allowed(),'같은 기수 별도 결제 보존');
}
