import { classReviewList, readLatestClassReviews, excerpt } from './class-review-data.js?v=review-carousel-1';

const host = document.getElementById('homeReviews');
const status = document.getElementById('homeReviewStatus');
const retry = document.getElementById('homeReviewRetry');
const EXCERPT_LENGTH = 62;
const dateFormat = new Intl.DateTimeFormat('ko-KR', {
  timeZone: 'Asia/Seoul',
  year: 'numeric',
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
  const a = document.createElement('a');
  a.href = classReviewList + '#review-' + encodeURIComponent(review.id);
  a.dataset.homeAction = 'home_shortcut';
  a.className = 'flow-review';
  const meta = document.createElement('span');
  meta.className = 'flow-byline';
  const byline = document.createElement('b');
  const label = (review.byline || '').replace(/ · 수강생$/, '').trim();
  byline.textContent = !label || label === '몬크 수강생' ? '몬크 수강생' : Array.from(label)[0] + '** · 수강생';
  meta.append(byline);
  if (review.createdAt && Number.isFinite(Date.parse(review.createdAt))) {
    const date = document.createElement('time');
    date.dateTime = review.createdAt;
    date.textContent = dateFormat.format(new Date(review.createdAt)).replace(/\s|\.$/g, '');
    meta.append(date);
  }
  const mark = document.createElement('span');
  mark.className = 'flow-quote';
  mark.setAttribute('aria-hidden', 'true');
  mark.textContent = '“';
  const text = document.createElement('blockquote');
  text.textContent = excerpt(review).text.trim();
  const more = document.createElement('span');
  more.className = 'flow-original';
  more.textContent = '원문 보기';
  a.append(mark, meta, text, more);
  return a;
}

function carousel(reviews) {
  host.replaceChildren(...reviews.map(card));
  const flow = window.moncHomeFlow(host.closest('#doors'), host);
  document.dispatchEvent(new CustomEvent('monc:home-quotes', {
    detail: reviews.map(review => ({quote:shortQuote(review)}))
  }));
  document.addEventListener('monc:read-quote', event => {
    if (reviews[event.detail]) flow.center(event.detail);
  });
}

async function load() {
  host.setAttribute('aria-busy', 'true');
  retry.hidden = true;
  status.textContent = '수업 후기를 불러오는 중입니다.';
  try {
    const reviews = await readLatestClassReviews(8);
    if (reviews.length) {
      carousel(reviews);
      status.textContent = '';
    } else {
      status.textContent = '아직 공개된 수업 후기가 없습니다.';
    }
  } catch {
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
