import {fixture} from './hub-db.mjs';
import {readFile} from 'node:fs/promises';
export async function setupFixture(){
 const f=await fixture();
 await f.db.exec((await readFile('supabase/migrations/20261218082000_monc_regular_setup.sql','utf8')).replaceAll('now()','public.class_now()'));
 await f.at('2027-01-02 15:00');
 await f.run("update public.members set name='이가온', email='gaon@example.test' where id=$1",f.twin);
 return f;
}
