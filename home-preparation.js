import { classReviewList, readClassReviews, excerpt } from './class-review-data.js';

const host = document.getElementById('homeReviews');
const status = document.getElementById('homeReviewStatus');
const retry = document.getElementById('homeReviewRetry');
const link = document.getElementById('homeReviewLink');
const preferred = '899048dd-cc28-4213-9331-01237e081d0c';

function card(review) {
  const figure = document.createElement('figure');
  const quotation = document.createElement('blockquote');
  const caption = document.createElement('figcaption');
  quotation.textContent = '“' + excerpt(review).text + '”';
  caption.textContent = '몬크 수강생';
  figure.append(quotation, caption);
  return figure;
}

async function load() {
  host.setAttribute('aria-busy', 'true');
  retry.hidden = true;
  try {
    const reviews = await readClassReviews(true);
    const review = reviews.find(item => item.id === preferred) || reviews[0];
    host.replaceChildren(...(review ? [card(review)] : []));
    link.href = review ? classReviewList + '#review-' + encodeURIComponent(review.id) : classReviewList;
    link.firstChild.textContent = review ? '원문 읽기 ' : '전체 보기 ';
    status.textContent = review ? '' : '아직 공개된 수업 후기가 없습니다.';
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
