// 과정별 편성과 상담부터 결제 확인까지. 실제 결제 수단을 호출하지 않는다.
(function(){
 'use strict';
 const today=()=>new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Seoul'}).format(new Date());
 const day=d=>new Intl.DateTimeFormat('ko-KR',{month:'long',day:'numeric',weekday:'short',timeZone:'Asia/Seoul'}).format(new Date(d+'T00:00:00+09:00'));
 const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const $=id=>document.getElementById(id);
 const tracks={regular:'객실 정규반',short:'단기반',one3:'1대1 · 3회',one6:'1대1 · 6회',ke20:'KE20',pilot:'운항승무원',care:'올케어'};
 const counts={regular:8,one3:3,one6:6,ke20:4,care:8};
 const courseLabel=x=>x.months?x.months+'개월':tracks[x.track]||'';
 const choices=(rows,v)=>rows.map(([k,t])=>`<option value="${esc(k)}" ${k===v?'selected':''}>${esc(t)}</option>`).join('');
 const btn=(t,key,id='',primary=false)=>`<button type="button" data-term="${key}" data-id="${esc(id)}" class="${primary?'ac-primary':''}">${esc(t)}</button>`;
 const minutes=k=>k==='one3'||k==='one6'?90:120;
 const period=t=>{
  const end=t.lessons.find(x=>x.end)?.end;
  const m=+t.time.slice(0,2)*60 + +t.time.slice(3,5)+minutes(t.track);
  return t.time.slice(0,5)+'–'+(end?end.slice(0,5):Math.floor(m/60)+':'+String(m%60).padStart(2,'0'));
 };
 const lessons=t=>[...t.lessons,...(t.pauses||[]).filter(d=>d>=t.starts).map(d=>({day:d,pause:'일정 변경'}))].sort((a,b)=>a.day.localeCompare(b.day));
 const caption=t=>`<p class="ac-meta">${esc(t)}</p>`;
 function agenda(t){
  const list=lessons(t),next=list.find(x=>!x.pause&&x.day>=today());
  return `<ol class="ct-days">${list.map(x=>x.pause?
   `<li class="ct-pause"><span>휴강</span><time>${day(x.day)}</time><b>${x.pause==='일정 변경'?'한 주 연기':esc(x.pause)+' · 한 주 연기'}</b></li>`:
   `<li class="${next===x?'ct-next':''}"><span>${x.seq}회</span><time>${day(x.day)}</time><b>${esc(x.subject)}</b><em>${esc(x.teacher)}</em></li>`).join('')}</ol>`;
 }
 function student(t){
  const el=$('acMyTerm');if(!el)return;
  el.hidden=!t;if(!t){el.innerHTML='';return;}
  const now=new Intl.DateTimeFormat('sv-SE',{hour:'2-digit',minute:'2-digit',timeZone:'Asia/Seoul'}).format(new Date());
  const next=t.lessons.find(x=>x.day>today()||x.day===today()&&x.end.slice(0,5)>now);
  el.innerHTML=`<div class="ct-hero"><small>${next?'다음 수업 · '+next.seq+'회':t.lessons.length+'회 수업 종료'}</small><strong>${next?day(next.day)+' · '+period(t):'수강 기록'}</strong>
   <span>${next?esc(next.subject)+' · '+(next.teacher==='미배정'?'담당 미정':esc(next.teacher)+' 선생님'):''}</span></div>
   <details><summary>전체 시간표 <span>수강 만료 ${esc(t.ends)}</span></summary>${agenda(t)}</details>`;
 }
 const messages={student_not_active:'재학생 자격을 확인할 수 없습니다. 명단을 다시 열어 주세요.',book_preview_changed:'로그북이 변경됐습니다. 시간표 미리보기를 다시 눌러 과제를 확인해 주세요.',check_students:'학생과 수강 기간, 기존 결제 여부를 확인해 주세요.',request_conflict:'등록 상태가 바뀌었습니다. 반 명단을 다시 확인하세요.',template_changed:'다른 선생님이 공통 과제를 변경했습니다. 이 반만 적용하려면 공통 저장 체크를 해제하세요.',already_started:'이미 과제가 배정됐습니다. 반 관리에서 확인하세요.',incomplete_weeks:'1~7회차 안내와 형식을 확인하세요.',no_days:'과제를 배정할 수 있는 평일이 남아 있지 않습니다.',common_curriculum:'정규반 공통 과목이 변경되었습니다. 다시 불러와 주세요.',expiry_short:'마지막 수업일까지 포함하는 수강 만료일이 필요합니다. 휴강 시에도 기존 만료일은 유지됩니다.',private_full:'이미 다른 학생과 연결된 1대1 수업입니다.',invalid_timetable:'화~토요일, 12~20시 시작으로 과정과 회차를 확인해 주세요.',class_finished:'마지막 수업이 끝난 반입니다. 첫 수업일과 수업 횟수를 확인해 주세요.',future_class:'첫 수업일을 확인해 주세요.',invalid_skip:'개강 후 2회부터 중 아직 시작하지 않은 수업을 선택해 주세요.',teacher_busy:'같은 시간에 강사 일정이 있습니다. 요일·시각 또는 강사를 바꿔 주세요.',rooms_full:'해당 시간에 두 수업이 이미 편성돼 있습니다.',teacher_away:'담당 강사의 휴무·외근·근무 시간과 겹칩니다.',slots_changed:'편성이 변경됐습니다. 반별 명단을 다시 열어 주세요.',nothing_to_fill:'비어 있는 과목이나 담당자를 하나 이상 입력하세요.',teacher_required:'과목은 40자 이내로 입력하고 배정할 경우 활동 중인 선생님을 선택하세요.',calendar_missing:'2027년 말까지 공휴일 검수가 끝났습니다. 이후 수업은 달력 갱신이 필요합니다.',preview_changed:'편성이 바뀌었습니다. 미리보기를 다시 확인해 주세요.',duplicate_code:'이미 등록된 상담번호입니다.',stale_case:'다른 직원이 처리했습니다. 목록을 새로고침해 주세요.',duplicate_sale:'이미 연결된 거래번호입니다. 기존 실적을 확인해 주세요.',already_assigned:'같은 반의 등록 내역이 있습니다.',invalid_sale:'원거래 번호와 결제일, 금액을 확인해 주세요.',refund_invalid:'환불 가능 잔액을 다시 확인해 주세요.',invalid_term:'수업이 종료되었거나 선택할 수 없는 반입니다.',member_unavailable:'회원 상태를 다시 확인해 주세요.',forbidden:'이 작업을 할 수 있는 담당 권한이 필요합니다.'};
 function desk({api,reload,guideAccess,openWork,openArchive}){
  const box=$('ctBody'),tools=$('ctTools'),notice=$('ctNotice');
  const guide=guideAccess&&window.MONC_GUIDE?.({api,box,esc,status:(...args)=>status(...args)});
  if(guide)tools.querySelector('[data-view="guide"]').hidden=false;
  const query=new URLSearchParams(location.search);
  const card=window.frameElement?.studentCard;
  let appointment=query.get('appointment');
  let startNew=query.get('new')==='1',requested=query.get('course');
  let state,tab='',selected=requested||'',draft=null,filters={offset:0,query:'',filter:'open'},version=0,busy=false,retry;
  if(card){
   document.body.classList.add('in-student-card');
   filters.filter='all';
   window.studentCanLeave=async()=>{
    if(busy)return false;
    if($('acBook')){await $('bkExit')?.onclick?.();return !$('acBook')}
    if(page?.leave&&await page.leave()===false)return false;
    return true;
   };
  }
  // 방문 기록에는 화면 번호만 둔다. 입력값과 학생 정보는 이 탭의 메모리에만 남긴다.
  const pages=new Map();
  let page,serial=Date.now(),queued=false,settling=null;
  function remember(view,child='',push=true){
   const parent=child?page:null;
   const next={id:++serial,view,child,parent,selected,depth:parent?parent.depth+1:0};
   const url=location.pathname+location.search+(view?'#'+view:'');
   if(push&&page){
    for(const id of pages.keys())if(id>page.id)pages.delete(id);
   }
   next.url=url;
   if(parent)parent.cached=true;
   if(child)next.state=state;
   pages.set(next.id,next);
   history[push?'pushState':'replaceState']({school:next.id},'',url);
   page=next;
   return next;
  }
  function detail(key){
   const p=remember(tab,key);
   p.nodes=Array.from(box.childNodes);
   return p;
  }
  function back(){
   if(page?.parent)history.back();
   else paint();
  }
  // 저장을 마친 편성·결제 화면에는 다시 제출할 수 있는 양식을 남기지 않는다.
  async function finish(){
   if(page?.depth){
    const depth=pages.get(history.state?.school)?.depth||0;
    while(page.parent){pages.delete(page.id);page=page.parent;}
    page.selected=selected;
    if(depth)await new Promise(resolve=>{settling=resolve;history.go(-depth);});
   }
   draft=null;
   await load();
  }
  const apiCall=(a,p={})=>api('term_'+a,card&&a==='board'&&p.desk==='consult'?{...p,card_member:card.member}:p);
  const selectedTerm=()=>state.terms.find(t=>t.course_id===selected)||state.terms[0];
  const channels={naver:'네이버',kakao:'카카오톡',visit:'방문',etc:'기타'};
  const roles={card:'카드',transfer:'계좌이체',consult:'상담',refund:'환불'};
  const status=(text,error=false)=>{notice.className=error?'ac-notice ac-error':'ac-notice';notice.textContent=text;};
  Object.assign(messages,{consult_unchanged:'새 메모를 적거나 정보를 바꾼 후 저장해 주세요.',consult_phone:'연락처는 숫자 8~15자리로 입력해 주세요.',consult_time:'예약 날짜와 시간을 확인해 주세요.',consult_owner:'담당자의 상담 권한이 변경되었습니다. 목록을 다시 열어 주세요.',consult_invalid:'이름과 상담 내용을 확인해 주세요.'});
  function wrap(fn){
   return async e=>{
    if(e?.type==='submit')e.preventDefault();
    if(busy)return;
    busy=true;status('');
    box.setAttribute('aria-busy','true');
    try{await fn(e);}
    catch(err){status(messages[err.message]||'처리하지 못했습니다. 입력과 최신 상태를 확인해 주세요.',true);notice.scrollIntoView({block:'nearest'});}
    finally{busy=false;box.removeAttribute('aria-busy');if(queued){queued=false;sync();}}
   };
  }
  function mode(k){
   tab=k;version++;window.StaffNav?.change(k==='guide'?'class':k);
   document.title=(k==='students'?'재학생 통합 관리':k==='intake'?'상담·결제':k==='term'?'반별 명단':k==='guide'?'로그북 양식':'수업 피드백')+' — MONC 몬크';
   document.querySelector('.ac-intro h1').textContent=k==='students'?'재학생 통합 관리':k==='intake'?'상담·결제':'수업 운영';
   document.querySelector('.ac-intro p').textContent=k==='term'?'반을 선택해 학생과 과제를 관리하세요.':k==='intake'?'최종 상담부터 반 배정과 결제 확인까지 관리합니다.':'담당 반의 제출물을 확인하고 피드백을 남겨 주세요.';
   for(const b of tools.querySelectorAll('button'))b.setAttribute('aria-pressed',String(b.dataset.view===k));
   $('ctPanel').hidden=!tab;$('acTools').hidden=!!tab||($('acPlan').hidden&&$('acRegister').hidden);
   $('acAdmin').hidden=true;$('acFeedbackList').hidden=!!tab||!$('acCourse').value;$('acUsage').hidden=!!tab;if($('learnUsage'))$('learnUsage').hidden=!!tab||!$('learnUsage').firstChild;
   $('acPlan').setAttribute('aria-expanded','false');$('acRegister').setAttribute('aria-expanded','false');
   if(!k)box.replaceChildren();
  }
  function paint(){
   if(tab==='term')schedule();
   if(tab==='intake')cases();
  }
  async function load(){
   const v=++version;
   if(tab==='students'){await students.load();return;}
   if(tab==='guide'&&guide){await guide.open();return;}
   const result=await apiCall('board',tab==='term'?{show_names:true,direct_books:true,filter:'open'}:{...filters,desk:'consult'});
   if(v!==version)return;
   state=result;
   state.teachers??=[];
   if(tab==='intake'&&appointment&&consult&&state.consult_ready){
    const target=appointment;appointment=null;
    cases();
    const found=await apiCall('board',{desk:'consult',filter:'scheduled',appointment:target});
    const x=found.cases.find(c=>c.id===target);
    if(!x){status('이미 처리했거나 담당자가 바뀐 예약입니다.');return;}
    state=found;
    const leave=await consult.editor(state,x);
    const entry=detail('record');
    entry.confirmLeave=entry.leave=leave;
    box.scrollIntoView({block:'start'});
    return;
   }
   if(tab==='term'&&startNew){startNew=false;if(state.plan){schedule();create();detail('new');return;}}
   if(tab==='term'&&requested){const found=state.terms.find(t=>t.course_id===requested);requested=null;
    if(state.simple&&regular&&found?.track==='regular'&&found.teach&&!found.tasks&&!found.book_linked&&query.get('setup')==='tasks'){schedule();await regular.open('tasks',found);detail('tasks');return;}
    if(!found){box.innerHTML=caption('이 일정에 연결된 반이 없거나 열람 권한이 없습니다.')+btn('전체 시간표','back');return;}}
   paint();
  }
  async function save(a,p,ok){
   const key=JSON.stringify([a,p]);
   if(!retry||retry.key!==key)retry={key,id:crypto.randomUUID()};
   const res=await apiCall(a,{...p,request_id:retry.id});retry=null;
   if(a==='create'&&!draft?.skip)$('ctPlan')?.draft?.drop();
   if(a==='inquiry'||a==='final')$('ctForm')?.draft?.drop();
   if(a==='create'){selected=res.course_id;if(res.practice?.count)ok='반을 개설하고 매일 과제 '+res.practice.count+'건을 자동 배정했습니다.';await reload();mode('term');}
   if(a==='inquiry'||(a==='consult_save'&&!p.id)){filters={offset:0,query:'',filter:'open'};}
   if(a==='paid')filters={offset:0,query:p.code,filter:'all'};
   if(a==='consult_save'){
    // 기록은 이미 저장됐다. 목록 갱신 실패를 재접수로 이어지지 않게 한다.
    box.replaceChildren();
    try{await finish();}
    catch{
     box.innerHTML=btn('목록 다시 열기','refresh');
     status('상담은 저장됐습니다. 목록만 다시 열어 주세요.',true);return;
    }
   }else await finish();
   status(ok);notice.scrollIntoView({block:'nearest'});
  }
  const shortDay=d=>Number(d.slice(5,7))+'월 '+Number(d.slice(8,10))+'일';
  function picker(t){
   return '<div id="ctPick" role="group" aria-label="반 선택">'+state.terms.map(x=>{
    const n=x.enrolled??x.roster?.length??x.roster_names?.length;
    return `<button type="button" data-course-id="${esc(x.course_id)}" aria-pressed="${x.course_id===t.course_id}"><span>${esc(x.title)}</span>${n==null?'':'<small>'+n+'명</small>'}</button>`;
   }).join('')+'</div>';
  }
  function schedule(){
   const t=selectedTerm();
   box.innerHTML=`<header class="ct-head"><h2>내 반</h2>${state.plan?btn('새 반 편성','new','',true):''}</header>
    ${t?`${picker(t)}
     <div class="ct-overview">
      <strong>매주 ${'일월화수목금토'[new Date(t.starts+'T12:00:00Z').getUTCDay()]}요일 · ${period(t)} <span>(${minutes(t.track)}분)</span></strong>
      <span>${tracks[t.track]||tracks.regular} · ${t.lessons.filter(l=>!l.pause).length}회 · ${shortDay(t.starts)} – ${shortDay(t.lessons.at(-1).day)}${t.valid_until?' · <span style="white-space:nowrap">만료 '+esc(t.valid_until)+'</span>':''}</span>
     </div>
     ${regular&&state.simple&&(t.track==='regular'||Array.isArray(t.roster||t.roster_names))?regular.panel(t,state.manage_roster??state.register):''}
     ${state.plan?'<div class="ct-manage">'+(t.lessons.some(l=>!l.staff||l.subject==='과목 미정')?btn('과목·담당자 채우기','fill'):'')+(t.lessons.some(x=>x.seq>1&&x.day>=today())?btn('휴강 일정 변경','pause'):'')+'</div>':''}<details class="rs-lessons"><summary>수업 일정 · 담당 선생님</summary>${agenda(t)}${caption('공휴일과 휴강은 이후 수업을 한 주씩 미룹니다. '+(t.valid_until?'지정한 수강 만료일은 유지됩니다.':'수강 만료일은 실제 개강일 기준입니다.'))}</details>`:
     `<div class="ct-empty"><h3>아직 편성된 수업이 없습니다.</h3>${caption(state.plan?'과목과 담당자는 나중에 정해도 됩니다.':'담당하는 수업이 이곳에 표시됩니다.')}</div>`}`;
   if(t){
    page.selected=selected=t.course_id;
    regular?.connectBooks(t);
    $('ctPick').onclick=e=>{
     const b=e.target.closest('[data-course-id]');
     if(!b||b.dataset.courseId===selected||busy)return;
     selected=b.dataset.courseId;schedule();
     $('ctPick').querySelector('[aria-pressed=true]').focus({preventScroll:true});
    };
   }
  }
  function fillSlots(t){
   box.innerHTML=`<header class="ct-head"><h2>과목·담당자 채우기</h2>${btn('취소','back')}</header>
    <p class="rs-info">${esc(t.title)} · 정해진 회차만 입력하세요. 기존 과제와 제출 기록은 유지됩니다.</p>
    <form id="ctFill"><div class="ct-slots">${t.lessons.map(l=>`<div>
     <b>${l.seq}회</b>
     ${l.subject==='과목 미정'?`<input aria-label="${l.seq}회 과목" maxlength="40" placeholder="과목 미정">`:`<span>${esc(l.subject)}</span>`}
     ${l.staff?`<span>${esc(l.teacher)}</span>`:`<select aria-label="${l.seq}회 담당자">${choices([['','미배정'],...state.teachers.map(x=>[x.id,x.name])])}</select>`}
    </div>`).join('')}</div>
    <div class="ac-actions"><button class="ac-primary">시간표에 반영</button></div></form>`;
   $('ctFill').onsubmit=wrap(async()=>{
    const slots=Array.from(box.querySelectorAll('#ctFill .ct-slots>div'),el=>({
     subject:el.querySelector('input')?.value.trim()||'',staff:el.querySelector('select')?.value||''
    }));
    await save('fill',{course_id:t.course_id,revision:t.revision,slots},'수업 시간표와 담당자 일정을 반영했습니다.');
   });
   box.scrollIntoView({block:'start'});
  }
  function create(){
   const recent=k=>state.terms.find(t=>(t.track||'regular')===k);
   box.innerHTML=`<header class="ct-head"><h2>새 반 편성</h2>${btn('목록','back')}</header>
    <form id="ctPlan"><div class="ct-fields"><label>과정<select name="track">${choices(Object.entries(tracks))}</select></label>
    <label id="ctCount">수업 횟수<select name="count">${choices(Array.from({length:8},(_,i)=>[i+1,i+1+'회']),8)}</select></label>
    <label id="ctEnd">수강 만료일<input name="valid_until" type="date"></label></div>
    <div id="ctRule"></div><div class="ct-fields"><label>반 이름<input name="title" placeholder="예시 · 화요일 오후반" required maxlength="96"></label>
    <label>첫 수업일<input name="starts" type="date" required min="2026-01-01" max="2027-12-31"></label>
    <label>시작 시각<input name="time" type="time" min="12:00" max="20:00" required value="14:00"></label></div>
    <p class="rs-info">진행 중인 반은 실제 개강일을 입력하세요. 지난 과제는 자동으로 제외됩니다.</p>
    <p id="ctLength" class="ac-meta"></p>
    <details class="rs-lessons" id="ctOptional"><summary id="ctAssignTitle">과목·담당자 지정 (선택)</summary>
    <div id="ctCopy"></div><div class="ct-slots" id="ctSlots"></div></details>
    <div class="ac-actions"><button class="ac-primary">시간표 미리보기</button></div></form><div id="ctPreview"></div>`;
   const inputs=$('ctPlan').elements;
   const fromCalendar=query.get('date');
   if(query.get('new')==='1'&&/^\d{4}-\d\d-\d\d$/.test(fromCalendar||'')&&fromCalendar>=inputs.starts.min&&fromCalendar<=inputs.starts.max){
    inputs.starts.value=fromCalendar;query.delete('date');
   }
   function fields(reset,copy=false){
    const k=inputs.track.value,regular=k==='regular',source=recent(k);
    if(reset)inputs.count.value=counts[k]||source?.lessons.length||1;
    const fixed=!!counts[k];
    inputs.count.disabled=fixed;
    $('ctCount').hidden=fixed;
    inputs.valid_until.required=!regular;
    inputs.valid_until.disabled=regular;
    $('ctEnd').hidden=regular;
    $('ctLength').textContent='화~토요일 주 1회 · '+minutes(k)+'분 · 공휴일 휴강, 대체공휴일 수업';
    $('ctRule').innerHTML=caption(regular?'공통 과목과 승준로그북이 자동 연결됩니다. 담당자는 나중에 정해도 됩니다.':
      ['one3','one6'].includes(k)?counts[k]+'회 수업 · 기초발성 훈련 자동 배정':
      (fixed?counts[k]+'회 수업 · ':'')+'마지막 수업일까지 포함해 만료일을 지정하세요. 정규반 자동 과제와 무료 자료, 등록 점수는 적용되지 않습니다.');
    const subjects=regular&&state.regular_subjects?.length===8?state.regular_subjects:null;
    $('ctSlots').classList.toggle('ct-fixed',!!subjects);
    $('ctAssignTitle').textContent=subjects?'8주 공통 과목 · 담당자 지정 (선택)':'과목·담당자 지정 (선택)';
    $('ctCopy').innerHTML=caption('비워 둔 항목은 개설 후 반별 명단에서 채울 수 있습니다.')+(source?'<button type="button" id="ctRecent">최근 반 편성 불러오기</button>':'');
    if(source)$('ctRecent').onclick=()=>{
     fields(true,true);$('ctPlan').dispatchEvent(new Event('input',{bubbles:true}));
    };
    const previous=reset?[]:Array.from($('ctSlots').children,row=>({subject:row.querySelector('input').value,staff:row.querySelector('select').value}));
    $('ctSlots').innerHTML=Array.from({length:+inputs.count.value},(_,i)=>{
     const x=previous[i]||(copy?source?.lessons[i]:null);
     if(subjects){
      const subject=esc(subjects[i]);
      return `<div><b>${i+1}주차</b><span>${subject}</span><input type="hidden" name="subject" value="${subject}"><select aria-label="${i+1}주차 ${subject} 담당 선생님" name="staff">${choices([['','미배정'],...state.teachers.map(t=>[t.id,t.name])],x?.staff)}</select></div>`;
     }
     return `<div><b>${i+1}회</b><input aria-label="${i+1}회 과목" name="subject" ${regular&&source?'readonly':''} placeholder="과목 미정" maxlength="40" value="${esc(x?.subject==='과목 미정'?'':x?.subject)}"><select aria-label="${i+1}회 강사" name="staff">${choices([['','미배정'],...state.teachers.map(t=>[t.id,t.name])],x?.staff)}</select></div>`;
    }).join('');
   }
   inputs.track.onchange=()=>fields(true);
   inputs.count.onchange=()=>fields(false);
   fields(true);
   const planForm=$('ctPlan');
   planForm.oninput=()=>{
    $('ctPreview').replaceChildren();draft=null;
    for(const p of pages.values())if(p.child==='preview'&&p.nodes.includes(planForm))p.invalid=true;
    if(page.child==='preview'&&!page.editing){page.editing=true;history.back();}
   };
   window.MoncDraft?.bind(planForm,'new-class',{
    prepare(data){
     inputs.track.value=data.track[0];fields(true);
     if(!inputs.count.disabled&&data.count?.[0]){inputs.count.value=data.count[0];fields(false);}
    },
    discard:()=>planForm.oninput()
   });
   $('ctPlan').onsubmit=wrap(async e=>{
    const f=new FormData(e.target);
    await preview({track:f.get('track'),valid_until:f.get('valid_until'),title:f.get('title'),starts:f.get('starts'),time:f.get('time'),slots:f.getAll('subject').map((subject,i)=>({subject,staff:f.getAll('staff')[i]}))});
   });
  }
  async function preview(p){
   const plan=await apiCall('preview',p);
   const skip=!!p.skip;
   const auto=plan.practice;
   const past=plan.lessons.filter(l=>!l.pause&&l.day<today()).length;
   const next=plan.lessons.find(l=>!l.pause&&l.day>=today());
   const progress=!skip&&past&&next?`<div class="ct-hero" id="ctRunning"><small>진행 중인 반 · 총 ${plan.sessions||8}회</small><strong>${day(next.day)} · ${next.seq}회차${next.day===today()?' (오늘)':''}</strong><span>${day(plan.starts)} 개강 · 어제까지 ${past}회</span></div>`:'';
   draft={...p,preview:plan.lessons,...(auto?{book_revision:auto.revision}:{})};
   const summary=auto?.count?auto.weeks.join('·')+'주차 매일 과제 '+auto.count+'건이 반 개설과 동시에 배정됩니다.':auto?.revision?'로그북을 연결합니다. 자동 배정할 과제는 없습니다.':'저장된 로그북 양식이 없어 자동 배정할 과제가 없습니다.';
   const target=skip?box:$('ctPreview');
   target.innerHTML=`<header class="ct-head"><h2>${skip?'휴강 후 시간표':'편성 확인'}</h2>${skip?btn('취소','back'):''}</header>${progress}
    <strong>${esc(plan.title)} · ${period(plan)}${plan.valid_until?' · 만료 '+esc(plan.valid_until):''}</strong>${agenda(plan)}
    ${!skip&&['one3','one6'].includes(plan.track)?'<p class="rs-info">첫 수업 다음 날부터 마지막 수업 전날까지 평일 기초발성 훈련을 자동 배정합니다.</p>':auto?`<p class="rs-info" id="ctPractice">${esc(plan.track==='regular'&&!skip?'평일 기초발성 훈련을 자동 배정합니다. '+(auto.count?summary:auto.revision?'승준로그북도 함께 연결됩니다.':''):summary)}</p>`:''}
    ${caption(skip?'휴강일 이후 일정과 연결된 매일 과제를 함께 미룹니다. 수강 만료일과 기존 수동 과제는 유지됩니다.':'확정하면 '+(plan.sessions||8)+'회가 팀 일정에 표시됩니다. 미정인 과목과 담당자는 반별 명단에서 채울 수 있습니다.')}
    ${btn(skip?'휴강 확정':(plan.sessions||8)+'회 편성 확정','confirm','',true)}`;
   const step=page.child==='preview'?page:detail(skip?'skip':'preview');
   step.draft=draft;
   if(!skip)step.preview=Array.from(target.childNodes);
   target.scrollIntoView({block:'start'});
  }
  function cases(){
   if(state.consult_ready&&consult){
    return consult.list(state,filters,async f=>{filters=f;await load();});
   }
   const link=state.simple&&(state.manage_roster??state.register)?'<p class="rs-info">이미 결제한 정규반·1:1 학생은 <a href="#term">반별 명단 → 학생 추가</a>에서 바로 등록하세요.</p>':'';
   const row=x=>{
    const step=x.closed?'종료':x.refunded?'전액 환불':x.partial?'부분 환불':x.paid?'등록 완료':x.registered?roles[x.method]+' 확인':x.final?'반 배정':'상담 중';
    let actions='';
    if(!x.closed&&!x.paid){
     if(!x.final&&state.consult)actions+=btn('최종 상담','final',x.id);
     if(x.final&&state.register)actions+=btn(x.registered?'배정 수정':'회원 연결','assign',x.id);
     if(x.registered&&state[x.method])actions+=btn('결제 확인','paid',x.id,true);
     if(x.can_close)actions+=btn('종료','close',x.id);
    }
    if(x.paid&&state.refund&&x.balance>0)actions+=btn('환불 기록','refund',x.id);
    return `<li><div><div class="ct-case"><span>${esc(step)}</span><strong>${esc(x.code)}</strong></div>
      ${caption([channels[x.channel],day(new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Seoul'}).format(new Date(x.created))),'접수 '+x.opened,x.final?'최종 '+x.final:''].filter(Boolean).join(' · '))}
      ${x.final?caption([x.student,x.course,courseLabel(x),roles[x.method],x.registrar?'배정 '+x.registrar:'',x.verified?'확인 '+x.verified:''].filter(Boolean).join(' · ')):''}
      ${x.receipt?caption(x.receipt+' · 잔액 '+x.balance.toLocaleString('ko-KR')+'원'):''}</div><div class="ct-actions">${actions}</div></li>`;
   };
   box.innerHTML=`<header class="ct-head"><h2>상담·결제</h2>${state.consult?btn('상담 접수','inquiry','',true):''}</header>
    ${link}
    <form id="ctSearch"><select aria-label="조회 범위" name="filter">${choices([['open','진행 중'],['all','전체 내역']],filters.filter)}</select>
     <input name="query" aria-label="상담번호" maxlength="40" placeholder="상담번호" value="${esc(filters.query)}"><button>조회</button></form>
    <ul class="ct-cases">${state.cases.slice(0,50).map(row).join('')||'<li class="ct-empty">조회된 상담이 없습니다.</li>'}</ul>
    <div class="ct-actions">${filters.offset?btn('이전','prev'):''}${state.cases.length>50?btn('다음','next'):''}</div>
    ${caption('상담 접수 → 최종 상담 → 회원과 반 연결 → 결제 확인 순서로 등록됩니다.')}`;
   $('ctSearch').onsubmit=wrap(async e=>{filters={...Object.fromEntries(new FormData(e.target)),offset:0};await load();});
  }
  function form(k,x){
   const labels={inquiry:'상담 접수',final:'최종 상담',assign:'회원과 반 연결',paid:'결제 확인',refund:'환불 기록',close:'상담 종료'};
   const start=`<header class="ct-head"><h2>${labels[k]}</h2>${btn('취소','back')}</header>`;
   let body='',cta='',done='';
   if(k==='inquiry'){
    body=`<label>문의 경로<select name="channel">${choices(Object.entries(channels))}</select></label>
     <label>상담번호<input name="code" required minlength="3" maxlength="40" pattern="[-a-zA-Z0-9_]{3,40}" placeholder="예시 · K-1024"></label>
     ${caption('연락처나 이름 대신 중복되지 않는 번호를 사용하세요. 영문·숫자·하이픈·밑줄만 사용할 수 있습니다.')}`;
    cta='접수하기';done='상담을 접수했습니다.';
   }
   if(k==='final'){
    body=`${caption('등록을 성사시킨 본인이 확인해 주세요. 결제가 확인되면 현재 계정에 실적이 연결됩니다.')}
     <label>과정<select name="months" required><option value="">기간 선택</option><option value="6">6개월 · 7점</option><option value="12">1년 · 9점</option>${choices(Object.entries(tracks).slice(1).map(([k,v])=>[k,v+' · 점수 제외']))}</select></label>
     <label>결제 방식<select name="method" required><option value="">결제 방식 선택</option><option value="card">카드 단말기</option><option value="transfer">계좌이체</option></select></label>`;
    cta='내가 최종 상담한 건으로 확정';done='최종 상담자를 기록했습니다. 학생 등록 담당자가 회원과 반을 연결할 수 있습니다.';
   }
   if(k==='assign'){
    const terms=state.terms.filter(t=>(t.track||'regular')===(x.track||'regular')&&t.lessons.at(-1).day>=today());
    if(!terms.length){box.innerHTML=start+caption('먼저 '+(tracks[x.track]||tracks.regular)+' 시간표를 편성해 주세요.');return;}
    body=`<label>편성된 반<select name="course_id" required>${choices([['','반 선택'],...terms.map(t=>[t.course_id,t.title+' · '+t.starts+' '+t.time.slice(0,5)+(t.valid_until?' · 만료 '+t.valid_until:'')])])}</select></label>
     <label>회원 이름 또는 이메일</label><div class="ct-find"><input id="ctFind" aria-label="회원 이름 또는 이메일" minlength="2" required>${btn('회원 찾기','lookup')}</div>
     <label>몬크 회원<select name="member_id" required id="ctMember"><option value="">먼저 검색해 주세요</option></select></label>
     ${caption(!x.months?'이름과 이메일, 반의 만료일을 대조하세요. 결제 확인 후 수강할 수 있습니다.':'이름과 이메일을 대조하세요. 결제 확인 후 실제 개강일부터 '+x.months+'개월간 수강할 수 있습니다.')}`;
    cta='회원과 반 연결';done='회원과 반을 연결했습니다. '+roles[x.method]+' 담당자의 결제 확인을 기다립니다.';
   }
   if(k==='paid'){
    body=`${caption('실제 '+roles[x.method]+' 결제가 완료된 건만 기록하세요. 이 화면에서 돈이 이동하지 않습니다.')}
     <label>원거래 번호<input name="receipt" pattern="[-A-Za-z0-9_]{3,80}" maxlength="80" placeholder="개인정보·카드번호 입력 금지" required></label>
     <label>결제일<input name="paid_on" type="date" required value="${today()}" max="${today()}"></label>`;
    cta='수강 등록과 실적 반영';done='수강 등록과 최종 상담자 실적을 함께 반영했습니다.';
   }
   if(k==='refund'){
    body=caption(x.receipt+' · 잔액 '+x.balance.toLocaleString('ko-KR')+'원')+caption('실제 환불을 마친 뒤 기록하세요. 전액 환불 시 등록 점수를 회수하며 수강 권한은 유지됩니다.');
    cta='환불 실적 반영';done='환불 실적을 반영했습니다. 수강 권한은 유지됩니다.';
   }
   if(k==='refund'||k==='paid')body+=`<label>${k==='paid'?'결제':'이번 환불'} 금액 · 원<input name="amount" required type="number" min="1" max="${x.balance||1000000000}"></label>`;
   if(k==='close'){body=caption('등록하지 않은 상담을 종료합니다. 전체 내역에 기록이 남습니다.');cta='상담 종료';done='상담을 종료했습니다.';}
   box.innerHTML=start+`<form id="ctForm">${x?caption([x.contact,x.code,x.course,x.final?courseLabel(x):'',x.final?'최종 상담 '+x.final:''].filter(Boolean).join(' · ')):''}${body}
    <div class="ac-actions"><button class="ac-primary" id="ctSubmit">${cta}</button></div></form>`;
   if(k==='assign'){
    $('ctFind').value=x.contact||'';
    $('ctFind').oninput=()=>{$('ctMember').innerHTML='<option value="">다시 검색해 주세요</option>';};
   }
   if(k==='inquiry'||k==='final')window.MoncDraft?.bind($('ctForm'),k+(x?':'+x.id+':'+x.revision:''));
   $('ctForm').onsubmit=wrap(async e=>{
    const data=Object.fromEntries(new FormData(e.target));
    if(k==='final'&&tracks[data.months]){data.track=data.months;data.months=0;}
    if(x)Object.assign(data,{id:x.id,revision:x.revision,sale_version:x.sale_version,code:x.code});
    await save(k,data,done);
   });
  }
  tools.hidden=false;
  document.querySelector('.ac-intro h1').textContent='수업 운영';
  const allowed=k=>['term','intake','students','',...(guide?['guide']:[])].includes(k);
  function urlView(){const k=location.hash.slice(1);return allowed(k)?k:'';}
  async function renderPage(p){
   const same=tab===p.view;
   page=p;selected=p.selected;draft=p.draft||null;
   mode(p.view);
   if(tab==='students'&&p.restore){await p.restore();return;}
   if(p.nodes){
    state=p.state;
    if(box.firstChild!==p.nodes[0])box.replaceChildren(...p.nodes);
    if(p.child==='new')$('ctPreview').replaceChildren();
    if(p.preview)$('ctPreview').replaceChildren(...p.preview);
    if(p.child==='preview')$('ctPreview').scrollIntoView({block:'start'});
    else if(p.child==='new'&&!$('ctPlan').contains(document.activeElement))$('ctPlan').scrollIntoView({block:'start'});
    return;
   }
   if(tab){
    if(tab==='term'&&p.cached&&p.reload){p.cached=false;}
    if(same&&state&&tab==='term'&&p.cached){paint();return;}
    box.innerHTML=caption('불러오는 중…');await load();
   }else{
    const chosen=p.course||(state?.terms?.some(t=>t.course_id===selected&&t.teach)?selected:null);
    if(chosen&&Array.from($('acCourse').options).some(o=>o.value===chosen))$('acCourse').value=chosen;
    if($('acCourse').value&&!p.restore)$('acCourse').dispatchEvent(new Event('change'));
    if(p.restore)await p.restore();
   }
  }
  async function change(view,course){
   if(!allowed(view)||view===tab&&!page.child)return;
   if(page.confirmLeave&&!page.confirmLeave())return;
   if(tab==='students'&&page.leave&&await page.leave()===false)return;
   if(tab==='guide'&&!guide.leave())return;
   const p=remember(view);p.course=course;
   await renderPage(p);
  }
  tools.onclick=wrap(async e=>{
   const b=e.target.closest('[data-view]');if(!b)return;
   if(page.child&&tab===b.dataset.view){history.go(-page.depth);return;}
   await change(b.dataset.view);
  });
  // 상단 메뉴와 본문 링크도 동일한 탭 전환 규칙을 사용한다.
  document.addEventListener('click',e=>{
   const a=e.target.closest('#staffNav a,#academy a[href^="#"]');
   if(!a||e.defaultPrevented||e.button||e.metaKey||e.ctrlKey||e.shiftKey||e.altKey)return;
   const url=new URL(a.href),view=url.hash.slice(1);
   if(url.pathname!==location.pathname||!allowed(view))return;
   e.preventDefault();
   if(page.child&&view===tab){if(!busy)history.go(-page.depth);return;}
   wrap(()=>change(view))();
  });
  const sync=wrap(async()=>{
   const next=pages.get(history.state?.school);
   if(next===page)return;
   if((tab==='guide'&&!guide.leave())||(page.leave&&await page.leave()===false)){
    history.pushState({school:page.id},'',page.url);
    return;
   }
   const p=next||remember(urlView(),'',false);
   if(p.invalid){history.back();return;}
   await renderPage(p);
  });
  window.addEventListener('popstate',()=>{
   if(settling){const done=settling;settling=null;done();return;}
   if(history.state?.school===page.id){
    if(history.state.moncStudentBook&&!$('acBook'))page.reopenBook?.();
    return;
   }
   if(busy){queued=true;return;}
   sync();
  });
  // 기존 수업 도구와 제출물 편집기는 각자의 저장·종료 절차를 유지한다.
  window.MONC_DESK_HISTORY={
   open(key,restore,leave){
    if(page.child===key)return;
    const p=remember(tab,key);p.restore=restore;p.leave=leave;p.course=$('acCourse').value;
   },
   book(reopen){page.reopenBook=reopen;},
   back(key){if(page.child!==key)return false;back();return true;}
  };
  const consult=window.MONC_CONSULT?.({box,btn,esc,choices,wrap,save,apiCall,today,channels,roles,courseLabel});
  async function lookup(){
   const query=$('ctFind').value.trim();if(query.length<2){status('두 글자 이상 입력해 주세요.',true);return;}
   const {items}=await api('members',{query});
   if($('ctFind').value.trim()!==query)return;
   $('ctMember').innerHTML=choices([['',items.length?'이름과 이메일을 확인해 주세요':'일치하는 회원이 없습니다'],...items.map(m=>[m.id,m.name+' · '+m.email])]);
  }
  const act=wrap(async e=>{
   const b=e.target.closest('[data-term]');if(!b)return;
   const {term:k,id}=b.dataset;
   if(k==='new'){create();detail(k);}
   else if(k==='fill'&&state.plan){fillSlots(selectedTerm());detail(k);}
   else if(k==='task-add'){
    const t=selectedTerm();
    if(!t?.teach||!Array.from($('acCourse').options).some(o=>o.value===t.course_id))throw Error('forbidden');
    page.reload=true;await change('',t.course_id);
    const card=$('acTaskForm').closest('details');card.open=true;
    $('acTaskTitle').focus({preventScroll:true});card.scrollIntoView({block:'center'});
   }
   else if(regular&&state.simple&&['roster','tasks','feedback'].includes(k)){
    await regular.open(k,selectedTerm());
    if(k!=='feedback')detail(k);
   }
   else if(k==='back')back();
   else if(k==='refresh')await load();
   else if(k==='pause'){
    const t=selectedTerm();
    box.innerHTML='<header class="ct-head"><h2>휴강 일정 변경</h2>'+btn('취소','back')+'</header>'+caption(t.title+' · 휴강할 수업을 선택하세요. 개강일은 유지됩니다.')+
      '<select aria-label="휴강할 수업" id="ctPause">'+choices(t.lessons.filter(x=>x.seq>1&&x.day>=today()).map(x=>[x.day,x.seq+'회 · '+day(x.day)+' · '+x.subject]))+'</select><div class="ac-actions">'+btn('변경 내용 확인','skip','',true)+'</div>';
    const pause=detail(k);
    $('ctPause').onchange=()=>{for(const p of pages.values())if(p.parent===pause)p.invalid=true;};
   }
   else if(k==='skip'){const t=selectedTerm();await preview({course_id:t.course_id,revision:t.revision,skip:$('ctPause').value});}
   else if(k==='confirm'&&draft)await save('create',draft,draft.skip?'휴강을 반영했습니다.':'수업과 팀 일정을 등록했습니다.');
   else if(k==='next'||k==='prev'){filters.offset+=k==='next'?50:-50;await load();}
   else if(k==='lookup')await lookup();
   else if(consult&&state.consult_ready&&(k==='inquiry'||k==='record')){
    const x=state.cases.find(c=>c.id===id);
    if(k==='record'&&!x)throw Error('stale_case');
    const leave=await consult.editor(state,x);
    const entry=detail(k);
    entry.confirmLeave=entry.leave=leave;
    box.querySelector('h2').focus({preventScroll:true});
    box.scrollIntoView({block:'start'});
   }else{
    if(k==='close'&&page.confirmLeave&&!page.confirmLeave())return;
    const x=state.cases.find(c=>c.id===id);
    form(k,x);detail(k);
    if(k==='assign'&&$('ctFind')&&x.contact?.trim().length>=2)await lookup();
   }
  });
  box.onclick=e=>{if(e.target.closest("[data-term]"))act(e);};
  const regular=window.MONC_REGULAR?.({api,box,esc,day,btn,wrap,save,load:finish,status,change});
  const students=window.MONC_STUDENTS?.({api,box,esc,wrap,openWork,
   archive:(c,name)=>openArchive(c,name,box),
   assign:async(t,member)=>{
    await regular.open('roster',t,member);
    detail('roster');
   }
  });
  const initial=urlView(),entry=location.hash;
  if(startNew||query.has('setup')||appointment){
   const clean=new URL(location.href);
   clean.searchParams.delete('appointment');
   clean.searchParams.delete('new');clean.searchParams.delete('setup');clean.searchParams.delete('date');
   history.replaceState(null,'',clean);
  }
  remember(initial,'',false);
  if(entry==='#follow'){page.url+='#follow';history.replaceState({school:page.id},'',page.url);}
  if(initial)wrap(()=>renderPage(page))();
 }
 globalThis.MONC_TERM={desk,student};
})();
