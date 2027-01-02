/* 모집자·운영 관리자 공용 화면. 권한과 정원은 서버 응답을 기준으로 한다. */
(function () {
  'use strict';
  let studyId='', tab='applicants', selected='', detailOpen=false;
  const e=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const button=(action,label,id='',extra='')=>`<button type="button" class="sm-button" data-action="${action}" data-id="${e(id)}" ${extra}>${e(label)}</button>`;
  const day=v=>v?new Date(v).toLocaleDateString('ko-KR',{timeZone:'Asia/Seoul',month:'numeric',day:'numeric'}):'';
  const status={open:'모집 중',closed:'모집 마감',ended:'스터디 종료',hidden:'숨김'};
  const skillNames={basic:'기본 신상답변',experience:'경험답변',voice:'발성·스피치',followup:'추가 질문',situation:'상황문항',video:'영상면접',feedback:'피드백',lead:'스터디 진행'};
  const skillText=p=>(p?.skills||[]).map(k=>skillNames[k]).filter(Boolean).join(' · ')||'준비 항목 미입력';
  const proof=p=>[(p?.certificates||[]).length?'면접 경험 인증':'면접 경험 미인증',p?.assessment?'몬크 Lv.'+p.assessment.level:'실력검증 전'].join(' · ');
  const definition=rows=>`<dl class="sm-facts">${rows.map(([k,v])=>`<div><dt>${e(k)}</dt><dd>${e(v||'미입력')}</dd></div>`).join('')}</dl>`;
  function personLabel(row,st){
    const nick=row?.profile?.nickname||'프로필 확인 불가';
    const name=st.administrator===true?row?.contact?.name?.trim():'';
    return name?nick+' ('+name+')':nick;
  }
  function contact(c,admin){return `<section class="sm-contact"><h3>연락 정보</h3><p class="sm-meta">${admin?'운영 관리자에게만 표시됩니다.':'제공 동의 범위에서 조장에게만 표시됩니다.'}</p>${c?definition([['실명',c.name],['휴대폰',c.phone]]):'<p class="sm-meta">실명·연락처 제공 동의 전입니다.</p>'}</section>`;}
  function applicantDetail(a,s,st){
    const p=a.profile;
    return `<div class="sm-person-heading"><div><h2 id="sm-detail-heading" tabindex="-1">${e(personLabel(a,st))}</h2><p class="sm-meta">${day(a.created_at)} 지원 · 승인 대기</p></div>${button('sm-back','목록으로','','aria-label="지원자 목록으로 돌아가기"')}</div>
      ${p?definition([['목표',p.goals],['준비 항목',skillText(p)],['보완할 점',p.improve],['가능 시간',p.schedule]]):'<p>프로필을 확인할 수 없는 지원자입니다.</p>'}
      <p class="sm-meta">준비 항목은 본인이 직접 표시한 내용입니다.</p><section class="sm-detail-section"><h3>경험·실력 확인</h3><p>${e(proof(p))}</p>${p?.assessment?`<p class="sm-meta">몬크 확인 항목: ${e((p.assessment.skills||[]).map(k=>skillNames[k]).filter(Boolean).join(' · ')||'별도 표시 없음')}</p>`:''}</section>
      ${p?.bio?`<section class="sm-detail-section"><h3>한 줄 소개</h3><p class="sm-copy">${e(p.bio)}</p></section>`:''}
      <section class="sm-detail-section"><h3>지원 이유</h3><p class="sm-copy">${e(a.message||'지원 이유를 작성하지 않았어요.')}</p>${p?button('sm-profile','전체 프로필 · 답변 샘플 보기',p.id):''}</section>
      ${contact(a.contact,st.administrator)}
      <div class="sm-decision">${button('application-reject','지원 제외',a.id,s.status!=='open'?'disabled':'')}${button('application-accept','참여 승인',a.id,s.status!=='open'||s.members>=s.capacity||!p?'disabled':'')}</div>
      ${s.members>=s.capacity?'<p class="sm-meta">정원이 찼습니다. 빈자리가 생긴 후 승인할 수 있습니다.</p>':''}`;
  }
  // 모바일은 핵심 요약과 판단 정보를 먼저 읽고 추가 이력은 펼쳐 본다.
  function mobileDetail(a,s,st){
    const p=a.profile;
    return `<div class="sm-mobile-detail"><div class="sm-mobile-top">${button('sm-back','지원자 목록','','aria-label="지원자 목록으로 돌아가기"')}<span>${st.administrator?'관리자':'모집자'}</span></div><p class="sm-study-context">${e(s.title)}</p>
    <section class="sm-mobile-profile" aria-label="지원자 프로필"><div class="sm-mobile-name"><h2 id="sm-mobile-heading" tabindex="-1">${e(personLabel(a,st))}</h2><span>승인 대기 · ${day(a.created_at)}</span></div><p class="sm-mobile-goal">${e(p?.goals||'목표 미입력')}</p><div class="sm-proof-summary">${proof(p).split(' · ').map(v=>`<span>${e(v)}</span>`).join('')}</div>
    <dl class="sm-fit"><div><dt>참여 가능 시간</dt><dd>${e(p?.schedule||'미입력')}</dd></div><div><dt>준비한 항목 <span>본인 표시</span></dt><dd class="sm-skill-lines">${(p?.skills||[]).map(k=>skillNames[k]).filter(Boolean).map(v=>`<span>${e(v)}</span>`).join('')||'미입력'}</dd></div></dl></section>
    <section class="sm-mobile-application" aria-label="지원 내용"><h3>함께 연습하고 싶은 점</h3><p class="sm-improve">${e(p?.improve||'보완하고 싶은 점을 작성하지 않았어요.')}</p><h3 class="sm-reason-title">지원 이유</h3><p class="sm-copy">${e(a.message||'지원 이유를 작성하지 않았어요.')}</p>
    <details class="sm-mobile-more"><summary>소개·인증·답변 샘플 더 보기</summary><div><p class="sm-copy">${e(p?.bio||'소개 미입력')}</p>${p?.assessment?`<p class="sm-meta">몬크 확인 항목: ${e((p.assessment.skills||[]).map(k=>skillNames[k]).filter(Boolean).join(' · ')||'별도 표시 없음')}</p>`:''}${p?button('sm-profile','전체 프로필 · 답변 샘플',p.id):''}</div></details></section>
    <section class="sm-mobile-private" aria-label="비공개 관리"><div class="sm-private-heading"><h3>연락처</h3><span>비공개</span></div><p class="sm-meta">${st.administrator?'운영 관리자에게만 표시됩니다.':'제공 동의 범위에서 조장에게만 표시됩니다.'}</p>${a.contact?`<p class="sm-contact-inline"><strong>${e(a.contact.name)}</strong><span>${e(a.contact.phone)}</span></p>`:'<p class="sm-meta">실명·연락처 제공 동의 전입니다.</p>'}<div class="sm-decision">${button('application-reject','지원 제외',a.id,s.status!=='open'?'disabled':'')}${button('application-accept','참여 승인',a.id,s.status!=='open'||s.members>=s.capacity||!p?'disabled':'')}</div>${s.members>=s.capacity?'<p class="sm-meta">정원이 찼습니다. 빈자리가 생긴 후 승인할 수 있습니다.</p>':''}</section></div>`;
  }
  function applicants(s,st){
    const rows=st.applications||[];
    if(!rows.length){
      selected='';detailOpen=false;
      const next=s.members>1?`<p>승인된 분은 참여자 목록에서 확인할 수 있어요.</p>${button('sm-tab','승인된 참여자 보기','members')}`
        :'<p>새 지원이 들어오면 이곳에서 준비 상태와 지원 이유를 확인할 수 있어요.</p>';
      return `<div class="sm-empty"><h2>승인 대기 중인 지원자가 없어요</h2>${next}</div>`;
    }
    if(!rows.some(a=>a.id===selected)){selected=rows[0].id;detailOpen=false;}
    const a=rows.find(v=>v.id===selected);
    return `<div class="sm-workspace ${detailOpen?'has-detail':''}"><section class="sm-master" aria-label="지원자 목록"><div class="sm-section-head"><h2>지원자</h2><span class="sm-meta">최근 신청순</span></div><div class="sm-list-head" aria-hidden="true"><span>지원자</span><span>목표 · 준비 상태</span><span>신청일</span></div><div class="sm-applicants">${rows.map(v=>`<button type="button" class="sm-applicant ${v.id===selected?'is-selected':''}" data-action="sm-select" data-id="${e(v.id)}" aria-pressed="${v.id===selected}" aria-controls="sm-applicant-detail"><strong>${e(personLabel(v,st))}</strong><span class="sm-applicant-info"><b>${e(v.profile?.goals||'목표 미입력')}</b><span>${e(skillText(v.profile))}</span><small>${e(proof(v.profile))}</small></span><time datetime="${e(v.created_at)}">${day(v.created_at)}</time></button>`).join('')}</div><p class="sm-meta sm-list-help">지원자를 선택하면 상세 내용을 확인할 수 있어요.</p></section><section id="sm-applicant-detail" class="sm-detail" aria-label="선택한 지원자 상세"><div class="sm-desktop-detail">${applicantDetail(a,s,st)}</div>${mobileDetail(a,s,st)}</section></div>`;
  }
  function members(s,st){return `<section class="sm-members"><div class="sm-section-head"><h2>참여자 ${s.members}명</h2><span class="sm-meta">${s.monthly?'운영자 제외':'조장 포함'}</span></div>${(st.desk&&s.monthly?[...(st.members||[])].sort((a,b)=>Number(a.role==='owner')-Number(b.role==='owner')):st.members||[]).map(v=>`<article class="sm-member"><div><h3>${e(personLabel(v,st))}${v.role==='owner'?'<span class="sm-owner-label">'+(s.monthly?'운영자':'조장')+'</span>':''}</h3><p class="sm-meta">${e(v.profile?.goals||'목표 미입력')} · ${e(proof(v.profile))}</p>${v.contact?`<p class="sm-member-contact">${st.administrator?'':e(v.contact.name)+' · '}${e(v.contact.phone)}</p>`:v.role!=='owner'?'<p class="sm-meta">실명·연락처 제공 동의 전</p>':''}</div><div class="sm-member-actions">${v.profile?button('sm-profile','프로필 보기',v.profile.id):''}${v.role!=='owner'&&v.profile&&['open','closed'].includes(s.status)?`<details><summary>참여 관리</summary><div>${s.monthly?'':button('study-transfer','조장 인계',v.profile.id)}${button('study-remove-member','내보내기',v.profile.id)}</div></details>`:''}</div></article>`).join('')}</section>`;}
  function settings(s,st){
    if(s.monthly){
      const m=s.monthly;
      const deadline=e(new Date(m.closes_at).toLocaleString('ko-KR',{timeZone:'Asia/Seoul',month:'long',day:'numeric',hour:'numeric',minute:'2-digit'}));
      const buttons=st.administrator&&m.within_period
        ?button('round-edit','모집글 수정',s.id)+(m.manual_closed?button('round-reopen','다시 모집하기',s.id):button('round-close','모집 마감',s.id))
        :s.status==='closed'?button('study-end','스터디 활동 종료',s.id):'';
      const message=m.decision==='cancelled'?'신청자가 5명 미만이라 폐강됐어요.':m.decision==='confirmed'?'개강을 확정했습니다.':
        m.manual_closed?'새 신청을 마감했습니다. 기존 신청은 유지되며 개강 판정 전까지 다시 모집할 수 있어요.':
        '운영자를 제외한 재학생 10명까지 선착순으로 신청합니다.';
      return `<section class="sm-settings"><h2>모집 설정</h2><p>${message}</p>
        <p>${m.manual_closed?'개강 판정':'신청 마감'} · ${deadline}</p>
        ${!m.decision?'<p class="sm-meta">'+(st.room_available?'스터디룸이 열려 있습니다.':'신청자가 5명 이상일 때 모집을 마감하면 스터디룸이 바로 열립니다.')+' 첫 수업 24시간 전에 5명 이상이면 개강, 5명 미만이면 폐강됩니다.</p>':''}
        <div class="sm-setting-actions">${buttons}</div></section>`;
    }
    return `<section class="sm-settings"><h2>모집 설정</h2><p>${s.status==='open'?`현재 ${Math.max(0,s.capacity-s.members)}명이 더 참여할 수 있어요.`:s.status==='closed'?'모집은 마감됐지만 기존 참여자와 안내는 유지됩니다.':s.status==='hidden'?'숨김 상태입니다. 관리자 콘텐츠 관리에서 숨김을 해제할 수 있습니다.':'스터디 활동이 종료됐습니다. 기존 기록은 보관됩니다.'}</p><div class="sm-setting-actions">${['open','closed'].includes(s.status)?button('study-edit','모집글 수정',s.id):''}${s.status==='open'?button('study-close','모집 마감',s.id):''}</div>${['open','closed'].includes(s.status)?`<details class="sm-end"><summary>활동 종료 관리</summary><p>모집 마감과 달리 실제 스터디 활동을 종료합니다. 종료 후에는 다시 모집할 수 없습니다.</p>${button('study-end','스터디 활동 종료',s.id)}</details>`:''}${st.room_deletable?button('delete-empty-room','미모집 스터디룸 삭제',s.id):''}${st.administrator?'<p class="sm-meta">작업 내용과 작업자는 관리 이력에 자동으로 기록됩니다.</p>':''}</section>`;}
  function roomEntry(id, secondary='', {observer=false, application='',desk=false}={}) {
    const label=application?'스터디룸 들어가기':observer?'스터디룸 열람':'스터디룸 열기';
    return `<div class="sm-room-actions${application?' sm-recruit-actions':''}">${application}<a class="sm-room-link"${desk?' target="_top"':''} href="study-room.html?id=${encodeURIComponent(id)}">${label}<span aria-hidden="true">→</span></a>${secondary}</div>`;
  }
  function adminApplicationStatus(s,st){
    if(!st.administrator||st.owner)return '';
    let application='';
    if(st.joined) application='<span class="cm-detail-state">참여 중인 스터디</span>';
    else if(s.status==='open'&&st.application?.status==='pending') application=`<span class="cm-detail-state">참여 승인 대기 중</span>${button('application-withdraw','지원 철회',st.application.id)}`;
    else if(s.status==='open'&&s.members>=s.capacity) application='<span class="cm-detail-state">정원이 찼어요.</span>';
    return application?`<div class="sm-setting-actions sm-admin-application">${application}</div>`:'';
  }
  function deskView(s,st,content,pending,showApplicants){
    const tabs=[['members','참여자'],['guide','참여 안내'],['info','모집 정보'],['settings','모집 설정']];
    if(showApplicants)tabs.unshift(['applicants','지원자 '+pending]);
    const owner=st.members?.find(v=>v.role==='owner');
    const state=s.monthly?.manual_closed&&s.status==='open'?'모집 마감':s.monthly?.decision==='cancelled'?'폐강':s.monthly&&s.status==='closed'?'개강 확정':status[s.status]||s.status;
    const tools=tab==='settings'?`<section class="sm-setting-actions">
      ${canReopen(s)?button('study-reopen','다시 모집하기',s.id):''}
      ${button('desk-moderate',s.status==='hidden'?'숨김 해제':'숨기기',s.id)}
      ${button('desk-delete','스터디 삭제',s.id)}</section>
      <p class="sm-meta">모집글을 숨기면 대기 중인 지원이 종료되며, 숨김을 해제해도 복구되지 않습니다.</p>`:'';
    return `<article class="sm-root sm-desk ${tab==='applicants'&&detailOpen?'sm-detail-active':''}">
      <header class="sm-header"><div><h2>${e(s.title)}</h2>
        <p>${e(s.schedule)}${s.location?' · '+e(s.location):''}</p>
        ${owner&&tab!=='members'?'<p class="sm-meta">모집자 '+e(personLabel(owner,st))+'</p>':''}</div></header>
      <div class="sm-summary"><strong>${e(state)}</strong><span>참여 ${s.members} / ${s.capacity}명</span>${s.monthly?'<span>운영자 제외</span>':''}</div>
      ${st.room_available?roomEntry(s.id,'',{desk:true,observer:!st.owner&&!st.joined}):''}
      <nav class="sm-tabs" aria-label="스터디 관리 메뉴">${tabs.map(([k,label])=>button('sm-tab',label,k,`aria-pressed="${tab===k}" aria-controls="sm-content"`)).join('')}</nav>
      <div id="sm-content">${content}${tools}</div></article>`;
  }
  function render(s,st){
    const room=st.room_available;
    const pending=(st.applications||[]).length;
    const showApplicants=!s.monthly&&(st.desk||!room || s.status==='open' || pending>0);
    if(studyId!==s.id){
      studyId=s.id;
      const panel=new URLSearchParams(location.search).get('panel');
      const openApplicants=showApplicants&&(!room||pending>0||panel==='applicants');
      tab=panel==='settings'?'settings':s.monthly?'members':openApplicants?'applicants':'guide';
      if(st.desk)tab=showApplicants&&pending?'applicants':'members';
      selected='';detailOpen=false;
    }
    if(tab==='applicants'&&!showApplicants){tab='guide';selected='';detailOpen=false;}
    const content=tab==='applicants'?applicants(s,st):tab==='members'?members(s,st):tab==='guide'?`<section class="sm-guide"><div class="sm-section-head"><h2>참여 안내</h2><span class="sm-meta">참여자·운영 관리자에게만 공개</span></div><p class="sm-copy">${e(st.member_guide||'모임 장소와 준비물을 안내해 주세요.')}</p>${['open','closed'].includes(s.status)?button('study-guide',st.member_guide?'안내 수정':'안내 작성',s.id):''}</section>`:tab==='settings'?settings(s,st):`<section class="sm-guide"><h2>모집 정보</h2>${window.MONCActivity?.sourceHTML(s)||''}${definition([['진행 방식',s.mode==='online'?'온라인':'오프라인'],['장소',s.location],['목표',s.goals]])}<h3>스터디 소개</h3><p class="sm-copy">${e(s.description)}</p><h3>모집 조건</h3><ul>${[...(s.recruitment_conditions||[]),s.min_level?`몬크 Lv.${s.min_level} 이상`:"",s.require_experience?"면접 진출 경험 인증 필수":"",...(s.required_skills||[]).map(k=>skillNames[k])].filter(Boolean).map(v=>`<li>${e(v)}</li>`).join('')||'<li>별도 조건 없음</li>'}</ul></section>`;
    if(st.desk&&st.administrator)return deskView(s,st,content,pending,showApplicants);
    const settingButton=button('sm-tab','모집 설정','settings',`aria-pressed="${tab==='settings'}"`);
    const tabs=[['members','참여자 '+s.members],['guide','참여 안내'],['info','모집 정보']];
    const reopen=canReopen(s)?button('study-reopen','다시 모집하기',s.id):'';
    const secondary=reopen||(showApplicants?button('sm-tab',`승인 대기 ${pending}명`,'applicants',`aria-pressed="${tab==='applicants'}" aria-controls="sm-content"`):'');
    const observer=st.administrator&&!st.owner&&!st.joined;
    const application=!s.monthly&&observer&&s.status==='open'&&s.members<s.capacity&&st.application?.status!=='pending'
      ?button('apply','지원하기',s.id):'';
    const roomActions=room?roomEntry(s.id,application?'':secondary,{observer,application}):'';
    if(!room&&!s.monthly)tabs.unshift(['applicants','지원자 '+pending]);
    return `<article class="sm-root ${room?'sm-room-manage':''} ${tab==='applicants'&&detailOpen?'sm-detail-active':''}">
      <div class="sm-breadcrumb">${button(st.administrator?'study-admin':'studies',st.administrator?'전체 스터디 관리':'스터디 목록')}${st.administrator||st.owner?button('study-delete','스터디 삭제',s.id,`data-study-title="${e(s.title)}"`):''}</div>
      <header class="sm-header"><div><p class="sm-meta">${e(window.MONCActivity?.categories[s.study_category]||'면접 준비')}</p><h2>${e(s.title)}</h2><p>${e(s.schedule)}${s.location?' · '+e(s.location):''}</p></div>${room?'':settingButton}</header>
      ${st.administrator&&!room?'<p class="sm-admin-label">운영 관리자 · 전체 스터디 관리 권한</p>':''}
      <div class="sm-summary"><strong>${e(s.monthly?.manual_closed&&s.status==='open'?'모집 마감':s.monthly?.decision==='cancelled'?'폐강':s.monthly&&s.status==='closed'?'개강 확정':status[s.status]||s.status)}</strong><span>참여 ${s.members} / ${s.capacity}명</span>${s.monthly?'<span>운영자 제외</span>':room?'':`<span>승인 대기 ${pending}명</span>`}</div>
      ${roomActions}
      ${room&&application?`<div class="sm-setting-actions sm-admin-application">${secondary}</div>`:''}
      ${!room&&application?`<div class="sm-room-actions sm-recruit-actions">${application}</div>`:''}
      ${!room&&reopen?`<div class="sm-setting-actions">${reopen}</div>`:''}
      ${s.monthly?'':adminApplicationStatus(s,st)}
      <nav class="sm-tabs" aria-label="스터디 관리 메뉴">${tabs.map(([k,label])=>button('sm-tab',label,k,`aria-pressed="${tab===k}"`)).join('')}</nav>
      <div id="sm-content">${s.study_category==='volunteer'&&(s.meetup_time||s.meetup_place)?'<p class="sm-meta">집결 · '+e((s.meetup_time||'').slice(0,5))+' '+e(s.meetup_place||'')+'</p>':''}${content}</div>
      ${room?`<footer class="sm-room-settings">${st.administrator?'<span class="sm-meta">운영 관리자</span>':''}${settingButton}</footer>`:''}
    </article>`;
  }
  function act(action,id,s,st){
    if(!['sm-tab','sm-select','sm-back'].includes(action))return false;
    if(action==='sm-tab'){tab=id;detailOpen=false;}
    if(action==='sm-select'){selected=id;detailOpen=true;}
    if(action==='sm-back')detailOpen=false;
    document.getElementById('main').innerHTML=render(s,st);
    const target=action==='sm-select'?document.getElementById(innerWidth<=700?'sm-mobile-heading':'sm-detail-heading'):action==='sm-back'?document.querySelector('.sm-applicant.is-selected'):document.querySelector(`.sm-root [data-action="sm-tab"][data-id="${tab}"]`);
    target?.focus({preventScroll:true});
    if(innerWidth<=700&&['sm-select','sm-back'].includes(action))document.querySelector('.sm-root')?.scrollIntoView({block:'start'});
    return true;
  }
  function canReopen(s) {
    return !!s&&!s.monthly&&s.status==='closed'&&s.members<(s.monstudy_kind?10:12);
  }
  window.MONCStudyManagement={render,act,roomEntry,canReopen,personLabel};
})();
