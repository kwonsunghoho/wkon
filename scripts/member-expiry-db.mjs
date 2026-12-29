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
 const writeDate=async(rows,end,action='set_end')=>(await db.query("select public.admin_student_expiry($1,$2::jsonb) as r",[action,JSON.stringify({rows,end})])).rows[0].r;
 await assert.rejects(writeDate({},'2026-12-18'),/forbidden/);
 const rpc=async expected=>(await db.query("select public.admin_student_expiry($1,$2::jsonb) as r",[expected?'revoke':'list',expected?JSON.stringify(expected):null])).rows[0].r;
 await assert.rejects(rpc(),/forbidden/);
 await db.exec("update members set role='admin' where id=auth.uid();set role authenticated");
 const initial=await rpc(),id=i=>'10000000-0000-0000-0000-00000000000'+i;
 assert.deepEqual([1,2,3,4,5,6,7,8].map(n=>initial[id(n)].state),['ended','active','upcoming','unknown','unknown','ended','upcoming','unknown']);
 const missing={[id(4)]:initial[id(4)],[id(8)]:initial[id(8)]};
 await assert.rejects(writeDate(missing,null),/invalid_date/);
 await assert.rejects(writeDate({...missing,[id(2)]:initial[id(2)]},'2026-01-02'),/date_protected/);
 assert.deepEqual(await writeDate(missing,'2001-02-03'),{changed:2});
 const entered=await rpc();
 assert.equal(entered[id(4)].state,'ended');
 assert.equal(entered[id(8)].until,initial[id(8)].until);
 await assert.rejects(rpc(missing),/selection_changed/);
 await assert.rejects(writeDate(missing,'2027-04-01'),/selection_changed/);
 await assert.rejects(writeDate({[id(4)]:entered[id(4)],[id(8)]:entered[id(8)]},'2026-12-31'),/date_protected/);
 await writeDate({[id(8)]:entered[id(8)]},'2099-01-01');
 const revised=await rpc();
 assert.equal(revised[id(8)].state,'known');
 await writeDate({[id(8)]:revised[id(8)]},null,'clear_end');
 assert.equal((await rpc())[id(8)].state,'unknown');
 await db.exec("reset role;update academy_private.enrollments set status='active' where member_id::text like '%4';set role authenticated");
 const linked=(await rpc())[id(4)];
 assert.equal(linked.manual_at,null);
 assert.notEqual(linked.end,entered[id(4)].end);
 await assert.rejects(writeDate({[id(4)]:linked},'2027-04-01'),/date_protected/);
 console.log('직접 입력·일괄 입력·수정·초기화·수업 연결 우선·혜택 기한 유지 통과');
 const pair={[id(1)]:initial[id(1)],[id(6)]:initial[id(6)]};
 await assert.rejects(rpc({}),/invalid_selection/);
 await assert.rejects(rpc({...pair,[id(1)]:initial[id(6)]}),/selection_changed/);
 await db.exec("reset role;update academy_private.enrollments set ends_on=current_date+7 where member_id::text like '%6';set role authenticated");
 await assert.rejects(rpc(pair),/selection_changed/);
 assert.equal(Object.keys(await rpc()).length,8);
 await db.exec("reset role;update academy_private.enrollments set ends_on=current_date-4 where member_id::text like '%6';set role authenticated");
 assert.deepEqual(await rpc(pair),{changed:2});
 await assert.rejects(rpc(pair),/selection_changed/);
 assert.equal(Object.keys(await rpc()).length,6);
 await db.exec("reset role");
 assert.equal((await db.query('select count(*)::int n from academy_students where valid_until is null')).rows[0].n,2);
 assert.equal((await db.query('select count(*)::int n from academy_private.enrollments')).rows[0].n,9);
 console.log('일괄 해제, 재요청 차단, 권한, 변경 충돌, 종료일 당일·복수 수강·기록 없음 통과');
} finally {await db.close()}
