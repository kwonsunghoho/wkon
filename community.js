/* 회원 정보 원장은 기존 MONC를 사용하고 커뮤니티는 제한된 RPC로만 읽고 쓴다. */
(function () {
  'use strict';
  const app = document.getElementById('community-app'), dialog = document.getElementById('community-dialog');
  const desk=document.documentElement.hasAttribute('data-study-desk');
  if(desk){
    if(!window.frameElement?.classList.contains('ca-study-frame')||!parent.MONC){
      app.textContent='관리자 화면에서 스터디 관리를 열어 주세요.';
      return;
    }
    window.MONC=parent.MONC;
  }
  const headers = [document.getElementById('navbar'), document.querySelector('.iab')].filter(Boolean);
  if (headers.length) {
    const alignNavigation=()=>{
      const bottom=Math.max(...headers.map(header=>header.getBoundingClientRect().bottom));
      app.style.setProperty('--cm-nav-top',`${bottom}px`);
    };
    if (typeof ResizeObserver==='function') {
      const observer=new ResizeObserver(alignNavigation);
      headers.forEach(header=>observer.observe(header));
    }
    alignNavigation();
  }
  const body = document.getElementById('dialog-body'), title = document.getElementById('dialog-title');
  const skills = { basic:'기본 신상답변 보유', experience:'경험답변 정리', voice:'발성·스피치 구사', followup:'추가 질문 대응', situation:'상황문항 대응', video:'영상면접 준비', feedback:'피드백 가능', lead:'스터디 진행 가능' };
  const topics = { prep:'승준정보', hair:'헤메&샵', free:'자유게시판' };
  const communitySections = [['home','홈'],['board','게시판'],['experiences','합격 노하우'],['studies','스터디·활동'],['activity','내 활동']];
  const activity=window.MONCActivity;
  const studySections = { ...activity.categories, interview:'면접 스터디' };
  const experience=window.MONCExperiences;
  let currentExperience=null;
  const pendingVotes=new Set();
  const cats = { question:'질문', info:'정보 공유', free:'자유글' };
  const levels = ['실력검증 전','기본 준비','실전 대응','스터디 리딩'];
  const statuses = { pending:'확인 중', approved:'승인', rejected:'반려', withdrawn:'철회', accepted:'참여 승인', removed:'참여 종료', closed:'모집 마감', ended:'스터디 종료', published:'공개', hidden:'숨김', open:'모집 중' };
  const scopes = { private:'나만 보기', organizer:'내가 지원한 스터디 모집자·몬크 운영 관리자', members:'몬크 회원' };
  const studyTagSuggestions = ['자기소개','영상면접','영어면접','초보환영'];
  const studyAdminNotes = {
    'study-save-companion':'스터디 모집글 수정',
    'study-guide':'스터디 참여 안내 수정',
    'study-close':'스터디 모집 마감',
    'study-reopen':'스터디 재모집',
    'study-end':'스터디 활동 종료',
    'study-transfer':'스터디 조장 인계',
    'study-remove-member':'스터디 참여자 내보내기',
    'application-accept':'스터디 참여 승인',
    'application-reject':'스터디 지원 제외'
  };
  let conditionSequence = 0;
  let studyActivity=null;
  let operator=false, adminQuery='', adminStatus='', adminOffset=0, adminNext=false, pendingOperation=null;
  let me = null, session = null, consent = false, items = [], current = null, ownState = {}, sequence = 0, previousFocus;
  let commentThread = null;
  let filters = readFilters(), next = null, currentUrl = location.href;
  function replaceUrl(url) {
    history.replaceState(history.state,'',url);
    currentUrl=location.href;
  }
  function readFilters() { const q=new URLSearchParams(location.search);return {study_category:activity.categories[q.get('study_category')]?q.get('study_category'):'',category:'',topic:topics[q.get('topic')]?q.get('topic'):'',q:(q.get('q')||'').slice(0,120),mode:['online','offline'].includes(q.get('mode'))?q.get('mode'):'',verified:(!q.get('study_category')||q.get('study_category')==='interview')&&q.get('verified')==='1',recruitment:['open','closed','ended'].includes(q.get('recruitment'))?q.get('recruitment'):'all'}; }
  function syncFilters() { const q=new URLSearchParams(location.search);for(const key of ['topic','q','mode','verified','recruitment','study_category']){const v=filters[key];if(v)q.set(key,key==='verified'?'1':v);else q.delete(key);}replaceUrl('community.html?'+q.toString()); }
  const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const tag = (t, neutral=false) => `<span class="cm-tag${neutral?' cm-tag-neutral':''}">${esc(t)}</span>`;
  const date = value => value ? new Date(value).toLocaleDateString('ko-KR',{timeZone:'Asia/Seoul',month:'numeric',day:'numeric'}) : '';
  const btn = (action, text, id='', ghost=false, extra='') => `<button type="button" class="cm-btn${ghost?'-ghost':''}" data-action="${action}" data-id="${esc(id)}" ${extra}>${esc(text)}</button>`;
  const empty = (text, help='') => `<div class="cm-empty"><b>${esc(text)}</b>${esc(help)}</div>`;
  const route = () => { const q=new URLSearchParams(location.search); return {view:q.get('view')||'home',id:q.get('id')||''}; };
  const path = (view,id='') => `community.html?view=${encodeURIComponent(view)}${id?'&id='+encodeURIComponent(id):''}`;
  function studyPath(id,panel) {
    const query=new URLSearchParams(location.search);
    query.set('view','study');query.set('id',id);query.set('panel',panel);
    return 'community.html?'+query.toString();
  }
  const field = (name,label,value='',type='text',max=100,required=false) => `<div class="cm-field"><label class="cm-label" for="f-${name}">${esc(label)}</label>${type==='textarea'?`<textarea id="f-${name}" name="${name}" maxlength="${max}" ${required?'required':''}>${esc(value)}</textarea>`:`<input id="f-${name}" name="${name}" type="${type}" value="${esc(value)}" maxlength="${max}" ${required?'required':''}>`}</div>`;
  const select = (name,label,options,value='') => `<div class="cm-field"><label class="cm-label" for="f-${name}">${esc(label)}</label><select id="f-${name}" name="${name}">${Object.entries(options).map(([v,t])=>`<option value="${esc(v)}" ${String(value)===v?'selected':''}>${esc(t)}</option>`).join('')}</select></div>`;
  const checks = (name,selected=[]) => `<div class="cm-radio-list">${Object.entries(skills).map(([v,t])=>`<label class="cm-check"><input type="checkbox" name="${name}" value="${v}" ${selected.includes(v)?'checked':''}>${t}</label>`).join('')}</div>`;
  const errorText = e => { if(e?.activityMessage)return e.message;
    if(String(e?.message||e).includes('bad_study_texts')) return '모집 조건은 10개·각 200자, 태그는 5개·각 20자까지 입력해 주세요.';
    if(String(e?.message||e).includes('experience_year_required')) return '채용 시기를 선택하려면 연도도 골라 주세요.';
    if(String(e?.message||e).includes('nickname_required')) return '글에 표시할 닉네임을 입력해 주세요.';
    if(String(e?.message||e).includes('nickname_invalid')) return '닉네임을 2~16자로 다시 입력해 주세요.';
    if(String(e?.message||e).includes('video_required')) return '영상면접 결과와 가장 많이 고친 점을 입력해 주세요.';
    if(String(e?.message||e).includes('specs_invalid')) return '입력한 지원 당시 스펙을 다시 확인해 주세요.';
    if(String(e?.message||e).includes('video_invalid')) return '영상면접 항목을 확인해 주세요. 각 답변은 500자까지 입력할 수 있어요.';
    if(String(e?.message||e).includes('bad_experience')) return '국내 항공사와 서류·영상·임원·최종 중 전형을 확인해 주세요.';
    if(String(e?.message||e).includes('bad_action')) return '새 모집 기능을 준비 중입니다. 입력 내용은 그대로 두고 잠시 후 다시 시도해 주세요.';
    const s=String(e?.message||e||'');
    const translations={
      round_invalid:'이름은 4자 이상, 소개는 10자 이상 입력하고 장소를 확인해 주세요.',
      round_past:'변경하면 신청 마감 시각이 이미 지납니다. 더 늦은 시작 시간을 선택해 주세요.',
      round_changed:'수업 시간이 변경됐어요. 새 일정을 확인한 뒤 다시 신청해 주세요.',
      monthly_closed:'이 반은 접수 기간이 아니에요. 모집 일정을 다시 확인해 주세요.',
      monthly_students:'학생 전용 신청입니다. 로그인 정보와 약관 동의를 확인해 주세요.',
      monthly_managed:'자동 모집 중인 반입니다. 마감 시각에 개강 여부가 결정됩니다.',
      monthly_changed:'모집 일정이 바뀌었습니다. 새로고침 후 확인해 주세요.',
      monthly_host:'커뮤니티 프로필과 활동 가능한 운영자 계정을 확인해 주세요.',
      monthly_time:'후보 시간과 확정 시간을 다시 확인해 주세요.',
      monstudy_student:'현재 재학생 인증이 유효하지 않아 신청하거나 승인할 수 없어요.',
      monstudy_completion:'8주 정규수업 수료 기록이 확인되지 않아 신청하거나 승인할 수 없어요.',
      bad_monstudy:'몬스터디 종류와 정원을 확인해 주세요.',
      badge_unavailable:'현재 보유한 배지가 아닙니다. 창을 닫고 다시 선택해 주세요.',bad_meetup_time:'모이는 시간을 올바르게 선택해 주세요.',bad_meetup_place:'집결 장소는 200자 이하로 입력해 주세요.',contact_consent_required:'조장에게 실명·연락처 제공에 동의해 주세요.',contact_owner_changed:'조장이 변경됐어요. 창을 닫고 새 조장을 확인한 뒤 다시 동의해 주세요.',contact_incomplete:'마이페이지에서 실명과 휴대폰 번호를 확인해 주세요.',login_required:'로그인·동의·기본 정보를 먼저 확인해 주세요.',profile_required:'닉네임을 먼저 만들어 주세요.',forbidden:'이 작업을 할 권한이 없습니다.',not_found:'삭제되었거나 더 이상 볼 수 없는 내용입니다.',bad_asset:'파일을 확인할 수 없습니다. 다시 첨부해 주세요.',not_eligible:'스터디의 인증·준비 조건을 충족하지 않습니다.',study_full:'정원이 찼습니다.',study_closed:'모집이 종료되었습니다.',already_joined:'이미 참여 중인 스터디입니다.',already_processed:'이미 처리된 요청입니다. 새로 확인해 주세요.',blocked:'커뮤니티 이용이 제한된 계정입니다.',rate_limited:'잠시 후 다시 시도해 주세요.',transfer_required:'다른 참여자에게 모집자 역할을 인계한 뒤 나갈 수 있습니다.',reason_required:'처리 사유를 입력해 주세요.',bad_date:'평가일은 오늘 또는 이전 날짜로 입력해 주세요.',bad_file_type:'선택한 파일의 형식을 확인해 주세요.',file_too_large:'첨부 가능한 파일 크기를 초과했습니다.'};
    for(const [k,v] of Object.entries(translations)) if(s===k||s.includes('community:'+k)) return v;
    if(s.includes('community_nickname_unique')) return '이미 사용 중인 닉네임입니다.';
    if(e?.code==='PGRST202'||s.includes('Could not find the function')) return '커뮤니티 준비 중입니다. 잠시 후 다시 방문해 주세요.';
    if(s.includes('check constraint')||s.includes('bad_skills')) return '입력 길이와 선택 항목을 확인해 주세요.';
    return '처리하지 못했습니다. 입력 내용은 그대로 두고 다시 시도해 주세요.';
  };
  async function rpc(group,action,data={}) {
    if(group==='member'&&operator){
      const operation=action==='application-decide'?(data.decision==='accept'?'application-accept':'application-reject'):action;
      const note=studyAdminNotes[operation];
      if(note&&(operation!=='study-save-companion'||data.id))data={...data,note};
    }
    const result=await MONC.sb.rpc('community_'+group,{p_action:action,p_data:data});
    if(result.error) throw result.error;
    if(!result.data?.ok) throw new Error('요청 실패');
    return result.data;
  }
  async function file(action,data={}) {
    const result=await MONC.sb.functions.invoke('community-file',{body:data instanceof FormData?data:{action,...data}});
    if(result.error || !result.data?.ok) throw result.error||new Error(result.data?.code||'파일 요청 실패');
    return result.data;
  }
  function toast(text) { const n=document.getElementById('community-toast'); n.textContent=text;n.hidden=false;clearTimeout(toast.timer);toast.timer=setTimeout(()=>n.hidden=true,3500); }
  function open(label,html) { if(!dialog.open)previousFocus=document.activeElement;title.textContent=label;body.innerHTML=html;if(!dialog.open) dialog.showModal();document.body.classList.add('cm-sheet-open'); }
  function close() { dialog.close(); }
  function loginHref() { return `login.html?returnTo=${encodeURIComponent('community.html'+location.search)}`; }
  dialog.addEventListener('close',()=>{document.body.classList.remove('cm-sheet-open');previousFocus?.focus();});
  dialog.addEventListener('click',e=>{if(e.target===dialog || e.target.closest('[data-close]')) close();});
  function form(label,name,html,submit='저장하기') { open(label,`<form data-form="${name}" ${name==='study'?'novalidate':''}>${html}<p class="cm-form-error" role="alert" hidden></p><button class="cm-btn cm-full" type="submit">${esc(submit)}</button></form>`); if(name==='study')dialog.scrollTop=0; }
  async function member(profileNeeded=false) {
    const previousUser=session?.user.id;
    session=await MONC.getSession();
    if(previousUser && previousUser!==session?.user.id) { me=null;consent=false;close();toast('계정이 바뀌었어요. 다시 확인해 주세요.');render();return false; }
    if(!session) { open('로그인하고 함께 참여하세요',`<div class="cm-login-copy"><p>글과 댓글은 누구나 읽을 수 있어요.</p><p>글쓰기·댓글·스터디 지원·프로필 확인은 <span class="cm-login-next">로그인 후 이용하세요.</span></p></div><a class="cm-btn cm-full" href="${esc(loginHref())}">로그인·가입하기</a>`);return false; }
    if(!(await MONC.requireConsent())) return false;
    consent=true;operator=(await MONC.getMyProfile())?.role==='admin';
    if(!me) me=(await rpc('member','profile')).item;
    if(profileNeeded&&!me&&!operator) { editProfile(null,true);return false; }
    return true;
  }
  function sectionView(view) {
    if (view==='thread') return new URLSearchParams(location.search).get('source')==='experiences'?'experiences':'board';
    return ({study:'studies','study-admin':'studies',profile:'activity'})[view]||view;
  }
  function boardNewsBadge(topic='') {
    return `<span class="board-news-badge" data-board-news data-topic="${esc(topic)}" hidden>NEW</span>`;
  }
  function categoryNavigation(section, current) {
    if (section!=='board' && section!=='studies') return '';
    const study=section==='studies';
    const key=study?'study_category':'topic';
    const categories=study?studySections:topics;
    return `<nav class="cm-category-nav" aria-label="${study?'스터디·활동 분류':'게시판 분류'}">
      ${[['','전체'],...Object.entries(categories)].map(([value,label])=>{
        const params=new URLSearchParams(location.search);
        params.set('view',section);
        params.delete('id');
        params.delete('source');
        params.delete('volunteer_id');
        if (study && value!==current) {
          params.delete('companions');
          params.delete('verified');
        }
        if (value) params.set(key,value);
        else params.delete(key);
        return `<a href="community.html?${esc(params.toString())}" data-community-category data-category="${value}" ${value===current?'aria-current="page"':''}>${label}${study?'':boardNewsBadge(value)}</a>`;
      }).join('')}</nav>`;
  }
  function sectionNavigation(active) {
    return `<nav class="cm-section-nav" aria-label="커뮤니티">
      ${communitySections.map(([view,label])=>{
        const badge=view==='experiences'?boardNewsBadge('knowhow'):view==='board'?boardNewsBadge():'';
        return `<a href="${path(view)}" data-route="${view}" ${view===active?'aria-current="page"':''}>${icon(view)}<span class="board-news-label">${label}${badge}</span></a>`;
      }).join('')}
    </nav>`;
  }
  function shell(view) {
    app.classList.remove('sm-mode');
    const active=sectionView(view);
    const categories=view==='thread'?'':categoryNavigation(active,active==='studies'?filters.study_category:filters.topic);
    const label=active==='experiences'?'합격 노하우':view==='study-admin'?'스터디 운영 관리':view==='home'?'승준 커뮤니티':view==='studies'||view==='study'?'스터디·활동':view==='profile'?(route().id?'스터디 프로필':'내 프로필'):view==='activity'?'내 활동':view==='admin'?'커뮤니티 관리':'게시판';
    document.title=label+' — MONC 몬크';
    app.innerHTML=`<div class="cm-layout">${sectionNavigation(active)}<div class="cm-content">
      ${view==='thread'?'':`<header class="cm-page-head"><div><h1>${label}</h1><p>${view==='home'?'승준정보부터 헤메&샵까지. 궁금한 건 묻고, 필요한 정보는 검색하세요.':active==='experiences'?'국내 항공사 전형별 준비법과 지원 정보를 나눠요.':view==='studies'||view==='study'?'면접 준비부터 어학·봉사까지, 함께할 사람을 찾아보세요.':view==='profile'?(route().id?'준비 항목·답변 샘플·인증을 확인하세요.':'준비 항목·답변 샘플·인증으로 나를 소개하세요.'):view==='admin'?'인증 심사와 커뮤니티 운영':view==='activity'?'인증 신청, 스터디 지원, 내가 남긴 글을 확인하세요.':'궁금한 점을 묻고, 채용·면접·헤메&샵 정보를 나누세요.'}</p></div><button type="button" class="cm-icon-btn" data-action="notices" aria-label="알림">${icon('bell')}</button></header>`}
      ${['home','board','experiences','activity'].includes(view)?passEntry():''}
      ${categories?`<div class="cm-navigation">${categories}</div>`:''}<main id="main" class="cm-main${view==='thread'?' cm-thread-page':''}"><p role="status">불러오는 중입니다.</p></main>
    </div></div><footer class="cm-footer">MONC<span>함께 준비하는 몬크</span></footer>`;
    window.dispatchEvent(new Event('monc:community-route'));
  }
  function icon(type) { const paths={experiences:'M5 4h14v16H5V4Zm3 4h8m-8 4h8m-8 4h5',bell:'M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4',user:'M16 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0M4 21v-2a8 8 0 0 1 16 0v2',activity:'M16 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0M4 21v-2a8 8 0 0 1 16 0v2',search:'M15 15l5 5M17 10a7 7 0 1 1-14 0 7 7 0 0 1 14 0',home:'M3 10l9-7 9 7v11h-6v-7H9v7H3Z',board:'M4 4h16v13H9l-5 4ZM8 8h8M8 12h6',studies:'M15 8a3 3 0 1 1-6 0 3 3 0 0 1 6 0M7 21v-3a5 5 0 0 1 10 0v3M3 21v-3a4 4 0 0 1 3-4M21 21v-3a4 4 0 0 0-3-4M4 5a3 3 0 0 1 1 6M20 5a3 3 0 0 0-1 6'};return `<svg aria-hidden="true" class="cm-icon" viewBox="0 0 24 24"><path d="${paths[type]||paths.user}"/></svg>`; }
  function studyHelpHTML() { return `<details class="cm-study-help"><summary>스터디·활동은 어떻게 이용하나요?</summary><ol><li>일정과 참여 조건이 맞는 모집글을 찾아요.</li><li>참여자의 프로필·준비 항목·인증을 확인해요.</li><li>지원 후 모집자가 승인하면 함께 시작해요.</li></ol><p>면접 경험 인증은 합격 메일·합격증을 몬크가 확인한 결과예요. 실력검증은 수업 평가·레벨테스트 결과예요. 뱃지는 참여자 개인에게 부여하며, 팀을 자동으로 편성하지는 않아요.</p></details>`; }
  function searchHTML(studies=false) { return `<form data-search class="cm-search"><label for="community-search" class="cm-sr-only">${studies?'스터디 검색':'글과 댓글 검색'}</label><input id="community-search" class="cm-input" name="q" value="${esc(filters.q)}" placeholder="${studies?'지역·항공사·태그 검색':'궁금한 내용을 글·댓글에서 검색'}" maxlength="120"><button type="submit" class="cm-icon-btn" aria-label="검색">${icon('search')}</button></form>`; }
  function topicsHTML() {
    return `<div class="cm-filter-tabs">${[['','전체'],...Object.entries(topics)].map(([value,label])=>
      `<button type="button" class="cm-btn-ghost cm-topic-button" data-action="topic" data-id="${esc(value)}" aria-pressed="${filters.topic===value}">${label}${boardNewsBadge(value)}</button>`
    ).join('')}</div>`;
  }
  function recruitingOverview(studies) {
    if (!studies.length) return '';
    return `<section class="cm-section" aria-labelledby="cm-recruiting-heading">
      <div class="cm-section-head"><h2 id="cm-recruiting-heading">모집 중인 스터디</h2>
        <a class="cm-text-link" href="community.html?view=studies&amp;recruitment=open">전체 보기 →</a></div>
      <div class="cm-thread-list">${studies.slice(0,2).map(study=>`<article class="cm-post">
        <div class="cm-post-head">${esc(activity.categories[study.study_category]||'면접 준비')}${tag('모집 중',true)}</div>
        <button type="button" class="cm-post-title" data-action="study" data-id="${esc(study.id)}">${esc(study.title)}</button>
        ${studyOrganizer(study)}</article>`).join('')}</div></section>`;
  }
  async function overview(main,turn) {
    const [posts,popular,studies] = await Promise.all([
      rpc('read','posts',{limit:4}),
      experience.popular().catch(()=>null),
      rpc('read','studies',{recruitment:'open',limit:2}).catch(()=>null)
    ]);
    if (turn !== sequence) return;

    const recentPosts = posts.items.slice(0,4).map(postHTML).join('')
      || empty('아직 올라온 글이 없어요.','궁금한 점이나 함께 나눌 정보를 첫 글로 남겨 주세요.');
    main.classList.add('cm-overview');
    main.innerHTML = `<monstudy-notice></monstudy-notice><div class="cm-overview-grid"><section class="cm-section" aria-labelledby="cm-recent-heading">
        <div class="cm-section-head">
          <h2 id="cm-recent-heading">최근 게시판 글</h2>
          <a class="cm-text-link" href="${path('board')}" data-route="board">전체 보기 →</a>
        </div>
        ${searchHTML()}${topicsHTML()}
        <div class="cm-thread-list">${recentPosts}</div>
      </section>
      <aside class="cm-overview-aside" aria-label="합격 노하우와 모집 중인 스터디">${experience.homeHTML(popular?.items || [])}${recruitingOverview(studies?.items || [])}</aside></div>
      <a class="cm-program-entry" href="index.html">면접 준비 둘러보기 →</a>`;
    experience.hydrateMetrics(main);
    window.dispatchEvent(new Event('monc:board-news-layout'));
  }
  function navigate(view,id='',fromExperiences=false) {
    const from=route().view;
    const fromExperienceThread=from==='thread'&&new URLSearchParams(location.search).get('source')==='experiences';
    // 같은 목록과 상세 사이에서는 주소의 검색 조건을 함께 전달한다.
    const sameList=(from==='board'&&view==='thread'&&!fromExperiences)||(from==='thread'&&view==='board'&&!fromExperienceThread)
      ||(from==='studies'&&view==='study')||(from==='study'&&view==='studies')
      ||(from==='experiences'&&view==='thread')||(fromExperienceThread&&(view==='experiences'||fromExperiences));
    const query=sameList?new URLSearchParams(location.search):new URLSearchParams();
    query.set('view',view);if(id)query.set('id',id);else query.delete('id');
    if(view!=='study')query.delete('panel');
    if(view==='thread'&&(fromExperiences||from==='experiences'))query.set('source','experiences');else query.delete('source');
    goToCommunity('community.html?'+query.toString());
  }
  function goToCommunity(url,replace=false) {
    close();
    if(new URL(url,location.href).href===location.href) {
      window.scrollTo(0,0);
      return;
    }
    if(replace)history.replaceState(null,'',url);
    else history.pushState(null,'',url);
    currentUrl=location.href;
    filters=readFilters();
    next=null;
    window.scrollTo(0,0);
    render();
  }
  addEventListener('monc:community-navigate',event=>{
    event.preventDefault();
    goToCommunity(event.detail.href,event.detail.replace);
  });
  async function renderDesk(){
    const turn=++sequence,main=document.getElementById('main'),id=route().id;
    main.innerHTML='<p role="status">스터디 정보를 불러오고 있습니다.</p>';
    try{
      if(!session||!consent||!operator||!id)throw new Error('community:forbidden');
      const state=await rpc('member','study-state',{id});
      if(turn!==sequence)return;
      if(!state.administrator||!state.can_manage||state.item?.id!==id)throw new Error('community:forbidden');
      const row={id};
      try{await loadRoomEntries([row]);}catch{ /* 스터디룸 조회와 참여자 관리는 독립적으로 동작한다. */ }
      if(turn!==sequence||(await MONC.getSession())?.user.id!==session.user.id)return;
      ownState={...state,desk:true,room_available:!!row.room_entry,room_deletable:row.room_entry?.can_delete===true};
      current=state.item;
      main.innerHTML=MONCStudyManagement.render(current,ownState);
    }catch(err){
      if(turn!==sequence)return;
      current=null;ownState={};
      main.innerHTML=`<div class="cm-error" role="alert">${esc(errorText(err))}<br>${btn('retry','다시 불러오기','',true)}</div>`;
    }
  }
  async function render(entry) {
    if(desk)return renderDesk();
    clearTimeout(monthlyTimer);
    const turn=++sequence,{view,id}=route();shell(view);let main=document.getElementById('main');
    currentExperience=null;
    try {
      const initialMember=entry?.checked && session && consent && session.user.id===entry.uid;
      if(['profile','activity','admin','study-admin'].includes(view)&&!initialMember&&!(await member())) { main.innerHTML='<div class="cm-empty">회원만 볼 수 있는 화면입니다.</div>';return; }
      if(view==='home') { await overview(main,turn); }
      else if(view==='experiences') {
        experience.mount(main,openExperienceForm,replaceUrl);
        const url=new URL(location.href);
        if(url.searchParams.get('compose')==='share' && await member(true) && turn===sequence) {
          await showExperienceForm({kind:'note'});
          url.searchParams.delete('compose');
          replaceUrl(url);
        }
      }
      else if(view==='admin') { if(!(await MONC.requireAdmin())) return;location.replace('admin.html?tab=community');return; }
      else if(view==='study-admin') { await adminStudies(main,turn); }
      else if(view==='profile') { const p=(await rpc('member','profile',id?{id}:{})).item;if(turn!==sequence)return;if(!id)me=p;current=p;main.innerHTML=p?profileHTML(p):`<div class="cm-empty">${id?'볼 수 없는 프로필입니다.':`스터디에 보여줄 내 프로필을 만들어 보세요.<br><br>${btn('profile-edit','프로필 만들기')}`}</div>`;
      }
      else if(view==='activity') {
        const [data,profile]=await Promise.all([rpc('member','activity'),rpc('member','profile')]);
        if(turn!==sequence)return;
        try{await loadRoomEntries(data.studies);}catch{ /* 입장 권한 확인 실패 시에도 내 활동은 표시한다. */ }
        if(turn!==sequence)return;
        if(profile)me=profile.item;
        main.innerHTML=activityHTML(data);
      }
      else if(view==='thread') {
        const [data,meta]=await Promise.all([rpc('read','thread',{id}),experience.item(id).catch(()=>null)]);
        if(turn!==sequence)return;
        current=data.item;currentExperience=current?meta:null;ownState={};
        const [state,answers]=await Promise.all([
          current&&session&&consent?rpc('member','thread-state',{id}):{},
          meta?.kind==='request'?experience.answers(id).catch(()=>[]):[]
        ]);
        if(turn!==sequence)return;
        ownState=state;
        if (currentExperience) {
          const url=new URL(location.href);
          if (url.searchParams.get('source')!=='experiences') {
            url.searchParams.set('source','experiences');
            replaceUrl(url);
            shell(view);
            main=document.getElementById('main');
          }
        }
        main.innerHTML=current?threadHTML(current)+experience.answersHTML(answers,location.search):empty('볼 수 없는 글입니다.');
        if (currentExperience?.kind==='note') {
          experience.recordView(main,currentExperience,!operator&&!currentExperience.mine&&!ownState.mine);
        } else if (answers.length) experience.hydrateMetrics(main);
        if (current) {
          const seenTopics=currentExperience ? (currentExperience.kind==='note'?['knowhow']:[]) : [current.topic];
          for (const topic of seenTopics) window.dispatchEvent(new CustomEvent('monc:board-thread-read',{
            detail:{topic,created_at:current.created_at}
          }));
        }
      }
      else if(view==='study') {
        ownState={};
        if(session&&consent){
          const state=await rpc('member','study-state',{id});
          if(turn!==sequence)return;
          if(state.joined||state.owner||state.can_manage){
            const row={id};
            await loadRoomEntries([row]);
            state.room_available=!!row.room_entry;
            state.room_deletable=row.room_entry?.can_delete===true;
            if(turn!==sequence)return;
          }
          ownState=state;
        }
        const data=ownState.item?{item:ownState.item}:await rpc('read','study',{id});if(turn!==sequence)return;current=data.item;
        if(!filters.study_category&&studySections[current?.study_category]) {
          app.querySelector('.cm-category-nav').outerHTML=categoryNavigation('studies',current.study_category);
          window.dispatchEvent(new Event('monc:community-route'));
        }
        const url=new URL(location.href), reopening=url.searchParams.get('panel')==='reopen';
        if(reopening){
          url.searchParams.set('panel','settings');
          replaceUrl(url);
        }
        const showManagement=ownState.can_manage&&url.searchParams.get('panel')!=='info';
        app.classList.toggle('sm-mode',!!showManagement);
        main.innerHTML=current?(showManagement?MONCStudyManagement.render(current,ownState):studyDetailHTML(current)):empty('볼 수 없는 모집글입니다.');
        if(!showManagement&&url.searchParams.get('panel')==='info')main.querySelector('.cm-detail-hero h2')?.focus({preventScroll:true});
        if(reopening&&ownState.can_manage&&MONCStudyManagement.canReopen(current)){
          main.querySelector('[data-action="study-reopen"]')?.focus({preventScroll:true});
          studyReopenForm(current);
        }
      }
      else { await listing(main,view,turn,entry?.list); }
      if(turn===sequence)loadGuides(main,view,turn);
    } catch(e) { if(turn===sequence)main.innerHTML=`<div class="cm-error" role="alert">${esc(errorText(e))}<br><br>${btn('retry','다시 불러오기','',true)}</div>`; }
  }
  async function loadGuides(main,view,turn) {
    if(!['board','studies'].includes(view))return;
    try {
      const result=await MONC.sb.rpc('community_guides',{p_scope:view==='studies'?'studies':filters.topic||''});
      if(result.error||!result.data?.ok||turn!==sequence)return;
      const entries=result.data.items.filter(g=>view==='studies'?g.scope==='studies':g.scope!=='studies');
      if(entries.length)main.insertAdjacentHTML('afterbegin',`<section class="cm-board-guides" aria-label="게시판 이용 안내">${entries.map(g=>`<details><summary><span>공지</span>${esc(g.title)}</summary><div class="cm-guide-body">${esc(g.body)}</div></details>`).join('')}</section>`);
    } catch(_) { /* 추가 SQL을 적용하기 전에도 기존 게시판은 계속 사용한다. */ }
  }
  async function listing(main,view,turn,pending) {
    if(view==='studies'&&filters.study_category==='volunteer'&&new URLSearchParams(location.search).get('companions')!=='all'){await window.MONCVolunteer.render(main,{rpc,loggedIn:!!session&&consent,login:()=>member(),create:async i=>{if(await member(true))studyForm({study_category:'volunteer',volunteer_item:i,mode:'offline',title:i.title,description:'',activity_date:i.start_date===i.end_date?i.start_date:'',volunteer_id:i.id,volunteer_url:activity.sourceURL(i)});}});return;}
    const studies=view==='studies';
    const schedule=studies&&(!filters.study_category||filters.study_category==='interview')?monthlyAPI('status').catch(()=>null):null;
    const membership=studies&&session&&consent?rpc('member','activity').catch(()=>null):null;
    const data=(await pending) || await rpc('read',studies?'studies':'posts',filters);if(turn!==sequence)return;
    if(studies){
      const [mine,info]=await Promise.all([membership,schedule,loadRoomEntries(data.items.slice(0,data.limit))]);
      if(turn!==sequence)return;
      monthlyInfo=info;
      studyActivity=mine?{
        members:new Map((mine.studies||[]).map(s=>[s.id,s.role])),
        pending:new Set((mine.applications||[]).filter(a=>a.status==='pending').map(a=>a.study_id))
      }:null;
    }
    if(turn!==sequence)return;
    items=data.items.slice(0,data.limit);next=data.items.length>data.limit?items.at(-1):null;
    if(studies)scheduleMonthlyRefresh(monthlyInfo,turn);
    main.innerHTML=(studies?monthlyPanel(monthlyInfo,items.some(s=>s.monthly?.accepting)):'')+(studies&&operator?'<div class="cm-wrap cm-monstudy-tools">'+btn('study-admin','전체 스터디 관리','',true)+'</div>':'')+(studies?`<div class="cm-recruitment-tabs" aria-label="모집 상태">${[['all','전체'],['open','모집 중'],['closed','모집 마감'],['ended','스터디 종료']].map(([v,t])=>btn('recruitment',t,v,true,`aria-pressed="${filters.recruitment===v}"`)).join('')}</div>`+studyHelpHTML()+'<section class="cm-study-search-panel" aria-label="스터디 검색과 필터">':'')+searchHTML(studies)+(studies?`<div class="cm-study-filters">${[['','전체'],['online','온라인'],['offline','오프라인']].map(([v,t])=>btn('mode',t,v,true,`aria-pressed="${filters.mode===v}"`)).join('')}${!filters.study_category||filters.study_category==='interview'?btn('verified','인증 필수','',true,`aria-pressed="${filters.verified}"`):''}</div>${filters.verified?'<p class="cm-help">재학생 인증, 면접 경험 인증 또는 몬크 실력 레벨이 필요한 스터디만 보여요.</p>':''}</section>`:'')+`<div class="cm-toolbar"><span class="cm-caption">최신순</span>${btn(studies?'study-create':'post-create',studies?'스터디 개설하기':'글쓰기')}</div><div id="community-list" class="${studies?'cm-studies-list':'cm-thread-list'}">${items.length?items.map(studies?(s,i)=>studyHTML(s,i+1):postHTML).join(''):empty(filters.q||filters.topic||filters.mode||filters.verified?'조건에 맞는 결과가 없어요.':studies?'해당 상태의 스터디가 없어요.':'아직 올라온 글이 없어요.',filters.q||filters.topic||filters.mode||filters.verified?'검색어나 선택한 조건을 바꿔 보세요.':studies?'함께 준비하고 싶은 스터디를 직접 모집할 수 있어요.':'궁금한 점이나 함께 나눌 정보를 첫 글로 남겨 주세요.')}</div>${next?btn('more','더 보기','',true):''}`;
  }
  function nicknameHTML(value) {
    return value?`<strong class="cm-nickname">${esc(value)}</strong>`:'';
  }
  function authorLine(nickname,createdAt,badges) {
    return `<span class="cm-byline">${MoncPass.byline(nicknameHTML(nickname),badges)}${createdAt?`<time class="cm-caption" datetime="${esc(createdAt)}">${date(createdAt)}</time>`:''}</span>`;
  }
  function studyOrganizer(study) {
    return study.owner_nickname?`<span class="cm-byline cm-study-organizer"><span class="cm-caption">모집자</span>${nicknameHTML(study.owner_nickname)}</span>`:'';
  }
  function postHTML(p) {
    return `<article class="cm-post">
      <div class="cm-post-head"><span>${esc(topics[p.topic]||'승준정보')} · ${esc(cats[p.category]||'글')}</span>${esc(p.airline)}${p.stage?' · '+esc(p.stage):''}</div>
      <button type="button" class="cm-post-title" data-action="thread" data-id="${esc(p.id)}">${esc(p.title)}</button>
      <div class="cm-post-foot">${authorLine(p.nickname,p.created_at,p.pass_badges)}<span>댓글 ${esc(p.comments)}</span></div>
    </article>`;
  }
  function commentFormHTML(parentId='') {
    const label=parentId?'답글':'댓글';
    const inputId=parentId?`cm-reply-body-${parentId}`:'cm-comment-body';
    return `<form class="cm-comment-form" data-comment-form data-parent-id="${esc(parentId)}">
      <label class="cm-sr-only" for="${esc(inputId)}">${label} 내용</label>
      <textarea class="cm-input" id="${esc(inputId)}" name="body" rows="2" maxlength="3000" required placeholder="${label}을 남겨 보세요.">
${esc(commentThread.drafts.get(parentId)||'')}</textarea>
      <p class="cm-form-error" role="alert" hidden></p>
      <div class="cm-comment-form-actions">
        ${parentId?'<button type="button" class="cm-comment-action" data-comment-action="cancel">취소</button>':''}
        <button type="submit" class="cm-btn">${label} 등록</button>
      </div>
    </form>`;
  }
  function commentHTML(c,parent) {
    const visible=c.status==='published';
    const id=esc(c.id);
    const slotId=`cm-reply-to-${id}`;
    const active=visible&&commentThread.replyId===c.id;
    const reply=commentThread.userId
      ? `<button type="button" class="cm-comment-action" data-comment-action="reply" data-comment-id="${id}" aria-controls="${slotId}" aria-expanded="${active}">답글</button>`
      : `<a class="cm-comment-action" href="${esc(loginHref())}">답글</a>`;
    const own=ownState.own_comments?.includes(c.id);
    const moderation=`<button type="button" class="cm-comment-action" data-action="${own?'comment-delete':'report'}" data-id="${id}" data-type="comment">${own?'삭제':'신고'}</button>`;
    const mention=visible&&parent?.parent_id&&parent.status==='published'&&parent.nickname
      ? `<span class="cm-reply-mention">@${esc(parent.nickname)}</span> ` : '';
    return `<article id="cm-comment-${id}" tabindex="-1" class="cm-comment${parent?' cm-comment-reply':''}">
      ${authorLine(visible?c.nickname:'삭제된 댓글',c.created_at,visible?c.pass_badges:null)}
      <p class="cm-comment-body">${mention}${esc(c.body)}</p>
      ${visible?`<div class="cm-comment-actions">${reply}${moderation}</div>`:''}
      ${visible&&commentThread.userId?`<div id="${slotId}" ${active?'':'hidden'}>${active?commentFormHTML(c.id):''}</div>`:''}
    </article>`;
  }
  function commentListHTML(comments) {
    const byId=new Map(comments.map(c=>[c.id,c]));
    const replies=new Map();
    const roots=[];
    for(const comment of comments) {
      if(!byId.has(comment.parent_id)) {
        roots.push(comment);
        continue;
      }
      if(!replies.has(comment.parent_id)) replies.set(comment.parent_id,[]);
      replies.get(comment.parent_id).push(comment);
    }
    const pending=roots.reverse(), rows=[];
    while(pending.length) {
      const comment=pending.pop();
      rows.push(commentHTML(comment,byId.get(comment.parent_id)));
      const children=replies.get(comment.id)||[];
      for(let i=children.length-1;i>=0;i--) pending.push(children[i]);
    }
    return rows.join('');
  }
  function commentsHTML(p) {
    const userId=session?.user.id;
    if(commentThread?.postId!==p.id||commentThread.userId!==userId) {
      commentThread={postId:p.id,userId,replyId:'',drafts:new Map(),pending:false};
    }
    return `<section class="cm-section cm-comments" aria-labelledby="cm-comments-heading">
      <div class="cm-section-head">
        <h2 id="cm-comments-heading">댓글 <span data-comment-count>${p.comments.filter(c=>c.status==='published').length}</span></h2>
        ${userId?'<button type="button" class="cm-comment-action" data-comment-action="focus">댓글 쓰기</button>':`<a class="cm-comment-action" href="${esc(loginHref())}">댓글 쓰기</a>`}
      </div>
      <div data-comment-list>${commentListHTML(p.comments)}</div>
      <p class="cm-form-error" data-comment-refresh-error role="alert" hidden></p>
      ${userId?commentFormHTML():`<a class="cm-comment-login" href="${esc(loginHref())}">로그인하고 댓글 쓰기</a>`}
    </section>`;
  }
  function setReply(id,restoreFocus=true) {
    const previousId=commentThread.replyId;
    const previousSlot=document.getElementById('cm-reply-to-'+previousId);
    const previousButton=previousSlot?.parentElement.querySelector('[data-comment-action="reply"]');
    if(previousSlot) {
      previousSlot.hidden=true;
      previousSlot.replaceChildren();
      previousButton.setAttribute('aria-expanded','false');
    }
    commentThread.replyId=id;
    if(!id) {
      if(restoreFocus) previousButton?.focus();
      return;
    }
    const slot=document.getElementById('cm-reply-to-'+id);
    slot.innerHTML=commentFormHTML(id);
    slot.hidden=false;
    slot.parentElement.querySelector('[data-comment-action="reply"]').setAttribute('aria-expanded','true');
    slot.querySelector('textarea').focus();
  }
  async function saveInlineComment(form) {
    const thread=commentThread;
    if(thread.pending) return;
    const {postId,userId}=thread;
    const parentId=form.dataset.parentId;
    const input=form.elements.body;
    const submit=form.querySelector('[type="submit"]');
    const error=form.querySelector('[role="alert"]');
    const body=input.value.trim();
    error.hidden=true;
    if(!body) {
      error.textContent='내용을 입력해 주세요.';
      error.hidden=false;
      input.focus();
      return;
    }
    const active=()=>{
      const {view,id}=route();
      return commentThread===thread&&session?.user.id===userId&&view==='thread'&&id===postId;
    };
    thread.pending=true;
    setPending(submit,true);
    input.readOnly=true;
    try {
      if(!(await member())||!active()||!form.isConnected) return;
      const data={post_id:postId,body};
      if(parentId) data.parent_id=parentId;
      const {id}=await rpc('member','comment-save',data).catch(error=>{
        if(!/community:(profile_required|rate_limited|blocked|forbidden)/.test(error.message))window.reportOperation?.('community',postId,'save');
        throw error;
      });
      window.reportOperation?.('community',postId,'ok');
      thread.drafts.delete(parentId);
      input.value='';
      if(!active()) return;
      const section=form.closest('.cm-comments')||app.querySelector('.cm-comments');
      if(!section?.isConnected) return;
      if(parentId) setReply('',false);
      const refreshError=section.querySelector('[data-comment-refresh-error]');
      refreshError.hidden=true;
      const item=await rpc('read','thread',{id:postId})
        .then(result=>result.item).catch(()=>null);
      if(!active()||!section.isConnected) return;
      if(!item) {
        refreshError.textContent='등록했어요. 댓글이 보이지 않으면 페이지를 새로고침해 주세요.';
        refreshError.hidden=false;
        return;
      }
      current.comments=item.comments;
      ownState.own_comments=[...(ownState.own_comments||[]),id];
      section.querySelector('[data-comment-count]').textContent=item.comments.filter(c=>c.status==='published').length;
      section.querySelector('[data-comment-list]').innerHTML=commentListHTML(item.comments);
      const saved=document.getElementById('cm-comment-'+id);
      if(saved&&(document.activeElement===document.body||form.contains(document.activeElement))) {
        saved.focus({preventScroll:true});
        saved.scrollIntoView({block:'nearest'});
      }
      toast(parentId?'답글을 남겼어요.':'댓글을 남겼어요.');
    } catch(err) {
      if(!active()||!form.isConnected) return;
      error.textContent=errorText(err);
      if(String(err?.message||err).includes('community:profile_required')) {
        error.insertAdjacentHTML('beforeend',btn('profile-edit','프로필 만들기','',true));
      }
      error.hidden=false;
    } finally {
      thread.pending=false;
      input.readOnly=false;
      setPending(submit,false);
    }
  }
  function threadHTML(p) {
    const meta = currentExperience;
    const note = meta?.kind === 'note';
    const back = btn(meta ? 'experiences' : 'board', meta ? '← 합격 노하우' : '← 게시판', '', true);
    const title = esc(p.title);
    const byline = `<div class="cm-thread-author">${p.nickname?`<span class="cm-avatar cm-thread-avatar" aria-hidden="true">${esc(p.nickname.slice(0,1))}</span>`:''}${authorLine(p.nickname,p.created_at,p.pass_badges)}</div>`;
    const period = meta ? experience.period(meta) : '';
    const verified = meta?.verified ? tag('최종합격 확인') : '';
    let header;
    if (note) {
      const context = [meta.airline, meta.stage === '영상' ? '영상면접' : meta.stage, period]
        .filter(Boolean).map(esc).join(' · ');
      header = `<header class="cm-thread-heading cex-reading-header">
        <div class="cex-reading-meta"><span>${context}</span>${verified}</div>
        <h1>${title}</h1>
        <div class="cex-reading-byline">${byline}${experience.metricsHTML(p.id)}</div>
      </header>`;
    } else {
      const tags = meta
        ? tag('노하우 요청') + tag(meta.airline,true) + tag(meta.stage,true) + (period ? tag(period,true) : '') + verified
        : tag(topics[p.topic] || '승준정보',true) + tag(cats[p.category]) + (p.airline ? tag(p.airline,true) : '') + (p.stage ? tag(p.stage,true) : '');
      header = `<header class="cm-thread-heading"><div class="cm-wrap cm-thread-context">${tags}</div><h1>${title}</h1>${byline}</header>`;
    }
    const reading = note ? experience.readingBodyHTML(meta,p.body) : `<div class="cm-thread-body">${esc(p.body)}</div>`;
    const source = /^https:\/\/[^\s<>]+$/.test(p.source_url)
      ? `<a class="cm-source" href="${esc(p.source_url)}" target="_blank" rel="noopener noreferrer">정보 출처 보기 ↗</a>`
      : '';
    const actions = btn('bookmark',ownState.saved ? '저장됨' : '글 저장',p.id,true) + (ownState.mine
      ? btn('post-edit','수정',p.id,true) + btn('post-delete','삭제',p.id,true)
      : btn('report','신고',p.id,true,'data-type="post"'));
    return `<div class="cm-thread-tools">${back}<button type="button" class="cm-icon-btn" data-action="notices" aria-label="알림">${icon('bell')}</button></div><article class="cm-section${note ? ' cex-reading' : ''}">
      ${header}${reading}${source}${experience.threadHTML(meta)}<div class="cm-wrap">${actions}</div>
    </article>${commentsHTML(p)}`;
  }
  function condition(s) { return [s.min_level?`몬크 Lv.${s.min_level} 이상`:'레벨 조건 없음',s.require_experience?'면접 진출 경험 인증':'',...s.required_skills.map(v=>skills[v])].filter(Boolean).join(' · '); }
  function conditionTags(s) { return `<div class="cm-study-tags" aria-label="참여 조건">${s.min_level?tag('몬크 Lv.'+s.min_level+' 이상'):''}${s.require_experience?tag('면접 경험 인증'):''}${(s.required_skills||[]).map(v=>tag(skills[v],true)).join('')}</div>${!s.monstudy_kind&&(s.tags||[]).length?`<div class="cm-study-tags" aria-label="스터디 태그">${s.tags.map(v=>btn('study-tag-search','#'+v,v,true)).join('')}</div>`:''}`; }
  function studySchedule(value) { return /^(\d{2}:\d{2})(\s*[~～–-]\s*\d{2}:\d{2})?$/.test(value||'')?'요일 미정 · '+value:value; }
  async function loadRoomEntries(rows) {
    if(!session || !consent || !rows.length)return;
    const {data,error}=await MONC.sb.rpc('study_room_entries',{p_ids:rows.map(row=>row.id)});
    if(error)throw error;
    const rooms=new Map(data.map(room=>[room.room_id,room]));
    for(const row of rows)row.room_entry=rooms.get(row.id);
  }
  function studyDeleteButton(s) {
    return operator||studyActivity?.members.get(s.id)==='owner'||s.role==='owner'?btn('study-delete','스터디 삭제',s.id,true,`data-study-title="${esc(s.title)}"`):'';
  }
  function studySettingsLink(s,className='') {
    if(s.monthly)return '<a class="'+className+'" href="'+esc(studyPath(s.id,'members'))+'">참여자 보기</a>';
    const reopen=MONCStudyManagement.canReopen(s);
    return `<a class="${className}" href="${esc(path('study',s.id)+'&panel='+(reopen?'reopen':'settings'))}">${reopen?'다시 모집하기':'모집 설정'}</a>`;
  }
  function hasOpenSeat(s) {
    return s.status==='open'&&s.members<s.capacity&&(!s.monthly||s.monthly.accepting);
  }
  const monstudyPrograms={
    deck:{
      name:'만능답변 10개 설계반',
      description:'내 경험을 카드 10장으로 정리하고 대본 없이 기출 질문에 답해요.',
      weeks:[
        ['강점·약점·이력으로 카드 3장 만들기','A4 마인드맵에서 파란 펜으로 행동 장면을 찾고 조장을 정해요. 후보 경험으로 40초씩 말한 뒤 선생님 피드백을 받아 01~03번 카드를 확정해요.'],
        ['지원동기·직무 이해·서비스 3장','초록 펜으로 승무원이 되고 싶은 이유와 회사 선택 이유를 나눠요. 고객의 불편을 해결한 장면까지 04~06번에 담아요.'],
        ['협업·성취·회복·가치관 4장','주황 펜으로 갈등을 풀었던 첫마디와 회복 습관, 선택의 기준을 표시하고 07~10번 카드를 완성해요.'],
        ['카드를 덮고 랜덤 모의면접','완성한 카드와 마인드맵을 덮고 항공사 기출과 꼬리질문에 답해요. 일상·상황 대처·토론·시사까지 연습하고 내 아카이브에서 복습해요.']
      ],
      prep:'첫날은 워크북, A4 마인드맵(20분), 경험단어 카드 3장과 기출 쪽지 3개를 준비하세요. 2~3주차는 수업 이틀 전 밤 10시까지 카드 앞면 사진을, 전날 밤 10시까지 40초 녹음을 제출해요.'
    },
    self:{
      name:'자기이해 답변반',
      description:'내 성격과 경험에서 승무원에게 필요한 역량을 찾아 면접 답변으로 다듬어요.',
      weeks:[
        ['마인드맵으로 나 알아가기','종이 가운데에 나를 쓰고 성격, 경험, 가치관을 가지처럼 그려요. 조장을 정하고 서로의 답변에 피드백하는 법도 연습해요.'],
        ['내 장점을 승무원 역량으로 연결하기','마인드맵에서 내 장점이 드러난 순간을 골라 승무원 업무와 연결해요. 모의면접에서 받은 피드백을 반영해 30초 안에 다시 답해요.'],
        ['경험을 바탕으로 꼬리질문에 답하기','내가 직접 행동한 장면을 골라 세 질문에 답해요. 짝과 꼬리질문을 주고받으며 당시 상황과 내 강점이 잘 드러나는지 확인해요.'],
        ['가치관을 담아 나만의 기준 말하기','인간관계와 서비스에 관한 질문에 내 기준과 그 이유를 말해요. 마지막 모의면접 답변을 첫 주 마인드맵과 비교해요.']
      ],
      prep:'첫날 A4 용지 한 장과 펜을 가져오세요.'
    },
    mock:{
      name:'실전모의면접반',
      description:'처음 듣는 질문에도 결론부터 말하고, 이어지는 질문에 내 판단의 근거를 설명해요.',
      weeks:[
        ['직장인의 덕목과 팀워크','함께 일할 때 중요하게 생각하는 덕목을 세 가지로 정리해요. 동료와 의견이 다를 때 어떻게 조율할지 결론부터 말해요.'],
        ['기내 상황별 승객 응대','말이 통하지 않는 승객의 요청을 확인하고, 안전 안내를 따르지 않는 승객에게 건넬 말을 연습해요.'],
        ['정답 없는 질문에 내 기준으로 답하기','여러 가치 중 하나를 고르고 선택한 이유를 설명해요. 같은 기준으로 자기소개를 하고, 내가 생각하는 좋은 회사의 조건을 말해요.'],
        ['이력서로 꼬리질문 연습하기','서로의 이력서를 읽고 서비스 경력, 봉사활동, 전공에서 예상 질문을 뽑아요. 면접관과 지원자 역할을 바꿔 가며 묻고 답해요.']
      ],
      prep:'4주차에는 항공사 지원용 이력서를 준비하세요.'
    },
    past:{
      name:'기출문제풀이반',
      description:'항공사별 기출로 지원동기와 강점을 다듬고 롤플레이와 토론면접을 연습해요.',
      weeks:[
        ['대한항공 기출 모의면접','준비한 기출 3문항으로 모의면접을 봐요. 통합 대한항공에서 승무원에게 필요한 역량을 내 강점과 연결해 말해요.'],
        ['국내 LCC 지원동기 준비하기','희망하는 국내 저비용항공사 한 곳을 정해 홈페이지와 최근 기사를 읽어요. 그 회사에 지원한 이유와 준비한 과정을 정리해요.'],
        ['기내 판매와 승객 응대 롤플레이','지원 항공사의 주력 상품을 골라 승객에게 직접 소개해요. 안전과 친절을 승객이 느낄 수 있도록 말과 행동으로 표현해요.'],
        ['토론면접과 상황 대처','주제마다 찬성과 반대 근거를 하나씩 준비해요. 당일 뽑은 주제로 토론하고, 상대 의견을 듣고 정리하는 태도까지 서로 짚어 줘요.']
      ],
      prep:'첫날 대한항공 기출 3문항의 답변을 준비하세요.'
    }
  };
  function curriculumHTML(kind,scope) {
    const course=monstudyPrograms[kind];
    return `<div class="cm-curriculum">
      <ol aria-label="4주 커리큘럼">${course.weeks.map(([topic,activity],i)=>`
        <li><details name="cm-week-${scope}-${kind}">
          <summary><span>${i+1}주차</span>${esc(topic)}</summary>
          <p>${esc(activity)}</p>
        </details></li>`).join('')}</ol>
      <p class="cm-prep">${esc(course.prep)}</p>
    </div>`;
  }
  function programPickerHTML(){
    return `<button type="button" class="cm-choice-back" data-action="study-create">‹ 유형 다시 선택</button>
      <div class="cm-course-heading"><h3>4주 커리큘럼</h3><span>주 1회 · 120분</span></div>
      <div class="cm-monstudy-picker">${Object.entries(monstudyPrograms).filter(([key])=>key!=='self').map(([key,course])=>
        `<details name="monstudy-course"><summary><strong>${esc(course.name)}</strong><small>${monstudyRequirement(key)}</small></summary>
          ${curriculumHTML(key,'picker')}
          ${btn('monstudy-program','일정·장소 설정하기',key)}
        </details>`).join('')}</div>`;
  }
  function monstudyRequirement(kind) {
    return ['deck','mock'].includes(kind)?'재학생 인증 및 8주 정규수업 수료 기록 필수':'재학생 인증 필수';
  }
  function monstudyBlocked(s) {
    return s.monstudy_kind&&(!session||s.monstudy_access!=='ok');
  }
  function monstudyNotice(s) {
    if(!session)return btn('study-login','로그인하고 자격 확인',s.id);
    if(s.monstudy_access==='student')return '<a class="cm-btn" href="mypage.html?student=1">재학생 인증 확인하기</a>';
    if(s.monstudy_access==='completion')return '<p class="cm-monstudy-note">8주 정규수업 수료 기록이 확인되지 않았어요. 이미 수료하셨다면 몬크에 기록 확인을 요청해 주세요.</p>';
    return btn('retry','신청 자격 다시 확인');
  }
  async function createMonstudy(data) {
    const {data:result,error}=await MONC.sb.rpc('create_monstudy',{p_data:data});
    if(error)throw error;
    if(!result?.ok||!result.id)throw new Error('bad_monstudy');
    return result;
  }
  const seoulDate = value=>new Intl.DateTimeFormat('ko-KR',{
    timeZone:'Asia/Seoul',month:'numeric',day:'numeric',weekday:'short',hour:'2-digit',minute:'2-digit',hourCycle:'h23'
  }).format(new Date(value));
  function monthlyStatus(s,joined=s.role==='member') {
    const m=s.monthly;
    if(m.decision==='cancelled')return '폐강';
    if(s.status==='closed')return '개강 확정';
    if(s.status!=='open')return statuses[s.status];
    if(m.manual_closed)return '모집 마감';
    if(!m.accepting)return '마감 집계 중';
    if(joined)return '신청 완료';
    return s.members>=s.capacity?'정원 마감':'모집 중';
  }
  function monthlyDates(s) {
    const m=s.monthly;
    return `<div class="cm-month-dates">
      <span>첫 수업 <b>${esc(seoulDate(m.starts_at))}</b></span>
      <span>${m.manual_closed?'개강 판정':'신청 마감'} <b>${esc(seoulDate(m.closes_at))}</b></span>
      <small>${m.decision==='cancelled'?'최소 인원 미달로 폐강됐어요.':m.decision==='confirmed'?'신청 '+m.final_count+'명으로 개강이 확정됐어요.':s.members>=6?'신청자 스터디룸 입장 가능 · 개강 최소 6명':'6명부터 스터디룸 입장 · 개강 판정 시 5명 이하면 폐강'}</small>
    </div>`;
  }
  let monthlyInfo, monthlyTimer, monthlyRetries=0;
  async function monthlyAPI(action,data={}) {
    const reply=await MONC.sb.rpc('monstudy_monthly',{p_action:action,p_data:data});
    if(reply.error)throw reply.error;
    if(!reply.data?.ok)throw new Error('community:monthly_changed');
    return reply.data;
  }
  function monthlyPanel(info,active) {
    if(!info?.courses||(!operator&&!info.enabled))return '';
    const month=Number(info.cycle.slice(5,7));
    const choose=info.courses.some(c=>!c.confirmed);
    if(info.syncing&&!active)return '<p role="status" class="cm-wrap cm-help">몬스터디 모집 일정을 반영하고 있어요.</p>';
    if(active&&!operator&&!choose)return '';
    const label=info.enabled?'수강 신청 시작':'자동 모집 꺼짐';
    const rows=info.courses.map(c=>{
      const alt=!c.confirmed;
      const answer=c.options.some(o=>o.mine);
      const action=operator?btn('monthly-hours',alt?'집계 · 시간 확정':'시간 설정',c.kind,true)
        :alt?btn('monthly-vote',answer?'응답 수정':'가능 시간 선택',c.kind,true):'';
      return `<li><div><strong>${esc(c.label)}</strong><span>${(c.kind==='mock'||c.label==='만능답변 10개 설계반')?'8주 수료 · ':''}매주 ${esc(c.weekday)}요일 · ${alt?'시간 조율 중':esc(c.chosen)}</span></div>${action}</li>`;
    }).join('');
    return `<details class="cm-month" ${active&&!operator?'':'open'}>
      <summary><div><strong>${month}월 몬스터디</strong><span>${esc(seoulDate(info.opens_at))+' '+label}</span></div></summary>
      <div class="cm-month-content">
        <p>오프라인 4주 · 반별 선착순 10명</p>
        <ul>${rows}</ul>
        ${choose?'<p class="cm-month-hint">가능한 시간을 모두 골라 주세요. 시간 선택과 수강 신청은 별개예요.</p>':''}
        <p>6명부터 스터디룸 입장 · 첫 수업 24시간 전 6명 이상이면 개강</p>
        ${operator?'<div class="cm-month-admin">'+btn('monthly-toggle',info.enabled?'다음 모집 중지':'매달 자동 모집 시작','',info.enabled)+'</div>':''}
      </div>
    </details>`;
  }
  function editHours(c) {
    const option=(t,count)=>`<div class="cm-hour-option"><label><input type="radio" name="chosen" value="${esc(t)}" ${c.chosen===t?'checked':''} required> ${esc(t)}</label><span>${count||0}명</span>${btn('monthly-remove','삭제',t,true,'aria-label="'+esc(t)+' 삭제"')}</div>`;
    form(c.label+' · 시간 설정','monthly-hours',`
      <input type="hidden" name="kind" value="${c.kind}">
      <p class="cm-help">매주 ${c.weekday}요일 · 오프라인 120분<br>후보가 2개 이상이면 학생이 여러 시간을 고를 수 있어요.</p>
      <fieldset class="cm-hour-list"><legend>기본 시간 선택</legend><div id="cm-hour-options">${c.options.map(o=>option(o.time,o.count)).join('')}</div></fieldset>
      <div class="cm-hour-new"><input type="time" aria-label="새 후보 시간" max="22:00" step="60">${btn('monthly-add','후보 추가','',true)}</div>
      <label class="cm-check cm-hour-final"><input name="confirm" type="checkbox" ${c.confirmed&&c.options.length>1?'checked':''}>선택한 시간으로 확정하고 응답 마감</label>
      <p class="cm-help">직접 확정하지 않으면 접수 시작 때 최다 득표 시간으로 정해집니다. 동점이면 기본 시간, 그다음은 이른 시간이 우선입니다. 응답이 없으면 기본 시간으로 열립니다.</p>`,'후보 저장');
    const updateLabel=()=>{
      const one=body.querySelectorAll('[name=chosen]').length===1;
      body.querySelector('.cm-hour-final').hidden=one;
      body.querySelector('button[type=submit]').textContent=one||body.querySelector('[name=confirm]').checked?'시간 확정':'후보 시간 공개';
    };
    updateLabel();
    body.querySelector('[name=confirm]').onchange=updateLabel;
    const list=body.querySelector('#cm-hour-options');
    body.querySelector('[data-action="monthly-add"]').onclick=event=>{
      event.stopPropagation();
      const input=body.querySelector('.cm-hour-new input'),time=input.value;
      if(!time||!input.checkValidity()){input.focus();return;}
      const existing=Array.from(list.querySelectorAll('input'));
      if(existing.some(r=>r.value===time)){toast('이미 등록한 시간이에요.');return;}
      if(existing.length>=24){toast('후보는 최대 24개까지 등록할 수 있어요.');return;}
      list.insertAdjacentHTML('beforeend',option(time,0));
      input.value='';body.querySelector('[name=confirm]').checked=false;updateLabel();
    };
    list.onclick=event=>{
      const button=event.target.closest('[data-action="monthly-remove"]');
      if(!button)return;
      event.stopPropagation();
      if(button.closest('.cm-hour-option').querySelector('input').checked){toast('먼저 다른 기본 시간을 선택해 주세요.');return;}
      const existing=c.options.find(o=>o.time===button.dataset.id);
      if(existing?.count&&!confirm('저장하면 이 시간에 응답한 '+existing.count+'명의 선택이 사라집니다. 이 후보를 삭제할까요?'))return;
      button.closest('.cm-hour-option').remove();updateLabel();
    };
  }
  async function monthlyAction(action,id) {
    if(!monthlyInfo?.courses||!(await member()))return;
    const info=monthlyInfo,c=info.courses.find(row=>row.kind===id);
    if(action==='monthly-toggle'&&operator) {
      if(!me&&!info.enabled){editProfile(null,true);return;}
      const pause=info.enabled;
      form(pause?'다음 모집을 중지할까요?':'매달 자동 모집을 시작할까요?','monthly-toggle',
        '<input type="hidden" name="op" value="'+(pause?'pause':'enable')+'"><p class="cm-help">'+(pause?
        '이미 접수를 시작한 반은 원래 일정대로 마감하고 개강 여부를 결정합니다.':
        '이 계정이 모집자가 됩니다. 매달 마지막 화요일 오후 2시에 세 반을 자동으로 개설합니다. 첫 접수는 '+esc(seoulDate(info.opens_at))+'입니다. 시간은 접수 전까지 바꿀 수 있어요.')+'</p>',pause?'다음 모집 중지':'자동 모집 시작');
    } else if(c&&((action==='monthly-hours'&&operator)||(action==='monthly-vote'&&!operator))) {
      const fresh=await monthlyAPI('status'), course=fresh.courses?.find(row=>row.kind===id);
      if(!course||fresh.cycle!==info.cycle||fresh.enabled!==info.enabled){await render();return;}
      if(operator){editHours(course);return;}
      if(course.confirmed||course.options.length<2){await render();return;}
      if(course.access!=='ok'){open(c.label,monstudyNotice({monstudy_access:course.access}));return;}
      form(c.label+' · 매주 '+c.weekday+'요일','monthly-vote',`
        <input type="hidden" name="kind" value="${c.kind}">
        <p class="cm-help">4주 동안 참석할 수 있는 시작 시간을 모두 골라 주세요. 응답을 취소하려면 선택을 모두 해제하고 저장하세요.</p>
        <div class="cm-hour-vote">${course.options.map(o=>`<label><input type="checkbox" name="times" value="${esc(o.time)}" ${o.mine?'checked':''}> ${esc(o.time)}</label>`).join('')}</div>
        <p class="cm-help">관리자가 따로 확정하지 않으면 가장 많이 선택한 시간으로 열려요. 수강 신청은 별도로 해 주세요.<br>${esc(seoulDate(info.opens_at))}부터 수강 신청을 받습니다.</p>`,'가능 시간 저장');
    }
  }
  function scheduleMonthlyRefresh(info,turn){
    if(!info)return;
    if(!info.syncing)monthlyRetries=0;
    const retry=info.syncing&&monthlyRetries<10;
    const now=Date.parse(info.server_time);
    const nextTimes=[info.enabled?info.opens_at:null,...items.filter(s=>s.monthly?.within_period).map(s=>s.monthly.closes_at)];
    const delay=retry?Math.min(10000,1500*++monthlyRetries):Math.min(...nextTimes.map(Date.parse).filter(t=>t>now))-now;
    if(!(delay>=0&&delay<2147470000))return;
    function refresh(){
      if(sequence!==turn)return;
      if(dialog.open||mainEditing()){monthlyTimer=setTimeout(refresh,5000);return;}
      render();
    }
    function mainEditing(){return document.activeElement?.matches('input,textarea,select');}
    monthlyTimer=setTimeout(refresh,delay+1500);
  }
  function studyHTML(s,number) {
    const proof=[s.experience_count?'면접 경험 인증 '+s.experience_count+'명':'',s.skill_count?'실력검증 '+s.skill_count+'명':''].filter(Boolean);
    const raw=studySchedule(s.schedule)||'',match=/^(.*?)\s*·?\s*(\d{2}:\d{2}\s*[~～–-]\s*\d{2}:\d{2})$/.exec(raw);
    const when=match?match[1].replace(/\s*·\s*$/,''):raw;
    const time=match?match[2].replace(/\s*[~～–-]\s*/,' – '):'상세 일정 확인';
    const mode=s.mode==='online'?'온라인':'오프라인';
    const place=s.location?`${s.location} · ${mode}`:s.mode==='online'?mode:'장소 미정';
    const detail=esc(studyPath(s.id,'info')), role=s.role||studyActivity?.members.get(s.id);
    const pending=s.status==='open'&&studyActivity?.pending.has(s.id);
    const canApply=hasOpenSeat(s)&&!(s.monthly&&operator)&&!role&&!pending&&(!session||studyActivity);
    const full=s.status==='open'&&!hasOpenSeat(s);
    const cardStatus=s.monthly?monthlyStatus(s,role==='member'):full?'정원 마감':statuses[s.status];
    let action=`<a class="cm-btn-ghost" data-study-route href="${detail}">${pending?'지원 상태 보기':'자세히 보기'}</a>`;
    if(canApply&&!monstudyBlocked(s))action=`<a class="cm-btn" data-study-route href="${detail}">${s.monthly?'수강 신청':'지원하기'}</a>`;
    else if(s.room_entry&&!pending) {
      const label=role||!operator?'스터디룸 들어가기':'스터디룸 열람';
      action=`<a class="cm-btn" href="study-room.html?id=${encodeURIComponent(s.id)}">${label}</a>`;
    }
    const manage=operator||role==='owner';
    const applicants=manage&&s.status==='open'
      ?`<a class="cm-btn-ghost" href="${esc(studyPath(s.id,'applicants'))}">${s.monthly?'신청자 관리':'지원자 관리'}</a>`:'';
    return `<article class="cm-study cm-activity-card">
      <div class="cm-activity-body">
        <div class="cm-activity-head">
          <span class="cm-activity-kind">${esc(s.monstudy_kind?'몬스터디':activity.categories[s.study_category]||'면접 준비')}</span>
          <span class="cm-activity-status ${s.status==='open'&&!full?'':'is-closed'}">${esc(cardStatus)}</span>
          <span class="cm-activity-number" aria-label="목록 순번 ${number}">No. ${number}</span>
          ${manage?`<details class="cm-activity-manage" name="study-management"><summary aria-label="${esc(s.title)} 관리">관리</summary>
            <div class="cm-activity-menu">
              <a href="${esc(studyPath(s.id,'settings'))}">모집 설정</a>
              ${MONCStudyManagement.canReopen(s)?`<a href="${esc(studyPath(s.id,'reopen'))}">다시 모집하기</a>`:''}
              ${studyDeleteButton(s)}
            </div>
          </details>`:''}
        </div>
        <h3 class="cm-study-title"><a data-study-route href="${detail}">${esc(s.title)}</a></h3>
        <dl class="cm-activity-facts">
          <div><dt>일정</dt><dd>${esc(when||'요일 미정')}</dd></div>
          <div><dt>시간</dt><dd class="cm-activity-time">${esc(time)}</dd></div>
          <div><dt>장소</dt><dd>${esc(place)}</dd></div>
          <div><dt>모집자</dt><dd>${esc(s.owner_nickname||'정보 없음')}</dd></div>
        </dl>
        ${s.monthly?monthlyDates(s):''}
        ${s.monstudy_kind?'<p class="cm-monstudy-rule">'+monstudyRequirement(s.monstudy_kind)+'</p>':''}
        ${conditionTags(s)}
        ${(!s.study_category||s.study_category==='interview')&&proof.length?`<div class="cm-study-proof">${proof.map(v=>`<span>${v}</span>`).join('')}</div>`:''}
      </div>
      <div class="cm-activity-footer"><span>${s.monthly?'신청':'참여'} <strong>${s.members} / ${s.capacity}</strong>명</span><div class="cm-activity-actions">${applicants}${action}</div></div>
    </article>`;
  }

  function studyDetailHTML(s) {
    const st=ownState, members=st.members||[];
    const restrictions=[s.min_level?`몬크 Lv.${s.min_level} 이상`:'',s.require_experience?'면접 진출 경험 인증 필수':'',...(s.required_skills||[]).map(v=>skills[v])].filter(Boolean);
    const pending=st.application?.status==='pending';
    const canApply=hasOpenSeat(s)&&!(s.monthly&&operator)&&!st.owner&&!st.joined&&!pending;
    const observer=st.administrator&&!st.owner&&!st.joined;
    const unavailable=s.status!=='open'?(s.status==='ended'?'스터디 활동이 종료됐어요':'모집이 마감됐어요'):s.members>=s.capacity?'정원이 찼어요':'';
    const detailStatus=s.monthly?(s.monthly.decision==='cancelled'?'최소 인원 미달로 폐강됐어요.':s.status==='open'&&st.joined&&!st.owner?'신청 완료 · 개강 판정 후 결과를 알려드려요.':''):st.joined?(st.room_available||st.owner?'':'참여 중인 스터디'):pending?'참여 승인 대기 중':unavailable;
    const apply=canApply?monstudyBlocked(s)?monstudyNotice(s):btn(session?'apply':'study-login',session?(s.monthly?'수강 신청':'지원서 작성'):'로그인하고 지원하기',s.id):'';
    const roomHeading=st.room_available&&!apply?MONCStudyManagement.roomEntry(s.id,'',{observer}):'';
    const applyActions=apply?(st.room_available?MONCStudyManagement.roomEntry(s.id,'',{observer,application:apply}):`<div class="cm-study-apply">${apply}</div>`):'';
    const people=members.map(v=>v.profile?`<div class="cm-detail-person"><span class="cm-avatar" aria-hidden="true">${esc(v.profile.nickname.slice(0,1))}</span><div>${MoncPass.author('<strong>'+esc(v.profile.nickname)+'</strong>',v.profile.pass_badges)}${v.role==='owner'?'<span class="cm-person-role">모집자</span>':''}${v.profile.assessment||v.profile.certificates.length?`<p class="cm-caption">${[v.profile.assessment?'몬크 Lv.'+v.profile.assessment.level:'',v.profile.certificates.length?'면접 경험 인증':''].filter(Boolean).join(' · ')}</p>`:''}</div>${btn('profile','프로필',v.profile.id,true)}</div>`:'<p class="cm-muted">이용이 제한된 프로필입니다.</p>').join('');
    const guide=st.joined?`<section class="cm-detail-block"><div class="cm-detail-section-head"><h3>참여 안내</h3><span class="cm-caption">참여자에게만 공개</span></div>${st.member_guide?`<p class="cm-detail-copy">${esc(st.member_guide)}</p>`:!st.owner?'<p class="cm-muted">모집자가 모임 안내를 준비하고 있어요.</p>':''}${st.owner?btn('study-guide',st.member_guide?'안내 수정':'참여 안내 작성',s.id,true):''}</section>`:'';
    const manage=st.can_manage?`<a class="cm-btn-ghost" href="${esc(studyPath(s.id,s.status==='open'?'applicants':'settings'))}">스터디 관리</a>`:'';
    return `<article class="cm-study-detail">
      <div class="cm-detail-back">${btn('studies','← 스터디 목록','',true)}${manage}</div>
      <header class="cm-detail-hero">
        <div class="cm-detail-status">${tag(s.monstudy_kind?'몬스터디':activity.categories[s.study_category]||'면접 준비',true)}${tag(s.monthly?monthlyStatus(s,st.joined&&!st.owner):statuses[s.status],s.status!=='open')}<span><strong>${s.members}</strong> / ${s.capacity}명 참여</span></div>
        <h2 tabindex="-1">${esc(s.title)}</h2>
        ${studyOrganizer(s)}${s.monthly?monthlyDates(s):''}${roomHeading}
        ${detailStatus?`<p class="cm-detail-state">${detailStatus}</p>`:''}
        ${!s.monstudy_kind&&(s.tags||[]).length?`<div class="cm-detail-tags" aria-label="스터디 태그">${s.tags.map(v=>btn('study-tag-search','#'+v,v,true)).join('')}</div>`:''}
        <dl class="cm-detail-facts${s.monstudy_kind?' cm-monstudy-facts':''}">
          <div><dt>진행 방식</dt><dd>${s.mode==='online'?'온라인':'오프라인'}</dd></div>
          <div><dt>모임 시간</dt><dd>${esc(studySchedule(s.schedule))}</dd></div>
          ${s.mode==='offline'||s.location?`<div><dt>장소</dt><dd>${esc(s.location||'장소 미정')}</dd></div>`:''}
          ${s.goals?`<div><dt>${activity.goals(s.study_category)}</dt><dd>${esc(s.goals)}</dd></div>`:''}
        </dl>
        ${!st.owner&&(st.joined||pending)&&!st.contact_shared&&['open','closed'].includes(s.status)?`<div class="cm-contact-request"><p>조장이 실명·연락처를 확인할 수 있도록 제공 동의를 확인해 주세요.</p>${btn('contact-consent','실명·연락처 제공 동의',s.id,true)}</div>`:''}
        ${st.application&&!st.joined&&!pending?`<p class="cm-muted">내 지원: ${esc(statuses[st.application.status])}</p>`:''}
      </header>
      ${activity.sourceHTML(s)}
      ${s.study_category==='volunteer'&&(s.meetup_time||s.meetup_place)?`<section class="cm-detail-block"><h3>우리 모임 집결 안내</h3><p>${esc((s.meetup_time||'').slice(0,5))} ${esc(s.meetup_place||'')}</p></section>`:''}
      <div class="cm-detail-layout">
        <div class="cm-detail-main">
          ${s.monstudy_kind?`<section class="cm-detail-block cm-course-detail">
            <div class="cm-course-heading"><h3>4주 커리큘럼</h3><span>주 1회 · 120분</span></div>
            <p class="cm-detail-copy">${esc(s.description.replace(/^4주 · 매주 1회 · 120분\r?\n/,''))}</p>
            ${curriculumHTML(s.monstudy_kind,'detail')}
            <p class="cm-monstudy-rule">${s.monstudy_kind==='deck'&&st.joined&&!st.owner?'현재 신청은 유지됩니다. 취소 후 다시 신청하려면 재학생 인증과 정규수업 8주 수료 기록이 필요해요.':monstudyRequirement(s.monstudy_kind)}</p>
            ${restrictions.length?`<p class="cm-monstudy-rule">${esc(restrictions.join(' · '))}</p>`:''}
          </section>`:`<section class="cm-detail-block"><h3>스터디 소개</h3><p class="cm-detail-copy">${esc(s.description)}</p></section>`}
          ${!s.monstudy_kind&&((s.recruitment_conditions||[]).length||restrictions.length)?`<section class="cm-detail-block"><h3>모집 조건</h3>
            ${(s.recruitment_conditions||[]).length?`<ul class="cm-detail-conditions">${s.recruitment_conditions.map(v=>`<li>${esc(v)}</li>`).join('')}</ul>`:''}
            ${restrictions.length?`<div class="cm-detail-restrictions"><h4>지원에 필요한 인증·준비 조건</h4><ul>${restrictions.map(v=>`<li>${esc(v)}</li>`).join('')}</ul></div>`:''}
          </section>`:''}
          ${applyActions}${guide}
        </div>
        <aside class="cm-detail-aside" aria-label="참여자"><section class="cm-detail-block"><div class="cm-detail-section-head"><h3>함께하는 사람</h3><span class="cm-caption">${s.monthly?'학생 ':''}${s.members}명</span></div>${session?people:'<p class="cm-muted">로그인하면 참여자 프로필을 확인할 수 있어요.</p>'}</section></aside>
      </div>
      <footer class="cm-detail-footer">${!st.owner&&st.joined&&s.monthly?.decision!=='cancelled'?btn('study-leave',s.monthly&&s.status==='open'?'신청 취소':'스터디 나가기',s.id,true):pending?btn('application-withdraw','지원 철회',st.application.id,true):''}${btn('report','신고',s.id,true,'data-type="study"')}</footer>
    </article>`;
  }
  function profileHTML(p) {
    const a=p.assessment,certs=p.certificates;
    return `<div class="cm-profile-head"><div class="cm-avatar">${esc(p.nickname.slice(0,1))}</div><div><h2 class="cm-profile-name">${esc(p.nickname)}${MoncPass.marks(p.pass_badges)}</h2><p class="cm-profile-bio">${esc(p.bio||'아직 한 줄 소개를 작성하지 않았어요.')}</p></div></div>${p.blocked?'<p class="cm-status">커뮤니티 이용이 제한된 계정입니다.</p>':''}${p.mine?`<div class="cm-wrap">${btn('profile-edit','프로필 수정','',true)}${btn('activity','내 활동','',true)}</div>`:''}<div class="cm-proof-grid"><section class="cm-proof"><p class="cm-proof-title">면접 합격·진출 경험</p><div class="cm-proof-value">${certs.length?'인증 완료':'아직 인증 없음'}</div>${certs.map(c=>`<p class="cm-caption">${esc(c.airline)} ${c.year}<br>${esc(c.pass_stage?MoncPass.label(c.pass_stage):c.stage)}</p>`).join('')}${p.mine?btn('proof-create','합격 인증 신청','',true):''}</section><section class="cm-proof"><p class="cm-proof-title">몬크 실력검증</p><div class="cm-proof-value">${a?'Lv.'+a.level+' '+levels[a.level]:'아직 검증 없음'}</div><p class="cm-caption">${a?`${a.method==='class'?'수업 평가':'레벨테스트'} · ${esc(a.date)}${a.valid_until?'<br>유효기간 '+esc(a.valid_until):''}`:'수업·레벨테스트를 통해<br>몬크가 확인한 실력'}</p>${p.mine?btn('assessment-info','실력검증 안내','',true):''}</section></div><section class="cm-section"><div class="cm-section-head"><h2>면접 준비 역량</h2></div><ul class="cm-skill-list">${Array.from(new Set([...p.skills,...(a?.skills||[])])).map(v=>`<li class="cm-skill"><div class="cm-skill-title">${esc(skills[v])}</div><span class="cm-skill-status ${a?.skills.includes(v)?'is-verified':''}">${a?.skills.includes(v)?'몬크 확인':'본인 표시'}</span></li>`).join('')||'<li class="cm-muted">아직 준비 항목을 표시하지 않았어요.</li>'}</ul><p class="cm-help">본인 표시는 직접 선택한 준비 항목이고, 몬크 확인은 평가로 확인한 항목이에요.</p></section><section class="cm-section"><h2>답변·음성·영상 샘플</h2>${p.samples.map(s=>`<div class="cm-list-row"><b>${esc(s.title)}</b><p class="cm-caption">${esc(scopes[s.scope])}</p><div class="cm-wrap">${s.can_read?btn('asset-read','샘플 보기',s.id,true):tag('모집자에게만 공개',true)}${p.mine?btn('asset-scope','공개 범위',s.id,true)+btn('asset-delete','삭제',s.id,true):''}</div></div>`).join('')||'<p class="cm-muted">첨부한 샘플이 없습니다.</p>'}${p.mine?btn('sample-create','샘플 첨부','',true):''}</section><section class="cm-section"><h2>희망하는 스터디</h2><dl class="cm-profile-detail">${[['목표',p.goals],['가능 시간',p.schedule],['진행 방식',p.mode],['보완하고 싶은 점',p.improve]].map(([k,v])=>`<div><dt>${k}</dt><dd>${esc(v||'아직 작성하지 않았어요.')}</dd></div>`).join('')}</dl></section>`;
  }
  function adminStudyRow(s,i){
    return `<article class="sm-admin-row"><div class="sm-row-main"><div class="sm-row-title"><span class="sm-row-number" aria-label="목록 순번 ${adminOffset+i+1}">${String(adminOffset+i+1).padStart(2,'0')}</span><span class="sm-row-status is-${esc(s.status)}">${esc(s.monthly?monthlyStatus(s):statuses[s.status])}</span><h3>${btn('study',s.title,s.id,true)}</h3></div><p class="sm-row-schedule">${esc(studySchedule(s.schedule))}${s.location?' · '+esc(s.location):''}</p><p class="sm-meta">조장 ${esc(s.owner_nickname||'정보 없음')}</p></div><dl class="sm-row-counts"><div><dt>참여 인원</dt><dd>${s.members}<span> / ${s.capacity}명</span></dd></div>${s.monthly?'<div><dt>최소 인원</dt><dd>6<span>명</span></dd></div>':`<div><dt>승인 대기</dt><dd class="${s.pending_count?'has-pending':''}">${s.pending_count}<span>명</span></dd></div>`}</dl><div class="sm-row-actions">${s.room_entry?MONCStudyManagement.roomEntry(s.id):''}<a class="cm-btn-ghost" href="community.html?view=study&id=${encodeURIComponent(s.id)}&panel=applicants">${s.monthly?'참여자 관리':s.status==='open'?'지원자 관리':'스터디 관리'}</a>${s.monthly?`<a class="sm-button" href="${esc(studyPath(s.id,'settings'))}">모집 설정</a>`:studySettingsLink(s,'sm-button')}${studyDeleteButton(s)}</div></article>`;
  }
  async function adminStudies(main,turn){
    const d=await rpc('member','study-manage-list',{q:adminQuery,status:adminStatus,offset:adminOffset});if(turn!==sequence)return;
    await loadRoomEntries(d.items.slice(0,d.limit));
    if(turn!==sequence)return;
    app.classList.add('sm-mode');adminNext=d.items.length>d.limit;
    main.innerHTML='<p class="sm-meta">전체 스터디의 지원자·참여자·모집 상태를 관리합니다.</p><form data-admin-search class="sm-admin-search"><label>스터디·조장 검색<input name="q" value="'+esc(adminQuery)+'" maxlength="120" placeholder="스터디 이름 또는 조장 닉네임"></label><label>모집 상태<select name="status">'+Object.entries({'':'전체',open:'모집 중',closed:'모집 마감',ended:'스터디 종료',hidden:'숨김'}).map(([k,v])=>'<option value="'+k+'" '+(adminStatus===k?'selected':'')+'>'+v+'</option>').join('')+'</select></label><button class="sm-button" type="submit">검색</button></form><div>'+d.items.slice(0,d.limit).map((s,i)=>adminStudyRow(s,i)).join('')+(d.items.length?'':empty('조건에 맞는 스터디가 없어요.'))+'</div><div class="cm-wrap cm-section">'+(adminOffset?btn('admin-prev','이전','',true):'')+(adminNext?btn('admin-next','다음','',true):'')+'</div>';
  }
  function activityHTML(d) { return `<div class="cm-activity-profile">${me?.nickname?`<div class="cm-activity-identity"><span class="cm-avatar cm-thread-avatar" aria-hidden="true">${esc(me.nickname.slice(0,1))}</span>${MoncPass.byline(nicknameHTML(me.nickname),me.pass_badges)}</div>`:''}${MoncPass.valid(me?.pass_badges).length>1?btn('featured-pass','대표 배지 선택','',true):''}${btn('profile','내 프로필·인증 보기 →','',true)}${btn('notices','내 알림','',true)}</div><section class="cm-section"><h2>면접 경험 인증 신청 내역</h2>${d.proofs.map(p=>`<div class="cm-list-row"><b>${esc(p.airline)} ${p.year} · ${esc(MoncPass.proofText(p.stage))}</b><p>${statuses[p.status]}${p.note?' · '+esc(p.note):''}</p>${p.status==='pending'?btn('proof-withdraw','신청 철회',p.id,true):`<p class="cm-help">원본은 심사 결과가 나온 뒤 30일 후 삭제됩니다.</p>`}</div>`).join('')||'<p class="cm-muted">신청 내역이 없습니다.</p>'}</section><section class="cm-section"><h2>내 스터디</h2>${d.studies.map(s=>`<div class="cm-list-row">${btn('study',s.title,s.id,true)}<p class="cm-caption">${s.role==='owner'?'모집자':'참여자'} · ${s.monthly?monthlyStatus(s):statuses[s.status]}</p>${s.room_entry?MONCStudyManagement.roomEntry(s.id):''}${s.role==='owner'&&s.status==='closed'?studySettingsLink(s,'cm-btn-ghost'):''}</div>`).join('')||'<p class="cm-muted">참여 중인 스터디가 없습니다.</p>'}</section><section class="cm-section"><h2>스터디 지원 내역</h2>${d.applications.map(a=>`<div class="cm-list-row">${btn('study',a.title,a.study_id,true)}<p>${statuses[a.status]}</p>${a.status==='pending'?btn('application-withdraw','지원 철회',a.id,true):''}</div>`).join('')||'<p class="cm-muted">지원 내역이 없습니다.</p>'}</section>${[['내 글',d.posts],['내 댓글',d.comments],['저장한 글',d.bookmarks]].map(([name,rows])=>`<section class="cm-section"><h2>${name}</h2>${rows.map(p=>`<div class="cm-list-row">${btn('thread',p.title,p.id,true)}${p.status?`<p class="cm-caption">${statuses[p.status]}</p>`:''}</div>`).join('')||'<p class="cm-muted">아직 내역이 없습니다.</p>'}</section>`).join('')}`; }
  function editProfile(p=me,short=false) { const v=p||{};form(short?'스터디 프로필 만들기':'스터디 프로필 수정','profile',field('nickname','닉네임',v.nickname,'text',16,true)+(short?'<p class="cm-help">실명과 연락처는 공개되지 않습니다.</p>':field('bio','한 줄 소개',v.bio,'text',160)+field('goals','목표 항공사·면접',v.goals)+field('schedule','가능 시간',v.schedule)+field('mode','희망 진행 방식',v.mode,'text',80)+field('improve','보완하고 싶은 점',v.improve,'textarea',200)+`<fieldset><legend class="cm-label">본인이 준비한 항목</legend>${checks('skills',v.skills||[])}</fieldset>`+select('sample_scope','새 샘플의 기본 공개 범위',scopes,v.sample_scope||'organizer'))); }
  function postForm(p={}) { form(p.id?'글 수정':'글쓰기','post',`<input type="hidden" name="id" value="${esc(p.id||'')}">`+select('topic','게시판',topics,p.topic||filters.topic||'prep')+select('category','글 종류',cats,p.category||'question')+field('title','제목',p.title,'text',100,true)+field('body','내용',p.body,'textarea',10000,true)+field('airline','관련 항공사',p.airline,'text',40)+field('year','채용 연도',p.year||'','number')+field('stage','관련 전형',p.stage,'text',50)+field('source_url','정보 출처 링크 (선택)',p.source_url,'url',1000)+`<p class="cm-help">글과 댓글은 비회원도 읽을 수 있습니다. 본인·타인의 연락처나 인증 원본을 올리지 마세요.</p>`,'게시하기'); }
  function conditionRow(value='') {
    const id='cm-condition-'+(++conditionSequence);
    return `<div class="cm-condition-row"><input class="cm-input" id="${id}" name="recruitment_conditions" aria-label="직접 작성한 모집 조건" maxlength="200" placeholder="예: 매주 수요일 참석 가능한 분" value="${esc(value)}">${btn('condition-remove','삭제','',true,'aria-label="모집 조건 삭제"')}</div>`;
  }
  function studyTagChip(value) { return `<span class="cm-edit-tag"><input type="hidden" name="tags" value="${esc(value)}"><span>#${esc(value)}</span>${btn('tag-remove','삭제','',true,`aria-label="${esc(value)} 태그 삭제"`)}</span>`; }
  function addStudyTag(value) {
    const input=body.querySelector('#f-study-tag');
    const text=String(value).trim().replace(/^#+/,'').trim();
    const values=Array.from(body.querySelectorAll('[name=tags]'),el=>el.value);
    if(!text)return;
    if(text.length>20||values.length>=5) { toast('태그는 5개·각 20자까지 추가할 수 있어요.');return; }
    if(values.some(v=>v.toLocaleLowerCase()===text.toLocaleLowerCase())) { toast('이미 추가한 태그예요.');return; }
    body.querySelector('[data-study-tags]').insertAdjacentHTML('beforeend',studyTagChip(text));
    input.value='';input.focus();
  }
  function chooseStudyType() {
    const choice=(action,label,description,icon,locked=false)=>`
      <button type="button" class="cm-study-choice" data-action="${action}" ${locked?'disabled':''}>
        <span class="cm-choice-icon" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">${icon}</svg></span>
        <span><strong>${label}</strong><small>${description}</small></span>
        ${locked?'':'<svg aria-hidden="true" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6"><path d="m7 4 6 6-6 6"/></svg>'}
      </button>`;
    const book='<path d="M12 6Q7 3 2 5v14q5-2 10 1 5-3 10-1V5q-5-2-10 1v14"/>';
    const team='<circle cx="9" cy="8" r="3.5"/><path d="M2 20v-1a7 6 0 0 1 14 0v1M16 5a3.5 3.5 0 0 1 0 7M18 14q4 1 4 6"/>';
    open('스터디 개설하기','<div class="cm-study-choices">'+
      choice('monstudy-create','몬스터디',operator?'몬크의 4주 과정 중 한 반을 선택해요.':'몬크 운영진만 개설할 수 있어요.',book,!operator)+
      choice('self-study-create','자율스터디','주제와 일정을 직접 정해요.',team)+'</div>');
    dialog.scrollTop=0;
    body.querySelector('button:not(:disabled)').focus({preventScroll:true});
  }
  function studyForm(s={}) {
    const dayRange=/^매주 ([월화수목금토일](?:·[월화수목금토일])*) · (\d{2}:\d{2}) ~ (\d{2}:\d{2})$/.exec(s.schedule||'');
    const selectedDays=dayRange?dayRange[1].split('·'):[];
    const timeRange=/^(\d{2}:\d{2})\s*[~～–-]\s*(\d{2}:\d{2})$/.exec(dayRange?dayRange[2]+' ~ '+dayRange[3]:s.schedule||'');
    const isTime=/^\d{2}:\d{2}$/.test(s.schedule||'');
    const legacySchedule=!timeRange&&!isTime?s.schedule||'':'';
    form(s.id?'모집글 수정':s.study_category==='volunteer'?'봉사활동 모집하기':'자율스터디 개설하기','study',
      `<input type="hidden" name="id" value="${esc(s.id||'')}">`+
      `<section class="cm-form-section" aria-labelledby="cm-basic-title"><h3 id="cm-basic-title">기본 정보</h3>`+field('title','스터디 이름',s.title,'text',100,true)+field('goals','목표 항공사·면접',s.goals)+`</section><section class="cm-form-section" aria-labelledby="cm-meeting-title"><h3 id="cm-meeting-title">시간·장소</h3>`+
      select('mode','진행 방식',{online:'온라인',offline:'오프라인'},s.mode||'online')+field('location','지역·장소 (오프라인 필수)',s.location)+
      `<div class="cm-field"><fieldset class="cm-weekdays"><legend class="cm-label">모임 요일 <span>(여러 개 선택 가능)</span></legend><div class="cm-weekday-options">${[...'월화수목금토일'].map((day,i)=>`<label><input id="f-weekday-${i}" name="weekdays" type="checkbox" value="${day}" ${selectedDays.includes(day)?'checked':''}><span>${day}</span></label>`).join('')}</div></fieldset></div><div class="cm-time-range"><div class="cm-field"><label class="cm-label" for="f-schedule">시작 시간</label><input id="f-schedule" name="schedule" type="time" step="60" value="${esc(timeRange?timeRange[1]:isTime?s.schedule:'')}" data-existing-schedule="${esc(legacySchedule)}" aria-describedby="cm-time-help"></div><div class="cm-field"><label class="cm-label" for="f-schedule-end">종료 시간</label><input id="f-schedule-end" name="schedule_end" type="time" step="60" value="${esc(timeRange?timeRange[2]:'')}" aria-describedby="cm-time-help"></div></div><p id="cm-time-help" class="cm-help">${legacySchedule?`기존 일정: ${esc(legacySchedule)}. 시간을 변경하려면 시작·종료 시간을 모두 선택해 주세요. `:''}종료는 시작보다 늦은 시간으로 선택해 주세요. 선택한 요일은 매주 반복되는 일정으로 표시돼요.</p>`+
      `</section><section class="cm-form-section" aria-labelledby="cm-recruit-title"><h3 id="cm-recruit-title">모집 소개</h3>`+select('capacity','전체 인원 (모집자 포함)',Object.fromEntries(Array.from({length:11},(_,i)=>[i+2,(i+2)+'명'])),s.capacity||'4')+
      field('description','진행 방식·모집 소개',s.description,'textarea',5000,true)+`</section>`+
      (s.monstudy_kind?'':`<section class="cm-study-options" aria-labelledby="cm-conditions-label"><h3 id="cm-conditions-label">모집 조건 <span>(선택)</span></h3><p class="cm-help">함께할 분에게 바라는 점을 직접 적어 주세요. 조건 없이도 모집할 수 있어요.</p><div data-study-conditions>${(s.recruitment_conditions||[]).map(conditionRow).join('')}</div>${btn('condition-add','+ 조건 추가','',true)}</section>`+
      `<section class="cm-study-options" aria-labelledby="cm-tags-label"><h3 id="cm-tags-label">태그 <span>(선택)</span></h3><p class="cm-help">스터디를 찾기 위한 표시예요. 참여 자격을 제한하지 않아요.</p><div class="cm-wrap" data-study-tags>${(s.tags||[]).map(studyTagChip).join('')}</div><div class="cm-field"><label class="cm-label" for="f-study-tag">태그 직접 입력</label><div class="cm-tag-entry"><input id="f-study-tag" maxlength="20" placeholder="예: 경험답변" autocomplete="off">${btn('tag-add','추가','',true)}</div></div><div class="cm-wrap" aria-label="추천 태그">${studyTagSuggestions.map(v=>btn('tag-suggest','#'+v,v,true)).join('')}</div><p class="cm-help">추천 태그를 누르거나 직접 추가하세요. 최대 5개.</p></section>`)+
      `<details class="cm-study-advanced" ${s.min_level||s.require_experience||(s.required_skills||[]).length?'open':''}><summary>인증 조건 설정 (선택)</summary><p class="cm-help">설정하면 모집자와 지원자 모두 해당 조건을 충족해야 해요.</p>`+
      select('min_level','몬크 실력 레벨 조건',{0:'조건 없음',1:'몬크 Lv.1 이상',2:'몬크 Lv.2 이상',3:'몬크 Lv.3'},s.min_level||'0')+
      `<label class="cm-check"><input type="checkbox" name="require_experience" ${s.require_experience?'checked':''}>면접 진출 경험 인증 필수</label>${(s.required_skills||[]).length?`<fieldset><legend class="cm-label">기존 모집에 설정된 준비 조건</legend><p class="cm-help">기존 조건은 유지돼요. 필요하지 않은 항목은 해제할 수 있어요.</p><div class="cm-radio-list">${s.required_skills.map(v=>`<label class="cm-check"><input type="checkbox" name="required_skills" value="${esc(v)}" checked>${esc(skills[v])}</label>`).join('')}</div></fieldset>`:''}</details><p class="cm-help">지원 내용을 보고 모집자가 참여를 승인해 주세요. 연락처는 공개 모집글 대신 참여자 안내에 적어 주세요.</p>`,s.id?'수정하기':'모집 시작하기');
    const studyNode=body.querySelector('[data-form=study]');
    activity.mount(studyNode,s);
    if(s.monstudy_kind){
      title.textContent=s.id?'몬스터디 수정':'몬스터디 개설하기';
      studyNode.dataset.monstudy=s.monstudy_kind;
      studyNode.querySelector('.cm-study-advanced').hidden=true;
      studyNode.querySelector('.ca-category').hidden=true;
      studyNode.insertAdjacentHTML('afterbegin',`<details class="cm-course-review"><summary>${esc(monstudyPrograms[s.monstudy_kind].name)} · 4주 커리큘럼</summary>${curriculumHTML(s.monstudy_kind,'review')}</details>
        <p class="cm-monstudy-rule">${monstudyRequirement(s.monstudy_kind)}</p>`);
      studyNode.querySelector('.cm-course-review > summary').focus({preventScroll:true});
      for(const option of [...studyNode.elements.capacity.options])if(Number(option.value)>10)option.remove();
    }
  }
  function studyEdit(s,minCapacity) {
    studyForm(s);
    const formNode=body.querySelector('[data-form=study]');
    if(!minCapacity)return;
    formNode.dataset.minCapacity=String(minCapacity);
    title.textContent='재모집 정원 조정';
    const capacity=formNode.elements.capacity;
    for(const option of capacity.options)option.disabled=Number(option.value)<minCapacity;
    capacity.insertAdjacentHTML('afterbegin','<option value="" disabled>늘릴 정원 선택</option>');
    capacity.value='';
    capacity.closest('.cm-field').insertAdjacentHTML('afterbegin',`<p class="cm-help" id="cm-reopen-capacity-help">정원이 찼어요. 전체 인원을 ${minCapacity}명 이상으로 저장한 뒤 다시 모집해 주세요.</p>`);
    capacity.setAttribute('aria-describedby','cm-reopen-capacity-help');
    capacity.focus();
  }
  function studyReopenForm(s) {
    if(s.members>=s.capacity){
      studyEdit(s,s.members+1);
      return;
    }
    form('다시 모집하기','study-reopen',`<input type="hidden" name="id" value="${esc(s.id)}"><p>${s.capacity-s.members}명을 더 모집할까요? 기존 참여자와 스터디룸은 유지됩니다.</p>`,'다시 모집하기');
  }
  function studyErrors(f) {
    const errors=[],value=name=>f.elements.namedItem(name)?.value?.trim()||'';
    const length=(name,label,min,max)=>{const n=Array.from(value(name)).length;if(n<min||n>max)errors.push([name,`${label} ${min?min+'~'+max+'자로':max+'자 이하로'} 입력해 주세요. (현재 ${n}자)`]);};
    length('title','스터디 이름을',4,100);
    length('goals',(activity.goals(f.elements.study_category.value)||'활동 목표')+'을',0,100);
    length('meetup_place','집결 장소를',0,200);
    length('description','모집 소개를',10,5000);
    const days=Array.from(f.querySelectorAll('[name=weekdays]:checked'),el=>el.value);
    const start=value('schedule'),end=value('schedule_end'),keepLegacy=!days.length&&!start&&!end&&f.elements.schedule.dataset.existingSchedule&&!f.elements.schedule.validity.badInput&&!f.elements.schedule_end.validity.badInput;
    const dated=f.elements.schedule_kind?.value==='date';
    if(dated){const date=value('activity_date');if(!/^\d{4}-\d{2}-\d{2}$/.test(date)||Number.isNaN(Date.parse(date)))errors.push(['activity_date','활동 날짜를 선택해 주세요.']);}
    if(!keepLegacy||dated){
      if(!dated&&!days.length)errors.push(['f-weekday-0','모임 요일을 하나 이상 선택해 주세요.']);
      if(!start||f.elements.schedule.validity.badInput)errors.push(['schedule','시작 시간을 선택해 주세요.']);
      if(!end||f.elements.schedule_end.validity.badInput)errors.push(['schedule_end','종료 시간을 선택해 주세요.']);
      else if(start&&end<=start)errors.push(['schedule_end','종료 시간은 시작 시간보다 늦게 선택해 주세요.']);
    }
    if(value('mode')==='offline'&&!value('location'))errors.push(['location','오프라인 모임의 지역·장소를 입력해 주세요.']);
    else length('location','지역·장소를',0,100);
    if(!['online','offline'].includes(value('mode')))errors.push(['mode','온라인 또는 오프라인을 선택해 주세요.']);
    const capacity=Number(value('capacity')), minCapacity=Number(f.dataset.minCapacity||2);
    if(!Number.isInteger(capacity)||capacity<minCapacity||capacity>12)errors.push(['capacity',`전체 인원은 모집자를 포함해 ${minCapacity}~12명으로 선택해 주세요.`]);
    if(f.dataset.monstudy)return errors;
    const conditions=Array.from(f.querySelectorAll('[name=recruitment_conditions]'));
    conditions.forEach(el=>{if(Array.from(el.value.trim()).length>200)errors.push([el,'모집 조건은 항목당 200자 이하로 입력해 주세요.']);});
    if(conditions.length>10)errors.push([conditions[0],'모집 조건은 최대 10개까지 추가할 수 있어요.']);
    const tags=Array.from(f.querySelectorAll('[name=tags]'),el=>el.value),pending=f.querySelector('#f-study-tag').value.trim().replace(/^#+/,'').trim();
    if(pending&&!tags.some(v=>v.toLocaleLowerCase()===pending.toLocaleLowerCase()))tags.push(pending);
    if(tags.length>5)errors.push(['f-study-tag','태그는 최대 5개예요. 기존 태그를 삭제한 뒤 추가해 주세요.']);
    if(tags.some(v=>Array.from(v).length>20))errors.push(['f-study-tag','태그는 하나당 20자 이하로 입력해 주세요.']);
    return errors;
  }
  function showStudyErrors(f,errors,focus=true) {
    f.querySelectorAll('[data-field-error]').forEach(el=>el.remove());
    f.querySelectorAll('[aria-invalid=true]').forEach(el=>{el.removeAttribute('aria-invalid');const ids=(el.getAttribute('aria-describedby')||'').split(' ').filter(id=>!id.startsWith('cm-error-'));if(ids.length)el.setAttribute('aria-describedby',ids.join(' '));else el.removeAttribute('aria-describedby');});
    let first;
    errors.forEach(([name,message],index)=>{
      const el=typeof name==='string'?(f.elements.namedItem(name)||f.querySelector('#'+name)):name;if(!el)return;
      const p=document.createElement('p');p.id='cm-error-'+index;p.className='cm-form-error';p.dataset.fieldError='';p.textContent=message;
      el.setAttribute('aria-invalid','true');el.setAttribute('aria-describedby',((el.getAttribute('aria-describedby')||'')+' '+p.id).trim());
      (el.closest('.cm-field,.cm-condition-row')||el.parentElement).append(p);first=first||el;
    });
    if(focus&&first){first.closest('details')?.setAttribute('open','');first.focus();first.scrollIntoView({block:'center',behavior:'instant'});}
  }
  document.addEventListener('click',event=>{
    const more=event.target.closest('button.cm-pass-more');
    if(more){
      const list=MoncPass.valid(more.dataset.passes.split(','));
      open('합격 배지 '+list.length+'개',`<div class="cm-all-passes">${list.map(MoncPass.chip).join('')}</div>
        <p class="cm-help">몬크 운영진이 합격을 확인한 전형입니다.</p>`);
      return;
    }
    const badge=event.target.closest('button.cm-pass');
    if(!badge||!MoncPass.stages.includes(badge.dataset.pass))return;
    const info=document.createElement('dialog');
    info.className='cm-pass-help';info.setAttribute('aria-labelledby','cm-pass-heading');
    info.innerHTML=`<h2 id="cm-pass-heading">${MoncPass.label(badge.dataset.pass)} 인증</h2><p>몬크 운영진이 ${badge.dataset.pass==='토론면접'?'토론면접 또는 실무면접':badge.dataset.pass} 합격 증빙을 확인했습니다.</p><a href="community.html?view=board&amp;apply=pass">나도 합격 인증 신청하기 →</a><form method="dialog"><button>닫기</button></form>`;
    document.body.append(info);
    info.addEventListener('close',()=>{info.remove();badge.focus({preventScroll:true});},{once:true});
    info.showModal();
  });
  function passEntry(){
    return `<button type="button" data-action="proof-create" class="cm-pass-entry">
      <svg aria-hidden="true" viewBox="0 0 24 24"><path fill="currentColor" d="M12 1 15 3 19 3.6 20 7 23 10 22 14 22 17 18 19 16 22 12 21 8 22 6 19 2 17 2 14 1 10 4 7 5 3.6 9 3Z"/><path fill="none" stroke="white" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" d="m7.6 11.8 3.1 3.1 5.7-6"/></svg>
      <span><strong>면접 합격 인증 신청</strong><small>최종 · 임원 · 영상 · 토론&실무</small></span>
      <b aria-hidden="true">신청하기 →</b></button>`;
  }
  async function beginProof(){
    if(!(await member())){
      const link=dialog.querySelector('a[href^="login.html"]');
      if(link)link.href='login.html?returnTo='+encodeURIComponent('community.html?view=board&apply=pass');
      return;
    }
    const url=new URL(location.href);
    if(url.searchParams.get('apply')==='pass'){url.searchParams.delete('apply');replaceUrl(url);}
    fileForm(true);
  }
  function proofFields(){
    const choices=[...MoncPass.stages.map(s=>[s+' 합격',s===MoncPass.finalStage?'최종합격':MoncPass.name(s)]),['other','기타 진출']];
    return `<fieldset class="cm-proof-types"><legend>합격한 전형</legend>
       ${choices.map(([v,t])=>`<label><input type="radio" name="proofType" value="${v}" required><span>${v==='최종면접 합격'?'★ ':''}${t}</span></label>`).join('')}
     </fieldset><div id="cm-other-stage" hidden>${field('stage','진출 전형','','text',60)}<p class="cm-help">진출 경험만 인증하면 합격 배지는 표시되지 않아요.</p></div>
     <div class="cm-proof-line">${field('airline','항공사','','text',40,true).replace('<input ','<input placeholder="예) 대한항공" ')}
     ${field('year','채용 연도',new Date().getFullYear(),'number',4,true).replace('<input ','<input min="2000" max="2100" ')}</div>
     ${!me?field('nickname','커뮤니티 닉네임 (처음 한 번)','','text',16,true).replace('<input ','<input minlength="2" placeholder="공개할 닉네임 2~16자" '):''}`;
  }
  dialog.addEventListener('change',e=>{
    if(e.target.name!=='proofType')return;
    const other=e.target.value==='other',wrap=dialog.querySelector('#cm-other-stage');
    wrap.hidden=!other;wrap.querySelector('input').required=other;
  });
  function fileForm(proof=false) { form(proof?'면접 합격 인증 신청':'샘플 첨부',proof?'proof':'sample',(proof?proofFields():field('title','샘플 제목','','text',100,true)+select('kind','파일 종류',{text:'답변 텍스트 (.txt)',audio:'음성 (.mp3, .wav, .m4a, .webm)',video:'영상 (.mp4, .webm)'},'text')+select('scope','공개 범위',scopes,me?.sample_scope||'organizer'))+`<div class="cm-field"><label class="cm-label" for="f-file">${proof?'합격 메일·합격증 (PDF, PNG, JPG, 8MB 이하)':'샘플 파일 (텍스트 40KB · 음성 20MB · 영상 40MB 이하)'}</label><input id="f-file" name="file" type="file" ${proof?'accept=".pdf,.png,.jpg,.jpeg"':''} required></div><label class="cm-check"><input type="checkbox" name="file_confirm" required>${proof?'본인·항공사·전형을 확인할 수 있는 자료이며 불필요한 개인정보를 가렸습니다.':'직접 작성·녹음한 자료이며 다른 사람의 개인정보와 몬크 비공개 교재가 포함되어 있지 않습니다.'}</label>${proof?'<p class="cm-help">승인되면 게시글·댓글·프로필에 합격 배지가 표시됩니다. 증빙은 운영진만 확인합니다. 승인·반려 후 원본은 30일 보관하고 삭제하며, 인증 결과는 유지합니다.</p>':''}`,proof?'인증 신청하기':'첨부하기'); }
  async function contactForm(apply) {
    const turn=sequence;
    let study=current;
    if(apply&&current.monstudy_kind){
      const fresh=await rpc('member','study-state',{id:current.id});
      if(turn!==sequence)return;
      if(!fresh.item||fresh.item.monstudy_access!=='ok'||(fresh.item.monthly&&!hasOpenSeat(fresh.item))){close();await render();return;}
      study=fresh.item;
      if(study.monthly&&(study.monthly.starts_at!==current.monthly?.starts_at||study.monthly.closes_at!==current.monthly?.closes_at)){
        close();await render();toast(errorText('round_changed'));return;
      }
    }
    const d=await rpc('member','study-contact-self',{id:current.id}),c=d.contact||{};
    if(turn!==sequence)return;
    const direct=apply&&study.monthly;
    form(direct?'몬스터디 수강 신청':apply?'스터디 지원하기':'조장에게 연락처 제공',apply?'apply':'contact',
      '<p class="cm-help">공개 화면에서는 닉네임으로 표시됩니다. 몬크 운영 관리자는 스터디 운영·문의 처리를 위해 신청·참여 정보와 실명·연락처를 확인할 수 있습니다.</p><section class="cm-private-contact"><h3>조장에게 전달할 정보</h3><dl><dt>실명</dt><dd>'+esc(c.name||'미등록')+'</dd><dt>휴대폰 번호</dt><dd>'+esc(c.phone||'미등록')+'</dd></dl><a class="cm-text-link" href="mypage.html">정보가 다르면 마이페이지에서 수정</a></section>'+
      (direct?monthlyDates(study)+`<input type="hidden" name="expected_starts_at" value="${esc(direct.starts_at)}"><input type="hidden" name="expected_closes_at" value="${esc(direct.closes_at)}">`:apply?field('message','지원 이유 (선택)','','textarea',1500,false):'')+
      '<section class="cm-contact-consent"><h3>실명·연락처 제공 동의</h3><p>제공받는 사람: 이 스터디 조장 '+esc(d.owner_nickname||'모집자')+'</p><p>항목: 회원 정보의 실명·휴대폰 번호<br>목적: 참여 확인 및 스터디 일정 안내<br>이용 기간: 지원·참여 중. 지원 제외·철회·탈퇴·활동 종료 시 열람이 종료됩니다.</p><p>동의를 거부할 수 있으나, 동의하지 않으면 스터디에 지원할 수 없습니다. 조장이 바뀌면 다시 동의해야 합니다.</p><input type="hidden" name="contact_owner" value="'+esc(d.owner_id)+'"><label class="cm-check"><input type="checkbox" name="contact_consent" required>위 내용을 확인했으며 실명·연락처 제공에 동의합니다. (필수)</label></section>',direct?'동의하고 수강 신청':apply?'동의하고 지원하기':'동의하고 제공하기');
  }
  async function showExperienceForm(item) {
    const turn=sequence;
    const values=item.id?{...item,...await experience.draft(item.id)}:{...item,nickname:me?.nickname || ''};
    if(turn!==sequence)return;
    const draft=experience.postForm(values,{field});
    form(draft.label,'experience',draft.html,item.id?'저장하기':'등록하기');
    experience.mountPostForm(body.querySelector('[data-form=experience]'));
  }
  async function openExperienceForm(node,item) {
    setPending(node,true);
    try {
      if(!(await member(true)))return;
      await showExperienceForm(item);
    } catch(error) {
      toast(errorText(error));
    } finally {
      setPending(node,false);
    }
  }
  function roundForm(action,s) {
    const hidden=`<input type="hidden" name="id" value="${esc(s.id)}"><input type="hidden" name="revision" value="${esc(s.monthly.revision)}">`;
    if(action==='round-edit'){
      const first=new Date(s.monthly.starts_at);
      const original=first.toLocaleTimeString('ko-KR',{timeZone:'Asia/Seoul',hourCycle:'h23',hour:'2-digit',minute:'2-digit'});
      const weekday=first.toLocaleDateString('ko-KR',{timeZone:'Asia/Seoul',weekday:'long'});
      form('모집글 수정',action,hidden+
        field('title','스터디 이름 (4자 이상)',s.title,'text',100,true)+
        `<div class="cm-time-range">
          <div class="cm-field"><label class="cm-label" for="f-round-start">수업 시작 시간</label>
            <input id="f-round-start" name="start_time" type="time" max="22:00" step="60" required value="${esc(original)}" aria-describedby="cm-time-help"></div>
          <div class="cm-field"><label class="cm-label" for="f-round-end">종료 시간 (자동)</label>
            <input id="f-round-end" type="text" readonly tabindex="-1"></div>
        </div><p id="cm-time-help" class="cm-help" aria-live="polite"></p>`+
        field('location','공개 장소',s.location,'text',100,true)+
        field('goals','목표 항공사·면접 (선택)',s.goals)+
        field('description','모집 소개 (10자 이상)',s.description,'textarea',5000,true)+
        `<p class="cm-help">기존 신청 ${s.members}명과 신청 자격, 정원 10명을 유지합니다.</p>`,'수정 저장');
      const start=body.querySelector('#f-round-start'),end=body.querySelector('#f-round-end'),help=body.querySelector('#cm-time-help');
      const minutes=value=>Number(value.slice(0,2))*60+Number(value.slice(3));
      const preview=()=>{
        if(!start.value||!start.validity.valid){
          end.value='';help.textContent='시작 시간을 00:00~22:00 사이로 선택해 주세요.';return;
        }
        const time=minutes(start.value),offset=(time-minutes(original))*60000;
        end.value=time===1320?'00:00 (다음 날)':String(Math.floor(time/60)+2).padStart(2,'0')+start.value.slice(2);
        const when=first.getTime()+offset;
        help.replaceChildren(`매주 ${weekday} · 첫 수업 ${seoulDate(when)}`,document.createElement('br'),
          `${s.monthly.manual_closed?'개강 판정':'신청 마감'} ${seoulDate(when-86400000)} (수업 24시간 전)`);
      };
      start.oninput=start.onchange=preview;
      preview();dialog.scrollTop=0;
      return;
    }
    const reopen=action==='round-reopen';
    const label=reopen?'다시 모집하기':'모집 마감';
    form(label,action,hidden+`<p><strong>${esc(s.title)}</strong></p>
      <p>${reopen?'남은 자리에 다시 신청을 받습니다.':'새 신청을 중단합니다. 개강 판정 전까지 다시 모집할 수 있습니다.'}</p>
      <p class="cm-help">신청자 ${s.members}명 유지 · 6명부터 스터디룸에 입장할 수 있습니다. ${esc(seoulDate(s.monthly.closes_at))}에 6명 이상이면 개강하고 5명 이하면 폐강합니다.</p>`,label);
  }
  function setPending(button,pending) {
    button.toggleAttribute('data-cm-pending',pending);
    button.disabled=pending;
  }
  async function act(action,id,node) {
    if(desk&&(action==='desk-moderate'||action==='desk-delete')){
      if(current?.id===id&&ownState.administrator)
        window.frameElement?.dispatchEvent(new Event(action==='desk-delete'?'study-delete':'study-moderate'));
      return;
    }
    if(action==='study-delete') {
      const owner=route().view==='study'?current?.id===id&&ownState.owner:studyActivity?.members.get(id)==='owner';
      if(!operator && !owner)return;
      try {
        if(!await MONCStudyDelete(id,node.dataset.studyTitle))return;
      } catch(error) {
        toast(error.message);
        return;
      }
      if(route().view==='study')navigate('studies');
      else await render();
      toast('스터디를 삭제했습니다.');
      return;
    }
    if(action==='delete-empty-room') {
      if(!ownState.room_deletable || current?.id!==id)return;
      if(!window.confirm('「'+current.title+'」 스터디룸을 삭제할까요? 방에 등록한 과제도 삭제됩니다. 모집글과 지원 내역은 유지됩니다.'))return;
      const {error}=await MONC.sb.rpc('study_room',{p_room:id,p_action:'delete-unrecruited',p_data:{}});
      if(error){
        if(error.message?.includes('study:has_recruits')){
          await render();
          toast('모집된 팀원이나 제출 기록이 있어 삭제할 수 없습니다.');
          return;
        }
        throw error;
      }
      await render();
      toast('스터디룸을 삭제했습니다.');
      return;
    }
    if(ownState.can_manage&&MONCStudyManagement.act(action,id,current,ownState))return;
    if(['round-edit','round-close','round-reopen'].includes(action)){
      if(ownState.administrator&&current?.id===id&&current.monthly?.within_period)roundForm(action,current);
      return;
    }
    if(action==='sm-profile'){if(!(await member()))return;const p=(await rpc('member','profile',{id})).item;if(p){
      const row=ownState.administrator&&[...(ownState.members||[]),...(ownState.applications||[])].find(v=>v.profile?.id===id);
      const nickname=row?MONCStudyManagement.personLabel({...row,profile:p},ownState):p.nickname;
      open('스터디 프로필',profileHTML({...p,nickname,mine:false}));
    }else toast('프로필을 확인할 수 없어요.');return;}
    if(action==='admin-next'||action==='admin-prev'){adminOffset=Math.max(0,adminOffset+(action==='admin-next'?30:-30));render();return;}
    if(action==='condition-add') {
      const list=body.querySelector('[data-study-conditions]');
      if(list.children.length>=10){toast('모집 조건은 최대 10개까지 추가할 수 있어요.');return;}
      list.insertAdjacentHTML('beforeend',conditionRow());list.lastElementChild.querySelector('input').focus();return;
    }
    if(action==='condition-remove'){node.closest('.cm-condition-row').remove();body.querySelector('[data-action=condition-add]').focus();return;}
    if(action==='tag-add'||action==='tag-suggest'){addStudyTag(action==='tag-suggest'?id:body.querySelector('#f-study-tag').value);return;}
    if(action==='tag-remove'){node.closest('.cm-edit-tag').remove();body.querySelector('#f-study-tag').focus();return;}
    if(action==='study-tag-search'){filters.q=id;history.pushState(null,'',path('studies'));syncFilters();next=null;render();return;}
    if(['home','board','studies','profile','thread','study','study-admin','activity','experiences'].includes(action)) { navigate(action,id);return; }
    if(action==='retry') { render();return; }
    if(['topic','category','mode','verified','recruitment'].includes(action)) { if(action==='verified')filters.verified=!filters.verified;else filters[action]=id;if(route().view==='home'){history.pushState(null,'',path('board'));}syncFilters();next=null;render();return; }
    if(action==='more') {
      if(!next)return;
      const list=document.getElementById('community-list');
      const studies=route().view==='studies', turn=sequence;
      const data=await rpc('read',studies?'studies':'posts',{...filters,before:next.created_at,before_id:next.id});
      if(turn!==sequence || !list?.isConnected)return;
      const page=data.items.slice(0,data.limit);
      if(studies)await loadRoomEntries(page);
      if(turn!==sequence || !list.isConnected)return;
      list.insertAdjacentHTML('beforeend',page.map(studies?(s,i)=>studyHTML(s,items.length+i+1):postHTML).join(''));
      items.push(...page);
      next=data.items.length>data.limit?page.at(-1):null;
      node.hidden=!next;
      return;
    }
    if(action.startsWith('monthly-'))return monthlyAction(action,id);
    if(action==='featured-pass'){
      if(!await member())return;
      me=(await rpc('member','profile')).item;
      if(MoncPass.valid(me?.pass_badges).length<2){toast('인증한 배지가 두 개 이상이면 선택할 수 있어요.');return render();}
      return form('대표 배지 선택','featured-pass',MoncPass.picker(me.pass_badges),'대표 배지 저장');
    }
    if(action==='proof-create')return beginProof();
    if(action==='study-create'){if(await member())chooseStudyType();return;}
    if(!(await member(!['apply','contact-consent','notices','asset-read','proof-withdraw','application-withdraw'].includes(action))))return;
    if(action==='profile-edit') { editProfile(me);return; }
    if(action==='post-edit'&&currentExperience) {
      await showExperienceForm(currentExperience);return;
    }
    if(action==='post-create'||action==='post-edit') { postForm(action==='post-edit'?current:{});return; }
    if(action==='experience-vote') {
      const item=currentExperience;
      if(item?.id!==id || !node.isConnected)return;
      const active=!item.voted, previous=Number(item.votes)||0;
      experience.updateVote(node,item,active,Math.max(0,previous+(active?1:-1)));
      try {
        await experience.vote(id,active);
      } catch (_) {
        if(node.isConnected)experience.updateVote(node,item,!active,previous);
        toast('반응을 반영하지 못했어요. 다시 시도해 주세요.');
        return;
      }
      try {
        const saved=await experience.item(id);
        if(saved && currentExperience===item && node.isConnected) {
          experience.updateVote(node,item,Boolean(saved.voted),saved.votes);
        }
      } catch (_) { /* 저장에 성공했으면 나중에 상세를 다시 열 때 숫자를 확인한다. */ }
      return;
    }
    if(action==='experience-answer'&&currentExperience?.kind==='request') {
      const {airline,stage,recruit_year,half}=currentExperience;
      await showExperienceForm({kind:'note',airline,stage,recruit_year,half,request_id:currentExperience.id});return;
    }
    if((action==='monstudy-create'||action==='monstudy-program')&&!operator) {
      chooseStudyType();
      toast('몬스터디는 몬크 운영진만 개설할 수 있어요.');
      return;
    }
    if(action==='monstudy-create') {
      open('몬스터디 개설하기',programPickerHTML());
      dialog.scrollTop=0;
      body.querySelector('.cm-monstudy-picker > details > summary').focus({preventScroll:true});
      return;
    }
    if(action==='monstudy-program'&&operator&&Object.hasOwn(monstudyPrograms,id)) {
      const {name,description}=monstudyPrograms[id];
      studyForm({study_category:'interview',monstudy_kind:id,title:name,capacity:10,
        description});
      return;
    }
    if(action==='self-study-create') { studyForm({study_category:filters.study_category||'interview'});return; }
    if(action==='study-edit') { studyEdit(current);return; }
    if(action==='study-reopen') { if(ownState.can_manage&&current?.id===id&&MONCStudyManagement.canReopen(current))studyReopenForm(current);return; }
    if(action==='study-guide') { form('참여자 안내','guide',field('guide','승인된 참여자에게만 보이는 시간·장소·연락 방법',ownState.member_guide,'textarea',1500));return; }
    if(action==='sample-create') { fileForm();return; }
    if(action==='assessment-info') { open('몬크 실력검증 안내',`<p>수업 평가나 레벨테스트로 확인한 실력 레벨과 면접 역량을 프로필에 표시해요. 면접 경험 인증과는 별개예요.</p><p>Lv.1 기본 준비<br>Lv.2 실전 대응<br>Lv.3 스터디 리딩</p><p class="cm-help">수강 이력만으로 자동 부여되지는 않습니다. 평가 일정은 운영진에게 문의해 주세요.</p>`);return; }
    if(action==='study-login') { render();return; }
    if(action==='apply'||action==='contact-consent') {
      if(!me){
        editProfile(null,true);
        if(action==='apply')body.querySelector('[data-form=profile]').dataset.applyStudy=current.id;
        return;
      }
      await contactForm(action==='apply');
      return;
    }
    if(action==='report') { form('신고하기','report',`<input type="hidden" name="id" value="${esc(id)}"><input type="hidden" name="type" value="${esc(node.dataset.type)}">`+field('reason','신고 사유','','textarea',1000,true),'신고 접수');return; }
    if(action==='bookmark') { await rpc('member','bookmark',{id,saved:!ownState.saved});toast(ownState.saved?'저장을 해제했어요.':'글을 저장했어요.');render();return; }
    if(action==='notices') { const data=await rpc('member','notices');open('내 알림',data.items.map(n=>`<div class="cm-list-row"><b>${esc(MoncPass.proofText(n.title))}</b><p class="cm-caption">${date(n.created_at)}${n.read_at?' · 읽음':''}</p>${n.target_id&&n.kind==='thread'?btn('thread','글 보기',n.target_id,true):n.target_id&&n.kind==='study'?btn('study','스터디 보기',n.target_id,true):btn('activity','내 활동 보기','',true)}</div>`).join('')||'<p class="cm-muted">새 알림이 없습니다.</p>');await rpc('member','notice-read');return; }
    if(action==='asset-scope') { const sample=current.samples.find(s=>s.id===id);form('샘플 공개 범위','scope',`<input type="hidden" name="id" value="${id}">`+select('scope','누가 볼 수 있나요?',scopes,sample.scope));return; }
    if(action==='asset-read') { const data=await file('read',{id});const url=new URL(data.url);if(url.protocol!=='https:'&&url.origin!==location.origin)throw new Error('파일 URL 오류');let html;if(data.kind==='text') { const r=await fetch(data.url);if(!r.ok)throw new Error('파일 오류');html=`<div class="cm-thread-body">${esc(await r.text())}</div>`; }else if(data.mime.startsWith('audio/'))html=`<audio controls class="cm-file-view" src="${esc(data.url)}"></audio>`;else if(data.mime.startsWith('video/'))html=`<video controls playsinline class="cm-file-view" src="${esc(data.url)}"></video>`;else if(data.mime.startsWith('image/'))html=`<img class="cm-file-view" src="${esc(data.url)}" alt="인증 원본">`;else html=`<a class="cm-btn cm-full" href="${esc(data.url)}">인증 원본 열기</a>`;open(data.title,html+`<p class="cm-help">접근 링크는 60초 후 만료됩니다.</p>`);return; }
    const operations={ 'post-delete':['post-delete',{id},'글을 삭제할까요?'], 'comment-delete':['comment-delete',{id},'댓글을 삭제할까요?'], 'application-withdraw':['application-withdraw',{id},'지원을 철회할까요?'], 'proof-withdraw':['proof-withdraw',{id},'인증 신청을 철회하고 원본을 삭제할까요?'], 'study-close':['study-close',{id},'모집을 마감할까요? 기존 참여자는 유지되고, 대기 중인 지원은 마감 처리됩니다.'], 'study-end':['study-end',{id},'스터디 활동을 종료할까요? 기존 기록과 안내는 보관되지만 이 스터디는 다시 모집할 수 없습니다.'], 'study-leave':['study-leave',{id},current?.monthly&&current.status==='open'?'신청을 취소할까요? 취소하면 스터디룸에 입장할 수 없어요.':'스터디에서 나갈까요?'], 'study-remove-member':['study-remove-member',{id:current.id,profile_id:id},'이 참여자를 스터디에서 내보낼까요? 참여자 안내를 더 이상 볼 수 없고, 참여 종료 알림이 전달됩니다.'], 'study-transfer':['study-transfer',{id:current.id,profile_id:id},'이 회원에게 모집자 역할을 인계할까요?'], 'application-accept':['application-decide',{id,decision:'accept'},'이 지원자의 참여를 승인할까요?'], 'application-reject':['application-decide',{id,decision:'reject'},'이 지원자를 대기 목록에서 제외할까요? 지원자는 결과를 확인할 수 있습니다.'] };
    if(operations[action]) { const [a,d,q]=operations[action];if(ownState.administrator&&['application-decide','study-remove-member','study-transfer','study-close','study-end'].includes(a)){const approving=a==='application-decide'&&d.decision==='accept';const person=a==='application-decide'?ownState.applications?.find(v=>v.id===id)
      :['study-transfer','study-remove-member'].includes(a)?ownState.members?.find(v=>v.profile?.id===id):null;
      const subject=person?MONCStudyManagement.personLabel(person,ownState):current.title;
      pendingOperation={action:a,data:d,studyId:current.id};form(approving?'스터디 참여 승인':'관리자 처리 확인','admin-operation',`<p><strong>${esc(subject)}</strong></p><p>${esc(q)}</p>`,approving?'참여 승인':'확인하고 처리');return;}if(!confirm(q))return;await rpc('member',a,d);toast('반영했어요.');if(action==='post-delete')navigate(currentExperience?'experiences':'board');else render();return; }
    if(action==='asset-delete') { if(!confirm('첨부한 파일을 삭제할까요?'))return;await file('delete',{id});toast('파일을 삭제했어요.');render();return; }
  }
  document.addEventListener('click',async e=>{
    const commentButton=e.target.closest('[data-comment-action]');
    if(commentButton) {
      const action=commentButton.dataset.commentAction;
      if(action==='focus') {
        document.getElementById('cm-comment-body')?.focus();
      } else if(!commentThread.pending) {
        const id=commentButton.dataset.commentId;
        setReply(action==='cancel'||id===commentThread.replyId?'':id);
      }
      return;
    }
    const experienceThread=e.target.closest('[data-experience-thread]');
    const category=e.target.closest('[data-community-category]');
    const studyLink=e.target.closest('[data-study-route]');
    const link=e.target.closest('[data-route]'),node=e.target.closest('[data-action]');
    const openMenu=app.querySelector('.cm-activity-manage[open]');
    if(openMenu&&!openMenu.contains(e.target))openMenu.open=false;
    if(experienceThread||category||studyLink||link) {
      if(e.ctrlKey||e.metaKey||e.shiftKey||e.altKey)return;
      e.preventDefault();
      if(experienceThread)navigate('thread',experienceThread.dataset.experienceThread,true);
      else if(studyLink)goToCommunity(studyLink.href);
      else if(category) {
        const keyboard=e.detail===0;
        goToCommunity(category.href);
        if(keyboard)app.querySelector('.cm-category-nav [aria-current=page]')?.focus({preventScroll:true});
      }
      else {
        const keyboard=e.detail===0&&link.closest('.cm-section-nav');
        navigate(link.dataset.route);
        if(keyboard)app.querySelector('.cm-section-nav [aria-current=page]')?.focus({preventScroll:true});
      }
      return;
    }
    if(!node||node.disabled)return;
    const action=node.dataset.action, id=node.dataset.id||'';
    const vote=action==='experience-vote';
    if(vote) {
      if(pendingVotes.has(id))return;
      pendingVotes.add(id);
      node.setAttribute('aria-busy','true');
    } else setPending(node,true);
    try {
      await act(action,id,node);
    } catch(err) {
      toast(errorText(err));
    } finally {
      if(vote) {
        pendingVotes.delete(id);
        node.removeAttribute('aria-busy');
      } else setPending(node,false);
    }
  });
  document.addEventListener('input',e=>{
    const input=e.target;
    if(input.matches('[data-comment-form] textarea')) {
      commentThread.drafts.set(input.form.dataset.parentId,input.value);
    }
  });
  document.addEventListener('submit',async e=>{
    const f=e.target;
    if(f.matches('[data-comment-form]')) {e.preventDefault();await saveInlineComment(f);return;}
    if(f.matches('[data-admin-search]')){e.preventDefault();const data=new FormData(f);adminQuery=String(data.get('q')||'').trim();adminStatus=String(data.get('status')||'');adminOffset=0;render();return;}
    if(f.matches('[data-search]')) {e.preventDefault();filters.q=new FormData(f).get('q').trim();if(route().view==='home')history.pushState(null,'',path('board'));syncFilters();next=null;render();return;}
    if(!f.dataset.form)return;e.preventDefault();const submit=f.querySelector('[type=submit]'),error=f.querySelector('[role=alert]');if(submit.disabled)return;setPending(submit,true);error.hidden=true;const fd=new FormData(f),d=Object.fromEntries(fd);let after=()=>render();
    try {
      if(f.dataset.form==='study') {
        const problems=studyErrors(f);showStudyErrors(f,problems);
        if(problems.length){error.textContent=`수정할 항목이 ${problems.length}개 있어요. 각 입력칸 아래 안내를 확인해 주세요.`;error.hidden=false;return;}
        d.schedule=d.schedule?(d.schedule_kind==='date'?`${d.activity_date} (${new Date(d.activity_date+'T00:00:00+09:00').toLocaleDateString('ko-KR',{timeZone:'Asia/Seoul',weekday:'short'})}) · ${d.schedule} ~ ${d.schedule_end}`:`매주 ${fd.getAll('weekdays').join('·')} · ${d.schedule} ~ ${d.schedule_end}`):f.elements.schedule.dataset.existingSchedule;
        if(d.schedule_kind!=='date')d.activity_date='';
        if(d.study_category!=='volunteer'){d.volunteer_id='';d.volunteer_url='';d.meetup_time='';d.meetup_place='';}
        if(d.study_category!=='interview'){d.min_level=0;d.required_skills=[];d.require_experience=false;}
        await activity.validateSource(f);
        delete d.schedule_end;
        delete d.weekdays;
      }
      if(!(await member()))return;
      if(desk&&(!operator||!ownState.administrator))throw new Error('community:forbidden');
      if(f.dataset.form.startsWith('monthly-')){
        const op=d.op||f.dataset.form.slice(8);
        const times=op==='hours'?Array.from(f.querySelectorAll('input[name="chosen"]'),r=>r.value):fd.getAll('times');
        await monthlyAPI(op,{cycle:monthlyInfo.cycle,kind:d.kind,chosen:d.chosen,times,confirm:fd.has('confirm')});
        close();
        toast(op==='vote'?'응답을 저장했어요. 수강 신청은 별도입니다.':op==='hours'?(fd.has('confirm')||times.length===1?'모집 시간을 확정했어요.':'후보 시간을 저장했어요.'):op==='enable'?'자동 모집이 예약됐어요.':'다음 모집을 중지했어요.');
        await render();return;
      }
      switch(f.dataset.form) {
        case 'round-edit':case 'round-close':case 'round-reopen': {
          if(!ownState.administrator||current?.id!==d.id)throw new Error('community:already_processed');
          await rpc('member',f.dataset.form,d);
          break;
        }
        case 'featured-pass':
          if(!session||session.user.id!==(await MONC.getSession())?.user.id)throw new Error('community:forbidden');
          me=(await rpc('member','featured-pass',{stage:d.stage})).item;
          break;
        case 'profile':
          d.skills=fd.getAll('skills');
          me=(await rpc('member','profile-save',d)).item;
          if(f.dataset.applyStudy&&f.dataset.applyStudy===current?.id)after=()=>contactForm(true).catch(err=>toast(errorText(err)));
          break;
        case 'post': if(!d.id)delete d.id;if(!d.year)delete d.year;else d.year=Number(d.year);if(d.title.trim().length<2||d.body.trim().length<2)throw new Error('check constraint');{const r=await rpc('member','post-save',d);after=()=>navigate('thread',r.id);}break;
        case 'experience': {const r=await experience.save(d);after=()=>navigate('thread',r.id,true);break;}
        case 'guide': await rpc('member','study-guide',{id:current.id,guide:d.guide});break;
        case 'study-reopen':
          if(!ownState.can_manage||current?.id!==d.id||!MONCStudyManagement.canReopen(current))throw new Error('community:already_processed');
          await rpc('member','study-reopen',{id:d.id});
          break;
        case 'admin-operation': if(!pendingOperation||pendingOperation.studyId!==current?.id)throw new Error('community:already_processed');await rpc('member',pendingOperation.action,pendingOperation.data);pendingOperation=null;break;
        case 'study': {
          if(!d.id)delete d.id;
          d.required_skills=d.study_category==='interview'?fd.getAll('required_skills'):[];
          d.require_experience=d.study_category==='interview'&&fd.has('require_experience');
          d.capacity=Number(d.capacity);
          d.min_level=d.study_category==='interview'?Number(d.min_level):0;
          if(!f.dataset.monstudy){
            d.recruitment_conditions=fd.getAll('recruitment_conditions').map(v=>v.trim()).filter(Boolean);
            d.tags=fd.getAll('tags');
            const pending=f.querySelector('#f-study-tag').value.trim().replace(/^#+/,'').trim();
            if(pending&&!d.tags.some(v=>v.toLocaleLowerCase()===pending.toLocaleLowerCase()))d.tags.push(pending);
            if(d.tags.length>5||d.tags.some(v=>v.length>20))throw new Error('bad_study_texts');
          }
          const r=f.dataset.monstudy&&!d.id?await createMonstudy({...d,monstudy_kind:f.dataset.monstudy}):await rpc('member','study-save-companion',d);
          if(!desk)after=()=>navigate('study',r.id);
          break;
        }
        case 'apply': case 'contact': await rpc('member',f.dataset.form==='apply'?'apply':'study-contact-consent',{
          id:current.id,message:(d.message||'').trim(),contact_consent:fd.has('contact_consent'),contact_owner:d.contact_owner,
          expected_starts_at:d.expected_starts_at,expected_closes_at:d.expected_closes_at
        });break;
        case 'report': await rpc('member','report',d);break;
        case 'scope': await rpc('member','asset-scope',d);break;
        case 'sample': case 'proof': {const proof=f.dataset.form==='proof',upload=new FormData();
          if(proof){
            if(!d.airline.trim()||(d.proofType==='other'&&!d.stage.trim()))throw new Error('check constraint');
            if(!me)me=(await rpc('member','proof-profile',{nickname:d.nickname.trim()})).item;
            after=()=>navigate('activity');
          }
          upload.set('action','upload');upload.set('kind',proof?'proof':d.kind);upload.set('title',proof?'면접 경험 인증 원본':d.title);upload.set('scope',proof?'private':d.scope);upload.set('file',fd.get('file'));const result=await file('upload',upload);if(proof) {try{await rpc('member','proof-submit',{airline:d.airline,year:Number(d.year),stage:d.proofType==='other'?d.stage:d.proofType,asset_id:result.id});}catch(err){await file('delete',{id:result.id}).catch(()=>{});throw err;}}break;}
      }
      const messages={'featured-pass':'대표 배지를 저장했어요.','round-edit':'모집글을 수정했어요.','round-close':'신규 신청을 마감했어요.','round-reopen':'모집을 다시 시작했어요.',profile:'프로필을 저장했어요.',post:d.id?'글을 수정했어요.':'글을 올렸어요.',guide:'참여자 안내를 저장했어요.','study-reopen':'모집을 다시 시작했어요.',study:f.dataset.minCapacity?'정원을 저장했어요. 다시 모집하기를 눌러 주세요.':d.id?'모집글을 수정했어요.':'스터디 모집을 시작했어요.',apply:current?.monthly?'신청 완료 · 마감 후 개강 여부를 알려드려요.':'지원을 보냈어요. 지원 결과는 내 활동에서 확인하세요.',report:'신고를 접수했어요.',scope:'샘플 공개 범위를 변경했어요.',sample:'샘플을 첨부했어요.',proof:'인증 신청을 보냈어요. 몬크 확인 후 결과를 알려드려요.','proof-reject':'인증을 반려했어요.',assessment:'실력검증 결과를 등록했어요.'};
      close();toast(messages[f.dataset.form]||'저장했어요.');
      if(desk)window.frameElement?.dispatchEvent(new Event('study-saved'));
      after();
    }catch(err){
      const constraints={studies_title_check:['title','스터디 이름을 4~100자로 입력해 주세요.'],studies_description_check:['description','모집 소개를 10~5000자로 입력해 주세요.'],studies_schedule_check:['schedule','모임 시간을 선택해 주세요.'],studies_location_check:['location','지역·장소를 100자 이하로 입력해 주세요.'],studies_check:['location','오프라인 모임의 지역·장소를 입력해 주세요.'],studies_capacity_check:['capacity','전체 인원은 모집자를 포함해 2~12명으로 선택해 주세요.'],studies_goals_check:['goals','목표 항공사·면접을 100자 이하로 입력해 주세요.'],studies_mode_check:['mode','온라인 또는 오프라인을 선택해 주세요.'],studies_min_level_check:['min_level','실력 레벨 조건을 다시 선택해 주세요.']};
      const problem=f.dataset.form==='study'?Object.entries(constraints).find(([key])=>String(err?.message||err).includes('"'+key+'"'))?.[1]:null;
      if(f.dataset.form==='apply'&&current?.monthly&&String(err?.message||err).includes('community:round_changed')){
        close();await render();toast(errorText(err));return;
      }
      if(problem)showStudyErrors(f,[problem]);error.textContent=problem?problem[1]:errorText(err);error.hidden=false;
    }finally{setPending(submit,false);}
  });
  document.addEventListener('keydown',e=>{
    if(e.target.id==='f-study-tag'&&e.key==='Enter'&&!e.isComposing){e.preventDefault();addStudyTag(e.target.value);}
    if(e.key!=='Escape')return;
    const menu=e.target.closest('.cm-activity-manage[open]');
    if(menu){menu.open=false;menu.querySelector('summary').focus();}
  });
  addEventListener('popstate',()=>{
    // 메뉴만 열고 닫은 경우에는 보고 있던 목록과 검색 조건을 유지한다.
    if(currentUrl===location.href)return;
    currentUrl=location.href;close();filters=readFilters();next=null;render();
  });
  // 입력 중인 글을 보존하고 복귀 시 버튼만 복원한다. 새로고침은 작성자 선택에 맡긴다.
  addEventListener('pageshow',async e=>{if(e.persisted){document.querySelectorAll('button[data-cm-pending]').forEach(b=>setPending(b,false));const prior=session?.user.id;session=await MONC.getSession();if(!session){operator=false;consent=false;me=null;close();render();}else{consent=await MONC.requireConsent();me=null;if(prior!==session.user.id){close();render();}else if(!dialog.open)render();}}});
  (async()=>{
    const initial=location.href;
    const view=desk?'study':route().view;
    const turn=sequence;
    try {
      // 공개 목록은 권한 검사와 함께 읽되 동의가 확인된 다음에만 그린다.
      const list=view==='board'||(view==='studies'&&filters.study_category!=='volunteer')
        ? rpc('read',view==='studies'?'studies':'posts',filters).catch(()=>null) : null;
      session=await MONC.getSession();
      const uid=session?.user.id;
      if(session){
        const [allowed,profile]=await Promise.all([MONC.requireConsent(),MONC.getMyProfile()]);
        if(!allowed || turn!==sequence)return;
        if((await MONC.getSession())?.user.id!==uid){location.reload();return;}
        consent=true;
        operator=profile?.role==='admin';
      }
      if(turn!==sequence || initial!==location.href)return;
      await render({checked:!!uid,uid,list});
      if(!desk&&initial===location.href&&new URL(initial).searchParams.get('apply')==='pass')await beginProof();
    }catch(err){app.innerHTML=`<main id="main" class="cm-main cm-error">${esc(errorText(err))}</main>`;}})();
})();
