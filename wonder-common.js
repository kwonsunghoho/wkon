const escapeChars = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const h = (value) => String(value ?? '').replace(/[&<>"']/g, (c) => escapeChars[c]);
export const byId = (id) => document.getElementById(id);
export const won = (n) => n == null ? '설정 전' : Number(n).toLocaleString('ko-KR') + '원';
export const when = (value, includeYear = false) =>
  value
    ? new Intl.DateTimeFormat('ko-KR', {
      timeZone: 'Asia/Seoul',
      year: includeYear ? 'numeric' : undefined,
      month: 'long',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    }).format(new Date(value))
    : '미정';
export const localKst = (iso) => iso ? new Date(new Date(iso).valueOf() + 9 * 3600000).toISOString().slice(0, 16) : '';
export const isoKst = (value) => value ? new Date(value + ':00+09:00').toISOString() : null;
export const page = (slug) => 'wonder.html?program=' + encodeURIComponent(slug);
export const isWonderCourse = (g) =>
  g.policy?.course === 'wondermonc' || (g.policy?.course == null && g.slug === 'wonder-1');
export const currentKoreaYear = () => Number(new Intl.DateTimeFormat('en', { year: 'numeric', timeZone: 'Asia/Seoul' }).format());
export const preparation = (a) => a.started_year ? a.started_year + '년 시작' : (a.months ? a.months + '개월' : '');
export const airlineHistory = (a) => (a.history || []).map((x) =>
  [x.airline, ...(x.count ? [x.count + '회'] : [x.round, x.stage])].filter(Boolean).join(' · ')
);
export const applicantTitle = (r) =>
  (r.submission_order ? r.submission_order + '번 · ' : '') + 'WM-' + r.number + ' · ' + (r.name || '');
export const applicantDetails = (a) => ({
  '만 나이': a.age ? '만 ' + a.age + '세' : '',
  '학교': a.school,
  '전공': a.major,
  '학점': a.gpa,
  '어학성적': Array.isArray(a.language_exams)
    ? a.language_exams.map(({ exam, score }) => [exam, score].filter(Boolean).join(' ')).join(' · ')
    : a.language,
});
export const labels = {
  draft: '작성 중',
  submitted: '제출 완료',
  reviewing: '심사 중',
  open: '모집 중',
  closed: '접수 마감',
  finished: '선발 완료',
  pending: '대기',
  confirmed: '입금 완료',
  investigate: '확인 필요',
  returned: '반환 완료',
  passed: '합격',
  waiting: '예비 합격',
  failed: '불합격',
  hold: '보류',
  accepted: '등록 수락',
  declined: '포기',
  enrolled: '등록 완료',
  attending: '참석 확인',
  change: '시간 변경 요청',
  ready: '재생 가능',
  processing: '영상 처리 중',
  error: '영상 보완 필요',
  recommend: '합격 추천',
  reject: '불합격 추천',
  reconsider: '재검토',
  complete: '평가 완료',
  present: '출석',
  absent: '결석',
  excused: '예외 인정',
  approved: '승인',
  paid: '지급 완료',
  eligible: '충족',
  missing: '미충족',
};
export const label = (key) => labels[key] || '대기';
export const servicePending = (error) => ['PGRST202', 'PGRST205', '42883'].includes(error?.code);
export async function rpc(action, args = {}) {
  const { data, error } = await MONC.sb.rpc('wonder_api', { p_action: action, p: args });
  if (error) {
    if (servicePending(error)) {
      throw Error('모집 서비스를 준비 중입니다. 잠시 후 다시 확인해 주세요.');
    }
    if (error.code === '40001') throw Error('다른 창에서 먼저 저장했습니다. 입력 내용을 복사한 뒤 다시 열어 주세요.');
    if (error.code === '42501') throw Error('이 작업을 할 권한이 없습니다.');
    throw Error(
      /^[가-힣]/.test(error.message || '')
        ? error.message
        : '저장하거나 불러오지 못했습니다. 입력 내용을 확인하고 다시 시도해 주세요.',
    );
  }
  return data;
}
export function notice(msg = '', error = false) {
  const box = byId('notice');
  box.textContent = msg;
  box.classList.toggle('error', error);
  box.hidden = !msg;
}
export function run(fn) {
  return async (event) => {
    event?.preventDefault();
    const button = event?.currentTarget;
    if (button?.disabled) return;
    if (button instanceof HTMLButtonElement) button.disabled = true;
    try {
      notice();
      return await fn(event);
    } catch (e) {
      notice(e.message || '다시 시도해 주세요.', true);
    } finally {
      if (button instanceof HTMLButtonElement) button.disabled = false;
    }
  };
}
export function csv(name, rows) {
  const quote = (value) => {
    const s = String(value ?? '');
    return '"' + (/^\s*[=+@-]/.test(s) ? "'" : '') + s.replace(/"/g, '""') + '"';
  };
  const blob = new Blob(['\uFEFF' + rows.map((r) => r.map(quote).join(',')).join('\r\n')], {
    type: 'text/csv;charset=utf-8',
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = name + '.csv';
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
export function ytId(value) {
  try {
    const u = new URL(value);
    if (u.protocol !== 'https:') return '';
    const id = u.hostname === 'youtu.be'
      ? u.pathname.slice(1)
      : ['www.youtube.com', 'youtube.com', 'm.youtube.com'].includes(u.hostname)
      ? (u.pathname === '/watch' ? u.searchParams.get('v') : u.pathname.match(/^\/(?:shorts|embed)\/([^/]+)$/)?.[1])
      : '';
    return /^[A-Za-z0-9_-]{11}$/.test(id || '') ? id : '';
  } catch {
    return '';
  }
}
export async function media(action, args) {
  const res = await MONC.sb.functions.invoke('wonder-video', { body: { action, ...args } });
  if (res.error) {
    let detail;
    try {
      detail = (await res.error.context.json()).error;
    } catch {}
    throw Error(detail || '영상 서버에 연결하지 못했습니다. 다시 시도해 주세요.');
  }
  if (res.data?.error) throw Error(res.data.error);
  return res.data;
}
export async function player(host, video) {
  host.replaceChildren();
  if (!video?.id) {
    host.textContent = '제출한 영상이 없습니다.';
    return;
  }
  const frame = document.createElement('iframe');
  frame.title = '제출한 면접 영상';
  frame.allow = 'fullscreen; encrypted-media; picture-in-picture';
  frame.allowFullscreen = true;
  if (video.youtube_id) {
    frame.src = 'https://www.youtube-nocookie.com/embed/' + encodeURIComponent(video.youtube_id);
    const original = document.createElement('a');
    original.textContent = 'YouTube에서 열기';
    original.href = 'https://youtu.be/' + encodeURIComponent(video.youtube_id);
    original.target = '_blank';
    original.rel = 'noopener noreferrer';
    host.append(frame, original);
    return;
  }
  host.textContent = '영상을 준비하고 있습니다.';
  const result = await media('play', { id: video.id });
  if (!result.url) {
    host.textContent = result.state === 'error'
      ? '영상을 재생할 수 없습니다. 보완 제출을 요청해 주세요.'
      : '영상 변환 중입니다. 잠시 후 다시 재생해 주세요.';
    return;
  }
  if (result.kind === 'file') {
    const media = document.createElement('video');
    media.controls = true;
    media.playsInline = true;
    media.preload = 'none';
    media.src = result.url;
    host.replaceChildren(media);
    return;
  }
  frame.src = result.url;
  host.replaceChildren(frame);
}
export function field(title, key, val = '', opts = {}) {
  const attr = (opts.required ? ' required' : '') + (opts.min != null ? ' min="' + h(opts.min) + '"' : '') +
    (opts.max != null ? ' max="' + h(opts.max) + '"' : '') +
    (opts.placeholder ? ' placeholder="' + h(opts.placeholder) + '"' : '') +
    (opts.list ? ' list="' + h(opts.list) + '"' : '') +
    (opts.autocomplete ? ' autocomplete="' + h(opts.autocomplete) + '"' : '');
  const input = opts.long
    ? '<textarea name="' + h(key) + '" rows="3"' + attr + '>' + h(val) + '</textarea>'
    : '<input name="' + h(key) + '" type="' + h(opts.type || 'text') + '" value="' + h(val) + '"' + attr + '>';
  return '<label class="wm-field"><span>' + h(title) + '</span>' + input + '</label>';
}
export const options = (items, selected = '') =>
  items.map(([value, title]) =>
    '<option value="' + h(value) + '"' + (String(value) === String(selected) ? ' selected' : '') + '>' + h(title) +
    '</option>'
  ).join('');
