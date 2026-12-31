import { isWonderCourse } from './wonder-common.js';

const dates = new Intl.DateTimeFormat('ko-KR', {
  timeZone:'Asia/Seoul', month:'2-digit', day:'2-digit', weekday:'short',
  hour:'2-digit', minute:'2-digit', hourCycle:'h23'
});

function dateLabel(iso, deadline = false) {
  if (!iso || !Number.isFinite(Date.parse(iso))) return '';
  const p = Object.fromEntries(dates.formatToParts(new Date(iso)).map(t => [t.type,t.value]));
  return deadline ? Number(p.day) + '일(' + p.weekday + ') ' + p.hour + ':' + p.minute + ' 마감' : p.month + '.' + p.day;
}

function element(tag, cls, text) {
  const node = document.createElement(tag);
  node.className = cls;
  if (text) node.textContent = text;
  return node;
}
function control(cls, label, text) {
  const button = element('button', cls, text);
  button.type = 'button';
  button.setAttribute('aria-label', label);
  return button;
}

// 관리자가 등록한 일반 링크에서도 몬크 기수 주소를 알아본다.
function describe(item, programs) {
  const url = new URL(item.href, location.href);
  const internal = url.origin === location.origin || ['monc.ai.kr', 'www.monc.ai.kr'].includes(url.hostname);
  const slug = item.program || (internal && url.pathname === '/wonder.html' ? url.searchParams.get('program') : '');
  const group = slug && programs.find(g => g.slug === slug && g.phase !== 'draft');
  const wonder = group ? isWonderCourse(group) : slug === 'wonder-1';
  const ready = group && group.phase === 'open' && !group.open && Date.parse(group.starts_at) > Date.now();
  const state = !group || group.open ? '' : ready ? '모집 예정' : '모집 마감';
  const title = item.title + (group?.open && !item.title.endsWith('모집') ? ' 모집' : '');
  return {item, group, wonder, state, title};
}

function poster(img, entry, eager) {
  img.loading = eager ? 'eager' : 'lazy';
  img.fetchPriority = eager ? 'high' : 'low';
  img.referrerPolicy = 'no-referrer';
  img.addEventListener('error', () => {
    img.src = entry.wonder ? 'images/home-recruit-wonder.webp?v=engine-1' : 'images/home-handwriting.webp';
  }, {once:true});
  img.src = entry.item.poster;
}

function createCard(entry, i, single) {
  const {item, group, wonder, state, title} = entry;
  const card = document.getElementById('homeProgramCard').content.firstElementChild.cloneNode(true);
  const get = selector => card.querySelector(selector);
  card.id = 'home-banner-' + i;
  const heading = get('.recruit-title');
  heading.id = 'campaignTitle' + (i || '');
  card.setAttribute('aria-labelledby', heading.id);
  heading.textContent = title;
  card.classList.toggle('is-wonder', wonder);
  const badge = get('.recruit-state');
  badge.textContent = state;
  badge.hidden = !state;
  const description = get('.selection-type');
  description.textContent = item.description || (wonder
    ? (group?.open ? '객실승무원 면접 훈련팀 선발' : '지원 현황 · 과제 제출 · 출석 · 피드백') : '');
  description.hidden = !description.textContent;
  const period = group?.open && [dateLabel(group.starts_at), dateLabel(group.closes_at)].filter(Boolean).join(' – ');
  get('.dates-copy').hidden = !period;
  if (period) {
    get('.dates-value').textContent = period;
    get('.dates-deadline').textContent = dateLabel(group.closes_at, true);
  }

  const visual = get('.recruit-visual');
  const guide = get('.recruit-link');
  const mine = get('.wonder-home-mine');
  const label = item.label || (group?.open ? '모집 안내 보기' : group || wonder ? '프로그램 안내' : '자세히 보기');
  visual.href = guide.href = item.href;
  visual.setAttribute('aria-label', title + ' ' + label);
  guide.querySelector('span').textContent = label;
  mine.hidden = !wonder;
  if (!group?.open && wonder) {
    guide.classList.remove('admission');
    mine.classList.add('admission');
    guide.before(mine);
  }
  const original = item.poster.split('?')[0] === 'images/home-recruit-wonder.webp';
  const singleDefault = original && single;
  if (original && group?.policy?.project) {
    const project = get('.project-name');
    project.hidden = false;
    project.textContent = group.policy.project;
    if (project.textContent === '신인감독 김몬크') {
      const mark = new Image(510,284);
      if (singleDefault) mark.loading = 'lazy';
      mark.alt = project.textContent;
      mark.addEventListener('error', () => { project.textContent = mark.alt; });
      mark.src = 'images/home-wonder-title.webp';
      project.replaceChildren(mark);
    }
  }
  const photo = get('.recruit-photo');
  if (!original && !item.poster.startsWith('images/')) photo.classList.add('banner-artwork');
  poster(photo,entry,i === 0 && !singleDefault);
  return card;
}

