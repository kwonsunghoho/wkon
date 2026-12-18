import assert from 'node:assert/strict';
import {bookFixture} from './academy-log-db.mjs';
const {db,ac,at,post,term,student}=await bookFixture();
try{
 await at('2027-01-14 17:00');
 const units=Array.from({length:9},(_,i)=>({title:'주차 '+i,tip:'',questions:i===8?[]:['질문'],teacher:i?['평가']:[],task:'연습',kind:i>0&&i<8?'text':''}));
 await ac(0,'book_publish',{revision:0,units});
 const ongoing={...term,title:'기존 수요반',starts:'2026-12-30',time:'15:00'};
 await assert.rejects(post(0,'preview',{...ongoing,starts:'2026-09-02'}),/class_finished/);
 assert.deepEqual(ongoing.slots.map(x=>x.subject),['보이스·스피치','필수답변 경험 정리','필수답변 10개 완성·피드백','중간 모의면접','항공사 분석','항공사별 답변 작성','항공사 롤플레이','최종 모의면접']);
 const changed=structuredClone(ongoing);changed.slots[0].subject='다른 과목';
 await assert.rejects(post(0,'preview',changed),/common_curriculum/);
 const r=await post(0,'preview',ongoing);
 assert.equal(r.starts,ongoing.starts);
 assert.deepEqual(r.practice.weeks,[3,4,5,6,7]);
 const {course_id,practice}=await post(0,'create',{...ongoing,preview:r.lessons,book_revision:r.practice.revision});
 assert.equal(practice.count,r.practice.count);
 const q=await db.query("select min((due_at at time zone 'Asia/Seoul')::date)::text d from academy_private.tasks where course_id=$1",[course_id]);
 assert.equal(q.rows[0].d,'2027-01-14');
 await post(2,'prepaid',{course_id,confirmed:true,students:[{member_id:student,months:6}]});
 const b=await ac(student,'bootstrap',{});
 const e=b.enrollments.find(x=>x.course_id===course_id);
 assert.equal(e.starts_on,ongoing.starts);assert.equal(e.ends_on,'2027-06-29');
 assert.equal((await ac(student,'log_read',{enrollment:e.id})).units.length,9);
 console.log('지난 개강일, 종강 차단, 마감 과제 제외, 학생 추가, 수강 만료일과 로그북 확인 완료');
}finally{await db.close()}
