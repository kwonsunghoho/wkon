// 운영 서비스와 연결하지 않는 합성 정규반. 시계는 이 DB에만 존재한다.
import {termFixture} from './academy-term-db.mjs';
import {readFile} from 'node:fs/promises';
export async function learningFixture(){
 const f=await termFixture(),{db,run,ac,post,student,create,term,staff,people}=f;
 if(process.env.MONC_PRE_LEARN)await db.exec(await readFile(process.env.MONC_PRE_LEARN,'utf8'));
 await db.exec(`create table public.answers(member_id uuid,title text,content text,status text,updated_at timestamptz);
 create table public.sojae_materials(member_id uuid,title text,one_line text,scene text,actions text,reinterpretation text,status text,updated_at timestamptz);
 create table public.lab_resources(id uuid primary key,title text,published boolean,shelf text);
 create table public.lab_downloads(resource_id uuid,user_id uuid,kind text,created_at timestamptz);
 create function public.monc_is_student() returns boolean language sql as $$select false$$;
 create function public.claim_free_resource(p_resource uuid) returns jsonb language plpgsql security definer as $$
 begin if not public.monc_is_student() then return '{"ok":false}';end if;return '{"ok":true}';end $$;
 grant usage on schema academy_private to authenticated;`);
 for(const file of ['supabase/migrations/20261218040705_monc_academy_learning.sql','supabase/migrations/20261218040751_monc_regular_library.sql'])await db.exec(await readFile(file,'utf8'));
 if(process.env.MONC_EXPANSION==='1')await db.exec(await readFile('supabase/migrations/20261218055500_monc_course_expansion.sql','utf8'));
 await db.exec(`create table public.learning_clock(t timestamptz);
 insert into public.learning_clock values ('2026-12-20 13:00+09');
 create function public.class_now() returns timestamptz language sql stable security definer as $$select t from public.learning_clock$$;
 do $$declare f record;begin
  for f in select pg_get_functiondef(p.oid) def from pg_proc p join pg_namespace n on n.oid=p.pronamespace
    where n.nspname in ('academy_private','monc_access') and p.prokind='f' and p.prosrc like '%now()%' loop
   execute replace(f.def,'now()','public.class_now()');
  end loop;
 end $$;
 alter table academy_private.versions alter column submitted_at set default public.class_now();
 alter table academy_private.contact_log alter column created_at set default public.class_now();`);
 const at=async t=>run('update public.learning_clock set t=$1::timestamptz',t+'+09');
 const {course_id}=await create({...term,starts:'2027-05-06',title:'객실 정규반 · 목요일',slots:term.slots.map((x,i)=>({...x,staff:staff[i%3]}))});
 const enroll=async(member,name,cid=course_id,start='2027-05-06',end='2027-11-05')=>(await run('insert into academy_private.enrollments(course_id,member_id,display_name,starts_on,ends_on) values($1,$2,$3,$4,$5) returning id',cid,member,name,start,end)).id;
 const eid=await enroll(student,'김하늘'),second=await enroll(f.twin,'이가온');
 const weeks=term.slots.slice(0,7).map((s,i)=>({kind:i===1?'audio':i===3?'video':'text',prompt:s.subject+' 수업에서 연습한 내용을 복습하고 오늘의 답변을 제출해 주세요.'}));
 const start=()=>ac(0,'learn_start',{course_id,weeks});
 const home=()=>ac(student,'learn_home');
 const desk=()=>ac(0,'learn_class',{course_id});
 const access=async()=>db.transaction(async tx=>{
  await tx.query("select set_config('request.jwt.claim.sub',$1,true)",[student]);await tx.exec('set local role authenticated');
  return (await tx.query("select public.regular_shelf_access() a")).rows[0].a;
 });
 await run("insert into public.answers values($1,'지원 동기','수업에서 배운 표현으로 다듬은 지원 동기입니다.','final',now())",student);
 await run("insert into public.sojae_materials values($1,'첫 팀 프로젝트','팀 활동 경험',null,null,null,'active',now())",student);
 return {...f,at,eid,second,course_id,enroll,weeks,start,home,desk,access};
}
