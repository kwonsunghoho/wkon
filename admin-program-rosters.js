// 운영과 같은 신청 기록에서 입금 확인 및 특강의 재학생 무료 처리를 지원한다. 검색과 기수·회차 선택은 신청·결제 필터와 분리한다.
'use strict';
window.MoncProgramRosters = {init({
  admin,rememberAdminView,esc,fmtDate,appPaid,appFree,appIsUnpaid,appChOnly,appMatchesLecture,appScheduleEntries,
  label,rounds,lecture,applications,online,appLectureKey,loadedRows,applicationSaved,enrollment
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
  const states = ['전체','결제 완료','미결제','취소·환불','무료·포함'];
  // 결제 상태는 기수 확정 여부와 독립적이다. 이전 계좌이체는 paid와 refunded에 기록됐다.
  function status(a) {
    const s=a.payment_status;
    if (a.refunded || s==='refunded') return [3,'환불 완료'];
    if (s==='partial_refunded') return [3,'부분 환불'];
    if (s==='refund_required'||a._onlineOrder?.refunds?.some(f=>f.state==='pending')) return [3,'환불 확인 중'];
    if (['cancelled','canceled','failed'].includes(s)) return [3,s==='failed'?'결제 실패':'취소'];
    if (a.wonder_included) return [4,'원더몬크 포함'];
    if (appFree(a)) return [4,'무료'];
    if (a.lecture_id && s==='pending' && !a.payment_id && !a.pay_method && !a.paid && a.total_price===0) {
      const l=lecture(a.lecture_id);
      return l?.price===0 && !l.price_label ? [4,'무료 특강'] : [2,'금액 확인'];
    }
    if (a.pay_method && !a.payment_id && s==='pending') return [appPaid(a)?1:2,appPaid(a)?'결제 완료':'결제 대기'];
    if (appPaid(a)) return [1,a.payment_id?'결제 완료':'입금 완료'];
    return [2,!a._onlineOrder && !a.payment_id && appIsUnpaid(a)?'미입금':'결제 대기'];
  }
  const won=n=>Number(n).toLocaleString('ko-KR')+'원';
  function payment(a,group,l) {
    if (group===4) return {};
    if (group===2 && a.lecture_id && a.total_price===0 && !a.payment_id && !a.pay_method)
      return {method:'신청액 미확정'};
    const method=({kakaopay:'카카오페이',tosspay:'토스페이',test:'테스트 결제'})[a.pay_method || a._onlineOrder?.pay_method]
      || (a._onlineOrder?'온라인 결제':a.payment_id?'간편결제':'계좌이체');
    const paid=Number(a.paid_amount),refund=Number(a.refunded_amount);
    const bundled=a.challenges?.length>1 || a.slot_ids?.length>1;
    const prefix=bundled?'묶음 주문 ':l?.price_kind==='deposit'?'예약금 ':'';
    const amount=paid>0?paid:a.total_price;
    const price=amount!=null && Number.isFinite(Number(amount))?won(amount):'금액 미기록';
    const orderOnly=!(paid>0) && group!==1;
    const note=refund>0?won(refund)+' 환불'+(paid>refund?' · 잔액 '+won(paid-refund):''):'';
    return {method,amount:prefix+(orderOnly&&!prefix?'신청액 ':'')+price,note};
  }
  // 입금과 재학생 무료는 별도 동작이다. PG·수강 포함·환불·이미 무료인 건은 수정하지 않는다.
  function manualOrder(a) {
    return a.id && !a._onlineOrder && a.payment_id===null && a.pay_method===null &&
      a.payment_status==='pending' && typeof a.paid==='boolean' && a.refunded===false &&
      a.refunded_amount===0 && a.paid_amount===null && a.wonder_included===false;
  }
  function actionFor(a,target) {
    if (!manualOrder(a)) return '';
    if (a.total_price>0) return a.paid?'undo':'deposit';
    if (target.program==='lecture' && target.lecture===a.lecture_id && a.total_price===0 && !a.paid) {
      const l=lecture(target.lecture);
      if (l && (l.price>0 || l.price_label)) return 'student';
    }
    return '';
  }
  const actions={student:'재학생 무료 처리',deposit:'입금 확인',undo:'입금 확인 취소'};
  let saving=false;
  async function applyAction(row,button,target,view) {
    const a=row.order;
    if (saving || !sessionValid || !a || !row.action || row.action!==actionFor(a,target)) return;
    const free=row.action==='student';
    const {paid,total_price}=a;
    const scope=a.challenges?.length>1||a.slot_ids?.length>1?'\n묶음 주문의 모든 프로그램과 회차에 적용됩니다.':'';
    const prompt=free
      ? (row.student==='재학생'?'':'재학생 여부를 직접 확인해 주세요. 현재 표시 · '+row.student+'\n')+
        '이 특강 신청을 재학생 무료로 처리할까요?\n회원의 재학생 자격이나 다른 신청은 변경되지 않습니다.'
      : a.paid?'입금 확인을 취소하고 미입금으로 되돌릴까요?\n실제 환불이나 신청 취소는 진행되지 않습니다.':'계좌에 입금된 금액을 확인하셨나요?';
    if (!confirm([find('h3').textContent,row.name+' · '+row.phone.slice(-4)+(free?'':' · '+row.amount)+scope,prompt].join('\n'))) return;
    const id=ticket;
    saving=true;
    button.textContent='저장 중…';
    const current=()=>sessionValid && id===ticket && dialog.open;
    const controls=[...dialog.querySelectorAll('.pr-action,.pr-sync,input,select,.pr-tabs button,.pr-more')];
    controls.forEach(el=>el.disabled=true);
    let message='저장 여부를 확인할 수 없습니다. 최신 상태를 확인해 주세요.',warning=true;
    try {
      if ((await MONC.getSession())?.user?.id!==sessionId || !current()) {
        if (current()) close();
        return;
      }
      const patch=free?{payment_status:'free'}:{paid:!paid};
      // 동일 주문을 다른 관리자가 먼저 처리했거나 환불·무료로 바꿨다면 덮어쓰지 않는다.
      let update=MONC.sb.from('applications').update(patch)
        .eq('id',a.id).eq('paid',paid).eq('payment_status','pending').eq('total_price',total_price)
        .is('payment_id',null).is('pay_method',null).is('paid_amount',null)
        .eq('refunded',false).eq('refunded_amount',0).eq('wonder_included',false);
      if (free) update=update.eq('lecture_id',target.lecture);
      const {data,error}=await update.select('*');
      if (error) {
        message=error.code==='MC001'?'정원이 마감되어 저장하지 못했습니다.':
          error.code==='42501'?'저장 권한을 확인해 주세요.':'신청 상태를 저장하지 못했습니다.';
      } else if (data?.length===1 && data[0].id===a.id && (free?data[0].payment_status==='free':data[0].paid===patch.paid)) {
        message=row.name+' · '+actions[row.action]+' 완료';
        warning=false;
        if (sessionValid) applicationSaved(data[0]);
      } else message='기록이 변경됐거나 권한이 없어 저장하지 않았습니다.';
    } catch {
      // 응답이 끊긴 경우 재전송하지 않고 서버에서 읽어 온 결과를 보여 준다.
      warning=true;
    } finally {
      controls.forEach(el=>el.disabled=false);
      saving=false;
    }
    if (!sessionValid) return;
    if (current()) {
      const rows=loadedRows();
      if (!warning && rows) render(target,{rows,enrolled:view.enrolled},{...view,message});
      else await load(target,{...view,message,warning});
    } else if (warning) await applications(true).catch(()=>{});
  }
  function roundOf(a,c) {
    const choice=a.challenge_starts?.[c.challenge];
    return String(choice?.selected?.round || c.round || choice?.booked || '');
  }
  // 목록에서도 동일한 신청 건수를 바로 확인한다. 한 주문 안의 같은 기수·특강은 한 번만 센다.
  this.summarize=()=>{
    if (!sessionValid) return;
    const buttons=document.querySelectorAll('#roundList .pr-open,#lectureList .pr-open');
    if (!buttons.length) return;
    const rows=loadedRows(),totals=new Map();
    for (const a of rows||[]) {
      const keys=new Set();
      if (a.lecture_id) keys.add('l:'+a.lecture_id);
      if (Array.isArray(a.challenges)) for (const c of a.challenges) {
        if (c?.type==='lecture'||c?.lecture_id) keys.add('l:'+appLectureKey(a,c));
      }
      if (!a.lecture_id) for (const c of appChOnly(a)) {
        keys.add(c.challenge+':');
        keys.add(c.challenge+':'+roundOf(a,c));
      }
      const [group]=status(a);
      for (const key of keys) {
        if (!totals.has(key)) totals.set(key,states.map(()=>0));
        const counts=totals.get(key);
        counts[0]++;counts[group]++;
      }
    }
    for (const button of buttons) {
      const title=button.closest('.round-item')?.querySelector('.ri-main');
      if (!title) continue;
      const {lecture,code,round}=button.dataset;
      const counts=totals.get(lecture?'l:'+lecture:code+':'+(round||''));
      let line=title.parentElement.querySelector('.pr-summary');
      if (!rows) {line?.remove();continue;}
      if (!line) {line=document.createElement('div');line.className='pr-summary';title.after(line);}
      const labels=['신청 '+(counts?.[0]||0)+'건'];
      for (const i of [1,2,4,3]) if (counts?.[i]) labels.push(states[i]+' '+counts[i]);
      line.replaceChildren(...labels.map(text=>{
        const item=document.createElement('span');item.textContent=text;return item;
      }));
    }
  };
  function build(target, rows, enrolled) {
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
          const round=roundOf(a,c);
          pending=!!(choice&&!choice.selected?.round)||!round;
          parts.set(round||'unknown',round?round+'기':'기수 미기록');
        }
        if (!parts.size) continue;
      } else if (program==='lecture') {
        if (!appMatchesLecture(a,l.id)) continue;
        for (const e of appScheduleEntries(a,l.id,schedule)) parts.set(e.key,e.schedule);
      } else if (a._onlineOrder?.course_id!==course) continue;
      for (const [id,text] of parts) options.set(id,text);
      const [group,badge]=status(a);
      list.push({student:enrolled?.(a)||'조회 불가',name:a.name||'이름 미등록',phone:a.phone||'',date:a.created_at,parts,group,badge,pending,action:actionFor(a,target),order:a,...payment(a,group,l)});
    }
    list.sort((a,b)=>(Date.parse(b.date)||0)-(Date.parse(a.date)||0));
    const choices=[...options];
    if (code) choices.sort((a,b)=>(Number(b[0])||0)-(Number(a[0])||0));
    else choices.sort((a,b)=>a[1].localeCompare(b[1]));
    return {list,choices,missing:schedule?.warning};
  }
  function render(target, data, old) {
    const {list,choices,missing}=build(target,data.rows,data.enrolled);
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
    let tab=old?.tab||0,limit=old?.limit||40;
    function draw(more=false) {
      const q=search.value.trim().toLowerCase();
      const digits=/^[+\d()\s-]+$/.test(q)?q.replace(/\D/g,''):'';
      const part=select?.value;
      const scoped=list.filter(r=>(!part||r.parts.has(part))&&(!q||r.name.toLowerCase().includes(q)||
        (digits&&r.phone.replace(/\D/g,'').includes(digits))));
      const counts=states.map((_,i)=>i?0:scoped.length);
      for (const r of scoped) counts[r.group]++;
      tabs.innerHTML=[0,1,2,4,3].map(i=>'<button type="button" data-group="'+i+'" aria-pressed="'+(i===tab)+'">'+states[i]+' <b>'+counts[i]+'</b></button>').join('');
      const visible=scoped.filter(r=>!tab||r.group===tab);
      const info=find('.pr-info');
      info.textContent=(data.truncated?'일부 신청만 불러왔습니다. ':'')+(missing?'회차 정보 확인 필요 · ':'')+
        '신청 '+visible.length+'건 · '+(data.enrolled?'재학생 '+visible.filter(r=>r.student==='재학생').length+'건':'재학생 조회 실패 · 새로고침');
      info.classList.toggle('pr-warning',!!(data.truncated||missing||!data.enrolled));
      if (!more) {limit=40;results.scrollTop=0;}
      results.innerHTML=visible.length?'<ul>'+visible.slice(0,limit).map((r,i)=>{
        const details=[r.student==='번호 일치'?'재학생 명단과 번호 일치 · 본인 확인 필요':'',r.pending?'기수 미확정':'',...(target.code&&part?[]:r.parts.values()),r.note].filter(Boolean);
        const phone=String(r.phone).replace(/^(01\d)(\d{3,4})(\d{4})$/,'$1-$2-$3');
        const kind=r.student==='재학생'?' active':r.student==='미등록'?'':' check';
        return '<li><strong>'+esc(r.name)+'<span class="pr-student'+kind+'">'+esc(r.student)+'</span></strong><span class="pr-phone">'+esc(phone||'번호 미등록')+'</span>'+
          '<time>'+esc(fmtDate(r.date))+' 신청</time><span class="pr-badge pr-g'+r.group+'">'+esc(r.badge)+'</span>'+
          (r.method?'<span class="pr-method">'+esc(r.method)+'</span>':'')+
          (r.amount?'<b class="pr-amount">'+esc(r.amount)+'</b>':'')+
          (details.length?'<small>'+details.map(d=>'<span>'+esc(d)+'</span>').join('')+'</small>':'')+
          (r.action?'<button type="button" class="pr-action '+(r.action==='student'?'pr-student-free':'pr-transfer'+(r.action==='undo'?' pr-undo':''))+'" data-row="'+i+'">'+actions[r.action]+'</button>':'')+'</li>';
      }).join('')+'</ul>'+(visible.length>limit?'<button class="pr-more">더 보기</button>':''):
        '<p class="pr-empty">'+(data.truncated?'불러온 범위에 해당하는 신청이 없습니다.':q||tab?'조건에 맞는 신청이 없습니다.':'아직 신청 내역이 없습니다.')+'</p>';
      results.onclick=e=>{
        const button=e.target.closest('.pr-action');
        if (button) applyAction(visible[Number(button.dataset.row)],button,target,
          {enrolled:data.enrolled,tab,part:select?.value,query:search.value,scroll:results.scrollTop,limit,height:results.offsetHeight});
      };
      if (find('.pr-more')) find('.pr-more').onclick=()=>{limit+=40;draw(true);};
    }
    search.oninput=()=>draw();
    if (select) select.onchange=()=>draw();
    tabs.onclick=e=>{
      const b=e.target.closest('[data-group]');if(!b)return;
      tab=Number(b.dataset.group);draw();tabs.querySelector('[aria-pressed=true]').focus({preventScroll:true});
    };
    find('.pr-sync').textContent='새로고침';
    find('.pr-sync').onclick=()=>load(target,{tab,part:select?.value,query:search.value});
    draw(!!old?.limit);
    if (old?.height) results.style.height=old.height+'px';
    if (old?.scroll) results.scrollTop=old.scroll;
    if (old?.message) {
      const info=find('.pr-info');
      info.textContent=old.message+' · '+info.textContent;
      if (old.warning) info.classList.add('pr-warning');
    }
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
      const [data,enrolled]=await Promise.all([
        (target.program==='online'?online:applications)(!!old),
        enrollment(!!old).catch(()=>null)
      ]);
      if (id!==ticket || !dialog.open || !sessionValid) return;
      render(target,{...data,enrolled},old);
    } catch {
      if (id!==ticket) return;
      body.innerHTML='<p role="alert" class="pr-empty">'+esc(old?.message||'')+' 신청 명단을 불러오지 못했습니다.</p>';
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
    if (!button || !sessionValid || button.disabled || dialog.open || saving) return;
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
      document.querySelectorAll('.pr-summary').forEach(line=>line.remove());
    }
  });
}};
