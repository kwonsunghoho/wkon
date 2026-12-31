// 회원번호로만 수업을 묶는다. 상담과 수업 원문은 해당 담당 화면에서 다시 권한을 확인한다.
const schoolDesk=(()=>{
 const $=id=>document.getElementById(id);
 const head=$('schoolHead'), status=$('schoolStatus'), sort=$('mrSort');
 const lessons=document.createElement('optgroup');
 lessons.label='수업';
 for(const [id,title] of Object.entries({priority:'피드백 우선',missing:'미제출 많은 순',rate:'제출률 낮은 순',activity:'최근 작성순',courseEnd:'수업 만료순'})){
  lessons.append(new Option(title,id));
 }
 const root=$('layout'), fold=$('stuFold'), info=$('schoolInfo');
 const choices=[...head.querySelectorAll('[data-school]')];
 const day=t=>new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Seoul'}).format(new Date(t));
 let tab='all', rows=new Map(), classless=new Map(), phase='idle', assignment=false, request=0, rights={};
 function configure(d){rights=d||{};}
 const bookApi=async(action,p)=>{
  const {data,error}=await sb().rpc('academy_api',{p_action:action,p});
  if(error)throw error;return data;
 };
 const archive=$('schoolBooks');
 if(archive)archive.onclick=()=>window.MONC_BOOK_ARCHIVE({api:bookApi});
 function reset(){
  tab='all';status.value='';fold.open=false;
  $('stuCompletionFilter').value='all';$('stuSearch').value='';
 }
 function summarize(s,today){
  const all=k=>s.classes.reduce((n,c)=>n+c[k],0),total=all('total'),sent=all('sent');
  const pending=s.classes.flatMap(c=>c.pending).sort((a,b)=>a.at.localeCompare(b.at));
  const end=s.classes.map(c=>c.ends).sort()[0];
  return {...s,total,sent,end,rate:total?Math.round(sent*100/total):null,
   pending:pending.length,first:pending[0]?.at||'~',missing:s.classes.reduce((n,c)=>n+c.missing.length,0),
   expiry:Date.parse(end)-Date.parse(today)<=14*86400000,last:s.classes.map(c=>c.last||'').sort().pop()};
 }
 async function load(){
  if(phase==='loading'||!rights.management||!(rights.teacher||rights.register)){return}
  const v=++request;phase='loading';
  try{
   const {data,error}=await sb().rpc('academy_api',{p_action:'student_center',p:{}});
   if(v!==request)return;
   if(error||!Array.isArray(data?.students)||!Array.isArray(data.unplaced)||data.students.some(s=>!s.member))throw Error();
   rows=new Map(data.students.map(s=>[s.member,summarize(s,data.today)]));
   // 수료자도 학생카드에서는 다음 반을 지정할 수 있다. 수료 등록·취소 직후에는 갱신된 카드 상태를 우선한다.
   classless=new Map(data.unplaced.map(s=>[s.member,false]));
   for(const s of data.reassignable||[])classless.set(s.member,true);
   assignment=data.register===true;
   phase='ready';
  }catch{
   if(v!==request)return;
   phase='error';rows.clear();classless.clear();assignment=false;
  }
  renderMemberList();
 }
 function invalidate(){
  request++;phase='idle';rows.clear();classless.clear();assignment=false;
 }
 function active(){return roster.scope==='students'}
 function pendingOnly(){return active()&&tab==='pending'}
 function isDone(m){return completion.card(stuNorm(m.phone),m.id).done??classless.get(m.id)??false}
 function needsClass(m){return classless.has(m.id)&&!isDone(m)}
 function classLabel(m){return isDone(m)?'8주 수료':'반 미배정'}
 function select(key){
  if(!choices.some(b=>b.dataset.school===key))return;
  tab=key;status.value='';selected.clear();
  $('stuSearch').value='';$('stuCompletionFilter').value='all';stuLimit=10;
  fold.open=pendingOnly();renderStudents();
 }
 function update(on,people,students,period,ended){
  root.classList.toggle('mr-school',on);
  root.classList.toggle('school-pending',on&&tab==='pending');
  document.body.classList.toggle('show-school',on);
  head.hidden=!on;
  if(archive)archive.hidden=!on||!myProfile?.is_owner;
  $('schoolShortcut').hidden=on||rights.management===true;
  if(document.querySelector('#panel-members.active'))window.StaffNav?.current('members');
  status.hidden=true;
  if(!on){lessons.remove();return;}
  if(phase==='idle')load();
  const ready=phase==='ready';
  const valid=people.filter(m=>students.has(m.id));
  const counts={all:valid.length,pending:_students?.filter(s=>s.status==='pending').length,
   unplaced:ready&&assignment?valid.filter(needsClass).length:null,
   ended:people.filter(m=>period(m)?.state==='ended').length,
   complete:completion.available()?valid.filter(isDone).length:null};
  choices.forEach(b=>{
   const k=b.dataset.school;
   b.setAttribute('aria-pressed',String(k===tab));
   b.disabled=k==='unplaced'&&(!ready||!assignment)||k==='complete'&&!completion.available()||k==='ended'&&!ended;
   b.querySelector('b').textContent=!_students||roster.studentError||b.disabled||counts[k]==null?'–':counts[k].toLocaleString('ko-KR');
  });
  info.textContent=phase==='error'?'수업 현황을 불러오지 못했습니다. 담당 권한을 확인하거나 다시 조회하세요.':
   !completion.available()?'수료 상태를 확인할 수 없습니다. 다시 조회해 주세요.':
   tab==='unplaced'?'수강 중이거나 개강 예정인 반이 없는 재학생입니다. 8주 수료자는 제외됩니다.':
   tab==='complete'?'정규반 8주 수료가 확인된 재학생입니다.':
   tab==='pending'?'재학생 신청을 확인하고 수강 종료일을 지정해 주세요.':'';
  status.hidden=!ready||tab!=='all';
  if(status.hidden){
   if(lessons.contains(sort.selectedOptions[0]))sort.value='expiry';
   lessons.remove();
  }else if(!lessons.isConnected)sort.append(lessons);
  $('schoolReload').disabled=phase==='loading';
  $('schoolReload').setAttribute('aria-busy',String(phase==='loading'));
  $('mrClassHead').textContent='수강 반 · 과제';
 }
 function filter(list){
  if(tab==='pending')return [];
  if(tab==='unplaced')return list.filter(needsClass);
  if(tab==='complete')return list.filter(isDone);
  if(tab!=='all'||!status.value)return list;
  return list.filter(m=>status.value==='assigned'?rows.has(m.id):!!rows.get(m.id)?.[status.value]);
 }
 function order(list){
  if(!active()||!sort.value||tab!=='all')return;
  const by={priority:(a,b)=>Number(!a.pending)-Number(!b.pending)||a.first.localeCompare(b.first)||b.missing-a.missing,missing:(a,b)=>b.missing-a.missing,
   rate:(a,b)=>(a.rate??101)-(b.rate??101),activity:(a,b)=>b.last.localeCompare(a.last),courseEnd:(a,b)=>a.end.localeCompare(b.end)};
  if(!Object.hasOwn(by,sort.value))return;
  list.sort((x,y)=>{
   const a=rows.get(x.id),b=rows.get(y.id);
   return a&&b?by[sort.value](a,b):Number(!a)-Number(!b);
  });
 }
 function search(m,q){return rows.get(m.id)?.classes.some(c=>c.title.toLowerCase().includes(q))}
 function label(m){
  const s=rows.get(m.id);
  if(!s)return phase==='idle'?'–':classless.has(m.id)?classLabel(m):phase==='ready'?'–':phase==='error'?'조회 실패':'조회 중';
  const extra=s.classes.length>1?' 외 '+(s.classes.length-1)+'개':'';
  return esc(s.classes[0].title)+extra+'<small>'+[s.rate!=null?'제출 '+s.rate+'%':'',s.pending?'피드백 '+s.pending:'',s.missing?'미제출 '+s.missing:'',s.last?'최근 '+day(s.last).slice(5):''].filter(Boolean).join(' · ')+'</small>';
 }
 const button=(key,title,i=0,j=0)=>'<button type="button" data-lesson="'+key+'" data-course="'+i+'" data-item="'+j+'">'+esc(title)+'</button>';
 function card(m){
  const box=$('schoolCard');
  if(!box)return;
  box.replaceChildren();box.onclick=null;
  if(!m||isArchived(m)||myProfile?.role!=='admin')return;
  if(phase==='idle')load();
  const s=rows.get(m.id),canAssign=assignment&&classless.has(m.id);
  const consult=rights.management&&(rights.intake??rights.register)&&rights.stage3!==false;
  const canRead=!!(window.MONC_LEGACY&&(myProfile.is_owner||s?.classes.some(c=>c.book)));
  if(!s&&!canAssign&&!consult&&!canRead&&phase!=='error')return;
  const lines=(s?.classes||[]).map((c,i)=>'<div class="school-course"><strong>'+esc(c.title)+'</strong><small>'+esc(c.starts)+' ~ '+esc(c.ends)+'</small>'+
    (c.total?'<p>제출 '+c.sent+' / '+c.total+'건 · 지각 '+c.late+'건 · 미제출 '+c.missing.length+'건</p>':'')+
    '<div>'+(c.book?button('book',canRead?'수업 기록·피드백':'승준로그북',i):'')+(c.archive?button('archive','승준 아카이브',i):'')+'</div>'+
    c.pending.map((t,j)=>button('work',day(t.at).slice(5)+' · '+t.title+' 피드백',i,j)).join('')+
    (c.missing.length?'<details><summary>미제출 과제 '+c.missing.length+'건</summary>'+c.missing.map(t=>'<p>'+day(t.due)+' · '+esc(t.title)+'</p>').join('')+'</details>':'')+'</div>').join('');
  box.innerHTML='<div class="school-card-top"><strong>'+(s?'수강 중·예정 '+s.classes.length+'개 반':canAssign?classLabel(m):'수업·상담')+'</strong>'+
   (canRead?button('drive','승준로그북'):'')+(canAssign?button('assign',isDone(m)?'새 반 배정':'반 배정'):'')+(consult?button('consult','상담·결제'):'')+'</div>'+lines+
   (phase==='error'?button('reload','수업 현황 다시 조회'):'');
  box.onclick=e=>{
   const b=e.target.closest('[data-lesson]');if(!b||!box.contains(b))return;
   const action=b.dataset.lesson,c=s?.classes[+b.dataset.course];
   if(action==='drive'){
    const review=myProfile?.is_owner?()=>window.MONC_BOOK_ARCHIVE({api:bookApi,member:m}):null;
    window.MONC_LEGACY({api:bookApi,context:{member:m.id},student:m.name,review});return;
   }
   if(action==='reload'){load();return}
   openTool(m,{action,enrollment:c?.id,task:c?.pending[+b.dataset.item]?.task},b.textContent);
  };
 }
 function openTool(m,context,title){
  const d=document.createElement('dialog');
  d.id='schoolTool';d.setAttribute('aria-label',title);
  d.innerHTML='<div><strong></strong><button type="button">학생카드로</button></div><iframe title="학생별 수업·상담"></iframe>';
  d.querySelector('strong').textContent=(m.name||'학생')+' · '+title;
  const frame=d.querySelector('iframe');
  // 개인 식별값은 주소·검색 기록에 남기지 않는다. 자식 문서가 새로 조회한 권한과 대상만 사용한다.
  frame.studentCard={...context,member:m.id};
  frame.src='academy-desk.html?card=1#'+(context.action==='consult'?'intake':'students');
  document.body.append(d);d.showModal();
  async function leave(){
   if(!d.open)return;
   if(await frame.contentWindow?.studentCanLeave?.()===false)return;
   d.close();d.remove();
   invalidate();
   if(context.action==='assign')loadStudents();
   else renderMemberList();
  }
  d.querySelector('button').onclick=leave;
  d.oncancel=e=>{e.preventDefault();leave()};
 }
 $('schoolShortcut').onclick=e=>{
  if(e.ctrlKey||e.metaKey||e.shiftKey||e.altKey)return;
  e.preventDefault();roster.jump('enrolled');rememberAdminView();
 };
 $('schoolReload').onclick=async()=>{invalidate();await loadStudents()};
 status.onchange=()=>{selected.clear();mReset()};
 return {configure,select,update,filter,order,card,search,label,reset,pendingOnly,invalidate,
  get tab(){return tab},get assigned(){return status.value==='assigned'},has:id=>rows.has(id)};
})();
