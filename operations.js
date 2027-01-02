(function(){
 'use strict';
 const U=MONC_OPS_UTIL,$=s=>document.querySelector(s),E=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const S={tab:'today',date:U.today(),view:'week',category:'전체',scope:'mine',status:'open',query:'',archived:false,assignee:'',filters:false,weeks:8,events:[],items:[],staff:[],selected:new Set(),loading:false};
 const labels={todo:'대기',doing:'진행 중',review:'검수 대기',rejected:'반려',done:'완료'};
 const dialog=$('#opsDialog');let pending=null,focusBefore=null;
 const name=id=>S.staff.find(x=>x.id===id)?.name||'이전 직원';
 const stamp=v=>v?new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Seoul',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(new Date(v)).slice(5).replace('-', '/'):'—';
 const dateLabel=d=>new Intl.DateTimeFormat('ko-KR',{month:'long',day:'numeric',weekday:'short'}).format(U.parseYmd(d));
 const errorText=e=>({reason_too_long:'공유 사유는 200자까지 입력해 주세요.',calendar_read_only:'본인이 단독으로 담당하는 일정만 변경할 수 있습니다.',linked_lesson:'수업 운영과 연결된 일정입니다. 시간표에서 휴강을 반영해 주세요.',teacher_required:'강의 직무를 가진 직원에게 인계해 주세요.',refund_training:'정규반 환불은 환불 권한이 있는 담당자가 처리해 주세요.',bad_steps:'확인 항목은 한 줄에 하나씩 30개까지 입력해 주세요.',pick_days:'반복 요일이나 매월 날짜를 선택해 주세요.',duplicate_sale:'이미 연결된 거래번호입니다.',sale_invalid:'과정과 등록일, 금액을 확인해 주세요.',refund_invalid:'남은 금액을 초과할 수 없습니다.',counselor_required:'상담 직무를 가진 직원을 선택해 주세요.',invalid_root:'같은 담당자와 공개 범위의 원업무를 선택해 주세요.',staff_away:'인수자가 휴무·외근·출장 중입니다. 다른 직원을 선택해 주세요.',time_conflict:'같은 시간에 인수자의 일정이 있습니다.',already_shared:'이 기간에 이미 공유한 일정이 있습니다. 기존 일정을 먼저 확인해 주세요.',date_range:'시작일과 종료일을 확인해 주세요. 한 번에 366일까지 등록할 수 있습니다.',already_pending:'이미 연장 심사 중입니다.',later_required:'현재 시각과 기존 마감보다 늦은 기한을 선택해 주세요.',archive_reason:'보관 사유를 입력해 주세요.',confirmation_required:'먼저 업무 확인 버튼을 눌러 주세요.',new_due_required:'새 마감은 지금 이후로 정해 주세요.',bad_link:'https로 시작하는 링크를 입력해 주세요.',assignee_required:'담당자를 선택해 주세요.',deadline_locked:'진행 중인 업무의 마감은 수정할 수 없습니다.',not_found:'업무가 없거나 열람 권한이 없습니다.',staff_required:'학원 운영 권한이 없습니다. 원장님에게 권한 등록을 요청해 주세요.',forbidden:'이 작업을 처리할 권한이 없습니다.',consent_required:'로그인과 필수 동의를 다시 확인해 주세요.',conflict:'다른 사람이 먼저 변경했습니다. 입력은 남겨 두었습니다. 창을 닫고 최신 내용을 확인해 주세요.',assignment_locked:'진행 중인 업무의 담당자·검수자는 바로 바꿀 수 없습니다.',work_staff_required:'담당자와 검수자는 업무 권한이 있는 직원을 골라 주세요.',self_review:'담당자와 검수자는 서로 달라야 합니다.',reject_note_required:'반려 사유를 입력해 주세요.',forbidden_transition:'상태가 바뀌었거나 처리 권한이 없습니다. 최신 내용을 확인해 주세요.',request_conflict:'재시도 요청이 달라졌습니다. 내용을 확인하고 다시 시도해 주세요.',self_disable:'본인 권한을 비활성화할 수 없습니다.'}[e.message]||(/PGRST202|PGRST205/.test(e.code||'')?'운영 기능의 DB 설정이 아직 적용되지 않았습니다.':e.message||'불러오지 못했습니다. 다시 시도해 주세요.'));
 async function api(a,p={}){const {data,error}=await MONC.sb.rpc('operations_api',{p_action:a,p});if(error)throw error;return data;}
 async function write(a,p){const sig=JSON.stringify([a,p]);if(!pending||pending.sig!==sig)pending={sig,id:crypto.randomUUID()};const r=await api(a,{...p,request_id:pending.id});pending=null;return r;}
 function message(t,bad=false){$('#opsMessage').textContent=t;$('#opsMessage').className=bad?'ops-error':'';}
 function options(rows,value){return rows.map(([v,t])=>`<option value="${E(v)}" ${v===value?'selected':''}>${E(t)}</option>`).join('');}
 function select(label,id,rows,value){return `<label>${E(label)}<select id="${id}">${options(rows,value)}</select></label>`;}
 function button(text,attrs=''){return `<button type="button" ${attrs}>${E(text)}</button>`;}
 function empty(t){return `<p class="ops-empty">${E(t)}</p>`;}
 function card(w){const late=isLate(w);return `<li><button class="ops-card" data-work="${w.id}">${badge(w)}${late?'<span class="ops-tag late">지연</span>':''}
<strong>${E(w.title)}</strong><span class="ops-meta"><span>${E(name(w.assignee_id))}</span><span>${E(w.due_date?dueText(w)+' 마감':'직원 공지')}</span>${w.archived_at?'<span>보관됨</span>':''}</span></button></li>`;}
 const editable=e=>!e?.appointment&&!e?.wonder&&(S.management===true||(e?.staff_ids?.length===1&&e.staff_ids[0]===S.me));
 async function scheduleList(start,end){
  const r=await api('schedule_list',{start,end,archived:S.archived,appointments:true,wonder_sessions:true});
  // 화면 안에서만 사용하는 식별자다. 일괄 수정·보관·인계 대상에 포함하지 않는다.
  const lessons=(r.wonder_sessions||[]).map(x=>({...x,id:'wonder-'+x.id,wonder:x.id,shortTitle:x.title,
    title:[x.title,x.period].filter(Boolean).join(' · ')}));
  return r.items.concat((r.appointments||[]).map((x,i)=>({...x,id:'consult-'+i})),lessons);
 }
 function eventCard(e,check=false){
  if(e.interview)return `<li class="ops-card"><span class="ops-tag">면접${e.mine?' · 담당':''}</span><strong>${E(e.name)} · ${E(e.airline.toUpperCase())} · ${E(e.stage)}</strong><span class="ops-meta">${E([e.clock||'시간 미정',e.place,e.team].filter(Boolean).join(' · '))}</span></li>`;
  return `<li>${check&&editable(e)?`<label class="ops-checkrow"><input type="checkbox" data-pick="${e.id}" ${S.selected.has(e.id)?'checked':''}>일괄 변경에 선택</label>`:''}<button class="ops-card" data-event="${e.id}"><span class="ops-tag">${E(e.category)}</span><strong>${E(e.title)}</strong><span class="ops-meta"><span>${E(e.start_time?.slice(0,5)||'시간 미정')}${e.end_time?'–'+E(e.end_time.slice(0,5)):''}</span><span>${E((e.staff_ids||[]).map(name).concat(e.legacy_staff||[]).filter(Boolean).join(' · ')||'담당 미지정')}</span>${e.archived_at?'<span>보관됨</span>':''}</span></button></li>`;}
 function panel(title,body){return `<section class="ops-panel"><h3>${E(title)}</h3>${body}</section>`;}
 function monthBounds(){const d=U.parseYmd(S.date),y=d.getFullYear(),m=d.getMonth();return [U.ymd(new Date(y,m,1)),U.ymd(new Date(y,m+1,0))];}
 const center=MONC_CENTER({S,U,$,E,name,stamp,api,write,show,run,refresh,button,select,empty});
 const team=MONC_TEAM({S,U,$,E,name,stamp,dateLabel,rememberSchedule,api,write,show,run,close,refresh,message,button,select,empty,eventCard});
 const calendar=MONC_CALENDAR({S,U,$,E,name,dateLabel,refresh,rememberSchedule,show,close,editEvent,editWork,team,errorText,message});
 function workList(){
  const [start,end]=monthBounds(),work=S.tab==='work';
  return api('work_list',{start,end,archived:work&&!!S.query,query:work?S.query:'',bucket:work&&S.scope==='archive'?'archive':'active'});
 }
 async function refresh(){
  if(S.loading){S.again=true;return;}S.loading=true;$('#opsTools').setAttribute('aria-busy','true');$('#opsRefresh').disabled=true;message('불러오는 중…');
  try{
   let [start,end]=monthBounds();start=U.shift(start,-7);end=U.shift(end,7);
   if(S.view==='slots'&&S.tab==='schedule'){start=S.date;end=U.shift(start,90);}
   const jobs=[];
   if(S.tab==='staff'&&canOpen('staff')){
    jobs.push(api('staff_profiles').then(r=>S.profiles=r));
   }else if(S.tab==='content'){
    jobs.push(api('access').then(r=>{if(!r.content)throw Error('forbidden');}));
   }else if(S.tab==='sales'){
    const month=S.salesMonth||U.today().slice(0,7);
    jobs.push(api('work_sales_month',{day:month+'-01'}).then(x=>S.sales=x),getInbox());
   }else{
   if(S.schedule&&window.MoncHub&&['today','schedule','calendar'].includes(S.tab))jobs.push(MoncHub.calendar(S,()=>{}));
   if(S.schedule)jobs.push(api('schedule_team',{start,end}).then(r=>S.team=r),scheduleList(start,end).then(events=>{S.events=events;}));
   if(S.work){jobs.push(getInbox(),...center.load());jobs.push(workList().then(r=>{S.items=r.items;}));}
   }
   await Promise.all(jobs);if(S.again)return;S.selected.clear();render();message('');
  }catch(e){
   if(S.again)return;
   document.body.classList.remove('cal-active');
   $('#calHome').hidden=true;$('#scheduleViews').hidden=true;$('#main').classList.remove('team-mode');
   $('#opsTools').replaceChildren();
   window.StaffNav?.paint(S,S.tab);
   message(errorText(e),true);
   $('#opsContent').innerHTML=empty('목록을 불러오지 못했습니다. 새로고침을 눌러 다시 확인해 주세요.');
  }
  finally{$('#opsTools').removeAttribute('aria-busy');S.loading=false;$('#opsRefresh').disabled=false;if(S.again){S.again=false;await refresh();}}
 }
 // 달력과 직원별 시간표는 같은 날짜를 공유하고, 기존 시간표 링크도 계속 열어 둔다.
 function scheduleView(){
  if(S.tab==='calendar')return S.calendarWeek?'week':'month';
  if(S.tab==='schedule')return S.view==='slots'?'slots':'staff';
  return '';
 }
 // 직접 이동한 날짜·보기만 쌓고 새로고침은 현재 항목을 갱신한다.
 function scheduleState(){
  const active=scheduleView();
  return {calendarDate:S.date,scheduleView:active,detail:S.view==='day'&&active==='staff',slotWeeks:Number(S.weeks)};
 }
 function scheduleChanged(state){
  return Object.entries(scheduleState()).some(([k,v])=>state?.[k]!==v);
 }
 function rememberSchedule(){
  if(scheduleView()&&!dialog.open&&scheduleChanged(history.state))
   history.pushState({...history.state,...scheduleState()},'','#'+S.tab);
 }
 function paintViews(){
  const active=scheduleView(),bar=$('#scheduleViews');
  bar.hidden=!active;
  if(!active){bar.replaceChildren();return;}
  history.replaceState({...history.state,...scheduleState()},'');
  bar.innerHTML=team.views(active);
 }
 function changeView(next){
  if(!S.schedule||!scheduleView()||!['month','week','staff','slots'].includes(next))return;
  if(next===scheduleView()&&!(next==='staff'&&S.view==='day'))return;
  const old=S.tab;
  S.tab=['month','week'].includes(next)?'calendar':'schedule';
  S.calendarWeek=next==='week';S.view=next==='slots'?'slots':'week';
  S.bulk=false;S.selected.clear();S.archived=false;S.category='전체';S.person='';S.eventFilter=false;
  rememberSchedule();
  // 조회 중 클릭도 반영한다. 기간이 같으면 진행 중인 조회를 그대로 쓰고 범위가 달라지면 refresh가 마지막 요청을 이어받는다.
  if(old==='calendar'&&S.tab==='calendar'){paintViews();if(!S.loading)calendar.paint();}
  else refresh();
 }
 function render(){
  document.querySelectorAll('[data-tab]').forEach(b=>{b.setAttribute('aria-current',b.dataset.tab===S.tab?'page':'false');b.hidden=b.dataset.tab==='staff'?!canOpen('staff'):b.dataset.tab==='calendar'?!S.schedule:['work','learn','report'].includes(b.dataset.tab)?!S.work:false;});
  const home=S.tab==='calendar';
  paintViews();
  document.body.classList.toggle('cal-active',home);
  $('#calHome').hidden=!home;
  window.StaffNav?.paint(S,S.tab);
  if(home)$('#opsContent').replaceChildren();
  $('#main').classList.toggle('profiles-mode',S.tab==='staff'&&!!S.staff_profiles);
  $('#opsTitle').textContent={calendar:'학원 일정',content:'홈 편집',sales:(S.sales_all??S.management)?'매출 관리':'내 실적',today:'오늘',schedule:'학원 일정',work:'업무·공지',learn:'매뉴얼·교육',report:'성과·보고',staff:'직원 권한'}[S.tab];
  $('#opsSubtitle').textContent=S.tab==='content'?'메인 배너와 유튜브를 관리합니다.':S.tab==='today'?dateLabel(U.today()):S.tab==='schedule'?'수업과 상담, 함께 확인할 일정':S.tab==='learn'?'직무별 교육과 반복 업무':S.tab==='report'?'기간별 업무 현황과 월간 MVP':S.tab==='work'?'내가 맡은 일과 확인할 공지':'홈페이지 회원에게 필요한 메뉴만 연결합니다.';
  updateBell();$('#main').classList.toggle('team-mode',S.tab==='schedule');$('#main').classList.toggle('work-mode',S.tab==='work');$('#opsTools').innerHTML='';
  if(home)calendar.paint();else if(S.tab==='content')window.MoncHomeEditor($('#opsContent'));else if(S.tab==='sales')renderSales();else if(S.tab==='today')renderToday();else if(S.tab==='schedule')renderSchedule();else if(S.tab==='work')renderWork();else if(S.tab==='staff')renderStaff();else center.render();
 }
 function renderSales(){
  const r=S.sales,month=r.month.slice(0,7),[year,m]=month.split('-').map(Number);
  const won=n=>Number(n).toLocaleString('ko-KR')+'원';
  const next=month>=U.today().slice(0,7);
  const intake=S.refund?'결제·환불':S.card||S.transfer?'결제 등록':'상담 관리';
  $('#opsTools').innerHTML=`<div class="sale-head"><div><button id="salePrev" aria-label="이전 달">‹</button><h2>${year}년 ${m}월</h2><button id="saleNext" aria-label="다음 달" ${next?'disabled':''}>›</button></div>
   ${S.intake?'<a href="academy-desk.html#intake">'+intake+' ↗</a>':''}</div>`;
  function moveMonth(delta){
   S.salesMonth=U.ymd(new Date(year,m-1+delta,1)).slice(0,7);
   refresh();
  }
  $('#salePrev').onclick=()=>moveMonth(-1);
  $('#saleNext').onclick=()=>moveMonth(1);
  const row=(person,note,value)=>`<li><div><b>${E(person)}</b><small>${E(note)}</small></div><strong>${E(value)}</strong></li>`;
  const breakdown=r.people.map(x=>row(name(x.counselor),'등록 '+x.registrations+'건',won(x.net))).join('');
  const entries=r.entries.map(x=>{
    const course=x.months?x.months+'개월 과정':'기타 과정';
    const note=x.refunded?(x.amount===x.refunded?'전액 환불':'부분 환불 '+won(x.refunded)):'결제 완료';
    return row((r.team?name(x.counselor)+' · ':'')+course,x.day.slice(5).replace('-','.')+'  ·  '+note,won(x.amount-x.refunded));
  }).join('');
  const block=(label,items)=>panel(label,items?'<ul class="sales-list">'+items+'</ul>':empty('이달에 확인된 결제가 없습니다.'));
  $('#opsContent').innerHTML=`<div class="sales-view">
   <section class="sale-net"><div><h3>${r.team?'학원 전체 순매출':'내 등록 실적 · 순매출'}</h3><strong>${won(r.net)}</strong></div>
   <dl><div><dt>등록</dt><dd>${r.registrations}건</dd></div><div><dt>결제 금액</dt><dd>${won(r.gross)}</dd></div><div><dt>환불 금액</dt><dd>${won(r.refunds)}</dd></div></dl></section>
   <p>최종 상담자에게 실적이 반영됩니다. 환불액은 결제한 달에서 차감합니다.</p>
   <div class="sales-grid">${r.team?block('상담자별 실적',breakdown):''}${block(r.team?'결제 내역':'내 등록 내역',entries)}</div>
   </div>`;
 }
 function renderToday(){
  $('#opsTools').innerHTML=`<div class="day-top">
    <div><h2>오늘</h2><span>${E(dateLabel(U.today()))}</span><button id="dayRefresh" type="button" aria-label="새로고침">↻</button></div>
    <div>${S.researcher?(S.intake?'<a href="academy-desk.html#intake">상담 관리</a>':''):(S.schedule?'<a href="#calendar">스케줄</a>':'')}${S.work?button('＋ 업무 등록','id="opAddWork" class="primary"'):''}</div>
   </div>${S.content?'<div class="pf-links"><a href="#content">홈 편집 ›</a></div>':''}${team.headsUp()}<span id="opsFollow"></span>`;
  $('#dayRefresh').onclick=refresh;
  const follow=$('#opsFollow');
  if(S.work&&window.MONC?.sb)Promise.resolve(MONC.sb.rpc('academy_api',{p_action:'learn_inbox',p:{}})).then(({data})=>{
   const mine=data?.items?.filter(x=>x.mine||!x.owner_id);
   if(mine?.length&&follow?.isConnected)follow.innerHTML='<a href="academy-desk.html#follow">어제 미제출 · 내 담당 '+mine.filter(x=>x.mine).length+'명 · 미배정 '+mine.filter(x=>!x.owner_id).length+'명 →</a>';
  }).catch(()=>{});
  const today=U.today(),mine=S.items.filter(w=>!w.archived_at&&w.assignee_id===S.me&&w.status!=='done'),review=S.items.filter(w=>!w.archived_at&&w.reviewer_id===S.me&&w.status==='review');
  const events=S.events.concat(S.meetings||[]).filter(e=>!e.archived_at&&e.date===today&&(!S.researcher||e.staff_ids?.includes(S.me)||(!e.staff_ids?.length&&!e.interview)))
   .sort((a,b)=>String(a.start_time||a.clock||'99').localeCompare(b.start_time||b.clock||'99'));
  function agenda(e){
   if(e.interview)return eventCard(e);
   return `<li class="day-event">
    <button type="button" data-event="${E(e.id)}"><span>${E(e.start_time?.slice(0,5)||'종일')}</span>
    <span><strong>${E(e.title)}</strong><small>${E([e.category,(e.staff_ids||[]).map(name).join(' · ')].filter(Boolean).join(' · '))}</small></span></button>
    ${e.category==='수업'&&e.series_id&&(S.teacher||S.plan_class||S.register)?'<a hidden data-jump-class="'+E(e.series_id)+'">반 열기 ›</a>':''}
   </li>`;
  }
  $('#opsContent').innerHTML=`<div class="ops-grid day-grid">${S.schedule?panel(S.researcher?'내 일정':'오늘 일정',events.length?`<ul class="ops-list">${events.map(agenda).join('')}</ul>`:empty('오늘 등록된 일정이 없습니다.')):''}<div>${S.work?panel(`내 업무·공지 ${mine.length}건`,mine.length?`<ul class="ops-list">${mine.slice(0,8).map(card).join('')}</ul>`:empty('지금 처리할 업무가 없습니다.')):''}${S.work&&review.length?panel(`내가 검수할 것 ${review.length}건`,`<ul class="ops-list">${review.map(card).join('')}</ul>`):''}</div></div>`;
  const jumps=Array.from(document.querySelectorAll('[data-jump-class]'));
  if(jumps.length)MONC.sb.rpc('academy_api',{p_action:'bootstrap',p:{scope:'desk'}}).then(({data})=>{
   for(const a of jumps){
    const id=a.dataset.jumpClass;
    if(!a.isConnected||!data?.regular_courses?.includes(id))continue;
    if(!data.courses?.some(c=>c.id===id&&c.can_teach)&&!data.management_courses?.some(c=>c.id===id))continue;
    a.href='academy-desk.html?course='+encodeURIComponent(id)+'#term';a.hidden=false;
   }
  }).catch(()=>{});
  if(mine.length>8)$('#opsContent .day-grid>div .ops-panel').insertAdjacentHTML('beforeend','<a class="day-more" href="#work">내 업무 전체 보기 →</a>');
 }
 function renderSchedule(){
  let events=S.events.filter(e=>(S.archived||!e.archived_at)&&(S.category==='전체'||e.category===S.category));
  if(!S.archived&&S.category==='전체')events=events.concat(S.meetings||[]);
  $('#opsTools').innerHTML=team.tools(events);
  let html='';
  if(S.view==='slots'){
   const unknown=S.events.filter(e=>!e.archived_at&&e.category==='수업'&&!e.start_time);
   const source=S.events.filter(e=>!e.archived_at).map(e=>({...e,time:(e.start_time||'').slice(0,5)+(e.end_time?'~'+e.end_time.slice(0,5):'')}));
   for(let d=S.date;d<=U.shift(S.date,90);d=U.shift(d,1))if(U.restDay(d))source.push({date:d,category:'행사',time:'13:00~22:00'});
   const plans=MONC_OPS_SLOTS.buildDayPlans(source,S.date,Number(S.weeks));
   html=`<p class="ops-caption">기준일부터 ${S.weeks}주 · 화~토 13:00–22:00 · 동시 2개 반 기준. 상담은 강의실을 차지하지 않습니다.</p>${unknown.length?`<p class="ops-error">시간 미정 수업 ${unknown.length}건이 계산에서 빠져 있습니다. 해당 일정을 먼저 확인해 주세요.</p>`:''}<div class="ops-grid">${plans.map(p=>panel('일월화수목금토'[p.weekday]+'요일',p.openings.length?p.openings.map(o=>`<div class="ops-slot"><strong>${MONC_OPS_SLOTS.rangeLabel(o.start,o.end)}</strong><span>${E(MONC_OPS_SLOTS.fitsLabel(o.fits))}</span><p class="ops-caption">${o.status==='partial'?'일부 주차만 가능 · 실제 날짜 확인 필요':o.status==='free2'?S.weeks+'주 내내 2개 반 여유':S.weeks+'주 내내 1개 반 이상 여유'}</p></div>`).join(''):empty('연속으로 넣을 수 있는 자리가 없습니다.'))).join('')}</div>`;
  }else if(S.view==='week'&&!S.bulk){
   html=team.week(events);
  }else{
   const start=S.view==='day'?S.date:U.shift(S.date,-((U.parseYmd(S.date).getDay()+5)%7)),days=Array.from({length:S.view==='day'?1:7},(_,i)=>U.shift(start,i));
   html=`<div class="${S.view==='week'?'ops-week':''}">${days.map(d=>team.dayList(d,events)).join('')}</div>`;
  }
  html+=team.headsUp();
  if(S.view!=='slots')html+=button(S.bulk?'일괄 편집 닫기':'일정 일괄 편집','id="tmBulk"');
  if(S.view!=='slots'&&S.bulk)html+=`<div class="ops-batch"><p><strong id="opSelected">${S.selected.size}건 선택</strong></p><div class="ops-actions">${button('제목 일괄 수정','data-batch="title"')}${button('선택 보관','data-batch="archive"')}${S.archived?button('선택 복원','data-batch="restore"'):''}</div></div>`;
  $('#opsContent').innerHTML=html;
 }
 const accessNames={team:'일반 업무',personnel:'인사·급여',finance:'재무'};
 const shortTime=w=>(w.due_time||'23:59').slice(0,5);
 const dueText=w=>w.due_date?`${w.due_date===U.today()?'오늘':w.due_date===U.shift(U.today(),1)?'내일':w.due_date.slice(5).replace('-','/')} ${shortTime(w)}`:'기한 없음';
 const reviewDue=w=>w.status==='review'&&w.submitted_at?stamp(Date.parse(w.review_since||w.submitted_at)+86400000):'';
 const isLate=w=>!w.extension_pending&&w.due_date&&!w.archived_at&&!['review','done'].includes(w.status)&&Date.now()>=Date.parse(w.due_date+'T'+shortTime(w)+':00+09:00')+60000;
 function badge(w){
  if(w.extension_pending)return '<span class="job-badge jb-new">연장 대기</span>';
  const key=w.type==='notice'?'notice':w.status==='todo'?(w.confirmed_at?'todo':'new'):w.status;
  const text=key==='notice'?(w.status==='done'?'확인 완료':'공지'):({new:'미확인',todo:'확인 완료',rejected:'재작업'})[key]||labels[key];
  return `<span class="job-badge jb-${key}">${text}</span>`;
 }
 function jobRow(w){
  const owner=E(name(w.assignee_id)),review=w.reviewer_id?E(name(w.reviewer_id)):'';
  return `<li><button class="job-row" data-work="${w.id}">
   ${badge(w)}<span class="job-title"><strong>${E(w.title)}</strong>
    <small>${w.archived_at?'보관 · ':''}${w.visibility!=='team'?E(accessNames[w.visibility])+' · ':''}${E(name(w.author_id))} 배정${review?' · '+review+' 검수':''}</small></span>
   <span class="job-person">${owner}</span>
   <span class="job-due ${isLate(w)?'over':''}">${w.archived_at?E(stamp(w.archived_at)):reviewDue(w)?'검수 '+E(reviewDue(w)):(isLate(w)?'지연 · ':'')+E(dueText(w))}</span>
   <span aria-hidden="true" class="job-chevron">›</span></button></li>`;
 }
 function renderWork(){
  const archive=S.scope==='archive', q=S.query;
  const typing=document.activeElement?.id==='opSearch',draft=typing?$('#opSearch').value:q;
  const scopes=[['mine','내 업무'],['review','검수함'],...(S.researcher?[]:[['all','팀 전체']]),['notice','공지'],['archive','보관함']];
  const matches=(w,k)=>k==='all'||(k==='mine'&&w.assignee_id===S.me)||(k==='review'&&w.reviewer_id===S.me&&w.status==='review')||(k==='notice'&&w.type==='notice')||(k==='archive'&&!!w.archived_at);
  const items=S.items.filter(w=>matches(w,S.scope)&&(S.status==='all'||(S.status==='open'&&w.status!=='done')||w.status===S.status)&&(!S.assignee||w.assignee_id===S.assignee));
  if(!archive)items.sort((a,b)=>Number(!!a.archived_at)-Number(!!b.archived_at)||Number(a.status==='done')-Number(b.status==='done')||((a.due_date||'9999')+shortTime(a)).localeCompare((b.due_date||'9999')+shortTime(b)));
  const filter=S.assignee||S.status!==(archive||S.scope==='notice'||q?'all':'open');
  $('#opsTools').innerHTML=`<div class="job-top"><div class="job-switch">${scopes.map(([id,title])=>button(title,`data-scope="${id}" aria-pressed="${id===S.scope}"`)).join('')}</div>
   ${button('＋ 업무 등록','id="opAddWork" class="primary"')}</div>
   <form id="jobSearch"><input id="opSearch" type="search" maxlength="120" aria-label="업무 이력 검색" placeholder="제목, 담당자, 댓글, 이력" value="${E(draft)}"><button>검색</button>
   ${button(filter?'필터 적용':'필터',`id="opFilters" aria-expanded="${!!S.filters}"`)}</form>
   ${q?`<div class="job-query">전체 기간 · 보관 포함 ${button(q+' ×','id="jobClear"')}</div>`:''}
   <div class="job-options" ${S.filters||archive?'':'hidden'}>
    ${archive&&!q?`<label>보관 월<input id="opMonth" type="month" value="${S.date.slice(0,7)}"></label>`:''}
    ${S.filters?select('상태','opStatus',[['open','미완료'],['all','전체 상태'],...Object.entries(labels)],S.status)+select('담당자','opAssignee',[['','전체 직원'],...S.staff.map(s=>[s.id,s.name])],S.assignee):''}
   </div>`;
  if(typing)$('#opSearch').focus({preventScroll:true});
  $('#jobSearch').onsubmit=e=>{e.preventDefault();searchJobs($('#opSearch').value.trim());};
  $('#opSearch').onsearch=()=>{if(q&&!$('#opSearch').value)searchJobs('');};
  $('#opFilters').onclick=()=>{S.filters=!S.filters;renderWork();$('#opFilters').focus();};
  if(q)$('#jobClear').onclick=()=>searchJobs('');
  $('#opsContent').innerHTML=`<div class="job-sheet"><div class="job-head"><strong>${scopes.find(x=>x[0]===S.scope)[1]} · ${items.length}건</strong><button type="button" id="jobReload" aria-label="목록 새로고침" title="새로고침"><svg width="17" height="17" fill="none" stroke="currentColor" stroke-width="1.8" viewBox="0 0 24 24" aria-hidden="true"><path d="M20 10a8 8 0 1 0 0 5m0-11v6h-6"/></svg></button><span>담당자</span><span>${archive?'보관 시각':'마감'}</span></div>
  ${items.length?`<ul>${items.map(jobRow).join('')}</ul>`:empty(q?'검색 결과가 없습니다.':archive?'이달에 보관한 업무가 없습니다.':'이 조건에 맞는 업무가 없습니다.')}</div>`;
  $('#jobReload').onclick=refresh;
 }
 function searchJobs(query){
  S.query=query;S.status=query||['archive','notice'].includes(S.scope)?'all':'open';
  refresh();
 }

 function renderStaff(){
  if(!canOpen('staff')||S.profiles?.owner!==true)return;
  window.MoncProfiles({S,$,E,api,write,show,close,refresh,message}).render();
 }
 // 등록 종류나 일정 상세에서 들어온 경우, 이전 화면의 선택과 이벤트를 그대로 보관한다.
 let layer=0,closing=null,submitted=false,depth=0;
 const frames=[];
 function keepFrame(){
  const body=document.createDocumentFragment(),focus=document.activeElement,scroll=dialog.scrollTop;
  body.append(...$('#opsDialogBody').childNodes);
  frames[depth]={body,focus,scroll,title:$('#opsDialogTitle').textContent};
 }
 function show(title,html){
  if(!dialog.open){
   focusBefore=document.activeElement;submitted=false;depth=0;frames.length=0;
   history.pushState({...history.state,opsLayer:++layer,opsDepth:0},'');
  }else if(scheduleView()&&$('#opsDialogBody :is(.cal-add,.ops-archive,.cal-conflict,#opEditEvent,#tmStart)')){
   keepFrame();frames.length=++depth;
   history.pushState({...history.state,opsDepth:depth},'');
  }
  $('#opsBack').hidden=!depth;
  $('#opsDialogTitle').textContent=title;$('#opsDialogBody').innerHTML=html;
  $('#opsDialogMessage').textContent='';$('#opsDialogMessage').className='';
  if(!dialog.open)dialog.showModal();else $('#opsClose').focus({preventScroll:true});
  dialog.scrollTop=0;
 }
 function close(){
  if(!dialog.open||closing)return;
  if(history.state?.opsLayer===layer){
   return new Promise(resolve=>{closing=resolve;history.go(-1-depth);});
  }
  dialog.close();
 }
 function previous(){
  if(depth&&!closing)history.back();else close();
 }
 $('#opsBack').onclick=previous;
 dialog.addEventListener('cancel',e=>{e.preventDefault();previous();});
 window.addEventListener('popstate',({state})=>{
  if(state?.opsLayer===layer){
   const target=state.opsDepth||0;
   if(submitted){history.go(-1-target);return;}
   if(!dialog.open&&layer)dialog.showModal();
   if(target!==depth&&frames[target]){
    keepFrame();depth=target;
    const frame=frames[depth];
    $('#opsDialogBody').replaceChildren(frame.body);
    $('#opsDialogTitle').textContent=frame.title;$('#opsBack').hidden=!depth;
    $('#opsDialogMessage').textContent='';
    frame.focus?.focus({preventScroll:true});dialog.scrollTop=frame.scroll;
   }
   return;
  }
  if(dialog.open)dialog.close();
  if(closing){const done=closing;closing=null;done();}
  const view=location.hash.slice(1)||'calendar';
  if(S.me&&S.schedule&&!state?.staffMenu&&state?.calendarDate&&['calendar','schedule'].includes(view)&&scheduleChanged(state)){
   S.tab=view;S.date=entryDate(view);S.bulk=false;S.selected.clear();S.archived=false;
   refresh();
  }
 });
 dialog.addEventListener('close',()=>{const id=focusBefore?.dataset.work;const target=id?document.querySelector(`[data-work="${id}"]`):focusBefore;(target?.isConnected?target:$('#opsRefresh')).focus();});
 async function run(fn,done){const buttons=[...dialog.querySelectorAll('button')];buttons.forEach(b=>b.disabled=true);$('#opsDialogMessage').textContent='저장 중…';try{await fn();submitted=true;if(done)await done();else{await close();await refresh();message('저장했습니다.');}}catch(e){$('#opsDialogMessage').textContent=errorText(e);$('#opsDialogMessage').className='ops-error';$('#opsDialogMessage').scrollIntoView({block:'nearest'});}finally{buttons.forEach(b=>b.disabled=false);}}
 function checks(staff,selected,key){return `<div class="ops-checks">${staff.map(s=>`<label class="ops-checkrow"><input type="checkbox" name="${key}" value="${s.id}" ${selected.includes(s.id)?'checked':''}>${E(s.name)}</label>`).join('')}</div>`;}
 async function editEvent(event,category='수업'){
  if(event&&!editable(event))throw Error('calendar_read_only');
  const series=event?(await api('schedule_series',{id:event.id})).items:[];
  show(event?'일정 수정':'일정 등록',`<form class="ops-form" id="opEventForm">${!event&&S.plan_class?'<p class="new-hint">일정 등록은 시간과 담당자만 공유합니다. 과제와 연결할 수업은 <a href="academy-desk.html?new=1#term">새 반 편성</a>을 이용하세요.</p>':''}${event?select('변경 범위','efScope',[['single','이 일정만'],['series',`반복 일정 전체 ${series.length}건`]],'single'):''}<label>제목<input name="title" required maxlength="160" value="${E(event?.title||'')}"></label><div class="ops-fields">${select('분류','efCategory',U.categories.filter(x=>x!=='외부일정'||event?.category===x).map(x=>[x,x]),event?.category||category)}${select('등록 방식','efMode',[['single','하루'],['range','기간 중 매일'],['weekly','매주 요일'],['custom','날짜 직접 지정']],'single')}</div><div class="ops-fields"><label>시작 날짜<input name="start" type="date" required value="${event?.date||S.date}"></label><label>종료 날짜<input name="end" type="date" value="${event?.date||S.date}"></label></div><fieldset><legend>매주 요일</legend><div class="ops-checks">${['일','월','화','수','목','금','토'].map((d,i)=>`<label class="ops-checkrow"><input name="weekday" type="checkbox" value="${i}">${d}</label>`).join('')}</div></fieldset><label>직접 지정 날짜 · 한 줄에 하나<textarea name="dates">${event?.date||S.date}</textarea></label><div class="ops-fields"><label>시작 시간<input type="time" name="start_time" value="${event?.start_time?.slice(0,5)||''}"></label><label>종료 시간<input type="time" name="end_time" value="${event?.end_time?.slice(0,5)||''}"></label></div><fieldset><legend>담당 선생님</legend>${S.management?checks(S.staff.filter(s=>s.active),event?.staff_ids||[],'staff'):'<input type="hidden" name="staff" value="'+E(S.me)+'">'+E(name(S.me))}</fieldset>${event?.legacy_staff?`<p class="ops-caption">이전 담당 표기: ${E(event.legacy_staff)}</p>`:''}<label>내용<textarea name="body" maxlength="12000">${E(event?.body||'')}</textarea></label><p id="efPreview" class="ops-caption"></p><button class="primary">적용 날짜 확인</button></form>`);
  const f=$('#opEventForm');let ready=null;const modeFields=()=>{const mode=$('#efMode').value;f.elements.start.parentElement.hidden=mode==='custom';f.elements.start.required=mode!=='custom';f.elements.end.parentElement.hidden=!['range','weekly'].includes(mode);f.elements.end.required=['range','weekly'].includes(mode);f.querySelector('fieldset').hidden=mode!=='weekly';f.elements.dates.parentElement.hidden=mode!=='custom';};$('#efMode').onchange=modeFields;modeFields();
  if(event&&series.some(e=>!editable(e)))$('#efScope').querySelector('[value="series"]').disabled=true;
  if(event)$('#efScope').onchange=()=>{if($('#efScope').value==='series'){$('#efMode').value='custom';f.elements.dates.value=series.map(e=>e.date).join('\n');}else{$('#efMode').value='single';f.elements.start.value=event.date;}modeFields();ready=null;};
  f.oninput=()=>{ready=null;f.querySelector('button.primary').textContent='적용 날짜 확인';};
  f.onsubmit=ev=>{ev.preventDefault();try{
   const data=new FormData(f),mode=$('#efMode').value,dates=mode==='custom'?[...new Set(data.get('dates').split(/\s+/).filter(Boolean))]:U.dates(data.get('start'),data.get('end'),mode,data.getAll('weekday').map(Number));
   if(!dates.length||dates.length>400||dates.some(d=>!/^\d{4}-\d{2}-\d{2}$/.test(d)||U.ymd(U.parseYmd(d))!==d))throw Error('날짜를 확인해 주세요.');
   const scope=event?$('#efScope').value:'single',expected=event?(scope==='series'?series:[event]).map(({id,revision})=>({id,revision})):[];
   if(event&&scope==='single'&&dates.length!==1)throw Error('이 일정만 수정할 때는 날짜를 하나만 골라 주세요.');
   const p={title:data.get('title'),body:data.get('body'),category:$('#efCategory').value,dates,scope,expected,start_time:data.get('start_time'),end_time:data.get('end_time'),staff_ids:data.getAll('staff'),legacy_staff:event?.legacy_staff||''};
   if(ready!==JSON.stringify(p)){ready=JSON.stringify(p);$('#efPreview').textContent=`${dates.length}건 적용: ${dates.slice(0,10).join(', ')}${dates.length>10?' …':''}${expected.length?' · 기존 '+expected.length+'건을 교체합니다.':''}`;f.querySelector('button.primary').textContent=`${dates.length}건 저장`;return;}
   run(()=>write('schedule_save',p));
  }catch(e){$('#opsDialogMessage').textContent=errorText(e);}};
 }
 // 선택한 달의 보관 일정만 따로 불러와 달력과 빈자리 계산에는 섞이지 않게 한다.
 async function openArchive(){
  const [start,end]=monthBounds();
  const {items}=await api('schedule_list',{start,end,archived:true});
  if(!scheduleView()||dialog.open||!S.date.startsWith(start.slice(0,7)))return;
  const rows=items.filter(x=>x.archived_at).sort((a,b)=>a.date.localeCompare(b.date));
  show('보관 일정',`<section class="ops-archive"><h3>${start.slice(0,4)}년 ${Number(start.slice(5,7))}월 · ${rows.length}건</h3>
   ${rows.length?`<ul>${rows.map((e,i)=>`<li><button class="archive-row" data-archive-index="${i}">
    <span class="ops-tag">${E(dateLabel(e.date))} · ${E(e.category)}</span><strong>${E(e.title)}</strong>
    <span class="ops-meta">${E((e.staff_ids||[]).map(name).join(' · ')||e.legacy_staff||'공용')}</span></button></li>`).join('')}</ul>`:empty('이달에 보관한 일정이 없습니다.')}
   <p class="ops-caption">다른 달의 일정은 달력에서 해당 월을 선택한 후 확인하세요.</p></section>`);
  for(const b of dialog.querySelectorAll('[data-archive-index]')){
   b.onclick=()=>eventDetail(rows[Number(b.dataset.archiveIndex)]).catch(e=>message(errorText(e),true));
  }
 }
 async function eventDetail(e){
  if(e?.wonder){
   const url=e.program&&e.group?'wonder-desk.html?'+new URLSearchParams({
    program:e.program,tab:'class-training',class:e.group,classSession:e.wonder
   }):'';
   show(e.title,`<span class="ops-tag">원더몬크 수업</span>
    <p>${E(dateLabel(e.date))} · ${E(e.start_time.slice(0,5))}–${E(e.end_time.slice(0,5))}</p>
    <p>담당 · ${E(e.staff_ids.map(name).join(' · ')||'미지정')}</p>
    <p class="ops-caption">원더몬크 출석부와 연결된 수업입니다. 일정 변경과 휴강은 출석 체크에서 관리합니다.</p>
    ${url?`<div class="ops-actions"><a class="school-jump" href="${E(url)}">이 수업 출석부 열기 →</a></div>`:''}`);
   return;
  }
  if(e?.appointment){
   if(e.target){
    history.replaceState({...history.state,calendarDate:S.date},'');
    location.href='academy-desk.html?appointment='+encodeURIComponent(e.target)+'#intake';
   }else show('상담 예약',`<p>${E(dateLabel(e.date))} · ${E(e.start_time)}</p><p>담당 · ${E(name(e.staff_ids[0]))}</p><span class="ops-caption">공유 일정 · 읽기 전용</span>`);
   return;
  }
  const log=await api('schedule_log',{id:e.id});
  let linked=false,canTeach=false;
  if(e.category==='수업'&&e.series_id&&(S.teacher||S.plan_class||S.register)){
   const boot=await MONC.sb.rpc('academy_api',{p_action:'bootstrap',p:{scope:'desk'}}).then(r=>r.data).catch(()=>null);
   canTeach=!!boot?.courses?.some(c=>c.id===e.series_id&&c.can_teach);
   linked=canTeach||!!boot?.management_courses?.some(c=>c.id===e.series_id);
  }
  const trail=log.items.map(h=>`<div class="ops-history"><strong>${E(h.before.map(name).join(', '))} → ${E(h.after.map(name).join(', '))}</strong>
    <p>${E(stamp(h.at))} · ${E(name(h.actor))} 인계</p><p>${E(h.note)}</p></div>`).join('');
  show(e.title,`<span class="ops-tag">${E(e.category)}</span><p>${E(dateLabel(e.date))} · ${E(e.start_time?.slice(0,5)||'시간 미정')}${e.end_time?'–'+E(e.end_time.slice(0,5)):''}</p><p>${E((e.staff_ids||[]).map(name).join(' · '))} ${E(e.legacy_staff)}</p><div class="ops-detail-body">${E(e.body)}</div>${trail}${!linked&&editable(e)?'<p class="ops-caption">'+(e.archived_at?'복원하면 원래 날짜에 다시 표시됩니다.':'보관하면 달력에서 숨겨집니다. 더보기 → 보관 일정에서 복원할 수 있습니다.')+'</p>':''}<div class="ops-actions">${canTeach?'<a class="school-jump" href="academy-desk.html?course='+encodeURIComponent(e.series_id)+'">반 과제·피드백</a>':''}${linked?'<a class="school-jump" href="academy-desk.html?course='+encodeURIComponent(e.series_id)+'#term">반 명단·시간표</a>':''}${e.category==='상담'&&S.intake&&editable(e)?'<a class="school-jump" href="academy-desk.html#intake">상담 관리</a>':''}${!editable(e)?'<span class="ops-caption">공유 일정 · 읽기 전용</span>':''}${!linked&&editable(e)?(!e.archived_at?button('일정 수정','id="opEditEvent"'):'')+button(e.archived_at?'일정 복원':'일정 보관','id="opArchiveEvent"'):''}</div>`);if(linked||!editable(e))return;if(!e.archived_at)$('#opEditEvent').onclick=()=>editEvent(e).catch(err=>message(errorText(err),true));$('#opArchiveEvent').onclick=()=>run(()=>write('schedule_batch',{expected:[{id:e.id,revision:e.revision}],operation:e.archived_at?'restore':'archive'}));}
 function batch(op){const selected=S.events.filter(e=>editable(e)&&S.selected.has(e.id));if(!selected.length){message('변경할 일정을 먼저 선택해 주세요.',true);return;}show('선택 일정 '+({title:'제목 수정',archive:'보관',restore:'복원'}[op]),`<form id="opBatchForm" class="ops-form"><p>${selected.length}건에 적용합니다.</p><ul>${selected.map(e=>`<li>${E(e.date)} · ${E(e.title)}</li>`).join('')}</ul>${op==='title'?'<label>새 제목<input name="title" required maxlength="160"></label>':''}<button class="primary">${selected.length}건 ${op==='title'?'수정':op==='archive'?'보관':'복원'}</button></form>`);$('#opBatchForm').onsubmit=ev=>{ev.preventDefault();run(()=>write('schedule_batch',{operation:op,title:new FormData(ev.target).get('title'),expected:selected.map(({id,revision})=>({id,revision}))}));};}
 function editWork(detail){
  const w=detail?.item,assigned=w?(w.type==='notice'?detail.group.map(x=>x.assignee_id):[w.assignee_id]):[],staff=S.staff.filter(s=>s.active&&s.work&&s.member_id||s.id===w?.reviewer_id),targets=staff.filter(s=>s.assignable!==false);
  show(w?'업무·공지 수정':'업무·공지 등록',`<form id="opWorkForm" class="ops-form">${select('종류','wfType',[['task','업무'],['notice','직원 공지']],w?.type||'task')}<label>제목<input name="title" required maxlength="160" value="${E(w?.title||'')}"></label><label>내용<textarea name="body" maxlength="16000">${E(w?.body||'')}</textarea></label><fieldset><legend>담당자 · 공지는 받는 사람</legend>${checks(targets,assigned.length?assigned:targets.length===1?[targets[0].id]:[],'assignee')}</fieldset><div id="wfTask"><div class="job-dates"><label>마감일<input type="date" name="due_date" value="${w?.due_date||(S.tab==='calendar'?S.date:U.today())}" ${w&&w.status!=='todo'?'readonly':''}></label><label>마감 시각<input name="due_time" type="time" value="${w?shortTime(w):'23:59'}" ${w&&w.status!=='todo'?'readonly':''}></label></div>
  <div class="ops-fields">${select('공개 범위','wfVisibility',[['team','전 직원'],...(S.staff.find(s=>s.id===S.me)?.sensitive||[]).map(k=>[k,accessNames[k]+' 관계자'])],w?.visibility||'team')}${select('검수자','wfReviewer',[['','검수 없이 완료'],...staff.map(s=>[s.id,s.name])],w?.reviewer_id||'')}</div><details id="wfOptions"><summary>업무 유형·반복 설정</summary>${w?"":center.fields()}<div class="ops-fields">${select('완료 후 반복','wfRepeat',[['','반복 없음'],['weekly','매주'],['monthly','매월']],w?.recurrence?.split(':')[0]||'')}${select('반복 요일','wfWeekday',['일','월','화','수','목','금','토'].map((x,i)=>[String(i),x+'요일']),w?.recurrence?.split(':')[1]||'1')}<label id="wfMonthday">반복 날짜<input name="repeatDay" type="number" min="1" max="31" value="${w?.recurrence?.split(':')[1]||'1'}"><span class="ops-caption">해당 날짜가 없는 달은 마지막 날에 마감합니다.</span></label></div></details></div><button class="primary">저장</button></form>`);
  const f=$('#opWorkForm');
  if(S.schedule&&S.team&&!w&&targets.length>1){
   const box=f.querySelector('fieldset');
   box.insertAdjacentHTML('afterend','<details id="tmLoad"><summary>담당자별 업무량 비교</summary><div></div></details>');
   const updateLoad=()=>{
    const due=f.elements.due_date.value;
    $('#tmLoad div').innerHTML=targets.map(t=>{
     const away=S.team.days.find(z=>z.owner_id===t.id&&z.day===due);
     return `<p><strong>${E(t.name)}${away?' · 마감일에 '+({off:'개인 휴무',field:'외근',trip:'출장',early:'탄력근무'})[away.kind]:''}</strong><br>${team.loadLabel(t,S.team)}</p>`;
    }).join('');
   };
   f.elements.due_date.addEventListener('change',updateLoad);updateLoad();
  }
  if(w?.type==='task'&&(detail.timing?.pending||w.confirmed_at||isLate(w))){
   f.elements.due_time.readOnly=true;f.elements.due_date.readOnly=true;
  }
  if(w?.type==='task'&&(w.status!=='todo'||detail.timing?.pending||isLate(w))){
   f.querySelectorAll('[name="assignee"]').forEach(c=>c.onclick=e=>e.preventDefault());
   $('#wfReviewer').disabled=true;
  }
  const vis=$('#wfVisibility'),rev=$('#wfReviewer');
  vis.disabled=!!w;
  const limit=()=>{
   const permitted=id=>vis.value==='team'||staff.find(s=>s.id===id)?.sensitive?.includes(vis.value);
   const chosen=[];
   f.querySelectorAll('[name="assignee"]').forEach(c=>{
    c.disabled=!permitted(c.value);c.closest('label').hidden=c.disabled||!!(w?.type==='task'&&(w.status!=='todo'||detail.timing?.pending||isLate(w))&&!c.checked);
    if(c.disabled)c.checked=false;
    if(c.checked)chosen.push(c.value);
   });
   if(!w)center.filterRoot(chosen,vis.value);
   for(const opt of rev.options)opt.disabled=!!opt.value&&(!permitted(opt.value)||chosen.includes(opt.value));
   if(rev.selectedOptions[0]?.disabled)rev.value='';
  };
  vis.onchange=limit;
  f.querySelectorAll('[name="assignee"]').forEach(c=>c.onchange=limit);$('#wfType').disabled=!!w;const update=()=>{const task=$('#wfType').value==='task',r=$('#wfRepeat').value;$('#wfTask').hidden=!task;f.elements.due_date.required=task;$('#wfWeekday').parentElement.hidden=r!=='weekly';$('#wfMonthday').hidden=r!=='monthly';f.elements.repeatDay.required=task&&r==='monthly';f.elements.repeatDay.disabled=!task||r!=='monthly';f.elements.due_date.disabled=!task;f.elements.due_time.disabled=!task;f.elements.due_time.required=task;if(!task)vis.value='team';limit();};$('#wfType').onchange=update;$('#wfRepeat').onchange=update;update();
  function restored(data){
   update();
   if(!w&&data.wfRoot?.[0])$('#wfRoot').value=data.wfRoot[0];
   f.elements.due_date.dispatchEvent(new Event('change'));
   $('#wfOptions').open=!!($('#wfRepeat').value||$('#wfGuide')?.value||$('#wfRoot')?.value);
  }
  if(w?.recurrence)$('#wfOptions').open=true;
  const saved=window.MoncDraft?.bind(f,w?'edit-work:'+w.id+':'+w.revision:'new-work',{after:restored,private:()=>vis.value!=='team'});
  f.onsubmit=ev=>{ev.preventDefault();const d=new FormData(f),type=$('#wfType').value,repeat=$('#wfRepeat').value;run(()=>write('work_save',{id:w?.id||'',revision:w?.revision,type,...(!w&&type==='task'?center.values():{}),visibility:vis.value,due_time:d.get('due_time'),title:d.get('title'),body:d.get('body'),assignees:d.getAll('assignee'),reviewer_id:type==='task'?$('#wfReviewer').value:'',due_date:type==='task'?d.get('due_date'):'',recurrence:type==='task'&&repeat?repeat+':'+(repeat==='weekly'?$('#wfWeekday').value:d.get('repeatDay')):'',expected:detail?.group.map(({id,revision})=>({id,revision}))||[]}).then(result=>{saved?.drop();return result;}));};
 }
 const reminderLabels={assigned:'새 업무 배정',day:'마감 하루 전',hour:'마감 1시간 전',unconfirmed:'배정 후 24시간 미확인',review:'검수 요청',review_late:'검수 기한 지남',redo:'재작업 요청',late:'업무 기한 지남',escalate:'24시간 이상 지연',extension:'연장 승인 요청',approved:'연장 승인',denied:'연장 반려'};
 function updateBell(){
  const bell=$('#opBell');
  bell.hidden=!S.work||!['work','today'].includes(S.tab);
  const unread=(S.alerts||[]).filter(a=>!a.read_at).length;
  calendar.updateBell(unread);
  bell.innerHTML=`<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="M5 10a7 7 0 1 1 14 0v4l2 4H3l2-4zm4 10q3 4 6 0M12 1v2"/></svg>업무 알림${unread?`<b>${unread}</b>`:''}`;
 }
 async function getInbox(){
  const n=S.inboxVersion=(S.inboxVersion||0)+1;
  const result=await api('work_inbox');
  if(n===S.inboxVersion){S.alerts=result.items;updateBell();}
 }
 async function openInbox(){
  await getInbox();
  const items=[...S.alerts].sort((a,b)=>Number(!!a.read_at)-Number(!!b.read_at));
  show('업무 알림',`<p class="clock-hint">매일 낮 12시부터 밤 10시까지 새 알림이 도착합니다.</p>
   <ul class="clock-inbox">${items.map(a=>`<li><button data-alert="${a.id}" class="${a.read_at?'':'unread'}">
    <span>${E(reminderLabels[a.kind]||'업무')}<time>${E(stamp(a.available))}</time></span><strong>${E(a.title)}</strong></button></li>`).join('')}</ul>
   ${items.length?'':empty('새로운 업무 알림이 없습니다.')}`);
  dialog.querySelectorAll('[data-alert]').forEach(b=>b.onclick=()=>{
   const a=items.find(x=>x.id===b.dataset.alert);
   run(()=>a.read_at?null:write('work_read',{id:a.id}),async()=>{await getInbox();await workDetail(a.item_id);});
  });
 }
 $('#opBell').onclick=()=>openInbox().catch(e=>message(errorText(e),true));
 // 열어 둔 달력에도 새 배정, 기한 변경, 완료를 반영한다. 화면 이동 전의 응답은 무시한다.
 let syncingTasks=false;
 setInterval(async()=>{
  if(document.hidden||dialog.open||S.loading||!['work','today','calendar'].includes(S.tab))return;
  if(S.work)getInbox().catch(()=>{S.alerts=[];updateBell();});
  if(S.tab!=='calendar'||syncingTasks||$('#calHome').hidden)return;
  syncingTasks=true;
  const previous=S.items,previousEvents=S.events,[start,end]=monthBounds();
  try{
   const [{items},events]=await Promise.all([S.work?workList().catch(()=>({items:previous})):{items:previous},scheduleList(U.shift(start,-7),U.shift(end,7)).catch(()=>previousEvents)]);
   if(previous===S.items&&previousEvents===S.events&&S.tab==='calendar'&&!S.loading&&!dialog.open&&!document.hidden&&!$('#calHome').hidden){
    const changed=JSON.stringify(events)!==JSON.stringify(previousEvents);
    if(changed)S.events=events;
    calendar.syncDeadlines(items,changed);
   }
  }catch{/* 다음 갱신까지 마지막으로 확인한 목록을 유지한다. */}
  finally{syncingTasks=false;}
 },60000);

 function timingPanel(w,info){
  const pending=info.pending;
  const penalties=info.penalties.map(p=>`<div class="clock-charge"><b>${E(name(p.responsible))} · ${p.kind==='review'?'검수':'업무'} 지연</b><strong>−${p.points}점</strong></div>`).join('');
  if(pending)return `${penalties}<section class="clock-pending">
   <strong>기한 연장 요청</strong>
   <p>${E(stamp(pending.requested))} 요청 · ${pending.held?'결정 전까지 감점 보류':'기존 마감 기준 적용'}</p>
   <b>희망 마감 &nbsp; ${E(stamp(pending.proposed))}</b>
   ${pending.reason?`<p>${E(pending.reason)}</p>`:''}
   ${w.author_id===S.me?`<div class="job-review">${button('연장 승인','class="primary" id="extendYes"')}${button('연장 반려','id="extendNo"')}</div>`:''}</section>`;
  if(w.assignee_id!==S.me||!w.author_id||w.archived_at||w.status==='review'||w.status==='done')return penalties;
  return `${penalties}<details id="extendPanel"><summary>마감 기한 연장 요청</summary><form class="ops-form" id="extendForm">
   <div class="job-dates"><label>희망 마감일<input required type="date" name="due_date" min="${U.today()}" value="${U.shift(w.due_date<U.today()?U.today():w.due_date,1)}"></label>
   <label>마감 시각<input required type="time" name="due_time" value="${shortTime(w)}"></label></div>
   <label>요청 사유 (선택)<textarea name="note" maxlength="2000" placeholder="배정자에게 전달할 내용을 적어 주세요."></textarea></label>
   <p class="clock-hint">${E(name(w.author_id))} 님이 승인하면 마감이 변경됩니다. 마감 전 요청은 결정까지 감점을 보류합니다.</p>
   <button class="primary">연장 요청 보내기</button></form></details>`;
 }

 function historyEntry(h){
  const prev=h.before_data||{},next=h.after_data||{};
  const names={work_handover:'담당 인계',work_extend:'기한 연장 요청',work_extend_yes:'기한 연장 승인',work_extend_no:'기한 연장 반려',work_open:'최초 열람',work_confirm:'업무 확인',work_repeat:'반복 업무 생성',recipient_remove:'공지 대상에서 제외',
   work_recognize:'자발 업무 인정',work_archive:next.archived_at?'보관':'복원',work_save:prev.id?'업무 수정':'등록·배정',
   work_transition:next.type==='notice'?'공지 확인':({doing:'진행 시작',review:'검수 요청',done:prev.status==='review'?'승인·완료':'완료',rejected:'반려·재작업 요청',todo:'다시 열기'})[next.status]};
  const lines=[];
  if(next.id){
   if(prev.id)for(const [key,title] of [['title','제목'],['body','내용'],['assignee_id','담당'],['reviewer_id','검수'],['recurrence','반복']]){
    const fmt=v=>v?(key.endsWith('_id')?name(v):v):'없음';
    if(prev[key]!==next[key])lines.push(title+' · '+fmt(prev[key])+' → '+fmt(next[key]));
   }
   if(next.due_date&&(prev.due_date!==next.due_date||shortTime(prev)!==shortTime(next))){
    lines.push('마감 · '+(prev.due_date?prev.due_date+' '+shortTime(prev)+' → ':'')+next.due_date+' '+shortTime(next));
   }
   if(!prev.id)lines.push('담당 · '+name(next.assignee_id));
   if(next.archived_at&&h.action==='work_transition')lines.push('완료와 함께 자동 보관');
  }
  if(h.note)lines.push(h.note);
  if(h.body)lines.push(h.body);
  return `<li><strong>${E(names[h.action]||'댓글')} · ${E(name(h.actor_id))}</strong><time>${E(stamp(h.created_at))}</time>
   ${lines.length?`<p>${E(lines.join('\n'))}</p>`:''}
   ${h.attachment&&/^https:\/\//.test(h.attachment)?`<a href="${E(h.attachment)}" target="_blank" rel="noreferrer noopener">첨부 링크 열기 ↗</a>`:''}</li>`;
 }
 async function workDetail(id){
  const r=await api('work_detail',{id}),w=r.item,manage=S.admin||w.author_id===S.me;
  const task=w.type==='task',active=!w.archived_at,mine=w.assignee_id===S.me;
  const review=task&&w.status==='review'&&w.reviewer_id===S.me;
  const last=r.history.filter(h=>h.action==='work_transition').at(-1);
  const detail=(title,v)=>`<div><dt>${title}</dt><dd>${E(v)}</dd></div>`;
  const move=(to,title)=>button(title,`data-transition="${to}" class="primary"`);
  let actions='';
  if(active){
   if(mine&&w.status==='todo'&&!task)actions=move('done','확인했습니다');
   if(mine&&task&&w.status==='todo')actions=w.confirmed_at?move('doing','진행 시작'):button('확인했습니다','id="jobConfirm" class="primary"');
   if(mine&&w.status==='rejected')actions=move('doing','재작업 시작');
   if(mine&&w.status==='doing')actions=`<label>처리 결과 (선택)<textarea id="jobResult" maxlength="8000" placeholder="완료한 내용을 남겨 주세요."></textarea></label>`+(w.reviewer_id?move('review','검수 요청'):move('done','완료하고 보관'));
   if(review)actions=`<div class="job-review">${move('done','승인하고 보관')}${button('반려','id="jobReturn" aria-expanded="false"')}</div>
    <form class="ops-form" id="jobReject" hidden><label>반려 사유<textarea id="opReject" required maxlength="8000"></textarea></label>
    <div class="job-dates"><label>새 마감일<input type="date" name="date" required min="${U.today()}"></label><label>마감 시각<input type="time" name="time" required value="${shortTime(w)}"></label></div><button class="primary">재작업 요청</button></form>`;
   if(task&&S.admin&&w.status==='done')actions=move('todo','다시 열기');
  }
  const records=[...r.history,...r.comments].reverse().sort((a,b)=>b.created_at.localeCompare(a.created_at));
  const transfer=records.find(h=>h.action==='work_handover');
  const field=transfer?.before_data?.assignee_id!==transfer?.after_data?.assignee_id?'assignee_id':'reviewer_id';
  const previous=transfer&&transfer.after_data[field]===w[field]?transfer.before_data[field]:null;
  const reason=active&&task&&w.status!=='done';
  show(w.title,`<section class="job-detail">
    <div class="job-kicker">${badge(w)} ${active?'':'보관함 · '}${task?E(accessNames[w.visibility]):'직원 공지'} · ${E(name(w.author_id))} 배정</div>
    ${w.body?`<p class="job-body">${E(w.body)}</p>`:''}
    ${previous?`<div class="tm-guide"><strong>${field==='assignee_id'?'업무':'검수'} 인계 · ${E(name(previous))} → ${E(name(w[field]))}</strong>${transfer.note?`<p>${E(transfer.note)}</p>`:''}</div>`:''}
    <dl class="job-meta">${detail('담당자',name(w.assignee_id))}${task?detail('마감',w.due_date+' '+shortTime(w))+detail('검수자',w.reviewer_id?name(w.reviewer_id):'검수 없이 완료')+detail('배정',stamp(w.assigned_at||w.created_at))+(reviewDue(w)?detail('검수 요청',stamp(w.submitted_at))+detail('검수 기한',reviewDue(w)):''):''}
     ${detail('최초 열람',w.first_opened_at?stamp(w.first_opened_at):'열람 전')}${detail('담당자 확인',task?w.confirmed_at?stamp(w.confirmed_at):w.status==='todo'?'미확인':'기록 없음':stamp(w.completed_at))}</dl>
    ${!task?`<h3>받는 사람별 확인</h3>${r.group.map(i=>`<p>${E(name(i.assignee_id))} · ${i.status==='done'?'확인 '+E(stamp(i.completed_at)):'미확인'}</p>`).join('')}`:''}
    ${w.status==='rejected'||(w.status==='review'&&last?.note)?`<div class="job-note"><b>${w.status==='rejected'?'반려 사유':'제출한 결과'}</b><p>${E(last?.note)}</p></div>`:''}
    ${task?center.attachment(w):""}${task&&r.timing?timingPanel(w,r.timing):''}
    ${actions?`<div class="job-actions">${actions}</div>`:''}
    ${manage?`<div class="job-manage">${active?button('내용 수정','id="opEditWork"'):''}${button(active?'보관':'복원','id="opArchiveWork"')}</div>
     ${reason?'<form id="jobArchive" class="ops-form" hidden><label>보관 사유<textarea name="note" required maxlength="8000"></textarea></label><button>사유를 남기고 보관</button></form>':''}`:''}
    <h3>업무 이력 <span>${records.length}</span></h3>
    ${active?`<details><summary>댓글 · 링크 추가</summary><form id="opComment" class="ops-form"><label>댓글<textarea name="body" required maxlength="8000"></textarea></label><label>첨부 링크 (선택)<input name="attachment" type="url" maxlength="2048" pattern="https://.+" placeholder="https://"></label><button>댓글 등록</button></form></details>`:''}
    <ol class="job-log">${records.map(historyEntry).join('')}</ol></section>`);
  const save=(action,p)=>run(()=>write(action,{id,revision:w.revision,...p}),async()=>{await refresh();await workDetail(id);});
  if($('#extendForm'))$('#extendForm').onsubmit=e=>{e.preventDefault();save('work_extend',Object.fromEntries(new FormData(e.target)));};
  for(const [selector,action] of [['#extendYes','work_extend_yes'],['#extendNo','work_extend_no']]){
   if($(selector))$(selector).onclick=()=>save(action,{extension_id:r.timing.pending.id});
  }
  if($('#jobConfirm'))$('#jobConfirm').onclick=()=>save('work_confirm',{});
  dialog.querySelectorAll('[data-transition]').forEach(b=>b.onclick=()=>save('work_transition',{to:b.dataset.transition,note:$('#jobResult')?.value.trim()||''}));
  if($('#jobReturn')){
   const form=$('#jobReject');
   $('#jobReturn').onclick=()=>{form.hidden=!form.hidden;$('#jobReturn').setAttribute('aria-expanded',String(!form.hidden));
    $('#jobReturn').textContent=form.hidden?'반려':'반려 취소';
    dialog.querySelector('[data-transition="done"]').hidden=!form.hidden;
    if(!form.hidden)$('#opReject').focus();};
   form.onsubmit=e=>{e.preventDefault();const d=new FormData(form);save('work_transition',{to:'rejected',note:$('#opReject').value.trim(),due_date:d.get('date'),due_time:d.get('time')});};
  }
  if(manage){
   if(active)$('#opEditWork').onclick=()=>editWork(r);
   const archive=note=>save('work_archive',{restore:!active,note});
   $('#opArchiveWork').onclick=()=>{if(!reason)return archive('');$('#jobArchive').hidden=false;$('#jobArchive textarea').focus();};
   if(reason)$('#jobArchive').onsubmit=e=>{e.preventDefault();archive($('#jobArchive textarea').value.trim());};
  }
  if($('#opComment'))$('#opComment').onsubmit=e=>{e.preventDefault();save('work_comment',Object.fromEntries(new FormData(e.target)));};
 }

 $('#opsClose').onclick=close;$('#opsRefresh').onclick=refresh;
 document.addEventListener('click',ev=>{
  const b=ev.target.closest('button');if(!b)return;
  const safe=fn=>Promise.resolve().then(fn).catch(e=>message(errorText(e),true));
  if(b.dataset.scheduleView){changeView(b.dataset.scheduleView);return;}
  if(center.click(b,safe))return;
  team.click(b,safe,render);
  if(b.id==='tmArchive'){safe(openArchive);return;}
  if(b.dataset.scope){
   S.scope=b.dataset.scope;S.assignee='';S.filters=false;S.date=U.today();searchJobs('');return;
  }
  if(b.dataset.tab){
   if(b.dataset.tab===S.tab)return;
   location.hash=b.dataset.tab;
  }
  if(b.dataset.work)safe(()=>workDetail(b.dataset.work));
  if(b.dataset.event)safe(()=>eventDetail(S.events.find(e=>e.id===b.dataset.event)));
  if(b.dataset.jump){S.person='';S.date=b.dataset.jump;S.view='day';rememberSchedule();refresh();return;}
  if(b.dataset.day){
   S.date=b.dataset.day;rememberSchedule();render();
   if(S.view!=='week'&&matchMedia('(max-width:900px)').matches) $('.tm-agenda')?.scrollIntoView({block:'nearest'});
  }
  if(b.dataset.batch)batch(b.dataset.batch);
  if(b.id==='opAddEvent')safe(()=>editEvent());if(b.id==='opAddWork')editWork();
  if(['opPrev','opNext','opToday'].includes(b.id)){if(b.id==='opToday')S.date=U.today();else{const dir=b.id==='opPrev'?-1:1;S.date=U.shift(S.date,dir*(S.view==='week'?7:1));}rememberSchedule();refresh();}
 });
 document.addEventListener('click',ev=>{const m=$('.wk-actions[open]');if(m&&!m.contains(ev.target))m.open=false;});
 document.addEventListener('keydown',ev=>{const m=$('.wk-actions[open]');if(m&&ev.key==='Escape'){m.open=false;m.querySelector('summary').focus();}});
 document.addEventListener('change',ev=>{
  const t=ev.target;if(t.dataset.pick){if(t.checked)S.selected.add(t.dataset.pick);else S.selected.delete(t.dataset.pick);$('#opSelected').textContent=S.selected.size+'건 선택';return;}
  if(t.id==='tmWho'){S.person=t.value;render();return;}
  const keys={opView:'view',opDate:'date',opCategory:'category',opScope:'scope',opStatus:'status',opAssignee:'assignee',opWeeks:'weeks'};
  if(t.id==='opDate'&&!t.value)return;
  if(keys[t.id]){S[keys[t.id]]=t.value;if(['opDate','opView','opWeeks'].includes(t.id))rememberSchedule();if(['opDate','opView'].includes(t.id))refresh();else render();}
  if(t.id==='opMonth'&&t.value){S.date=t.value+'-01';refresh();}if(t.id==='opArchived'){S.archived=t.checked;refresh();}
 });

 function entryDate(view){
  if(view!=='calendar'&&view!=='schedule')return U.today();
  const {calendarDate:day,scheduleView:mode,detail,slotWeeks}=history.state||{};
  S.calendarWeek=view==='calendar'&&mode==='week';
  S.view=view==='schedule'&&mode==='slots'?'slots':detail&&mode==='staff'?'day':'week';
  S.weeks=[4,8,12].includes(Number(slotWeeks))?Number(slotWeeks):8;
  S.person='';S.category='전체';S.eventFilter=false;
  return /^\d{4}-\d\d-\d\d$/.test(day)?day:U.today();
 }
 window.addEventListener('hashchange',()=>{
  const view=location.hash.slice(1)||(S.schedule?'calendar':'today');
  if(!S.me||dialog.open||view===S.tab)return;
  if(view==='staff'&&!canOpen(view))history.replaceState(history.state,'','#'+S.tab);
  if(canOpen(view)){
   const previous=scheduleView()?S.date:null;
   S.tab=view;S.bulk=false;S.archived=false;S.date=entryDate(view);
   if(previous&&scheduleView()&&!history.state?.calendarDate)S.date=previous;
   refresh();
  }
 });
 window.addEventListener('pageshow',e=>{if(e.persisted&&!dialog.open&&S.me)refresh();});
 function canOpen(view){
  return view==='today'||(view==='calendar'&&S.schedule)||(view==='content'&&S.content)||(view==='schedule'&&S.schedule)||(view==='work'&&S.work)||
    (view==='sales'&&typeof S.management==='boolean'&&S.work)||(['learn','report'].includes(view)&&S.work&&!S.researcher)||(view==='staff'&&S.staff_admin===true&&S.staff_profiles===true);
 }
 async function init(){try{if(!await MONC.requireSession()||!await MONC.requireConsent())return;Object.assign(S,await api('bootstrap'));window.MoncDraft?.identify(S.me);$('#opsIdentity').textContent=name(S.me);$('#opsAdmin').hidden=!S.management;
  $('#opsSchool').hidden=!(S.plan_class||S.register||S.teacher);
  // 다른 관리 화면의 알림 버튼도 기존 업무 알림 창을 연다. 새로고침 시 중복으로 열지 않는다.
  const inbox=location.hash==='#inbox'&&S.work;
  if(inbox)history.replaceState(history.state,'','#work');
  const view=location.hash.slice(1);
  if(canOpen(view))S.tab=view;
  else if(!view&&S.schedule)S.tab='calendar';
  else if(view==='staff')history.replaceState(history.state,'','#'+S.tab);
  S.date=entryDate(S.tab);
  window.StaffNav?.paint(S,S.tab);
  $('#opsApp').hidden=false;window.MoncHub?.staff();await refresh();
  if(inbox&&S.tab==='work')await openInbox();
 }catch(e){message(errorText(e),true);}}
 document.addEventListener('visibilitychange',()=>{if(!document.hidden&&!dialog.open&&S.me&&S.tab!=='content')refresh();});
 init();
})();
