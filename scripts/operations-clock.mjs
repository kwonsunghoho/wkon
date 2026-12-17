// 로컬 합성 DB에서만 시간을 이동한다. 운영 RPC에는 시각 매개변수를 두지 않는다.
import {readFile} from 'node:fs/promises';
export async function deadlines(db,simulate=false){
 await db.exec(await readFile('supabase/migrations/20261217201151_monc_work_deadlines.sql','utf8'));
 await db.exec(await readFile('supabase/migrations/20261217203207_monc_staff_handover.sql','utf8'));
 await db.exec(await readFile('supabase/migrations/20261217210557_monc_work_library.sql','utf8'));
 await db.exec(await readFile('supabase/migrations/20261217210616_monc_work_performance.sql','utf8'));
 if(!simulate)return;
 if (db.constructor.name==='Client'||!db.exec||!db.query)throw Error('local fixture only');
 // 같은 DB 안의 테스트 전용 시계를 읽어 기한 직전과 경계값을 검증한다.
 await db.exec(`create table public.fixture_time(t timestamptz not null);
 insert into public.fixture_time values(now());
 create function public.fixture_now() returns timestamptz language sql stable as $$select t from public.fixture_time$$;
 do $$ declare f record;
 begin
  for f in select pg_get_functiondef(p.oid) as src from pg_proc p join pg_namespace n on p.pronamespace=n.oid
    where n.nspname='operations_private' and p.prokind='f' and p.prosrc like '%now()%' loop
   execute replace(f.src,'now()','public.fixture_now()');
  end loop;
 end $$;
 alter table operations_private.extensions alter column asked_at set default public.fixture_now();
 alter table operations_private.history alter column created_at set default public.fixture_now();
 alter table operations_private.items alter column created_at set default public.fixture_now();`);
 return async local=>db.query('update public.fixture_time set t=$1::timestamptz',[local+'+09']);
}
