import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';

const repo=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const deps=process.argv[process.argv.indexOf('--deps')+1];
if(!process.argv.includes('--deps')||!deps)throw new Error('--deps 필요');
const {PGlite}=await import(pathToFileURL(path.join(deps,'node_modules/@electric-sql/pglite/dist/index.js')));
const db=new PGlite();
const ids=Object.fromEntries(['legacy','active','actual','future','expired','revoked','unverified','archived'].map((key,i)=>[key,'00000000-0000-4000-8000-'+String(i+1).padStart(12,'0')]));
await db.exec(`
create role anon; create role authenticated;
create schema academy_private; create schema monc_community;
create table public.members(id uuid primary key, phone text, verified_at timestamptz, archived_at timestamptz, agreed_at timestamptz);
create table public.academy_students(phone_norm text primary key, member_id uuid, status text, valid_until date);
create function public.monc_norm_phone(val text) returns text language sql immutable as $$select val$$;
create table academy_private.enrollments(member_id uuid, course_id int, status text);
create table academy_private.terms(course_id int, track text, sessions int);
insert into academy_private.terms values(1,'regular',8),(2,'short',8);
insert into public.members(id,phone,verified_at,archived_at,agreed_at) values
${Object.entries(ids).map(([k,v],i)=>`('${v}','test-${i}',${k==='unverified'?'null':'now()'},${k==='archived'?'now()':'null'},now())`).join(',')};
insert into public.academy_students select phone,id,'approved',
case when id='${ids.expired}' then current_date-1 else current_date+50 end from public.members;
insert into academy_private.enrollments values ('${ids.active}',1,'active'), ('${ids.actual}',1,'completed'), ('${ids.future}',2,'completed');`);
await db.exec(await fs.readFile(path.join(repo,'supabase/migrations/20261229002039_legacy_regular_completions.sql'),'utf8'));
for (const key of ['legacy','expired','revoked','unverified','archived']) await db.query('insert into academy_private.legacy_regular_completions(member_id,verification_source,revoked_at) values($1,\'owner_confirmed_legacy\',$2)',[ids[key],key==='revoked'?new Date():null]);
const access=async(key,kind='mock')=>(await db.query('select monc_community.monstudy_access($1,$2) as access',[key?ids[key]:null,kind])).rows[0].access;
assert.equal(await access('legacy'),'ok');
assert.equal(await access('active'),'completion');
assert.equal(await access('actual'),'ok');
assert.equal(await access('future'),'completion');
assert.equal(await access('expired'),'student');
assert.equal(await access('revoked'),'completion');
assert.equal(await access('unverified'),'student');
assert.equal(await access('archived'),'student');
assert.equal(await access(null),'login');
assert.equal(await access('active','self'),'ok');
assert.equal(await access('future','past'),'ok');
assert.equal(await access('legacy',null),null);
assert.equal((await db.query('select count(*)::int n from academy_private.enrollments')).rows[0].n,3);
assert.equal((await db.query('select count(*)::int n from academy_private.legacy_regular_completions where completed_on is not null')).rows[0].n,0);
assert.equal((await db.query("select has_table_privilege('authenticated','academy_private.legacy_regular_completions','select') ok")).rows[0].ok,false);
assert.equal((await db.query("select has_function_privilege('authenticated','monc_community.monstudy_access(uuid,text)','execute') ok")).rows[0].ok,false);
await db.query('delete from public.members where id=$1',[ids.legacy]);
assert.equal((await db.query('select count(*)::int n from academy_private.legacy_regular_completions where member_id=$1',[ids.legacy])).rows[0].n,0);
await db.close();
console.log('통과: 기존 확인수료·정상수료·미수료·미래회원·인증만료·철회·비회원·두 다른 클래스·개인정보 권한·기존 수강·탈퇴 연동');
