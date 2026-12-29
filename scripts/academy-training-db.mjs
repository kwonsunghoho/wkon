import {bookFixture,installClassRoster,installBookMemos} from './academy-log-db.mjs';
import {readFile} from 'node:fs/promises';
import {randomUUID} from 'node:crypto';
export async function trainingFixture(){
 const f=await bookFixture(),{db,student,twin,run,ac,eid,course_id,at}=f;
 await installClassRoster(f);await installBookMemos(f);
 for (const name of ['supabase/migrations/20261226072055_monc_student_center.sql','supabase/migrations/20261229115814_recurring_training.sql']){
   await db.exec((await readFile(name,'utf8')).replaceAll('now()','public.class_now()'));
 }
 const home=async()=> (await ac(student,'learn_home')).courses.find(c=>c.id===eid);
 const training=async()=> (await home()).training[0];
 const change=(decision='graduate',version=null,i=0,id=eid)=>ac(i,'training_change',{enrollment:id,course_id,training:'voice',decision,version,note:'호흡이 안정적이고 문장 끝까지 소리가 잘 이어져요. 이제 답변에 집중해 보세요.'});
 const open=task_id=>ac(student,'open',{task_id,enrollment_id:eid});
 const upload=async (i=student,id=eid,task_id)=>{
   const {work}=await ac(i,'open',{task_id,enrollment_id:id});
   const m=await ac(i,'media_prepare',{work_id:work.id,name:'기초발성.m4a',mime:'audio/mp4',bytes:500});
   await run(`insert into storage.objects(bucket_id,name,metadata) values($1,$2,'{"size":500,"mimetype":"audio/mp4"}')`,m.bucket,m.object_path);
   await ac(i,'media_finish',{id:m.id});
   const v=await ac(i,'submit',{work_id:work.id,revision:work.revision,media_id:m.id,request_id:randomUUID(),body:''});
   return {v,work,m};
 };
 return {...f,home,training,change,open,upload};
}
