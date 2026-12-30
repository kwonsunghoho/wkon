let Notebook, rpc, snapshot;
const $ = (id) => document.getElementById(id),
  all = (sel) => Array.from(document.querySelectorAll(sel));
const h = (s) =>
  String(s ?? '').replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
  );
const symbols = {
  book: '<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 6C9 4 5 4 2 5v14c3-1 7-1 10 1 3-2 7-2 10-1V5c-3-1-7-1-10 1Zm0 0v14"/></svg>',
  toc: '<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M9 6h12M9 12h12M9 18h12M3 6h1M3 12h1M3 18h1"/></svg>',
  history:
    '<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3 11a9 9 0 1 1 2 7M3 5v6h6M12 7v5l3 2"/></svg>',
  draft:
    '<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M6 3h9l4 4v14H5V3Zm8 0v5h5M9 12h6M9 16h4"/></svg>',
  note: '<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M5 4h14a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2h-8l-5 3v-3H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2ZM8 9h8M8 13h5"/></svg>',
  final:
    '<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 20l5-1L21 7l-4-4L5 15l-1 5ZM14 6l4 4M13 20h8"/></svg>',
  review:
    '<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M5 4h14v17l-7-4-7 4V4ZM9 9h6"/></svg>',
};
const current = new URL(location.href),

  root = $('app'),
  panel = $('panel');
