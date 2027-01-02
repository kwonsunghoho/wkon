// 운영 회원과 분리한 PostgreSQL에서 주차별 저장과 참여 권한을 검증한다.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {randomUUID} from 'node:crypto';
const root=fileURLToPath(new URL('../',import.meta.url));
const deps=process.argv[process.argv.indexOf('--deps')+1];
if(!process.argv.includes('--deps'))throw new Error('--deps에 기존 커뮤니티 테스트 의존성 경로를 지정하세요.');
const pkg=path.resolve(deps,'node_modules/@electric-sql/pglite/dist');
const {PGlite}=await import(pathToFileURL(path.join(pkg,'index.js')));
const {pg_trgm}=await import(pathToFileURL(path.join(pkg,'contrib/pg_trgm.js')));
const db=new PGlite({extensions:{pg_trgm}});
const [leader,student,peer,outside,admin,room,other,existing,deleted,newStudy,ended,t1,t2,answer,note,attach]=Array.from({length:16},()=>randomUUID());
await db.exec(`create role anon;create role authenticated;create role service_role bypassrls;
create schema auth;create schema storage;create schema extensions;
create table auth.users(id uuid primary key);
create table public.members(id uuid primary key references auth.users,name text,phone text,agreed_at timestamptz,terms_version text,role text);
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
create function public.monc_norm_phone(p text) returns text language sql immutable as $$ select nullif(regexp_replace(coalesce(p,''),'[^0-9]','','g'),'') $$;
grant usage on schema auth to authenticated,anon,service_role;
create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint);
create table storage.objects(bucket_id text,name text,created_at timestamptz,metadata jsonb);
create schema vault;create schema net;
create table vault.decrypted_secrets(name text,decrypted_secret text);
insert into vault.decrypted_secrets values('monc_lab_cleanup_service_role','격리된 가상 키');
create table net.cleanup_calls(body jsonb);
create function net.http_delete(url text,params jsonb,headers jsonb,timeout_milliseconds int,body jsonb)
returns bigint language sql as $$ insert into net.cleanup_calls values(body) returning 1::bigint $$;`);
const applyMigration=async name=>db.exec(await fs.readFile(path.join(root,'supabase/migrations',name),'utf8'));
for(const file of [
  '20261013090000_community.sql',
  '20261103102312_community_study_custom_fields.sql',
  '20261103115108_community_optional_application_message.sql',
  '20261103130738_community_study_reopen.sql',
  '20261103131442_community_study_contact_consent.sql',
  '20261105062252_community_study_management.sql',
  '20261110102840_community_activity_categories.sql',
  '20261111131238_volunteer_companions.sql',
  '20261124191000_study_room.sql',
  '20261124200000_my_study_feedback.sql',
  '20261128095100_study_room_admin_entries.sql',
  '20261204074116_study_contact_mobile_format.sql',
  '20261204083647_study_room_board.sql',
]){
  await applyMigration(file);
}
for(const [i,user] of [leader,student,peer,outside,admin].entries()){
  await db.query('insert into auth.users values($1)',[user]);
  await db.query("insert into public.members values($1,'테스트 회원',$2,now(),'2026-10-05',$3)",[user,user===admin?'+82 10-0000-0000':'01000000000',user===admin?'admin':'member']);
  await db.query('insert into monc_community.profiles(user_id,nickname) values($1,$2)',[user,['조장','팀원가','팀원나','다른팀','관리 계정'][i]]);
}
for(const [r,owner] of [[room,leader],[other,outside],[existing,leader],[deleted,leader],[newStudy,leader],[ended,leader]]){
  await db.query("insert into monc_community.studies(id,owner_id,title,mode,schedule,description,capacity) values($1,$2,'검증용 스터디','online','토요일','승인된 팀원 과제 검증용',4)",[r,owner]);
  await db.query("insert into monc_community.study_members(study_id,user_id,role) values($1,$2,'owner')",[r,owner]);
}
for(const r of [room,other,deleted])await db.query('insert into monc_community.study_rooms values($1)',[r]);
for(const u of [student,peer])await db.query("insert into monc_community.study_members(study_id,user_id,role) values($1,$2,'member')",[room,u]);
async function call(u,action,data={},r=room,role='authenticated',fn='study_room'){
  await db.query("select set_config('request.jwt.claim.sub',$1,false)",[u||'']);
  await db.exec('set role '+role);
  try{return(await db.query(`select public.${fn}($1,$2,$3::jsonb) result`,[r,action,JSON.stringify(data)])).rows[0].result;}
  finally{await db.exec('reset role');}
}
async function file(u,action,data,r=room,fn='study_room_file'){
  await db.exec('set role service_role');
  try{return(await db.query(`select public.${fn}($1,$2,$3,$4::jsonb) result`,[u,r,action,JSON.stringify(data)])).rows[0].result;}
  finally{await db.exec('reset role');}
}
const board=(user,action,body={},r=room,role='authenticated')=>call(user,action,body,r,role,'study_room_board');
const boardFile=(user,action,data,r=room)=>file(user,action,data,r,'study_room_board_file');
async function logs(user,role='authenticated'){
  await db.query("select set_config('request.jwt.claim.sub',$1,false)",[user||'']);
  await db.exec('set role '+role);
  try{return (await db.query('select room_id, note_count::int as count from public.my_study_feedback()')).rows;}
  finally{await db.exec('reset role');}
}
const q=(id,question)=>({id,question,due:'2099-12-20T21:00:00+09:00',notice:'모임 안내'});
async function studyAction(user,action,data){
  await db.query("select set_config('request.jwt.claim.sub',$1,false)",[user]);
  await db.exec('set role authenticated');
  try{return (await db.query('select public.community_member($1,$2::jsonb) result',[action,JSON.stringify(data)])).rows[0].result;}
  finally{await db.exec('reset role');}
}
await studyAction(leader,'study-close',{id:existing});
await studyAction(leader,'study-close',{id:deleted});
await call(admin,'delete-unrecruited',{},deleted);
const migration='20261204063226_study_room_on_close.sql';
await applyMigration(migration);
assert.equal(await call(leader,'available',{},existing),true,'이미 마감된 방 복구');
assert.equal(await call(leader,'available',{},deleted),false,'운영자가 삭제한 방은 복구 대상에서 제외');
assert.equal(await call(leader,'available',{},newStudy),false,'모집 중에는 새 방을 연결하지 않음');
await assert.rejects(()=>studyAction(student,'study-close',{id:newStudy}),/forbidden/);
await assert.rejects(()=>studyAction(admin,'apply',{id:newStudy,message:'',contact_owner:leader}),/contact_consent_required/);
await db.query("update public.members set phone='02-000-0000' where id=$1",[admin]);
await assert.rejects(()=>studyAction(admin,'apply',{id:newStudy,message:'',contact_consent:true,contact_owner:leader}),/contact_incomplete/);
await db.query("update public.members set phone='+82 10-0000-0000' where id=$1",[admin]);
await studyAction(student,'apply',{id:newStudy,message:'',contact_consent:true,contact_owner:leader});
const application=await studyAction(admin,'apply',{id:newStudy,message:'',contact_consent:true,contact_owner:leader});
assert.equal((await studyAction(admin,'study-state',{id:newStudy})).application.status,'pending');
await studyAction(leader,'application-decide',{id:application.id,decision:'accept'});
const contact=await studyAction(admin,'study-contact-consent',{id:newStudy,contact_consent:true,contact_owner:leader});
assert.equal(contact.contact.phone,'+82 10-0000-0000','회원 전화번호 원본과 동의 절차를 유지');
await studyAction(admin,'study-close',{id:newStudy,note:'관리자 모집 마감 검증'});
assert.equal(await call(admin,'available',{},newStudy),true,'관리자 마감 후 새 방 입장');
assert.equal(await call(leader,'available',{},newStudy),true);
assert.equal(await call(outside,'available',{},newStudy),false);
const retainedTask=randomUUID();
const retainedPost=randomUUID();
await call(leader,'create-task',q(retainedTask,'보존할 과제'),newStudy);
await board(admin,'create-post',{id:retainedPost,body:'재모집 뒤에도 남을 팀 약속'},newStudy);
await studyAction(leader,'study-reopen',{id:newStudy});
await studyAction(leader,'study-close',{id:newStudy});
await applyMigration(migration);
await applyMigration('20261204074116_study_contact_mobile_format.sql');
assert.equal((await call(leader,'read',{},newStudy)).tasks[0].id,retainedTask,'재마감·마이그레이션 재실행 이후 과제 보존');
assert.equal((await board(leader,'list',{},newStudy)).posts[0].id,retainedPost,'이전 방의 게시글 보존');
assert.equal(await call(leader,'available',{},deleted),false);
await studyAction(leader,'study-end',{id:ended});
assert.equal(await call(leader,'available',{},ended),false,'활동 종료 때 새 방을 개설하지 않음');

