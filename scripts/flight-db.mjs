// 실제 계정이나 서버를 사용하지 않는 합성 채용 시즌
import {learningFixture} from './academy-learning-db.mjs';
import {readFile} from 'node:fs/promises';
import {randomUUID} from 'node:crypto';
export async function flightFixture(){
 const f=await learningFixture(),{db,at,run,ac,student,people,eid,start,home}=f;
 await db.exec(`create schema monc_community;create schema cron;
 create function cron.schedule(text,text,text) returns int language sql as $$select 1$$;
 alter table public.members add column verified_at timestamptz,add column phone text;
 alter table public.answers add column created_at timestamptz;
 alter table public.sojae_materials add column created_at timestamptz;
 create table public.answer_polishes(member_id uuid,created_at timestamptz);
 create table monc_community.room_answers(id uuid,user_id uuid,created_at timestamptz);
 create table monc_community.room_notes(answer_id uuid,created_at timestamptz);
 create table public.academy_students(member_id uuid,phone_norm text,status text,valid_until date);
 create function public.monc_norm_phone(text) returns text language sql as $$select $1$$;
 create table public.recruit_rounds(id uuid primary key default gen_random_uuid(),airline text,title text,started_on date,stages jsonb,published boolean);
 `);
 const migration=(await readFile('supabase/migrations/20261218045526_monc_flight_progress.sql','utf8')).replaceAll('now()','public.class_now()');
 await db.exec(migration);
 const api=async(i,action,p={})=>db.transaction(async tx=>{
  await tx.query("select set_config('request.jwt.claim.sub',$1,true),set_config('request.jwt.claim.role','authenticated',true)",[people[i]||i]);
  await tx.exec('set local role authenticated');
  return (await tx.query('select public.flight_api($1,$2) a',[action,p])).rows[0].a;
 });
 const season=async(airline='kal',title='상반기 객실승무원 채용')=>run(`insert into public.recruit_rounds(airline,title,started_on,stages,published,track_results,official_url)
 values($1,$2,'2027-05-15',$3,true,true,'https://example.org/jobs') returning *`,airline,title,JSON.stringify([{key:'apply',name:'서류 접수',start:'2027-05-15',end:'2027-06-10',time:'17:00'},{key:'video',name:'영상 면접',start:'2027-06-14'},{key:'interview',name:'최종 면접',start:'2027-06-24'}]));
 const round=await season();
 const roll=async()=>(await run('select flight_private.rollup() n')).n;
 const prepareMonth=async()=>{
  await start();await at('2027-05-07 18:00');
  const submit=async()=>{
   const task_id=(await home()).courses[0].tasks[0].task_id;
   const {work}=await ac(student,'open',{task_id,enrollment_id:eid});
   const v=await ac(student,'submit',{work_id:work.id,revision:0,body:'첫 연습 답변',request_id:randomUUID()});
   await ac(0,'review_publish',{work_id:work.id,version_id:v.id,revision:1,review_revision:0,decision:'approved',body:'강점 · 첫 문장의 요점이 분명해요. 보완점 · 행동을 구체적으로 설명해 주세요. 다음 연습 · 같은 질문에 30초로 답해 보세요.'});
  };
  await submit();
  for(const day of [10,11,12]){await at('2027-05-'+day+' 17:00');await submit();}
  await run('update public.answers set created_at=public.class_now()');
  await run('insert into monc_community.room_answers values(gen_random_uuid(),$1,public.class_now())',student);
  await at('2027-06-05 23:59');
 };
 return {...f,api,round,season,roll,prepareMonth};
}
