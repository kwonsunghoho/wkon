import { classReviewList, readLatestClassReviews, excerpt } from './class-review-data.js?v=review-carousel-1';

const host = document.getElementById('homeReviews');
const status = document.getElementById('homeReviewStatus');
const retry = document.getElementById('homeReviewRetry');
const link = document.getElementById('homeReviewLink');
const SHOW_MS = 3000;
const EXCERPT_LENGTH = 62;
const dateFormat = new Intl.DateTimeFormat('ko-KR', {
  timeZone: 'Asia/Seoul',
  month: '2-digit',
  day: '2-digit'
});

function shortQuote(review) {
  const text = excerpt(review).text.replace(/\s+/g, ' ').trim();
  const characters = Array.from(text);
  if (characters.length <= EXCERPT_LENGTH) return text;
  const start = characters.slice(0, EXCERPT_LENGTH).join('');
  const gap = start.lastIndexOf(' ');
  return (gap >= 46 ? start.slice(0, gap) : start).trimEnd() + '…';
}

function card(review) {
  const figure = document.createElement('figure');
  const quotation = document.createElement('blockquote');
  const caption = document.createElement('figcaption');
  const byline = document.createElement('span');
  figure.setAttribute('role', 'group');
  figure.setAttribute('aria-roledescription', '슬라이드');

  quotation.textContent = '“' + shortQuote(review) + '”';
  byline.textContent = '몬크 수강생';
  caption.append(byline);

  if (review.createdAt && Number.isFinite(Date.parse(review.createdAt))) {
    const date = document.createElement('time');
    date.dateTime = review.createdAt;
    date.textContent = dateFormat.format(new Date(review.createdAt)).replace(/\s|\.$/g, '');
    caption.append(date);
  }

  figure.append(quotation, caption);
  return figure;
}

function pointLink(review) {
  link.href = review ? classReviewList + '#review-' + encodeURIComponent(review.id) : classReviewList;
  link.firstChild.textContent = review ? '원문 읽기 ' : '전체 보기 ';
}

function carousel(reviews) {
  const section = host.closest('#doors');
  const region = host.closest('.home-review-carousel');
  const controls = region.querySelector('.home-review-controls');
  const count = controls.querySelector('.home-review-count');
  const toggle = controls.querySelector('.home-review-play');
  const toggleLabel = toggle.querySelector('.home-review-play-label');
  const notice = region.querySelector('.home-review-announcement');
  const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
  const slides = reviews.map(card);
  let current = 0;
  let autoplay = !motion.matches && 'IntersectionObserver' in window;
  let visible = false;
  let hovered = false;
  let focused = false;
  let touch;
  let timer;

  function schedule() {
    window.clearTimeout(timer);
    if (!autoplay || !visible || hovered || focused || touch || document.hidden) return;
    timer = window.setTimeout(() => move(1, false), SHOW_MS);
  }

  function update(announce) {
    slides.forEach((slide, index) => {
      slide.toggleAttribute('inert', index !== current);
      slide.setAttribute('aria-label', (index + 1) + ' / ' + slides.length);
    });
    count.textContent = (current + 1) + ' / ' + slides.length;
    pointLink(reviews[current]);
    if (announce) notice.textContent = (current + 1) + '번째 후기, 전체 ' + slides.length + '개';
  }

  function move(step, announce) {
    current = (current + step + slides.length) % slides.length;
    update(announce);
    if (!motion.matches) slides[current].animate([{opacity:.45},{opacity:1}], {duration:180});
    schedule();
  }

  function syncPlayback() {
    toggle.classList.toggle('is-paused', !autoplay);
    toggleLabel.textContent = autoplay ? '일시정지' : '재생';
    toggle.setAttribute('aria-label', autoplay ? '후기 자동 넘김 일시정지' : '후기 자동 넘김 재생');
    schedule();
  }

  host.replaceChildren(...slides);
  controls.hidden = slides.length <= 1;
  update(false);
  if (slides.length <= 1) return;

  controls.querySelector('.home-review-prev').addEventListener('click', () => move(-1, true));
  controls.querySelector('.home-review-next').addEventListener('click', () => move(1, true));
  toggle.addEventListener('click', () => {
    autoplay = !autoplay;
    if (autoplay) {
      hovered = false;
      focused = false;
    }
    syncPlayback();
  });

  section.addEventListener('focusin', () => { focused = true; schedule(); });
  section.addEventListener('focusout', event => {
    focused = section.contains(event.relatedTarget);
    schedule();
  });
  section.addEventListener('pointerenter', event => {
    if (event.pointerType === 'mouse') { hovered = true; schedule(); }
  });
  section.addEventListener('pointerleave', () => { hovered = false; schedule(); });
  controls.addEventListener('keydown', event => {
    const step = event.key === 'ArrowLeft' ? -1 : event.key === 'ArrowRight' ? 1 : 0;
    if (!step) return;
    event.preventDefault();
    move(step, true);
  });

  host.addEventListener('pointerdown', event => {
    if (event.pointerType !== 'touch' || !event.isPrimary) return;
    touch = {id:event.pointerId, x:event.clientX, y:event.clientY};
    schedule();
  });
  host.addEventListener('pointerup', event => {
    if (event.pointerId !== touch?.id) return;
    const horizontal = event.clientX - touch.x;
    const vertical = event.clientY - touch.y;
    touch = null;
    if (Math.abs(horizontal) >= 36 && Math.abs(horizontal) > Math.abs(vertical) * 1.25) {
      move(horizontal < 0 ? 1 : -1, true);
    } else schedule();
  });
  host.addEventListener('pointercancel', event => {
    if (event.pointerId === touch?.id) { touch = null; schedule(); }
  });

  document.addEventListener('visibilitychange', schedule);
  motion.addEventListener('change', event => {
    if (event.matches) {
      slides.forEach(slide => slide.getAnimations().forEach(animation => animation.cancel()));
      autoplay = false;
      syncPlayback();
    }
  });
  if ('IntersectionObserver' in window) {
    new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting && entry.intersectionRatio >= .6;
      schedule();
    }, {threshold:[0,.6], rootMargin:'-90px 0px 0px 0px'}).observe(region);
  }
  syncPlayback();
}

async function load() {
  host.setAttribute('aria-busy', 'true');
  retry.hidden = true;
  status.textContent = '수업 후기를 불러오는 중입니다.';
  try {
    const reviews = await readLatestClassReviews(5);
    if (reviews.length) {
      carousel(reviews);
      status.textContent = '';
    } else {
      pointLink(null);
      status.textContent = '아직 공개된 수업 후기가 없습니다.';
    }
  } catch {
    pointLink(null);
    status.textContent = '후기를 불러오지 못했습니다.';
    retry.hidden = false;
  } finally {
    host.setAttribute('aria-busy', 'false');
  }
}

if (host) {
  retry.addEventListener('click', load);
  load();
}
