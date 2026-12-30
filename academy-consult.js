// 상담 기록은 이 화면에서만 열고 브라우저 저장소나 주소에 적지 않는다.
window.MONC_CONSULT=({box,btn,esc,choices,wrap,save,apiCall,today,channels,roles,courseLabel})=>{
 const labels={high:'높음',medium:'보통',low:'낮음'};
 const dateAt=t=>t?new Intl.DateTimeFormat('ko-KR',{timeZone:'Asia/Seoul',month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit',hour12:false}).format(new Date(t)):'';
 function appointment(t){
  const d=t.slice(0,10),stamp=t.slice(11,16);
  return (d===today()?'오늘':Number(d.slice(5,7))+'/'+Number(d.slice(8)))+' '+stamp;
 }
 function stage(x){
  if(x.closed)return '상담 종료';
  if(x.refunded)return '전액 환불';
  if(x.partial)return '부분 환불';
  if(x.paid)return '등록 완료';
  if(x.registered)return roles[x.method]+' 확인';
  if(x.final)return '반 배정';
  if(x.next)return appointment(x.next);
  return '상담 중';
 }
 const line=items=>items.filter(Boolean).map(esc).join(' · ');
 function row(x,s){
  const live=!x.closed&&!x.paid;
  const title=x.contact||x.student||x.code;
  const canRead=s.consult;
  const meta=line([channels[x.channel],x.phone_end?'•••• '+x.phone_end:'',x.owner||x.opened]);
  const billing=line([x.course, x.final&&courseLabel(x),x.final&&'최종 상담 '+x.final,x.registrar&&'배정 '+x.registrar,x.verified&&'확인 '+x.verified]);
  const next=x.next?.slice(0,10);
  const tone=next?(next<today()?'late':'reserved'):x.paid?'settled':'';
  const info=`<span class="cs-name">${esc(title)}</span><span class="cs-desc">${meta}</span>
    ${x.snippet?'<span class="cs-preview">'+esc(x.snippet)+'</span>':''}
    ${billing?'<span class="cs-desc">'+billing+'</span>':''}
    ${x.receipt?'<span class="cs-desc">'+esc(x.receipt)+' · 잔액 '+Number(x.balance).toLocaleString('ko-KR')+'원</span>':''}`;
  let action='';
  if(live){
   if(!x.final&&s.consult)action=btn('등록 진행','final',x.id);
   if(x.final&&s.register)action=btn(x.registered?'배정 수정':'회원 연결','assign',x.id);
   if(x.registered&&s[x.method])action+=btn('결제 확인','paid',x.id);
   if(!canRead&&x.can_close)action+=btn('종료','close',x.id);
  }
  if(x.paid&&s.refund&&x.balance>0)action=btn('환불 기록','refund',x.id);
  return `<li class="cs-row">
    <div class="ct-case"><span class="cs-badge ${tone}">${esc(stage(x))}</span></div>
    ${canRead?`<button class="cs-person" type="button" data-term="record" data-id="${esc(x.id)}" aria-label="${esc(title)} 상담 기록">${info}</button>`:`<div class="cs-person">${info}</div>`}
    ${action?`<div class="cs-step">${action}</div>`:''}</li>`;
 }
 function list(s,filters,apply){
  const f=filters.filter, pages=filters.offset||s.cases.length>50;
  const tabs=[['open','진행 중'],...(s.consult?[['scheduled','예약']]:[]),['all','전체']];
  box.innerHTML=`<section class="cs">
   <header class="ct-head"><h2>${window.frameElement?.studentCard?'연결된 상담·결제':'상담·결제'}</h2>${s.consult&&!window.frameElement?.studentCard?btn('＋ 새 상담','inquiry','',true):''}</header>
   <div class="cs-controls">
    <div class="cs-tabs" role="group" aria-label="상담 목록">${tabs.map(([k,t])=>`<button type="button" data-scope="${k}" aria-pressed="${k===f}">${t}</button>`).join('')}</div>
    <form id="ctSearch" role="search" autocomplete="off">
     <input name="query" type="search" maxlength="50" aria-label="상담 검색" value="${esc(filters.query)}" placeholder="${s.consult||s.register?'이름 또는 상담번호':'상담번호'}">
     <button title="검색" aria-label="검색"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="10.5" cy="10.5" r="6.7"/><path d="m16 16 5 5"/></svg></button>
    </form>
   </div>
   <ul class="cs-rows">${s.cases.slice(0,50).map(x=>row(x,s)).join('')||`<li class="cs-empty">${filters.query?'일치하는 상담이 없습니다.':f==='scheduled'?'예약된 상담이 없습니다.':f==='open'?'진행 중인 상담이 없습니다.':'아직 상담 기록이 없습니다.'}</li>`}</ul>
   ${pages?`<div class="ct-actions">${filters.offset?btn('이전','prev'):''}${s.cases.length>50?btn('다음','next'):''}</div>`:''}
   ${s.simple&&(s.manage_roster??s.register)?'<a class="cs-direct" href="#term">이미 결제한 재학생은 반별 명단에서 추가하기 →</a>':''}
  </section>`;
  const form=box.querySelector('#ctSearch');
  const search=filter=>apply({query:form.elements.query.value.trim(),filter,offset:0});
  form.onsubmit=wrap(()=>search(f));
  form.oninput=wrap(()=>{if(filters.query&&!form.elements.query.value)return search(f)});
  for(const b of box.querySelectorAll('[data-scope]'))b.onclick=wrap(()=>search(b.dataset.scope));
 }
 const kinds={open:'첫 상담',record:'상담 기록',done:'연락 완료',cleared:'예약 해제',schedule:'예약 변경',update:'정보 수정'};
 const extra=[['school','학교'],['major','전공'],['age','나이'],['gpa','학점'],['source','몬크를 알게 된 경로']];
 function background(r,edit){
  const data=r.background||{};
  if(!edit&&!Object.keys(data).length)return '';
  return `<details class="cs-extra"><summary>추가 정보</summary><div class="cs-pair">
   ${extra.map(([key,label])=>edit?`<label>${label}<input name="${key}" maxlength="80" value="${esc(data[key])}"></label>`
    :data[key]?`<div><b>${label}</b> ${esc(data[key])}</div>`:'').join('')}
   </div></details>`;
 }
 function history(r){
  return `<aside class="cs-log"><h3>상담 이력</h3>
   ${r.history.length?r.history.map(n=>`<article><strong>${esc(n.by)}</strong> <time>${esc(dateAt(n.when))}</time>
     ${n.note?`<p>${esc(n.note)}</p>`:''}
     ${!n.note||n.kind!=='record'?`<span>${esc(kinds[n.kind])}${n.next?' · '+esc(appointment(n.next))+' '+esc(n.assigned):''}</span>`:''}</article>`).join(''):'<p>이전에 남긴 상담 메모가 없습니다.</p>'}
  </aside>`;
 }
 async function editor(s,x){
  const r=x?await apiCall('consult_detail',{id:x.id}):{};
  if(x&&r.revision!==x.revision)throw Error('stale_case');
  const live=!x||!x.paid&&!x.closed;
  const title=x?(x.contact||x.student||x.code):'새 상담';
  const head=`<header class="ct-head"><h2 tabindex="-1">${esc(title)}</h2>${btn('목록','back')}</header>`;
  const phone=r.phone?`<a class="cs-call" href="tel:${esc(r.phone)}">${esc(r.phone.replace(/^(01\d)(\d{3,4})(\d{4})$/,'$1-$2-$3'))}</a>`:'';
  const summary=x?`<p class="cs-meta">${line([channels[x.channel],x.owner||x.opened])} ${phone}</p>`:'';
  if(!live){
   box.innerHTML=`<section class="cs">${head}${summary}<p>${line([stage(x),x.code,r.likelihood&&'등록 가능성 '+labels[r.likelihood]])}</p>${background(r,false)}${history(r)}</section>`;
   return;
  }
  const team=s.team||[];
  const assignee=team.some(t=>t.id===r.assigned)?r.assigned:s.self;
  const channel=x?.channel||'etc';
  const showSchedule=!x?.final;
  const contact=`<div class="cs-pair">
      <label>이름 또는 닉네임 <em>필수</em><input name="name" maxlength="50" placeholder="예. 이지우" required pattern=".*\\S.*" value="${esc(r.name||x?.student)}"></label>
      <label>연락처<input name="phone" inputmode="tel" type="tel" maxlength="20" value="${esc(r.phone)}" placeholder="선택"></label>
     </div>
     <fieldset class="cs-choice"><legend>문의 경로</legend>${['kakao','naver','visit','etc'].map(k=>`<label><input type="radio" name="channel" value="${k}" ${channel===k?'checked':''}><span>${esc(channels[k])}</span></label>`).join('')}</fieldset>`;
  box.innerHTML=`<section class="cs">
    ${head}${summary}
    <div class="cs-grid ${x?'':'cs-new'}">
    <form class="cs-form" id="ctForm" autocomplete="off">
     ${x?`<details class="cs-contact" ${!r.name?'open':''}><summary>기본 정보</summary>${contact}${background(r,true)}<small>상담번호 ${esc(x.code)} · 접수 ${esc(x.opened)}</small></details>`:contact}
     ${x?.next?`<div class="cs-reminder"><strong>${esc(appointment(x.next))} 예약</strong><button type="button" data-clear>연락 완료</button></div>`:''}
     <label>${x?'새 메모':'상담 메모'}<textarea name="note" maxlength="3000" rows="2" placeholder="문의 내용이나 다음에 안내할 내용"></textarea></label>
     ${showSchedule?`<details class="cs-schedule">
      <summary>${r.next?'예약 변경':'상담 예약 · 다시 연락'}</summary>
      <label>날짜와 시간<input type="datetime-local" name="next" value="${esc(r.next)}"></label>
      <small>저장하면 담당자 달력에 자동으로 표시됩니다.</small>
      <div class="cs-assignee"><label>담당자<select name="assigned">${choices(team.map(t=>[t.id,t.name+(t.id===s.self?' (나)':'')]),assignee)}</select></label>
      <button type="button" data-reset>예약 지우기</button></div>
     </details>`:''}
     ${x?'':background(r,true)}
     <label class="cs-likely">등록 가능성<select name="likelihood">${choices([['','미정'],...Object.entries(labels)],r.likelihood||'')}</select></label>
     <button class="ac-primary" id="ctSubmit">${x?'기록 저장':'상담 저장'}</button>
     ${x?.can_close?btn('상담 종료','close',x.id):''}
    </form>
    ${x?history(r):''}
    </div></section>`;
  const form=box.querySelector('#ctForm');
  const fields=form.elements;
  let contacted=false;
  if(showSchedule){
   const when=fields.next,clear=form.querySelector('[data-reset]'),done=form.querySelector('[data-clear]');
   const check=()=>{
    clear.hidden=!when.value;
    if(done){
     const message=form.querySelector('.cs-reminder strong');
     message.textContent=when.value?appointment(when.value)+' 예약':contacted?'연락 완료로 저장합니다':'예약을 해제합니다';
     done.textContent=when.value?'연락 완료':'되돌리기';
    }
   };
   when.oninput=()=>{contacted=false;check();};check();
   clear.onclick=()=>{contacted=false;when.value='';check();when.focus();};
   if(done)done.onclick=()=>{contacted=!!when.value;when.value=when.value?'':r.next;check();};
  }
  const original=new URLSearchParams(new FormData(form)).toString();
  const changed=()=>original!==new URLSearchParams(new FormData(form)).toString();
  form.addEventListener('invalid',e=>{const d=e.target.closest('details');if(d)d.open=true;},true);
  form.onsubmit=wrap(async()=>{
    const data=Object.fromEntries(new FormData(form));
    if(x&&!changed()){form.elements.note.focus();throw Error('consult_unchanged');}
    if(x)Object.assign(data,{id:x.id,revision:x.revision});
    if(contacted)data.contacted=true;
    if(!showSchedule)Object.assign(data,{assigned:assignee,next:r.next||''});
    await save('consult_save',data,x?'상담 기록을 저장했습니다.':'새 상담을 저장했습니다.');
  });
  return ()=>!changed()||confirm('저장하지 않은 상담 내용을 두고 이동할까요?');
 }
 return {list,editor};
};
