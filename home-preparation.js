import { classReviewList, readClassReviews, excerpt } from './class-review-data.js';

const host = document.getElementById('homeReviews');
const status = document.getElementById('homeReviewStatus');
const retry = document.getElementById('homeReviewRetry');

function card(review) {
  const anchor = document.createElement('a');
  anchor.className = 'sample-review';
  anchor.href = classReviewList + '#review-' + encodeURIComponent(review.id);
  const words = document.createElement('span');
  words.className = 'words';
  const {text, emphasis} = excerpt(review);
  if (emphasis) {
    const at = text.indexOf(emphasis);
    const mark = document.createElement('strong');
    mark.textContent = emphasis;
    words.append(text.slice(0, at), mark, text.slice(at + emphasis.length));
  } else words.textContent = text;
  const foot = document.createElement('span');
  foot.className = 'sample-foot';
  const signed = document.createElement('span');
  signed.className = 'signed';
  signed.textContent = review.byline;
  const arrow = document.createElement('span');
  arrow.className = 'read-arrow';
  arrow.setAttribute('aria-hidden','true');
  arrow.textContent = '원문 보기';
  foot.append(signed, arrow);
  anchor.append(words, foot);
  return anchor;
}

async function load() {
  host.setAttribute('aria-busy', 'true');
  retry.hidden = true;
  try {
    const reviews = await readClassReviews(true);
    host.replaceChildren(...reviews.map(card));
    status.textContent = reviews.length ? '' : '아직 공개된 수업 후기가 없습니다.';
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
