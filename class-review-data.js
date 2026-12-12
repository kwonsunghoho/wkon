const featured = [
  {id:'cc534037-2b99-441a-8be3-ec51abdb01ed', from:'새암선생님께서 알려주신', emphasis:'스포츠 아나운서 따라하는 방법', to:'늘었어요.'},
  {id:'899048dd-cc28-4213-9331-01237e081d0c', from:'한 명 한 명', emphasis:'이름과 특징을 다 기억해 주시고', to:'처음 받아봤습니다.'},
  {id:'6f733cb2-0e49-4a7f-8b2d-4055da4e6903', from:'발성을 쓰면서도', emphasis:'어떻게 하면 부드럽게 낼 수 있을지', to:'있었던 것 같아요.'}
];
const sentences = typeof Intl.Segmenter === 'function' ? new Intl.Segmenter('ko', {granularity:'sentence'}) : null;
const fields = 'id,quote,image_path,reviewer_name,created_at';
export const classReviewList = 'reviews-list.html?kind=ke20';
export const classPracticeHeadings = ['수업에서 해 본 연습', '가장 도움이 된 점'];

export function reviewHeading(review, headings) {
  return headings.find(heading => review.parts.some(part => part.h === heading));
}

function query() {
  return window.MONC.sb.from('reviews').select(fields).eq('visible', true).eq('kind', 'ke20')
    .order('created_at', {ascending:false}).order('id', {ascending:false});
}

function normalize(rows) {
  return rows.map(row => ({
    id: row.id,
    createdAt: row.created_at,
    quote: row.quote || '',
    parts: window.moncReview.parse(row.quote || '').filter(part => part.text.trim()),
    byline: row.reviewer_name?.trim() ? row.reviewer_name.trim() + ' · 수강생' : '몬크 수강생',
    photo: row.image_path ? window.MONC.sb.storage.from('reviews').getPublicUrl(row.image_path).data.publicUrl : ''
  })).filter(row => row.parts.length || row.photo);
}

export async function readClassReviews(home = false) {
  if (home) {
    const preferred = featured.slice(0, 2).map(item => item.id);
    const {data, error} = await query().in('id', preferred);
    if (error) throw error;
    const pinned = normalize(data).sort((a,b) => preferred.indexOf(a.id) - preferred.indexOf(b.id));
    if (pinned.length === 2) return pinned;
    const recent = await query().limit(12);
    if (recent.error) throw recent.error;
    return pinned.concat(normalize(recent.data).filter(row => !pinned.some(p => p.id === row.id))).slice(0, 2);
  }
  const rows = [];
  for (let from = 0; ; from += 200) {
    const {data, error} = await query().range(from, from + 199);
    if (error) throw error;
    rows.push(...normalize(data));
    if (data.length < 200) return rows;
  }
}

export async function readLatestClassReviews(limit) {
  const {data, error} = await query().limit(limit);
  if (error) throw error;
  return normalize(data);
}

export function excerpt(review, heading = '') {
  const selection = !heading && featured.find(item => item.id === review.id);
  if (selection) {
    const start = review.quote.indexOf(selection.from);
    const at = review.quote.indexOf(selection.emphasis, start);
    const end = review.quote.indexOf(selection.to, at);
    if (start >= 0 && at >= start && end >= at) {
      return {text:review.quote.slice(start, end + selection.to.length), emphasis:selection.emphasis, label:''};
    }
  }
  const selectedHeading = heading || reviewHeading(review, classPracticeHeadings);
  const part = review.parts.find(item => item.h === selectedHeading) || review.parts[0];
  if (!part) return {text:'사진으로 남긴 수업 후기', emphasis:'', label:''};
  let text = part.text;
  if (sentences) {
    for (const line of sentences.segment(text)) {
      const end = line.index + line.segment.length;
      if (end >= 42) { text = text.slice(0, end).trimEnd(); break; }
    }
  }
  return {text, emphasis:'', label:heading ? '' : part.h};
}
