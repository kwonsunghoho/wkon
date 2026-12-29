// 정규반 반복 훈련. 제출·피드백은 내 수업의 기존 편집기에서 처리한다.
(()=>{
 'use strict';
 const esc=s=>String(s??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;').replaceAll("'",'&#39;');
 const day=d=>d?.slice(5,10).replace('-','.')||'';
 const wave='<svg viewBox="0 0 164 68" aria-hidden="true" class="vt-wave">'+[5,12,8,17,29,13,19,9,25,42,32,16,8,26,47,61,39,17,32,20,14,26,45,31,16,20,9,14,23,15,8,5,11].map((h,i)=>'<rect x="'+i*5+'" y="'+(34-h/2)+'" width="3" height="'+h+'" rx="1.5" fill="currentColor"/>').join('')+'</svg>';
 const icon=(kind)=>'<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linejoin="round" stroke-linecap="round" aria-hidden="true">'+({
 mic:'<rect x="9" y="2" width="6" height="13" rx="3"/><path d="M5 11a7 7 0 0014 0M12 18v4M9 22h6"/>',
 trophy:'<path d="M6 3h12v5a6 6 0 0 1-12 0ZM6 5H2q0 6 5 6m11-6h4q0 6-5 6m-5 3v6m-4 1h8"/>',
 check:'<path d="m4 12 5 5L20 6"/>',play:'<path fill="currentColor" d="M7 5v14l11-7z"/>'
 }[kind]||'')+'</svg>';
 const task=(tid,eid)=>'data-task-id="'+esc(tid)+'" data-enr="'+esc(eid)+'"';
 const audio=x=>x.kind==='audio';
 const latest=(x,eid)=>x.latest?'<button class="vt-link" '+task(x.latest,eid)+'>'+icon('play')+(audio(x)?'최근 녹음':'최근 제출')+'</button>':'';
 function student(courses){
  return courses.map(c=>(c.training||[]).map(x=>{
   const done=x.graduated, ready=x.task&&!x.closed&&!done, sent=x.sent_today;
   const status=done?'훈련 졸업':x.closed?'훈련 종료':sent?'오늘 제출 완료':ready?'오늘 23:59 마감':x.next?'다음 훈련 '+day(x.next):'오늘은 쉬는 날';
   return `<section class="vt-card${done?' vt-awarded':''}">
    <div class="vt-above"><span>${esc(c.title)}</span><b>${status}</b></div>
    <div class="vt-main"><div><h2>${done?icon('trophy'):''}${esc(x.title)}${done?' 졸업':''}</h2>
     <p>${done?day(done)+' 졸업 · 총 '+x.sent+'회 제출':x.closed?'누적 '+x.sent+'회 제출':'월–금 · 누적 '+x.sent+'회 제출'}</p></div>${audio(x)?wave:''}</div>
    ${done?'<blockquote>'+esc(x.note||'기초부터 꾸준히 연습한 기록을 남겼어요. 앞으로 이 과제는 제출하지 않아도 돼요.')+'</blockquote>':''}
    ${ready?'<button class="vt-cta" '+task(x.task,c.id)+'>'+icon(sent?'check':audio(x)?'mic':'play')+(sent?'오늘 제출한 과제 보기':audio(x)?'오늘의 녹음 제출':'오늘의 과제 제출')+'</button>':''}
    ${x.latest&&(!ready||!sent)?'<div class="vt-foot">'+latest(x,c.id)+'<span>'+(x.feedback?'최근 피드백 '+day(new Date(x.feedback).toLocaleDateString('sv-SE',{timeZone:'Asia/Seoul'})):'')+'</span></div>':''}
   </section>`;
  }).join('')).join('');
 }
 function teacher(d){
  const groups=new Map();
  for(const s of d.students)for(const x of s.training||[]){
   if(!groups.has(x.code))groups.set(x.code,[]);
   groups.get(x.code).push({s,x});
  }
  return Array.from(groups.values()).map(rows=>{
   const complete=rows.filter(r=>r.x.graduated).length;
   const today=rows.filter(r=>!r.x.graduated&&r.x.task&&!r.x.closed);
   return `<section class="vt-board"><header><div><h2>${esc(rows[0].x.title)}</h2><p>월–금 · 23:59 마감</p></div>${wave}</header>
    <div class="vt-numbers"><span>훈련 중 <b>${rows.filter(r=>!r.x.graduated&&!r.x.closed).length}명</b></span><span>오늘 제출 <b>${today.filter(r=>r.x.sent_today).length}/${today.length}명</b></span><span>졸업 <b>${complete}명</b></span></div>
    <ul>${rows.map(({s,x})=>{
     const done=x.graduated;
     const status=done?'졸업':x.closed?'종료':x.sent_today?'제출 완료':x.task?'제출 전':'예정';
     return `<li><div class="vt-person"><strong>${esc(s.name)}</strong><span class="vt-tag ${done?'is-done':x.sent_today?'is-sent':''}">${status}</span></div>
     <div class="vt-detail">누적 ${x.sent}회 <span>·</span> 제출률 ${x.rate==null?'집계 전':x.rate+'%'}</div>
     ${latest(x,s.id)||'<span class="vt-empty">제출 내역 없음</span>'}
     ${x.closed?'':`<button class="vt-change" data-trainee="${esc(s.id)}" data-training="${esc(x.code)}">${done?'훈련 재개':'졸업 처리'}</button>`}</li>`;
    }).join('')}</ul>
    <p class="vt-help">제출률은 어제까지 마감된 과제를 기준으로 하며 지각 제출을 포함합니다.</p></section>`;
  }).join('');
 }
 function bind(hub,d,cid,api,refresh,valid){
  for(const b of hub.querySelectorAll('[data-trainee]'))b.onclick=()=>{
   const s=d.students.find(y=>y.id===b.dataset.trainee),x=s.training.find(y=>y.code===b.dataset.training),done=!!x.graduated;
   const dlg=document.createElement('dialog');
   dlg.className='vt-dialog';dlg.setAttribute('aria-labelledby','vtTitle');
   dlg.innerHTML=`<form><small>${esc(x.title)} · 누적 ${x.sent}회</small>
    <h2 id="vtTitle">${esc(s.name)} 학생 ${done?'훈련 재개':'졸업 처리'}</h2>
    <p>${done?'오늘부터 다시 과제를 받습니다. 쉬었던 기간은 미제출로 집계하지 않습니다.':'오늘부터 이 과제만 종료됩니다. 기존 제출 기록과 피드백은 유지됩니다.'}</p>
    ${done?'':'<label>학생에게 남길 말 <span>선택</span><textarea name="note" maxlength="300" rows="3" placeholder="잘한 점과 앞으로의 연습 방향을 적어 주세요."></textarea></label>'}
    <p role="alert"></p><footer><button type="button">취소</button><button type="submit">${done?'다시 시작':'졸업 확정'}</button></footer></form>`;
   document.body.append(dlg);
   let busy=false,saved=false;
   dlg.onclose=()=>dlg.remove();
   dlg.oncancel=e=>{if(busy)e.preventDefault();};
   const [cancel,save]=dlg.querySelectorAll('button');
   cancel.onclick=()=>dlg.close();
   dlg.querySelector('form').onsubmit=async ev=>{
    ev.preventDefault();if(busy||!valid())return;
    cancel.disabled=save.disabled=busy=true;
    try{
     if(!saved){
      const result=await api('training_change',{course_id:cid,enrollment:s.id,training:x.code,version:x.version,
       decision:done?'resume':'graduate',note:dlg.querySelector('textarea')?.value.trim()||''});
      if(!result?.ok)throw Error('unknown');
      saved=true;
     }
     if(valid())await refresh();
     dlg.close();
     if(valid()){
      const target=[...hub.querySelectorAll('[data-trainee]')].find(el=>el.dataset.trainee===s.id&&el.dataset.training===x.code);
      target?.focus({preventScroll:true});
     }
    }catch(error){
     cancel.disabled=busy=false;save.disabled=false;
     const stale=error.message==='conflict';
     dlg.querySelector('[role=alert]').textContent=saved?'저장됐습니다. 목록을 다시 불러와 주세요.':stale?'처리 상태가 변경됐습니다. 명단을 다시 확인해 주세요.':'저장하지 못했습니다. 권한과 연결을 확인해 주세요.';
     if(saved||stale){saved=true;save.textContent='다시 불러오기';}
    }
   };
   dlg.showModal();
  };
 }
 window.MONC_TRAINING={student,teacher,bind};
})();
