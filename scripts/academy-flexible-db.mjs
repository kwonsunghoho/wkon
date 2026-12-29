import {trainingFixture} from './academy-training-db.mjs';
import {readFile} from 'node:fs/promises';
export async function flexibleFixture(){
 const f=await trainingFixture();
 for(const file of ['20261222143000_monc_staff_desks','20261224073322_monc_calendar_access','20261229095702_allow_parallel_classes','20261229122600_flexible_class_seats']){
  const src=(await readFile('supabase/migrations/'+file+'.sql','utf8')).replaceAll('\r\n','\n');
  await f.db.exec(src.replaceAll('now()','public.class_now()'));
 }
 await f.at('2027-07-07 14:00');
 for(const [i,uid] of [f.student,f.twin].entries()){
  await f.run("update public.members set phone=$1,verified_at=now() where id=$2",'0000000110'+i,uid);
  await f.run("insert into public.academy_students(phone_norm,member_id,status,valid_until) values($1,$2,'approved',current_date+720)",'0000000110'+i,uid);
 }
 return f;
}
