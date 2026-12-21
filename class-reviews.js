import {classPracticeHeadings, readClassReviews, reviewHeading, excerpt} from './class-review-data.js?v=2';

const message = document.getElementById('classLoadMessage');
const retry = document.getElementById('classLoadRetry');
const topics = [
  {id:'all', label:'전체', headings:[]},
  {id:'start', label:'몬크를 선택한 이유', headings:['몬크를 선택한 이유', '신청 계기']},
  {id:'help', label:classPracticeHeadings[0], headings:classPracticeHeadings},
  {id:'memory', label:'기억에 남은 피드백', headings:['기억에 남은 피드백', '기억에 남는 것']}
];
let reviews = [];
const filters = document.getElementById('filters');
const list = document.getElementById('review-list');
const status = document.getElementById('status');
const reader = document.getElementById('reader');
const readerByline = document.getElementById('reader-byline');
const readingArea = document.getElementById('reader-text');
const closeButton = reader.querySelector('.close-reader');
const arrow = '<svg aria-hidden="true" viewBox="0 0 24 24"><path d="M4.5 12h14m-5.8-5.8 5.8 5.8-5.8 5.8"/></svg>';
const escapeText = value => value.replace(/[&<>"]/g, char => ({'&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;'}[char]));
let activeTopic = null;
let activeId = null;
let returnTo = null;
let scrollAt = 0;

function visibleReviews(topic) {
  return topic.headings.length ? reviews.filter(review => reviewHeading(review, topic.headings)) : reviews;
}

function paper(review, topic) {
  const preview = excerpt(review, reviewHeading(review, topic.headings));
  let body = escapeText(preview.text);
  if (preview.emphasis) {
    const words = escapeText(preview.emphasis);
    body = body.replace(words, '<strong>'+words+'</strong>');
  }
  const label = preview.label ? '<span class="byline">'+escapeText(preview.label)+'</span>' : '';
  return '<li><button class="paper" type="button" data-review="'+review.id+'" aria-haspopup="dialog" aria-controls="reader">'
    + '<span class="paper-text">'+label+'<span class="quote">'+body+'</span></span>'
    + '<span class="paper-footer"><span class="signature">'+escapeText(review.byline)+'</span>'
    + '<span class="open-arrow">'+arrow+'</span></span><span class="sr-status">원문 보기</span></button></li>';
}

for (const topic of topics) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'filter';
  button.dataset.topic = topic.id;
  button.setAttribute('aria-controls', 'review-list');
  button.textContent = topic.label;
  filters.append(button);
}

function renderTopic(topic) {
  activeTopic = topic;
  for (const button of filters.children) {
    button.setAttribute('aria-pressed', String(button.dataset.topic === topic.id));
  }
  const matches = visibleReviews(topic);
  list.innerHTML = matches.map(review => paper(review,topic)).join('');
  status.textContent = topic.label+' 후기 '+matches.length+'편';
  message.textContent = matches.length ? '' : '이 항목에 공개된 후기가 없습니다.';
}

function openReader(review, topic) {
  if (activeId === review.id && reader.open) return;
  if (!reader.open) scrollAt = window.scrollY;
  activeId = review.id;
  readerByline.textContent = review.byline;
  const fragment = document.createDocumentFragment();
  const heading = reviewHeading(review, topic.headings);
  let match = null;
  for (const part of review.parts) {
    const section = document.createElement('section');
    if (part.h) {
      const h = document.createElement('h3');
      h.textContent = part.h;
      section.append(h);
      if (!match && part.h === heading) match = h;
    }
    const p = document.createElement('p');
    p.textContent = part.text;
    section.append(p);
    fragment.append(section);
  }
  if (review.photo) {
    const photo = document.createElement('img'); photo.className = 'reader-photo'; photo.src = review.photo; photo.alt = '수강생이 첨부한 사진'; fragment.append(photo);
  }
  readingArea.replaceChildren(fragment);
  if (!reader.open) reader.showModal();
  document.documentElement.style.overflow = 'hidden';
  readingArea.scrollTop = 0;
  if (match) readingArea.scrollTop = readingArea.scrollTop + match.getBoundingClientRect().top - readingArea.getBoundingClientRect().top - 14;
  closeButton.focus({preventScroll:true});
  document.title = '수강생 원문 · MONC 수업 후기';
}

function fragmentFor(topicId, reviewId) {
  const segments = [];
  if (topicId !== 'all') segments.push('question-'+topicId);
  if (reviewId) segments.push('review-'+reviewId);
  return segments.join('/');
}

function syncLocation() {
  window.moncRefreshLoginLinks?.();
  const segments = location.hash.slice(1).split('/');
  const topic = topics.find(t => segments.includes('question-'+t.id)) || topics[0];
  if (!activeTopic || activeTopic.id !== topic.id) renderTopic(topic);
  const match = /^review-([0-9a-f-]+)$/i.exec(segments[segments.length-1]);
  const review = match ? reviews.find(row => row.id === match[1]) : null;
  if (review) {
    openReader(review,topic);
    return;
  }
  if (!reader.open) return;
  reader.close();
  document.documentElement.style.overflow = '';
  document.title = '몬크 후기 · MONC';
  const target = returnTo && returnTo.isConnected ? returnTo : list.querySelector('[data-review="'+activeId+'"]');
  if (target) target.focus({preventScroll:true});
  window.scrollTo(0,scrollAt);
  returnTo = null;
  activeId = null;
}

function dismiss() {
  if (history.state && history.state.moncReview) {
    history.back();
  } else {
    const url = new URL(location.href);
    url.hash = fragmentFor(activeTopic.id);
    history.replaceState(null,'',url);
    syncLocation();
  }
}

filters.addEventListener('click', event => {
  const button = event.target.closest('[data-topic]');
  if (!button || button.dataset.topic === activeTopic.id) return;
  const url = new URL(location.href);
  url.hash = fragmentFor(button.dataset.topic);
  history.pushState(null,'',url);
  syncLocation();
});
list.addEventListener('click', event => {
  const button = event.target.closest('[data-review]');
  if (!button) return;
  returnTo = button;
  const url = new URL(location.href);
  url.hash = fragmentFor(activeTopic.id,button.dataset.review);
  history.pushState({moncReview:true},'',url);
  syncLocation();
});
closeButton.addEventListener('click',dismiss);
reader.addEventListener('cancel', event => {event.preventDefault(); dismiss();});
reader.addEventListener('click',event => {
  if (event.target !== reader) return;
  const rect = reader.getBoundingClientRect();
  if (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom) dismiss();
});
window.addEventListener('popstate',syncLocation);
window.addEventListener('hashchange',syncLocation);
load();
window.addEventListener("pageshow", event => { if (event.persisted) load(); });
async function load() {
  retry.hidden = true;
  try {
    reviews = await readClassReviews();
    activeTopic = null;
    activeId = null;
    syncLocation();
  } catch {
    message.textContent = '후기를 불러오지 못했습니다.';
    retry.hidden = false;
  }
}
retry.addEventListener('click',load);
