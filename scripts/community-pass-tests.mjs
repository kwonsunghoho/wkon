// 실제 계정과 분리된 메모리 DB로 면접 배지 승인·공개·취소 검증
import {database} from './community-operator-tests.mjs';
import {readFile} from 'node:fs/promises';
import assert from 'node:assert/strict';
async function run(){
 const {db,ids,call,member,op,a,b,post,comment,proof}=await database();
 try{
  for(const name of ['20261121100000_community_interview_experiences','20261121134000_community_experience_midyear','20261124153000_community_experience_metrics','20261124160000_community_separate_experiences','20261125093054_community_admin_post_author_names','20261205091803_community_experience_preparation_excerpt','20270102074712_community_interview_pass_badges']){
   await db.exec((await readFile('supabase/migrations/'+name+'.sql','utf8')).replaceAll('\r',''));
  }
  const thread=async()=> (await call('','community_read','thread',{id:post})).item;
  const profile=async()=> (await member('b','profile',{})).item;
  const approve=(id,pass_stage)=>op('proof-decide',{id,decision:'approve',pass_stage,note:'테스트 승인',checks:[true,true,true]});
  const apply=async stage=>{
   const asset=(await db.query("select public.community_asset_create($1,'proof','테스트',$2,'application/pdf',100,'private') id",[ids.b,ids.b+'/'+crypto.randomUUID()+'.pdf'])).rows[0].id;
   return (await member('b','proof-submit',{airline:'테스트',year:2026,stage,asset_id:asset})).id;
  };
  assert.deepEqual((await profile()).pass_badges,[]);
  await assert.rejects(()=>approve(proof,'서류'),/checks_required/);
  await assert.rejects(()=>call('a','community_operator','proof-decide',{id:proof,decision:'approve',pass_stage:'영상면접',checks:[true,true,true],note:'테스트'}),/forbidden/);
  await approve(proof,'');
  assert.deepEqual((await profile()).pass_badges,[]);
  const req=await apply('임원면접');
  await approve(req,'영상면접');
  await assert.rejects(()=>approve(req,'임원면접'),/already_processed/);
  const row=(await thread()).comments.find(c=>c.id===comment);
  assert.deepEqual(row.pass_badges,['영상면접']);assert(!row.user_id&&!row.note&&!row.asset_id);
  assert.deepEqual((await thread()).pass_badges,[]);
  const item=(await member('b','post-save',{topic:'prep',category:'question',title:'인증 글',body:'가상 데이터로 작성한 인증 테스트 글입니다.'})).id;
  const list=async()=> (await call('','community_read','posts',{})).items.find(x=>x.id===item);
  assert.deepEqual((await list()).pass_badges,['영상면접']);
  await db.query("insert into monc_community.interview_experiences(post_id,kind,stage,airline) values($1,'note','영상','대한항공')",[item]);
  const note=async()=> (await db.query("select public.community_experience_read('{}') result")).rows[0].result.items.find(x=>x.id===item);
  assert.deepEqual((await note()).pass_badges,['영상면접']);
  assert.equal((await note()).verified,false);
  for(const stage of ['임원면접','토론면접','영상면접'])await approve(await apply(stage+' 합격'),stage);
  const badges=(await profile()).pass_badges;
  assert.deepEqual(badges.sort(),['영상면접','토론면접','임원면접'].sort());
  assert.deepEqual((await thread()).comments[0].pass_badges.sort(),badges);
  for(const c of (await profile()).certificates.filter(x=>x.pass_stage==='영상면접'))await op('certificate-revoke',{id:c.id,note:'테스트 취소'});
  assert.deepEqual((await note()).pass_badges.sort(),['임원면접','토론면접'].sort());
  await member('b','comment-delete',{id:comment});assert.deepEqual((await thread()).comments[0].pass_badges,[]);
  assert.equal((await db.query("select has_function_privilege('anon','monc_community.pass_badges(uuid)','execute') allowed")).rows[0].allowed,false);
  await db.exec((await readFile('supabase/migrations/20270102080247_community_badge_management.sql','utf8')).replaceAll('\r',''));
  const first=(await member('admin','proof-profile',{nickname:'신규회원'})).item;
  assert.equal(first.nickname,'신규회원');
  assert.equal((await member('b','proof-profile',{nickname:'덮어쓰기'})).item.nickname,b.nickname);
  const data={profile_id:b.id,airline:'몬크항공',year:2027,pass_stage:'영상면접',note:'가상 확인'};
  for(const a of ['badge-grant','badge-edit','badge-revoke','badge-holders','badge-history','badge-pending']){
   await assert.rejects(()=>call('b','community_operator',a,data),/forbidden/);
  }
  const holders=async d=>(await op('badge-holders',d)).items;
  const history=async d=>(await op('badge-history',d)).items;
  await assert.rejects(()=>op('badge-grant',{...data,pass_stage:'기타'}),/badge_invalid/);
  await assert.rejects(()=>op('badge-grant',{...data,note:''}),/reason_required/);
  await op('badge-grant',data);
  await assert.rejects(()=>op('badge-grant',data),/badge_duplicate/);
  const [manual]=await holders({airline:'몬크',pass_stage:'영상면접',q:b.nickname});
  assert(manual.manual);assert((await profile()).pass_badges.includes('영상면접'));
  assert((await note()).pass_badges.includes('영상면접'));
  assert.equal((await holders({pass_stage:'임원면접',airline:'몬크'})).length,0);
  const changed={...data,id:manual.id,revision:0,pass_stage:'토론면접',year:2025};
  await assert.rejects(()=>op('badge-edit',{...changed,profile_id:a.id}),/badge_stale/);
  await op('badge-edit',changed);
  assert(!(await profile()).pass_badges.includes('영상면접'));
  await assert.rejects(()=>op('badge-revoke',changed),/badge_stale/);
  await op('badge-revoke',{...changed,revision:1});
  assert.equal((await holders({airline:'몬크'})).length,0);
  assert.deepEqual((await history({airline:'몬크'})).map(x=>x.action),['badge-revoke','badge-edit','badge-grant']);
  const [approved]=await holders({pass_stage:'임원면접'});
  await op('badge-edit',{...changed,id:approved.id,airline:'변경항공',pass_stage:'영상면접'});
  assert.equal((await history({status:'approved'})).find(x=>x.id===req).pass_stage,'영상면접');
  assert((await profile()).pass_badges.includes('영상면접'));
  const pending=await apply('영상면접 합격');
  assert((await op('badge-pending',{pass_stage:'영상면접',airline:'테스트'})).items.some(x=>x.id===pending));
  assert.equal((await db.query("select has_function_privilege('authenticated','monc_community.badge_desk(text,jsonb)','execute') allowed")).rows[0].allowed,false);
  await db.exec((await readFile('supabase/migrations/20270102082023_community_final_pass.sql','utf8')).replaceAll('\r',''));
  assert(!(await profile()).pass_badges.includes('최종면접'));
  const final=await apply('최종면접 합격');
  assert.equal((await op('badge-pending',{pass_stage:'최종면접'})).items[0].id,final);
  await assert.rejects(()=>op('proof-decide',{id:final,decision:'approve',pass_stage:'최종면접',checks:[true,true,false],note:'미확인'}),/checks_required/);
  await assert.rejects(()=>call('b','community_operator','proof-decide',{id:final,decision:'approve',pass_stage:'최종면접',checks:[true,true,true],note:'본인 인증'}),/forbidden/);
  await approve(final,'최종면접');
  const gold={...data,pass_stage:'최종면접'};
  await op('badge-grant',gold);
  assert.equal((await profile()).pass_badges.filter(s=>s==='최종면접').length,1);
  assert((await note()).pass_badges.includes('최종면접'));
  assert.equal((await note()).verified,false);
  const granted=await holders({pass_stage:'최종면접'});
  assert.equal(granted.length,2);
  const manualGold=granted.find(c=>c.manual);
  await op('badge-edit',{...data,id:manualGold.id,revision:0,pass_stage:'임원면접'});
  assert((await profile()).pass_badges.includes('최종면접'));
  await op('badge-revoke',{...gold,id:granted.find(c=>!c.manual).id,revision:0});
  assert(!(await profile()).pass_badges.includes('최종면접'));
  assert((await profile()).pass_badges.includes('임원면접'));
  assert.equal((await history({pass_stage:'최종면접'})).length,4);
  console.log('최종합격 심사·직접 부여·중복·변경·회수·기존 배지 보존 통과');
  console.log('직접 부여·변경·회수, 검색, 승인·원문 이력, 권한, 동시 수정 차단 통과');
  console.log('전형 3종 · 진출 구분 · 게시글 · 댓글 · 프로필 · 노하우 · 권한 · 중복 · 취소 통과');
 }finally{await db.close()}
}
run().catch(e=>{console.error(e.message,e.where,e.stack?.slice(0,380));process.exitCode=1});
