// 로컬 합성 자료 전용. Supabase 설정과 원격 스크립트를 대체해 운영 호출을 막는다.
import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import {randomUUID} from 'node:crypto';
import {staffFixture} from './staff-dispatch-db.mjs';
const legacy=process.env.MONC_LEGACY_PREVIEW==='1';
const names=legacy?['원장 · 테스트','가람 선생님 · 테스트','다온 선생님 · 테스트','정다온']:['한지우','윤서진','이가람','정다온'];
const {db,op,staff,people:ids,student}=await staffFixture({names});
const user=role=>legacy&&role===3?student:ids[role]||ids[0];
await db.exec(await fs.readFile('supabase/migrations/20261217155212_monc_work_flow.sql','utf8'));
const {deadlines}=await import('./operations-clock.mjs');
// 가상 시간보다 먼저 부여된 합성 직무를 사용한다. 실제 시각이 16시 20분을 지나도 동일하게 검수한다.
if(process.env.MONC_SAMPLE_TIMES==='1')await db.exec("update monc_access.grants set granted_at=now()-interval '7 days'");
const at=await deadlines(db,process.env.MONC_SAMPLE_TIMES==='1');
await db.exec(await fs.readFile('supabase/migrations/20270102100056_monc_shared_day_reason.sql','utf8'));
const [owner,teacher]=staff;
const write=(a,p,i=0)=>op(i,a,{request_id:randomUUID(),...p});
const date=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Seoul'}).format(new Date());
if(at)await at(date+' 13:30');
await write('schedule_save',{dates:[date],category:'수업',title:'정규과정 · 면접 실습',body:'수업 자료와 진행 순서를 함께 확인합니다.',start_time:'14:00',end_time:'16:00',staff_ids:[teacher],expected:[]});
await write('schedule_save',{dates:[date],category:'상담',title:'신규 수강 상담',body:'상담 전 준비 내용을 확인합니다.',start_time:'17:00',end_time:'18:00',staff_ids:[owner],expected:[]});
const day=n=>new Date(Date.parse(date)+n*86400000).toISOString().slice(0,10);
if(process.env.MONC_WEEK_SAMPLE==='1'){
 const tue=-((new Date(date).getUTCDay()+5)%7);
 for(const [d,who,time,title,category='수업'] of [
 [0,0,13,'객실 A반 · 스피치'],[0,1,17,'정규반 상담','상담'],[0,2,16,'객실 B반 · 답변'],[1,1,14,'객실 C반 · 영상 면접'],[1,2,13,'1:1 수강 상담','상담'],[1,3,18,'운항반 · 영어 면접'],
 [2,0,15,'객실 D반 · 보이스'],[2,1,18,'면접 실습'],[2,3,13,'신규 상담','상담'],[3,2,19,'객실 E반 · 롤플레이'],[3,0,13,'객실 F반 · 기업 분석'],[3,3,15,'운항반 · 모의 면접'],[4,1,14,'객실 G반 · 답변'],[4,2,16,'과정 상담','상담'],[4,0,17,'객실 H반 · 영상 면접']
 ])await write('schedule_save',{dates:[day(tue+d)],category,title,start_time:time+':00',end_time:(time+(category==='상담'?1:2))+':00',staff_ids:[staff[who]],expected:[]});
}
async function sample(title,body,who,reviewer_id,d,time,steps){
 await write('work_save',{type:'task',title,body,assignees:[staff[who]],reviewer_id:staff[reviewer_id],due_date:day(d),due_time:time},1);
 const {id}=(await op(0,'work_list',{})).items.find(w=>w.title===title);
 let revision=0;
 if(steps.length)await op(who,'work_detail',{id});
 for(const to of steps){
  const note=to==='review'?'최종 문안을 정리했습니다. 일정과 신청 경로를 확인해 주세요.':to==='rejected'?'신청 마감 시각을 첫 문단에도 넣어 주세요.':'';
  await write(to==='confirm'?'work_confirm':'work_transition',{id,revision:revision++,to,note,...(to==='rejected'?{due_date:day(1),due_time:'16:00'}:{})},to==='rejected'?reviewer_id:who);
 }
}
await sample('원더몬크 모집 공지 검수','홈 배너와 모집 안내의 신청 기간을 대조해 주세요.',2,0,1,'13:00',['confirm','doing','review']);
await sample('인스타그램 릴스 자막 수정','첫 화면에 모집 기간을 표시해 주세요.',0,1,0,'18:00',['confirm','doing','review','rejected']);
await sample('면접 특강 신청 페이지 점검','모바일 신청 버튼과 안내 문구를 확인해 주세요.',0,null,1,'19:00',['confirm','doing']);
await sample('주간 스터디 모집글 정리','모집이 끝난 스터디를 구분해 주세요.',0,null,1,'20:00',['confirm']);
await sample('12월 수업 자료 백업','공유 폴더에 최종본을 정리합니다.',0,null,0,'16:00',['confirm','doing','done']);
await sample('운항 면접 실습 일정 공유','수업 참여자에게 일정을 공지합니다.',3,null,1,'17:00',['confirm','doing']);
await sample('영상 면접 기출 자료 업데이트','최근 기출 질문 5개를 정리하고, 수업용 자료에 반영한 뒤 검수를 요청해 주세요.',0,1,1,'14:00',[]);
await write('work_save',{type:'notice',title:'주말 수업 준비 안내',body:'수업 전 강의실과 준비물을 확인해 주세요.',assignees:[owner,teacher],reviewer_id:'',due_date:'',recurrence:''});
if(at){
 await at(day(-2)+' 14:00');
 await sample('주간 수업 영상 편집','편집본을 공유하고 검수를 요청해 주세요.',0,1,-1,'15:00',['confirm','doing']);
 await at(day(-1)+' 13:30');
 await sample('정규반 실습 일정 확정','수업 일정과 사용 가능한 강의실을 확인해 주세요.',2,1,0,'15:00',['confirm','doing']);
 await at(date+' 14:10');
 const w=(await op(1,'work_list',{query:'정규반 실습 일정'})).items[0];
 await write('work_extend',{id:w.id,revision:w.revision,due_date:day(1),due_time:'18:00',note:'강의실 사용 일정이 내일 오후에 확정됩니다.'},2);
 await at(date+' 16:20');
}
if(process.env.MONC_SAMPLE_TEAM==='1'){
 const soon=day(5);
 await write('schedule_share',{start:soon,end:soon,kind:'off'},2);
 await write('schedule_share',{start:day(4),end:day(4),kind:'field'},3);
 await write('schedule_share',{start:date,end:date,kind:'early',shift_from:'12:30'},1);
 await write('schedule_save',{dates:[soon],category:'수업',title:'객실 A반 · 롤플레이 실습',start_time:'13:00',end_time:'15:00',staff_ids:[staff[2]],expected:[]});
 await write('schedule_save',{dates:[soon],category:'상담',title:'정규과정 수강 상담',start_time:'16:00',end_time:'17:00',staff_ids:[staff[2]],expected:[]});
 await write('schedule_save',{dates:[soon],category:'수업',title:'운항 면접 실습',start_time:'13:30',end_time:'15:30',staff_ids:[staff[3]],expected:[]});
 await sample('주간 면접 자료 정리','기출 항목을 확인해 주세요.',2,0,5,'18:00',['confirm','doing']);
}
if(process.env.MONC_SAMPLE_CENTER==='1'){
 const l=await op(0,'work_library');
 for(const [i,role] of [[0,'all'],[2,'card']]){
  const g=l.guides.find(x=>x.audience===role),a=l.learning.find(x=>x.staff_id===staff[i]&&x.guide_id===g.id);
  await write('work_learn',{target:staff[i],guide_id:g.id,grant_key:a.grant_key,version:g.version,checked:g.steps},i);
 }
 await write('work_sale',{receipt:'TEST-1201',counselor:staff[2],amount:900000,months:6,sold_on:date});
 await write('work_routine',{title:'인스타그램 업로드',guide_id:l.guides.find(x=>x.title==='콘텐츠 업로드').id,target:staff[2],starts:day(1),weekdays:[2,3,4,5,6],due_time:'19:00'});
 await sample('면접 자료 표지 교정','표지 확인',1,null,1,'21:00',['confirm','doing','done']);
}
const root=process.cwd(),port=Number(process.env.PORT||5521);let queue=Promise.resolve();
const json=(res,value,status=200)=>{res.writeHead(status,{'Content-Type':'application/json;charset=utf-8','Cache-Control':'no-store'});res.end(JSON.stringify(value));};
const server=http.createServer(async(req,res)=>{
 try{
 const url=new URL(req.url,'http://127.0.0.1:'+port);
 if(req.method==='POST'&&url.pathname==='/__rpc'){
  if(req.headers.origin!=='http://127.0.0.1:'+port)return json(res,{error:{message:'origin'}},403);
  let raw='';for await(const chunk of req){raw+=chunk;if(raw.length>100000)throw Error('too_large');}
  const body=JSON.parse(raw);queue=queue.then(async()=>{try{const data=await op(user(Number(body.role)||0),body.p_action,body.p);
  // 초기 합성 DB에는 이후 추가된 경영관리 구분이 없다.
  if(body.p_action==='bootstrap'&&process.env.MONC_SAMPLE_TEAM==='1')data.management??=Number(body.role)===0;
  json(res,{data,error:null});}catch(e){json(res,{data:null,error:{message:e.message,code:e.code}});}});await queue;return;
 }
 if(req.method!=='GET')return json(res,{},405);
 if(url.pathname==='/supabase-config.js'){
  const role=Number(url.searchParams.get('role')||0);
  res.writeHead(200,{'Content-Type':'text/javascript'});res.end(`window.MONC={requireSession:async()=>true,requireConsent:async()=>true,getSession:async()=>({user:{id:${JSON.stringify(user(role))}}}),getMyProfile:async()=>({name:${JSON.stringify(legacy&&role===3?'학생':names[role])},role:${JSON.stringify(legacy&&role!==0?'member':'admin')}}),sb:{rpc:async(name,args)=>{if(name!=='operations_api')return {data:null,error:null};return (await fetch('/__rpc',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({...args,role:${role}})})).json();}}};`);return;
 }
 const relative=decodeURIComponent(url.pathname).replace(/^\//,'')||'operations.html';
 if(!/^(monc-hub\.(js|css)|operations(?:-header|-nav|-utils|-slots|-team|-center|-calendar)?\.(html|js|css)|admin-ui\.(css|js)|nav\.(js|css)|tokens\.css|inapp\.js|images\/[\w/.-]+|fonts\/[\w/.-]+)$/.test(relative)||relative.includes('..'))return json(res,{},404);
 let content=await fs.readFile(path.join(root,relative));
 if(relative==='operations.html')content=content.toString().replace(/<script src="https:\/\/cdn[^>]+><\/script>/g,'').replace('src="supabase-config.js"',`src="supabase-config.js?role=${Number(url.searchParams.get('role')||0)}"`);
 if(legacy&&relative==='operations.html')content=content.replace('</main>','<p>로컬 합성 자료 · <a href="?role=0">원장</a> / <a href="?role=1">가람 선생님</a> / <a href="?role=2">다온 선생님</a> / <a href="?role=3">학생</a></p></main>');
 const ext=path.extname(relative),type={'.html':'text/html','.css':'text/css','.js':'text/javascript','.png':'image/png','.svg':'image/svg+xml','.woff2':'font/woff2','.ico':'image/x-icon'}[ext]||'application/octet-stream';
 res.writeHead(200,{'Content-Type':type+';charset=utf-8','Cache-Control':'no-store','Content-Security-Policy':"default-src 'self'; script-src 'self'; connect-src 'self'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com; img-src 'self' data:; object-src 'none'; frame-src 'none'"});res.end(content);
 }catch(e){json(res,{error:{message:e.message}},500);}
});
server.listen(port,'127.0.0.1',()=>console.log('합성 운영 프리뷰 http://127.0.0.1:'+port+'/operations.html'));
process.on('SIGINT',async()=>{server.close();await db.close();process.exit();});
