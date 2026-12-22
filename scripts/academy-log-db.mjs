import {setupFixture} from './regular-setup-db.mjs';
import {readFile} from 'node:fs/promises';
export async function installClassRoster(f){
 for(const file of ['20261218141000_monc_roster_owner','20261218160000_monc_class_names','20261218170000_monc_direct_class_books']){
  await f.db.exec((await readFile('supabase/migrations/'+file+'.sql','utf8')).replaceAll('now()','public.class_now()'));
 }
}
export async function installBookMemos(f){
 for(const file of ['20261218130000_monc_full_logbook','20261218133000_monc_admin_book_practice','20261218180000_monc_logbook_memos','20261222131500_monc_memo_recovery','20261222131600_monc_class_task_totals']){
  await f.db.exec((await readFile('supabase/migrations/'+file+'.sql','utf8')).replaceAll('now()','public.class_now()'));
 }
}
export async function bookFixture(){
 const f=await setupFixture();
 await f.db.exec((await readFile('supabase/migrations/20261218082711_monc_academy_log.sql','utf8')).replaceAll('now()','public.class_now()'));
 await f.db.exec((await readFile('supabase/migrations/20261218083511_monc_registered_log_access.sql','utf8')).replaceAll('now()','public.class_now()'));
 await f.db.exec((await readFile('supabase/migrations/20261218084551_monc_log_curriculum.sql','utf8')).replaceAll('now()','public.class_now()'));
 await f.db.exec((await readFile('supabase/migrations/20261218090026_monc_auto_log_practice.sql','utf8')).replaceAll('now()','public.class_now()'));
 await f.db.exec(await readFile('supabase/migrations/20261218093000_monc_preparation_sheet.sql','utf8'));
 await f.db.exec(await readFile('supabase/migrations/20261218100000_monc_voice_sheet.sql','utf8'));
 await f.db.exec((await readFile('supabase/migrations/20261218120000_monc_running_classes.sql','utf8')).replaceAll('now()','public.class_now()'));
 await f.db.exec(await readFile('supabase/migrations/20261218122000_monc_fixed_curriculum.sql','utf8'));
 await f.db.exec(await readFile('supabase/migrations/20261218150000_monc_skip_logbook_holidays.sql','utf8'));
 const subjects=(await f.ac(0,'term_board',{})).regular_subjects;
 f.term.slots.forEach((slot,i)=>{slot.subject=subjects[i]});
 await f.at('2027-05-06 15:00');
 return f;
}
