/* 기존 관리자 셸에서 사용하는 실제 커뮤니티 운영 화면. 권한·상태 변경은 RPC가 판단한다. */
(function () {
  'use strict';
  const areas = [['overview','운영 현황'],['posts','게시글·댓글'],['experiences','합격 노하우'],['guides','이용 안내'],['studies','스터디·활동'],['proofs','합격 인증 관리'],['profiles','몬크 실력검증'],['reports','신고·이용 제한'],['history','처리 이력']];
  const groups=[['work','운영',['overview','reports','history']],['content','콘텐츠',['posts','experiences','studies','guides']],['member','회원·인증',['proofs','profiles']]];
  const areaGroup=()=>groups.find(g=>g[2].includes(view))[0];
  const chevron='<svg class="ic" aria-hidden="true"><use href="#i-chev"/></svg>';
  function areaNavigation(){return `<nav class="ca-navigation" aria-label="커뮤니티 관리"><div class="ca-mobile-groups">${groups.map(([id,label])=>`<button type="button" data-ca="group" data-id="${id}" aria-pressed="${areaGroup()===id}">${label}</button>`).join('')}</div><div class="ca-nav-groups">${groups.map(([id,label,ids])=>`<section class="ca-nav-group ${areaGroup()===id?'is-current':''}"><h2>${label}</h2><div>${ids.map(id=>`<button type="button" data-ca="area" data-id="${id}" ${view===id?'aria-current="page"':''}>${areas.find(a=>a[0]===id)[1]}</button>`).join('')}</div></section>`).join('')}</div></nav>`;}
  const skills={basic:'기본 신상답변 보유',experience:'경험답변 정리',voice:'발성·스피치 구사',followup:'추가 질문 대응',situation:'상황문항 대응',video:'영상면접 준비',feedback:'피드백 가능',lead:'스터디 진행 가능'};
  const topics={prep:'승준정보',hair:'헤메&샵',free:'자유게시판',studies:'스터디·활동'};
  const experienceSharePath='community.html?view=experiences&compose=share';
  const experienceKinds={note:'노하우',request:'노하우 요청'};
  const states={published:'공개',hidden:'숨김',deleted:'삭제됨',open:'모집 중',closed:'모집 마감',ended:'스터디 종료',pending:'확인 대기',approved:'승인',rejected:'반려',withdrawn:'철회',resolved:'처리 완료'};
  const actions={'badge-grant':'배지 직접 부여','badge-edit':'배지 변경','badge-revoke':'배지 회수','study-delete':'스터디 영구 삭제','application-decide':'스터디 지원 승인·제외','study-save':'스터디 모집 수정','study-guide':'스터디 참여 안내 수정','study-transfer':'스터디 조장 인계','study-remove-member':'스터디 참여자 내보내기','study-close':'스터디 모집 마감','study-reopen':'스터디 재모집','study-end':'스터디 활동 종료','proof-decide':'합격 인증 심사','assessment-save':'실력검증 등록','assessment-revoke':'실력검증 취소','certificate-revoke':'경험 인증 취소','report-resolve':'신고 처리','member-block':'회원 이용 상태 변경',moderate:'콘텐츠 운영 조치','guide-save':'이용 안내 공지 수정'};
  let root,dialog,activeUser=null,ready=false,loading=false,busy=false,sequence=0,focusBefore,view='overview',sub='posts',query='',status='',topic='',experienceKind='',offset=0,rows=[],hasMore=false,selected=null,originalRead=false,counts=null;
  const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const date=v=>v?new Date(v).toLocaleString('ko-KR',{timeZone:'Asia/Seoul',year:'numeric',month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit'}):'—';
  const button=(action,label,id='',type='secondary',extra='')=>`<button type="button" class="op-btn ${type}" data-ca="${action}" data-id="${esc(id)}" ${extra}>${esc(label)}</button>`;
  const tag=s=>`<span class="op-tag ${s==='pending'?'pending':s==='hidden'?'hidden':''}">${esc(states[s]||s)}</span>`;
  const field=(name,label,value='',type='text',required=false,max=500)=>`<label class="op-field">${esc(label)}<${type==='textarea'?'textarea':'input'} name="${name}" ${type==='textarea'?'rows="5"':`type="${type}"`} ${required?'required':''} maxlength="${max}" ${type==='textarea'?'':`value="${esc(value)}"`}>${type==='textarea'?esc(value)+'</textarea>':''}</label>`;
  const select=(name,label,options,value='')=>`<label class="op-field">${label}<select name="${name}">${Object.entries(options).map(([v,t])=>`<option value="${v}" ${String(value)===v?'selected':''}>${t}</option>`).join('')}</select></label>`;
  const empty=text=>`<p class="op-empty">${esc(text)}</p>`;
  function message(error){const text=String(error?.message||error||'');if(error?.code==='PGRST202'&&view==='experiences')return '합격 노하우 관리 연결이 준비 중입니다.';if(error?.code==='PGRST202'||text.includes('community_operator'))return '관리자 운영 SQL이 아직 적용되지 않았습니다. 적용 후 새로고침해 주세요.';const codes={badge_stale:'다른 관리자가 먼저 처리했습니다. 닫고 새로고침하세요.',badge_unavailable:'계정을 확인해 주세요. 이용 제한 중에는 회수만 가능합니다.',badge_duplicate:'동일한 항공사·연도·전형의 배지를 이미 보유하고 있습니다.',badge_invalid:'항공사·연도·전형을 확인하세요.',badge_unchanged:'변경할 내용을 입력하세요.',forbidden:'관리자 권한이 필요합니다.',login_required:'로그인·약관 동의·회원 정보를 다시 확인해 주세요.',reason_required:'처리 사유를 2~500자로 입력해 주세요.',checks_required:'세 가지 서류 확인 항목을 모두 확인해 주세요.',already_processed:'이미 처리되었거나 상태가 바뀌었습니다. 새로고침 후 확인해 주세요.',not_found:'대상을 찾을 수 없습니다.',bad_date:'평가일은 오늘 또는 이전 날짜로 입력해 주세요.',bad_asset:'원본을 열 수 없거나 보관 기간이 끝났습니다.'};for(const [key,value] of Object.entries(codes))if(text.includes(key))return value;return '처리하지 못했습니다. 입력 내용을 확인하고 다시 시도해 주세요.';}
  async function rpc(action,data={}){const session=await MONC.getSession();if(!session||activeUser&&session.user.id!==activeUser){invalidate();throw new Error('login_required');}const r=action==='experiences'
    ?await MONC.sb.rpc('community_experience_operator_read',{p_data:data})
    :await MONC.sb.rpc('community_operator',{p_action:action,p_data:data});if(r.error)throw r.error;if(!r.data?.ok)throw new Error(r.data?.code||'request_failed');return r.data;}
  function invalidate(){++sequence;loading=false;busy=false;rows=[];selected=null;counts=null;originalRead=false;activeUser=null;if(dialog?.open)dialog.close();if(root)root.innerHTML='<p class="ca-error" role="alert">로그인 계정이 바뀌었습니다. 페이지를 새로고침하고 관리자 권한을 확인해 주세요.</p>';}
  function toast(text){const n=document.getElementById('caToast');n.textContent=text;n.hidden=false;clearTimeout(toast.timer);toast.timer=setTimeout(()=>n.hidden=true,4000);}
  function open(title,html){if(!dialog.open)focusBefore=document.activeElement;document.getElementById('caDialogTitle').textContent=title;document.getElementById('caDialogBody').innerHTML=html;if(!dialog.open)dialog.showModal();dialog.scrollTop=0;}
  function close(){if(busy)return;dialog.close();}
  function shell(){root.innerHTML=`<div class="op-wrap"><header class="op-header"><div><h1>커뮤니티 관리</h1><p>게시판, 합격 노하우, 스터디·활동과 회원 인증을 관리하세요.</p></div><div class="op-row-actions">${view==='experiences'?`<a class="op-text-link" href="${esc(experienceSharePath)}" target="_blank" rel="noopener">작성창 열기 ↗</a>${button('copy-experience-link','노하우 공유 링크 복사')}`:'<a class="op-text-link" href="community.html" target="_blank" rel="noopener">학생 화면 보기 ↗</a>'}${button('refresh','새로고침')}</div></header>${areaNavigation()}<div id="caContent" aria-label="${areas.find(a=>a[0]===view)[1]}"><p role="status">불러오는 중입니다.</p></div></div>`;}
  function pager(){return `<div class="op-row-actions ca-pager">${button('previous','이전','','secondary',offset===0?'disabled':'')}<span class="op-caption">${Math.floor(offset/30)+1}페이지</span>${button('next','다음','','secondary',hasMore?'':'disabled')}</div>`;}
  function toolbar(options,withTopic=false) {
    const placeholder=view==='profiles'?'닉네임 또는 이름':view==='experiences'?'제목·내용·항공사·전형':'제목·내용 또는 닉네임';
    return `<form data-ca-form="search" class="op-toolbar">
      <label class="op-field grow">${view==='profiles'?'회원 검색':'검색'}
        <input name="q" value="${esc(query)}" placeholder="${placeholder}" maxlength="100">
      </label>
      ${options?select('status','상태',{'':'전체',...options},status):''}
      ${withTopic?select('topic','게시판',{'':'전체',prep:'승준정보',hair:'헤메&샵',free:'자유게시판'},topic):''}
      ${view==='experiences'?select('kind','글 유형',{'':'전체',...experienceKinds},experienceKind):''}
      <button class="op-btn secondary">검색</button>
    </form>`;
  }
  function showsPostAuthor() {
    return view==='experiences' || (view==='posts' && sub==='posts');
  }
  function memberLabel(row) {
    const name=row.member_name?.trim();
    return (row.nickname||'닉네임 미등록')+(name?' ('+name+')':'');
  }
  function authorIdentity(row) {
    const name=row.author_real_name?.trim();
    if(!name)return [row.nickname,'이름 미등록'].filter(Boolean).join(' · ');
    const label=row.nickname?row.nickname+' ('+name+')':name;
    return row.author_name_verified===true?label:label+' · 가입 이름';
  }
  function experienceMeta(row) {
    const period=row.recruit_year?[row.recruit_year+'년',row.half].filter(Boolean).join(' '):'';
    const votes=(row.kind==='request'?'저도 궁금해요 ':'도움됐어요 ')+row.votes;
    return [experienceKinds[row.kind],row.airline,row.stage,row.subject,period,votes].filter(Boolean).join(' · ');
  }
  function nav(area){if(busy)return;resetBadges();view=area;query='';status=['proofs','reports'].includes(view)?'pending':'';topic='';experienceKind='';offset=0;selected=null;originalRead=false;load();}
  async function load(){const turn=++sequence;loading=true;shell();try{let data;if(view==='overview'){counts=await rpc('overview');data=await rpc('proofs',{status:'pending'});if(turn!==sequence)return;rows=data.items.slice(0,3);renderOverview();}else{const action=view==='proofs'?'badge-'+badgeTab:view==='posts'?sub:view;data=await rpc(action,view==='proofs'?{q:query,airline:badgeAir,pass_stage:badgeStage,status:badgeTab==='history'?status:'',offset}:view==='experiences'?{q:query,status,kind:experienceKind,offset}:{q:query,status,topic,offset});if(turn!==sequence)return;hasMore=data.items.length>30;rows=data.items.slice(0,30);renderContent();}}catch(error){if(turn!==sequence)return;document.getElementById('caContent').innerHTML=`<div class="op-alert" role="alert">${esc(message(error))}</div>${button('refresh','다시 불러오기')}`;}finally{if(turn===sequence)loading=false;}}
  function renderOverview(){const total=counts.proofs+counts.reports;document.getElementById('caContent').innerHTML=`<header class="ca-work-heading"><h2>${total?`확인이 필요한 요청 ${total}건`:'대기 중인 요청이 없습니다.'}</h2><p>${total?'아래에서 심사와 신고를 확인해 주세요.':'새로운 인증 신청과 신고가 접수되면 이곳에 표시됩니다.'}</p></header><div class="ca-queues">${[['proofs','합격 인증 관리',counts.proofs,'원본 확인 후 승인·반려'],['reports','신고 처리',counts.reports,'콘텐츠 확인과 운영 조치']].map(([id,label,n,desc])=>`<button class="ca-queue ${n?'has-pending':''}" type="button" data-ca="area" data-id="${id}"><span><strong>${label}</strong><small>${desc}</small></span><b>${n}<small>건</small></b>${chevron}</button>`).join('')}</div><div class="ca-metrics">${[['공개 게시글',counts.posts,'개'],['모집 중인 스터디',counts.studies,'개'],['유효한 실력검증',counts.assessed,'명']].map(([label,n,unit])=>`<div><span>${label}</span><strong>${n}<small>${unit}</small></strong></div>`).join('')}</div><div class="ca-overview-grid"><section><header class="ad-section-head"><h2>합격 인증 대기</h2>${button('area','심사 관리','proofs','text')}</header>${rows.length?`<div class="op-list">${rows.map(p=>`<div class="op-row"><div class="op-row-main"><span class="op-caption">${date(p.created_at)} 접수</span><b>${esc(memberLabel(p))}</b><p>${esc(p.airline)} · ${esc(MoncPass.proofText(p.stage))}</p></div>${button('overview-proof','서류 확인',p.id)}</div>`).join('')}</div>`:'<p class="ca-empty-line">지금 심사할 인증 신청이 없습니다.</p>'}</section><aside><header class="ad-section-head"><h2>빠른 관리</h2></header>${[['guides','이용 안내 공지','게시판별 안내 작성·공개'],['profiles','실력검증 등록','수업·레벨테스트 결과 관리'],['studies','스터디 모집글','내용·모집 상태 확인']].map(([id,label,desc])=>`<button type="button" class="ca-shortcut" data-ca="area" data-id="${id}"><span><strong>${label}</strong><small>${desc}</small></span>${chevron}</button>`).join('')}</aside></div>`;}
  function renderContent(){if(view==='proofs')return badgePanel();const content=document.getElementById('caContent');if(view==='guides'){content.innerHTML=guidesHTML();return;}if(view==='experiences'){content.innerHTML=toolbar({published:'공개',hidden:'숨김',deleted:'삭제됨'})+listHTML()+pager();return;}if(view==='posts')content.innerHTML=`<div class="op-row-actions">${[['posts','게시글'],['comments','댓글']].map(([id,label])=>button('sub',label,id,sub===id?'':'secondary',`aria-pressed="${sub===id}"`)).join('')}</div>`+(sub==='guides'?guidesHTML():toolbar({published:'공개',hidden:'숨김',deleted:'삭제됨'},sub==='posts')+listHTML()+pager());else if(view==='profiles')content.innerHTML=toolbar(null)+`<p class="op-caption">닉네임이나 이름으로 검색한 뒤 실력검증·경험 인증·이용 상태를 관리하세요.</p>`+listHTML()+pager();else if(view==='history')content.innerHTML=`<h2 class="op-title">처리 이력</h2><p class="op-desc">이 관리 화면에서 처리한 내용과 사유를 확인합니다.</p>`+rows.map(r=>`<div class="op-row"><div class="op-row-main"><span class="op-caption">${date(r.created_at)} · ${esc(r.actor)}</span><b>${esc(actions[r.action.replace('ops:','')]||r.action)}</b><p>${esc(r.details?.label||r.target_id||'')} ${r.details?.decision?'· '+esc(({approve:'승인',reject:'반려',hide:'숨김',restore:'복원',dismiss:'종결'})[r.details.decision]||r.details.decision):''}</p><p class="ca-pre">${esc(r.details?.note||'')}</p></div></div>`).join('')+(rows.length?'':empty('아직 처리 이력이 없습니다.'))+pager();else{const opts=view==='studies'?{open:'모집 중',closed:'모집 마감',ended:'스터디 종료',hidden:'숨김'}:view==='proofs'?{pending:'확인 대기',approved:'승인',rejected:'반려',withdrawn:'철회'}:{pending:'확인 대기',resolved:'처리 완료'};content.innerHTML=(view==='reports'?button('member-search','회원 이용 상태 관리','','secondary'):'')+toolbar(opts)+listHTML()+pager();}}
  function studyCount(r){
    return r.members+'/'+r.capacity+'명'+(r.monthly?' (운영자 제외)':'');
  }
  function studyStatus(r){
    if(r.status==='closed'&&r.decision==='confirmed')return tag('개강 확정');
    if(r.status==='ended'&&r.decision==='cancelled')return tag('폐강');
    return tag(r.status);
  }
  function studyDesk(row) {
    open('스터디 관리',`<iframe class="ca-study-frame" title="지원자·참여자 및 모집 설정" src="admin-study.html?id=${encodeURIComponent(row.id)}"></iframe>`);
    const frame=dialog.querySelector('.ca-study-frame');
    const account=activeUser;
    frame.addEventListener('study-saved',async()=>{
      if(!account||account!==activeUser||view!=='studies')return;
      await load();
      if(frame.isConnected&&account===activeUser)selected=rows.find(r=>r.id===row.id)||selected;
    });
    frame.addEventListener('study-moderate',()=>{
      if(frame.isConnected&&account===activeUser&&selected?.id===row.id)
        reason('moderate',row.id,selected.status==='hidden'?'숨김 해제':'콘텐츠 숨기기',
          {type:'study',decision:selected.status==='hidden'?'restore':'hide',label:selected.title});
    });
    frame.addEventListener('study-delete',()=>{
      if(frame.isConnected&&account===activeUser&&selected?.id===row.id)
        deleteStudy(row.id);
    });
  }
  function listHTML(){return `<div class="op-list">${rows.map(r=>{const label=view==='proofs'?`${memberLabel(r)} · ${r.airline} ${r.recruit_year}`:view==='profiles'?memberLabel(r):view==='reports'?`${r.target_type==='post'?'게시글':r.target_type==='comment'?'댓글':'모집글'} 신고`:sub==='comments'&&view==='posts'?r.body:r.title;return `<div class="op-row"><div class="op-row-main"><span class="op-caption">${date(r.created_at)} ${!showsPostAuthor()&&!['profiles','proofs'].includes(view)&&r.nickname?'· '+esc(r.nickname):''}</span><b>${esc(label)}</b>${showsPostAuthor()?`<p class="ca-pre">${esc(authorIdentity(r))}</p>`:''}${view==='profiles'?`<p>${r.level?'Lv.'+r.level:'실력검증 전'} · ${r.blocked?'이용 제한 중':'이용 가능'}</p>`:`<p${view==='experiences'?' class="ca-experience-meta"':''}>${view==='studies'?studyStatus(r):tag(r.status)} ${esc(view==='proofs'?(r.pass_stage?MoncPass.label(r.pass_stage):MoncPass.proofText(r.stage)):view==='reports'?r.reason:view==='studies'?studyCount(r)+' · '+r.schedule:view==='experiences'?experienceMeta(r):topics[r.topic]||'')}</p>`}</div>${view==='studies'?button('study-delete','스터디 삭제',r.id,'danger'):''}${button('detail',view==='proofs'?'서류 심사':'관리',r.id)}</div>`;}).join('')||empty(view==='profiles'&&!query?'회원 이름이나 닉네임을 검색해 주세요.':'조건에 맞는 내역이 없습니다.')}</div>`;}
  function guidesHTML(){return `<section class="op-section"><h2 class="op-title">게시판 이용 안내 공지</h2><p class="op-desc">공개하면 해당 게시판 상단에 고정됩니다. 내용을 수정해도 같은 안내가 갱신됩니다.</p>${Object.entries(topics).map(([scope,label])=>{const r=rows.find(x=>x.scope===scope);return `<div class="op-row"><div class="op-row-main"><span class="op-caption">${label} · ${r?.active?'공개 중':'비공개'}</span><b>${esc(r?.title||'아직 작성하지 않았습니다.')}</b></div>${button('guide-edit',r?'수정하기':'작성하기',scope)}</div>`;}).join('')}</section>`;}
  const badgeTabs={pending:'승인 대기',holders:'배지 보유자',history:'처리 이력'};
  const badgeEvents={approved:'승인',rejected:'반려',withdrawn:'철회','badge-grant':'직접 부여','badge-edit':'변경','badge-revoke':'회수','certificate-revoke':'인증 취소'};
  let badgeTab='pending',badgeAir='',badgeStage='',candidates=[],searchTurn=0;
  function resetBadges(tab='pending'){
    badgeTab=tab;badgeAir=badgeStage=query=status='';offset=0;
  }
  function badgePanel(){
    const history=badgeTab==='history',holders=badgeTab==='holders';
    const stages={'':'전체 전형',...Object.fromEntries(MoncPass.stages.map(s=>[s,s===MoncPass.finalStage?MoncPass.label(s):MoncPass.name(s)]))};
    const emptyText=query||badgeAir||badgeStage||status?'검색 조건에 맞는 결과가 없습니다.':history?'아직 처리한 내역이 없습니다.':holders?'아직 부여된 배지가 없습니다.':'대기 중인 신청이 없습니다.';
    const list=!rows.length?empty(emptyText):badgeTab==='pending'?listHTML():
      '<div class="op-list">'+rows.map(r=>{
        const change=r.action==='badge-edit'&&r.previous;
        const before=change?esc(r.previous.airline+' '+r.previous.year+' · '+MoncPass.label(r.previous.pass_stage))+' → ':'';
        const stage=r.pass_stage?MoncPass.label(r.pass_stage):MoncPass.proofText(r.original_stage);
        const desc=history?[date(r.occurred),r.actor].filter(Boolean).join(' · '):
          [r.manual?'직접 부여':'신청 승인',date(r.verified_at),r.blocked?'이용 제한 중':''].filter(Boolean).join(' · ');
        return `<div class="op-row cb-row"><div class="op-row-main">
          <span class="op-caption">${esc(desc)}</span>
          <b>${esc(memberLabel(r))}</b><p>${before}${esc(r.airline)} ${esc(r.recruit_year)} · <strong data-pass="${esc(r.pass_stage||'')}">${esc(stage)}</strong></p>
          ${history?'<p class="op-caption ca-pre">'+esc(r.note)+'</p>':''}</div>
          <div class="op-row-actions">${history?'<span class="op-tag">'+esc(badgeEvents[r.action])+'</span>'+(r.application?button('detail','신청 내역',r.id):''):
            (r.blocked?'':button('badge-edit','변경',r.id))+button('badge-revoke','회수',r.id,'danger')}</div></div>`;
      }).join('')+'</div>';
    document.getElementById('caContent').innerHTML=`<section class="cb-panel">
      <div class="cb-title"><h2>합격 인증 관리</h2>${button('badge-start','+ 배지 직접 부여','','')}</div>
      <nav class="cb-tabs" aria-label="합격 인증 관리">${Object.entries(badgeTabs).map(([k,t])=>`<button type="button" data-ca="badge-tab" data-id="${k}" aria-pressed="${k===badgeTab}">${t}</button>`).join('')}</nav>
      <form data-ca-form="badge-filter" class="cb-filters">
        <label class="op-field">회원<input name="q" maxlength="100" placeholder="닉네임 또는 이름" value="${esc(query)}"></label>
        <label class="op-field">항공사<input name="airline" maxlength="40" placeholder="전체 항공사" value="${esc(badgeAir)}"></label>
        ${select('pass_stage','전형',stages,badgeStage)}
        ${history?select('status','처리',{'':'전체 내역',...badgeEvents},status):''}
        <button class="op-btn secondary">검색</button>
      </form>${list}${offset||hasMore?pager():''}</section>`;
  }
  function badgeStart(){
    candidates=[];++searchTurn;
    open('배지 직접 부여',`<form data-ca-form="badge-find">
      <label class="op-field">커뮤니티 회원 검색<input name="q" maxlength="100" placeholder="닉네임 또는 이름" required></label>
      <button class="op-btn">회원 찾기</button></form>
      <div id="cb-results" aria-live="polite"></div>`);
  }
  async function badgeFind(q){
    const target=document.getElementById('cb-results'),turn=++searchTurn;
    candidates=[];target.textContent='검색 중…';
    try{
      const d=await rpc('profiles',{q:q.trim()});
      if(!dialog.open||!target.isConnected||turn!==searchTurn)return;
      candidates=d.items.slice(0,30);
      target.innerHTML=candidates.map(r=>`<div class="op-row"><div class="op-row-main"><b>${esc(memberLabel(r))}</b>
       <p class="op-caption">${esc(r.certificates.filter(c=>c.pass_stage).map(c=>c.airline+' '+MoncPass.label(c.pass_stage)).join(' · ')||'보유 배지 없음')}</p></div>
       ${r.blocked?'이용 제한':button('badge-pick','선택',r.id)}</div>`).join('')||empty('커뮤니티 프로필이 있는 회원만 검색할 수 있습니다.');
      if(d.items.length>30)target.insertAdjacentHTML('beforeend',empty('검색 결과가 많습니다. 닉네임을 더 입력해 주세요.'));
    }catch(e){if(turn===searchTurn)target.textContent=message(e);}
  }
  function badgeForm(action,id){
    const grant=action==='badge-grant',revoke=action==='badge-revoke';
    const r=(grant?candidates:rows).find(x=>x.id===id);if(!r)return;
    const label=badgeEvents[action],name=memberLabel(r);
    const stages={'':'전형 선택',...Object.fromEntries(MoncPass.stages.map(s=>[s,MoncPass.label(s)]))};
    const current=grant?'':`<p class="op-caption">현재 · ${esc(r.airline)} ${r.recruit_year} · ${esc(MoncPass.label(r.pass_stage))}</p>`;
    open('배지 '+label,`<form data-ca-form="badge-save" data-operation="${action}">
      <div><strong>${esc(name)}</strong>${current}</div>
      ${revoke?'<p>이 인증 한 건을 회수합니다. 같은 전형의 다른 유효한 인증이 있으면 배지는 유지됩니다. 원래 신청과 처리 기록은 남습니다.</p>':
        field('airline','항공사',r.airline||'','text',true,40)+
        field('year','채용 연도',r.recruit_year||new Date().getFullYear(),'number',true,4).replace('type="number"','type="number" min="2000" max="2100"')+
        select('pass_stage','합격 배지',stages,r.pass_stage).replace('<select ','<select required ')+
        '<label><input type="checkbox" required> 회원과 합격 전형을 확인했습니다.</label>'}
      ${field('note',label+' 사유 (관리자 기록)','','text',true)}
      <p class="ca-error" role="alert" hidden></p>
      <button class="op-btn ${revoke?'danger':''}">배지 ${label}하기</button></form>`);
    const form=dialog.querySelector('[data-ca-form="badge-save"]');
    form.badgeTarget=grant?{profile_id:r.id}:{profile_id:r.profile_id,id:r.id,revision:r.revision};
  }
  async function badgeSave(f,data){
    const err=f.querySelector('.ca-error'),submit=f.querySelector('button');
    if(data.note.trim().length<2){err.hidden=false;err.textContent='사유를 2자 이상 입력하세요.';return;}
    busy=true;submit.disabled=true;
    try{
      const op=f.dataset.operation;
      await rpc(op,{...data,...f.badgeTarget});
      busy=false;dialog.close();toast('배지 '+badgeEvents[op]+' 처리가 완료됐습니다.');
      if(op==='badge-grant'){resetBadges('holders');query=candidates.find(r=>r.id===f.badgeTarget.profile_id)?.nickname||'';}
      else if(offset&&rows.length===1)offset-=30;
      await load();
    }catch(e){err.hidden=false;err.textContent=message(e);}
    finally{busy=false;submit.disabled=false;}
  }
  function passField(r){
    const labels={'':'진출 경험만 인증 (합격 배지 없음)'};
    for(const stage of MoncPass.stages)labels[stage]=MoncPass.label(stage);
    return select('pass_stage','승인 시 표시할 배지',labels,MoncPass.selected(r.stage))+
      '<p class="op-caption">원본에서 합격이 확인된 전형을 선택하세요. 다음 전형에 진출했다면 통과한 이전 전형을 선택합니다.</p>';
  }
  function detail(id){selected=rows.find(r=>r.id===id);originalRead=false;const r=selected;if(!r)return;if(view==='studies')return studyDesk(r);if(view==='proofs'){const pending=r.status==='pending';open('합격 인증 심사',`<dl class="op-dl"><dt>닉네임 / 이름</dt><dd>${esc(memberLabel(r))}</dd><dt>항공사 / 연도</dt><dd>${esc(r.airline)} / ${r.recruit_year}</dd><dt>신청 전형</dt><dd>${esc(MoncPass.proofText(r.stage))}</dd><dt>접수</dt><dd>${date(r.created_at)}</dd><dt>처리 상태</dt><dd>${tag(r.status)}</dd>${r.pass_stage?`<dt>합격 배지</dt><dd>${esc(MoncPass.label(r.pass_stage))}</dd>`:''}</dl><div id="caOriginal"><p class="op-caption">원본은 비공개 보관함에서 만료되는 링크로 불러옵니다.</p>${button('original','인증 원본 열기',r.asset_id,'secondary',r.asset_state!=='ready'?'disabled':'')}</div>${pending?`<form data-ca-form="proof">${passField(r)}<fieldset class="ca-checks"><legend>승인 전 확인</legend>${['회원 이름이 원본과 일치합니다.','항공사·연도와 신청 내용이 일치합니다.','선택한 합격 전형 또는 진출 사실을 확인했습니다.'].map((t,i)=>`<label><input type="checkbox" name="check${i}"> ${t}</label>`).join('')}</fieldset>${field('note','처리 사유 (반려 시 회원에게 전달됩니다.)','','textarea',true)}<p class="op-caption">원본은 승인·반려 후 30일 보관하고 삭제하며 인증 결과는 유지합니다.</p><p class="ca-error" role="alert" hidden></p><div class="op-row-actions"><button class="op-btn" name="decision" value="approve" id="caApprove" disabled>승인하기</button><button class="op-btn danger" name="decision" value="reject">반려하기</button></div></form>`:`<p class="ca-pre">${esc(r.note)}</p><p class="op-caption">심사일 ${date(r.reviewed_at)} · 원본 만료 ${date(r.expires_at)}</p>`}`);}
    else if(view==='profiles'){const a=r.assessment;open('회원 인증·이용 상태 관리',`<h3>${esc(memberLabel(r))}</h3><p>${r.blocked?'현재 이용 제한 중입니다.':'현재 커뮤니티 이용이 가능합니다.'}</p><div class="op-row-actions">${button('assessment','실력검증 등록·수정',r.id)}${a?.active?button('assessment-revoke','실력검증 취소',r.id,'danger'):''}${button('member-block',r.blocked?'이용 제한 해제':'이용 제한',r.id,'danger')}</div><section class="op-section"><h3>현재 실력검증</h3>${a?`<p>Lv.${a.level} · ${a.method==='class'?'수업 평가':'레벨테스트'} · ${esc(a.assessed_at)}${a.valid_until?' · 유효기간 '+esc(a.valid_until):''} · ${a.active?'활성':'취소됨'}</p><p>${esc((a.confirmed_skills||[]).map(k=>skills[k]).join(' · '))}</p><p class="op-caption ca-pre">관리자 기록: ${esc(a.note)}</p>`:empty('아직 평가가 없습니다.')}</section><section class="op-section"><h3>유효한 면접 경험 인증</h3>${r.certificates.map(c=>`<div class="op-row"><div class="op-row-main"><b>${esc(c.airline)} ${c.year} · ${esc(c.pass_stage?MoncPass.label(c.pass_stage):c.stage)}</b></div>${button('certificate-revoke','인증 취소',c.id,'danger')}</div>`).join('')||empty('인증 내역이 없습니다.')}</section>`);}
    else if(view==='reports'){open('신고 내용 확인',`<p>${tag(r.status)} · 신고자 ${esc(r.nickname)}</p><h3>신고 사유</h3><p class="ca-pre">${esc(r.reason)}</p><h3>신고된 콘텐츠</h3><div class="ca-pre ca-document">${esc(r.content||'콘텐츠가 삭제되었거나 탈퇴한 회원의 내역입니다.')}</div>${r.status==='pending'?`<p class="op-caption">스터디를 숨기면 대기 중인 지원도 종료됩니다. 복원해도 지원 내역은 자동 복구되지 않습니다.</p><div class="op-row-actions">${button('report-hide','콘텐츠 숨김·신고 처리',r.id,'danger')}${button('report-dismiss','조치 없이 신고 종결',r.id)}</div>`:''}`);}
    else {const comment=view==='posts'&&sub==='comments',knowhow=view==='experiences';open(comment?'댓글 관리':knowhow?'합격 노하우 관리':'게시글 관리',`<p>${tag(r.status)}${showsPostAuthor()?'':' · '+esc(r.nickname)}</p><h3>${esc(r.title||'댓글')}</h3>${showsPostAuthor()?`<p class="ca-pre">${esc(authorIdentity(r))}</p>`:''}${knowhow?`<p>${esc(experienceMeta(r))}</p>${r.status==='published'?`<p><a class="op-text-link" href="community.html?view=thread&amp;source=experiences&amp;id=${encodeURIComponent(r.id)}" target="_blank" rel="noopener">학생 화면에서 글 보기 ↗</a></p>`:''}`:''}<div class="ca-pre ca-document">${esc(r.body)}</div>${r.status!=='deleted'?button('moderate',r.status==='hidden'?'숨김 해제':'숨기기',r.id,r.status==='hidden'?'secondary':'danger'):''}<p class="op-caption">삭제된 글·댓글은 복원할 수 없습니다.</p>`);}}
  function reason(action,id,label,extra={}){
    const study=action==='moderate'&&extra.type==='study', restore=extra.decision==='restore';
    const note=study?`<p>${esc(extra.label)} 모집글을 ${restore?'다시 공개할까요?':'숨길까요?'}</p><input type="hidden" name="note" value="${restore?'스터디 모집글 숨김 해제':'스터디 모집글 숨김'}">`:field('note','처리 사유','','textarea',true);
    open(label,`<form data-ca-form="operation" data-operation="${action}"><input type="hidden" name="id" value="${esc(id)}">${Object.entries(extra).map(([k,v])=>`<input type="hidden" name="${k}" value="${esc(v)}">`).join('')}${note}<p class="ca-error" role="alert" hidden></p><button class="op-btn danger">${esc(label)}</button></form>`);
  }
  function assessment(){const r=selected,a=r.assessment;open('몬크 실력검증 등록·수정',`<form data-ca-form="assessment"><input type="hidden" name="profile_id" value="${r.id}"><p>${esc(memberLabel(r))}</p><div class="op-form">${select('level','평가 레벨',{1:'Lv.1 기본 준비',2:'Lv.2 실전 대응',3:'Lv.3 스터디 리딩'},a?.level||1)}${select('method','평가 방식',{class:'수업 평가',test:'레벨테스트'},a?.method||'test')}${field('date','평가일',a?.assessed_at||new Date().toLocaleDateString('sv-SE',{timeZone:'Asia/Seoul'}),'date',true)}${field('valid_until','유효기간 (선택)',a?.valid_until||'','date')}</div><fieldset class="ca-checks"><legend>몬크가 확인한 항목</legend>${Object.entries(skills).map(([k,v])=>`<label><input type="checkbox" name="skills" value="${k}" ${a?.confirmed_skills?.includes(k)?'checked':''}> ${v}</label>`).join('')}</fieldset>${field('note','평가 근거·관리자 기록 (비공개)',a?.note||'','textarea',true)}<p class="ca-error" role="alert" hidden></p><button class="op-btn">평가 결과 저장</button></form>`);}
  function guideEdit(scope){const g=rows.find(r=>r.scope===scope);open(topics[scope]+' 이용 안내 공지',`<form data-ca-form="guide"><input type="hidden" name="scope" value="${scope}">${field('title','공지 제목',g?.title||'','text',true,100)}${field('body','이용 안내 본문',g?.body||'','textarea',true,10000)}<label class="ca-check"><input type="checkbox" name="active" ${g?.active?'checked':''}> 학생 화면 상단에 공개·고정</label>${field('note','변경 사유 (비공개)','','textarea',true)}<p class="ca-error" role="alert" hidden></p><button class="op-btn">공지 저장</button></form>`);}
  async function original(id){const box=document.getElementById('caOriginal'),user=activeUser;try{const r=await MONC.sb.functions.invoke('community-file',{body:{action:'read',id}});if(r.error||!r.data?.ok)throw r.error||new Error(r.data?.code);const f=r.data,url=new URL(f.url);if(!['https:','http:'].includes(url.protocol))throw new Error('bad_asset');if(!dialog.open||selected?.asset_id!==id||document.getElementById('caOriginal')!==box||user!==activeUser)return;originalRead=true;box.innerHTML=`<p><a class="op-text-link" href="${esc(f.url)}" target="_blank" rel="noopener noreferrer">원본을 새 창에서 보기 ↗</a></p>${f.mime==='application/pdf'?`<iframe class="ca-original" title="인증 원본 PDF" src="${esc(f.url)}" referrerpolicy="no-referrer"></iframe>`:/^image\/(png|jpeg)$/.test(f.mime)?`<img class="ca-original" src="${esc(f.url)}" alt="제출한 면접 경험 인증 원본">`:''}<p class="op-caption">원본을 확인한 뒤 아래 확인 항목을 선택해 주세요.</p>`;approveState();}catch(error){if(!box.isConnected)return;box.innerHTML=`<p class="ca-error" role="alert">${esc(message(error))}</p>${button('original','다시 열기',id)}`;}}
  function approveState(){const form=dialog.querySelector('[data-ca-form="proof"]');if(form)form.querySelector('#caApprove').disabled=busy||!originalRead||![...form.querySelectorAll('input[type=checkbox]')].every(c=>c.checked);}
  async function copyExperienceLink() {
    const link=new URL(experienceSharePath,location.href).href;
    try {
      await navigator.clipboard.writeText(link);
      toast('노하우 공유 링크를 복사했습니다.');
    } catch (_) {
      open('노하우 공유 링크',`<label class="op-field" for="caExperienceLink">공유 주소
        <input id="caExperienceLink" value="${esc(link)}" type="url" readonly>
      </label>`);
      document.getElementById('caExperienceLink').select();
    }
  }
  async function deleteStudy(id){
      const row=rows.find(item=>item.id===id);
      if(!row||busy)return;
      busy=true;
      try {
        if(!await MONCStudyDelete(id,row.title))return;
        if(dialog.open)dialog.close();
        if(rows.length===1 && offset>0)offset=Math.max(0,offset-30);
        await load();
        toast('스터디를 삭제했습니다.');
      } catch(error){toast(error.message);} finally {busy=false;}
      return;
    }
  async function click(event){const n=event.target.closest('[data-ca]');if(!n||busy)return;const action=n.dataset.ca,id=n.dataset.id;if(action==='badge-tab'){resetBadges(id);return load();}
    if(action==='badge-start')return badgeStart();
    if(action==='badge-pick')return badgeForm('badge-grant',id);
    if(action==='badge-edit'||action==='badge-revoke')return badgeForm(action,id);
    if(action==='group')return nav(groups.find(g=>g[0]===id)[2][0]);if(action==='area')return nav(id);if(action==='member-search')return nav('profiles');if(action==='copy-experience-link')return copyExperienceLink();if(action==='refresh')return load();if(action==='sub'){sub=id;query='';status='';offset=0;return load();}if(action==='guides')return nav('guides');if(action==='previous'||action==='next'){offset=Math.max(0,offset+(action==='next'?30:-30));return load();}if(action==='overview-proof'){resetBadges();view='proofs';status='pending';offset=0;await load();return detail(id);}if(action==='study-delete' && view==='studies')return deleteStudy(id);
    if(action==='detail')return detail(id);if(action==='guide-edit')return guideEdit(id);if(action==='original')return original(id);if(action==='close')return close();if(action==='assessment')return assessment();if(action==='moderate')return reason('moderate',id,selected.status==='hidden'?'숨김 해제':'콘텐츠 숨기기',{type:view==='studies'?'study':view==='posts'&&sub==='comments'?'comment':'post',decision:selected.status==='hidden'?'restore':'hide',label:selected.title||'댓글'});if(action==='member-block')return reason('member-block','',selected.blocked?'이용 제한 해제':'커뮤니티 이용 제한',{profile_id:id,blocked:String(!selected.blocked),label:selected.nickname});if(action==='assessment-revoke')return reason(action,'','실력검증 취소',{profile_id:id,label:selected.nickname});if(action==='certificate-revoke')return reason(action,id,'면접 경험 인증 취소',{label:selected.nickname});if(action==='report-hide'||action==='report-dismiss')return reason('report-resolve',id,action==='report-hide'?'숨김·신고 처리':'신고 종결',{decision:action==='report-hide'?'hide':'dismiss',label:selected.content?.slice(0,100)||'신고 콘텐츠'});}
  async function submit(event){const f=event.target.closest('[data-ca-form]');if(!f)return;event.preventDefault();if(busy||!f.reportValidity())return;const fd=new FormData(f),data=Object.fromEntries(fd);if(f.dataset.caForm==='badge-filter'){query=data.q;badgeAir=data.airline;badgeStage=data.pass_stage;status=data.status||'';offset=0;return load();}
    if(f.dataset.caForm==='badge-find')return badgeFind(data.q);
    if(f.dataset.caForm==='badge-save')return badgeSave(f,data);
    if(f.dataset.caForm==='search'){query=String(data.q||'');status=String(data.status||'');topic=String(data.topic||'');experienceKind=String(data.kind||'');offset=0;return load();}let action=f.dataset.operation;if(f.dataset.caForm==='proof'){action='proof-decide';data.id=selected.id;data.label=selected.nickname+' · '+selected.airline+' '+selected.stage;data.decision=event.submitter?.value;data.checks=[0,1,2].map(i=>fd.has('check'+i));if(data.decision==='approve'&&!originalRead)return;}if(f.dataset.caForm==='assessment'){action='assessment-save';data.level=Number(data.level);data.skills=fd.getAll('skills');data.label=selected.nickname;}if(f.dataset.caForm==='guide'){action='guide-save';data.active=fd.has('active');}if(action==='member-block')data.blocked=data.blocked==='true';const error=f.querySelector('.ca-error');if(!data.note||data.note.trim().length<2){error.textContent='처리 사유를 2자 이상 입력해 주세요.';error.hidden=false;return;}busy=true;f.querySelectorAll('button').forEach(b=>b.disabled=true);try{await rpc(action,data);busy=false;dialog.close();toast('관리 결과를 저장했습니다.');await load();}catch(err){error.textContent=message(err);error.hidden=false;}finally{busy=false;f.querySelectorAll('button').forEach(b=>b.disabled=false);approveState();}}
  async function mount(initial){root=document.getElementById('communityAdminApp');if(!root)return;if(!ready){ready=true;dialog=document.getElementById('caDialog');MONC.sb.auth?.onAuthStateChange((_event,session)=>{if(activeUser&&session?.user.id!==activeUser)invalidate();});root.addEventListener('click',click);root.addEventListener('submit',submit);dialog.addEventListener('click',click);dialog.addEventListener('submit',submit);dialog.addEventListener('change',approveState);dialog.addEventListener('cancel',e=>{if(busy)e.preventDefault();});dialog.addEventListener('close',()=>{document.getElementById('caDialogBody').innerHTML='';focusBefore?.focus();});document.querySelector('#caDialog [data-ca="close"]').addEventListener('click',close);}if(loading)return;try{if(!(await MONC.requireAdmin())||!(await MONC.requireConsent()))return;activeUser=(await MONC.getSession())?.user.id||null;if(!activeUser)return;if(['studies','history','reports','proofs','profiles'].includes(initial))return nav(initial);await load();}catch(error){root.innerHTML=`<p class="ca-error" role="alert">${esc(message(error))}</p>`;}}
  window.MONCCommunityAdmin={mount};
})();
