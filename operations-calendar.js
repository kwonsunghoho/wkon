// 학원 첫 화면. 기존 일정·휴무·면접·업무 조회 결과를 한 날짜 기준으로 묶는다.
window.MONC_CALENDAR=function({S,U,$,E,name,dateLabel,refresh,rememberSchedule,show,close,editEvent,editWork,team,errorText,message}){
 const host=$('#calHome');
 const paths=['M9 6L15 12L9 18','M15 6L9 12L15 18'];
 const icon=i=>'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="'+paths[i]+'"/></svg>';

 const kinds=['수업','상담','업무','직원 일정'],shifts={off:'휴무',field:'외근',trip:'출장',early:'탄력근무'};
 let personal=false,items=[],byDate,deadlines,alerts=[];
 const fmt=t=>t?.slice(0,5)||'';
 const mins=t=>Number(t.slice(0,2))*60+Number(t.slice(3,5));
 const weekday='일월화수목금토';
 // 시간표에 복사하지 않고 현재 담당자의 남은 업무를 마감일별로 묶는다.
 const dueTime=w=>fmt(w.due_time)||'23:59';
 function myDeadlines(list){
  return list.filter(w=>w.assignee_id===S.me&&w.type==='task'&&w.due_date&&!w.archived_at&&w.status!=='done')
   .sort((a,b)=>dueTime(a).localeCompare(dueTime(b))||a.title.localeCompare(b.title,'ko')||a.id.localeCompare(b.id));
 }
 function syncDeadlines(list,eventsChanged=false){
  const signature=rows=>JSON.stringify(myDeadlines(rows).map(w=>[w.id,w.due_date,w.due_time,w.title]));
  const changed=signature(list)!==signature(S.items);
  S.items=list;
  if(!changed&&!eventsChanged)return;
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
   const owner=name(r.owner_id),status=shifts[r.kind]||'개인 일정';
   add({shift:r,k:3,title:owner+' '+status,day:r.day,start:early?fmt(r.shift_from):'',end:early?fmt(r.shift_to):'',
    owner,status,mine:r.owner_id===S.me});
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
  const label=x.shift?'직원 일정':(x.meeting?'면접':kinds[x.k])+' · '+E(x.owner);
  return '<button type="button" class="entry k'+x.k+'" '+attr+'><span class="time">'+E(x.start||(x.meeting?'미정':'종일'))+
   '<small>'+E(x.end)+'</small></span><span><strong>'+E(x.title)+'</strong><small>'+label+'</small>'+(x.shift?.reason?'<small class="shared-reason">'+E(x.shift.reason)+'</small>':'')+'</span>'+icon(0)+'</button>';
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
    '<button type="button" class="due-row" data-work="'+E(w.id)+'"><span>'+E(dueTime(w))+' 마감</span><strong>'+E(w.title)+'</strong>'+icon(0)+'</button>'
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
  const week=S.calendarWeek,m=d.getMonth(),y=d.getFullYear(),start=new Date(y,m,1);
  const first=week?U.shift(S.date,-d.getDay()):U.shift(U.ymd(start),-start.getDay());
  const count=week?7:Math.ceil((new Date(y,m+1,0).getDate()+start.getDay())/7)*7;
  const today=U.today();
  return [...weekday].map((w,i)=>'<div class="wd '+(i<2?'off':'')+'">'+w+'</div>').join('')+
   Array.from({length:count},(_,j)=>{
    const day=U.shift(first,j),t=U.parseYmd(day),rows=byDate.get(day)||[],tasks=deadlines.get(day)||[];
    // 직원 이름은 일정 건수에 밀리거나 모바일에서 점으로 바뀌지 않게 한다.
    const people=rows.filter(x=>x.shift),events=rows.filter(x=>!x.shift);
    const max=Math.max(1,(week?6:2)-(tasks.length?1:0)-people.length);
    const rest=U.restDay(day)==='정기 휴무'?'':U.restDay(day);
    const styles=[t.getDay()<2?'off':'',day===S.date?'sel':'',day===today?'now':'',t.getMonth()!==m?'out':''].join(' ');
    const dots=[...new Set(events.map(x=>x.k))];
    return '<button aria-pressed="'+(day===S.date)+'" aria-label="'+E(dateLabel(day))+' 일정 '+rows.length+'건'+(tasks.length?', 내 업무 마감 '+tasks.length+'건':'')+people.map(x=>', '+E(x.title)).join('')+'" class="day '+styles+'" data-cal-date="'+day+'">'+
     '<span class="num">'+t.getDate()+'</span>'+(conflicts(rows).length?'<span class="warn">겹침</span>':'')+
     people.map(x=>'<span class="staff-mark k3"><b>'+E(x.owner)+'</b> <span>'+E(x.status)+'</span></span>').join('')+
     dueMark(tasks)+'<span class="marks">'+(rest?'<span class="chip k3">'+E(rest)+'</span>':'')+
     events.slice(0,max).map(x=>'<span class="chip k'+x.k+'" title="'+E(x.title)+'">'+E(x.event?.shortTitle||x.title)+'</span>').join('')+
     (events.length>max?'<span class="more">+'+(events.length-max)+'건</span>':'')+'</span>'+
     '<span class="dots">'+dots.map(k=>'<i class="k'+k+'"></i>').join('')+'</span></button>';
   }).join('');
 }
 function interviews(){
  if(S.calendarWeek)return '';
  const list=items.filter(x=>x.meeting&&x.day.startsWith(S.date.slice(0,7)));
  if(!list.length)return '';
  return '<details class="month-meetings"><summary>이달의 면접 일정 · '+list.length+'건</summary>'+
   list.map(x=>'<button data-cal-date="'+x.day+'"><strong>'+E(dateLabel(x.day))+' '+E(x.start||'시간 미정')+'</strong> '+
    E([x.meeting.mine?'내 담당':'',x.owner,x.title,x.meeting.place,x.meeting.team].filter(Boolean).join(' · '))+'</button>').join('')+'</details>';
 }
 function paint(){
  collect();
  const d=U.parseYmd(S.date);
  host.innerHTML=
   '<div class="cal-wrap"><section class="tools"><div class="row"><h1>'+d.getFullYear()+'년 '+(d.getMonth()+1)+'월</h1>'+
   '<button class="ar" data-cal="prev" aria-label="이전 기간">'+icon(1)+'</button><button class="ar" data-cal="next" aria-label="다음 기간">'+icon(0)+'</button>'+
   '<button class="outline today" data-cal="today">오늘</button></div><div class="mode">'+
   ['팀 전체','내 일정'].map((t,i)=>'<button data-cal="'+(i?'self':'team')+'" class="'+(!!i===personal?'on':'')+'" aria-pressed="'+(!!i===personal)+'">'+t+'</button>').join('')+
   '</div></section><div class="layout"><section class="box"><div class="strip">'+
   kinds.map((t,i)=>'<span><i class="k'+i+'"></i>'+t+'</span>').join('')+
   '</div><div class="grid'+(S.calendarWeek?' week':'')+'">'+cells(d)+'</div></section>'+
   '<aside aria-live="polite" class="box panel">'+details()+'</aside></div>'+interviews()+'</div>';
 }
 function link(label,href){
  return '<a class="cal-link" href="'+E(href)+'">'+E(label)+icon(0)+'</a>';
 }
 function add(){
  const action=(title,k)=>'<button class="cal-link" data-add="'+k+'">'+title+icon(0)+'</button>';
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
 // 메뉴 링크로 나가기 전에 등록 단계의 이력을 정리한다.
 $('#opsDialog').addEventListener('click',async e=>{
  const a=e.target.closest('a[href]');
  if(!a||!['calendar','schedule'].includes(S.tab)||e.ctrlKey||e.metaKey||e.shiftKey||a.target||e.defaultPrevented)return;
  e.preventDefault();const target=a.href;await close();location.href=target;
 });
 function chooseDate(day,force=false){
  const load=day.slice(0,7)!==S.date.slice(0,7);
  S.date=day;
  const plan=document.querySelector('#scheduleViews .school-jump');
  if(plan)plan.href='academy-desk.html?new=1&date='+day+'#term';
  rememberSchedule();
  if(load||force||S.loading)refresh();else paint();
 }
 host.addEventListener('click',e=>{
  const b=e.target.closest('button');if(!b||S.tab!=='calendar')return;
  if(b.dataset.calDate){chooseDate(b.dataset.calDate);return;}
  const k=b.dataset.cal;
  if(!k)return;
  switch(k){
   case 'today':chooseDate(U.today(),true);break;
   case 'add':add();break;
   case 'team':case 'self':personal=k==='self';paint();break;
   case 'prev':case 'next':{
    const d=U.parseYmd(S.date),n=k==='next'?1:-1;
    chooseDate(S.calendarWeek?U.shift(S.date,n*7):U.ymd(new Date(d.getFullYear(),d.getMonth()+n,1)));break;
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
  const bell=$('#staffNav [data-cal="bell"]');
  if(!bell)return;
  bell.setAttribute('aria-label','업무 알림 '+n+'건');
  bell.innerHTML='알림'+(n?' <b>'+n+'</b>':'');
 }
 return {paint,updateBell,syncDeadlines};
};
