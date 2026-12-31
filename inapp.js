// 인앱에서는 목적지만 전달한다. 세션, 인증 결과, 개인 작성글은 주소에 싣지 않는다.
(() => {
  'use strict';
  const ua = navigator.userAgent || '';
  const kakao = /KAKAOTALK/i.test(ua);
  const android = /Android/i.test(ua);
  const apple = /iPhone|iPad|iPod/i.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const inApp = /Instagram|FBAN|FBAV|FB_IAB|FBIOS|KAKAOTALK|Line\/|NAVER\(inapp|NAVER |DaumApps|everytime|band|Snapchat|Twitter|TikTok/i.test(ua);
  const page = location.pathname.split('/').pop() || 'index.html';
  const url = new URL(location.href);
  const installed = matchMedia('(display-mode: standalone)');
  const firstVisit = page === 'index.html' && url.searchParams.get('install') === '1';
  const returning = ['paymentId','payresult','code','identityVerificationId','error','error_description'].some(k=>url.searchParams.has(k)) ||
    /access_token|refresh_token|error=/.test(url.hash);
  let installEvent, sheet, installedHere = false, prompting = false;
  window.MONC_INAPP = inApp;
  const how = apple ? '카카오톡 메뉴에서 외부 브라우저로 열거나 링크를 복사해 Safari에 붙여넣으세요.'
    : '앱 메뉴에서 다른 브라우저로 열거나 링크를 복사해 인터넷 앱에 붙여넣으세요.';
  const help = kakao ? how : '앱 메뉴에서 외부 브라우저로 열거나 링크를 복사해 브라우저에 붙여넣으세요.';
  const installedNow = () => installedHere || installed.matches || navigator.standalone === true;
  const special = /^(academy|academy-desk|challenge-mission|operations)\.html$/.test(page);

  function clean(input, nested = false) {
    const home = new URL('/index.html', location.origin);
    let src;
    try { src = new URL(input, location.href); } catch { return home; }
    if (src.origin !== location.origin || src.username || src.password ||
        !/^\/(?:[a-z0-9-]+\.html)?$/i.test(src.pathname)) return home;
    const dest = new URL(src.pathname, location.origin);
    for (const key of ['id','course','enrollment','lesson','at','p','day','c','slots','student','r','shelf','kind','tab','section','round','challenge','mission','week','task','app','due','wonder','date','type','category','post','view','mode','choose','verify','install']) {
      const val = src.searchParams.get(key);
      if (val && /^[a-zA-Z0-9가-힣_.,~-]{1,512}$/.test(val)) dest.searchParams.set(key, val);
    }
    if (!nested && /\/(login|onboarding)\.html$/.test(dest.pathname)) {
      const back = src.searchParams.get('returnTo') || window.MONCSignup?.destination;
      if (back && /^[\w-]+\.html([?#]|$)/.test(back) && !/^(login|onboarding)\./.test(back)) {
        const safe = clean(back, true);
        dest.searchParams.set('returnTo', safe.pathname.slice(1) + safe.search + safe.hash);
      }
    }
    if (/^#[\w-]{1,60}$/.test(src.hash)) dest.hash = src.hash;
    return dest;
  }
  function current() {
    if (page === 'apply.html' && window.moncLoginReturnTo) return window.moncLoginReturnTo();
    if (page === 'classroom-watch.html' && window.moncWatchReturn) return window.moncWatchReturn();
    if (page === 'lecture.html' && window.moncLectureReturn) return window.moncLectureReturn();
    return location.href;
  }
  function el(tag, cls, text) {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text) n.textContent = text;
    return n;
  }
  function btn(label, cls, action) {
    const b = el('button', cls, label);
    b.type = 'button';
    b.addEventListener('click', action);
    return b;
  }
  function close() { if (sheet?.open) sheet.close(); }
  function panel(title, detail) {
    close();
    const d = el('dialog','monc-access');
    d.setAttribute('aria-labelledby','monc-access-title');
    const body = el('div','ma-body');
    const head = el('div','ma-head');
    const icon = el('img');
    icon.src = '/images/MONC_Logo_Full_Package/assets/favicon/apple-touch-icon.png';
    icon.alt = ''; icon.width = icon.height = 42;
    const x = btn('×','ma-close',close);
    x.setAttribute('aria-label','안내 닫기');
    head.append(icon, x);
    const h = el('h2','',title);
    h.id = 'monc-access-title'; h.tabIndex = -1; h.autofocus = true;
    const desc = el('p','ma-desc',detail);
    body.append(head,h,desc);
    d.append(body);
    d.addEventListener('click', e => { if (e.target === d) close(); });
    d.addEventListener('close', () => { d.remove(); if (sheet === d) sheet = null; });
    document.body.append(d);
    sheet = d;
    return {body, desc, show: () => { d.showModal(); h.focus({preventScroll:true}); }};
  }
  function showExternal(input, reason = 'browse', launchNow = false) {
    const dest = clean(input || current());
    const install = reason === 'install';
    const pay = reason === 'pay';
    const canLaunch = android || (apple && kakao);
    const title = install ? '홈 화면에 몬크 추가' : pay ? '브라우저에서 결제해 주세요' :
      reason === 'file' ? '브라우저에서 자료 받기' : reason === 'watch' ? '브라우저에서 강의 듣기' :
      reason === 'login' ? '브라우저에서 로그인하기' : '브라우저에서 이어보기';
    const info = install ? '브라우저에서 열면 홈 화면에 추가하는 방법을 안내해 드려요.' :
      pay ? '결제는 아직 시작되지 않았어요. 브라우저에서 신청 내용을 확인한 뒤 결제해 주세요.' :
      reason === 'watch' ? '영상 재생과 전체 화면을 안정적으로 이용하려면 브라우저에서 열어 주세요.' :
      reason === 'file' ? '자료 저장이 제한될 수 있어요. 브라우저에서 같은 자료를 다시 열어 주세요.' :
      reason === 'login' ? '구글 로그인과 휴대폰 본인인증은 브라우저에서 진행해 주세요.' :
      '로그인과 파일 첨부는 브라우저에서 더 안정적으로 이용할 수 있어요.';
    const {body,show} = panel(title,info);
    const status = el('p','ma-status');
    status.setAttribute('role','status');
    const manual = el('input','ma-url');
    manual.readOnly = true; manual.hidden = true;
    manual.setAttribute('aria-label','복사할 몬크 링크');
    manual.value = dest.href;
    const copy = btn('링크 복사',canLaunch ? 'ma-secondary' : 'ma-primary',async () => {
      try {
        await navigator.clipboard.writeText(dest.href);
        status.textContent = '복사했어요. ' + (apple ? 'Safari' : '브라우저') + ' 주소창에 붙여넣으세요.';
      } catch {
        manual.hidden = false; manual.focus(); manual.select();
        status.textContent = '위 주소를 길게 눌러 복사해 주세요.';
      }
    });
    const drafts = [...document.querySelectorAll('textarea[data-keep], input[data-keep]')].some(t => t.value.trim());
    if (drafts) {
      window.dispatchEvent(new CustomEvent('monc:keep-drafts'));
      body.append(el('p','ma-tip','작성 중인 글은 이 창에만 남아요. 다른 브라우저에서도 필요하면 먼저 글을 복사해 주세요.'));
    }
    copy.hidden = canLaunch;
    const launch = btn('브라우저에서 열기','ma-primary',attempt);
    const dialog = body.closest('dialog');
    let timer;
    function stopWaiting() {
      clearTimeout(timer);
      document.removeEventListener('visibilitychange',left);
      window.removeEventListener('pagehide',left);
      launch.disabled = false;
      launch.textContent = '브라우저에서 열기';
    }
    function left(event) {
      if (event.type === 'pagehide' || document.hidden) {
        stopWaiting();
        copy.hidden = true; manual.hidden = true; status.textContent = '';
      }
    }
    function fallback() {
      stopWaiting();
      if (!dialog.open || document.hidden) return;
      copy.hidden = false;
      status.textContent = apple ? '열리지 않았다면 링크를 복사해 Safari 주소창에 붙여넣으세요.' :
        '열리지 않았다면 링크를 복사해 Chrome이나 삼성 인터넷에 붙여넣으세요.';
    }
    function attempt() {
      if (!canLaunch || launch.disabled) return;
      status.textContent = '';
      launch.disabled = true; launch.textContent = '브라우저 여는 중…';
      copy.hidden = true; manual.hidden = true;
      document.addEventListener('visibilitychange',left);
      window.addEventListener('pagehide',left);
      // 외부 실행 결과를 받는 API가 없어 카톡에 그대로 남았을 때만 대체 경로를 표시한다.
      timer = setTimeout(fallback,2500);
      const link = el('a');
      link.href = apple ? 'kakaotalk://web/openExternal?url=' + encodeURIComponent(dest.href) :
        'intent://' + dest.host + dest.pathname + dest.search + dest.hash +
        '#Intent;scheme=https;action=android.intent.action.VIEW;category=android.intent.category.BROWSABLE;end';
      link.hidden = true;
      body.append(link);
      try { link.click(); } catch { fallback(); } finally { link.remove(); }
    }
    dialog.addEventListener('close',stopWaiting,{once:true});
    if (canLaunch) body.append(launch);
    else body.append(el('p','ma-tip',help));
    body.append(copy,manual,status,btn(pay || reason === 'file' || install ? '나중에 하기' : '현재 창에서 계속 보기','ma-text',close));
    show();
    if (launchNow && !drafts) attempt();
    return true;
  }
  if (inApp) {
    window.MONC_INAPP_HOWTO = help;
    window.MONC_INAPP_OPEN = (target) => showExternal(target,'login');
    window.moncContinueOutside = showExternal;
  }

  function appleGuide() {
    const {body,show} = panel('홈 화면에 몬크 추가','Safari에서 아래 순서로 눌러 주세요.');
    const steps = el('ol','ma-apple');
    const items = [
      ['share','공유','공유 아이콘이 안 보이면 주소창의 페이지 메뉴에서 찾으세요.'],
      ['plus','홈 화면에 추가','공유 목록을 아래로 내려 선택하세요.'],
      ['check','추가','‘웹 앱으로 열기’가 보이면 켠 뒤 오른쪽 위의 ‘추가’를 누르세요.']
    ];
    items.forEach(([symbol,title,detail],i)=>{
      const row = el('li');
      const icon = el('span','ma-symbol ma-'+symbol);
      icon.setAttribute('aria-hidden','true');
      const label = el('div');
      label.append(el('strong','',(i+1)+'. '+title),el('p','',detail));
      row.append(icon,label);
      steps.append(row);
    });
    const more = el('details','ma-help');
    more.append(el('summary','','‘홈 화면에 추가’가 안 보여요'),el('p','','공유 목록 맨 아래의 ‘동작 편집’에서 ‘홈 화면에 추가’ 옆의 +를 누르세요.'));
    body.append(steps,more,btn('안내 닫고 Safari로 돌아가기','ma-primary',close));
    show();
  }
  function manualGuide() {
    const samsung = /SamsungBrowser/i.test(ua);
    const {body,show} = panel('홈 화면에 몬크 추가',samsung?'삼성 인터넷 메뉴에서 추가할 수 있어요.':'브라우저 메뉴에서 직접 추가할 수 있어요.');
    const steps = el('ol','ma-steps');
    const items = samsung ? ['아래쪽 ☰ 메뉴를 누르세요.','‘현재 페이지 추가’에서 ‘홈 화면’을 선택하세요.','‘추가’를 누르세요.'] :
      ['Chrome 오른쪽 위의 ⋮ 메뉴를 누르세요.','‘홈 화면에 추가’ 또는 ‘앱 설치’를 선택하세요.','‘추가’ 또는 ‘설치’를 누르세요.'];
    items.forEach(t=>steps.append(el('li','',t)));
    const direct = btn('설치창 열기','ma-primary ma-ready',()=>{close();showInstall();});
    direct.hidden = !installEvent;
    body.append(steps,direct,btn('닫기','ma-text',close));
    show();
  }
  async function showInstall() {
    if (installedNow() || prompting) return;
    if (inApp) return showExternal('/index.html?install=1','install',android);
    if (apple) return appleGuide();
    const event = installEvent;
    if (!event) return manualGuide();
    // 브라우저가 한 번만 허용하는 설치 요청은 사용자가 누른 시점에 바로 실행한다.
    installEvent = null;
    prompting = true;
    try {
      const result = await event.prompt();
      const choice = result ?? await event.userChoice;
      if (choice?.outcome === 'accepted') hideInstall();
    } catch {
      if (!installedNow()) manualGuide();
    } finally {
      prompting = false;
    }
  }
  function hideInstall() {
    installedHere = true;
    if (sheet?.querySelector('.ma-ready')) close();
    dismissSuggestion();
    document.querySelectorAll('[data-monc-install]').forEach(n => n.hidden = true);
  }
  const pauseKey = 'monc:home-shortcut:after';
  function dismissSuggestion() {
    document.querySelector('.ma-suggest')?.remove();
    try { localStorage.setItem(pauseKey,String(Date.now()+30*86400000)); } catch {}
  }
  function suggestInstall() {
    if (installedNow() || returning || !(apple || android)) return;
    const anchor = {'index.html':firstVisit?'#platformHome':'#wonderOpenEntry','mypage.html':'#content .v2-shortcuts','classroom.html':'#course-library'}[page];
    const target = anchor && document.querySelector(anchor);
    if (!target) return;
    try { if (!firstVisit && Number(localStorage.getItem(pauseKey)) > Date.now()) return; } catch {}
    const bar = el('aside','ma-suggest'+(page==='index.html'?' shell':''));
    bar.setAttribute('aria-label','홈 화면 바로가기');
    const add = btn('','ma-add',()=>{
      showInstall();
      dismissSuggestion();
    });
    const icon = el('img');
    icon.src = '/images/MONC_Logo_Full_Package/assets/favicon/apple-touch-icon.png';
    icon.alt = ''; icon.width = icon.height = 38;
    const label = el('span','ma-label');
    label.append(el('strong','','홈 화면에 몬크 추가'),el('span','','아이콘으로 바로 열어요.'));
    add.append(icon,label,el('span','ma-go','추가'));
    const dismiss = btn('×','ma-dismiss',dismissSuggestion);
    dismiss.setAttribute('aria-label','홈 화면 추가 제안 30일간 닫기');
    bar.append(add,dismiss);
    target.after(bar);
  }
  window.addEventListener('beforeinstallprompt', e => {
    if (apple || inApp || special || installedNow() || !document.querySelector('script[src^="nav.js"]') || !document.querySelector('link[rel=manifest]')) return;
    e.preventDefault(); installEvent = e;
    const direct = sheet?.querySelector('.ma-ready');
    if (direct) direct.hidden = false;
  });
  window.addEventListener('appinstalled',hideInstall);

  function mount() {
    const setup = () => {
      const menu = document.querySelector('#mobileMenu .mm-personal');
      if (!menu) return false;
      if (menu.parentNode.querySelector('.ma-tools')) return true;
      const tools = el('div','ma-tools');
      if (inApp) tools.append(btn('브라우저에서 열기','ma-out',() => showExternal(null,'browse',true)));
      const add = btn('홈 화면에 추가','ma-install',showInstall);
      add.dataset.moncInstall = '';
      add.hidden = installedNow() || special;
      tools.append(add);
      menu.after(tools);
      return true;
    };
    if (!setup() && document.querySelector('script[src^="nav.js"]')) {
      const obs = new MutationObserver(()=>{ if (setup()) obs.disconnect(); });
      obs.observe(document.body,{childList:true});
      window.addEventListener('load',()=>obs.disconnect(),{once:true});
    }
    const shortcut = document.querySelector('#logoutBtn');
    if (page === 'mypage.html' && shortcut && !installedNow()) {
      const add = btn('몬크 홈 화면에 추가','ma-install ma-profile',showInstall);
      add.dataset.moncInstall = ''; shortcut.before(add);
    }
    if (returning) return;
    if (firstVisit) {
      url.searchParams.delete('install');
      history.replaceState(history.state,'',url.href);
      // 외부 앱에서 넘어온 새 탭은 자동 설치할 수 없다. 첫 화면에 실행 버튼을 둔다.
      if (inApp) showExternal('/index.html?install=1','install');
      else if (android) suggestInstall();
      else showInstall();
      return;
    }
    suggestInstall();
    if (!inApp) return;
    const entry = {
      'login.html':'login','onboarding.html':'login','classroom-watch.html':'watch',
      'mypage.html':'browse','classroom.html':'watch','academy.html':'browse',
      'challenge-mission.html':'browse','submit.html':'browse','wonder-log.html':'browse',
      'wonder-training.html':'browse','course-feedback.html':'browse'
    }[page];
    if (!entry) return;
    const key = 'monc:browser-hint:' + entry;
    try {
      if (sessionStorage.getItem(key)) return;
      sessionStorage.setItem(key,'1');
    } catch {}
    if (!sheet?.open && !document.querySelector('dialog[open]')) showExternal(null,entry);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded',mount,{once:true});
  else mount();
})();