await assert.rejects(()=>call(null,'read',{},room,'anon'));
assert.equal(await call(outside,'available'),false);
await assert.rejects(()=>call(outside,'read'));
await assert.rejects(()=>call(student,'create-task',q(t1,'잘못된 등록')));

const [post,notice,comment,movie] = Array.from({length:4},()=>randomUUID());
const filePath=`${room}/board/${post}/${movie}`;
const metadata={id:movie,name:'면접 연습.mp4',mime:'video/mp4',path:filePath};
assert.deepEqual((await call(student,'read')).tasks,[],'과제 없이 게시판 이용');
assert.deepEqual(await boardFile(student,'upload-check',{id:post}),{saved:false});
await assert.rejects(()=>boardFile(outside,'upload-check',{id:post}),/forbidden/);
await assert.rejects(()=>boardFile(student,'create',{id:post,body:'',files:Array(4).fill(metadata)}),/board_invalid/);
await assert.rejects(()=>board(student,'create-post',{id:post,body:'  '}),/board_invalid/);
assert.deepEqual(await boardFile(student,'create',{id:post,body:'면접 답변 피드백 부탁드려요.',files:[metadata]}),{id:post,paths:[filePath]});
assert.deepEqual(await boardFile(student,'create',{id:post,body:'재시도',files:[{...metadata,path:'다른 경로'}]}),{id:post,paths:[filePath]});
assert.deepEqual(await boardFile(student,'upload-check',{id:post}),{saved:true});
assert.equal((await boardFile(peer,'read',{id:movie})).path,filePath);
await assert.rejects(()=>boardFile(leader,'read',{id:movie},newStudy),/board_missing/);
await assert.rejects(()=>boardFile(outside,'read',{id:movie}),/forbidden/);
await assert.rejects(()=>boardFile(admin,'read',{id:movie}),/forbidden/);
await assert.rejects(()=>board(outside,'list'),/forbidden/);
await assert.rejects(()=>board(admin,'list'),/forbidden/);
await assert.rejects(()=>board(null,'list',{},room,'anon'));
assert.equal(await db.query("select has_table_privilege('authenticated','monc_community.room_board_posts','select') ok").then(x=>x.rows[0].ok),false);
assert.equal(await db.query("select has_function_privilege('authenticated','public.study_room_board_file(uuid,uuid,text,jsonb)','execute') ok").then(x=>x.rows[0].ok),false);
const posts=await board(peer,'list');
assert.deepEqual(posts.posts[0].files,[{id:movie,name:metadata.name,mime:metadata.mime}]);
assert.equal(posts.posts[0].author,'팀원가');
assert(!JSON.stringify(posts).includes(student) && !JSON.stringify(posts).includes(filePath));
await assert.rejects(()=>board(peer,'edit-post',{id:post,body:'타인 수정'}),/board_missing/);
await assert.rejects(()=>board(peer,'delete-post',{id:post}),/forbidden/);
await board(student,'edit-post',{id:post,body:'두 번째 문장 중심으로 봐 주세요.'});
await board(peer,'create-comment',{id:comment,post,body:'마지막 문장을 천천히 읽어보세요.'});
await board(peer,'create-comment',{id:comment,post,body:'중복 요청'});
await assert.rejects(()=>board(student,'edit-comment',{id:comment,post,body:'타인 댓글 수정'}),/board_missing/);
await assert.rejects(()=>board(student,'delete-comment',{id:comment,post}),/forbidden/);
assert.equal((await board(student,'list')).posts[0].comment_count,1);
assert.equal((await board(student,'comments',{post})).comments[0].body,'마지막 문장을 천천히 읽어보세요.');
await board(peer,'edit-comment',{id:comment,post,body:'마지막 단어까지 천천히 읽어보세요.'});
assert.equal((await board(student,'comments',{post})).comments[0].edited,true);
await board(peer,'delete-comment',{id:comment,post});
assert.deepEqual(await board(student,'comments',{post}),{comments:[],more:false,total:0});
await board(leader,'create-post',{id:notice,body:'늦거나 못 오는 날엔 미리 알려주세요.'});
await assert.rejects(()=>board(student,'pin',{id:post,pinned:true}),/forbidden/);
await board(leader,'pin',{id:post,pinned:true});
await board(leader,'pin',{id:notice,pinned:true});
assert.deepEqual((await board(peer,'list')).posts.map(item=>[item.id,item.pinned]),[[notice,true],[post,false]]);
await board(leader,'pin',{id:notice,pinned:false});
await board(leader,'pin',{id:notice,pinned:true});
for(let i=0;i<20;i++) await board(peer,'create-post',{id:randomUUID(),body:`페이지 검증 ${i}`});
const first=await board(peer,'list');
const edge=first.posts.at(-1);
const second=await board(peer,'list',{before_time:edge.created_at,before_id:edge.id});
assert.equal(first.posts[0].id,notice);
assert.equal(first.posts.length,21);
assert.equal(first.more,true);
assert.deepEqual(second.posts.map(item=>item.id),[post]);
assert.equal(second.more,false);
for(let i=0;i<30;i++) await board(peer,'create-comment',{id:randomUUID(),post,body:`이전 댓글 ${i}`});
await board(student,'create-comment',{id:randomUUID(),post,body:'가장 최근 댓글'});
const commentPage=await board(peer,'comments',{post});
const start=commentPage.comments[0];
assert.equal(commentPage.more,true);
assert.equal(commentPage.comments.at(-1).body,'가장 최근 댓글');
assert.equal((await board(peer,'comments',{post,before_time:start.created_at,before_id:start.id})).comments[0].body,'이전 댓글 0');
const orphan=`${room}/board/${post}/${randomUUID()}`;
const recent=`${room}/board/${post}/${randomUUID()}`;
await db.query("insert into storage.objects values('study-room-private',$1,now()-interval '2 hours'),('study-room-private',$2,now()-interval '2 hours'),('study-room-private',$3,now())",[filePath,orphan,recent]);
await db.exec('select monc_community.purge_deleted_study_files()');
assert.deepEqual((await db.query('select body from net.cleanup_calls')).rows[0].body.prefixes,[orphan]);
await board(student,'delete-post',{id:post});
await assert.rejects(()=>boardFile(peer,'read',{id:movie}),/board_missing/);
await db.exec('select monc_community.purge_deleted_study_files()');
assert.deepEqual(new Set((await db.query('select body from net.cleanup_calls')).rows.at(-1).body.prefixes),new Set([orphan,filePath]));
assert.equal((await db.query('select count(*)::int as n from monc_community.room_board_comments where post_id=$1',[post])).rows[0].n,0);
await board(leader,'create-post',{id:randomUUID(),body:'먼저 올린 팀 약속'},existing);
await assert.rejects(()=>call(admin,'delete-unrecruited',{},existing),/has_recruits/);

