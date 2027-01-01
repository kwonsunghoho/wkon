// 교육과정, 수업 현장, 공개 후기와 게시 중인 원더몬크 1기를 홈에 연결한다.
(() => {
  'use strict';
  const hero = document.getElementById('spotlight');
  if (!hero) return;
  if (document.documentElement.classList.contains('home-mine')) {
    hero.hidden = true;
    return;
  }
  const field = document.getElementById('moncField');
  const plan = document.getElementById('wonderCourse');
  const motion = matchMedia('(prefers-reduced-motion: reduce)');
  const all = [...hero.querySelectorAll('.spot-slide')];
  const dots = hero.querySelector('.spot-dots');
  const play = hero.querySelector('.spot-play');
  const status = hero.querySelector('.spot-announce');
  const story = hero.querySelector('.spot-stories');
  const note = story.querySelector('.spot-note');
  const board = document.getElementById('wonderOpenEntry');
  const wrap = (i, n) => (i % n + n) % n;
  let slides = all.slice(0, 3);
  let current = 0, paused = motion.matches, visible = true, timer, prepareTimer;
  let quotes = [], quoteIndex = -1;
  const manual = () => { paused = true; schedule(); };
  // 자동 전환 직전에는 다음 한 장만 준비한다. 주소와 기기별 배경은 CSS를 따른다.
  const nextPhoto = new Image();
  nextPhoto.fetchPriority = 'low';
  function prepareNext() {
    const next = slides[wrap(current + 1, slides.length)];
    const background = getComputedStyle(next, '::before').backgroundImage;
    const url = /^url\("([^"]+)"\)$/.exec(background);
    if (url) nextPhoto.src = url[1];
  }
  function schedule() {
    clearTimeout(timer);
    clearTimeout(prepareTimer);
    play.classList.toggle('stopped', paused);
    play.setAttribute('aria-label', '주요 소식 자동 넘김 ' + (paused ? '재생' : '일시정지'));
    if (visible && !document.hidden && !paused) {
      if (!navigator.connection?.saveData) prepareTimer = setTimeout(prepareNext, 4500);
      timer = setTimeout(() => show(current + 1), 7000);
    }
  }
  function changeQuote(step) {
    if (!quotes.length) return;
    quoteIndex = wrap(quoteIndex + step, quotes.length);
    const entry = quotes[quoteIndex];
    note.querySelector('p').textContent = entry.quote;
    note.querySelector('small').textContent = '몬크 수강생   ·   ' + (quoteIndex + 1) + ' / ' + quotes.length;
    if (!motion.matches) note.animate([{opacity:.42,translate:'8px 0'},{opacity:1,translate:'0 0'}],{duration:220});
  }
  function show(index, user = false) {
    const old = slides[current];
    current = wrap(index, slides.length);
    const active = slides[current];
    slides.forEach((slide, i) => {
      slide.hidden = i !== current;
      dots.children[i].setAttribute('aria-current', String(current === i));
    });
    hero.dataset.tone = active.classList[1];
    if (old !== active && !motion.matches)
      active.animate([{opacity:.7,transform:'translateX(14px)'},{opacity:1,transform:'translateX(0)'}], {duration:280,easing:'ease-out'});
    if (active === story && (old !== active || quoteIndex < 0)) changeQuote(1);
    const reviewNav = hero.querySelector('.spot-review-nav');
    reviewNav.hidden = active !== story || quotes.length < 2;
    if (user) {
      status.textContent = (current + 1) + ' / ' + slides.length + ' ' + active.dataset.title;
      paused = true;
    }
    schedule();
  }
  function addDot(slide, index) {
    const dot = document.createElement('button');
    dot.type = 'button';
    dot.setAttribute('aria-label', (index + 1) + '번째 소식, ' + slide.dataset.title);
    dot.onclick = () => show(index, true);
    dots.append(dot);
  }
  // 방향이 확실한 가로 동작만 넘긴다. 수직 스크롤과 확대는 브라우저에 맡긴다.
  function swipe(node, move) {
    let start, block = false;
    node.addEventListener('pointerdown', event => {
      block = false;
      start = event.isPrimary && event.button === 0 && !event.target.closest('button') ? event : null;
      if (start && event.pointerType === 'mouse' && event.target.closest('a'))
        event.target.closest('a').setPointerCapture(event.pointerId);
    });
    node.addEventListener('pointercancel', () => { start = null; });
    node.addEventListener('pointerup', event => {
      if (!start || event.pointerId !== start.pointerId) return;
      const dx = event.clientX - start.clientX, dy = event.clientY - start.clientY;
      start = null;
      if (Math.abs(dx) < 40 || Math.abs(dx) < 1.4 * Math.abs(dy)) return;
      block = true;
      move(dx < 0 ? 1 : -1);
    });
    node.addEventListener('click', event => {
      if (block && event.detail) { event.preventDefault(); event.stopImmediatePropagation(); }
      block = false;
    }, true);
    node.addEventListener('dragstart', event => event.preventDefault());
  }

  const reviewNav = document.createElement('div');
  reviewNav.className = 'field-buttons spot-review-nav';
  reviewNav.hidden = true;
  for (const step of [-1, 1]) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.setAttribute(step < 0 ? 'data-back' : 'data-forward', '');
    btn.setAttribute('aria-label', step < 0 ? '이전 수업 후기' : '다음 수업 후기');
    btn.onclick = () => { manual(); changeQuote(step); status.textContent = note.innerText; };
    reviewNav.append(btn);
  }
  hero.querySelector('.spot-ui').append(reviewNav);
  document.addEventListener('monc:home-quotes', event => {
    quotes = event.detail;
    quoteIndex = -1;
    if (slides[current] === story) show(current);
  });
  story.addEventListener('click', () => {
    if (quoteIndex >= 0) document.dispatchEvent(new CustomEvent('monc:read-quote',{detail:quoteIndex}));
  });
  hero.querySelector('.spot-prev').onclick = () => show(current - 1, true);
  hero.querySelector('.spot-next').onclick = () => show(current + 1, true);
  play.onclick = () => { paused = !paused; schedule(); };
  hero.addEventListener('focusin', e => { if (e.target !== play) manual(); });
  hero.addEventListener('keydown', e => {
    const to = {ArrowLeft:current - 1, ArrowRight:current + 1, Home:0, End:slides.length - 1}[e.key];
    if (to === undefined) return;
    e.preventDefault();
    show(to, true);
    dots.children[current].focus({preventScroll:true});
  });
  hero.querySelector('.spot-slides').addEventListener('pointerdown', manual);
  swipe(hero.querySelector('.spot-slides'), step => show(current + step, true));
  motion.addEventListener('change', event => { if (event.matches) manual(); });
  if ('IntersectionObserver' in window) {
    new IntersectionObserver(([entry]) => {
      visible = entry.intersectionRatio >= .18;
      schedule();
    }, {threshold:[0,.18]}).observe(hero);
  }
  slides.forEach(addDot);
  field.hidden = false;
  show(0);

  // 관리자에서 내린 배너가 상단이나 훈련 안내로 재등장하지 않게 한다.
  function setupProgram() {
    const original = [...board.querySelectorAll('.is-wonder .recruit-link,.banner-list-link')].find(a => {
      const link = new URL(a.href);
      return [location.origin, 'https://monc.ai.kr', 'https://www.monc.ai.kr'].includes(link.origin)
        && link.pathname.endsWith('/wonder.html') && link.searchParams.get('program') === 'wonder-1';
    });
    if (!original || board.hidden || !plan.hidden) return;
    plan.hidden = false;
    slides = all;
    addDot(slides[3], 3);
    dots.lastElementChild.setAttribute('aria-current', 'false');
    plan.querySelector('a').href = original.getAttribute('href');
    if (board.dataset.mode === 'single' && board.querySelector('.recruit-photo')?.getAttribute('src')?.startsWith('images/home-recruit-wonder.webp'))
      board.classList.add('spot-compact');
    window.moncHomeMeasured?.('banner',board);
    refreshDates();
  }
  let dateTimer;
  function refreshDates() {
    if (plan.hidden) return;
    clearTimeout(dateTimer);
    const now = Date.now();
    const start = Date.parse('2027-01-05T00:00:00+09:00'), after = Date.parse('2027-02-23T00:00:00+09:00');
    hero.querySelector('#spotDates').textContent = now < start ? '1월 5일, 곧 시작합니다!' :
      now < after ? '영상면접부터 최종 모의면접까지, 지금 훈련 중입니다.' : '6주 동안 이어진 면접 훈련 과정을 만나보세요.';
    if (now < after) dateTimer = setTimeout(refreshDates, Math.min(86400000, (now < start ? start : after) - now));
  }
  document.addEventListener('visibilitychange', () => { schedule(); refreshDates(); });
  window.addEventListener('monc:banner-ready', setupProgram, {once:true});
  setupProgram();

  const photos = [
    ["video-class","대한항공 영상면접 특강","면접 영상을 함께 보며 진행한 피드백","50% 31%"],
    ["crm-graduation","운항·객실승무원 CRM 수료","수료증을 받은 여덟 명의 수강생과 선생님","50% 50%"],
    ["pilot","운항승무원 기술면접","운항승무원 기술면접 수업 현장","50% 50%"],
    ["fair-2025","2025 항공산업 잡페어","항공산업 잡페어 포토월 앞에서","50% 61%"],
    ["ke-alumni","대한항공 합격자 간담회","강의실에서 듣는 합격 이야기","50% 50%"],
    ["crm-practice","CRM 특강","강의실에서 함께한 CRM 수업","50% 48%"],
    ["health","대한항공 신체검사·체력 테스트 특강","신체검사와 체력 테스트를 준비하는 시간","50% 39%"],
    ["ke-final","대한항공 하반기 최종면접 특강","최종면접 진출자들과 함께한 특강","50% 58%"],
    ["busan","부산 항공산업 잡페어","면접 상담 현장","50% 43%"],
    ["guest","플리에 명사 특강","다양한 사람을 대하는 법","50% 48%"],
    ["mock","실전 모의면접","모의면접을 마치고 받는 코칭","50% 51%"],
    ["guest-group","플리에 특강을 마치며","강연자와 수강생들의 단체 기념사진","50% 37%"],
    ["magok","마곡 항공산업 잡페어","영상면접 컨설팅","50% 50%"],
    ["crm-class","CRM 수료식","수료증을 받은 수강생들","50% 46%"],
    ["ke-class","대한항공 특강","강의실에서 만나는 오프라인 수업","50% 31%"],
    ["cheer","대한항공 최종면접 응원","한마음으로 손을 모은 수강생들","50% 58%"],
    ["tway","티웨이항공 최종면접","면접 답변을 함께 점검하는 시간","50% 52%"],
    ["basics","기초 답변 특강","면접 답변의 기초를 다지는 시간","50% 55%"],
    ["trinity-visit","트리니티항공 합격자 방문","합격 소식을 전하러 온 반가운 얼굴들","50% 58%"],
    ["jin","진에어 최종면접 특강","면접 실전 연습과 피드백","50% 50%"],
    ["ke-mid","대한항공 임원면접 특강","2026년 중반기 수업 현장","50% 40%"],
    ["premia","에어프레미아 최종면접 특강","강사와 함께하는 면접 준비","50% 50%"],
    ["trinity","트리니티항공 최종면접 특강","지원자들과 함께하는 모의면접","50% 34%"],
    ["voice-coaching","영상면접 보이스 특강","목소리와 전달력 코칭","50% 28%"],
    ["ke-spring","대한항공 임원면접 특강","2026년 상반기 수업 현장","50% 50%"],
    ["feedback","면접 답변 피드백","한 사람씩 답변을 점검하는 시간","50% 35%"]
  ];
  // 목록은 작은 파일을 쓰고, 확대할 때만 큰 사진을 요청한다.
  const cardPhotos = new Set([
    'video-class','crm-graduation','pilot','fair-2025','ke-alumni','crm-practice','health',
    'guest','mock','guest-group','ke-class','cheer','tway','trinity-visit','ke-mid',
    'trinity','voice-coaching','feedback'
  ]);
  const rail = field.querySelector('.field-rail');
  const viewer = field.querySelector('dialog');
  const frame = viewer.querySelector('img');
  let photoIndex = 0;
  function displayPhoto(i) {
    photoIndex = wrap(i, photos.length);
    const [id, title, desc] = photos[photoIndex];
    frame.src = 'images/home-scenes/' + id + '.webp';
    frame.alt = title + ' ' + desc;
    viewer.querySelector('strong').textContent = title;
    viewer.querySelector('.field-count').textContent = (photoIndex + 1) + ' / ' + photos.length;
  }
  photos.forEach(([id, title, desc, pos]) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.setAttribute('aria-haspopup', 'dialog');
    button.setAttribute('aria-label', title + ' ' + desc);
    const image = new Image();
    image.loading = 'lazy';
    image.fetchPriority = 'low';
    image.decoding = 'async';
    image.dataset.src = 'images/home-scenes/' + (cardPhotos.has(id) ? 'cards/' : '') + id + '.webp';
    image.style.objectPosition = pos;
    image.alt = '';
    const caption = document.createElement('span');
    caption.textContent = title;
    button.append(image, caption);
    rail.append(button);
  });
  function controls(parent, move) {
    parent.querySelector('[data-back]').onclick = () => move(-1);
    parent.querySelector('[data-forward]').onclick = () => move(1);
    parent.addEventListener('keydown', e => {
      if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
      e.preventDefault();
      e.stopPropagation();
      move(e.key === 'ArrowLeft' ? -1 : 1);
    });
  }
  const gallery = window.moncHomeFlow(field, rail);
  // 바로가기를 누르면 스크롤 도착을 기다리지 않는다. 첫 장만 바로 받고 나머지는 지연 로드한다.
  function prepareGallery() {
    const first = rail.querySelector('button:not([aria-hidden]) img');
    for (const image of rail.querySelectorAll('img[data-src]')) {
      if (image === first) image.loading = 'eager';
      image.src = image.dataset.src;
      delete image.dataset.src;
    }
  }
  hero.querySelector('.spot-life').addEventListener('click', prepareGallery, {once:true});
  window.moncHomeNear(rail.parentElement, prepareGallery);
  rail.addEventListener('click', event => {
    const card = event.target.closest('[data-flow-item]');
    if (!card) return;
    displayPhoto(Number(card.dataset.flowItem));
    gallery.hold(true);
    viewer.showModal();
  });
  viewer.addEventListener('close', () => gallery.hold(false));
  controls(viewer, step => displayPhoto(photoIndex + step));
  swipe(viewer.querySelector('.field-frame'), step => displayPhoto(photoIndex + step));
  viewer.querySelector('.field-close').onclick = () => viewer.close();
  viewer.addEventListener('click', e => { if (e.target === viewer) viewer.close(); });

  const modal = document.getElementById('projectLayer');
  hero.querySelector('.spot-wonder').addEventListener('click', event => {
    if (plan.hidden) return;
    event.preventDefault();
    manual();
    modal.showModal();
  });
  modal.addEventListener('click', event => {
    if (event.target !== modal) return;
    const rect = modal.getBoundingClientRect();
    if (event.clientX < rect.left || event.clientX > rect.right ||
        event.clientY < rect.top || event.clientY > rect.bottom) modal.close();
  });
  const pages = [...plan.querySelectorAll('.plan-pages > div')];
  let page = 0;
  function flip(step) {
    page = wrap(page + step, pages.length);
    pages.forEach((el, i) => el.hidden = i !== page);
    plan.querySelector('.field-count').textContent = (page + 1) + ' / ' + pages.length;
  }
  controls(plan, flip);
  swipe(plan.querySelector('.wonder-plan'), flip);
  flip(0);
})();
