// 운영의 신청 기록을 읽기 전용으로 표시한다. 검색과 기수·회차 선택은 신청·결제 필터와 분리한다.
'use strict';
window.MoncProgramRosters = {init({
  admin,rememberAdminView,esc,fmtDate,appPaid,appFree,appIsUnpaid,appChOnly,appMatchesLecture,appScheduleEntries,
  label,rounds,lecture,applications,online
}) {
  if (!admin?.id || admin.role !== 'admin') return;
  const dialog = document.createElement('dialog');
  dialog.id = 'programRoster';
  dialog.setAttribute('aria-labelledby','prTitle');
  document.body.append(dialog);
  const find = selector => dialog.querySelector(selector);
  let source, ticket=0, sessionValid=true;
  const sessionId = admin.id;
  if(history.state?.programRoster){
    const state={...history.state};delete state.programRoster;history.replaceState(state,'');
  }
  const states = ['전체','완료','대기','취소·환불'];
  function status(a, unconfirmed) {
    const s = a.payment_status;
    if (a.refunded || s==='refunded') return [3,'환불'];
    if (['cancelled','canceled','failed'].includes(s)) return [3,s==='failed'?'결제 실패':'취소'];
    if (s==='partial_refunded') return [3,'부분 환불'];
    if (s==='refund_required') return [3,'취소 확인 중'];
    if (unconfirmed && (appPaid(a)||appFree(a))) return [2,'기수 미확정'];
    if (a.wonder_included) return [1,'원더몬크 포함'];
    if (appFree(a)) return [1,'무료'];
    if (appPaid(a)) return [1,'결제 완료'];
    return [2,!a._onlineOrder && !a.payment_id && appIsUnpaid(a)?'미입금':'결제 대기'];
  }
  function build(target, rows) {
    const {program, code, course} = target;
    const l = target.lecture && lecture(target.lecture);
    const options = new Map(), list=[];
    const slots=l?l._slots||[]:[];
    const schedule=l && {
      slotsByLecture:new Map([[l.id,slots]]),slots:new Map(slots.map(s=>[s.id,s])),
      lectures:new Map([[l.id,l]]),warning:!Array.isArray(l._slots)
    };
    if (l) for (const s of slots) {
      const entry=appScheduleEntries({lecture_id:l.id,slot_id:s.id},l.id,schedule)[0];
      if (entry) options.set(entry.key,entry.schedule);
    }
    if (program==='round') for (const r of rounds()) {
      if (r.challenge===code) options.set(String(r.round),r.round+'기');
    }
    for (const a of rows) {
      const parts = new Map();
      let pending=false;
      if (program==='round') {
        if (a.lecture_id) continue;
        for (const c of appChOnly(a)) {
          if (c.challenge!==code) continue;
          const choice=a.challenge_starts?.[code];
          const round=String(choice?.selected?.round || c.round || choice?.booked || '');
          pending=!!(choice&&!choice.selected?.round)||!round;
          parts.set(round||'unknown',round?round+'기':'기수 미기록');
        }
        if (!parts.size) continue;
      } else if (program==='lecture') {
        if (!appMatchesLecture(a,l.id)) continue;
        for (const e of appScheduleEntries(a,l.id,schedule)) parts.set(e.key,e.schedule);
      } else if (a._onlineOrder?.course_id!==course) continue;
      for (const [id,text] of parts) options.set(id,text);
      const [group,badge]=status(a,pending);
      list.push({name:a.name||'이름 미등록',phone:a.phone||'',date:a.created_at,parts,group,badge});
    }
    list.sort((a,b)=>(Date.parse(b.date)||0)-(Date.parse(a.date)||0));
    const choices=[...options];
    if (code) choices.sort((a,b)=>(Number(b[0])||0)-(Number(a[0])||0));
    else choices.sort((a,b)=>a[1].localeCompare(b[1]));
    return {list,choices,missing:schedule?.warning};
  }
  function render(target, data, old) {
    const {list,choices,missing}=build(target,data.rows);
    const initial=old?.part??target.round??'';
    const selectLabel=target.code?'기수':'회차';
    const area=find('.pr-body');
    const choose=target.code || choices.length>1 || initial;
    area.innerHTML='<div class="pr-controls'+(target.lecture?' pr-times':'')+'"><input type="search" aria-label="신청자 검색" placeholder="이름 또는 전화번호" autocomplete="off">'+
      (choose?'<select aria-label="'+selectLabel+' 선택"><option value="">전체 '+selectLabel+'</option>'+
       choices.map(([id,text])=>'<option value="'+esc(id)+'">'+esc(text)+'</option>').join('')+'</select>':'')+'</div>'+
      '<div class="pr-tabs" role="group" aria-label="신청 상태"></div>'+
      '<div class="pr-info" role="status"></div><div class="pr-scroll"></div>';
    const search=find('input'),select=find('select'),tabs=find('.pr-tabs'),results=find('.pr-scroll');
    if (select && initial && !choices.some(([id])=>id===initial)) select.add(new Option('기존 '+selectLabel,initial));
    if (select) select.value=initial;
    search.value=old?.query||'';
    let tab=old?.tab||0,limit=40;
    function draw(more=false) {
      const q=search.value.trim().toLowerCase();
      const digits=/^[+\d()\s-]+$/.test(q)?q.replace(/\D/g,''):'';
      const part=select?.value;
      const scoped=list.filter(r=>(!part||r.parts.has(part))&&(!q||r.name.toLowerCase().includes(q)||
        (digits&&r.phone.replace(/\D/g,'').includes(digits))));
      const counts=[scoped.length,0,0,0];
      for (const r of scoped) counts[r.group]++;
      tabs.innerHTML=states.map((t,i)=>'<button type="button" data-group="'+i+'" aria-pressed="'+(i===tab)+'">'+t+' <b>'+counts[i]+'</b></button>').join('');
      const visible=scoped.filter(r=>!tab||r.group===tab);
      const info=find('.pr-info');
      info.textContent=(data.truncated?'일부 신청만 불러왔습니다. ':'')+(missing?'회차 정보 확인 필요 · ':'')+
        '신청 '+visible.length+'건 · 최신순';
      info.classList.toggle('pr-warning',!!(data.truncated||missing));
      if (!more) {limit=40;results.scrollTop=0;}
      results.innerHTML=visible.length?'<ul>'+visible.slice(0,limit).map(r=>{
        const details=target.code&&part?'':[...r.parts.values()].join(' / ');
        const phone=String(r.phone).replace(/^(01\d)(\d{3,4})(\d{4})$/,'$1-$2-$3');
        return '<li><strong>'+esc(r.name)+'</strong><span class="pr-phone">'+esc(phone||'번호 미등록')+'</span>'+
          '<time>'+esc(fmtDate(r.date))+' 신청</time><span class="pr-badge pr-g'+r.group+'">'+esc(r.badge)+'</span>'+
          (details?'<small>'+esc(details)+'</small>':'')+'</li>';
      }).join('')+'</ul>'+(visible.length>limit?'<button class="pr-more">더 보기</button>':''):
        '<p class="pr-empty">'+(data.truncated?'불러온 범위에 해당하는 신청이 없습니다.':q||tab?'조건에 맞는 신청이 없습니다.':'아직 신청 내역이 없습니다.')+'</p>';
      if (find('.pr-more')) find('.pr-more').onclick=()=>{limit+=40;draw(true);};
    }
    search.oninput=()=>draw();
    if (select) select.onchange=()=>draw();
    tabs.onclick=e=>{
      const b=e.target.closest('[data-group]');if(!b)return;
      tab=Number(b.dataset.group);draw();tabs.children[tab].focus({preventScroll:true});
    };
    find('.pr-sync').textContent='새로고침';
    find('.pr-sync').onclick=()=>load(target,{tab,part:select?.value,query:search.value});
    draw();
    // 검색으로 결과가 줄어도 입력창이 움직이지 않게 한다.
    if (results.offsetHeight>250) results.style.height=results.offsetHeight+'px';
  }
  async function load(target, old) {
    const id=++ticket;
    const body=find('.pr-body'),refresh=find('.pr-sync');
    refresh.disabled=true;
    body.innerHTML='<p class="pr-empty" role="status">신청 명단을 불러오고 있습니다.</p>';
    try {
      if (!sessionValid || (await MONC.getSession())?.user?.id!==sessionId) throw Error('session');
      if (id!==ticket) return;
      const data=await (target.program==='online'?online:applications)(!!old);
      if (id!==ticket || !dialog.open || !sessionValid) return;
      render(target,data,old);
    } catch {
      if (id!==ticket) return;
      body.innerHTML='<p role="alert" class="pr-empty">신청 명단을 불러오지 못했습니다.</p>';
      refresh.textContent='다시 시도';
      refresh.onclick=()=>load(target,old||{});
    } finally {if(id===ticket) refresh.disabled=false;}
  }
  function show(button) {
    const target={...button.dataset};
    const title=target.program==='lecture'?lecture(target.lecture)?.title:
      target.code?label(target.code):document.querySelector('#oca-course')?.selectedOptions[0]?.textContent;
    if (!title || !sessionValid || dialog.open) return;
    source=button;
    dialog.innerHTML='<header><h2 id="prTitle">신청 명단</h2><button type="button" class="pr-sync">새로고침</button>'+
      '<button type="button" class="pr-close" aria-label="신청 명단 닫기" autofocus>닫기</button></header>'+
      '<h3>'+esc(title)+'</h3><div class="pr-body"></div>';
    find('.pr-close').onclick=close;
    dialog.showModal();
    load(target);
  }
  // 방문 기록에는 학생 정보나 검색어를 남기지 않는다.
  function hide(){
    ++ticket;
    if(dialog.open) dialog.close();
    dialog.replaceChildren();
  }
  function close(){
    hide();
    if(history.state?.programRoster) history.back();
  }
  dialog.oncancel=e=>{e.preventDefault();close();};
  document.addEventListener('click',e=>{
    const button=e.target.closest('.tab-panel.active .pr-open');
    if (!button || !sessionValid || button.disabled || dialog.open) return;
    rememberAdminView();
    show(button);
    if(dialog.open) history.pushState({...history.state,programRoster:true},'');
  });
  window.addEventListener('popstate',()=>{
    if (!history.state?.programRoster) hide();
    else if (source?.isConnected && source.closest('.tab-panel.active')) show(source);
  });
  MONC.sb.auth?.onAuthStateChange?.((event,session)=>{
    if(event==='SIGNED_OUT'||(session?.user && session.user.id!==sessionId)){
      sessionValid=false;source=null;hide();
    }
  });
}};
