import {setupFixture} from './regular-setup-db.mjs';
import {readFile} from 'node:fs/promises';
export async function bookFixture(){
 const f=await setupFixture();
 await f.db.exec((await readFile('supabase/migrations/20261218090000_monc_academy_log.sql','utf8')).replaceAll('now()','public.class_now()'));
 await f.at('2027-05-06 15:00');
 return f;
}
