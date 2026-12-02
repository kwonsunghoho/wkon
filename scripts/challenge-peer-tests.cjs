/* 독립 DB에서 다른 기수 녹음·댓글·읽음 처리와 기존 공유 범위를 확인한다. */
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {randomUUID:id}=require('node:crypto');
const {PGlite}=require('@electric-sql/pglite');

async function run(kind){
  const db=new PGlite();
  const read=file=>fs.readFileSync(path.join(__dirname,file),'utf8');
  const one=async(sql,params=[])=>Object.values((await db.query(sql,params)).rows[0])[0];
  async function user(who){
    await db.exec('reset role');
    await one("select set_config('request.jwt.claim.sub',$1,false)",[who]);
    await db.exec('set role authenticated');
  }
  const peer=(action,data)=>one('select public.challenge_peer_room($1,$2)',[action,JSON.stringify(data)]);
  const room=(action,data)=>one('select public.challenge_room($1,$2)',[action,JSON.stringify(data)]);
  const migrations=['20261126105000_challenge_room_midnight','20261127090000_challenge_mission_weekly_chapters',
    '20261127110000_challenge_week_video_storage','20261128090000_challenge_room_four_challenges',
    '20261128110000_challenge_chapter_reuse','20261128120000_challenge_shared_curriculum','20261202090000_challenge_culture_video'];
  try {
    await db.exec(read('fixtures/challenge-room-schema.sql'));
    for(const name of migrations) await db.exec(read('../supabase/migrations/'+name+'.sql'));
    const members=Array.from({length:5},idMember), rounds=members.map(idMember), missions=members.map(idMember);
    function idMember(){return id()}
    const original=id(),aid=id(),legacyNote=id(),author=members[0],listener=members[1];
    for(const [i,uid] of members.entries()){
      const code=i===4 ? (kind==='voice' ? 'culture' : 'voice') : kind;
      await db.query("insert into public.members values($1,now(),'member')",[uid]);
      await db.query("insert into public.challenge_rounds(id,challenge,round) values($1,$3,$2)",[rounds[i],i+1,code]);
      await db.query("insert into public.applications(member_id,paid,challenges) values($1,true,$2)",[uid,JSON.stringify([{challenge:code,round:i+1}])]);
      await db.query("insert into challenge_room_data.missions(id,round_id,day_no,release_date,title,body) values($1,$2,1,$3,'첫 문장',$4)",[missions[i],rounds[i],i===3?'2099-01-05':'2020-01-06',i===2?'다른 대본':'같은 대본']);
    }
    await db.query("insert into challenge_room_data.video_uploads(id,round_id,week_no,actor_id,original_name,mime_type,bytes,path,expected_revision,status) values($1,$2,1,$3,'공통.mp4','video/mp4',100,'test.mp4',0,'committed')",[original,rounds[0],author]);
    for(const r of rounds) await db.query("insert into challenge_room_data.week_videos(round_id,week_no,upload_id,curriculum_copy) values($1,1,$2,true)",[r,original]);
    const audio=author+'/'+missions[0]+'/'+id()+'.webm';
    await db.query("insert into storage.objects(bucket_id,name) values('challenge-room-audio',$1)",[audio]);
    await db.query("insert into challenge_room_data.answers(id,mission_id,member_id,request_id,body,audio_path,shared) values($1,$2,$3,$4,'내 메모',$5,true)",[aid,missions[0],author,id(),audio]);
    await db.query("insert into challenge_room_data.notes(id,answer_id,member_id,request_id,body) values($1,$2,$3,$4,'기존 기수 댓글')",[legacyNote,aid,members[2],id()]);
    await db.exec(read('../supabase/migrations/20261202091000_challenge_peer_feedback.sql'));
    const access=()=>one("select count(*)::int from storage.objects where bucket_id='challenge-room-audio' and name=$1",[audio]);
    const browse=i=>peer('others',{mission:missions[i]});
    const share=scope=>peer('scope',{mission:missions[0],id:aid,scope});
    await user(listener);
    assert.deepEqual(await browse(1),[]); assert.equal(await access(),0);
    await assert.rejects(share('peers'));
    await user(author); assert.deepEqual(await peer('state',{mission:missions[0]}),{scope:'round',inbox:[]});
    await share('peers');
    await user(members[4]); assert.deepEqual(await browse(4),[]); assert.equal(await access(),0);
    await assert.rejects(peer('comment',{mission:missions[4],id:aid,request_id:id(),body:'테스트'}));
    await user(members[2]); assert.deepEqual(await browse(2),[]); assert.equal(await access(),0);
    await user(members[3]); await assert.rejects(browse(3)); assert.equal(await access(),0);
    await user(listener);
    const [card]=await browse(1); assert.equal(card.id,aid); assert.equal(card.body,undefined); assert.deepEqual(card.comments,[]); assert.equal(await access(),1);
    const request={mission:missions[1],id:aid,request_id:id(),body:'첫 문장이 잘 들려요.'};
    const comment=await peer('comment',request); assert.deepEqual(await peer('comment',request),comment);
    await assert.rejects(peer('comment',{...request,request_id:id()})); assert.deepEqual(await browse(1),[]);
    await user(author);
    assert.equal((await peer('state',{mission:missions[0]})).inbox[0].unread,1);
    await peer('read',{mission:missions[0],notes:[legacyNote]});
    assert.equal((await peer('state',{mission:missions[0]})).inbox[0].unread,1);
    await peer('read',{mission:missions[0],notes:[comment.id]});
    assert.deepEqual((await peer('state',{mission:missions[0]})).inbox,[]);
    await room('share',{id:aid,shared:false}); await room('share',{id:aid,shared:true});
    await user(listener); assert.equal(await access(),0); await assert.rejects(peer('comment',request));
    await user(author); await share('peers'); await db.exec('reset role');
    await db.query("update public.applications set refunded=true where member_id=$1",[listener]);
    await user(listener); assert.equal(await access(),0); await assert.rejects(browse(1));
    console.log(kind,'PASS 종목 간 분리, 기수 전용 기존 자료, 같은 과제·공통 원본, 미공개 및 다른 대본, 환불 후 권한, 댓글 중복 및 읽음 범위');
  } finally {await db.close()}
}
(async()=>{for(const kind of ['voice','spinning','expression','answer','culture']) await run(kind)})().catch(error=>{console.error(error);process.exitCode=1});