await call(leader,'create-task',q(t1,'첫 질문'));await call(leader,'create-task',q(t1,'첫 질문'));
await call(leader,'create-task',q(t2,'두 번째 질문'));
await call(student,'text',{id:answer,task:t1,body:'안내판을 옮기자고 제안했습니다.'});
await call(student,'text',{id:answer,task:t1,body:'안내판을 옮기자고 제안했습니다.'});
await assert.rejects(()=>call(student,'text',{id:randomUUID(),task:t1,body:'중복'}));
await assert.rejects(()=>call(outside,'note',{id:randomUUID(),answer,body:'다른 팀 피드백'},other));
await assert.rejects(()=>call(student,'note',{id:randomUUID(),answer,body:'본인 피드백'}));
await call(peer,'note',{id:note,answer,body:'안내판을 어디에 두었나요?'});
await call(peer,'note',{id:note,answer,body:'안내판을 어디에 두었나요?'});
assert.deepEqual(await logs(student),[{room_id:room,count:1}]);
assert.deepEqual(await logs(peer),[]);assert.deepEqual(await logs(outside),[]);
await assert.rejects(()=>logs(null,'anon'));
const fresh=await call(student,'read');
assert.deepEqual(fresh.tasks.map(t=>t.week),[1,2]);assert.equal(fresh.tasks[0].answers.length,1);
assert.deepEqual(fresh.tasks[0].answers[0].notes,[{name:'팀원나',body:'안내판을 어디에 두었나요?'}]);
assert.equal(fresh.tasks[0].answers[0].mine,true);assert.equal((await call(peer,'read')).tasks[0].answers[0].mine,false);
assert(!JSON.stringify(fresh).includes(student));
assert.deepEqual(await call(student,'upload-check',{id:attach,task:t2}),{saved:false});
await file(student,'attach',{id:attach,task:t2,path:'가상파일키',name:'연습.wav',mime:'audio/wav'});
assert.deepEqual(await call(student,'upload-check',{id:attach,task:t2}),{id:attach,saved:true});
assert.equal((await file(peer,'read',{id:attach})).name,'연습.wav');
assert(!JSON.stringify(await call(peer,'read')).includes('가상파일키'));
await assert.rejects(()=>file(outside,'read',{id:attach},other));
await db.exec('set role authenticated');await assert.rejects(()=>db.query('select * from monc_community.room_answers'));
await assert.rejects(()=>db.query("select public.study_room_file($1,$2,'read',$3)",[student,room,'{}']));await db.exec('reset role');

const [oldPost,oldBoardFile,newBoardFile,upgradeTask,upgradeFile,upgradeAnswer]=Array.from({length:6},()=>randomUUID());
const oldBoardPath=`${room}/board/${oldPost}/${oldBoardFile}`;
await boardFile(student,'create',{id:oldPost,body:'첨부를 교체할 글',files:[{id:oldBoardFile,name:'기존 영상.mp4',mime:'video/mp4',path:oldBoardPath}]});
await db.query("insert into storage.objects values('study-room-private',$1,now()-interval '2 hours','{\"size\":2048}')",[oldBoardPath]);
await applyMigration('20261204125140_study_room_assignments_and_reactions.sql');
assert.equal((await db.query('select byte_size::int from monc_community.room_board_files where id=$1',[oldBoardFile])).rows[0].byte_size,2048);
assert.equal((await file(peer,'read',{id:attach})).mime,'audio/wav','기존 녹음 자료 접근 유지');
assert.equal((await boardFile(peer,'read',{id:oldBoardFile})).mime,'video/mp4');
const questions=Array.from({length:10},(_,index)=>`${index+1}. 면접 답변에 담을 경험과 배운 점을 구체적으로 설명해 주세요.`).join('\n');
const teamTask={...q(upgradeTask,questions),title:'면접 질문 10개 답변',created_by:leader};
await call(student,'create-task',teamTask);
await call(student,'create-task',teamTask);
await assert.rejects(()=>call(peer,'create-task',teamTask),/forbidden/);
await assert.rejects(()=>call(admin,'create-task',q(randomUUID(),'열람 관리자의 과제')),/forbidden/);
await assert.rejects(()=>call(outside,'create-task',q(randomUUID(),'다른 팀의 과제')),/forbidden/);
await assert.rejects(()=>call(peer,'edit-task',{...teamTask,question:'다른 사람의 과제 변경'}),/task_not_editable/);
await assert.rejects(()=>call(leader,'edit-task',{...teamTask,question:'작성자가 아닌 조장의 변경'}),/task_not_editable/);
await call(student,'edit-task',teamTask);
const homework=(await call(student,'read')).tasks.at(-1);
assert.equal((await call(student,'read')).tasks.length,3);
assert.equal(homework.title,'면접 질문 10개 답변');
assert.equal(homework.question,questions);
assert.equal(homework.author,'팀원가');
assert.equal(homework.editable,true);
assert.equal((await call(peer,'read')).tasks.at(-1).editable,false);
assert.equal((await call(leader,'read')).tasks.at(-1).editable,false);
assert.equal((await call(student,'read')).tasks[0].title,null,'기존 과제 본문 보존');
assert.equal((await call(leader,'read')).tasks[0].editable,true,'기존 과제는 조장이 편집 가능');
await assert.rejects(()=>call(student,'edit-task',q(t1,'본인이 작성하지 않은 기존 과제')),/task_not_editable/);
const submission={id:upgradeAnswer,task:upgradeTask,body:'질문 10개 답변을 정리했습니다.',change:randomUUID()};
const videoPath=`${room}/${upgradeTask}/${upgradeFile}`;
const video={path:videoPath,name:'답변 영상.mp4',mime:'video/mp4'};
assert.deepEqual(await file(student,'upload-answer-check',submission),{saved:false});
await file(student,'save-answer',{...submission,file:video});
const savedAnswer=(await call(peer,'read')).tasks.at(-1).answers[0];
assert.equal(savedAnswer.body,submission.body);
assert.equal(savedAnswer.file_name,video.name);
assert.equal(await file(student,'upload-answer-check',submission).then(x=>x.saved),true);
const newFeedback=randomUUID();
await call(peer,'note',{id:newFeedback,answer:upgradeAnswer,body:'질문 2의 사례가 구체적입니다.'});
const editedSubmission={...submission,change:randomUUID(),revision:savedAnswer.revision,body:'질문 2에 구체적인 결과를 덧붙였습니다.'};
await call(student,'save-answer',{...editedSubmission,file:{path:'무단 경로',name:'변조',mime:'text/plain'}});
assert.equal((await file(peer,'read',{id:upgradeAnswer})).path,videoPath,'회원이 보낸 첨부 경로 무시');
assert.equal((await call(peer,'read')).tasks.at(-1).answers[0].notes[0].body,'질문 2의 사례가 구체적입니다.');
await assert.rejects(()=>call(student,'save-answer',{...editedSubmission,change:randomUUID()}),/answer_changed/);
await assert.rejects(()=>call(peer,'save-answer',{...editedSubmission,change:randomUUID()}),/answer_changed|duplicate key/);
const afterEdit=(await call(student,'read')).tasks.at(-1).answers[0];
await call(student,'save-answer',{...editedSubmission,change:randomUUID(),revision:afterEdit.revision,remove_file:true});
await assert.rejects(()=>file(peer,'read',{id:upgradeAnswer}),/missing/);
await call(leader,'save-answer',{id:randomUUID(),change:randomUUID(),task:upgradeTask,body:'팀원이 올린 과제에 조장도 제출합니다.'});
assert.equal((await call(leader,'read')).tasks.at(-1).answers.length,2);
await db.query("update monc_community.room_tasks set due_at=now()-interval '1 minute' where id=$1",[upgradeTask]);
await assert.rejects(()=>call(student,'save-answer',{...editedSubmission,change:randomUUID(),revision:null}),/answer_changed/);
const beforeDeadline=(await call(student,'read')).tasks.at(-1).answers[0];
await assert.rejects(()=>call(student,'save-answer',{...editedSubmission,change:randomUUID(),revision:beforeDeadline.revision}),/deadline/);

assert.deepEqual(await board(peer,'set-like',{id:oldPost,liked:true}),{liked:true,like_count:1});
assert.deepEqual(await board(peer,'set-like',{id:oldPost,liked:true}),{liked:true,like_count:1});
assert.equal((await board(student,'list')).posts.find(row=>row.id===oldPost).like_count,1);
assert.equal((await board(peer,'list')).posts.find(row=>row.id===oldPost).liked,true);
await assert.rejects(()=>board(outside,'set-like',{id:oldPost,liked:true}),/forbidden/);
assert.deepEqual(await board(peer,'set-like',{id:oldPost,liked:false}),{liked:false,like_count:0});
const replacement={id:newBoardFile,name:'교체 영상.mp4',mime:'video/mp4',path:`${room}/board/${oldPost}/${newBoardFile}`,size:4000};
const revise={id:oldPost,change:randomUUID(),body:'첨부를 교체한 글',keep:[],files:[replacement]};
await assert.rejects(()=>boardFile(peer,'edit-check',revise),/forbidden/);
await assert.rejects(()=>boardFile(student,'edit',{...revise,keep:[oldBoardFile],files:[{...replacement,size:41943040}]}),/board_size/);
assert.deepEqual(await boardFile(student,'edit-check',revise),{saved:false});
const editedPost=await boardFile(student,'edit',revise);
assert.deepEqual(editedPost.paths,[replacement.path]);
assert.deepEqual(await boardFile(student,'edit',revise),editedPost);
await assert.rejects(()=>boardFile(student,'edit',{...revise,change:randomUUID()}),/board_changed/);
await assert.rejects(()=>boardFile(peer,'read',{id:oldBoardFile}),/board_missing/);
assert.equal((await boardFile(peer,'read',{id:newBoardFile})).name,replacement.name);
await db.query("insert into storage.objects values('study-room-private',$1,now()-interval '2 hours')",[videoPath]);
await db.exec('select monc_community.purge_deleted_study_files()');
const purged=(await db.query('select body from net.cleanup_calls')).rows.at(-1).body.prefixes;
assert(purged.includes(videoPath) && purged.includes(oldBoardPath),'교체한 기존 파일 정리');

