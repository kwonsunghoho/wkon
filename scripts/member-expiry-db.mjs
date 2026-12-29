// 테스트용 임시 DB에서만 수강 기준과 일괄 해제의 원자성을 검증한다.
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
const {PGlite}=await import(pathToFileURL(process.env.ACADEMY_PGLITE_MODULE).href);
const db=new PGlite();
try {
 await db.exec(`
 create role anon;create role authenticated;
 create schema auth; create schema academy_private;
 create function auth.uid() returns uuid language sql as $$select '10000000-0000-0000-0000-000000000009'::uuid$$;
 create function public.is_admin() returns boolean language sql as $$select true$$;
 create function public.monc_norm_phone(text) returns text language sql as $$select $1$$;
 create table members(id uuid primary key,phone text,role text,archived_at timestamptz,verified_at timestamptz default now());
 create table academy_students(phone_norm text primary key,member_id uuid,valid_until date,status text,created_at timestamptz default now());
 create table academy_private.enrollments(id serial primary key,member_id uuid,status text,starts_on date,ends_on date);
 insert into members(id,phone,role) select ('10000000-0000-0000-0000-00000000000'||i)::uuid,i::text,'member' from generate_series(1,9)i;
 insert into academy_students(phone_norm,member_id,valid_until,status) select phone,case when phone='1' then null else id end,current_date+70,'approved' from members where phone<>'9';
 set timezone='Asia/Seoul';
 insert into academy_private.enrollments(member_id,status,starts_on,ends_on)
 select m.id,x.s,current_date+x.a,current_date+x.b from members m join (values
 ('1','active',-100,-1),('2','completed',-130,-50),('2','active',-35,0),
 ('3','active',10,90),('4','revoked',-20,-10),('5','active',-40,null),
 ('6','completed',-50,-4),('7','active',-10,-5),('7','active',1,60)
 ) x(p,s,a,b) on m.phone=x.p;`);
 await db.exec(await readFile('supabase/migrations/20261229080000_admin_student_expiry.sql','utf8'));
 await db.exec(await readFile('supabase/migrations/20261229083000_manual_student_ends.sql','utf8'));
 await db.exec(`
 create function public.monc_is_student() returns date language sql as $$select current_date$$;
 create function public.my_student_status() returns date language sql as $$select current_date$$;
 create function public.request_student_status() returns date language sql as $$select current_date$$;
 create function academy_private.current_students() returns date language sql as $$select current_date$$;
 create function public.oc_course_access(uuid,text,boolean) returns date language sql as $$select current_date$$;`);
 await db.exec(await readFile('supabase/migrations/20261229093500_unify_student_end.sql','utf8'));
 await db.exec(await readFile('supabase/migrations/20261229103000_manual_student_terms.sql','utf8'));
 const day=async offset=>(await db.query("select (current_date+$1::int)::text d",[offset])).rows[0].d;
 const writeDate=async(rows,end,action='set_end')=>(await db.query("select public.admin_student_expiry($1,$2::jsonb) as r",[action,JSON.stringify({rows,end})])).rows[0].r;
 await assert.rejects(writeDate({},'2026-12-18'),/forbidden/);
 const rpc=async expected=>(await db.query("select public.admin_student_expiry($1,$2::jsonb) as r",[expected?'revoke':'list',expected?JSON.stringify(expected):null])).rows[0].r;
 await assert.rejects(rpc(),/forbidden/);
 await db.exec("update members set role='admin' where id=auth.uid();set role authenticated");
 const initial=await rpc(),id=i=>'10000000-0000-0000-0000-00000000000'+i;
 assert.deepEqual([1,2,3,4,5,6,7,8].map(n=>initial[id(n)].state),['ended','active','upcoming','unknown','unknown','ended','upcoming','unknown']);
 for(const i of [1,2,3,6,7])assert.equal(initial[id(i)].end,initial[id(i)].until);
 assert.equal(initial[id(2)].until,await day(0));
 assert.equal(initial[id(7)].until,await day(60));
 const writeTerm=async(rows,start,months,end)=>(await db.query("select public.admin_student_expiry('set_term',$1::jsonb) as r",[JSON.stringify({rows,start,months,end})])).rows[0].r;
 const missing={[id(4)]:initial[id(4)],[id(8)]:initial[id(8)]};
 assert.deepEqual(await writeTerm(missing,'2026-12-11',6,'2027-06-10'),{changed:2});
 const group=await rpc();
 for(const i of [4,8]){
   assert.equal(group[id(i)].until,'2027-06-10');
   assert.equal(group[id(i)].months,6);
   await writeDate({[id(i)]:group[id(i)]},null,'clear_end');
 }
 assert.deepEqual(await rpc(),initial);
 await assert.rejects(writeDate(missing,null),/invalid_date/);
 await assert.rejects(writeDate({...missing,[id(2)]:initial[id(2)]},'2026-01-02'),/date_protected/);
 assert.deepEqual(await writeDate(missing,'2001-02-03'),{changed:2});
 const entered=await rpc();
 assert.equal(entered[id(4)].state,'ended');
 assert.equal(entered[id(8)].until,'2001-02-03');
 assert.equal(entered[id(8)].restore,initial[id(8)].until);
 await assert.rejects(rpc(missing),/selection_changed/);
 await assert.rejects(writeDate(missing,'2027-04-01'),/selection_changed/);
 await assert.rejects(writeDate({[id(4)]:entered[id(4)],[id(8)]:entered[id(8)]},'2026-12-31'),/date_protected/);
 await writeDate({[id(8)]:entered[id(8)]},'2099-01-01');
 const revised=await rpc();
 assert.equal(revised[id(8)].state,'known');
 assert.equal(revised[id(8)].until,'2099-01-01');
 await writeDate({[id(8)]:revised[id(8)]},null,'clear_end');
 assert.equal((await rpc())[id(8)].state,'unknown');
 assert.equal((await rpc())[id(8)].until,initial[id(8)].until);
 await db.exec("reset role;update academy_private.enrollments set status='active' where member_id::text like '%4';set role authenticated");
 const linked=(await rpc())[id(4)];
 assert.equal(linked.manual_at,null);
 assert.notEqual(linked.end,entered[id(4)].end);
 await assert.rejects(writeDate({[id(4)]:linked},'2027-04-01'),/date_protected/);
 assert.equal(linked.until,linked.end);
 console.log('직접 입력·일괄 입력·수정·초기화·수강 연동 통과');
 const single=async n=>({[id(n)]:(await rpc())[id(n)]});
 await assert.rejects(writeTerm(await single(8),'2026-12-11',3,'2027-03-10'),/invalid_term/);
 await assert.rejects(writeTerm(await single(8),'2026-12-11',6,'2027-06-11'),/invalid_term/);
 await assert.rejects(writeTerm(await single(4),'2026-12-11',6,'2027-06-10'),/date_protected/);
 for (const [start,months,end] of [['2026-12-11',6,'2027-06-10'],['2026-12-11',12,'2027-12-10'],['2024-02-29',12,'2025-02-27'],['2026-08-31',6,'2027-02-27']]){
   await writeTerm(await single(8),start,months,end);
   const r=(await rpc())[id(8)];
   assert.deepEqual([r.start,r.months,r.end,r.until],[start,months,end,end]);
 }
 await writeDate(await single(8),'2027-07-11');
 assert.equal((await rpc())[id(8)].months,null);
 await writeDate(await single(8),null,'clear_end');
 assert.equal((await rpc())[id(8)].until,initial[id(8)].until);
 console.log('개강일·6개월·1년·월말·윤년·계산 대조·직접 입력 전환 통과');
 const pair={[id(2)]:initial[id(2)],[id(3)]:initial[id(3)]};
 await assert.rejects(rpc({}),/invalid_selection/);
 await assert.rejects(rpc({...pair,[id(2)]:initial[id(3)]}),/selection_changed/);
 await db.exec("reset role;update academy_private.enrollments set ends_on=current_date+7 where member_id::text like '%3';set role authenticated");
 await assert.rejects(rpc(pair),/selection_changed/);
 assert.equal(Object.keys(await rpc()).length,8);
 await db.exec("reset role;update academy_private.enrollments set ends_on=current_date+90 where member_id::text like '%3';set role authenticated");
 assert.equal((await rpc())[id(3)].until,await day(90));
 assert.deepEqual(await rpc(pair),{changed:2});
 await assert.rejects(rpc(pair),/selection_changed/);
 assert.equal(Object.keys(await rpc()).length,6);
 await db.exec("reset role");
 await db.exec("update academy_private.enrollments set ends_on=current_date+100 where member_id::text like '%3'");
 assert.equal((await db.query("select valid_until from academy_students where phone_norm='3'")).rows[0].valid_until,null);
 await db.exec("update academy_private.enrollments set ends_on=current_date+120 where member_id::text like '%1'");
 assert.equal((await rpc())[id(1)].until,await day(120));
 await db.exec("update academy_students set valid_until=current_date+1 where phone_norm='1'");
 assert.equal((await rpc())[id(1)].until,await day(120));
 await db.exec("set timezone='Pacific/Honolulu'");
 assert.equal((await db.query("select my_student_status()=(now() at time zone 'Asia/Seoul')::date as ok")).rows[0].ok,true);
 assert.equal((await db.query('select count(*)::int n from academy_students where valid_until is null')).rows[0].n,2);
 assert.equal((await db.query('select count(*)::int n from academy_private.enrollments')).rows[0].n,9);
 console.log('일괄 해제, 재요청 차단, 권한, 변경 충돌, 종료일 당일·복수 수강·기록 없음 통과');
} finally {await db.close()}
