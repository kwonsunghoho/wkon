// 합성 계정 전용. 정규반·상담·직원별 권한 변경을 실제 적용 순서로 불러온다.
import {bookFixture,installClassRoster,installBookMemos} from './academy-log-db.mjs';
import {readFile} from 'node:fs/promises';

export async function consultations(){
 const f=await bookFixture();
 await installClassRoster(f);
 await installBookMemos(f);
 const load=async file=>f.db.exec((await readFile('supabase/migrations/'+file+'.sql','utf8')).replaceAll('now()','public.class_now()'));
 await load('20261222143000_monc_staff_desks');
 await f.db.exec('create table if not exists public.site_config(key text primary key, value jsonb)');
 await load('20261222143100_monc_staff_profiles');
 await load('20261222143200_monc_owner_staff_only');
 await load('20261224073322_monc_calendar_access');
 await load('20261226055444_monc_consult_notes');
 const save=(i,p)=>f.post(i,'consult_save',{channel:'kakao',...p});
 const list=(i,p)=>f.post(i,'board',{desk:'consult',filter:'open',...p});
 const detail=(i,id)=>f.post(i,'consult_detail',{id});
 return {...f,save,list,detail};
}