function listLinks(entries) {
  const list = element('ul','banner-links');
  for (const [i,entry] of entries.entries()) {
    if (!i) continue;
    const row = element('li','banner-list-row');
    const link = element('a','banner-list-link');
    link.dataset.bannerTo = String(i);
    link.href = entry.item.href;
    const image = element('img','');
    image.alt = '';
    poster(image,entry,false);
    const arrow = element('i','arrow');
    arrow.setAttribute('aria-hidden','true');
    link.append(image,element('strong','',entry.title),arrow);
    row.append(link);
    if (entry.wonder) {
      const mine = element('a','banner-mine-link','내 원더몬크');
      mine.href = 'index.html?wonder=mine';
      row.append(mine);
    }
    list.append(row);
  }
  return list;
}

export function mountBanners(root, config, programs, response) {
  const entries = config.items.filter(item => item.visible).map(item => describe(item,programs));
  root.hidden = true;
  root.replaceChildren();
  if (!entries.length) return;
  const mode = entries.length === 1 ? 'single' : config.mode;
  root.dataset.mode = mode;
  const stage = element('div','banner-stage');
  const cards = (mode === 'list' ? entries.slice(0,1) : entries)
    .map((entry, i) => createCard(entry, i, mode === 'single' && !response));
  stage.append(...cards);
  root.append(stage);
  const mine = entries.findIndex(entry => entry.wonder);
  if (response && mine >= 0) {
    if (cards[mine]) {
      response.classList.remove('shell');
      cards[mine].querySelector('.recruit-copy').append(response);
    } else {
      response.classList.remove('shell');
      root.append(response);
    }
  }
  if (mode === 'list') root.append(listLinks(entries));
  root.hidden = false;
  if (cards.length < 2) return;

  const motion = matchMedia('(prefers-reduced-motion: reduce)');
  let current = response && mine >= 0 ? mine : 0;
  const controls = element('div','banner-controls');
  const live = element('span','accessible-text');
  live.setAttribute('aria-live','polite');
  const count = element('span','banner-count');
  const tabs = [];
  const next = control('banner-arrow banner-forward','다음 배너');
  const prev = control('banner-arrow banner-back','이전 배너');
  next.dataset.bannerNext = '';
  prev.dataset.bannerPrev = '';
  const pause = control('banner-pause','배너 자동 전환 일시정지');
  pause.dataset.bannerPause = '';
  const preview = control('banner-preview','다음 배너');
  const picture = element('img','');
  picture.alt = '';
  picture.referrerPolicy = 'no-referrer';
  preview.append(picture,element('span','banner-preview-label','다음'));
  const progress = element('span','banner-progress');
  const nextName = element('span','banner-upcoming');
  let paused = mode !== 'auto' || motion.matches || Boolean(response);
  let timer;
  let onscreen = false;
  let hover = false;

  function schedule() {
    clearTimeout(timer);
    if (mode !== 'auto') return;
    pause.setAttribute('aria-label', paused ? '배너 자동 전환 재생' : '배너 자동 전환 일시정지');
    pause.classList.toggle('is-paused',paused);
    if (!paused && !hover && onscreen && !document.hidden)
      timer = setTimeout(() => show(current+1,false), 6000);
  }
  function show(index, manual = true) {
    const before = current;
    current = (index + cards.length) % cards.length;
    if (manual) paused = true;
    // 포커스가 숨은 배너 안에 남지 않게 한다.
    if (current !== before && cards[before].contains(document.activeElement)) {
      (tabs[current] || next).focus({preventScroll:true});
    }
    cards.forEach((card,i) => {
      card.inert = i !== current;
      card.setAttribute('aria-hidden', String(i !== current));
    });
    if (!motion.matches && current !== before) {
      const direction = index > before ? 1 : -1;
      const start = {opacity:0.25,transform:'translateX(' + (mode === 'auto' ? 0 : 12 * direction) + 'px)'};
      cards[current].animate([start,{opacity:1,transform:'translateX(0)'}], {duration:260,easing:'ease-out'});
    }
    const upcoming = entries[(current+1) % cards.length];
    if (mode === 'tabs') {
      tabs.forEach((b,i)=>{
        b.setAttribute('aria-selected',String(i===current));
        b.tabIndex = i===current ? 0 : -1;
      });
      const active = tabs[current];
      if (controls.scrollWidth > controls.clientWidth) {
        controls.scrollLeft = active.offsetLeft - (controls.clientWidth-active.offsetWidth)/2;
      }
    } else {
      count.textContent = (current+1) + ' / ' + cards.length;
      if (mode === 'peek') {
        picture.src = upcoming.item.poster;
        preview.setAttribute('aria-label',upcoming.title+' 배너 보기');
        progress.style.setProperty('--progress',((current+1)/cards.length*100)+'%');
      } else {
        nextName.textContent = upcoming.item.title;
      }
    }
    if (manual && mode !== 'tabs') live.textContent = count.textContent + ' ' + entries[current].title;
    schedule();
  }

  if (mode === 'tabs') {
    controls.setAttribute('role','tablist');
    controls.setAttribute('aria-label','프로그램 선택');
    entries.forEach(({item},i)=>{
      const tab = control('banner-tab',item.title,item.title);
      tab.id = 'home-banner-tab-' + i;
      tab.dataset.bannerTo = String(i);
      tab.setAttribute('role','tab');
      tab.setAttribute('aria-controls',cards[i].id);
      cards[i].setAttribute('role','tabpanel');
      cards[i].setAttribute('aria-labelledby',tab.id);
      tab.onclick = () => show(i);
      tab.onkeydown = event => {
        const dest = {ArrowRight:i+1,ArrowLeft:i-1,Home:0,End:cards.length-1}[event.key];
        if (dest === undefined) return;
        event.preventDefault();
        show(dest);
        tabs[current].focus({preventScroll:true});
      };
      tabs.push(tab);
      controls.append(tab);
    });
    root.prepend(controls);
  } else {
    prev.onclick = () => show(current-1);
    next.onclick = () => show(current+1);
    if (mode === 'peek') {
      preview.onclick = next.onclick;
      picture.onerror = () => { picture.hidden = true; };
      picture.onload = () => { picture.hidden = false; };
      root.append(preview);
      controls.append(count, progress, prev, next);
    } else {
      const cue = element('span','banner-next-caption','다음');
      cue.append(nextName);
      controls.append(cue, count, pause, prev, next);
      pause.onclick = () => { paused = !paused; schedule(); };
      root.addEventListener('focusin',event=>{
        if (event.target !== pause) { paused=true; schedule(); }
      });
      root.addEventListener('mouseenter',()=>{hover=true; schedule();});
      root.addEventListener('mouseleave',()=>{hover=false; schedule();});
      motion.addEventListener('change',()=>{ if(motion.matches){ paused=true; schedule(); } });
      document.addEventListener('visibilitychange',schedule);
      new IntersectionObserver(([entry])=>{onscreen=entry.intersectionRatio >= 0.2; schedule();},{threshold:0.2}).observe(root);
    }
    root.setAttribute('aria-roledescription','캐러셀');
    root.append(controls,live);
  }
  let start = null;
  stage.addEventListener('touchstart',e=>{
    start = e.touches.length === 1 ? e.touches[0] : null;
    if (mode === 'auto') { paused=true; schedule(); }
  },{passive:true});
  stage.addEventListener('touchcancel',()=>{start=null;});
  stage.addEventListener('touchend',e=>{
    if (!start) return;
    const x = e.changedTouches[0].clientX-start.clientX;
    const y = e.changedTouches[0].clientY-start.clientY;
    start=null;
    if (Math.abs(x) >= 38 && Math.abs(x) > 1.5*Math.abs(y)) {
      if (e.cancelable) e.preventDefault();
      show(current+(x < 0 ? 1 : -1));
    }
  }, {passive:false});
  show(current,false);
}
