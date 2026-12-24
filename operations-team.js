// 공유 일정과 인계. 서버가 허용한 업무 요약만 사용한다.
globalThis.MONC_TEAM=function({S,U,$,E,name,stamp,dateLabel,api,write,show,run,close,refresh,message,button,select,empty,eventCard}){
 const labels={off:'개인 휴무',field:'외근',trip:'출장',early:'탄력근무'};
 const kindLabel={task:'업무',review:'검수',event:'일정'};
 const datePart=t=>new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Seoul'}).format(new Date(t));
 const dayGap=d=>Math.round((Date.parse(d)-Date.parse(S.team.today))/86400000);
 const forDay=d=>S.team.days.filter(x=>x.day===d);
 const workDate=j=>datePart(j.due);
 const brief=t=>t?.slice(0,5)||'시간 미정';
 const duration=e=>brief(e.start_time)+(e.end_time?'–'+brief(e.end_time):'');
 const parts=(who,day,team=S.team,events=team.upcoming)=>{
  const jobs=team.jobs.filter(j=>j.staff_id===who&&(!day||workDate(j)===day||j.late&&day===team.today));
  return [...events.filter(e=>!e.archived_at&&e.staff_ids.includes(who)&&(!day||e.date===day)).map(e=>({...e,kind:'event'})),...jobs];
 };
 const allowed=source=>S.work&&(S.admin||S.me===source)&&S.staff.some(s=>s.id!==source&&s.assignable&&s.work&&s.schedule&&s.active);
 function headsUp(){
  if(!S.schedule)return '';
  const near=S.team.days.filter(r=>r.kind!=='early'&&dayGap(r.day)>=0&&dayGap(r.day)<=7&&
    (r.kind==='off'||parts(r.owner_id,r.day).length||S.tab==='today'));
  if(!near.length)return '';
  return `<aside class="tm-near" aria-label="7일 이내 휴무와 외부 일정">${near.map(r=>{
   const list=parts(r.owner_id,r.day),cnt=list.length;
   const names=list.map(x=>x.category||kindLabel[x.kind]);
   const desc=[...new Set(names)].map(k=>k+' '+names.filter(x=>x===k).length).join(' · ');
   return `<button type="button" data-cover="${r.id}"><span class="tm-dd">${dayGap(r.day)?'D−'+dayGap(r.day):'오늘'}</span>
    <span><strong>${E(name(r.owner_id))} ${labels[r.kind]}</strong><small>${E(r.day.slice(5).replace('-','/'))}${cnt?' · '+E(desc):' · 겹치는 일정 없음'}</small></span>
    <b>${cnt&&allowed(r.owner_id)?'인계하기':'상세'} <span aria-hidden="true">›</span></b></button>`;
  }).join('')}</aside>`;
 }
 function weekDates(events){
  const start=U.shift(S.date,-((U.parseYmd(S.date).getDay()+5)%7));
  return Array.from({length:7},(_,i)=>U.shift(start,i)).filter((d,i)=>i<5||d===S.date||forDay(d).length||events.some(e=>e.date===d));
 }
 function tools(events){
  const month=U.parseYmd(S.date);
  const first=U.shift(S.date,-((month.getDay()+5)%7));
  const last=S.view==='week'&&!S.bulk?weekDates(events).at(-1):U.shift(first,6);
  const md=d=>Number(d.slice(5,7))+'월 '+Number(d.slice(-2))+'일';
  const label=S.view==='week'?md(first)+' – '+(first.slice(0,7)===last.slice(0,7)?Number(last.slice(-2))+'일':md(last)):S.view==='day'?dateLabel(S.date):month.getFullYear()+'년 '+(month.getMonth()+1)+'월';
  return `<details class="wk-actions"><summary>일정 관리</summary><div class="tm-links">${S.plan_class?'<a class="school-jump" href="academy-desk.html?new=1#term">＋ 새 반 편성</a>':''}${button('내 일정 공유','id="tmShare" class="primary"')}${button('일정 등록','id="opAddEvent"')}
   ${S.work?button('업무 인계','id="tmTransfer"'):''}</div></details>
   <div class="tm-toolbar"><div class="tm-month">${button('‹','id="opPrev" aria-label="이전 기간"')}<strong>${E(label)}</strong>${button('›','id="opNext" aria-label="다음 기간"')}${button('오늘','id="opToday"')}</div>
   <div class="tm-views">${[['week','주간'],['month','월간'],['day','하루'],['slots','빈자리']].map(([key,label])=>button(label,`data-unit="${key}" aria-pressed="${S.view===key}"`)).join('')}
   ${button(S.person||S.category!=='전체'||S.archived?'필터 •':'필터',`id="tmFilter" aria-expanded="${!!S.eventFilter}"`)}</div></div>
   <div class="ops-filter" ${S.eventFilter?'':'hidden'}>${S.view==='week'?`<label>직원<select id="tmWho">${optionsForTeam(S.staff.filter(p=>p.active&&p.schedule&&p.id))}</select></label>`:''}<label>기준 날짜<input id="opDate" type="date" value="${S.date}" required></label>
   ${select('분류','opCategory',['전체',...U.categories].map(x=>[x,x]),S.category)}
   <label class="ops-checkrow"><input id="opArchived" type="checkbox" ${S.archived?'checked':''}>보관 일정 포함</label></div>`;
 }
 function dayList(d,events){
  const rows=events.filter(e=>e.date===d),personal=forDay(d),closed=U.restDay(d);
  return `<section class="tm-agenda"><h3>${E(dateLabel(d))}${closed?' · '+E(closed):''}</h3>
   ${personal.map(x=>`<button data-cover="${x.id}" class="tm-person"><strong>${E(name(x.owner_id))}</strong> ${labels[x.kind]}${x.kind==='early'?' · '+E(x.shift_from.slice(0,5))+'–'+E(x.shift_to.slice(0,5)):''} <span>›</span></button>`).join('')}
   ${rows.length?`<ul class="ops-list">${rows.map(e=>eventCard(e,!!S.bulk)).join('')}</ul>`:personal.length?'':empty('공유한 일정이 없습니다.')}
   </section>`;
 }
 // 팀을 행으로, 날짜를 열로 둔다. 비근무일도 일정이 있거나 선택한 날이면 유지한다.
 function week(events){
  const days=weekDates(events);
  const people=S.staff.filter(p=>p.active&&p.schedule);
  if(!people.some(p=>p.id===S.person))S.person='';
  const ids=new Set(people.map(p=>p.id));
  const owners=e=>(e.staff_ids||[]).filter(id=>ids.has(id));
  const rows=events.filter(e=>days.includes(e.date)&&(!S.person||owners(e).includes(S.person)))
   .sort((a,b)=>(a.start_time||a.clock||'99').localeCompare(b.start_time||b.clock||'99'));
  const roster=people.filter(x=>!S.person||x.id===S.person);
  if(rows.some(e=>!owners(e).length))roster.push({name:'공용',id:''});
  const mine=(x,p)=>p.id?owners(x).includes(p.id):!owners(x).length;
  const personal=(d,p)=>forDay(d).filter(x=>x.owner_id===p.id);
  const heading=d=>'<span>'+Number(d.slice(-2))+'</span> '+('일월화수목금토'[U.parseYmd(d).getDay()]);
  function item(x){
   const title=x.interview?[x.name,x.airline,x.stage].filter(Boolean).join(' · '):x.title;
   const cat=x.interview?'면접':x.category;
   const clock=x.interview?x.clock||'미정':x.start_time?brief(x.start_time):'미정';
   const attr=x.interview?'data-jump="'+x.date+'"':'data-event="'+x.id+'"';
   return `<button ${attr} class="wk-event" data-kind="${E(cat)}" title="${E([cat,duration(x),title].join(' · '))}"><span><time>${E(clock)}</time> ${E(cat)}${x.archived_at?' · 보관':''}</span><strong>${E(title)}</strong></button>`;
  }
  function cell(p,d){
   const ev=rows.filter(e=>e.date===d&&mine(e,p));
   const shifts=personal(d,p).map(x=>`<button class="wk-status" data-shift="${x.kind}" data-cover="${x.id}">${labels[x.kind]}${x.kind==='early'?' '+E(brief(x.shift_from)):''}</button>`).join('');
   const more=ev.length>3?`<button class="wk-more" data-jump="${d}">+${ev.length-2}건 더 보기</button>`:'';
   const body=shifts+ev.slice(0,more?2:3).map(item).join('')+more;
   return '<td class="'+(d===S.team.today?'wk-now':'')+'">'+(body||'<span class="wk-nil">–</span>')+'</td>';
  }
  const grid=`<table class="wk-board" aria-label="직원별 주간 일정"><thead><tr><th scope="col">담당자</th>${days.map(d=>`<th scope="col" class="${d===S.team.today?'wk-now':''}"><button data-jump="${d}">${heading(d)}${d===S.team.today?'<em>오늘</em>':''}<small>${E(U.restDay(d)||'')}</small></button></th>`).join('')}</tr></thead><tbody>
    ${roster.map(p=>`<tr><th scope="row">${E(p.name)}<small>${rows.filter(x=>mine(x,p)).length}건</small></th>${days.map(d=>cell(p,d)).join('')}</tr>`).join('')}
    </tbody></table>`;
  const mobile=`<div class="wk-small"><div class="wk-dates">${days.map(d=>`<button data-day="${d}" aria-pressed="${S.date===d}" aria-label="${E(dateLabel(d))}">${heading(d)}<small>${rows.filter(x=>x.date===d).length}건</small></button>`).join('')}</div>
    <section class="tm-agenda"><h3>${E(dateLabel(S.date))} ${E(U.restDay(S.date)||'')}</h3>${roster.map(p=>{
     const list=rows.filter(x=>x.date===S.date&&mine(x,p));
     const shifts=personal(S.date,p);
     return '<div class="wk-person"><h4>'+E(p.name)+'</h4><div>'+shifts.map(x=>`<button class="wk-status" data-cover="${x.id}">${labels[x.kind]}${x.kind==='early'?' '+E(brief(x.shift_from)):''}</button>`).join('')+list.map(item).join('')+(!list.length&&!shifts.length?'<span class="wk-empty">일정 없음</span>':'')+'</div></div>';
    }).join('')}</section></div>`;
  const filters=`<div class="wk-top">${E(S.person?name(S.person)+' · ':'')}이번 주 ${rows.length}건</div>`;
  return grid+mobile+filters;
 }
 function optionsForTeam(people){
  return '<option value="">직원 전체</option>'+people.map(p=>`<option value="${p.id}" ${p.id===S.person?'selected':''}>${E(p.name)}</option>`).join('');
 }
 function calendar(events,first,last){
  let html=`<div class="tm-grid"><div class="tm-calendar"><div class="tm-days">${[...'일월화수목금토'].map(x=>`<span>${x}</span>`).join('')}${'<i></i>'.repeat(U.parseYmd(first).getDay())}`;
  for(let d=first;d<=last;d=U.shift(d,1)){
   const closed=U.restDay(d),n=events.filter(e=>e.date===d).length,personal=forDay(d),off=personal.filter(p=>p.kind==='off');
   const meets=events.filter(e=>e.interview&&e.date===d).length;
   const mark=meets?'면접 '+meets:off.length?'휴무':personal.length?labels[personal[0].kind]:closed&&closed!=='정기 휴무'?closed:'';
   const hint=[dateLabel(d),closed,n?n+'건':'',...personal.map(x=>name(x.owner_id)+' '+labels[x.kind])].filter(Boolean).join(', ');
   html+=`<button data-day="${d}" aria-label="${E(hint)}" title="${E(hint)}" aria-pressed="${d===S.date}" class="${closed?'rest ':''}${d===S.team.today?'now':''}">
   <b>${+d.slice(-2)}</b><span>${mark?`<em class="${off.length?'off':personal.length?'out':'holiday'}">${E(mark)}</em>`:''}${n?`<small>${n}건</small>`:''}</span></button>`;
  }
  return html+`</div><div class="tm-legend"><span>정기 휴무·공휴일</span><span>개인 휴무</span><span>외근·출장·탄력근무</span></div></div>${dayList(S.date,events)}</div>`;
 }
 function share(){
  const day=['calendar','schedule'].includes(S.tab)?S.date:S.team.today;
  show('내 일정 공유',`<form id="tmForm" class="ops-form"><p class="tm-info">${E(name(S.me))} 님의 일정이 승인 없이 팀 달력에 바로 표시됩니다.</p>
   <div class="tm-types">${Object.entries(labels).map(([key,v])=>`<label><input type="radio" name="kind" value="${key}" ${key==='off'?'checked':''}>${v}</label>`).join('')}</div>
   <div class="job-dates"><label>시작일<input name="start" type="date" required value="${day}"></label><label>종료일<input name="end" type="date" required value="${day}"></label></div>
   <div class="job-dates" id="tmShift" hidden><label>근무 시작<input name="shift_from" type="time" min="12:00" max="13:00" value="12:00" required></label><label>종료 예정<output>21:00</output></label></div>
   <div class="tm-guide"></div><button class="primary">팀에 공유하기</button></form>`);
  const f=$('#tmForm'),x=f.elements;
  function update(){
   const early=x.kind.value==='early';$('#tmShift').hidden=!early;x.shift_from.disabled=!early;
   if(x.shift_from.value)f.querySelector('output').value=String(Number(x.shift_from.value.slice(0,2))+9)+x.shift_from.value.slice(2);
   const soon=x.start.value>=S.team.today&&dayGap(x.end.value)<=7;
   const seen=S.team.upcoming.filter(e=>e.staff_ids.includes(S.me)&&e.date>=x.start.value&&e.date<=x.end.value);
   const work=S.team.jobs.filter(j=>j.staff_id===S.me&&workDate(j)>=x.start.value&&workDate(j)<=x.end.value);
   f.querySelector('.tm-guide').innerHTML=early?'기본 13:00–22:00에서 최대 한 시간 앞당깁니다. 저녁시간을 포함해 9시간입니다.':
   `<strong>공유 후 인계</strong><p>7일 전부터 겹치는 일정과 업무를 보여드립니다. 이번 주 일정은 등록 즉시 확인할 수 있습니다.</p>${soon&&(seen.length||work.length)?`<b>예정된 일정 ${seen.length}건 · 업무 및 검수 ${work.length}건</b>`:''}`;
  }
  x.start.onchange=()=>{if(x.end.value<x.start.value||x.end.value===day)x.end.value=x.start.value;x.end.min=x.start.value;update();};
  f.oninput=update;update();
  f.onsubmit=e=>{e.preventDefault();const data=Object.fromEntries(new FormData(f));run(()=>write('schedule_share',data),async()=>{
   await close();S.date=data.start;
   if(S.tab==='calendar')history.replaceState({...history.state,calendarDate:S.date},'');
   else{S.tab='schedule';S.view='month';history.replaceState(history.state,'','#schedule');}
   await refresh();message('팀 일정에 공유했습니다.');
  });};
 }
 function availability(r){
  const rows=parts(r.owner_id,r.day);
  const within=dayGap(r.day)>=0&&dayGap(r.day)<=7&&r.kind!=='early';
  show(name(r.owner_id)+' · '+labels[r.kind],`<p class="tm-info">${E(dateLabel(r.day))}${r.kind==='early'?' · '+E(r.shift_from.slice(0,5))+'–'+E(r.shift_to.slice(0,5)):''}</p>
    ${within?`<h3>겹치는 일정과 업무 ${rows.length}건</h3>${rows.map(x=>`<p>${E(rowTime(x))} · ${E(x.title)}</p>`).join('')}`:dayGap(r.day)>7&&r.kind!=='early'?'<p>7일 전부터 겹치는 일정을 확인할 수 있습니다.</p>':''}
    ${within&&rows.length&&!allowed(r.owner_id)?'<p class="tm-guide">공유한 일정은 배정 권한이 있는 관리자도 확인하고 인계할 수 있습니다.</p>':''}
    <div class="ops-actions">${within&&rows.length&&allowed(r.owner_id)?button('인계할 항목 선택','id="tmStart" class="primary"'):''}
     ${r.owner_id===S.me?button('이 날짜 공유 취소','id="tmRemove"'):''}</div>`);
  if($('#tmStart'))$('#tmStart').onclick=()=>handover(r);
  if($('#tmRemove'))$('#tmRemove').onclick=()=>run(()=>write('schedule_unshare',{id:r.id}));
 }
 const rowTime=x=>x.kind==='event'?duration(x):stamp(x.due);
 const minutes=s=>Number(s.slice(0,2))*60+Number(s.slice(3,5));
 function blocked(t,rows,team){
  for(const x of rows){
   if(x.other===t.id)return '담당·검수 중복';
   if(x.visibility&&x.visibility!=='team'&&!t.sensitive?.includes(x.visibility))return '직무 권한 없음';
   const d=x.kind==='event'?x.date:x.kind==='review'?U.shift(team.today,1):x.new_due?.slice(0,10)||workDate(x);
   const away=team.days.find(z=>z.owner_id===t.id&&z.day===d);
   if(away&&away.kind!=='early')return labels[away.kind];
   if(x.kind!=='event')continue;
   if(x.staff_ids.includes(t.id))return '기존 참여자';
   if(team.upcoming.some(e=>e.date===d&&e.staff_ids.includes(t.id)&&
     (!x.start_time||!e.start_time||(x.start_time<(e.end_time||'24:00')&&e.start_time<(x.end_time||'24:00')))))return '시간 겹침';
  }
  return '';
 }
 function loadLabel(t,team){
  const classes=team.upcoming.filter(x=>x.staff_ids.includes(t.id)&&x.category==='수업'&&x.date<=U.shift(team.today,7));
  const jobs=team.jobs.filter(x=>x.staff_id===t.id);
  const mins=classes.reduce((n,x)=>n+(x.start_time&&x.end_time?minutes(x.end_time)-minutes(x.start_time):0),0);
  const soon=jobs.filter(x=>!x.late&&Date.parse(x.due)<=Date.now()+86400000).length;
  return `수업 ${classes.length}건${mins?' '+Math.floor(mins/60)+'시간'+(mins%60?' '+mins%60+'분':''):''} · 업무 ${jobs.filter(x=>x.kind==='task').length}건 (3점 ${jobs.filter(x=>x.kind==='task'&&x.weight===3).length} · 5점 ${jobs.filter(x=>x.kind==='task'&&x.weight===5).length}) · 검수 ${jobs.filter(x=>x.kind==='review').length}건<br>24시간 내 마감 ${soon}건 · 지연 ${jobs.filter(x=>x.late).length}건`;
 }
 async function handover(r=null,source=null){
  const team=r?S.team:await api('schedule_team',{start:S.team.today,end:U.shift(S.team.today,365),full:true});
  let owner=r?.owner_id||source||S.me;
  const title=r?name(owner)+' · '+labels[r.kind]:'업무 인계';
  const sources=S.staff.filter(x=>x.id===S.me||S.admin);
  function pick(){
   const rows=parts(owner,r?.day,team).filter(x=>x.kind!=='event'||S.management||(x.staff_ids.length===1&&x.staff_ids[0]===S.me));
   if(!r)rows.sort((a,b)=>String(a.date||a.due).localeCompare(String(b.date||b.due)));
   const choice=allowed(owner);
   show(title,`<form id="tmPick" class="ops-form">
    ${r?`<p class="tm-info">${E(dateLabel(r.day))} · 겹치는 일정과 업무</p>`:select('현재 담당자','tmOwner',sources.map(s=>[s.id,s.name+(s.active?'':' · 비활성')]),owner)}
    ${!r?'<p class="tm-info">미완료 업무·검수와 오늘부터 1년간 예정된 일정을 함께 표시합니다.</p>':''}
    ${rows.length?`<div class="tm-pick-title"><strong>인계할 항목 ${rows.length}건</strong>${choice?button('전체 선택','id="tmAll"'):''}</div>
     <div class="tm-picks">${rows.map((x,i)=>`<div><label><input type="checkbox" name="pick" value="${i}" ${!choice||x.pending?'disabled':''}>
      <span><small>${E(x.category||kindLabel[x.kind])} · ${x.kind==='event'&&!r?E(x.date)+' ':''}${E(rowTime(x))}${x.pending?' · 연장 처리 후 인계':x.late?' · 지연':''}</small><strong>${E(x.title)}</strong></span></label>
     ${x.kind==='task'&&x.late?`<label hidden>새 마감<input name="late${i}" type="datetime-local" required disabled></label>`:''}</div>`).join('')}</div>`:empty('인계할 항목이 없습니다.')}
    ${choice&&rows.length?'<button class="primary" id="tmNext">인수자 비교</button>':choice?'':'<p class="tm-guide">인계는 업무 배정 권한이 있는 직원이 진행할 수 있습니다.</p>'}
   </form>`);
   if($('#tmOwner'))$('#tmOwner').onchange=e=>{owner=e.target.value;pick();};
   const form=$('#tmPick');
   const boxes=[...form.querySelectorAll('[name=pick]:enabled')];
   const update=()=>{
    for(const box of boxes){
     const date=form.elements['late'+box.value];
     if(date){date.disabled=!box.checked;date.closest('label').hidden=!box.checked;}
    }
    if($('#tmAll'))$('#tmAll').textContent=boxes.every(x=>x.checked)?'전체 해제':'전체 선택';
    if($('#tmNext')){
     const count=boxes.filter(x=>x.checked).length;
     $('#tmNext').disabled=!count;$('#tmNext').textContent=(count?count+'건 · ':'')+'인수자 비교';
    }
   };
   form.onchange=update;
   if($('#tmAll'))$('#tmAll').onclick=()=>{const all=boxes.every(x=>x.checked);boxes.forEach(x=>x.checked=!all);update();};
   update();
   form.onsubmit=e=>{e.preventDefault();const items=boxes.filter(x=>x.checked).map(x=>({...rows[x.value],new_due:form.elements['late'+x.value]?.value}));if(items.length)compare(items);};
  }
  function compare(items,previous='',savedNote=''){
   const options=S.staff.filter(t=>t.id!==owner&&t.active&&t.work&&t.schedule&&t.assignable);
   show('인수자 선택',`<form class="ops-form" id="tmCompare">
    <p class="tm-info">${E(name(owner))} · ${items.length}건 인계 &nbsp; / &nbsp; 7일 이내 수업과 현재 업무</p>
    <div class="tm-picks">${options.map(t=>{
      const why=blocked(t,items,team);
      return `<label><input name="dest" type="radio" required value="${t.id}" ${t.id===previous?'checked':''} ${why?'disabled':''}><span><strong>${E(t.name)}${why?`<em>${why}</em>`:''}</strong><small>${loadLabel(t,team)}</small></span></label>`;
    }).join('')}</div>
    <label>인계 메모 (선택)<textarea name="note" maxlength="2000" placeholder="현재 진행 상황과 다음에 할 일">${E(savedNote)}</textarea></label>
    <p class="tm-info">선택한 항목마다 같은 메모가 남습니다. 수강생 열람 권한은 변경되지 않습니다.</p>
    <div class="job-review">${button('다시 선택','id="tmBack"')}<button class="primary" id="tmReview" disabled>최종 확인</button></div></form>`);
   const form=$('#tmCompare');
   $('#tmBack').onclick=pick;
   form.onchange=()=>{$('#tmReview').disabled=!new FormData(form).get('dest');};form.onchange();
   form.onsubmit=e=>{
    e.preventDefault();const dest=new FormData(form).get('dest'),note=form.elements.note.value.trim();
    if(!dest)return;
    show('인계 확인',`<div class="tm-summary"><strong>${E(name(owner))} → ${E(name(dest))}</strong><p>${items.length}건 · 처리 이력과 이전 담당자 기록 유지</p></div>
     ${items.map(x=>`<p>${E(x.category||kindLabel[x.kind])} · ${E(x.title)}${x.new_due?' · '+E(x.new_due.replace('T',' ')):''}</p>`).join('')}
     ${note?`<p class="tm-guide">${E(note)}</p>`:''}
     <p class="tm-info">새 담당자는 업무를 다시 확인합니다. 인계한 검수는 지금부터 24시간 안에 처리합니다.</p>
     <div class="job-review tm-final">${button('돌아가기','id="tmReturn"')}${button(items.length+'건 인계하기','id="tmCommit" class="primary"')}</div>`);
    $('#tmReturn').onclick=()=>compare(items,dest,note);
    $('#tmCommit').onclick=()=>run(()=>write('schedule_transfer',{source:owner,target:dest,note,
     expected:items.map(({kind,id,revision,new_due})=>({kind,id,revision,new_due}))}),async()=>{
     await close();await refresh();message(name(dest)+' 님에게 '+items.length+'건을 인계했습니다.');
    });
   };
  }
  pick();
 }
 function click(b,safe,render){
  if(b.closest('.tm-links'))b.closest('details').open=false;
  if(b.id==='tmShare')share();
  if(b.id==='tmTransfer')safe(()=>handover());
  if(b.id==='tmFilter'){S.eventFilter=!S.eventFilter;render();}
  if(b.id==='tmBulk'){S.person='';S.bulk=!S.bulk;S.selected.clear();render();}
  if(b.dataset.unit){S.person='';S.view=b.dataset.unit;refresh();}
  if(b.dataset.cover){
   const r=S.team.days.find(x=>x.id===b.dataset.cover);
   if(r&&allowed(r.owner_id)&&b.closest('.tm-near')&&parts(r.owner_id,r.day).length)safe(()=>handover(r));
   else if(r)availability(r);
  }
 }
 return {headsUp,tools,dayList,calendar,week,click,loadLabel,share};
};
