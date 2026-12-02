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
    await db.exec(`create schema realtime;
      create table realtime.messages(extension text);
      create table realtime.signals(payload jsonb,event text,topic text,private boolean);
      create function realtime.topic() returns text language sql as $$select ''::text$$;
      create function realtime.send(jsonb,text,text,boolean) returns void language sql as
        $$insert into realtime.signals values($1,$2,$3,$4)$$;`);
    await db.exec(read('../supabase/migrations/20261202120000_challenge_recording_likes.sql'));
    const ranks=(mission,answer=null,liked=null)=>one('select public.challenge_recording_likes($1,$2,$3,$4)',[mission,answer,liked,[aid]]);
    const shared=(mission)=>one('select public.challenge_shared_recordings($1)',[mission]);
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
    assert.deepEqual((await ranks(missions[1])).top,[]);
    const liked=await ranks(missions[1],aid,true);
    assert.equal(liked.top.length,1);
    assert.deepEqual(liked.cards[aid],{likes:1,liked:true});
    assert.deepEqual(await ranks(missions[1],aid,true),liked);
    assert.equal((await shared(missions[1]))[0].commented_by_me,false);
    await user(author); await assert.rejects(ranks(missions[0],aid,true));
    await user(members[4]); assert.deepEqual((await ranks(missions[4])).top,[]); await assert.rejects(ranks(missions[4],aid,true));
    await user(members[2]); assert.deepEqual((await ranks(missions[2])).top,[]); await assert.rejects(ranks(missions[2],aid,true));
    await user(listener); assert.deepEqual((await ranks(missions[1],aid,false)).top,[]);
    await ranks(missions[1],aid,true);
    const [card]=await browse(1); assert.equal(card.id,aid); assert.equal(card.body,undefined); assert.deepEqual(card.comments,[]); assert.equal(await access(),1);
    const request={mission:missions[1],id:aid,request_id:id(),body:'첫 문장이 잘 들려요.'};
    const comment=await peer('comment',request); assert.deepEqual(await peer('comment',request),comment);
    await assert.rejects(peer('comment',{...request,request_id:id()})); assert.deepEqual(await browse(1),[]);
    assert.equal((await shared(missions[1]))[0].commented_by_me,true);
    assert.equal((await ranks(missions[1])).cards[aid].likes,1);
    await user(author);
    assert.equal((await peer('state',{mission:missions[0]})).inbox[0].unread,1);
    await peer('read',{mission:missions[0],notes:[legacyNote]});
    assert.equal((await peer('state',{mission:missions[0]})).inbox[0].unread,1);
    await peer('read',{mission:missions[0],notes:[comment.id]});
    assert.deepEqual((await peer('state',{mission:missions[0]})).inbox,[]);
    await room('share',{id:aid,shared:false}); await room('share',{id:aid,shared:true});
    await user(listener); assert.equal(await access(),0); await assert.rejects(peer('comment',request));
    assert.deepEqual((await ranks(missions[1])).top,[]); await assert.rejects(ranks(missions[1],aid,true));
    await user(author); await share('peers'); await db.exec('reset role');
    await db.query("update public.applications set refunded=true where member_id=$1",[listener]);
    await user(listener); assert.equal(await access(),0); await assert.rejects(browse(1));
    await assert.rejects(ranks(missions[1])); assert.deepEqual(await shared(missions[1]),[]);
    await db.exec('reset role');
    assert.equal(await one("select bool_and(payload='{}'::jsonb and private and topic=$1) from realtime.signals",['recording-likes:'+kind]),true);
    assert.equal(await one("select has_function_privilege('anon','public.challenge_recording_likes(uuid,uuid,boolean,uuid[])','execute')"),false);
    if (kind==='voice') {
      const seeds=[];
      for(let i=0;i<14;i++){
        const u=id(),a=id();
        await db.query("insert into public.members values($1,now(),'member')",[u]);
        await db.query("insert into public.applications(member_id,paid,challenges) values($1,true,$2)",[u,JSON.stringify([{challenge:kind,round:1}])]);
        await db.query("insert into challenge_room_data.answers(id,mission_id,member_id,request_id,body,audio_path,shared,shared_beyond_round,created_at) values($1,$2,$3,$4,'',$5,true,true,'2020-01-01'::date+$6::integer)",[a,missions[0],u,id(),u+'/sample.webm',i]);
        seeds.push({u,a});
      }
      for(let i=0;i<seeds.length;i++)for(const vote of seeds.slice(0,i)){
        await db.query('insert into challenge_room_data.recording_likes values($1,$2)',[seeds[i].a,vote.u]);
      }
      await user(author);
      const top=(await ranks(missions[0])).top;
      assert.equal(top.length,10); assert.deepEqual(top.map(i=>i.likes),[13,12,11,10,9,8,7,6,5,4]);
      await user(listener); await db.exec('reset role');
      await db.query("update public.applications set refunded=false where member_id=$1",[listener]);
      await user(listener);
      const page=await shared(missions[1]); assert.equal(page.length,13);
      const last=page[11]; const more=await one('select public.challenge_shared_recordings($1,$2,$3)',[missions[1],last.created_at,last.id]);
      assert.equal(more.length,3); assert(!more.some(row=>page.slice(0,12).some(first=>first.id===row.id)));
    }
    console.log(kind,'PASS 녹음 좋아요·취소·중복, 자기 표 차단, 공유·환불·종목 경계, 댓글과 읽음, 실시간 신호');
  } finally {await db.close()}
}
(async()=>{for(const kind of ['voice','spinning','expression','answer','culture']) await run(kind)})().catch(error=>{console.error(error);process.exitCode=1});
