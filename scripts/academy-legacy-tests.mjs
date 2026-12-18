import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {bookFixture} from './academy-log-db.mjs';
const {db,ac,student,people}=await bookFixture();
try{
 await db.exec("alter table public.members add column if not exists archived_at timestamptz;create or replace function public.monc_is_student() returns boolean language sql as $$select true$$;");
 for(const name of ['20261218103000_monc_private_legacy_books','20261218110000_monc_legacy_reader']){
  await db.exec(await readFile('supabase/migrations/'+name+'.sql','utf8'));
 }
 const hash='encode(sha256(\'abc\'::bytea),\'hex\')';
 await db.exec(`insert into academy_private.legacy_book_parts values(${hash},'abc');
 insert into academy_private.legacy_books(member_id,source_hash,source_name,source_batch,valid_until) values('${student}',${hash},'test','sample',current_date+15);
 insert into academy_private.legacy_book_layout values('${student}',${hash},1,${hash});`);
 const original=await ac(student,'legacy_read',{});
 assert.equal(original.file,'YWJj');
 assert.equal((await ac(student,'bootstrap',{})).legacy,true);
 const page={anchor:'c5',source:original.source,value:'계속 작성',revision:0};
 assert.ok(!(await ac(people[0],'legacy_read',{member_id:student})));
 assert.ok(!(await ac(people[0],'legacy_write',page)));
 assert.equal((await ac(student,'legacy_write',page)).revision,1);
 await assert.rejects(ac(student,'legacy_write',page),/conflict/);
 await assert.rejects(ac(student,'legacy_write',{...page,source:'other'}),/read_only/);
 const second=await ac(student,'legacy_read',{});
 assert.equal(second.notes.c5.value,page.value);assert.equal(second.file,original.file);
 await db.exec('update academy_private.legacy_books set valid_until=current_date-1');
 const past=await ac(student,'legacy_read',{});
 assert.equal(past.file,null);assert.equal(past.notes.c5.value,page.value);
 await assert.rejects(ac(student,'legacy_write',{...page,revision:1}),/read_only/);
 console.log('본인 확인, 타인 차단, 동시 수정, 원본 보존, 만료 확인 완료');
}finally{await db.close()}
