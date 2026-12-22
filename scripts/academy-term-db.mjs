// 로컬 합성 계정 전용. 운영 연결과 실거래가 없다.
import {staffFixture} from './staff-dispatch-db.mjs';
import {deadlines} from './operations-clock.mjs';
import {readFile} from 'node:fs/promises';
import {randomUUID} from 'node:crypto';
export async function termFixture(){
 const f=await staffFixture({names:['한지우','윤서진','이가람','정다온']});
 const {db,run,staff,people,student,ac,op}=f;
 await db.exec(await readFile('supabase/migrations/20261217155212_monc_work_flow.sql','utf8'));
 // 과거 모의 수업일보다 먼저 직원 직무를 부여한다.
 await db.exec("update monc_access.grants set granted_at='2026-12-10 13:00+09'");
 await deadlines(db);
 if(process.env.MONC_ACADEMY_BASELINE)await db.exec(await readFile(process.env.MONC_ACADEMY_BASELINE,'utf8'));
 await db.exec(await readFile('supabase/migrations/20261218031905_monc_academy_intake.sql','utf8'));
 await run("update public.members set name='김하늘',email='student@example.test' where id=$1",student);
 const prepare=async()=>{for(const i of [0,1,2,3]){
  const l=await op(i,'work_library');
  for(const r of l.learning.filter(z=>z.staff_id===staff[i]&&z.critical)){
   const g=l.guides.find(v=>v.id===r.guide_id),d={target:staff[i],guide_id:g.id,grant_key:r.grant_key,version:g.version};
   await op(i,'work_learn',{...d,checked:g.steps,request_id:randomUUID()});
   await op(i===0?1:0,'work_sign',{...d,request_id:randomUUID()});
  }
 }};
 const post=(i,a,p={})=>ac(i,'term_'+a,{request_id:randomUUID(),...p});
 const term={title:'객실 정규반 · 화요일 오후',starts:'2027-02-02',time:'14:00',slots:['면접 답변','보이스','기업 분석','스피치','영상 면접','롤플레이','면접 실습','종합 피드백'].map((subject,i)=>({staff:staff[i%3],subject}))};
 const create=async (t=term)=>post(0,'create',{...t,preview:(await post(0,'preview',t)).lessons});
 return {...f,prepare,post,term,create};
}
