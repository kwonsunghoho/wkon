// 운영 DB와 분리된 PostgreSQL에서 실제 SQL 권한·상태 전이를 검사한다.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const deps=process.argv[process.argv.indexOf('--deps')+1];
if(!deps || !process.argv.includes('--deps')) throw new Error('임시 테스트 의존성 경로를 --deps로 지정하세요.');
const {PGlite}=await import(pathToFileURL(path.resolve(deps,'node_modules/@electric-sql/pglite/dist/index.js')));
const {pg_trgm}=await import(pathToFileURL(path.resolve(deps,'node_modules/@electric-sql/pglite/dist/contrib/pg_trgm.js')));
const db=new PGlite({extensions:{pg_trgm}});
const ids={a:'00000000-0000-4000-8000-000000000011',b:'00000000-0000-4000-8000-000000000012',c:'00000000-0000-4000-8000-000000000013',admin:'00000000-0000-4000-8000-000000000021'};
await db.exec(`create role anon;create role authenticated;create role service_role bypassrls;create schema auth;create schema storage;create schema extensions;
create table auth.users(id uuid primary key);create table public.members(id uuid primary key references auth.users(id) on delete cascade,name text,phone text,agreed_at timestamptz,terms_version text,role text);
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
grant usage on schema auth to anon,authenticated,service_role;grant execute on function auth.uid() to anon,authenticated,service_role;
create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint);
insert into auth.users values ${Object.values(ids).map(v=>`('${v}')`).join(',')};
insert into public.members select id,'테스트 회원','010-0000-0000',now(),'2026-10-05',case when id='${ids.admin}' then 'admin' else 'member' end from auth.users;`);
await db.exec(await fs.readFile(path.join(root,'supabase/migrations/20261013090000_community.sql'),'utf8'));
await db.exec(await fs.readFile(path.join(root,'supabase/migrations/20261103102312_community_study_custom_fields.sql'),'utf8'));
await db.exec(await fs.readFile(path.join(root,'supabase/migrations/20261103115108_community_optional_application_message.sql'),'utf8'));
await db.exec(await fs.readFile(path.join(root,'supabase/migrations/20261103115812_community_remove_study_member.sql'),'utf8'));
await db.exec(await fs.readFile(path.join(root,'supabase/migrations/20261103130738_community_study_reopen.sql'),'utf8'));
await db.exec(await fs.readFile(path.join(root,'supabase/migrations/20261103131442_community_study_contact_consent.sql'),'utf8'));
await db.exec(await fs.readFile(path.join(root,'supabase/migrations/20261105062252_community_study_management.sql'),'utf8'));
await db.exec(await fs.readFile(path.join(root,'supabase/migrations/20261110102840_community_activity_categories.sql'),'utf8'));
await db.exec(await fs.readFile(path.join(root,'supabase/migrations/20261111131238_volunteer_companions.sql'),'utf8'));
await db.exec(await fs.readFile(path.join(root,'supabase/migrations/20261121100000_community_interview_experiences.sql'),'utf8'));
await db.exec(await fs.readFile(path.join(root,'supabase/migrations/20261121134000_community_experience_midyear.sql'),'utf8'));
await db.exec(await fs.readFile(path.join(root,'supabase/migrations/20261205091803_community_experience_preparation_excerpt.sql'),'utf8'));
await db.exec(await fs.readFile(path.join(root,'supabase/migrations/20261205095829_community_study_public_nickname.sql'),'utf8'));
let checks=0;
async function call(role,uid,fn,action,data={}){
  await db.exec(`reset role;set request.jwt.claim.sub='${uid||''}';set role ${role};`);
  try{return (await db.query(`select public.${fn}($1,$2::jsonb) result`,[action,JSON.stringify(data)])).rows[0].result;}finally{await db.exec('reset role');}
}
async function ok(name,fn){await fn();checks++;process.stdout.write('통과: '+name+'\n');}
async function denied(fn,part){await assert.rejects(fn,err=>!part||String(err.message).includes(part));}
const member=async(u,a,d)=>{if(a==='apply'&&d.contact_consent===undefined){const s=(await db.query('select owner_id from monc_community.studies where id=$1',[d.id])).rows[0];d={...d,contact_consent:true,contact_owner:s?.owner_id};}return call('authenticated',u,'community_member',a,d);};
const admin=(a,d)=>call('authenticated',ids.admin,'community_admin',a,d);
const read=(a,d)=>call('anon',null,'community_read',a,d);
const profiles={};
await ok('비회원 쓰기·회원 관리 권한 차단',async()=>{
  await denied(()=>call('anon',null,'community_member','profile-save',{nickname:'거짓회원'}));
  await denied(()=>call('authenticated',ids.a,'community_admin','queue'),'forbidden');
  await db.exec('set role authenticated');await denied(()=>db.query('select public.community_cleanup_candidates()'));await denied(()=>db.query('select public.community_asset_access($1,$2,false)',[ids.a,ids.b]));await db.exec('reset role');
  await db.exec('set role authenticated');await denied(()=>db.query('select * from monc_community.profiles'));await db.exec('reset role');
});
await ok('프로필 저장과 닉네임 중복 방지',async()=>{
 for(const [key,u] of Object.entries(ids)) profiles[key]=(await member(u,'profile-save',{nickname:'테스트'+key,goals:'공통',skills:['basic','voice'],sample_scope:'organizer'})).item;
 await denied(()=>member(ids.b,'profile-save',{nickname:'테스트a'}));
 await denied(()=>member(ids.a,'profile-save',{nickname:'테스트a',skills:['invalid']}),'bad_skills');
});
let post,comment,study,proof,asset;
const customDraft={title:'직접 모집 조건 검사',mode:'online',schedule:'매주 수요일',capacity:4,description:'직접 작성한 조건을 보고 지원합니다.',min_level:0,required_skills:[]};
let customStudy;
await ok('선택 조건·태그 없이 개설하고 직접 조건·태그 저장·검색·수정',async()=>{
 customStudy=(await member(ids.c,'study-save-custom',customDraft)).id;
 assert.deepEqual((await read('study',{id:customStudy})).item.tags,[]);
 await member(ids.c,'study-save-custom',{...customDraft,id:customStudy,recruitment_conditions:['  수요일 참석  ','','수요일 참석'],tags:['즉흥질문','초보환영']});
 const item=(await read('study',{id:customStudy})).item;
 assert.deepEqual(item.recruitment_conditions,['수요일 참석']);
 assert.deepEqual(item.tags,['즉흥질문','초보환영']);
 assert.ok((await read('studies',{q:'즉흥질문'})).items.some(v=>v.id===customStudy));
 await member(ids.c,'study-save',{...customDraft,id:customStudy});
 assert.deepEqual((await read('study',{id:customStudy})).item.tags,item.tags);
});
await ok('공개 스터디 목록과 상세에는 현재 모집자의 공개 닉네임만 표시',async()=>{
 const list=(await read('studies',{})).items;
 const listed=list.find(item=>item.id===customStudy);
 assert.equal(listed.owner_nickname,'테스트c');
 assert.equal(listed.owner_id,undefined);
 assert.equal(listed.phone,undefined);
 assert.equal((await read('study',{id:customStudy})).item.owner_nickname,'테스트c');
 await db.query('update monc_community.profiles set blocked=true where user_id=$1',[ids.c]);
 try {
  assert.equal((await read('study',{id:customStudy})).item.owner_nickname,null);
 } finally {
  await db.query('update monc_community.profiles set blocked=false where user_id=$1',[ids.c]);
 }
});
await ok('지원 이유는 빈칸·짧은 글 허용, 1500자 상한 유지',async()=>{
 await denied(()=>member(ids.a,'apply',{id:customStudy,message:'가'.repeat(1501)}),'applications_message_check');
 const empty=(await member(ids.a,'apply',{id:customStudy,message:''})).id;
 assert.equal((await db.query('select message from monc_community.applications where id=$1',[empty])).rows[0].message,'');
 await member(ids.a,'application-withdraw',{id:empty});
 const short=(await member(ids.a,'apply',{id:customStudy,message:'함께'})).id;
 assert.equal((await db.query('select message from monc_community.applications where id=$1',[short])).rows[0].message,'함께');
 await member(ids.a,'application-withdraw',{id:short});
});
await ok('직접 조건·태그는 지원을 막지 않고 타인 수정·잘못된 입력은 차단',async()=>{
 await member(ids.b,'apply',{id:customStudy,message:'함께 연습하고 싶습니다.'});
 await denied(()=>member(ids.a,'study-save-custom',{...customDraft,id:customStudy,tags:['타인수정']}),'forbidden');
 for(const extra of [{tags:Array(6).fill('태그')},{tags:['가'.repeat(21)]},{tags:[1]},{tags:null},{recruitment_conditions:Array(11).fill('조건')},{recruitment_conditions:['가'.repeat(201)]}]){
   await denied(()=>member(ids.c,'study-save-custom',{...customDraft,id:customStudy,...extra}),'bad_study_texts');
 }
 assert.deepEqual((await read('study',{id:customStudy})).item.tags,['즉흥질문','초보환영']);
 await member(ids.c,'study-save-custom',{...customDraft,id:customStudy,tags:[],recruitment_conditions:[]});
 assert.deepEqual((await read('study',{id:customStudy})).item.tags,[]);
 assert.deepEqual((await read('study',{id:customStudy})).item.recruitment_conditions,[]);
 await member(ids.c,'study-close',{id:customStudy});
});
await ok('지원 제외·참여자 내보내기 권한과 안내 접근 회수',async()=>{
 const id=(await member(ids.a,'study-save-custom',customDraft)).id;
 const pending=(await member(ids.b,'apply',{id,message:''})).id;
 await denied(()=>member(ids.c,'application-decide',{id:pending,decision:'reject'}),'forbidden');
 await member(ids.a,'application-decide',{id:pending,decision:'reject'});
 assert.equal((await member(ids.a,'study-state',{id})).applications.length,0);
 const next=(await member(ids.b,'apply',{id,message:''})).id;
 await member(ids.a,'application-decide',{id:next,decision:'accept'});
 await member(ids.a,'study-guide',{id,guide:'참여자 전용 안내'});
 await denied(()=>member(ids.c,'study-remove-member',{id,profile_id:profiles.b.id}),'forbidden');
 await denied(()=>member(ids.a,'study-remove-member',{id,profile_id:profiles.a.id}),'bad_member');
 await denied(()=>member(ids.a,'study-remove-member',{id,profile_id:profiles.c.id}),'bad_member');
 await denied(()=>call('anon',null,'community_member','study-remove-member',{id,profile_id:profiles.b.id}));
 await member(ids.a,'study-remove-member',{id,profile_id:profiles.b.id});
 assert.equal((await read('study',{id})).item.members,1);
 const state=await member(ids.b,'study-state',{id});assert.equal(state.joined,false);assert.equal(state.member_guide,null);assert.equal(state.application.status,'removed');
 await denied(()=>member(ids.a,'study-remove-member',{id,profile_id:profiles.b.id}),'bad_member');
 assert.equal((await member(ids.a,'study-state',{id})).members.length,1);
});
await ok('마감 유지·결원 알림·재모집·활동 종료 구분',async()=>{
 const id=(await member(ids.a,'study-save-custom',{...customDraft,capacity:2})).id;
 const app=(await member(ids.b,'apply',{id,message:''})).id;
 await member(ids.a,'application-decide',{id:app,decision:'accept'});
 await member(ids.a,'study-guide',{id,guide:'마감 후 유지할 안내'});
 await member(ids.a,'study-close',{id});
 assert.equal((await member(ids.b,'study-state',{id})).member_guide,'마감 후 유지할 안내');
 assert.ok((await read('studies',{recruitment:'closed'})).items.some(v=>v.id===id));
 assert.ok(!(await read('studies',{recruitment:'open'})).items.some(v=>v.id===id));
 await denied(()=>member(ids.a,'study-reopen',{id}),'study_full');
 await denied(()=>member(ids.b,'study-reopen',{id}),'forbidden');
 await member(ids.b,'study-leave',{id});
 assert.ok((await db.query("select 1 from monc_community.notices where user_id=$1 and target_id=$2 and title like '%빈자리%'",[ids.a,id])).rows.length);
 assert.equal((await read('study',{id})).item.status,'closed');
 await member(ids.a,'study-save-custom',{...customDraft,id,capacity:2});
 await member(ids.a,'study-reopen',{id});
 assert.equal((await read('study',{id})).item.status,'open');
 assert.equal((await member(ids.a,'study-state',{id})).member_guide,'마감 후 유지할 안내');
 const again=(await member(ids.b,'apply',{id,message:''})).id;
 await member(ids.a,'application-decide',{id:again,decision:'accept'});
 await member(ids.a,'study-close',{id});
 await member(ids.a,'study-remove-member',{id,profile_id:profiles.b.id});
 assert.equal((await read('study',{id})).item.status,'closed');
 await member(ids.a,'study-reopen',{id});
 await member(ids.a,'study-end',{id});
 assert.equal((await read('study',{id})).item.status,'ended');
 await denied(()=>member(ids.a,'study-reopen',{id}),'study_closed');
 await denied(()=>member(ids.a,'study-close',{id}),'study_closed');
 await denied(()=>member(ids.b,'apply',{id,message:''}),'study_closed');
 await db.query("update monc_community.studies set status='hidden' where id=$1",[id]);
 await denied(()=>member(ids.a,'study-reopen',{id}),'study_closed');
 assert.ok(!(await read('studies',{recruitment:'all'})).items.some(v=>v.id===id));
});
await ok('실명·연락처 동의·조장 한정·철회·인계·종료 접근 차단',async()=>{
 const id=(await member(ids.a,'study-save-custom',{...customDraft,title:'연락처 보호 검사',capacity:5})).id;
 const raw=(u,data)=>call('authenticated',u,'community_member','apply',{id,message:'',...data});
 await denied(()=>raw(ids.b,{}),'contact_consent_required');
 await denied(()=>raw(ids.b,{contact_consent:true,contact_owner:ids.c}),'contact_owner_changed');
 await db.query("update public.members set phone='invalid' where id=$1",[ids.b]);
 await denied(()=>member(ids.b,'apply',{id,message:''}),'contact_incomplete');
 await db.query("update public.members set phone='010-0000-0000' where id=$1",[ids.b]);
 let aid=(await member(ids.b,'apply',{id,message:''})).id;
 let state=await member(ids.a,'study-state',{id});assert.equal(state.applications[0].contact.name,'테스트 회원');
 assert.ok(!JSON.stringify(await member(ids.c,'study-state',{id})).includes('010-0000'));
 assert.ok(!JSON.stringify(await read('study',{id})).includes('010-0000'));
 await db.exec('set role authenticated');await denied(()=>db.query('select * from monc_community.study_contact_consents'));await denied(()=>db.query('select monc_community.study_contact($1,$2,$3)',[id,ids.b,ids.a]));await db.exec('reset role');
 await member(ids.b,'application-withdraw',{id:aid});assert.equal((await member(ids.a,'study-state',{id})).applications.length,0);
 aid=(await member(ids.b,'apply',{id,message:''})).id;await member(ids.a,'application-decide',{id:aid,decision:'reject'});
 assert.equal((await member(ids.a,'study-state',{id})).applications.length,0);
 aid=(await member(ids.b,'apply',{id,message:''})).id;await member(ids.a,'application-decide',{id:aid,decision:'accept'});
 const cid=(await member(ids.c,'apply',{id,message:''})).id;await member(ids.a,'application-decide',{id:cid,decision:'accept'});
 await member(ids.a,'study-transfer',{id,profile_id:profiles.c.id});
 state=await member(ids.c,'study-state',{id});assert.ok(state.members.every(m=>m.contact===null));
 await member(ids.b,'study-contact-consent',{id,contact_consent:true,contact_owner:ids.c});
 state=await member(ids.c,'study-state',{id});assert.equal(state.members.find(m=>m.profile.id===profiles.b.id).contact.phone,'010-0000-0000');
 assert.ok((await member(ids.a,'study-state',{id})).members.every(m=>m.contact===null));
 await member(ids.c,'study-close',{id});assert.ok((await member(ids.c,'study-state',{id})).members.some(m=>m.contact));
 await member(ids.c,'study-remove-member',{id,profile_id:profiles.b.id});assert.ok(!(await member(ids.c,'study-state',{id})).members.some(m=>m.contact));
 await member(ids.c,'study-end',{id});assert.ok((await member(ids.c,'study-state',{id})).members.every(m=>m.contact===null));
 await denied(()=>member(ids.b,'study-contact-consent',{id,contact_consent:true,contact_owner:ids.c}),'study_closed');
});
await ok('운영 관리자 전체 조회·동의 없는 기존 연락처·타인 접근 차단',async()=>{
 const id=(await member(ids.a,'study-save-custom',{...customDraft,title:'운영 관리자 검증 스터디',capacity:3})).id;
 const aid=(await member(ids.b,'apply',{id,message:'함께 준비합니다.'})).id;
 await db.query('delete from monc_community.study_contact_consents where study_id=$1',[id]);
 assert.equal((await member(ids.a,'study-state',{id})).applications[0].contact,null);
 const state=await member(ids.admin,'study-state',{id});assert.equal(state.can_manage,true);assert.equal(state.administrator,true);assert.equal(state.applications[0].contact.phone,'010-0000-0000');
 assert.equal((await member(ids.c,'study-state',{id})).can_manage,false);
 await denied(()=>member(ids.c,'study-manage-list',{}),'forbidden');
 await denied(()=>member(ids.c,'application-decide',{id:aid,decision:'accept',note:'권한 위조'}),'forbidden');
 await denied(()=>member(ids.admin,'application-decide',{id:aid,decision:'accept'}),'reason_required');
 await db.query('delete from monc_community.profiles where user_id=$1',[ids.admin]);
 await member(ids.admin,'application-decide',{id:aid,decision:'accept',note:'운영 확인 후 승인'});
 assert.equal((await member(ids.b,'study-state',{id})).joined,true);
 await denied(()=>member(ids.admin,'application-decide',{id:aid,decision:'accept',note:'중복 승인 검사'}),'already_processed');
 assert.ok((await member(ids.admin,'study-manage-list',{q:'운영 관리자 검증'})).items.some(v=>v.id===id));
 await db.query("update monc_community.studies set status='hidden' where id=$1",[id]);
 assert.equal((await member(ids.admin,'study-state',{id})).item.status,'hidden');
 await denied(()=>member(ids.a,'study-state',{id}),'not_found');
 assert.ok((await member(ids.admin,'study-manage-list',{status:'hidden'})).items.some(v=>v.id===id));
 assert.ok(!(await read('studies',{recruitment:'all'})).items.some(v=>v.id===id));
 await db.query("update monc_community.studies set status='open' where id=$1",[id]);
 await member(ids.admin,'study-guide',{id,guide:'운영자가 작성한 안내',note:'모임 안내 보완'});
 await member(ids.admin,'study-save-custom',{...customDraft,id,title:'운영 수정한 스터디',capacity:3,note:'모집 정보 수정'});
 await member(ids.admin,'study-transfer',{id,profile_id:profiles.b.id,note:'새 조장 인계'});
 const rows=(await db.query('select user_id,role from monc_community.study_members where study_id=$1',[id])).rows;
 assert.equal(rows.filter(r=>r.role==='owner').length,1);assert.equal(rows.find(r=>r.user_id===ids.b).role,'owner');assert.equal(rows.find(r=>r.user_id===ids.a).role,'member');
 await denied(()=>member(ids.admin,'study-remove-member',{id,profile_id:profiles.b.id,note:'조장 제외 방지'}),'bad_member');
 await member(ids.admin,'study-remove-member',{id,profile_id:profiles.a.id,note:'참여자 종료 요청'});
 await member(ids.admin,'study-close',{id,note:'모집 마감 요청'});
 await member(ids.admin,'study-reopen',{id,note:'빈자리 재모집'});
 await member(ids.admin,'study-end',{id,note:'스터디 활동 완료'});
 assert.equal((await read('study',{id})).item.status,'ended');
 await denied(()=>member(ids.admin,'study-reopen',{id,note:'종료 재개 차단'}),'study_closed');
 const audits=(await db.query("select action,details from monc_community.audit where actor_id=$1 and action like 'ops:%'",[ids.admin])).rows;
 assert.ok(audits.some(r=>r.action==='ops:application-decide'&&r.details.note==='운영 확인 후 승인'));
 assert.ok(audits.some(r=>r.action==='ops:study-transfer'));
 profiles.admin=(await member(ids.admin,'profile-save',{nickname:'테스트admin'})).item;
 await db.query('delete from monc_community.studies where id=$1',[id]);
});
await ok('관리자 승인도 정원·참여 조건·현재 권한을 재검사',async()=>{
 const id=(await member(ids.a,'study-save-custom',{...customDraft,title:'관리자 승인 제한 검사',capacity:2})).id;
 const aid=(await member(ids.b,'apply',{id,message:''})).id, cid=(await member(ids.c,'apply',{id,message:''})).id;
 await db.query("update monc_community.profiles set blocked=true where user_id=$1",[ids.b]);
 await denied(()=>member(ids.admin,'application-decide',{id:aid,decision:'accept',note:'제한 회원 검사'}),'not_eligible');
 await db.query("update monc_community.profiles set blocked=false where user_id=$1",[ids.b]);
 await member(ids.admin,'application-decide',{id:aid,decision:'accept',note:'정상 승인 검사'});
 await denied(()=>member(ids.admin,'application-decide',{id:cid,decision:'accept',note:'정원 초과 검사'}),'study_full');
 await member(ids.admin,'application-decide',{id:cid,decision:'reject',note:'지원자 제외 요청'});
 await db.query("update public.members set role='member' where id=$1",[ids.admin]);
 await denied(()=>member(ids.admin,'study-manage-list',{}),'forbidden');
 assert.equal((await member(ids.admin,'study-state',{id})).can_manage,false);
 await db.query("update public.members set role='admin' where id=$1",[ids.admin]);
 await db.query('delete from monc_community.studies where id=$1',[id]);
});
await ok('게시글 공개 검색·댓글 검색과 타인 수정 차단',async()=>{
 post=(await member(ids.a,'post-save',{category:'question',title:'지원서 경력 질문',body:'회차 안내를 확인하고 싶습니다.'})).id;
 comment=(await member(ids.b,'comment-save',{post_id:post,body:'댓글에서만 나오는 검색어 테스트단어'})).id;
 assert.equal((await read('posts',{q:'테스트단어'})).items.length,1);
 await denied(()=>member(ids.b,'post-save',{id:post,category:'free',title:'가짜 수정',body:'이 내용은 수정할 수 없어야 합니다.'}),'forbidden');
 assert.equal((await read('thread',{id:post})).item.comments.length,1);
 assert.ok((await member(ids.a,'notices')).items.some(v=>v.kind==='thread'));
});
await ok('게시판 주제를 글 종류와 별도로 저장·검색',async()=>{
 const id=(await member(ids.a,'post-save',{topic:'hair',category:'question',title:'헤메 예약 질문',body:'면접일 예약 시간을 질문합니다.'})).id;
 assert.equal((await read('thread',{id})).item.topic,'hair');
 assert.ok((await read('posts',{topic:'hair'})).items.every(p=>p.topic==='hair'));
 assert.ok(!(await read('posts',{topic:'prep'})).items.some(p=>p.id===id));
 await member(ids.a,'post-save',{id,topic:'free',category:'info',title:'예약 확인 안내',body:'예약 전 확인한 정보를 공유합니다.'});
 assert.equal((await read('thread',{id})).item.topic,'free');
 await denied(()=>member(ids.a,'post-save',{topic:'invalid',category:'info',title:'없는 주제',body:'허용한 게시판만 저장되어야 합니다.'}),'check constraint');
});
await ok('인증 원본은 서비스 함수만 접근·관리자 심사만 승인',async()=>{
 await db.exec('reset role');
 asset=(await db.query('select public.community_asset_create($1,$2,$3,$4,$5,$6,$7) id',[ids.b,'proof','테스트 인증 원본',ids.b+'/11111111-1111-4111-8111-111111111111.pdf','application/pdf',100,'private'])).rows[0].id;
 proof=(await member(ids.b,'proof-submit',{airline:'테스트항공',year:2026,stage:'최종면접 진출',asset_id:asset})).id;
 await denied(()=>call('authenticated',ids.b,'community_admin','proof-decide',{id:proof,decision:'approve'}),'forbidden');
 await denied(()=>db.query('select public.community_asset_access($1,$2,false)',[ids.a,asset]),'forbidden');
 await admin('proof-decide',{id:proof,decision:'approve'});
 assert.equal((await member(ids.b,'profile')).item.certificates.length,1);
 const expires=(await db.query('select expires_at>now()+interval \'29 days\' and expires_at<now()+interval \'31 days\' valid from monc_community.assets where id=$1',[asset])).rows[0].valid;
 assert.equal(expires,true);
 await denied(()=>admin('proof-decide',{id:proof,decision:'approve'}),'already_processed');
});
await ok('실력은 관리자 평가만 부여·준비 항목과 구분',async()=>{
 await admin('assessment-save',{profile_id:profiles.b.id,level:2,skills:['voice'],method:'test',date:'2026-10-13'});
 const p=(await member(ids.b,'profile')).item;assert.equal(p.assessment.level,2);assert.deepEqual(p.assessment.skills,['voice']);
 await member(ids.b,'profile-save',{nickname:'테스트b',skills:['basic','voice'],level:3,confirmed_skills:['feedback']});
 assert.equal((await member(ids.b,'profile')).item.assessment.level,2);
});
let appB,appC;
await ok('스터디 조건·중복지원·정원·모집자 권한을 서버에서 판단',async()=>{
 const ownerAsset=(await db.query('select public.community_asset_create($1,$2,$3,$4,$5,$6,$7) id',[ids.a,'proof','모집자 가상 인증',ids.a+'/33333333-3333-4333-8333-333333333333.pdf','application/pdf',100,'private'])).rows[0].id;
 const ownerProof=(await member(ids.a,'proof-submit',{airline:'테스트항공',year:2026,stage:'최종면접 진출',asset_id:ownerAsset})).id;
 await admin('proof-decide',{id:ownerProof,decision:'approve'});
 await admin('assessment-save',{profile_id:profiles.a.id,level:2,skills:['voice'],method:'class',date:'2026-10-13'});
 await denied(()=>member(ids.c,'study-save',{title:'본인이 미달하는 모집글',mode:'online',schedule:'매주 저녁',description:'모집자도 조건을 만족해야 합니다.',capacity:3,min_level:3}),'not_eligible');
 study=(await member(ids.a,'study-save',{title:'테스트 실전 스터디',goals:'공통',mode:'online',schedule:'수요일 저녁',description:'같이 답변과 추가 질문을 연습합니다.',capacity:2,min_level:2,require_experience:true,required_skills:['basic']})).id;
 await denied(()=>member(ids.c,'apply',{id:study,message:'함께 연습하고 싶습니다.'}),'not_eligible');
 appB=(await member(ids.b,'apply',{id:study,message:'함께 연습하고 싶습니다.'})).id;
 assert.equal((await member(ids.b,'apply',{id:study,message:'다시 지원한 메시지입니다.'})).duplicate,true);
 await denied(()=>member(ids.c,'application-decide',{id:appB,decision:'accept'}),'forbidden');
 await member(ids.a,'application-decide',{id:appB,decision:'accept'});
 assert.equal((await read('study',{id:study})).item.members,2);
 await member(ids.a,'study-guide',{id:study,guide:'승인된 참여자만 보는 모임 안내입니다.'});
 assert.equal((await member(ids.b,'study-state',{id:study})).member_guide,'승인된 참여자만 보는 모임 안내입니다.');
 assert.equal((await member(ids.c,'study-state',{id:study})).member_guide,null);
 assert.equal((await read('study',{id:study})).item.member_guide,undefined);
 await denied(()=>member(ids.b,'apply',{id:study,message:'또 지원할 수 없어요.'}),'already_joined');
});
await ok('샘플은 실제 지원 관계의 모집자만 확인',async()=>{
 const sample=(await db.query('select public.community_asset_create($1,$2,$3,$4,$5,$6,$7) id',[ids.b,'text','테스트 답변',ids.b+'/22222222-2222-4222-8222-222222222222.txt','text/plain',20,'organizer'])).rows[0].id;
 assert.ok((await db.query('select public.community_asset_access($1,$2,false) item',[ids.a,sample])).rows[0].item.path);
 assert.equal((await member(ids.a,'profile',{id:profiles.b.id})).item.samples.length,1);
 assert.equal((await member(ids.c,'profile',{id:profiles.b.id})).item.samples.length,0);
 assert.equal((await member(ids.admin,'profile',{id:profiles.b.id})).item.samples.length,1);
 assert.ok((await db.query('select public.community_asset_access($1,$2,false) item',[ids.admin,sample])).rows[0].item.path);
 await denied(()=>db.query('select public.community_asset_access($1,$2,false)',[ids.c,sample]),'forbidden');
 await member(ids.b,'study-leave',{id:study});
 assert.equal((await member(ids.a,'profile',{id:profiles.b.id})).item.samples.length,0);
 await denied(()=>db.query('select public.community_asset_access($1,$2,false)',[ids.a,sample]),'forbidden');
});
await ok('승인 직전 실력 변경을 다시 확인',async()=>{
 appB=(await member(ids.b,'apply',{id:study,message:'다시 함께 연습하고 싶습니다.'})).id;
 await admin('assessment-revoke',{profile_id:profiles.b.id});
 await denied(()=>member(ids.a,'application-decide',{id:appB,decision:'accept'}),'not_eligible');
 await member(ids.b,'application-withdraw',{id:appB});
});
await ok('모집 종료는 지원을 닫고 기존 팀을 유지',async()=>{
 const open=(await member(ids.a,'study-save',{title:'누구나 참여하는 스터디',mode:'online',schedule:'토요일 오전',description:'처음 준비하는 회원들과 답변을 만듭니다.',capacity:3})).id;
 appC=(await member(ids.c,'apply',{id:open,message:'처음부터 함께 준비하고 싶습니다.'})).id;
 await member(ids.a,'study-close',{id:open});
 assert.equal((await member(ids.c,'activity')).applications.find(v=>v.id===appC).status,'closed');
 assert.equal((await read('study',{id:open})).item.members,1);
 await denied(()=>member(ids.a,'application-decide',{id:appC,decision:'accept'}),'already_processed');
});
await ok('신고 후 숨김과 게시자 수정으로 공개 복구 금지',async()=>{
 await member(ids.b,'report',{id:post,type:'post',reason:'개인정보가 들어 있어 확인을 부탁합니다.'});
 const r=(await admin('queue')).reports[0];await admin('report-resolve',{id:r.id,decision:'hide'});
 await member(ids.a,'post-save',{id:post,category:'question',title:'수정한 제목',body:'내용을 수정해도 자동으로 공개되지 않습니다.'});
 assert.equal((await read('thread',{id:post})).item,null);
});
const experience=(u,action,data)=>call('authenticated',u,'community_experience_member',action,data);
async function experienceRead(data={},uid=''){
 await db.exec(`reset role;set request.jwt.claim.sub='${uid}';set role ${uid?'authenticated':'anon'};`);
 try{return (await db.query('select public.community_experience_read($1::jsonb) result',[JSON.stringify(data)])).rows[0].result.items;}
 finally{await db.exec('reset role');}
}
const draftExperience={kind:'note',airline:'대한항공',stage:'영상',subject:'답변 구성',year:2026,half:'하반기',title:'영상 답변 연습 기록',body:'답변을 녹화하고 첫 문장에 핵심을 넣는 연습을 했어요.'};
let interviewNote, interviewRequest;
await ok('국내 항공사·4개 전형만 작성하고 목록 필터·검색·기존 상세에서 확인',async()=>{
 await denied(()=>call('anon',null,'community_experience_member','save',draftExperience));
 await denied(()=>experience(ids.a,'save',{...draftExperience,airline:'에미레이트'}),'bad_experience');
 await denied(()=>experience(ids.a,'save',{...draftExperience,stage:'영어면접'}),'bad_experience');
 interviewNote=(await experience(ids.a,'save',draftExperience)).id;
 for(const stage of ['서류','임원','최종']) await experience(ids.a,'save',{...draftExperience,stage,title:stage+' 준비 경험'});
 const results=await experienceRead({airline:'대한항공',stage:'영상',subject:'답변 구성',year:2026,half:'하반기',q:'녹화'});
 assert.deepEqual(results.map(i=>i.id),[interviewNote]);
 assert.equal(results[0].verified,false);
 assert.equal(results[0].user_id,undefined);
 assert.equal((await read('thread',{id:interviewNote})).item.title,draftExperience.title);
 await denied(()=>experience(ids.b,'save',{...draftExperience,id:interviewNote}),'forbidden');
 await member(ids.a,'post-save',{...draftExperience,id:interviewNote,topic:'free',category:'free',stage:'영어면접'});
 assert.equal((await read('thread',{id:interviewNote})).item.stage,'영상');
 await experience(ids.a,'save',{...draftExperience,id:interviewNote,subject:'보이스'});
 assert.equal((await experienceRead({id:interviewNote}))[0].subject,'보이스');
});
await ok('추천 1회·취소·최근 7일 순위와 최종합격 확인 필터',async()=>{
 await denied(()=>experience(ids.a,'vote',{id:interviewNote,active:true}),'forbidden');
 await experience(ids.b,'vote',{id:interviewNote,active:true});
 await experience(ids.b,'vote',{id:interviewNote,active:true});
 assert.equal((await experienceRead({sort:'popular'},ids.b))[0].id,interviewNote);
 assert.equal((await experienceRead({id:interviewNote},ids.b))[0].votes,1);
 assert.equal((await experienceRead({id:interviewNote},ids.b))[0].voted,true);
 assert.equal((await experienceRead({id:interviewNote}))[0].voted,false);
 await db.query("update monc_community.interview_experience_votes set created_at=now()-interval '8 days' where post_id=$1",[interviewNote]);
 await experience(ids.b,'vote',{id:interviewNote,active:false});
 assert.equal((await experienceRead({id:interviewNote}))[0].votes,0);
 await experience(ids.b,'vote',{id:interviewNote,active:true});
 assert.equal((await experienceRead({id:interviewNote}))[0].recent_votes,0);
 assert.deepEqual(await experienceRead({sort:'popular',popular_only:true}),[]);
 await db.query('update monc_community.certificates set airline=$1 where user_id=$2',['대한항공',ids.a]);
 assert.deepEqual(await experienceRead({verified:true}),[]);
 await db.query('update monc_community.certificates set stage=$1 where user_id=$2',['최종 합격',ids.a]);
 assert.deepEqual((await experienceRead({verified:true,stage:'영상'})).map(i=>i.id),[interviewNote]);
});
await ok('경험담 요청과 답변 연결·기존 신고 숨김·비공개 원장 접근 제한',async()=>{
 interviewRequest=(await experience(ids.b,'save',{...draftExperience,kind:'request',title:'영상 경험을 들려주세요'})).id;
 await experience(ids.a,'vote',{id:interviewRequest,active:true});
 await denied(()=>experience(ids.a,'save',{...draftExperience,request_id:interviewRequest,stage:'임원'}),'bad_experience');
 const answer=(await experience(ids.a,'save',{...draftExperience,request_id:interviewRequest})).id;
 assert.equal((await experienceRead({kind:'request'}))[0].answer_count,1);
 assert.deepEqual((await experienceRead({request_id:interviewRequest})).map(i=>i.id),[answer]);
 await member(ids.b,'report',{id:answer,type:'post',reason:'신고 숨김 검사입니다.'});
 const report=(await admin('queue')).reports.find(r=>r.target_id===answer);
 await admin('report-resolve',{id:report.id,decision:'hide'});
 assert.deepEqual(await experienceRead({id:answer}),[]);
 assert.equal((await experienceRead({id:interviewRequest}))[0].answer_count,0);
 await denied(()=>experience(ids.b,'vote',{id:answer,active:true}),'not_found');
 await db.exec('set role authenticated');
 await denied(()=>db.query('select * from monc_community.interview_experience_votes'));
 await db.exec('reset role');
});
await ok('영상면접 노하우 목록은 공개 글의 준비법만 발췌',async()=>{
 const body=[
  '지원 횟수\r\n첫 지원',
  '영상면접 결과\r\n합격',
  '촬영 장소\r\n'+'가'.repeat(180),
  '촬영하면서 가장 많이 고친 점\r\n카메라 눈높이를 맞췄습니다.\r\n\r\n말 속도를 확인했습니다.',
  '답변 방향\r\n다른 항목은 발췌하지 않습니다.'
 ].join('\r\n\r\n');
 const id=(await experience(ids.a,'save',{...draftExperience,title:'촬영 준비법 미리보기 검증',body})).id;
 const [item]=await experienceRead({id});
 assert.equal(item.preparation_excerpt,'카메라 눈높이를 맞췄습니다. 말 속도를 확인했습니다.');
 assert.equal(item.excerpt.includes('카메라 눈높이'),false);
 assert.equal(item.body,undefined);
 assert.equal(item.user_id,undefined);

 const free=(await experience(ids.a,'save',{...draftExperience,title:'자유 노하우 미리보기 검증'})).id;
 const [freeItem]=await experienceRead({id:free});
 assert.equal(freeItem.preparation_excerpt,null);
 assert.equal(freeItem.excerpt,draftExperience.body);
 await db.query("update monc_community.posts set status='hidden' where id=$1",[id]);
 assert.deepEqual(await experienceRead({id}),[]);
});
await ok('계정 파기 즉시 원본 차단·본문 파기·파일 정리 대상 반영',async()=>{
 await db.query("update monc_community.studies set recruitment_conditions=ARRAY['정리할 조건'],tags=ARRAY['정리할 태그'] where id=$1",[customStudy]);
 await db.query('delete from auth.users where id=$1',[ids.c]);
 const removed=(await read('study',{id:customStudy})).item;
 assert.deepEqual(removed.recruitment_conditions,[]);
 assert.deepEqual(removed.tags,[]);
 await db.query('delete from auth.users where id=$1',[ids.b]);
 assert.equal((await db.query('select count(*)::int n from monc_community.profiles where user_id=$1',[ids.b])).rows[0].n,0);
 await denied(()=>member(ids.b,'profile'),'login_required');
 assert.ok((await db.query('select public.community_cleanup_candidates() items')).rows[0].items.length>=2);
 assert.equal((await db.query('select body from monc_community.comments where id=$1',[comment])).rows[0].body,'삭제된 댓글입니다.');
});
await ok('원본 정리 예약은 자격 증명을 비공개 보관소에서 읽고 회원 실행 차단',async()=>{
 await db.exec(`create schema vault;create schema net;create schema cron;
 create table vault.decrypted_secrets(name text,decrypted_secret text);insert into vault.decrypted_secrets values('monc_lab_cleanup_service_role','가상 서비스 자격');
 create table net.test_requests(url text,headers jsonb,body jsonb,timeout_ms integer);
 create function net.http_post(url text,headers jsonb,body jsonb,timeout_milliseconds integer) returns bigint language plpgsql as $$begin insert into net.test_requests values(url,headers,body,timeout_milliseconds);return 1;end$$;
 create table cron.test_jobs(name text,schedule text,command text);
 create function cron.schedule(job_name text,schedule text,command text) returns bigint language plpgsql as $$begin insert into cron.test_jobs values(job_name,schedule,command);return 1;end$$;`);
 const schedule=(await fs.readFile(path.join(root,'supabase/migrations/20261013091000_community_cleanup.sql'),'utf8')).replace(/create extension if not exists pg_(cron|net)[^;]*;/g,'');
 await db.exec(schedule);
 await db.exec('set role authenticated');await denied(()=>db.query('select public.monc_run_community_cleanup()'));await db.exec('reset role');
 await db.query('select public.monc_run_community_cleanup()');
 const request=(await db.query('select * from net.test_requests')).rows[0];assert.deepEqual(request.body,{action:'cleanup'});assert.equal(request.headers.Authorization,'Bearer 가상 서비스 자격');assert.equal(request.headers['x-cleanup-authorization'],'Bearer 가상 서비스 자격');
 assert.equal((await db.query('select schedule from cron.test_jobs')).rows[0].schedule,'20 * * * *');
});
await db.close();process.stdout.write(`완료: ${checks}개 실제 PostgreSQL 동작 검사 통과\n`);
