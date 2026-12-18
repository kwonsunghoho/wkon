import {flightFixture} from './flight-db.mjs';
import {readFile} from 'node:fs/promises';
export async function fixture(){
 process.env.MONC_EXPANSION='1';
 const f=await flightFixture(),{db,people}=f;
 await db.exec((await readFile('supabase/migrations/20261218071000_monc_hub.sql','utf8')).replaceAll('now()','public.class_now()'));
 await f.run("update academy_private.enrollments e set ends_on='2027-02-28' where e.starts_on<'2027-01-01' and not exists(select 1 from academy_private.terms t where t.course_id=e.course_id)");
 const hub=(i,a,p={})=>db.transaction(async tx=>{
   await tx.query("select set_config('request.jwt.claim.sub',$1,true),set_config('request.jwt.claim.role','authenticated',true)",[people[i]||i]);
   await tx.exec('set local role authenticated');
   return (await tx.query("select public.monc_hub_api($1,$2) r",[a,p])).rows[0].r;
 });
 const worker=async(a,p)=> (await db.query("select public.monc_hub_worker($1,$2) r",[a,p])).rows[0].r;
 return {...f,hub,worker};
}
