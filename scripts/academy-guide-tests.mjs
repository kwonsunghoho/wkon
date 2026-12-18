import assert from 'node:assert/strict';
import {bookFixture} from './academy-log-db.mjs';
const f=await bookFixture();
const {db,ac,student,eid,term,create,enroll,at,post}=f;
const publish=(revision,units,i=0)=>ac(i,'book_publish',{revision,units});
const units=Array.from({length:9},(_,i)=>({title:'활동 '+i,tip:'안내',questions:i===8?[]:['질문 '+i],teacher:i===0?[]:['평가'],task:'연습 '+i,kind:i===1?'audio':i===7?'text':''}));
const view=enrollment=>ac(student,'log_read',{enrollment});
try{
 await at('2027-01-02 15:00');
 assert.equal((await ac(0,'bootstrap',{scope:'desk'})).usage_admin,true);
 await assert.rejects(ac(student,'book_guide'),/forbidden/);
 await assert.rejects(publish(0,units,2),/forbidden/);
 assert.equal((await ac(0,'book_guide')).revision,0);
 for(const patch of [{questions:[]},{questions:[' ']},{questions:Array(17).fill('질문')},{kind:'file'},{title:''},{task:''}]){
  const bad=structuredClone(units);Object.assign(bad[1],patch);
  await assert.rejects(publish(0,bad),/invalid_guide/);
 }
 assert.equal((await publish(0,units)).revision,1);
 await assert.rejects(publish(0,units),/guide_changed/);
 const {course_id}=await create();const before=await enroll(student,'연습',course_id,term.starts,'2027-08-01');
 assert.deepEqual((await view(before)).units,units);
 const tpl=await post(0,'template',{course_id});
 assert.deepEqual(tpl.guide_tasks,{'0':{kind:'audio',prompt:'연습 1'},'6':{kind:'text',prompt:'연습 7'}});
 await assert.rejects(ac(3,'log_read',{enrollment:before}),/forbidden/);
 await assert.rejects(ac(student,'log_write',{enrollment:before,unit:1,content:{f1:'항목 없음'},revision:0}),/invalid_page/);
 await ac(student,'log_write',{enrollment:before,unit:1,content:{f0:'기존 답변'},revision:0});
 const next=structuredClone(units);
 next[0].task='';next[0].sheet=Array(20).fill('양식');
 await assert.rejects(publish(1,next),/invalid_guide/);
 next[0].questions=Array(43).fill('기록');
next[1].questions=['수정 질문','추가 질문'];next[1].task='새 과제';
 assert.equal((await publish(1,next)).revision,2);
 assert.equal((await view(eid)).units,null);
 assert.deepEqual((await view(before)).units,units);
 assert.equal((await view(before)).pages[0].content.f0,'기존 답변');
 const cid=(await create({...term,title:'수요반',starts:'2027-02-03'})).course_id;
 const after=await enroll(student,'연습',cid,'2027-02-03','2027-08-02');
 assert.deepEqual((await view(after)).units,next);
 assert.deepEqual((await view(after)).pages,[]);
 const entry={enrollment:after,unit:0,revision:0};
 await assert.rejects(ac(student,'log_write',{...entry,content:{f43:'범위 밖'}}),/invalid_page/);
 await ac(student,'log_write',{...entry,content:{f42:'마지막 답변'}});
 assert.equal((await view(after)).pages[0].content.f42,'마지막 답변');
 await at('2029-01-01 14:00');
 const past=await view(before);
 assert.ok(!past.units&&!past.visible);assert.equal(past.pages[0].content.f0,'기존 답변');
 console.log('관리 권한·입력 검사·동시 저장·신규 반 자동 반영·기존 반 보존·과제 연결·만료 통과');
}finally{await db.close()}
