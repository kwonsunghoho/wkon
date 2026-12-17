import {staffFixture} from './staff-dispatch-db.mjs';
import {deadlines} from './operations-clock.mjs';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
const {op,db,run,staff}=await staffFixture();
let n=0;
const check=(a,b)=>{assert.deepEqual(a,b);n++};
const fail=async(f,msg)=>{await assert.rejects(f,e=>e.message===msg);n++};
const write=(i,a,p)=>op(i,'work_'+a,{request_id:randomUUID(),...p});
async function task(title,time='18:00',date='2026-12-19',review=true){
 await write(1,'save',{title,type:'task',assignees:[staff[2]],reviewer_id:review?staff[3]:null,due_date:date,due_time:time});
 const {id}=(await op(2,'work_list',{query:title})).items.find(t=>t.title===title);
 const detail=(i=2)=>op(i,'work_detail',{id});
 const change=async(i,a,p={})=>write(i,a,{id,revision:(await detail(i)).item.revision,...p});
 const decision=async(i,yes)=>change(i,'extend_'+(yes?'yes':'no'),{extension_id:(await detail()).timing.pending.id});
 const inbox=async(i=2)=>(await op(i,'work_inbox')).items.filter(e=>e.item_id===id);
 const has=async(kind,i)=>(await inbox(i)).some(a=>a.kind===kind);
 const points=async(i=2)=>(await detail(i)).timing.penalties.find(y=>y.responsible===staff[i])?.points||0;
 const begin=async()=>{await change(2,'confirm');await change(2,'transition',{to:'doing'})};
 const extend=()=>change(2,'extend',{due_date:'2026-12-22',due_time:'16:00',note:'자료 취합 중'});
 return {id,detail,change,decision,inbox,has,points,begin,extend};
}
try{
 await db.exec(await (await import('node:fs/promises')).readFile('supabase/migrations/20261217155212_monc_work_flow.sql','utf8'));
 const at=await deadlines(db,true);
 for(const [hours,cost] of [[-1,0],[0,1],[23,1],[24,2],[71,2],[72,3],[167,3],[168,5],[300,5]]){
  check((await run("select operations_private.deduction(now(),now()+$1*interval '1 hour') as v",hours)).v,cost);
 }
 for(const [time,expect] of [['18 11:59','18 12:00'],['18 12:00','18 12:00'],['18 21:59','18 21:59'],['18 22:00','19 12:00'],['19 23:00','20 12:00'],['20 00:00','20 12:00']]){
  check((await run("select to_char(operations_private.delivery($1::timestamptz) at time zone 'Asia/Seoul','DD HH24:MI') as v",'2026-12-'+time+'+09')).v,expect);
 }
 await at('2026-12-18 11:00');
 const t=await task('기한 알림');
 check((await t.inbox()).length,0);
 await at('2026-12-18 12:00');
 check(await t.has('assigned'),true);
 const notice=(await t.inbox())[0];
 await write(3,'read',{id:notice.id});check((await t.inbox())[0].read_at,null);
 await write(2,'read',{id:notice.id});check(!!(await t.inbox())[0].read_at,true);
 check((await t.detail()).item.confirmed_at,null);
 await at('2026-12-18 18:00');check(await t.has('day'),true);
 await at('2026-12-19 11:45');check(await t.has('unconfirmed'),false);
 await at('2026-12-19 12:00');check(await t.has('unconfirmed'),true);
 await t.begin();check(await t.has('unconfirmed'),false);
 await at('2026-12-19 17:00');check(await t.has('hour'),true);check(await t.has('day'),false);
 await fail(t.change(0,'extend',{due_date:'2026-12-23',due_time:'19:00'}),'forbidden');
 await fail(t.change(2,'extend',{due_date:'2026-12-19',due_time:'17:55'}),'later_required');
 await t.extend();await fail(t.extend(),'already_pending');
 check(await t.has('extension',1),true);
 check((await op(2,'work_list',{query:'기한 연장 요청'})).items.find(x=>x.id===t.id).extension_pending,true);
 await fail(t.decision(0,true),'forbidden');
 await at('2026-12-20 18:01');
 check(await t.points(),0);check((await t.detail()).timing.pending.held,true);
 check(await t.has('late'),false);check(await t.has('escalate',0),false);
 await t.decision(1,false);check(await t.points(),2);check(await t.has('late'),true);check(await t.has('escalate',0),true);
 check((await t.detail(3)).timing.penalties.length,0);
 await t.extend();check((await t.detail()).timing.pending.held,false);check(await t.points(),2);
 await t.decision(1,true);check(await t.points(),0);check(await t.has('late'),false);
 check((await op(2,'work_list',{query:'기한 연장 승인'})).items.find(x=>x.id===t.id).extension_pending,false);
 check((await t.detail()).item.due_date,'2026-12-22');check(await t.has('approved'),true);
 await t.change(2,'transition',{to:'review'});
 await at('2026-12-21 18:00');check(await t.points(3),0);
 await at('2026-12-21 18:02');check(await t.points(3),1);check(await t.has('review_late',3),true);
 await t.change(3,'transition',{to:'rejected',note:'수정',due_date:'2026-12-22',due_time:'20:00'});
 check(await t.points(),0);check(await t.points(3),1);
 await t.change(2,'transition',{to:'doing'});
 await at('2026-12-22 20:01');check(await t.points(),1);
 await t.change(2,'transition',{to:'review'});
 await t.change(3,'transition',{to:'done'});
 await at('2027-01-01 12:00');check(await t.points(),1);check(await t.points(3),1);
 await at('2026-12-18 21:00');
 const night=await task('야간','23:00','2026-12-18',false);await night.begin();
 await at('2026-12-18 23:01');check(await night.points(),1);check(await night.has('late'),false);
 await at('2026-12-19 12:00');check(await night.has('late'),true);
 await night.change(2,'transition',{to:'done'});check(await night.has('late'),false);
 for(const yes of [true,false]){
  await at('2026-12-18 13:00');
  const done=await task('완료 후 결정'+yes,'14:00','2026-12-18',false);
  await done.begin();await done.extend();await at('2026-12-18 16:00');await done.change(2,'transition',{to:'done'});
  check(await done.points(),0);await done.decision(1,yes);check(await done.points(),yes?0:1);
 }
 check((await run("select has_table_privilege('authenticated','operations_private.periods','select') ok")).ok,false);
 check((await run("select has_function_privilege('authenticated','operations_private.change_deadline(text,jsonb,uuid)','execute') ok")).ok,false);
 console.log('기한·승인·알림·감점 검사 통과',n);
}finally{await db.close()}
