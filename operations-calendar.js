// 학원 첫 화면. 기존 일정·휴무·면접·업무 조회 결과를 한 날짜 기준으로 묶는다.
window.MONC_CALENDAR=function({S,U,$,E,name,dateLabel,refresh,show,close,editEvent,editWork,team,openInbox,errorText,message}){
 const host=$('#calHome'),q=s=>host.querySelector(s);
 const paths=['M3 5H21V21H3ZM3 10H21M8 3V7M16 3V7M7 14H9M14 14H16M7 17H9','M3 5Q8 3 12 6Q16 3 21 5V20Q16 18 12 21Q8 18 3 20ZM12 6V21','M8 5H4V21H20V5H16M8 3H16V7H8ZM8 14L11 17L16 11','M3 4H21V18H10L5 22V18H3ZM7 9H17M7 13H13','M3 3H10V10H3ZM14 3H21V10H14ZM14 14H21V21H14ZM3 14H10V21H3Z','M9 6L15 12L9 18','M15 6L9 12L15 18','M6 6L18 18M18 6L6 18'];
 const icon=i=>'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="'+paths[i]+'"/></svg>';

 const kinds=['수업','상담','업무','휴무'],shifts={off:'휴무',field:'외근',trip:'출장',early:'탄력근무'};
 let week=false,personal=false,items=[],byDate,deadlines,alerts=[];
 const fmt=t=>t?.slice(0,5)||'';
 const mins=t=>Number(t.slice(0,2))*60+Number(t.slice(3,5));
 const weekday='일월화수목금토';
 const allowedClass=()=>S.teacher||S.plan_class||S.register;
 // 시간표에 복사하지 않고 현재 담당자의 남은 업무를 마감일별로 묶는다.
 const dueTime=w=>fmt(w.due_time)||'23:59';
 function myDeadlines(list){
  return list.filter(w=>w.assignee_id===S.me&&w.type==='task'&&w.due_date&&!w.archived_at&&w.status!=='done')
   .sort((a,b)=>dueTime(a).localeCompare(dueTime(b))||a.title.localeCompare(b.title,'ko')||a.id.localeCompare(b.id));
 }
 function syncDeadlines(list){
  const signature=rows=>JSON.stringify(myDeadlines(rows).map(w=>[w.id,w.due_date,w.due_time,w.title]));
  const changed=signature(list)!==signature(S.items);
  S.items=list;
  if(!changed)return;
  const focus=host.contains(document.activeElement)?document.activeElement.dataset:null;
  paint();
  if(focus){
   const attr=['cal','calDate','work','event','cover'].find(key=>focus[key]);
   if(attr)Array.from(host.querySelectorAll('button')).find(el=>el.dataset[attr]===focus[attr])?.focus({preventScroll:true});
  }
 }
 function collect(){
  items=[];byDate=new Map();deadlines=new Map();
  for(const w of myDeadlines(S.items)){
   if(!deadlines.has(w.due_date))deadlines.set(w.due_date,[]);
   deadlines.get(w.due_date).push(w);
  }
  const add=x=>{
   if(personal&&!x.mine)return;
   x.index=items.length;items.push(x);
   if(!byDate.has(x.day))byDate.set(x.day,[]);
   byDate.get(x.day).push(x);
  };
  for(const e of S.events){
   if(e.archived_at)continue;
   const people=e.staff_ids||[];
   const k=e.category==='수업'?0:e.category==='상담'?1:2;
   add({event:e,k,title:e.title,day:e.date,start:fmt(e.start_time),end:fmt(e.end_time),people,
    owner:people.map(name).join(' · ')||e.legacy_staff||'공용',mine:people.includes(S.me)||(!people.length&&!e.legacy_staff)});
  }
  for(const r of S.team?.days||[]){
   const early=r.kind==='early';
   add({shift:r,k:3,title:shifts[r.kind]||'외부 일정',day:r.day,start:early?fmt(r.shift_from):'',end:early?fmt(r.shift_to):'',
    owner:name(r.owner_id),mine:r.owner_id===S.me});
  }
  for(const m of S.meetings||[])add({meeting:m,k:2,day:m.date,start:fmt(m.clock),end:'',title:m.airline+' · '+m.stage,owner:m.name,mine:m.mine});
  for(const rows of byDate.values())rows.sort((a,b)=>(a.start||'').localeCompare(b.start||''));
 }
 // 한 사람에게 실제로 시간이 겹치는 경우만 표시한다. 종료 미입력 수업은 기존 빈자리 계산과 같은 120분이다.
 function conflicts(rows){
  const timed=rows.filter(x=>x.people?.length&&x.start&&(x.end||x.k===0));
  const end=x=>x.end?mins(x.end):mins(x.start)+120;
  const result=[];
  timed.forEach((x,i)=>{
   for(const y of timed.slice(i+1)){
    const duration=Math.min(end(x),end(y))-mins(y.start);
    if(duration<=0)continue;
    for(const id of x.people)if(y.people.includes(id))result.push({id,x,y,duration});
   }
  });
  return result;
 }
 function eventLine(x){
  const attr=x.event?'data-event="'+E(x.event.id)+'"':x.shift?'data-cover="'+E(x.shift.id)+'"':'data-cal="meet'+x.index+'"';
  const label=x.meeting?'면접':x.shift?'공유':kinds[x.k];
  return '<button type="button" class="entry k'+x.k+'" '+attr+'><span class="time">'+E(x.start||(x.meeting?'미정':'종일'))+
   '<small>'+E(x.end)+'</small></span><span><strong>'+E(x.title)+'</strong><small>'+label+' · '+E(x.owner)+'</small></span>'+icon(5)+'</button>';
 }
 function details(){
  const rows=byDate.get(S.date)||[],rest=U.restDay(S.date);
  alerts=conflicts(rows);
  const hit=alerts[0];
  const tasks=deadlines.get(S.date)||[];
  const summary=tasks.length?((rows.length?'일정 '+rows.length+'건 · ':'')+'<b class="due-count">마감 '+tasks.length+'건</b>'):(personal?'내 일정':'팀 전체')+' '+rows.length+'건';
  return '<div class="flex"><h2>'+E(dateLabel(S.date))+'</h2><div class="smallrow"><span class="muted">'+summary+
   '</span><button class="new" data-cal="add">＋ 등록</button></div></div>'+
   (tasks.length?'<section class="todo k2" aria-label="내 업무 마감">'+tasks.map(w=>
    '<button type="button" class="due-row" data-work="'+E(w.id)+'"><span>'+E(dueTime(w))+' 마감</span><strong>'+E(w.title)+'</strong>'+icon(5)+'</button>'
   ).join('')+'</section>':'')+
   (rest?'<p class="holiday">'+E(rest)+'</p>':'')+
   (hit?'<button class="flag" data-cal="conflict">'+E(name(hit.id))+' · '+E(kinds[hit.x.k])+' 및 '+E(kinds[hit.y.k])+' '+hit.duration+'분 겹침'+
    (alerts.length>1?' 외 '+(alerts.length-1)+'건':'')+'　›</button>':'')+
   (rows.map(eventLine).join('')||(tasks.length?'':'<p class="none">등록된 일정이 없어요.</p>'));
 }
 function dueMark(tasks){
  if(!tasks.length)return '';
  const text=tasks.length===1?tasks[0].title:tasks.length+'건';
  const tip=tasks.map(w=>dueTime(w)+' 마감 · '+w.title).join('\n');
  return '<span class="due-mark k2" title="'+E(tip)+'"><b>마감</b><span>'+E(text)+'</span>'+
   (tasks.length>1?'<b class="due-total">'+(tasks.length>99?'99+':tasks.length+'건')+'</b>':'')+'</span>';
 }
 function cells(d){
  const m=d.getMonth(),y=d.getFullYear(),start=new Date(y,m,1);
  const first=week?U.shift(S.date,-d.getDay()):U.shift(U.ymd(start),-start.getDay());
  const count=week?7:Math.ceil((new Date(y,m+1,0).getDate()+start.getDay())/7)*7;
  const today=U.today();
  return [...weekday].map((w,i)=>'<div class="wd '+(i<2?'off':'')+'">'+w+'</div>').join('')+
   Array.from({length:count},(_,j)=>{
    const day=U.shift(first,j),t=U.parseYmd(day),rows=byDate.get(day)||[],tasks=deadlines.get(day)||[];
    const max=(week?6:2)-(tasks.length?1:0);
    const rest=U.restDay(day)==='정기 휴무'?'':U.restDay(day);
    const styles=[t.getDay()<2?'off':'',day===S.date?'sel':'',day===today?'now':'',t.getMonth()!==m?'out':''].join(' ');
    const dots=[...new Set(rows.map(x=>x.k))];
    return '<button aria-pressed="'+(day===S.date)+'" aria-label="'+E(dateLabel(day))+' 일정 '+rows.length+'건'+(tasks.length?', 내 업무 마감 '+tasks.length+'건':'')+'" class="day '+styles+'" data-cal-date="'+day+'">'+
     '<span class="num">'+t.getDate()+'</span>'+(conflicts(rows).length?'<span class="warn">겹침</span>':'')+
     dueMark(tasks)+'<span class="marks">'+(rest?'<span class="chip k3">'+E(rest)+'</span>':'')+
     rows.slice(0,max).map(x=>'<span class="chip k'+x.k+'" title="'+E(x.title)+'">'+E(x.title)+'</span>').join('')+
     (rows.length>max?'<span class="more">+'+(rows.length-max)+'건</span>':'')+'</span>'+
     '<span class="dots">'+dots.map(k=>'<i class="k'+k+'"></i>').join('')+'</span></button>';
   }).join('');
 }
 function paint(){
  collect();
  const d=U.parseYmd(S.date),unread=(S.alerts||[]).filter(a=>!a.read_at).length;
  const menu=[['일정','home',true],['수업','classes',allowedClass()],['업무','jobs',S.work],['상담','intake',S.intake],['전체','all',true]];
  host.innerHTML='<header><div><a class="logo" href="index.html" aria-label="몬크 홈"><img src="images/MONC_Logo_Full_Package/assets/web/monc-logo-transparent-640.webp" alt="MONC"></a><nav aria-label="학원 운영">'+
   menu.map(([label,key,show],i)=>show?'<button data-cal="'+key+'" '+(!i?'class="on" aria-current="page"':'')+'>'+icon(i)+label+'</button>':'').join('')+
   '</nav><div class="role flex">'+(S.work?'<button data-cal="bell" aria-label="업무 알림 '+unread+'건">알림'+(unread?' <b>'+unread+'</b>':'')+'</button>':'')+
   '<a href="mypage.html">'+E(name(S.me))+' ›</a></div></div></header>'+
   '<div class="cal-wrap"><section class="tools"><div class="row"><h1>'+d.getFullYear()+'년 '+(d.getMonth()+1)+'월</h1>'+
   '<button class="ar" data-cal="prev" aria-label="이전 기간">'+icon(6)+'</button><button class="ar" data-cal="next" aria-label="다음 기간">'+icon(5)+'</button>'+
   '<button class="outline today" data-cal="today">오늘</button></div><div class="mode">'+
   ['팀 전체','내 일정'].map((t,i)=>'<button data-cal="'+(i?'self':'team')+'" class="'+(!!i===personal?'on':'')+'" aria-pressed="'+(!!i===personal)+'">'+t+'</button>').join('')+
   '</div></section><div class="layout"><section class="box"><div class="strip">'+
   kinds.map((t,i)=>'<span><i class="k'+i+'"></i>'+t+'</span>').join('')+
   '<button data-cal="week">'+(week?'월간 보기':'주간 보기')+'</button></div><div class="grid'+(week?' week':'')+'">'+cells(d)+'</div></section>'+
   '<aside aria-live="polite" class="box panel">'+details()+'</aside></div></div>';
 }
 function link(label,href){
  return '<a class="cal-link" href="'+E(href)+'">'+E(label)+icon(5)+'</a>';
 }
 function all(){
  const sections=[
   ['학원 운영',[
    ['직원별 주간표 · 빈자리 · 일정 편집','#schedule'],['오늘 업무 · 검수 · 미제출','#today'],
    ...(allowedClass()?[['수업 · 반 관리','academy-desk.html#term']]:[]),
    ...(S.work?[['업무 · 공지','#work'],[S.sales_all?'매출 관리':'내 실적','#sales']]:[]),
    ...(S.intake?[['상담 · 등록','academy-desk.html#intake']]:[]),
    ...(S.content?[['홈페이지 편집','#content']]:[])
   ]],
   ['관리자',[
    ...(S.management?[['운영 홈','admin.html?tab=today'],['신청 · 결제','admin.html?tab=apps'],['회원 관리','admin.html?tab=members'],['원더몬크','admin.html?tab=wonder'],['커뮤니티','admin.html?tab=community'],['관리자 전체 메뉴','admin.html?tab=menu']]:[]),
    ...(S.staff_admin===true&&S.staff_profiles===true?[['직원 권한','#staff']]:[])
   ]]
  ];
  show('전체 메뉴','<input type="search" id="calSearch" placeholder="메뉴 찾기" aria-label="메뉴 찾기"><div id="calResults"></div>');
  const norm=s=>s.replace(/[ ·]/g,'');
  const filter=()=>$('#calResults').innerHTML=sections.map(([title,list])=>{
   const links=list.filter(([label])=>norm(label).includes(norm($('#calSearch').value)));
   return links.length?'<h3>'+title+'</h3>'+links.map(([label,href])=>link(label,href)).join(''):'';
  }).join('')||'일치하는 메뉴가 없습니다.';
  $('#calSearch').oninput=filter;filter();
 }
 function add(){
  const action=(title,k)=>'<button class="cal-link" data-add="'+k+'">'+title+icon(5)+'</button>';
  show(dateLabel(S.date)+' 등록','<div class="cal-add">'+(S.plan_class?link('수업 · 새 반 편성','academy-desk.html?new=1&date='+S.date+'#term'):'')+
    action('일정 등록','event')+(S.intake?action('상담 일정','consult'):'')+
    (S.work?action('업무 등록','work'):'')+action('휴무 · 외근 공유','off')+'</div>');
  for(const b of document.querySelectorAll('.cal-add [data-add]'))b.onclick=()=>{
   const k=b.dataset.add;
   if(k==='off')team.share();
   else if(k==='work')editWork();
   else editEvent(null,k==='consult'?'상담':'기타').catch(e=>message(errorText(e),true));
  };
 }
 // 메뉴 링크 이동 전 현재 대화상자의 이력 한 칸을 정리한다.
 $('#opsDialog').addEventListener('click',async e=>{
  const a=e.target.closest('a[href]');
  if(!a||S.tab!=='calendar'||e.ctrlKey||e.metaKey||e.shiftKey||a.target||e.defaultPrevented)return;
  e.preventDefault();const target=a.href;await close();location.href=target;
 });
 function chooseDate(day,force=false){
  const load=day.slice(0,7)!==S.date.slice(0,7);
  S.date=day;
  history.replaceState({...history.state,calendarDate:day},'');
  if(load||force||S.loading)refresh();else paint();
 }
 host.addEventListener('click',e=>{
  const b=e.target.closest('button');if(!b||S.tab!=='calendar')return;
  if(b.dataset.calDate){chooseDate(b.dataset.calDate);return;}
  const k=b.dataset.cal;
  if(!k)return;
  switch(k){
   case 'home':case 'today':chooseDate(U.today(),true);break;
   case 'classes':location.href='academy-desk.html#term';break;
   case 'jobs':location.hash='work';break;
   case 'intake':location.href='academy-desk.html#intake';break;
   case 'bell':openInbox().catch(e=>message(errorText(e),true));break;
   case 'add':add();break;
   case 'all':all();break;
   case 'week':week=!week;paint();break;
   case 'team':case 'self':personal=k==='self';paint();break;
   case 'prev':case 'next':{
    const d=U.parseYmd(S.date),n=k==='next'?1:-1;
    chooseDate(week?U.shift(S.date,n*7):U.ymd(new Date(d.getFullYear(),d.getMonth()+n,1)));break;
   }
   case 'conflict':
    show('시간이 겹치는 일정',alerts.map(({x,y,id,duration})=>'<section class="cal-conflict"><h3>'+E(name(id))+' · '+duration+'분</h3>'+eventLine(x)+eventLine(y)+'</section>').join(''));break;
   default:
    if(k.startsWith('meet')){
     const m=items[Number(k.slice(4))]?.meeting;
     if(m)show('면접 일정','<p>'+E([m.name,m.airline,m.stage].join(' · '))+'</p><p>'+E([m.day,m.clock,m.place,m.team].filter(Boolean).join(' · '))+'</p>');
    }
  }
 });
 function updateBell(n){
  const bell=q('[data-cal="bell"]');
  if(!bell)return;
  bell.setAttribute('aria-label','업무 알림 '+n+'건');
  bell.innerHTML='알림'+(n?' <b>'+n+'</b>':'');
 }
 return {paint,updateBell,syncDeadlines};
};