await db.query("update monc_community.room_tasks set due_at=now()-interval '1 minute' where id=$1",[t2]);
await assert.rejects(()=>call(peer,'text',{id:randomUUID(),task:t2,body:'마감 후'}));
await db.query('delete from monc_community.study_members where study_id=$1 and user_id=$2',[room,peer]);
await assert.rejects(()=>file(peer,'read',{id:attach}));await assert.rejects(()=>call(peer,'read'));
await assert.rejects(()=>board(peer,'list'),/forbidden/);
await db.query("update monc_community.studies set status='ended' where id=$1",[room]);
assert.equal((await call(student,'read')).tasks.length,3);await assert.rejects(()=>call(leader,'create-task',q(randomUUID(),'종료 후')));
await assert.rejects(()=>call(student,'edit-task',teamTask),/forbidden/);
assert.equal((await board(student,'list')).posts[0].id,notice);
await assert.rejects(()=>board(leader,'create-post',{id:randomUUID(),body:'종료 후 게시'}),/forbidden/);
assert.deepEqual(await logs(student),[{room_id:room,count:2}]);
await db.query("insert into monc_community.study_members(study_id,user_id,role) values($1,$2,'member')",[other,student]);
const otherTask=randomUUID(),otherAnswer=randomUUID();
await call(outside,'create-task',q(otherTask,'다른 스터디 과제'),other);
await call(student,'text',{id:otherAnswer,task:otherTask,body:'두 번째 모임의 답변'},other);
await call(outside,'note',{id:randomUUID(),answer:otherAnswer,body:'다른 팀의 피드백'},other);
assert.deepEqual(await logs(student),[{room_id:other,count:1},{room_id:room,count:2}]);
await db.query('delete from monc_community.study_members where study_id=$1 and user_id=$2',[other,student]);
assert.deepEqual(await logs(student),[{room_id:room,count:2}]);
await db.query('update monc_community.profiles set blocked=true where user_id=$1',[student]);
assert.deepEqual(await logs(student),[]);
await db.query('update monc_community.profiles set blocked=false where user_id=$1',[student]);
await db.query("update public.members set terms_version='previous' where id=$1",[student]);
await assert.rejects(()=>call(student,'read'));assert.deepEqual(await logs(student),[]);
console.log('통과: 승인된 팀원 과제 작성·제출 · 작성자 수정 권한 · 기존 과제 호환 · 글과 영상 제출·수정 · 좋아요·파일 교체·파일 정리');

await db.query("update public.members set terms_version='2026-10-05' where id=$1",[student]);
for(const user of [student,peer])await db.query("insert into monc_community.study_members(study_id,user_id,role) values($1,$2,'member')",[existing,user]);
const scheduled=(user,action,data={})=>call(user,action,data,existing);
const scheduleFile=(user,action,data)=>file(user,action,data,existing);
const firstDaily={...q(randomUUID(),'오늘의 뉴스 요약을 올려 주세요.'),title:'뉴스 요약'};
const secondDaily={...q(randomUUID(),'자기소개 연습 내용을 올려 주세요.'),title:'자기소개 연습'};
await scheduled(leader,'create-task',firstDaily);
await scheduled(student,'create-task',secondDaily);
const legacySubmission={id:randomUUID(),change:randomUUID(),task:firstDaily.id,body:'반복 설정 전 작성한 뉴스 요약입니다.'};
const legacyAsset={path:`${existing}/${firstDaily.id}/${randomUUID()}`,name:'기존 답변.mp4',mime:'video/mp4'};
await scheduleFile(student,'save-answer',{...legacySubmission,file:legacyAsset});
await scheduled(peer,'note',{id:randomUUID(),answer:legacySubmission.id,body:'기존 답변에 남긴 피드백입니다.'});

await applyMigration('20261208055835_study_room_recurring_assignments.sql');
const getTasks=async(user=student)=>(await scheduled(user,'read',{scheduled:true})).tasks;
assert.equal((await scheduled(student,'read')).assignment_scheduling,true);
assert.equal((await getTasks()).find(t=>t.id===firstDaily.id).answers[0].id,legacySubmission.id);
const seoulDate=new Date(new Date().toLocaleDateString('sv-SE',{timeZone:'Asia/Seoul'})+'T00:00:00Z');
const isoDate=offset=>new Date(seoulDate.getTime()+offset*86400000).toISOString().slice(0,10);
const nextMonday=7-(seoulDate.getUTCDay()+6)%7;
const weekdays={mode:'weekdays',start:isoDate(nextMonday),end:isoDate(nextMonday+6),time:'23:00',weekdays:[1,2,3,4,5]};
await assert.rejects(()=>scheduled(peer,'edit-task',{...firstDaily,schedule:weekdays}),/task_not_editable/);
await assert.rejects(()=>scheduled(student,'edit-task',{...secondDaily,schedule:{...weekdays,weekdays:[]}}),/schedule_weekdays/);
await assert.rejects(()=>scheduled(student,'edit-task',{...secondDaily,schedule:{...weekdays,start:isoDate(nextMonday+5),end:isoDate(nextMonday+6)}}),/schedule_no_days/);
await scheduled(leader,'edit-task',{...firstDaily,schedule:weekdays});
await scheduled(student,'edit-task',{...secondDaily,schedule:weekdays});
assert.equal((await scheduled(student,'read')).tasks.length,2,'이전 화면 버전에는 반복 회차가 별개 과제로 나오지 않는다');
let dailyTasks=await getTasks();
assert.equal(dailyTasks.length,12);
const slots=dailyTasks.filter(t=>t.parent_id===firstDaily.id);
assert.deepEqual(slots.map(t=>t.slot),Array.from({length:5},(_,i)=>isoDate(nextMonday+i)));
assert.equal(new Date(slots[0].opens).toISOString(),isoDate(nextMonday-1)+'T15:00:00.000Z');
assert.equal(new Date(slots[0].due).toISOString(),isoDate(nextMonday)+'T14:00:00.000Z');
assert.equal(dailyTasks.find(t=>t.id===firstDaily.id).answers[0].notes[0].body,'기존 답변에 남긴 피드백입니다.');
assert.equal((await scheduleFile(student,'read',{id:legacySubmission.id})).path,legacyAsset.path);
const answerFor=task=>({id:randomUUID(),change:randomUUID(),task,body:'이번 회차의 답변입니다.'});
await assert.rejects(()=>scheduled(student,'save-answer',{...legacySubmission,change:randomUUID(),revision:dailyTasks[0].answers[0].revision}),/archived_submission/);
await assert.rejects(()=>scheduled(student,'save-answer',answerFor(slots[0].id)),/submission_not_open/);
await assert.rejects(()=>scheduleFile(student,'upload-answer-check',answerFor(slots[0].id)),/submission_not_open/);
await assert.rejects(()=>scheduled(student,'text',answerFor(slots[0].id)),/submission_not_open/);
await assert.rejects(()=>scheduled(leader,'edit-task',{...firstDaily,id:slots[0].id}),/task_not_editable/);