let app = current.searchParams.get('app');
const addr = (id) => 'wonder-log.html?app=' + encodeURIComponent(id);
const stamp = (s) =>
  new Date(s).toLocaleString('ko-KR', {
    timeZone: 'Asia/Seoul',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
let n,
  info,
  roster,
  fields = new Map(),
  answers = new Map(),
  sections = [],
  here = '',
  timer,
  readOnly;
const btn = (action, label, extra = '') =>
  '<button type="button" data-action="' + action + '" ' + extra + '>' + label + '</button>';
const jump = (id, label) => btn('go', h(label), 'data-to="' + h(id) + '"');
function notice(s) {
  if (panel.open) {
    let message = panel.querySelector('[role="status"]');
    if (!message) {
      message = document.createElement('p');
      message.setAttribute('role', 'status');
      panel.querySelector('.body').prepend(message);
    }
    message.textContent = s;
    message.scrollIntoView({block:'nearest'});
    return;
  }
  $('notice').textContent = s;
  $('notice').hidden = false;
  clearTimeout(timer);
  timer = setTimeout(() => ($('notice').hidden = true), 4000);
}
function error(s) {
  root.inert=false;
  if (panel.open) panel.close();
  root.innerHTML =
    '<div class="empty"><h1>원더로그</h1><p>' +
    h(s) +
    '</p><a href="login.html?choose=1&amp;returnTo=' + encodeURIComponent(location.pathname.split('/').pop() + location.search) + '">다른 계정으로 로그인</a>' +
    '<a href="index.html?wonder=mine">내 원더몬크로</a></div>';
}
function modal(title, body) {
  panel.innerHTML =
    '<header><h2>' + h(title) + '</h2>' + btn('close', '닫기') + '</header><div class="body">' + body + '</div>';
  if (!panel.open) panel.showModal();
}
function field(key, label, hint = '여기에 작성하세요.', style = '') {
  fields.set(key, label);
  return (
    '<div class="field ' +
    style +
    '"><div class="label">' +
    (symbols[style] || '') +
    h(label) +
    '</div><div data-field="' +
    h(key) +
    '" data-label="' +
    h(label) +
    '" data-hint="' +
    h(hint) +
    '"></div></div>'
  );
}
function question(key, title) {
  answers.set(key + '.final', title);
  return (
    '<div class="question core" data-number="' +
    (key.includes('.extra') ? '+' : key.split('.q')[1].padStart(2, '0')) +
    '" id="' +
    key +
    '"><h3>' +
    h(title) +
    '</h3>' +
    (info.teacher ? editBtn('skip', '수업에서 제외', 'class="skipq" data-key="' + key + '"') : '') +
    '<div class="pair">' +
    field(key + '.draft', '사전 작성 답변', '수업 전에 내 답변을 적어 보세요.', 'draft') +
    field(key + '.note', '수업 피드백', '선생님이 짚어 주신 내용을 내 말로 적어 보세요.', 'note') +
    field(key + '.final', '수정한 답변', '선생님과 함께 다듬은 답변을 적어 보세요.', 'final') +
    (readOnly ? '' : btn('copy', '초안으로 수정 시작', 'data-key="' + key + '" class="copy"')) +
    '</div><div class="compare" data-base="' +
    key +
    '"></div></div>'
  );
}
// 서식 도구와 글꼴이 늦게 표시돼도 방금 선택하거나 편집한 문항을 우선한다.
let teacherAnchor = null;
function jumpTo(id) {
  const el = $(id) || $(id.split('.')[0]);
  if (!el) return;
  panel.close();
  if (info.teacher) teacherAnchor = el;
  here = el.id;
  el.scrollIntoView({ block: 'start' });
  locate();
}
function locate() {
  if (!n || n.closed || (panel.open && panel.querySelector('.wl-picker'))) return;
  const top = $('bar').getBoundingClientRect().bottom + 95;
  const active = (teacherAnchor?.isConnected && teacherAnchor) ||
    all('#book section[id],#book .question[id]')
      .filter((x) => x.getBoundingClientRect().top <= top)
      .at(-1) || document.querySelector('#book section');
  if (!active) return;
  here = active.id;
  const section = active.closest('section');
  const q = active.matches('.question') ? active.querySelector('h3')?.textContent : '';
  const label = section.dataset.label + (q ? ' · ' + q : '');
  if ($('where').textContent !== label) {
    $('where').textContent = label;
    try { localStorage.setItem('place:' + info.user + ':' + app, here); } catch { /* 위치 기억은 선택 기능 */ }
    all('#toc button').forEach((b) =>
      b.classList.toggle('on', b.dataset.to === section.id || b.dataset.to === here),
    );
    all('#toc .subjump').forEach(
      (box) => (box.hidden = !box.firstElementChild.dataset.to.startsWith(section.id + '.')),
    );
  }
}
function actions() {
  return (
    btn('toc', symbols.toc + '목차', 'class="mobile"') +
    (info.today ? jump(info.today, '오늘 수업') : '') +
    btn('review', symbols.review + '내 답변 모아보기') +
    btn('history', symbols.history + '변경 이력')
  );
}
function rosterView() {
  const rows = roster;
  root.innerHTML =
    '<div class="empty roster"><a href="index.html">← 홈</a><h1>담당 학생 원더로그</h1>' +
    [...new Set(rows.map((r) => r.group))]
      .map((group) => {
        const entries = rows.filter((r) => r.group === group);
        return (
          '<h2>' +
          h(entries[0].program + ' · ' + entries[0].class) +
          '</h2>' +
          entries
            .map((r) => '<a class="person" href="' + addr(r.app) + '">' + h(r.name) + '<span>열기 →</span></a>')
            .join('')
        );
      })
      .join('') +
    (rows.length ? '' : '<p>아직 배정된 학생이 없어요. 반 배정이 끝나면 여기에 학생 명단이 표시돼요.</p>') +
    '</div>';
}
function layout() {
  const b = info.book;
  const students = classmates();
  const nav = sections
    .map(
      (s) =>
        jump(s.id, s.label + '  ' + s.title) +
        s.items
          .filter((i) => i.type === 'answer')
          .map((i) => '<div class="subjump">' + jump(s.id + '.' + i.id, i.title) + '</div>')
          .join(''),
    )
    .join('');
  root.innerHTML =
    '<header id="bar"><div class="line"><a class="back" href="' +
    (info.teacher ? (b.pilot ? 'index.html?wonder=mine' : 'wonder-log.html') : 'wonder-training.html?app=' + app) +
    '" aria-label="뒤로">‹</a>' +
    '<h1><span class="mark">' +
    symbols.book +
    '</span>원더로그</h1>' +
    studentTools(b, students) +
    '<button id="save" aria-live="polite" data-action="retry">연결 중</button></div>' +
    '<div class="line sub"><span id="where"></span><span id="peers"></span></div><div class="tools">' +
    actions() +
    '</div></header>' +
    '<div class="sheet"><aside id="toc"><div class="brand">WONDER LOG</div><b>' +
    h(b.program_name) +
    '</b><nav>' +
    nav +
    '</nav></aside>' +
    '<article id="book"><div class="intro"><b>' +
    h(b.program_name) +
    '</b> · ' +
    h(b.student_name) +
    ' <span>' +
    new Date(info.opened).toLocaleDateString('ko-KR') +
    ' 시작</span> ' +
    btn('privacy', '누가 볼 수 있나요?') +
    '</div>' +
    sections
      .map(
        (s) =>
          '<section id="' +
          s.id +
          '" data-label="' +
          h(s.label) +
          '"><div class="eyebrow">' +
          h(s.label) +
          '</div><h2>' +
          h(s.title) +
          '</h2>' +
          (s.subtitle ? '<p class="subtitle">' + h(s.subtitle) + '</p>' : '') +
          (/^w[2-6]$/.test(s.id)
            ? read('w' + (Number(s.id[1]) - 1) + '.plan.f0', '지난번에 연습하기로 한 것')
            : '') +
          s.items.map((i) => itemHTML(s, i)).join('') +
          '</section>',
      )
      .join('') +
    '</article></div><div id="format" hidden>' +
    ['굵게', '형광펜', '목록', '실행 취소', '다시 실행']
      .map((l, i) => btn('format', l, 'data-index="' + i + '"'))
      .join('') +
    '</div>';
  $('bar').append($('format'));
  $('format').insertAdjacentHTML('beforeend', btn('done', '완료'));
  $('format').onmousedown = (e) => e.preventDefault();
  const resize = () => {
    if (!$('bar')) return;
    const y = Math.max(0, Math.round(document.querySelector('#navbar')?.getBoundingClientRect().bottom || 0));
    root.style.setProperty('--nav', y + 'px');
    root.style.setProperty('--offset', y + $('bar').offsetHeight + 18 + 'px');
  };
  const resizeObserver = new ResizeObserver(resize);
  resizeObserver.observe($('bar'));
  if ($('navbar')) resizeObserver.observe($('navbar'));
  window.addEventListener('load', resize, { once: true });
  // 모바일 키보드가 열린 동안에는 서식 도구만 남겨 본문 공간을 확보한다.
  const resizeKeyboard = () => {
    const view = window.visualViewport;
    root.classList.toggle('keyboard', !!view && view.height < innerHeight - 130 && view.scale === 1);
  };
  window.visualViewport?.addEventListener('resize', resizeKeyboard);
  resizeKeyboard();
  // 버튼을 누르는 도중에 서식 줄을 접으면 손을 떼기 전에 본문이 위로 움직여 클릭이 사라진다.
  const hideFormat = (e) => {
    if (e.target.closest('[data-field],#format')) return;
    if (e.type === 'focusin' && e.target.closest('button,a,input,select,summary')) return;
    if ($('format')) $('format').hidden = true;
  };
  document.addEventListener('focusin', hideFormat);
  document.addEventListener('click', hideFormat, true);
  refresh();
  let place;
  try { place = localStorage.getItem('place:' + info.user + ':' + app); } catch { /* 처음부터 열기 */ }
  const initial = location.hash.slice(1) || (current.searchParams.get('trial') === '1' && 'w2.q2') || place;
  if (info.teacher) {
    const followScroll = () => {
      if (!teacherAnchor || panel.open) return;
      teacherAnchor = null;
      requestAnimationFrame(locate);
    };
    document.addEventListener('wheel', followScroll, { passive: true });
    document.addEventListener('touchmove', followScroll, { passive: true });
    document.addEventListener('scrollend', () => {
      if (!teacherAnchor || teacherAnchor.contains(document.activeElement)) return;
      const rect = teacherAnchor.getBoundingClientRect();
      if (rect.bottom <= $('bar')?.getBoundingClientRect().bottom || rect.top >= innerHeight) followScroll();
    });
    document.addEventListener('keydown', e => {
      if (!e.target.isContentEditable && ['PageUp','PageDown','Home','End','ArrowUp','ArrowDown',' '].includes(e.key)) followScroll();
    });
    const trackField = e => {
      if (!e.target.closest('[data-field]')) return;
      const question = e.target.closest('.question[id],section[id]');
      if (teacherAnchor === question) return;
      teacherAnchor = question;
      locate();
    };
    document.addEventListener('focusin', trackField);
    document.addEventListener('input', trackField);
  }
  resize();
  if (initial) jumpTo(initial);
  else locate();
  if (initial && teacherAnchor) {
    const start = teacherAnchor;
    document.fonts.ready.then(() => {
      if (teacherAnchor === start && start.isConnected && !n.focused && !panel.open) {
        resize();
        start.scrollIntoView({ block: 'start' });
        locate();
      }
    });
  }
  document.addEventListener('scroll', () => requestAnimationFrame(locate), { passive: true });
}
function refresh() {
  extraRefresh();
  // 처음 열 때만 모든 입력칸을 한 번에 연결한다. 이후에는 선택 영역과 한글 조합을 유지한다.
  const book = $('book'), parent = book.parentNode;
  const initial = n.inputs.size === 0;
  if (initial) book.remove();
  try {
    for (const el of book.querySelectorAll('[data-field]')) n.mount(el);
  } finally {
    if (initial) parent.append(book);
  }
  for (const b of all('[data-action="copy"]')) {
    const key = b.dataset.key;
    const start = n.log.find((o) => o.field === key + '.final');
    b.textContent = start || n.value(key + '.final') ? '이어서 편집' : '초안으로 수정 시작';
    if (start?.kind === 'copy') {
      const box = $(key).querySelector('[data-base]');
      if (!box.dataset.ready) {
        box.dataset.ready = '1';
        const before = snapshot(n.log, key + '.draft', start.n - 1)
          .toString()
          .trimEnd();
        box.innerHTML = '<details><summary>수정 시작 당시 초안</summary><p>' + h(before) + '</p></details>';
      }
    }
  }
}
function classmates() {
  if (!info.teacher) return [];
  const currentRow = roster.find(r => r.app === app);
  return currentRow ? roster.filter(r => !r.mine && r.program === currentRow.program && r.trial === currentRow.trial) : [];
}
function studentTools(book, rows) {
  const name = h(book.student_name), group = h(book.class_name);
  if (rows.length < 2) return '<strong>' + name + ' · ' + group + '</strong>';
  const step = rows.filter(r => r.group === book.grp).length > 1;
  const arrow = (prev) => btn(prev?'previous':'next',
    '<svg width="17" height="17" viewBox="0 0 20 20" aria-hidden="true"><path d="' +
    (prev?'M13 4l-6 6 6 6':'M7 4l6 6-6 6') + '" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    'aria-label="' + (prev?'이전':'다음') + ' 학생" title="' + (prev?'이전':'다음') + ' 학생"');
  return '<div class="wl-switch" role="group" aria-label="학생 전환">' +
    (step ? arrow(true) : '') +
    btn('students','<span>' + group + '</span><b>' + name + '</b><svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true"><path d="M3 6l5 5 5-5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>',
      'aria-haspopup="dialog" aria-label="' + group + ' ' + name + ' · 학생 선택"') +
    (step ? arrow(false) : '') + '</div>';
}
function chooseStudent() {
  const rows = classmates();
  if (rows.length<2 || changing || n.closed) return;
  const groups = new Map(rows.map(r=>[r.group,r.class]));
  modal('학생 선택','<div class="wl-picker">' +
    (groups.size>1 ? '<div class="wl-groups" role="group" aria-label="반 선택">' +
      [...groups].map(([id,name])=>btn('chooseClass',h(name),'data-group="'+h(id)+'"')).join('') + '</div>' : '') +
    '<p aria-live="polite"></p><div class="wl-people"></div></div>');
  const picker = panel.querySelector('.wl-picker');
  const tabs = [...picker.querySelectorAll('[data-group]')];
  const draw = group => {
    const list = rows.filter(r=>r.group===group);
    tabs.forEach(t=>t.setAttribute('aria-pressed',String(t.dataset.group===group)));
    picker.querySelector('p').textContent=groups.get(group)+' · '+list.length+'명';
    picker.querySelector('.wl-people').innerHTML=list.map(r=>btn('student',
      (r.app===app?'<span aria-hidden="true">✓</span>':'') + h(r.name),
      'data-student="'+h(r.app)+'"'+(r.app===app?' aria-current="true"':''))).join('');
  };
  tabs.forEach(t=>t.onclick=()=>draw(t.dataset.group));
  draw(info.book.grp);
}
let changing=false;
async function switchStudent(target, direction=0) {
  if (changing || n.closed || !info.teacher) return;
  const rows=classmates();
  const list=rows.filter(r=>r.group===info.book.grp);
  const index=list.findIndex(r=>r.app===app);
  const next=direction ? list[(index+direction+list.length)%list.length] : rows.find(r=>r.app===target);
  if (!next || index<0) return;
  const position=here;
  if (panel.open) panel.close();
  if (next.app===app) return;
  if (!navigator.onLine) return notice('연결이 끊겨 이동하지 않았어요. 연결 후 다시 선택해 주세요.');
  changing=true;
  document.activeElement?.blur();
  root.inert=true;
  const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms));
  let navigating=false, timeout;
  try {
    // 한글 조합과 마지막 입력이 끝난 뒤, 전송 대기 중인 변경까지 서버가 확인해야 이동한다.
    await pause(60);
    const pending=()=>n.queue.length || n.atomic || n.composing;
    const special=n.atomic;
    if (pending()) n.schedule(0);
    if (pending()) notice('현재 학생 기록을 저장하고 있어요.');
    for(let i=0;i<60 && pending() && !n.closed;i++) await pause(80);
    if (n.closed || special?.conflict) return;
    if (pending()) return notice('저장되지 않아 이동하지 않았어요. 저장 상태를 누른 뒤 다시 시도해 주세요.');
    notice(next.name+' 학생의 원더로그를 여는 중입니다.');
    const fresh=await Promise.race([rpc('list',{}),new Promise((_,reject)=>{timeout=setTimeout(reject,6000);})]);
    if (n.closed) return;
    if (!fresh.some(r=>!r.mine && r.app===next.app && r.group===next.group && r.trial===next.trial)) {
      return notice('배정이나 권한이 변경됐어요. 명단을 다시 확인해 주세요.');
    }
    if (pending() || !navigator.onLine) return notice('연결과 저장 상태를 확인한 뒤 다시 시도해 주세요.');
    // 새 문서는 새 페이지에서 열고 기존 실시간 연결은 pagehide에서 정리한다.
    location.replace(addr(next.app)+'#'+position);
    navigating=true;
  } catch {
    notice('학생 명단을 확인하지 못해 이동하지 않았어요. 잠시 후 다시 시도해 주세요.');
  } finally {
    clearTimeout(timeout);
    changing=false;
    if (!navigating || n.closed) root.inert=false;
  }
}
const items = new Map();
const disabled = () => (readOnly ? 'disabled' : '');
const editBtn = (action, title, attrs = '') => (readOnly ? '' : btn(action, title, attrs));
function read(key, label, link) {
  return (
    '<div class="reading"><div class="label">' +
    h(label) +
    '</div><div data-read="' +
    key +
    '">' +
    h(n.value(key)) +
    '</div>' +
    (link ? jump(link, '원문 보기') : '') +
    '</div>'
  );
}
function block(key, item) {
  return item.labels.map((label, i) => field(key + '.f' + i, label)).join('');
}
function itemHTML(s, i) {
  const key = s.id + '.' + i.id;
  items.set(key, i);
  const hint = i.hint ? '<p class="hint">' + h(i.hint) + '</p>' : '';
  const title = i.title ? '<h3>' + h(i.title) + '</h3>' : '';
  let body = '';
  switch (i.type) {
    case 'answer':
      return question(key, i.title);
    case 'tip':
      return '<p class="hint">' + h(i.title) + '</p>';
    case 'jump':
      return jump(i.to, i.title + ' →');
    case 'first':
      body =
        read('w1.start.f0', '첫 수업에서 느낀 점') +
        read('w1.plan.f0', '첫 목표') +
        read('w1.review.f0', '스피치 피드백');
      break;
    case 'extra':
      return (
        '<div id="' +
        key +
        '"></div>' +
        (info.teacher ? editBtn('ask', '＋ 질문 추가', 'data-key="' + key + '"') : '')
      );
    case 'past':
      body = '<div id="attempts"></div>' + editBtn('past', '＋ 지원 이력 추가');
      break;
    case 'video':
      body =
        editBtn('reuse', '지원 이력 불러오기') +
        block(key, i) +
        '<div id="videoRef"></div>' +
        editBtn('media', '제출 영상 선택') +
        '<video id="play" hidden playsinline preload="none"></video>';
      break;
    case 'check':
      body =
        i.labels
          .map(
            (l, x) =>
              '<label class="check"><input type="checkbox" ' +
              disabled() +
              ' data-check="' +
              key +
              '.c' +
              x +
              '"><span>' +
              h(l) +
              '</span></label>',
          )
          .join('') + field(key + '.memo', '보완할 점');
      break;
    case 'topic':
      body = '<p id="topic"></p>' + (info.teacher ? editBtn('topic', '반 주제 정하기') : '');
      break;
    case 'choice':
      body = companyButtons() + '<div id="why"></div>';
      break;
    case 'lcc':
      body = companyButtons() + '<div id="companies"></div>';
      break;
    case 'air':
      answers.set(key + '.f0', '대한항공 · ' + i.title);
      body = block(key, i) + jump('o5.airlines', '5회 비교로 이동');
      break;
    default:
      body = block(key, i);
      if (key === 'o3.research') answers.set(key + '.f2', i.labels[2]);
  }
  return '<div class="question" id="' + key + '">' + title + hint + body + '</div>';
}
function companyButtons() {
  return (
    '<div class="company"><strong data-company></strong>' +
    editBtn('name', '회사명 입력') +
    editBtn('other', '다른 회사로 변경') +
    '</div>'
  );
}
const activeCompany = () => n.value('choice') || 'initial';
const companyTitle = (id) => n.value('company.' + id) || '희망 LCC';
const companyIDs = () => [
  'initial',
  ...Array.from(n.docs.keys())
    .filter((k) => /^company\.[a-f0-9-]{36}$/.test(k) && n.value(k))
    .map((k) => k.slice(8)),
];
function attempts() {
  return [
    'first',
    ...Array.from(n.docs.keys())
      .filter((k) => /^attempt\.[a-f0-9-]{36}$/.test(k) && n.value(k))
      .map((k) => k.slice(8)),
  ];
}
function mountCompany(id) {
  const group = 'o5.' + id;
  const i = items.get('o5.airlines');
  const company = () => companyTitle(id);
  const label = '<strong data-name="' + id + '">' + h(company()) + '</strong>';
  $('why').insertAdjacentHTML(
    'beforeend',
    '<div id="' + group + '.why">' + label + field(group + '.why.f0', '선택 이유') + '</div>',
  );
  answers.set(group + '.f3', () => company() + ' · 지원동기');
  const questions = i.questions
    .map((q, x) => {
      const origin = 'o3.q' + (x + 1),
        key = group + '.q' + (x + 1);
      answers.set(key + '.f0', () => company() + ' · ' + q.title);
      return (
        '<div class="question" id="' +
        key +
        '"><h3>' +
        h(q.title) +
        '</h3>' +
        (q.hint ? '<p class="hint">' + h(q.hint) + '</p>' : '') +
        '<div class="twins">' +
        read(origin + '.f0', '대한항공', origin) +
        '<div>' +
        label +
        field(key + '.f0', 'LCC 답변') +
        '</div></div></div>'
      );
    })
    .join('');
  $('companies').insertAdjacentHTML(
    'beforeend',
    '<div class="airline" id="' +
      group +
      '">' +
      label +
      '<div data-past-reason hidden>' + read(group + '.why.f0', '선택 이유') + '</div>' +
      block(group, i) +
      questions +
      field(group + '.compare', '두 답변을 비교하며', i.compare) +
      '</div>',
  );
}
function extraRefresh() {
  if (!$('book')) return;
  for (const [key, i] of items) {
    if (i.type === 'extra') {
      let count = 0;
      for (const num of [1, 2]) {
        const id = key + num,
          title = n.value('staff.' + id);
        if (!title) continue;
        count++;
        if (!$(id)) $(key).insertAdjacentHTML('beforeend', question(id, title));
        $(id).querySelector('h3').textContent = title;
      }
      const add = document.querySelector('button[data-key="' + key + '"]');
      if (add) add.hidden = count >= 2;
    }
  }
  for (const key of answers.keys()) {
    if (!key.endsWith('.final')) continue;
    const id = key.slice(0, -6),
      skip = !!n.value('staff.skip.' + id),
      box = $(id);
    box.classList.toggle('excluded', skip);
    const action = box.querySelector('[data-action="skip"]');
    if (action) action.textContent = skip ? '제외 해제' : '수업에서 제외';
  }
  for (const input of all('[data-check]')) input.checked = !!n.value(input.dataset.check);
  if ($('topic')) $('topic').textContent = info.topic || '';
  if ($('attempts')) {
    for (const id of attempts()) {
      const k = 'pre.past.' + id;
      if (!$(k))
        $('attempts').insertAdjacentHTML(
          'beforeend',
          '<div class="attempt" id="' + k + '">' + block(k, items.get('pre.past')) + '</div>',
        );
    }
    const video = n.value('videoRef'),
      media = info.videos.find((v) => v.id === video);
    if ($('videoRef').dataset.id !== video) {
      $('videoRef').dataset.id = video;
      const player = $('play');
      player.hidden = true;
      if (player.hasAttribute('src')) {
        player.onerror = null;
        player.pause();
        player.removeAttribute('src');
        player.load();
      }
      $('videoRef').innerHTML = media
        ? btn('play', h(media.title + ' · ' + stamp(media.at)) + ' 재생')
        : video
          ? '보관 기간이나 재생 권한을 확인해 주세요.'
          : '';
    }
  }
  if ($('companies')) {
    const active = activeCompany(),
      ids = companyIDs();
    for (const code of ids) {
      const id = 'o5.' + code;
      if (!$(id)) mountCompany(code);
      for (const el of all('[data-name="' + code + '"]')) el.textContent = companyTitle(code);
      $(id).classList.toggle('past', active !== code);
      $(id).querySelector('[data-past-reason]').hidden = code === active;
      $(id + '.why').hidden = code !== active;
    }
    for (const el of all('[data-company]')) el.textContent = companyTitle(active);
    for (const el of all('[data-action="name"]'))
      el.textContent = n.value('company.' + active) ? '이름 정정' : '회사명 입력';
    for (const el of all('[data-action="other"]')) el.hidden = !n.value('company.' + active);
    const chosen = $('o5.' + active);
    if (chosen && chosen !== $('companies').firstElementChild) $('companies').prepend(chosen);
  }
  for (const el of all('[data-read]'))
    if (el.textContent !== n.value(el.dataset.read)) el.textContent = n.value(el.dataset.read);
}
function askText(label, initial, apply, other = '') {
  modal(
    label,
    '<form id="entry"><input required maxlength="120" aria-label="' +
      h(label) +
      '" value="' +
      h(initial) +
      '"><button class="primary">적용</button></form>' +
      other,
  );
  $('entry').onsubmit = async (e) => {
    e.preventDefault();
    const v = e.target.elements[0].value.trim();
    if (!v) return notice(label + ' 항목에 내용을 입력해 주세요.');
    const submit = e.target.querySelector('button');
    if (submit.disabled) return;
    submit.disabled = true;
    try {
      await apply(v);
      if (!submit.isConnected || !panel.open) return;
      panel.close();
      refresh();
    } catch {
      if (submit.isConnected && panel.open) notice('연결을 확인한 뒤 다시 시도해 주세요.');
    } finally {
      submit.disabled = false;
    }
  };
}
document.addEventListener('change', (e) => {
  if (e.target.dataset.check && !readOnly) n.set(e.target.dataset.check, e.target.checked ? '1' : '');
});
async function custom(action, b) {
  const { key, id } = b.dataset;
  if (action === 'play') {
    const video = n.value('videoRef'), player = $('play');
    if (b.disabled) return;
    b.disabled = true;
    try {
      const res = await MONC.sb.functions.invoke('academy-media', {
        body: { action: 'read', params: { id: video } },
      });
      if (!b.isConnected || n.closed || video !== n.value('videoRef')) return;
      if (res.error || !res.data?.url) return notice('보관 기간과 재생 권한을 확인해 주세요.');
      player.controls = true;
      player.src = res.data.url;
      player.hidden = false;
      player.onerror = () => notice('영상을 불러오지 못했어요. 재생 버튼을 다시 눌러 주세요.');
      try {
        await player.play();
      } catch (err) {
        if (err.name === 'NotAllowedError') notice('영상 안의 재생 버튼을 눌러 주세요.');
        else if (err.name !== 'AbortError' && !player.error && player.isConnected) player.onerror?.();
      }
    } finally {
      b.disabled = false;
    }
    return;
  }
  if (readOnly) return;
  switch (action) {
    case 'past':
      n.set('attempt.' + crypto.randomUUID(), 'yes');
      break;
    case 'reuse':
      modal(
        '지원 이력 선택',
        attempts()
          .map((x, i) => {
            const title = [1, 0, 2].map(j => n.value('pre.past.' + x + '.f' + j)).filter(Boolean).join(' · ');
            return btn('use', h(title || '지원 이력 ' + (i + 1)), 'data-id="' + x + '"');
          })
          .join(''),
      );
      return;
    case 'use': {
      let copied = 0;
      for (let i = 0; i < 3; i++) {
        const target = 'pre.video.f' + i,
          value = n.value('pre.past.' + id + '.f' + i);
        if (value && !n.value(target)) {
          n.inputs.get(target).q.insertText(0, value, 'user');
          copied++;
        }
      }
      panel.close();
      notice(copied ? '빈칸 ' + copied + '개에 지원 이력을 불러왔어요.' : '빈칸에 불러올 지원 이력이 없어요.');
      break;
    }
    case 'media':
      modal(
        '제출 영상 선택',
        info.videos
          .map((v) => btn('useVideo', h(v.title + ' · ' + stamp(v.at)), 'data-id="' + v.id + '"'))
          .join('') || '<p>이 수업에 제출한 영상 중 현재 볼 수 있는 영상이 없어요. 기존 영상 링크를 직접 적거나 비워 두고 계속 작성할 수 있어요.</p>',
      );
      return;
    case 'useVideo':
      n.set('videoRef', id);
      panel.close();
      break;
    case 'ask':
      if (info.teacher)
        askText('추가 질문', '', (v) => n.set('staff.' + key + (n.value('staff.' + key + 1) ? 2 : 1), v));
      return;
    case 'skip':
      if (info.teacher) n.set('staff.skip.' + key, n.value('staff.skip.' + key) ? '' : '1');
      break;
    case 'topic':
      if (info.teacher)
        askText('반 공통 주제', info.topic || '', async (title) => {
          await rpc('topic', { app, title });
          info.topic = title;
        });
      return;
    case 'name': {
      const active = 'company.' + activeCompany();
      askText('희망 LCC 이름', n.value(active), (v) => n.set(active, v));
      return;
    }
    case 'other':
      askText(
        '다른 회사로 변경',
        '',
        (v) => {
          const existing = companyIDs().find((x) => companyTitle(x) === v);
          const code = existing || crypto.randomUUID();
          if (!existing) n.set('company.' + code, v);
          n.set('choice', code);
        },
        companyIDs()
          .map((x) => btn('pickCompany', h(companyTitle(x)), 'data-id="' + x + '"'))
          .join(''),
      );
      return;
    case 'pickCompany':
      n.set('choice', id);
      panel.close();
      break;
  }
  refresh();
}
function showHistory(key) {
  const written = new Set(n.log.filter(o => fields.has(o.field)).map(o => o.field));
  if (!written.size) return modal('변경 이력', '<p>아직 저장된 작성 이력이 없어요.</p>');
  const picked = [key, n.focused].find(k => written.has(k)) ||
    [...n.log].reverse().find(o => written.has(o.field)).field;
  const changes = n.log.filter((o) => o.field === picked).reverse();

  const labels = (k) => {
    const parts = k.split('.');
    const title = $(parts.slice(0, -1).join('.'))?.querySelector('h3')?.textContent;
    const prefix = parts[0] === 'o5' && companyIDs().includes(parts[1]) ? companyTitle(parts[1]) :
      k.startsWith('pre.past.') ? '지원 이력 ' + (attempts().indexOf(parts[2]) + 1) : '';
    return [prefix, title || (!prefix && parts[0].toUpperCase()), fields.get(k)].filter(Boolean).join(' · ');
  };
  modal(
    '변경 이력',
    '<select id="pick" aria-label="기록 선택">' +
      Array.from(fields.keys())
        .filter((k) => written.has(k))
        .map(
          (k) =>
            '<option value="' + h(k) + '" ' + (k === picked ? 'selected' : '') + '>' + h(labels(k)) + '</option>',
        )
        .join('') +
      '</select>' +
      changes
        .map((o) =>
          btn(
            'preview',
            h(o.author) + ' · ' + stamp(o.at) + ' <span>비교 →</span>',
            'class="history" data-rev="' + o.n + '"',
          ),
        )
        .join('') +
      (!changes.length ? '<p>이 항목에 아직 저장된 변경이 없어요.</p>' : ''),
  );
  $('pick').onchange = () => showHistory($('pick').value);
}
function compare(rev) {
  const change = n.log.find((r) => r.n === rev),
    key = change?.field;
  if (!fields.has(key)) return showHistory();
  const at = (i) => snapshot(n.log, key, i).toString().trimEnd();
  modal(
    '이 버전 확인',
    '<p>' +
      h(fields.get(key)) +
      ' · ' +
      h(change.author) +
      ' · ' +
      stamp(change.at) +
      '</p><h3>변경 전</h3><div class="quote">' +
      h(at(rev - 1)) +
      '</div><h3>변경 후</h3><div class="quote">' +
      h(at(rev)) +
      '</div><h3>현재</h3><div class="quote">' +
      h(n.value(key)) +
      '</div>' +
      btn('backlog', '이력으로', 'data-key="' + key + '"') +
      (!readOnly && (!key.startsWith('staff.') || info.teacher)
        ? btn('restore', '변경 후 내용 복원', 'data-rev="' + rev + '" data-base="' + n.rev + '" class="primary"')
        : ''),
  );
}
document.addEventListener('click', async (e) => {
  const b = e.target.closest('[data-action]');
  if (!b || !n) return;
  const { action, key, to, rev, base, index } = b.dataset;
  try {
    switch (action) {
      case 'done':
        document.activeElement?.blur();
        $('format').hidden = true;
        break;
      case 'close':
        panel.close();
        break;
      case 'go': {
        const source = b.closest('.question')?.id;
        if (to === 'o5.airlines' && source?.startsWith('o3.q')) {
          const destination = b.dataset.returnTo;
          delete b.dataset.returnTo;
          jumpTo(destination && $(destination) ? destination : 'o5.' + activeCompany() + '.' + source.split('.')[1]);
        } else {
          const back = $(to)?.querySelector('[data-to="o5.airlines"]');
          if (back && b.closest('.airline') && source) back.dataset.returnTo = source;
          else if (back) delete back.dataset.returnTo;
          jumpTo(to);
        }
        break;
      }
      case 'toc':
        modal(
          '수업 목차',
          sections
            .map(
              (s) =>
                jump(s.id, s.label + ' · ' + s.title) +
                s.items
                  .filter((i) => i.type === 'answer')
                  .map((i) => jump(s.id + '.' + i.id, i.title))
                  .join(''),
            )
            .join(''),
        );
        break;
      case 'review': {
        const items = Array.from(answers).filter(([k]) => n.value(k) && !n.value('staff.skip.' + k.slice(0, -6)));
        modal(
          '내 답변 모아보기',
          items
            .map(
              ([k, label]) =>
                '<div class="review">' +
                jump(k.split('.').slice(0, -1).join('.'), typeof label === 'function' ? label() : label) +
                '<p data-read="' +
                k +
                '">' +
                h(n.value(k)) +
                '</p></div>',
            )
            .join('') || '<p>수업에서 다듬은 답변을 여기에 모아 드려요.</p>',
        );
        break;
      }
      case 'history':
        showHistory();
        break;
      case 'backlog':
        showHistory(key);
        break;
      case 'preview':
        compare(+rev);
        break;
      case 'restore': {
        const op = n.log.find((o) => o.n === +rev);
        if (readOnly || !fields.has(op?.field)) return;
        if (+base !== n.rev) {
          compare(+rev);
          return notice('내용이 달라졌어요. 다시 확인해 주세요.');
        }
        if (
          confirm(
            (n.remote.length ? '다른 편집자가 접속해 있습니다. ' : '') +
              '이 항목만 복원할까요? 지금 내용도 이력에 남습니다.',
          )
        ) {
          if (n.replace(op.field, snapshot(n.log, op.field, +rev).toDelta(), 'restore', +base)) panel.close();
        }
        break;
      }
      case 'privacy':
        modal(
          '누가 볼 수 있나요?',
          '<p>학생 본인' +
            (info.teachers.length ? '과 담당 선생님 ' + h(info.teachers.join(', ')) : '') +
            '만 볼 수 있어요.</p><p>반 피드와 주간 미션에 공유되지 않아요.</p>',
        );
        break;
      case 'copy': {
        const f = key + '.final',
          q = n.inputs.get(f).q;
        if (n.log.some((o) => o.field === f) || n.value(f)) q.focus();
        else if (!n.value(key + '.draft')) notice('먼저 초안을 쓰거나 수정한 답변에 바로 입력하세요.');
        else n.replace(f, n.field(key + '.draft').toDelta(), 'copy');
        break;
      }
      case 'retry':
        n.schedule(0);
        break;
      case 'students':
        chooseStudent();
        break;
      case 'student':
        await switchStudent(b.dataset.student);
        break;
      case 'previous':
      case 'next':
        await switchStudent(null, action==='next'?1:-1);
        break;
      case 'format': {
        const { q, undo } = n.inputs.get(n.focused);
        q.focus();
        if (+index >= 3) {
          +index === 3 ? undo.undo() : undo.redo();
          break;
        }
        const tag = ['bold', 'background', 'list'][index];
        q.format(tag, q.getFormat()[tag] ? false : [true, '#fff2a4', 'bullet'][index], 'user');
        break;
      }
      default:
        await custom(action, b);
    }
  } catch (err) {
    console.warn(err.message);
    notice('연결과 저장 상태를 확인하고 다시 시도해 주세요.');
  }
});
async function permissions() {
  const call = async (act, p = {}) => {
    const { data, error } = await MONC.sb.rpc('wonder_log', { act, p });
    if (error) throw error;
    return data;
  };
  let groups;
  try {
    groups = await call('staff');
  } catch (e) {
    return error(e.code === '42501' ? '몬크 오너 계정에서 권한을 관리할 수 있어요.' : '권한 정보를 불러오지 못했어요. 다시 열어 주세요.');
  }
  if (!groups?.length) return error('등록된 수업반이 없습니다.');
  root.innerHTML = '<section id="staff" class="roster empty"><a href="wonder-desk.html">← 원더몬크 관리</a>' +
    '<p class="cohort">원더몬크 1기</p><h1>선생님 권한 관리</h1>' +
    '<p>허용한 선생님은 선택한 반의 모든 학생 기록을 보고 함께 수정할 수 있어요.</p>' +
    '<label>수업반<select id="group">' + groups.map(g => '<option value="' + h(g.id) + '">' + h(g.name) + '</option>').join('') + '</select></label>' +
    '<div id="people"></div><form id="invite"><label>선생님 추가<input name="mail" type="email" required autocomplete="off" maxlength="254" placeholder="몬크에 가입한 이메일"></label>' +
    '<button class="primary">회원 확인</button></form><p id="result" role="status"></p></section>';
  const select = $('group'), form = $('invite'), result = $('result');
  const selected = () => groups.find(g => g.id === select.value);
  function render() {
    const g = selected();
    $('people').innerHTML = '<h2>담당 선생님 ' + g.people.filter(x => x.active).length + '명 · 수강생 ' + g.count + '명</h2>' +
      g.people.map(x => '<div class="staff-row"><div><strong>' + h(x.name || '회원') + '</strong><small>' +
        (x.slot ? '소재 담당 ' + x.slot : '원더로그 전용') + (x.active ? '' : ' · 접근 불가') +
        '</small></div><button data-person="' + h(x.id) + '">' + (x.allowed ? '권한 회수' : '다시 허용') + '</button></div>').join('') +
      '<p class="explain">소재 담당 선생님은 자동으로 연결돼요. 여기서 권한을 바꿔도 소재 아카이브에는 영향이 없어요.</p>';
  }
  async function change(person, allow, g) {
    if (!confirm(g.name + ' 원더로그에서 ' + person.name + ' 선생님의 열람·편집 권한을 ' + (allow ? '허용할까요?' : '회수할까요?'))) return;
    let changed = false;
    try {
      await call('set_teacher', { group:g.id, person:person.id, allow });
      changed = true;
      groups = await call('staff');
      if (!groups?.some(row => row.id === g.id)) throw Error('group');
      render();
    } catch (e) {
      if (!changed && e.code === '22023') throw e;
      // 응답이 끊겼을 때 이전 명단으로 같은 변경을 다시 보내지 않는다.
      stale = true;
      $('people').replaceChildren();
      form.hidden = true;
      result.textContent = changed ? '권한은 변경됐지만 최신 명단을 불러오지 못했어요. ' : '권한 변경 결과를 확인할 수 없어요. ';
      const retry = document.createElement('button');
      retry.textContent = '명단 다시 불러오기';
      retry.onclick = () => location.reload();
      result.append(retry);
      return;
    }
    form.reset();
    result.textContent = g.name + ' · ' + person.name + (allow ? ' 선생님에게 권한을 부여했어요.' : ' 선생님의 권한을 회수했어요.');
  }
  let busy = false, stale = false;
  async function run(fn) {
    if (busy || stale) return;
    busy = select.disabled = true;
    form.inert = $('people').inert = true;
    result.textContent = '';
    try { await fn(); }
    catch (e) { result.textContent = e.code === '22023' ? '이 계정은 담당 선생님으로 추가할 수 없어요.' : '권한을 다시 확인해 주세요. 새로고침하면 최신 명단을 볼 수 있어요.'; }
    finally {
      busy = false;
      form.inert = $('people').inert = select.disabled = stale;
    }
  }
  select.onchange = () => {form.reset(); result.textContent = '';render();};
  $('people').onclick = e => {
    const g = selected();
    const person = g.people.find(x => x.id === e.target.dataset.person);
    if (person) run(() => change(person, !person.allowed, g));
  };
  form.onsubmit = e => {
    e.preventDefault();
    run(async () => {
      const g = selected();
      const person = await call('find_teacher', {group:g.id, email:form.elements.mail.value.trim()});
      if (!person) { result.textContent = '가입 이메일과 일치하는 회원 한 명을 확인할 수 없어요.'; return; }
      if (g.people.some(x => x.id === person.id && x.active)) { result.textContent = '이미 권한이 있는 선생님이에요.'; return; }
      await change(person, true, g);
    });
  };
  render();
}
async function init() {
  const progress = $('progress');
  progress.textContent = '로그인 확인 중 · 2/5';
  if (!(await MONC.requireSession())) return;
  progress.textContent = '수강 권한 확인 중 · 3/5';
  if (!(await MONC.requireConsent())) return;
  if (current.searchParams.get('manage') === '1') return permissions();
  const result = await MONC.sb.rpc('wonder_log', {act: 'list', p: {}});
  if (result.error) throw result.error;
  const trial = current.searchParams.get('trial') === '1';
  roster = result.data.filter(r => app ? r.trial === result.data.find(x => x.app === app)?.trial : r.trial === trial);
  if (!app && !trial && !roster.length) {
    const access = await MONC.sb.rpc('wonder_log', {act: 'teacher_home', p: {}});
    if (!access.error && access.data === true) return rosterView();
  }
  if (!roster.length) return error('반 배정을 마친 수강생과 권한이 있는 선생님만 열 수 있어요.');
  if (!app && roster.length === 1 && (roster[0].mine || trial)) app = roster[0].app;
  if (!app) return rosterView();
  if (!roster.some((r) => r.app === app)) return error('열 수 있는 기록이 없습니다.');
  progress.textContent = '편집기 준비 중 · 4/5';
  ({Notebook, rpc, snapshot} = await import('./wonder-log-sync.js?v=1230speed'));
  progress.textContent = '수업 기록 불러오는 중 · 5/5';
  n = new Notebook(app, {
    status: (s) => {
      $('save').textContent = s;
      $('save').classList.toggle('warn', /끊김|실패/.test(s));
    },
    peers: (peers) => {
      $('peers').textContent = [...new Set(peers.map((x) => x.name))].join(' · ');
    },
    deny: () => error('열람 권한이 변경되었어요. 다시 열어 주세요.'),
    notice,
    render: (data) => {
      if (data.changes.length) refresh();
      else if ($('topic')) $('topic').textContent = data.topic || '';
    },
    input: (key) => {
      for (const box of all('[data-read]')) if (box.dataset.read === key) box.textContent = n.value(key);
    },
    focus: (key) => {
      if (!readOnly) $('format').hidden = false;
    },
  });
  info = await n.open();
  readOnly = !info.book.editable;
  sections = info.schema.sections;
  layout();
  n.start();
}
init().catch((e) => {
  console.error(e);
  if ($('recovery')) {
    $('progress').textContent += '에서 연결이 중단됐어요.';
    $('recovery').hidden = false;
  } else error('원더로그를 열지 못했습니다. 연결과 수강 상태를 확인해 주세요.');
});
