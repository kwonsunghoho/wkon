// 단기 프로그램의 기수별 범위와 명단. 재학생 승인 및 결제 원장은 변경하지 않는다.
const shortPrograms = (() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const dialog=$('spDialog'), form=$('spForm'), program=$('spProgram'), batch=$('spBatch'), phase=$('spPhase');
  const name=$('spName'), label=$('spLabel'), from=$('spStart'), until=$('spEnd'), auto=$('spAuto');
  const next=$('spNext'), back=$('spBack'), query=$('spQuery'), only=$('spOnly');
  let data, index=new Map(), current, picked, chosen, page, pending, saving=false;
  const offers=()=>data?.offers||[];
  const full=o=>o.name+' '+o.cohort;
  const key=o=>o.name.trim().toLowerCase();
  const dateRange=o=>[o.start||o.originalStart,o.end||o.originalEnd];
  const period=o=>dateRange(o).every(Boolean)?dateRange(o).join(' ~ '):'반별 일정 미확정';
  const status=p=>p.start>p.end||p.end<roster.today()?'수강 종료':p.start>roster.today()?'개강 예정':'수강 중';
  const roundLabel=r=>(CH_LABEL[r.challenge]||r.challenge)+' '+r.round+'기';
  const courseName=id=>data.courses.find(c=>c.id===id)?.title||'비공개 강의';
  const getRound=id=>data.rounds.find(r=>r.id===id);
  const scopeText=o=>[...o.courses.map(courseName),...o.rounds.map(id=>getRound(id)?roundLabel(getRound(id)):'종료된 기수')].join(' · ')||'무료 혜택 없음';
  const matching=o=>(!program.value||key(o)===program.value)&&(!batch.value||o.id===batch.value);
  const rows=id=>index.get(id)||[];
  const filtered=id=>rows(id).filter(p=>matching(p.offer)&&(!phase.value||status(p)===phase.value))
    .sort((a,b)=>['수강 중','개강 예정','수강 종료'].indexOf(status(a))-['수강 중','개강 예정','수강 종료'].indexOf(status(b)));
  const rpc=async(action,p={})=>{
    const res=await sb().rpc('short_programs',{p_action:action,p_data:p});
    if(res.error) throw res.error;
    if(!Array.isArray(res.data?.offers))throw new Error('프로그램을 불러오지 못했습니다.');
    return res.data;
  };
  function options(el,title,items,value=''){
    el.replaceChildren(new Option(title,''),...items.map(([text,id])=>new Option(text,id)));
    if(items.some(i=>i[1]===value))el.value=value;
  }
  function batches(value){
    options(batch,'전체 기수',offers().filter(o=>!program.value||key(o)===program.value)
      .map(o=>[program.value?o.cohort:full(o),o.id]),value);
  }
  function accept(result){
    data=result;
    index=new Map();
    for(const o of offers())for(const p of o.people){
      if(!index.has(p.id))index.set(p.id,[]);
      index.get(p.id).push({...p,offer:o});
    }
    const names=new Map(offers().map(o=>[key(o),o.name]));
    options(program,'전체 프로그램',[...names].map(([id,text])=>[text,id]),program.value);
    $('spExisting').replaceChildren(...[...names.values()].map(n=>new Option(n,n)));
    batches(batch.value);
  }
  async function load(){
    try{accept(await rpc('list'));}catch{data=null;index.clear();}
  }
  function clear(){program.value='';phase.value='';batches('');}
  function change(){selected.clear();mReset();}
  program.onchange=()=>{batches('');change();};
  batch.onchange=phase.onchange=change;
  function render(on,active){
    $('spBar').hidden=!on;
    $('mrRound').options[0].text=on?'챌린지 기수':'전체 기수';
    $('mrShort').textContent=data?active.filter(m=>index.has(m.id)).length.toLocaleString('ko-KR'):'–';
    $('mrClassHead').textContent=on?'단기 프로그램':'신청 기수';
    if(!on)return;
    const o=offers().find(o=>o.id===batch.value);
    const box=$('spSummary');
    box.hidden=!o;
    box.textContent=o?period(o)+'  ·  '+scopeText(o):'';
    $('spManage').textContent=data?(o?'기수 설정':'프로그램 관리'):'다시 불러오기';
  }
  function cell(id){
    const items=filtered(id),p=items[0];
    if(!p)return '';
    const extra=items.length>1?' 외 '+(items.length-1)+'건':'';
    return '<span class="sp-cell">'+esc(full(p.offer)+extra)+'</span><small class="sp-state" data-phase="'+status(p)+'">'+status(p)+'</small>';
  }
  function history(host,id){
    for(const p of rows(id)){
      const line=document.createElement('strong');
      line.className='sp-history';
      line.textContent=full(p.offer)+' · '+status(p);
      const dates=document.createElement('small'),benefits=document.createElement('small');
      dates.textContent=period(p);
      benefits.textContent=scopeText(p.offer);
      line.append(dates,benefits);
      host.append(line);
    }
  }
  // 무료 권한은 신청 기수 필터와 업무 보드에만 더한다. 결제 이력은 원장만 사용한다.
  function addRounds(enroll,day){
    for(const [id,items] of index)for(const p of items){
      if(p.offer.linked)continue;
      const challenges=p.offer.rounds.map(getRound).filter(r=>r&&!r.reserved);
      if(challenges.length)enroll(id,{payment_status:'free',challenges,shortPeriod:p},day);
    }
  }
  function enabled(id,r){
    const links=rows(id).filter(p=>p.offer.linked);
    if(!links.length)return true;
    return links.some(p=>p.offer.rounds.includes(r));
  }
  function fail(msg=''){
    $('spError').textContent=msg;
    $('spError').hidden=!msg;
  }
  function show(mode,title,primary){
    page=mode;
    $('spTitle').textContent=title;
    $('spList').hidden=mode!=='list';
    form.hidden=mode!=='form';
    $('spReview').hidden=mode!=='review';
    back.hidden=mode==='list';
    back.textContent=mode==='form'?'목록':'수정하기';
    next.textContent=primary;
    $('spBody').scrollTop=0;
    fail();
    if(!dialog.open)dialog.showModal();
  }
  function list(){
    $('spList').innerHTML=offers().map(o=>'<button data-offer="'+esc(o.id)+'"><strong>'+esc(full(o))+'</strong><b>'+o.people.length+'명</b>'
      +'<span>'+esc(period(o))+(o.linked?' · 명단 자동 연동':'')+'</span><span>'+esc(scopeText(o))+'</span></button>').join('')
      ||'<p>첫 프로그램을 추가하고 무료 이용 기간을 지정하세요.</p>';
    show('list','단기 프로그램 관리','+ 새 프로그램 · 기수 추가');
  }
  $('spManage').onclick=async()=>{
    if(!data){await load();mReset();if(!data)return;}
    const o=offers().find(o=>o.id===batch.value);
    if(o)edit(o);else list();
  };
  $('spList').onclick=e=>{
    const el=e.target.closest('button[data-offer]');
    if(el)edit(offers().find(o=>o.id===el.dataset.offer));
  };
  function dates(){
    const linked=current?.linked, fixed=linked&&auto.checked;
    if(fixed){from.value=current.originalStart||'';until.value=current.originalEnd||'';}
    from.disabled=until.disabled=!!fixed;
    from.min=until.min=linked?current.originalStart||'':'';
    from.max=until.max=linked?current.originalEnd||'':'';
    const n=(until.valueAsNumber-from.valueAsNumber)/86400000+1;
    $('spDays').textContent=n>0?n+'일':'';
    $('spRange').textContent=linked?'원래 수강 기간 안에서만 변경할 수 있습니다.':'한국 시간 기준으로 종료일까지 이용할 수 있습니다.';
    until.setCustomValidity(n<=0?'종료일은 시작일과 같거나 늦어야 합니다.':'');
  }
  function rounds(){
    const allowed=data.rounds.filter(r=>current?.linked?current.available.includes(r.id):!r.reserved);
    options($('spAdd'),'+ 챌린지 기수 추가',allowed.filter(r=>!picked.has(r.id)).map(r=>[roundLabel(r)+' · '+r.start,r.id]));
    $('spAdd').disabled=$('spAdd').options.length===1;
    $('spPicked').innerHTML=[...picked].map(id=>{
      const text=getRound(id)?roundLabel(getRound(id)):'이용 불가';
      return '<button type="button" data-remove="'+esc(id)+'" aria-label="'+esc(text)+' 제외">'+esc(text)+' <span aria-hidden="true">×</span></button>';
    }).join('');
  }
  $('spAdd').onchange=e=>{if(e.target.value)picked.add(e.target.value);rounds();};
  $('spPicked').onclick=e=>{const b=e.target.closest('[data-remove]');if(b){picked.delete(b.dataset.remove);rounds();}};
  auto.onchange=from.oninput=until.oninput=dates;
  function people(){
    $('spN').textContent=(current?.linked?current.people.length:chosen.size)+'명';
    if(current?.linked)return;
    const term=query.value.trim().toLowerCase(),digits=roster.phoneQuery(term);
    const matches=members.filter(m=>m.agreed_at&&!isArchived(m)&&
      (only.getAttribute('aria-pressed')!=='true'||chosen.has(m.id))&&
      (!term||[m.name,m.email,m.phone].some(s=>s?.toLowerCase().includes(term))||(digits&&stuNorm(m.phone).includes(digits))));
    $('spRows').innerHTML=matches.map(m=>'<label class="sp-check"><input type="checkbox" value="'+esc(m.id)+'" '+(chosen.has(m.id)?'checked':'')+'>'
      +esc(m.name||'이름 없음')+'<span>'+esc((m.phone||'').replace(/^(01\d)(\d{3,4})(\d{4})$/,'$1-$2-$3')||m.email||'연락처 없음')+'</span></label>').join('')||'<p>해당 회원이 없습니다.</p>';
  }
  query.oninput=people;
  only.onclick=()=>{only.setAttribute('aria-pressed',String(only.getAttribute('aria-pressed')!=='true'));people();};
  $('spRows').onchange=e=>{
    const el=e.target;
    if(el.checked)chosen.add(el.value);else chosen.delete(el.value);
    $('spN').textContent=chosen.size+'명';
    if(only.getAttribute('aria-pressed')==='true')people();
  };
  function edit(o){
    current=o;
    name.value=o?.name||offers().find(v=>key(v)===program.value&&!v.linked)?.name||'';
    label.value=o?.cohort||'';
    name.disabled=label.disabled=!!o?.linked;
    $('spLinked').hidden=$('spSource').hidden=!o?.linked;
    $('spPeople').hidden=!!o?.linked;
    auto.checked=!!o?.linked&&!o.start;
    from.value=o?.start||'';until.value=o?.end||'';
    $('spCourses').innerHTML=data.courses.filter(c=>!o?.linked||c.id==='expression-advanced').map(c=>
      '<label class="sp-check"><input type="checkbox" value="'+esc(c.id)+'" '+(o?.courses.includes(c.id)?'checked':'')+'>'+esc(c.title)+'</label>').join('');
    picked=new Set(o?.rounds||[]);
    chosen=new Set(o?o.people.map(p=>p.id):[...selected].filter(id=>members.some(m=>m.id===id&&m.agreed_at&&!isArchived(m))));
    query.value='';only.setAttribute('aria-pressed','false');
    dates();rounds();people();
    show('form',o?'기수 설정':'단기 프로그램 추가','적용 내용 확인');
  }
  function review(){
    fail();dates();
    if(!form.reportValidity())return;
    if(!name.value.trim()||!label.value.trim())return fail('프로그램명과 기수를 입력해 주세요.');
    if(!current?.linked&&(_membersTruncated||_loadErr['회원']))return fail('전체 회원을 불러온 후 설정할 수 있습니다.');
    if(offers().some(o=>o.id!==current?.id&&key(o)===name.value.trim().toLowerCase()&&o.cohort.toLowerCase()===label.value.trim().toLowerCase()))
      return fail('이미 등록된 기수입니다. 목록에서 해당 기수를 선택해 주세요.');
    if(!current?.linked&&[...picked].some(id=>getRound(id)?.start>until.value))
      return fail('이용 종료일보다 늦게 시작하는 챌린지가 있습니다.');
    pending={id:current?.id,revision:current?.revision,name:name.value.trim(),cohort:label.value.trim(),
      start:auto.checked?null:from.value,end:auto.checked?null:until.value,rounds:[...picked],
      courses:[...$('spCourses').querySelectorAll(':checked')].map(c=>c.value),members:current?.linked?[]:[...chosen]};
    const previous=new Set(current?.people.map(p=>p.id));
    const n=[...chosen].filter(id=>!previous.has(id)).length;
    const removed=[...previous].filter(id=>!chosen.has(id)).length;
    const summary=current?.linked?'확정 명단 자동 연동':n+'명 추가 · '+removed+'명 제외';
    $('spReview').innerHTML='<h3>'+esc(full(pending))+'</h3><dl><dt>수강생</dt><dd>'+chosen.size+'명 · '+summary+'</dd>'
      +'<dt>이용 기간</dt><dd>'+esc(period({...current,...pending}))+(auto.checked?' · 자동':'')+'</dd>'
      +'<dt>무료 범위</dt><dd>'+esc(scopeText(pending))+'</dd></dl>'
      +(!picked.size&&!pending.courses.length?'<p class="sp-alert">이 기수의 무료 이용 권한이 모두 해제됩니다.</p>':'')
      +'<p>저장하면 이 기수의 수강생에게 적용됩니다. 기존 결제와 다른 기수의 권한은 유지됩니다.</p>';
    show('review','적용 내용 확인','저장하기');
  }
  form.onsubmit=e=>{e.preventDefault();};
  back.onclick=()=>page==='review'?show('form',current?'기수 설정':'단기 프로그램 추가','적용 내용 확인'):list();
  $('spClose').onclick=()=>dialog.close();
  dialog.oncancel=e=>{if(saving)e.preventDefault();};
  next.onclick=async()=>{
    if(saving)return;
    if(page==='list')return edit(null);
    if(page==='form')return review();
    saving=next.disabled=back.disabled=$('spClose').disabled=true;
    try{
      const result=await rpc('save',pending);
      accept(result);
      roster.clear();
      roster.scope='short';
      const saved=offers().find(o=>o.id===result.saved);
      if(saved){program.value=key(saved);batches(saved.id);}
      await roster.reloadProgress();
      dialog.close();change();toast('단기 프로그램 설정을 저장했습니다.');
    }catch(e){
      fail(e.code==='23505'?'같은 프로그램과 기수가 이미 있습니다.':e.code==='P0001'?e.message:'저장하지 못했습니다. 연결과 관리자 권한을 확인해 주세요.');
    }finally{saving=next.disabled=back.disabled=$('spClose').disabled=false;}
  };
  return {load,clear,render,filtered,cell,history,addRounds,enabled,rows,ready:()=>!!data};
})();