const openSlot=slot=>db.query("update monc_community.room_tasks set opens_at=now()-interval '5 minute',due_at=now()+interval '5 minute' where id=$1",[slot.id]);
await openSlot(slots[0]);
const monday=answerFor(slots[0].id);
await scheduled(student,'save-answer',monday);
await scheduled(student,'save-answer',monday);
await assert.rejects(()=>scheduled(student,'save-answer',answerFor(slots[0].id)),/answer_changed/);
await scheduled(peer,'note',{id:randomUUID(),answer:monday.id,body:'월요일 답변 피드백입니다.'});
await openSlot(slots[1]);
const tuesday=answerFor(slots[1].id);
await scheduleFile(student,'save-answer',{...tuesday,file:{...legacyAsset,path:`${existing}/${slots[1].id}/${randomUUID()}`}});
const noMonday={...weekdays,weekdays:[2,3,4,5]};
await assert.rejects(()=>scheduled(leader,'edit-task',{...firstDaily,schedule:noMonday}),/schedule_has_answers/);
await scheduled(leader,'edit-task',{...firstDaily,question:'뉴스 주제와 근거를 모두 써 주세요.',schedule:{...weekdays,end:isoDate(nextMonday+8)}});
dailyTasks=await getTasks();
assert.equal(dailyTasks.find(t=>t.id===slots[0].id).answers[0].notes[0].body,'월요일 답변 피드백입니다.');
assert.equal(dailyTasks.find(t=>t.id===slots[1].id).answers[0].file_name,legacyAsset.name);
assert.equal(dailyTasks.find(t=>t.id===slots[0].id).question,'뉴스 주제와 근거를 모두 써 주세요.');

const counted={...q(randomUUID(),'기간 중 답변을 두 번 보내 주세요.'),title:'기간 과제',schedule:{mode:'count',start:isoDate(-1),end:isoDate(2),time:'22:00',count:2}};
await scheduled(student,'create-task',counted);
const countSlots=(await getTasks()).filter(t=>t.parent_id===counted.id);
assert.deepEqual(countSlots.map(t=>t.slot),['1','2']);
await scheduled(student,'save-answer',answerFor(countSlots[0].id));
await scheduled(student,'save-answer',answerFor(countSlots[1].id));
assert.equal((await getTasks()).filter(t=>t.parent_id===counted.id&&t.answers[0]?.mine).length,2);
await assert.rejects(()=>scheduled(student,'edit-task',{...counted,schedule:{...counted.schedule,count:1}}),/schedule_has_answers/);
await assert.rejects(()=>scheduled(outside,'read',{scheduled:true}),/forbidden/);
await assert.rejects(()=>scheduled(admin,'create-task',counted),/forbidden/);
assert.equal((await db.query("select has_function_privilege('authenticated','monc_community.room_set_repetition(uuid,jsonb)','execute') as ok")).rows[0].ok,false);
console.log('통과: 기존 과제 두 건의 평일 반복 전환 · 기존 첨부·피드백 · 요일별 제출과 열림 시각 · 기간 중 횟수 · 일정 변경 후 제출 보존');

await applyMigration('20261208065757_study_room_task_management.sql');
await db.exec('alter table public.members add column is_owner boolean not null default false');
await applyMigration('20261216090500_operation_alerts_and_study_today.sql');
{
async function memberQuery(member,query,values=[]) {
  await db.query("select set_config('request.jwt.claim.sub',$1,false)",[member]);
  await db.exec('set role authenticated');
  try {return (await db.query(query,values)).rows;} finally {await db.exec('reset role');}
}
const todayFor = u=>memberQuery(u,'select * from public.my_study_today()');
const alertList = u=>memberQuery(u,'select * from public.admin_operation_alerts()');
const report = (u,stage)=>memberQuery(u,"select public.report_operation('answer',$1,$2)",[t1,stage]);
await assert.rejects(()=>alertList(student),/owner_required/);
await assert.rejects(()=>alertList(admin),/owner_required/);
await db.query('update public.members set is_owner=true where id=$1',[admin]);
await assert.rejects(()=>report(student,'임의 문장'),/invalid_operation/);
await report(student,'compress');await report(student,'video');await report(peer,'ok');
assert.equal(Number((await alertList(admin))[0].unresolved),1);
await report(student,'ok');
assert.equal(Number((await alertList(admin))[0].recovered),1);
await assert.rejects(()=>memberQuery(admin,'select * from monc_community.operation_alerts'));
assert.equal((await todayFor(admin)).length,0);
const markSeen=(u,n)=>memberQuery(u,'select public.read_study_feedback($1,$2) as done',[monday.id,n]);
assert.equal((await markSeen(peer,1))[0].done,false);
assert.equal((await markSeen(student,2))[0].done,false);
assert((await todayFor(student)).some(t=>t.answer_id===monday.id&&Number(t.new_count)===1));
assert.equal((await markSeen(student,1))[0].done,true);
assert(!(await todayFor(student)).some(t=>t.answer_id===monday.id));
await db.exec('begin');
try {
  await db.query("update monc_community.room_tasks set opens_at=now()-interval '1 hour',due_at=(date_trunc('day',now() at time zone 'Asia/Seoul')+interval '1 day') at time zone 'Asia/Seoul'-interval '1 microsecond' where id=$1",[slots[0].id]);
  assert((await todayFor(peer)).some(t=>t.task_id===slots[0].id&&!t.answer_id));
  assert(!(await todayFor(student)).some(t=>t.task_id===slots[0].id));
  await db.query("update monc_community.room_tasks set due_at=due_at+interval '1 microsecond' where id=$1",[slots[0].id]);
  assert(!(await todayFor(peer)).some(t=>t.task_id===slots[0].id));
} finally {await db.exec('rollback');}
console.log('통과: 관리자 오류 집계·재시도·본인만 읽음·반복 과제 자정 경계');
}
const allWithArchive=async(user=student)=>(await scheduled(user,'read',{scheduled:true,task_archive:true})).tasks;
const adminRoom=await scheduled(admin,'read',{scheduled:true});
assert.equal(adminRoom.role,'observer');
assert.equal(adminRoom.assignment_management,true);
assert.equal(adminRoom.tasks.find(t=>t.id===firstDaily.id).editable,true);
assert.equal((await getTasks()).find(t=>t.id===firstDaily.id).editable,false);
assert.equal((await getTasks()).find(t=>t.id===secondDaily.id).editable,true);
assert.equal((await getTasks(leader)).find(t=>t.id===secondDaily.id).editable,true);
await assert.rejects(()=>scheduled(peer,'edit-task',{...secondDaily,schedule:weekdays}),/task_not_editable/);
await scheduled(leader,'edit-task',{...secondDaily,title:'조장이 수정한 기존 과제'});
await scheduled(admin,'edit-task',{...firstDaily,title:'관리자가 수정한 반복 과제'});
assert.equal((await getTasks()).find(t=>t.id===firstDaily.id).title,'관리자가 수정한 반복 과제');
assert.equal((await getTasks()).find(t=>t.parent_id===firstDaily.id).title,'관리자가 수정한 반복 과제');
await assert.rejects(()=>scheduled(admin,'create-task',q(randomUUID(),'관리자 새 과제')),/forbidden/);
await assert.rejects(()=>scheduled(admin,'save-answer',answerFor(slots[0].id)),/forbidden/);
await assert.rejects(()=>scheduled(peer,'delete-task',{id:firstDaily.id}),/task_not_editable/);
await assert.rejects(()=>scheduled(outside,'delete-task',{id:firstDaily.id}),/forbidden/);
await assert.rejects(()=>call(admin,'delete-task',{id:firstDaily.id},other),/task_not_editable/);
await assert.rejects(()=>scheduled(admin,'delete-task',{id:slots[0].id}),/task_not_editable/);
await scheduled(admin,'delete-task',{id:firstDaily.id});
await scheduled(admin,'delete-task',{id:firstDaily.id});
assert.equal((await getTasks()).some(t=>t.parent_id===firstDaily.id||t.id===firstDaily.id),false);
assert.equal((await scheduled(student,'read')).tasks.some(t=>t.id===firstDaily.id),false);
const archive=await allWithArchive();
assert(archive.find(t=>t.id===firstDaily.id).deleted_at);
assert(archive.filter(t=>t.parent_id===firstDaily.id).every(t=>t.deleted_at&&!t.editable));
assert.equal(archive.find(t=>t.id===firstDaily.id).answers[0].id,legacySubmission.id);
assert.equal(archive.find(t=>t.id===slots[0].id).answers[0].notes[0].body,'월요일 답변 피드백입니다.');
assert.equal((await scheduleFile(student,'read',{id:legacySubmission.id})).path,legacyAsset.path);
assert.equal((await scheduleFile(student,'read',{id:tuesday.id})).name,legacyAsset.name);
assert.equal((await logs(student)).find(item=>item.room_id===existing).count,2);
assert.equal((await db.query("select count(*)::int n from monc_community.audit where target_id=$1 and action='study-task-delete'",[firstDaily.id])).rows[0].n,1);
await assert.rejects(()=>scheduled(peer,'save-answer',answerFor(slots[0].id)),/task_deleted/);
await assert.rejects(()=>scheduled(peer,'text',answerFor(slots[0].id)),/task_deleted/);
await assert.rejects(()=>scheduleFile(peer,'upload-answer-check',answerFor(slots[0].id)),/task_deleted/);
await assert.rejects(()=>scheduleFile(peer,'attach',answerFor(slots[0].id)),/task_deleted/);
await assert.rejects(()=>scheduled(peer,'note',{id:randomUUID(),answer:monday.id,body:'종료 뒤 피드백'}),/forbidden/);
await assert.rejects(()=>scheduled(leader,'edit-task',firstDaily),/task_not_editable/);
await scheduled(student,'delete-task',{id:secondDaily.id});
assert.equal((await getTasks()).some(t=>t.id===secondDaily.id),false);
await db.query("update monc_community.studies set status='ended' where id=$1",[existing]);
assert.equal((await allWithArchive(admin)).find(t=>t.id===counted.id).editable,false);
await assert.rejects(()=>scheduled(admin,'delete-task',{id:counted.id}),/task_not_editable/);
await assert.rejects(()=>scheduled(admin,'edit-task',counted),/task_not_editable/);
console.log('통과: 작성자·조장·관리자 수정과 삭제 · 범위와 팀 권한 · 반복 전체 마감 · 기존 제출·첨부·피드백 보존 · 재시도');

await applyMigration('20261209102519_study_room_board_titles.sql');
const legacyPost=(await board(leader,'post',{id:retainedPost},newStudy)).posts[0];
assert.equal(legacyPost.title,null);
assert.equal(legacyPost.body,'재모집 뒤에도 남을 팀 약속');
assert.equal(legacyPost.preview_title,legacyPost.body);
assert.equal((await board(student,'post',{id:oldPost},room)).posts[0].files[0].id,newBoardFile);
assert.equal((await board(leader,'post',{id:oldPost},newStudy)).posts.length,0,'다른 방의 글 열람 차단');
await assert.rejects(()=>board(outside,'post',{id:retainedPost},newStudy),/forbidden/);
const titled=randomUUID(), titledAttachment=randomUUID(), attachedVideo=randomUUID();
await assert.rejects(()=>board(admin,'create-post',{id:titled,title:' ',body:'제목 누락'},newStudy),/board_invalid/);
await board(admin,'create-post',{id:titled,title:' 면접 연습 ',body:'제목과 다른 연습 내용'},newStudy);
const outline=(await board(leader,'list',{outline:true},newStudy)).posts.find(item=>item.id===titled);
assert.equal(outline.title,'면접 연습');
assert.equal(outline.body,null);
assert.equal((await board(leader,'list',{},newStudy)).posts.find(item=>item.id===titled).body,'제목과 다른 연습 내용');
const boardVideo={id:attachedVideo, name:'영상.mp4',mime:'video/mp4',path:`${newStudy}/board/${titledAttachment}/${attachedVideo}`,size:4000};
await assert.rejects(()=>boardFile(admin,'upload-check',{id:titledAttachment,title:'가'.repeat(101)},newStudy),/board_invalid/);
await boardFile(admin,'create',{id:titledAttachment,title:'제목 있는 영상',body:'',files:[boardVideo]},newStudy);
const getVideo=async()=>(await board(leader,'post',{id:titledAttachment},newStudy)).posts[0];
assert.equal((await getVideo()).title,'제목 있는 영상');
const videoEdit={id:titledAttachment,change:randomUUID(),title:'영상 제목 수정',body:'영상 설명',keep:[attachedVideo]};
await boardFile(admin,'edit',videoEdit,newStudy);
const editedVideo=await getVideo();
assert.deepEqual(editedVideo.files,[{id:attachedVideo,name:boardVideo.name,mime:boardVideo.mime}]);
assert.equal(editedVideo.title,'영상 제목 수정');
await boardFile(admin,'edit',{...videoEdit,revision:editedVideo.revision,change:randomUUID(),title:undefined,body:'구버전에서 수정'},newStudy);
assert.equal((await getVideo()).title,'영상 제목 수정','구버전 수정 뒤 저장된 제목 보존');
console.log('통과: 팀 게시판 제목·목록·상세, 기존 글과 첨부 보존, 열람 권한과 제목 없는 구버전 호환');
await applyMigration('20261212083452_study_room_feed.sql');
await applyMigration('20261212085737_study_room_feed_pinned_notice.sql');
async function memberQuery(user,sql,args,role='authenticated') {
  await db.query("select set_config('request.jwt.claim.sub',$1,false)",[user||'']);
  await db.exec('set role '+role);
  try {return (await db.query(sql,args)).rows[0].result;}
  finally {await db.exec('reset role');}
}
const feed=(user,filters={},r=existing)=>memberQuery(user,'select public.study_room_feed($1,$2) result',[r,JSON.stringify(filters)]);
const timeline=await feed(student);
assert.deepEqual(new Set(timeline.items.map(i=>i.kind)),new Set(['post','answer']));
assert(timeline.items.every((item,i,rows)=>!i || Date.parse(rows[i-1].created_at)>=Date.parse(item.created_at)));
assert(!JSON.stringify(timeline).includes(legacyAsset.path));
const authorId=timeline.authors.find(a=>a.name==='팀원가').id;
const selected=await feed(student,{kind:'answer',task:firstDaily.id,author:authorId});
assert.deepEqual(new Set(selected.items.map(i=>i.id)),new Set([legacySubmission.id,monday.id,tuesday.id]));
assert.equal(selected.items.find(i=>i.id===monday.id).replies,1);
assert.equal(selected.items.find(i=>i.id===tuesday.id).files[0].name,legacyAsset.name);
assert((await feed(admin)).items.every(i=>i.kind==='answer'));
const observerBoard=await feed(admin,{kind:'post'});
assert.deepEqual(observerBoard.items,[]);
assert(!observerBoard.authors.some(a=>a.name==='조장'),'게시판에만 글을 쓴 작성자도 관찰자에게 비공개');
await assert.rejects(()=>feed(outside),/forbidden/);
await assert.rejects(()=>memberQuery(null,'select public.study_room_feed($1) result',[existing],'anon'),/permission denied/);
const boardBudget=(user,keep)=>memberQuery(user,'select public.study_room_board_upload_budget($1,$2,$3) result',[newStudy,titledAttachment,keep]);
assert.equal(Number(await boardBudget(admin,[attachedVideo])),41943040-boardVideo.size);
assert.equal(Number(await boardBudget(admin,[])),41943040);
await assert.rejects(()=>boardBudget(leader,[attachedVideo]),/forbidden/);
await db.query("insert into monc_community.room_board_posts(id,study_id,user_id,body,created_at) select gen_random_uuid(),$1,$2,'같은 시각의 글',now() from generate_series(1,23)",[existing,leader]);
const firstPage=await feed(student);
assert.equal(firstPage.items.length,20);assert.equal(firstPage.more,true);
const last=firstPage.items.at(-1);
const secondPage=await feed(student,{before_time:last.created_at,before_kind:last.kind,before_id:last.id});
assert.equal(secondPage.more,false);
const all=[...firstPage.items,...secondPage.items];
assert.equal(new Set(all.map(i=>i.kind+i.id)).size,timeline.items.length+23);
console.log('통과: 통합 피드 정렬·이전 글·작성자·반복/삭제 과제 필터·팀 외 관리자 범위와 게시글 잔여 첨부 용량');
const studyFeed=(filters={})=>feed(leader,filters,newStudy);
await db.query("update monc_community.room_board_posts set created_at=now()-interval '2 days' where study_id=$1",[newStudy]);
await db.query("insert into monc_community.room_board_posts(id,study_id,user_id,body,created_at) select gen_random_uuid(),$1,$2,'공지 이후 게시글',now()-interval '1 day' from generate_series(1,22)",[newStudy,leader]);
const newestAnswer=answerFor(retainedTask);
await call(leader,'save-answer',newestAnswer,newStudy);
await board(leader,'pin',{id:retainedPost,pinned:true},newStudy);
const pinnedPage=await studyFeed();
assert.equal(pinnedPage.pinned_id,retainedPost);
assert.equal(pinnedPage.items[0].id,retainedPost,'오래된 공지도 새 과제보다 먼저 표시');
assert.equal(pinnedPage.items[0].pinned,true);
assert.equal(pinnedPage.items[1].id,newestAnswer.id);
assert.equal((await studyFeed({kind:'post'})).items[0].id,retainedPost);
const leaderId=pinnedPage.authors.find(author=>author.name==='조장').id;
for(const filters of [{kind:'answer'},{task:retainedTask},{author:leaderId}]) {
  const filtered=await studyFeed(filters);
  assert.equal(filtered.pinned_id,null);
  assert.equal(filtered.items[0].id,newestAnswer.id);
  assert(!filtered.items.some(item=>item.pinned));
}
const boundary=pinnedPage.items.at(-1);
const nextFilters={before_time:boundary.created_at,before_kind:boundary.kind,before_id:boundary.id};
const remainingPage=await studyFeed(nextFilters);
assert.equal(remainingPage.pinned_id,retainedPost);
assert.equal(remainingPage.more,false);
assert(!remainingPage.items.some(item=>item.id===retainedPost));
const together=[...pinnedPage.items,...remainingPage.items];
assert.equal(together.length,26);
assert.equal(new Set(together.map(item=>item.id)).size,26);
await board(leader,'pin',{id:titled,pinned:true},newStudy);
assert.equal((await studyFeed(nextFilters)).pinned_id,titled,'다른 팀원이 이전 글을 여는 중 교체된 공지');
assert.equal((await studyFeed()).items[0].id,titled);
await board(leader,'pin',{id:titled,pinned:false},newStudy);
assert.equal((await studyFeed()).items[0].id,newestAnswer.id);
assert.equal((await studyFeed()).pinned_id,null);
console.log('통과: 고정 공지와 새 과제 순서·필터·페이지 경계·공지 교체 및 해제');
// 기존 비공개 정책에서 관리자 열람으로 전환한 뒤에도 쓰기와 다른 방 접근은 별도로 검사한다.
await applyMigration('20261217053940_study_room_admin_board_read.sql');
const teamPosts = await feed(leader,{kind:'post'});
const adminPosts = await feed(admin,{kind:'post'});
assert(teamPosts.items.length > 0);
assert.deepEqual(adminPosts.items,teamPosts.items);
assert.deepEqual(adminPosts.authors,teamPosts.authors);
assert.deepEqual((await feed(admin)).items,(await feed(leader)).items);
// 종료된 방의 읽기를 확인한 뒤 진행 중인 방에서도 관리자 권한을 검사한다.
assert.equal((await board(admin,'post',{id:teamPosts.items[0].id},existing)).posts.length,1);
await db.query("update monc_community.studies set status='closed' where id=$1",[existing]);
const readId = teamPosts.items[0].id;
await board(leader,'create-comment',{post:readId,id:randomUUID(),body:'관리자 열람 확인'},existing);
assert((await board(admin,'list',{},existing)).posts.some(p=>p.id===readId));
assert.equal((await board(admin,'post',{id:readId},existing)).posts[0].id,readId);
assert((await board(admin,'comments',{post:readId},existing)).comments.some(c=>c.body==='관리자 열람 확인'));
assert.equal((await boardFile(admin,'read',{id:newBoardFile},room)).name,replacement.name);
await assert.rejects(()=>boardFile(admin,'read',{id:newBoardFile},existing),/board_missing/);
for(const action of ['create-post','create-comment','edit-post','delete-post','pin','set-like']){
  await assert.rejects(()=>board(admin,action,{id:readId,post:readId,body:'차단'},existing),/forbidden/);
}
await assert.rejects(()=>boardFile(admin,'upload-check',{id:readId},existing),/forbidden/);
await assert.rejects(()=>board(outside,'list',{},existing),/forbidden/);
await assert.rejects(()=>feed(outside),/forbidden/);
await assert.rejects(()=>boardFile(outside,'read',{id:newBoardFile},room),/forbidden/);
await assert.rejects(()=>board(null,'list',{},existing,'anon'),/permission denied/);
await db.query('update monc_community.profiles set blocked=true where user_id=$1',[admin]);
await assert.rejects(()=>board(admin,'list',{},existing),/forbidden/);
await db.query('update monc_community.profiles set blocked=false where user_id=$1',[admin]);
console.log('통과: 팀 외 관리자 전체 글·게시판·댓글·첨부 조회, 쓰기 차단, 방별 접근과 이용 제한 유지');
// 팀 외 관리자도 글·댓글과 자신의 첨부를 관리할 수 있다. 다른 팀 권한은 유지한다.
await applyMigration('20261217054935_study_room_admin_board_write.sql');
const adminPost=randomUUID(), adminComment=randomUUID(), adminAttachment=randomUUID();
const announcement={id:adminPost,title:'운영 안내',body:'모임 시간 안내'};
await board(admin,'create-post',announcement,existing);
await board(admin,'create-post',announcement,existing);
assert.equal((await feed(leader)).items.filter(i=>i.id===adminPost).length,1);
assert.equal((await board(admin,'post',{id:adminPost},existing)).posts[0].mine,true);
await board(admin,'edit-post',{...announcement,body:'수정한 공지'},existing);
const adminReply={id:adminComment,post:readId,body:'확인했습니다.'};
await board(admin,'create-comment',adminReply,existing);
await board(admin,'create-comment',adminReply,existing);
const replies=(await board(leader,'comments',{post:readId},existing)).comments;
assert.equal(replies.filter(c=>c.id===adminComment).length,1);
const otherReply=replies.find(c=>c.id!==adminComment);
await assert.rejects(()=>board(admin,'edit-comment',{...adminReply,id:otherReply.id},existing),/board_missing/);
await assert.rejects(()=>board(admin,'delete-comment',{...adminReply,id:otherReply.id},existing),/forbidden/);
await assert.rejects(()=>board(admin,'edit-post',{...announcement,id:readId},existing),/board_missing/);
await assert.rejects(()=>board(admin,'delete-post',{id:readId},existing),/forbidden/);
await assert.rejects(()=>board(admin,'pin',{id:adminPost,pinned:true},existing),/forbidden/);
await assert.rejects(()=>board(admin,'set-like',{id:readId,liked:true},existing),/forbidden/);
await assert.rejects(()=>board(admin,'create-comment',{...adminReply,id:randomUUID(),post:oldPost},existing),/board_missing/);
const attachedAdminPost=randomUUID();
await boardFile(admin,'create',{id:attachedAdminPost,title:'자료',body:'',files:[{id:adminAttachment,name:'안내.pdf',mime:'application/pdf',path:existing+'/board/'+attachedAdminPost+'/'+adminAttachment,size:3000}]},existing);
assert.equal((await boardFile(leader,'read',{id:adminAttachment},existing)).name,'안내.pdf');
await assert.rejects(()=>boardFile(admin,'edit-check',{id:readId,change:randomUUID(),body:'수정'},existing),/forbidden/);
assert.equal((await call(admin,'read',{},existing)).role,'observer');
await assert.rejects(()=>call(admin,'create-task',q(randomUUID(),'팀 외 관리자 과제'),existing),/forbidden/);
await assert.rejects(()=>board(outside,'create-post',{...announcement,id:randomUUID()},existing),/forbidden/);
await assert.rejects(()=>board(outside,'create-comment',{...adminReply,id:randomUUID()},existing),/forbidden/);
await assert.rejects(()=>board(null,'create-post',announcement,existing,'anon'),/permission denied/);
await db.query('update monc_community.profiles set blocked=true where user_id=$1',[admin]);
await assert.rejects(()=>board(admin,'create-comment',adminReply,existing),/forbidden/);
await db.query('update monc_community.profiles set blocked=false where user_id=$1',[admin]);
for(const status of ['ended','hidden']){
  await db.query("update monc_community.studies set status=$2 where id=$1",[existing,status]);
  assert.equal((await board(admin,'post',{id:adminPost},existing)).posts.length,1);
  await assert.rejects(()=>board(admin,'create-post',{...announcement,id:randomUUID()},existing),/forbidden/);
  await assert.rejects(()=>board(admin,'create-comment',{...adminReply,id:randomUUID()},existing),/forbidden/);
  await assert.rejects(()=>boardFile(admin,'upload-check',{id:randomUUID()},existing),/forbidden/);
}
await db.query("update monc_community.studies set status='open' where id=$1",[existing]);
await board(admin,'edit-comment',{...adminReply,body:'수정한 댓글'},existing);
await board(admin,'delete-comment',adminReply,existing);
await board(admin,'delete-post',{id:adminPost},existing);
assert.equal((await board(leader,'post',{id:adminPost},existing)).posts.length,0);
console.log('통과: 팀 외 관리자의 글·댓글·첨부 작성 및 본인 글 관리, 비참여자·다른 작성자·종료·숨김 방 보호');
// 월간 모집 원장은 운영 구조 중 이번 트리거에서 사용하는 열만 구성한다.
await db.exec(`create table monc_community.monthly_rounds (
  study_id uuid primary key, opens_at timestamptz default now()-interval '1 day',
  closes_at timestamptz default now()+interval '1 day',manual_closed boolean default false,decision text);
CREATE OR REPLACE FUNCTION monc_community.study_seats(target uuid)
 RETURNS integer
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  select count(*)::int from monc_community.study_members m
  where m.study_id=target and (m.role<>'owner' or not exists(
    select from monc_community.monthly_rounds r where r.study_id=target
  ));
$function$
;
`);
const extra=[randomUUID(),randomUUID(),randomUUID()];
for(const id of extra)await db.query('insert into auth.users values ($1)',[id]);
async function monthly(count,closed=false,decision=null){
  const id=randomUUID();
  await db.query("insert into monc_community.studies(id,owner_id,title,mode,schedule,description,capacity) values($1,$2,'가상 월간 스터디','online','화요일','월간 모집 수동 마감 테스트',10)",[id,leader]);
  await db.query('insert into monc_community.monthly_rounds(study_id,manual_closed,decision) values($1,$2,$3)',[id,closed,decision]);
  await db.query("insert into monc_community.study_members(study_id,user_id,role) values($1,$2,'owner')",[id,leader]);
  for(const u of [student,peer,...extra].slice(0,count)){
    await db.query("insert into monc_community.study_members(study_id,user_id,role) values($1,$2,'member')",[id,u]);
  }
  return id;
}
const early=await monthly(5,true),small=await monthly(4,true),future=await monthly(5),cancelled=await monthly(5,true,'cancelled');
await applyMigration('20270102110400_monstudy_room_on_manual_close.sql');
const available=(r,u=student)=>call(u,'available',{},r);
const toggle=(r,v)=>db.query('update monc_community.monthly_rounds set manual_closed=$2 where study_id=$1',[r,v]);
assert(await available(early));
for(const r of [small,future,cancelled])assert.equal(await available(r),false);
await toggle(small,false);await toggle(small,true);
assert.equal(await available(small),false,'운영자 제외 4명');
await toggle(future,true);
for(const u of [student,leader,admin])assert(await available(future,u));
assert.equal(await available(future,outside),false);
const intro=randomUUID();
await board(leader,'create-post',{id:intro,body:'개강 전 안내입니다.',title:'첫 수업 준비물'},future);
await toggle(future,false);await toggle(future,true);
assert.equal((await board(student,'post',{id:intro},future)).posts.length,1);
assert.equal((await db.query('select decision from monc_community.monthly_rounds where study_id=$1',[future])).rows[0].decision,null);
await studyAction(student,'study-leave',{id:future});
assert.equal(await available(future),false);
assert(await available(future,peer));
await db.query("update monc_community.studies set status='ended' where id=$1",[future]);
await assert.rejects(()=>board(peer,'create-post',{id:randomUUID(),body:'폐강 후 작성 시도입니다.',title:'종료 확인'},future),/forbidden/);
await studyAction(leader,'study-close',{id:early});
assert(await available(early));
console.log('몬스터디 수동 마감·기존 방 연결·4명/5명·재모집·기존 글·신청 취소·종료·확정 검증 통과');
// 별도 운영 모듈의 파일·아카이브는 입장 조건을 적용하는 절만 재현한다.
await db.exec(`
 alter table monc_community.monthly_rounds add column starts_at timestamptz default now()+interval '2 days',
 add column final_count int;
 create function monc_community.deck_file(path text,writing boolean) returns boolean language plpgsql as $$
 declare r uuid:=path::uuid;
 begin return exists(select from (select id, 'deck' as monstudy_kind from monc_community.studies) s
   where s.id=r and s.monstudy_kind='deck');end $$;
 create function public.monstudy_weekly(p_room uuid,p_action text,p_data jsonb) returns jsonb language plpgsql as $$
 declare u uuid:=auth.uid();
 begin return jsonb_build_array(
  exists(select from monc_community.study_members r,monc_community.studies s,(select p_room room_id) n
    where s.id=r.study_id and r.study_id=n.room_id and s.status='open'),
  exists(select from monc_community.study_members sm,monc_community.studies s,(select p_room room) d
    where s.id=sm.study_id and sm.study_id=d.room and s.status='open'),
  exists(select from monc_community.study_members,(select p_room room) d where study_id=d.room and user_id=u));
 end $$;
`);
const sixth=randomUUID();
await db.query('insert into auth.users values ($1)',[sixth]);
const enrollSixth=r=>db.query("insert into monc_community.study_members(study_id,user_id,role) values ($1,$2,'member')",[r,sixth]);
const oldSix=await monthly(5),five=await monthly(5);
await enrollSixth(oldSix);
assert.equal(await available(oldSix),false);
await applyMigration('20270102111000_monstudy_room_at_six.sql');
assert(await available(oldSix),'기존 모집 중인 6명 반');
assert.equal(await available(early),false,'이전에 생성된 5명 방은 보존하고 입장 차단');
assert.equal(await available(future,peer),false);
await toggle(five,true);
assert.equal(await available(five),false);
assert.equal((await db.query('select count(*)::int n from monc_community.study_rooms where study_id=$1',[five])).rows[0].n,0);
const six=await monthly(5);
await enrollSixth(six);
assert(await available(six));
assert.equal((await db.query('select manual_closed from monc_community.monthly_rounds where study_id=$1',[six])).rows[0].manual_closed,false);
assert.equal(await available(six,outside),false);
const msg=randomUUID(),task=randomUUID();
await board(leader,'create-post',{id:msg,title:'첫 수업',body:'개강 전 안내드립니다.'},six);
await call(leader,'create-task',q(task,'첫 수업 준비물 확인'),six);
await db.query('delete from monc_community.study_members where study_id=$1 and user_id=$2',[six,sixth]);
for(const who of [student,leader,admin]){
  assert.equal(await available(six,who),false);
  await assert.rejects(()=>call(who,'read',{},six),/forbidden/);
  await assert.rejects(()=>board(who,'post',{id:msg},six),/forbidden/);
}
const checkLinks=async enabled=>{
  await db.query("select set_config('request.jwt.claim.sub',$1,false)",[student]);
  const row=(await db.query("select monc_community.deck_file($1::text,false) as file,public.monstudy_weekly($1::uuid,'archive','{}') as links",[six])).rows[0];
  assert.equal(row.file,enabled);assert.deepEqual(row.links,[enabled,enabled,enabled]);
};
await checkLinks(false);
await enrollSixth(six);
await checkLinks(true);
assert(await available(six));
assert.equal((await board(student,'post',{id:msg},six)).posts.length,1);
assert.equal((await call(student,'read',{},six)).tasks[0].id,task);
assert(await available(room,leader),'일반 스터디는 기존 권한 유지');
await db.query("update monc_community.monthly_rounds set closes_at=now()-interval '1 min' where study_id in ($1,$2)",[five,six]);
await db.exec('select monc_community.finalize_monthly(now())');
for(const [id,decision,n] of [[five,'cancelled',5],[six,'confirmed',6]]){
  assert.deepEqual((await db.query('select decision,final_count from monc_community.monthly_rounds where study_id=$1',[id])).rows[0],{decision,final_count:n});
  assert.equal(await available(id),n===6);
}
console.log('몬스터디 5명 수동 마감 차단·6명 자동 입장·인원 감소 후 재개·게시글/과제 보존·5명 폐강/6명 개강 통과');
await db.close();
