import {
  byId,
  airlineHistory,
  applicantDetails,
  currentKoreaYear,
  field,
  h,
  isWonderCourse,
  label,
  media,
  notice,
  options,
  page,
  player,
  preparation,
  rpc,
  run,
  servicePending,
  when,
  won,
  ytId,
} from './wonder-common.js?v=20261204-video-storage';
import { applicationFieldLabel, applicationFieldLabels } from './wonder-form-fields.js';
const root = byId('content'), params = new URLSearchParams(location.search);
const invite = params.get('invite');
let program, record, video, videosByMethod, videoMethod, ticket, selectedFile, preparedFile, upload, uploadFinished, objectUrl, profile;
let saved = '', lastRead = '', timer, writes = Promise.resolve(), editing = false, uploading = false;
const p = () => program.policy;
const simple = () => p().min_years != null;
const privateTryout = () => simple() || isWonderCourse(program);
const needsPayer = () => !simple() || Number(p().entry_fee) > 0;
const availabilityOptions = ['평일 오전', '평일 오후', '평일 저녁', '주말 오전', '주말 오후', '주말 저녁'];
const airlines = ['대한항공', '아시아나항공', '제주항공', '진에어', '트리니티항공', '에어부산', '에어서울', '이스타항공', '에어로케이', '에어프레미아'];
function currentAirline(name) {
  const value = String(name ?? '');
  return /^(?:티웨이|트리니티)(?:항공)?$/.test(value.replace(/\s/g, '')) ? '트리니티항공' : value;
}
const languageTests = ['토익', '토익스피킹', '오픽', '토플', '아이엘츠', 'JLPT', 'JPT', 'HSK', 'TSC', 'DELF·DALF', 'DELE·SIELE', '괴테 독일어'];
const videoMethods = [['file', '파일 직접 업로드'], ['youtube', 'YouTube 링크 제출']];
const manual = '__manual';
const asOptions = (values) => values.map((value) => [value, value]);
const range = (first, last) => Array.from({ length: last - first + 1 }, (_, i) => String(first + i));
const prepRequirement = (pol) => pol.min_years == null
  ? '준비 ' + pol.min_months + '개월 이상'
  : '승무원 준비 햇수 ' + pol.min_years + '년 이상';
const requirement = (pol) => prepRequirement(pol) + ' · 국내 항공사 지원 ' + pol.min_attempts + '회 이상';
const recruitmentDateFormat = new Intl.DateTimeFormat('ko-KR', { timeZone: 'Asia/Seoul', dateStyle: 'long' });
const recruitmentDay = (value) => value ? recruitmentDateFormat.format(new Date(value)) : '미정';
const videoLength = (seconds) => seconds % 60 === 0 ? seconds / 60 + '분' : seconds + '초';
const pair = (k, v) => '<dt>' + h(k) + '</dt><dd>' + h(v) + '</dd>';
function stateText(g) {
  if (g.open) return '접수 중';
  if (g.phase === 'draft') return '모집 준비 중';
  if (g.phase === 'open') return new Date(g.starts_at).getTime() > Date.now() ? '접수 예정' : '접수 마감';
  return label(g.phase);
}
function tryoutNotice(a) {
  const { coach, seats } = a.tryout || {};
  return '<section class="wm-paper wm-tryout-note" aria-labelledby="tryoutNote">' +
    '<h2 id="tryoutNote">트라이아웃 안내</h2><p><strong>1차 영상 심사에 합격했습니다.</strong></p>' +
    '<dl class="wm-data">' +
    (coach ? '<dt>면접관</dt><dd><strong>' + h(coach) + '</strong></dd>' : '') +
    (a.tryout ? pair('최종 선발 인원', seats ? seats + '명' : '심사 후 결정') : '') +
    pair('일정', a.slot ? a.slot.name + ' · ' + when(a.slot.starts_at) : '확정되는 대로 이곳에서 안내합니다.') +
    (a.interview_reply ? pair('참석 응답', label(a.interview_reply)) : '') +
    '</dl><div class="wm-actions" id="tryoutActions" hidden></div></section>';
}
function receipt() {
  editing = false;
  clearTimeout(timer);
  const a = record;
  const showTryout = privateTryout() && a.first_result === 'passed';
  root.innerHTML = '<p class="wm-kicker">' + h(program.name) +
    '</p><h1>내 지원 현황</h1><section class="wm-paper"><h2>지원번호 WM-' + h(a.number) + '</h2><dl class="wm-data">' +
    pair('지원서', '제출 완료 · ' + when(a.submitted_at)) + pair('신청비', needsPayer() ? label(a.entry_pay) : '무료') +
    pair('영상', a.video?.youtube_id && a.video.duration == null ? 'YouTube 링크 접수 · 심사 시 확인' : label(a.video?.state)) +
    pair('1차 결과', a.first_result ? label(a.first_result) : '발표 대기') +
    (!showTryout && a.slot ? pair('면접 일정', a.slot.name + ' · ' + when(a.slot.starts_at)) : '') +
    (a.final_result ? pair('최종 결과', label(a.final_result)) : '') +
    (a.final_result === 'passed'
      ? pair(simple() ? '참가비' : '수강료', won(p().tuition) + ' · ' + label(a.tuition_pay)) +
        pair('등록 의사', a.reply ? label(a.reply) : '응답 대기')
      : '') +
    (a.class ? pair('배정 클래스', a.class) : '') + '</dl>' +
    (needsPayer() && p().bank ? '<p class="hint">' + h(p().bank) + '</p>' : '') +
    '<div class="wm-actions" id="next"></div></section>' + (showTryout ? tryoutNotice(a) : '');
  const actions = byId('next');
  function button(title, fn, target = actions) {
    const b = document.createElement('button');
    b.textContent = title;
    b.onclick = run(fn);
    target.hidden = false;
    target.append(b);
  }
  if (a.resubmit_until && Date.parse(a.resubmit_until) > Date.now()) {
    button('영상 보완 제출 · ' + when(a.resubmit_until) + '까지', () => form(true));
  } else if (program.open && p().edit && !a.first_result) button('지원서 수정', () => form(false));
  if (a.slot && a.first_result === 'passed') {
    const target = showTryout ? byId('tryoutActions') : actions;
    for (
      const [val, name] of [['attending', '면접 참석 확인'], ['change', '면접 시간 변경 요청'], [
        'declined',
        '면접 불참',
      ]]
    ) {
      button(name, async () => {
        if (!confirm(name + '으로 응답할까요?')) return;
        await respond('interview', val);
      }, target);
    }
  }
  if (!showTryout && a.interview_reply) {
    actions.insertAdjacentHTML('beforebegin', '<p>면접 응답 · ' + h(label(a.interview_reply)) + '</p>');
  }
  if (
    a.final_result === 'passed' && !a.enrolled && a.reply !== 'declined' &&
    (!a.reply_due || Date.parse(a.reply_due) > Date.now())
  ) {
    if (a.reply_due) actions.insertAdjacentHTML('beforebegin', '<p>등록 응답 기한 · ' + h(when(a.reply_due)) + '</p>');
    for (const [key, title] of [['accepted', '등록 수락'], ['declined', '등록 포기']]) {
      button(title, async () => {
        if (confirm(title + '로 처리할까요?')) await respond('registration', key);
      });
    }
  }
  if (a.enrolled) {
    actions.insertAdjacentHTML(
      'beforeend',
      '<a class="wm-btn primary" href="wonder-training.html?app=' + encodeURIComponent(a.id) + '">내 훈련 기록</a>',
    );
  }
  button('현황 새로고침', openApplication);
}
async function respond(kind, value) {
  await rpc('respond', { program: program.id, kind, value });
  await openApplication();
}
function poster(url) {
  try {
    const u = new URL(url);
    return u.protocol === 'https:' ? '<img src="' + h(u.href) + '" alt="' + h(program.name) + ' 모집 포스터">' : '';
  } catch {
    return '';
  }
}
function recruitmentHero(pol, apply, refund) {
  const image = poster(pol.poster);
  const split = program.slug === 'wonder-1' && Boolean(image);
  const deadline = program.open && program.closes_at
    ? '<span class="wm-recruitment-deadline"><time datetime="' + h(program.closes_at) + '">' +
      h(recruitmentDay(program.closes_at)) + '</time> 마감</span>'
    : '';
  return '<header class="wm-hero wm-recruitment-hero' + (image ? ' has-poster' : '') +
    (split ? ' wm-recruitment-split' : '') +
    '"><div class="wm-recruitment-copy"><div class="wm-recruitment-lead"><div class="wm-recruitment-heading">' +
    '<h1>' + h(program.name) + '</h1></div>' +
    (refund ? '<p class="wm-hero-benefit">' + h(pol.weeks + '주 완주하면') + ' <strong>' + h(refund) + '</strong></p>' : '') +
    '<p class="prose">' + h(pol.intro) + '</p></div>' +
    '<div class="wm-recruitment-action"><div class="wm-recruitment-status">' +
    '<span class="wm-state">' + h(stateText(program)) + '</span>' + deadline + '</div>' + apply + '</div></div>' + image + '</header>';
}
function landing() {
  const pol = p();
  const compact = simple();
  const fullRefund = Number(pol.refund) === Number(pol.tuition);
  const refundPrice = pol.refund % 10000 === 0 ? Number(pol.refund) / 10000 + '만 원' : won(pol.refund);
  const curriculum = compact && Array.isArray(pol.curriculum) ? pol.curriculum.filter(Boolean) : [];
  const project = [pol.project, pol.series].filter(Boolean).join(' · ');
  const apply = '<button class="primary" id="apply">' +
    (program.open ? '지원서 작성하기' : '내 지원 현황 확인') + '</button>';
  const refund = pol.refund > 0 ? refundPrice + (fullRefund ? ' 전액 환급' : ' 환급') : '';
  const hero = compact ? recruitmentHero(pol, apply, pol.refund_rule ? refund : '') :
    '<header class="wm-hero"><p class="wm-kicker">' + h(project) + '</p><h1>' + h(program.name) + '</h1>' +
    '<p class="prose">' + h(pol.intro) + '</p><div class="wm-actions">' + apply + '</div>' + poster(pol.poster) + '</header>';
  const application = pair('지원 기간', recruitmentDay(program.starts_at) + ' ~ ' + recruitmentDay(program.closes_at)) +
    pair('지원 자격', requirement(pol));
  const submission = pair('지원 방법', '지원서 작성 및 영상 제출');
  const retention = pol.methods?.includes('file') && pol.retention_days
    ? pair('영상 보관', '직접 올린 영상은 업로드 후 ' + pol.retention_days + '일간만 보관합니다.') : '';
  const entry = pair('신청비', won(pol.entry_fee));
  const training = curriculum.length
    ? pair('교육', pol.weeks + '주 커리큘럼 · ' + curriculum.join(' · ')) + pair('교육 시작', pol.training_start || '일정 미정')
    : pair('교육', (pol.training_start || '일정 미정') + ' 시작 · ' + pol.weeks + '주');
  if (compact) {
    const refundText = refund ? '완주하면 ' + (fullRefund ? '전액 환급' : refund) : '추후 안내';
    root.innerHTML = hero + '<section class="wm-paper wm-recruitment-details" aria-labelledby="recruitmentDetails">' +
      '<h2 id="recruitmentDetails">모집 안내</h2><dl class="wm-data">' + application +
      submission + retention + entry + (project ? pair('프로젝트', project) : '') + '</dl>' +
      '<section class="wm-recruitment-group" aria-labelledby="trainingDetails"><h3 id="trainingDetails">교육 및 완주 혜택</h3>' +
      '<dl class="wm-data">' + training + pair('참가비', won(pol.tuition)) + pair('환급', refundText) +
      pair('완주 기준', pol.refund_rule || '추후 안내') + pair('완주 혜택', '몬크 케어 ' + pol.care_months + '개월 이용권') +
      '</dl></section></section>';
  } else {
    const showSelection = !privateTryout();
    const selection = showSelection ? pair('선발 전형', '영상면접 → 대면면접') +
      pair('최종 선발 인원', pol.seats ? pol.seats + '명' : '심사 후 결정') + pair('지도자', pol.coach) : submission;
    root.innerHTML = hero + '<section class="wm-paper" aria-labelledby="recruitmentDetails">' +
      '<div class="wm-line"><h2 id="recruitmentDetails">' + (showSelection ? '트라이아웃 안내' : '모집 안내') +
      '</h2><span class="wm-state">' + h(stateText(program)) + '</span></div><dl class="wm-data">' +
      application + selection + entry + training +
      pair('수강료', won(pol.tuition)) + pair('환급', won(pol.refund) + ' · ' + (pol.refund_rule || '추후 안내')) +
      pair('완주 혜택', '정규반 올케어 ' + pol.care_months + '개월 · ' + (pol.completion_rule || '추후 안내')) +
      '</dl></section><section class="wm-panel"><h2>영상면접 질문</h2><p class="prose">' +
      h(pol.video_question) + '</p><p class="hint">영상 ' + h(videoLength(pol.video_seconds)) + ' 이내 · ' +
      h(pol.video_mb) + 'MB 이내</p></section>';
  }
  byId('apply').onclick = run(async () => {
    if (program.open) {
      const destination = new URL(location.href);
      destination.searchParams.set('apply', '1');
      history.replaceState(history.state, '', destination);
    }
    await openApplication();
  });
}
async function openApplication() {
  if (!await MONC.requireSession() || !await MONC.requireConsent()) return;
  record = invite
    ? await rpc('start_intake_invite', { program: program.id, invite })
    : await rpc('start', { program: program.id });
  if (!record) {
    notice('현재 접수 기간이 아닙니다.');
    return;
  }
  if (record.enrolled && (record.direct || !record.final_result)) {
    location.replace('wonder-training.html?app=' + encodeURIComponent(record.id));
    return;
  }
  if (record.direct) {
    location.replace('wonder-join.html');
    return;
  }
  if (record.number) {
    receipt();
    return;
  }
  profile = await MONC.getMyProfile();
  form(false);
}
function selectField(title, key, choices, value, required = false) {
  return '<label class="wm-field"><span>' + h(title) + '</span><select name="' + h(key) + '"' +
    (required ? ' required' : '') + '>' + options(choices, value) + '</select></label>';
}
function quickPick(title, key, value, choices, customLabel, customOptions = {}, required = false) {
  const selected = choices.some(([v]) => v === String(value)) ? String(value) : value ? manual : '';
  return '<div class="wm-pick" data-choice-detail>' +
    selectField(title, key, [['', '선택'], ...choices, [manual, customLabel]], selected, required) +
    '<div class="wm-pick-detail" hidden>' +
    field(title + ' 직접 입력', key + '_manual', selected === manual ? value : '', { ...customOptions, required: true }) +
    '</div></div>';
}
function syncChoice(group) {
  const value = group.querySelector('select').value;
  const detail = group.querySelector('.wm-pick-detail');
  const show = value === manual;
  detail.hidden = !show;
  detail.querySelector('input').disabled = !show;
}
function picked(scope, key) {
  const value = scope.querySelector('[name="' + key + '"]')?.value.trim() || '';
  return value === manual ? scope.querySelector('[name="' + key + '_manual"]').value.trim() : value;
}
function academicFields(a, title) {
  return field(title('school'), 'school', a.school, { required: true, placeholder: '해당 없으면 없음' }) +
    field(title('major') + ' (선택)', 'major', a.major, { placeholder: '예: 경영학' }) +
    quickPick(title('age'), 'age', a.age, range(18, 65).map((n) => [n, '만 ' + n + '세']),
      '직접 입력', { type: 'number', min: 1, max: 120 }, true) +
    field(title('gpa') + ' (선택)', 'gpa', a.gpa, { placeholder: '예: 3.7 / 4.5' });
}
function languageRow(x = {}) {
  const row = document.createElement('div');
  row.className = 'wm-row wm-history-picks';
  row.innerHTML = quickPick('어학시험', 'exam', x.exam, asOptions(languageTests), '기타 시험') +
    field('점수·등급', 'exam_score', x.score, { placeholder: '예: 850, IH' }) +
    '<button type="button" data-remove aria-label="어학성적 삭제">삭제</button>';
  row.querySelector('button').onclick = () => {
    const next = row.nextElementSibling || row.previousElementSibling;
    row.remove();
    (next?.querySelector('select') || byId('addExam')).focus();
    changed();
  };
  return row;
}
function savedExams(a) {
  if (Array.isArray(a.language_exams)) return a.language_exams;
  const saved = (a.language || '').trim();
  const exam = languageTests.find((name) => saved.startsWith(name + ' '));
  if (exam) return [{ exam, score: saved.slice(exam.length + 1) }];
  if (a.language_test && a.language_test !== manual && a.language_test !== '미응시') {
    return [{ exam: a.language_test, score: saved }];
  }
  return saved && saved !== '미응시' ? [{ exam: '', score: saved }] : [];
}
function historyRow(x = {}) {
  const row = document.createElement('div');
  row.className = 'wm-row';
  row.classList.toggle('wm-history-picks', simple());
  row.innerHTML = (simple()
    ? quickPick('국내 항공사', 'airline', currentAirline(x.airline), asOptions(airlines), '기타 국내 항공사') +
      quickPick('지원 횟수', 'count', x.count, range(1, 10).map((n) => [n, n + '회']), '11회 이상 직접 입력',
        { type: 'number', min: 11, max: 999 })
    : field('국내 항공사', 'airline', x.airline, { placeholder: '예: 대한항공', list: 'pastAirlines' }) +
      field('채용 회차', 'round', x.round, { placeholder: '예: 2026년 상반기' }) +
      field('최종 도달 전형', 'stage', x.stage, { list: 'interviewStages' })) +
    '<button type="button" data-remove aria-label="지원 이력 삭제">삭제</button>';
  row.querySelector('button').onclick = () => {
    const next = row.nextElementSibling || row.previousElementSibling;
    row.remove();
    changed();
    (next?.querySelector('select, input') || byId('addHistory')).focus();
  };
  return row;
}
function answers() {
  const f = byId('applyForm');
  if (!f) return {};
  const data = new FormData(f);
  const raw = Object.fromEntries(data);
  const a = {};
  for (
    const k of [
      'name',
      'phone',
      'email',
      'months',
      'returning',
      'motive',
      'difficulty',
      'improve',
      'availability',
      'payer',
    ]
  ) a[k] = String(raw[k] ?? '').trim();
  a.history = [...byId('history').children].map((row) => simple()
    ? { airline: currentAirline(picked(row, 'airline')), count: picked(row, 'count') }
    : Object.fromEntries([...row.querySelectorAll('input')].map((el) => [el.name, el.value.trim()])))
    .filter((x) => x.airline || x.round || x.stage || x.count);
  if (simple()) {
    a.school = String(raw.school || '').trim();
    a.major = String(raw.major || '').trim();
    a.age = picked(f, 'age');
    a.started_year = picked(f, 'started_year');
    a.gpa = String(raw.gpa || '').trim();
    a.language_exams = [...byId('examList').children].map((row) => ({
      exam: picked(row, 'exam'),
      score: row.querySelector('[name=exam_score]').value.trim(),
    })).filter((x) => x.exam || x.score);
    a.time_slots = data.getAll('time_slot');
    a.availability = a.time_slots.join(', ');
  }
  a.extra = Object.fromEntries((p().questions || []).map((q, i) => [q, String(raw['q' + i] || '').trim()]));
  return a;
}
function queueDraft() {
  clearTimeout(timer);
  if (record.number || !editing) return writes;
  const data = answers(), str = JSON.stringify(data);
  writes = writes.catch(() => {}).then(async () => {
    if (str !== saved) {
      const res = await rpc('draft', { program: program.id, revision: record.revision, answers: data });
      saved = str;
      record.revision = res.revision;
    }
    if (byId('saveStatus') && JSON.stringify(answers()) === str) byId('saveStatus').textContent = '임시 저장 완료';
  });
  return writes;
}
function draftError(error) {
  if (byId('saveStatus')) byId('saveStatus').textContent = '저장 실패 · 임시 저장을 눌러 다시 시도해 주세요.';
  notice(error.message, true);
}
function changed(updateDraft = true) {
  if (!editing) return;
  const v = answers();
  const complete = v.history.filter((x) => x.airline && x.round && x.stage);
  const count = simple()
    ? v.history.reduce((total, x) => total + (x.airline && Number.isInteger(Number(x.count)) ? Number(x.count) : 0), 0)
    : new Set(complete.map((x) => JSON.stringify([x.airline.toLowerCase(), x.round.toLowerCase()]))).size;
  byId('eligibility').textContent = simple()
    ? '총 ' + count + '회 · 최소 ' + p().min_attempts + '회'
    : '작성한 지원 이력 ' + count + '건 · 지원 기준 ' + p().min_attempts + '건';
  const suggestions = byId('pastAirlines');
  if (suggestions) {
    suggestions.innerHTML = [...new Set(v.history.map((x) => x.airline).filter(Boolean))]
      .map((airline) => '<option value="' + h(airline) + '"></option>').join('');
  }
  if (simple()) {
    const rows = byId('history').children;
    for (const row of rows) row.querySelector('[data-remove]').hidden = rows.length === 1;
  }
  if (record.number || !updateDraft) return;
  const current = JSON.stringify(v);
  if (current === lastRead) return;
  lastRead = current;
  byId('saveStatus').textContent = '저장 중…';
  clearTimeout(timer);
  timer = setTimeout(() => queueDraft().catch(draftError), 800);
}
function form(onlyVideo) {
  editing = true;
  const a = record.answers || {}, pol = p();
  const defaults = applicationFieldLabels(pol);
  const title = (key) => applicationFieldLabel(pol, defaults, key);
  const methods = videoMethods.filter(([name]) => pol.methods.includes(name));
  const stored = onlyVideo ? null : record.video;
  const storedMethod = stored?.youtube_id ? 'youtube' : stored ? 'file' : '';
  videosByMethod = stored ? { [storedMethod]: stored } : {};
  videoMethod = pol.methods.includes(storedMethod) ? storedMethod : methods.length === 1 ? methods[0][0] : '';
  video = videosByMethod[videoMethod] || null;
  ticket = null;
  selectedFile = null;
  upload = null;
  uploading = false;
  const steps = ['지원 자격', '지원서 작성', '영상 및 제출'];
  const contact = [
    [title('name'), 'name', 'text', 'name'],
    [title('email'), 'email', 'email', 'email'],
  ];
  const year = currentKoreaYear();
  const available = a.time_slots || availabilityOptions.filter((s) => (a.availability || '').split(', ').includes(s));
  const history = simple() && a.history?.some((x) => x.round)
    ? [...a.history.reduce((rows, x) => {
      if (x.airline && x.round && x.stage) rows.set(x.airline, (rows.get(x.airline) || 0) + 1);
      return rows;
    }, new Map())].map(([airline, count]) => ({ airline, count }))
    : a.history;
  const recruitmentFields = simple()
    ? academicFields(a, title)
    : field(title('motive'), 'motive', a.motive, { required: true, long: true }) +
      field(title('difficulty'), 'difficulty', a.difficulty, { required: true, long: true }) +
      field(title('improve'), 'improve', a.improve, { required: true, long: true }) +
      field(title('availability'), 'availability', a.availability, {
        required: true, placeholder: '예: 평일 저녁, 토요일 오전',
      });
  root.innerHTML = '<h1>' + h(program.name) + (onlyVideo ? ' 영상 보완' : ' 지원서') +
    '</h1>' + (onlyVideo ? '' : '<ol class="wm-steps" aria-label="지원서 진행 단계">' +
    steps.map((title, i) => '<li id="applyStep' + i + '">' + (i + 1) + '. ' + title + '</li>').join('') + '</ol>') +
    '<form id="applyForm" class="wm-application" novalidate>' +
    '<section class="wm-panel" id="eligibilityStep" hidden><h2 tabindex="-1">지원 자격</h2>' +
    '<p class="hint">' + h(requirement(pol)) + '</p>' +
    '<div class="wm-grid wm-gap">' +
    (simple()
      ? quickPick(title('started_year'), 'started_year', a.started_year,
        range(year - 9, year).reverse().map((n) => [n, n + '년']), '이전 연도 직접 입력',
        { type: 'number', min: 1900, max: year }, true) +
        '<p class="hint">준비를 시작한 해를 1년 차로 계산합니다.</p>'
      : field(title('months'), 'months', a.months, { required: true, type: 'number', min: 0, max: 999 })) +
    '</div><h3 class="wm-gap">' + h(title('history')) + '</h3><p class="hint" id="eligibility"></p>' +
    (simple() ? '<p class="hint">한 항공사에 여러 번 지원했다면 횟수를 합쳐 적어주세요.</p>' : '') +
    '<div id="history"></div>' + (simple() ? '' : '<datalist id="pastAirlines"></datalist>' +
      '<datalist id="interviewStages"><option value="서류"><option value="영상면접"><option value="대면면접"><option value="최종면접"></datalist>') +
    '<button type="button" id="addHistory">' + (simple() ? '항공사 추가' : '지원 이력 추가') + '</button></section>' +
    '<section class="wm-panel" id="details" hidden><h2 tabindex="-1">지원서 작성</h2>' +
    field(title('phone') + ' (필수)', 'phone', a.phone || profile?.phone, { required: true, type: 'tel', autocomplete: 'tel' }) +
    '<p class="hint">면접 일정 안내를 받을 전화번호를 확인해 주세요.</p><div class="wm-grid">' +
    recruitmentFields +
    (pol.questions || []).map((q, i) => field(q, 'q' + i, a.extra?.[q], { long: true, required: true })).join('') +
    (simple() ? '<fieldset class="wm-time-slots"><legend>' + h(title('returning')) + '</legend><div class="wm-grid">' +
      ['있음', '없음'].map((value) => '<label class="choice"><input type="radio" name="returning" value="' + value +
        '" required' + (a.returning === value ? ' checked' : '') + '>' + value + '</label>').join('') + '</div></fieldset>'
      : selectField(title('returning'), 'returning', [['', '선택'], ['있음', '있음'], ['없음', '없음']], a.returning, true)) +
    '</div>' + (simple()
      ? '<section class="wm-exams wm-gap" aria-labelledby="examTitle"><h3 id="examTitle">' + h(title('language')) + ' <small>(선택)</small></h3>' +
        '<p class="hint">보유한 시험과 점수를 각각 추가해주세요.</p><div id="examList"></div>' +
        '<button type="button" id="addExam">어학성적 추가</button></section>' +
        '<fieldset class="wm-time-slots wm-gap"><legend>' + h(title('availability')) + '</legend><p class="hint">가능한 시간을 모두 선택해주세요.</p><div class="wm-grid">' +
        availabilityOptions.map((label) => '<label class="choice"><input type="checkbox" name="time_slot" value="' + h(label) +
          '"' + (available.includes(label) ? ' checked' : '') + '>' + h(label) + '</label>').join('') + '</div></fieldset>'
      : '') + '<details class="wm-setting"' + (contact.every(([, k]) => a[k] || profile?.[k]) ? '' : ' open') +
    '><summary>' + h(title('name') + '·' + title('email')) + '</summary><div class="wm-grid">' +
    contact.map(([title, key, type, autocomplete]) =>
      field(title, key, a[key] || profile?.[key], { required: true, type, autocomplete })).join('') +
    '</div></details></section>' +
    '<div id="videoStep" hidden><section class="wm-panel"><h2 tabindex="-1">' +
    (simple() ? '영상 제출' : '영상면접') + '</h2><p class="prose">' +
    h(pol.video_question || (simple() ? '직전 항공사 지원 영상도 제출할 수 있습니다.' : '')) +
    '</p><p class="hint">최대 ' + h(videoLength(pol.video_seconds)) + ' · ' + h(Math.min(pol.video_mb, 50)) + 'MB</p>' +
    (pol.methods.includes('file')
      ? '<p class="hint"><strong>직접 올린 영상은 업로드 후 ' + h(pol.retention_days) + '일간만 보관합니다.</strong> 보관 기간이 끝나면 삭제됩니다.</p>' : '') +
    (methods.length > 1 ? '<fieldset class="wm-time-slots wm-gap"><legend>영상 제출 방식</legend>' +
      '<p class="hint">한 가지 방식으로 영상 1개를 제출해주세요.</p><div class="wm-grid">' +
      methods.map(([value, title]) => '<label class="choice"><input type="radio" name="video_method" value="' + value +
        '" required' + (videoMethod === value ? ' checked' : '') + '>' + title + '</label>').join('') + '</div></fieldset>' : '') +
    (pol.methods.includes('file')
      ? '<div id="fileMethod" class="wm-gap"><label class="wm-field"><span>영상 파일</span><input type="file" id="file" accept="video/mp4,video/quicktime,video/webm,.mov,.mp4,.webm"></label><video class="wm-local" id="local" controls playsinline hidden></video><progress id="progress" aria-label="영상 처리 진행률" max="100" value="0" hidden></progress><button type="button" id="sendFile" hidden>영상 업로드</button></div>'
      : '') +
    (pol.methods.includes('youtube')
      ? '<div id="youtubeMethod" class="wm-gap"><label class="wm-field"><span>YouTube 일부 공개 링크</span><input id="youtube" type="url" placeholder="https://youtu.be/…"></label><button type="button" id="checkLink">링크 등록</button></div>'
      : '') +
    '<p id="videoState" class="hint" role="status"></p><div id="videoPreview" hidden></div></section>' +
    '<section class="wm-panel"><h2>제출 확인</h2>' +
    (onlyVideo || !needsPayer() ? '' :
      field(title('payer'), 'payer', a.payer, { required: true }) + '<p class="prose">' + h(pol.bank) + '</p>') +
    '<p class="prose">' + h(pol.consent) +
    '</p>' + (pol.methods.includes('youtube')
      ? '<p class="hint">YouTube 링크는 등록 후 ' + h(pol.retention_days) + '일간만 MONC에 보관합니다.</p>' : '') +
    '<p class="hint">지원 기록은 기수·개인 활동 종료 후 ' +
    h(pol.record_days) +
    '일 동안 보관합니다.</p><label class="choice"><input type="checkbox" id="agree" required>개인정보와 영상의 심사·교육 이용에 동의합니다.</label></section></div>' +
    '<p id="stepError" role="alert"></p><div class="wm-bar"><button type="button" id="stepBack">이전</button>' +
    '<button type="submit" id="stepNext" class="primary">다음</button><button type="button" id="draft">임시 저장</button>' +
    '<span id="saveStatus" class="hint" role="status"></span></div></form><dialog id="preview"><h2>제출 전 확인</h2><div id="summary"></div><div class="wm-actions"><button id="back">다시 작성</button><button class="primary" id="submit">최종 제출</button></div><p id="submitError" role="alert"></p></dialog>';
  const list = byId('history');
  const panels = ['eligibilityStep', 'details', 'videoStep'].map(byId);
  const stepError = byId('stepError');
  let step = 0, confirmation;
  function showStep(next, focus = true) {
    step = next;
    stepError.textContent = '';
    panels.forEach((panel, i) => {
      panel.hidden = i !== step;
      const item = byId('applyStep' + i);
      if (i === step) item?.setAttribute('aria-current', 'step');
      else item?.removeAttribute('aria-current');
    });
    byId('stepBack').hidden = onlyVideo || step === 0;
    byId('stepNext').textContent = step === 2 ? '제출 전 확인' : '다음';
    if (focus) {
      panels[step].querySelector('h2').focus({ preventScroll: true });
      root.scrollIntoView({ block: 'start' });
    }
  }
  function stepProblem(i, data) {
    if (i === 0) {
      if (simple()) {
        if (year - Number(data.started_year) + 1 < pol.min_years) return prepRequirement(pol) + '부터 지원할 수 있습니다.';
        if (data.history.some((x) => !x.airline || !/^[1-9]\d{0,2}$/.test(x.count))) return '항공사와 지원 횟수를 입력해 주세요.';
        const unique = new Set(data.history.map((x) => x.airline.toLowerCase()));
        if (unique.size !== data.history.length) return '같은 항공사의 지원 횟수는 한 줄에 합쳐 적어주세요.';
        const total = data.history.reduce((sum, x) => sum + Number(x.count), 0);
        return total < pol.min_attempts ? '국내 항공사 지원 횟수를 합해 ' + pol.min_attempts + '회 이상 입력해 주세요.' : '';
      }
      if (Number(data.months) < pol.min_months) return '승무원 준비 기간은 ' + pol.min_months + '개월 이상이어야 합니다.';
      if (data.history.some((x) => !x.airline || !x.round || !x.stage)) return '입력한 지원 이력의 빈칸을 채워 주세요.';
      const unique = new Set(data.history.map((x) => JSON.stringify([x.airline.toLowerCase(), x.round.toLowerCase()])));
      if (unique.size !== data.history.length) return '같은 항공사의 같은 채용 회차는 한 번만 적어 주세요.';
      if (unique.size < pol.min_attempts) return '지원 이력을 ' + pol.min_attempts + '건 이상 작성해 주세요.';
    }
    if (i === 1 && simple() && !data.time_slots.length) return '참여 가능한 시간대를 하나 이상 선택해 주세요.';
    if (i === 1 && simple() && data.language_exams.some((x) => !x.exam || !x.score)) {
      return '추가한 어학시험의 종류와 점수·등급을 모두 입력해 주세요.';
    }
    if (i === 1 && !/^[0-9+() -]{8,22}$/.test(data.phone)) return '연락받을 휴대폰 번호를 확인해 주세요.';
    if (i === 1 && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(data.email)) {
      byId('details').querySelector('details').open = true;
      return '이메일 주소를 확인해 주세요.';
    }
    return '';
  }
  function stepInputs(i) {
    return [...panels[i].querySelectorAll('input, select, textarea')];
  }
  byId('stepBack').onclick = () => showStep(step - 1);
  for (const x of (history?.length ? history : pol.min_attempts ? [{}] : [])) list.append(historyRow(x));
  byId('addHistory').onclick = () => {
    const row = historyRow();
    list.append(row);
    row.querySelectorAll('[data-choice-detail]').forEach(syncChoice);
    row.querySelector('select, input').focus();
    changed();
  };
  if (simple()) {
    const exams = byId('examList');
    for (const exam of savedExams(a)) exams.append(languageRow(exam));
    byId('addExam').onclick = () => {
      if (exams.childElementCount >= 12) {
        notice('어학성적은 12개까지 입력할 수 있습니다.', true);
        return;
      }
      const row = languageRow();
      exams.append(row);
      syncChoice(row.querySelector('[data-choice-detail]'));
      row.querySelector('select').focus();
    };
  }
  const applicationForm = byId('applyForm');
  applicationForm.querySelectorAll('[data-choice-detail]').forEach(syncChoice);
  function trackInput(event) {
    if (event.target.tagName === 'SELECT') {
      const group = event.target.closest('[data-choice-detail]');
      if (group) syncChoice(group);
    }
    if (event.type === 'change' && event.target.name === 'video_method') chooseVideoMethod(event.target.value);
    stepError.textContent = '';
    changed();
  }
  applicationForm.oninput = trackInput;
  applicationForm.onchange = trackInput;
  byId('draft').hidden = !!record.number;
  byId('draft').onclick = run(async () => {
    try {
      await queueDraft();
      notice('임시 저장했습니다.');
    } catch (error) {
      draftError(error);
    }
  });
  if (byId('file')) {
    byId('file').onchange = run(async () => {
      if (uploading || videoMethod !== 'file') return;
      selectedFile = byId('file').files[0];
      preparedFile = null;
      uploadFinished = false;
      ticket = null;
      upload = null;
      const local = byId('local');
      if (objectUrl) URL.revokeObjectURL(objectUrl);
      local.removeAttribute('src');
      local.hidden = true;
      byId('sendFile').hidden = true;
      byId('progress').hidden = true;
      if (!selectedFile) {
        chooseVideoMethod(videoMethod);
        return;
      }
      if (selectedFile.size > pol.video_mb * 1048576) {
        selectedFile = null;
        byId('file').value = '';
        chooseVideoMethod(videoMethod);
        throw Error('파일 크기 제한을 확인해 주세요.');
      }
      objectUrl = URL.createObjectURL(selectedFile);
      byId('videoPreview').hidden = true;
      byId('videoPreview').replaceChildren();
      local.src = objectUrl;
      local.hidden = false;
      byId('sendFile').hidden = false;
      byId('sendFile').textContent = '영상 업로드';
      byId('videoState').textContent = '선택한 파일을 확인하고 업로드해 주세요.';
    });
  }
  if (byId('sendFile')) byId('sendFile').onclick = run(sendFile);
  if (byId('youtube') && stored?.youtube_id) byId('youtube').value = 'https://youtu.be/' + stored.youtube_id;
  if (byId('checkLink')) byId('checkLink').onclick = run(checkLink);
  byId('applyForm').onsubmit = run(async () => {
    stepError.textContent = '';
    const invalid = stepInputs(step).find((input) => !input.validity.valid);
    if (invalid) {
      const detail = invalid.closest('details');
      if (detail) detail.open = true;
      invalid.reportValidity();
      return;
    }
    const data = onlyVideo ? record.answers : answers();
    const problem = stepProblem(step, data);
    if (problem) {
      stepError.textContent = problem;
      return;
    }
    if (step < 2) {
      queueDraft().catch(draftError);
      showStep(step + 1);
      return;
    }
    if (uploading) throw Error('영상 전송을 먼저 완료해 주세요.');
    if (videoMethod === 'file' && selectedFile && !byId('sendFile').hidden) {
      throw Error('선택한 영상의 업로드를 완료해 주세요.');
    }
    if (videoMethod === 'youtube') {
      const url = byId('youtube').value.trim();
      if (!url) throw Error('YouTube 일부 공개 링크를 입력해 주세요.');
      if (!video?.youtube_id || ytId(url) !== video.youtube_id) await checkLink();
    }
    if (!video?.id) throw Error('선택한 방식으로 영상을 제출해 주세요.');
    const candidate = video;
    if (!record.number) await queueDraft();
    if (video !== candidate || !['ready', 'processing'].includes(candidate.state)) {
      throw Error('선택한 영상의 연결 상태를 다시 확인해 주세요.');
    }
    confirmation = { answers: data, video: candidate.id, consent: byId('agree').checked };
    const academic = applicantDetails(data);
    const academicSummary = [['age', '만 나이'], ['school', '학교'], ['major', '전공'], ['gpa', '학점'], ['language', '어학성적']]
      .map(([key, label]) => academic[label] ? pair(title(key), academic[label]) : '').join('');
    byId('summary').innerHTML = '<dl class="wm-data">' + pair(title('name'), data.name) + pair(title('phone'), data.phone) +
      pair(title('email'), data.email) + pair(title(simple() ? 'started_year' : 'months'), preparation(data)) +
      pair(title('history'), airlineHistory(data).join(' / ')) +
      (data.started_year
        ? academicSummary
        : pair(title('motive'), data.motive) + pair(title('difficulty'), data.difficulty) + pair(title('improve'), data.improve)) +
      pair(title('availability'), data.availability) + pair(title('returning'), data.returning) + (needsPayer() ? pair(title('payer'), data.payer) : '') +
      Object.entries(data.extra || {}).map(([k, v]) => pair(k, v)).join('') +
      pair('영상', candidate.youtube_id ? 'YouTube 링크' : '직접 업로드 · ' + label(candidate.state)) + '</dl>';
    byId('submitError').textContent = '';
    byId('preview').showModal();
  });
  byId('back').onclick = () => byId('preview').close();
  byId('submit').onclick = run(async () => {
    try {
      clearTimeout(timer);
      await writes;
      record = await rpc('submit', {
        program: program.id,
        ...confirmation,
        revision: record.revision,
        expected_version: record.version,
      });
      byId('preview').close();
      receipt();
      notice('지원서를 제출했습니다.');
    } catch (e) {
      byId('submitError').textContent = e.message;
    }
  });
  saved = lastRead = JSON.stringify(answers());
  changed(false);
  let firstStep = 0;
  if (onlyVideo) firstStep = 2;
  else if (!record.number && (a.started_year || a.months)) {
    const data = answers();
    while (firstStep < 2 && stepInputs(firstStep).every((input) => input.validity.valid) && !stepProblem(firstStep, data)) {
      firstStep++;
    }
    if (Object.keys(a).length) byId('saveStatus').textContent = '저장한 내용 불러옴';
  }
  showStep(firstStep, false);
  chooseVideoMethod(videoMethod);
}
function syncVideoFields() {
  for (const [method] of videoMethods) {
    const area = byId(method + 'Method');
    if (!area) continue;
    area.hidden = method !== videoMethod;
    for (const input of area.querySelectorAll('input')) input.disabled = uploading || area.hidden;
  }
  for (const radio of byId('applyForm').querySelectorAll('[name=video_method]')) radio.disabled = uploading;
}
function chooseVideoMethod(method) {
  videoMethod = method;
  video = videosByMethod[method] || null;
  syncVideoFields();
  const host = byId('videoPreview');
  host.replaceChildren();
  host.hidden = true;
  const waitingOnFile = method === 'file' && selectedFile && !byId('sendFile').hidden;
  byId('videoState').textContent = waitingOnFile ? '선택한 파일을 확인하고 업로드해 주세요.' : '';
  if (video && !waitingOnFile) showVideo().catch((e) => notice(e.message, true));
}
async function checkLink() {
  if (videoMethod !== 'youtube' || uploading) return;
  const id = ytId(byId('youtube').value.trim());
  if (!id) throw Error('올바른 YouTube 영상 링크를 입력해 주세요.');
  uploading = true;
  syncVideoFields();
  try {
    video = videosByMethod.youtube = await media('youtube', { app: record.id, youtube_id: id });
    await showVideo();
  } finally {
    uploading = false;
    syncVideoFields();
  }
}
async function sendFile() {
  if (!selectedFile || uploading || videoMethod !== 'file') return;
  const b = byId('sendFile'), progress = byId('progress'), f = selectedFile;
  const duration = byId('local').duration;
  if (Number.isFinite(duration) && duration > p().video_seconds + .5) throw Error('영상 길이 제한을 확인해 주세요.');
  uploading = true;
  syncVideoFields();
  try {
    if (!window.tus) throw Error('업로드 도구를 불러오지 못했습니다. 새로고침해 주세요.');
    progress.hidden = false;
    if (!preparedFile) {
      progress.value = 0;
      byId('videoState').textContent = '영상 압축 준비 중';
      const { prepareInterviewFile } = await import('./wonder-video-file.js?v=20261204');
      preparedFile = await prepareInterviewFile(f, p().video_seconds, p().video_mb, (share) => {
        progress.value = Math.round(share * 100);
        byId('videoState').textContent = '영상 압축 ' + progress.value + '%';
      });
    }
    if (!ticket) ticket = await media('prepare', { app: record.id, bytes: preparedFile.size, mime: preparedFile.type });
    if (!upload) {
      let transport = { uploadUrl: ticket.upload_url };
      if (ticket.provider === 'storage') {
        const { data: { session } } = await MONC.sb.auth.getSession();
        if (!session) throw Error('로그인이 만료됐습니다. 다시 로그인해 주세요.');
        transport = { endpoint: ticket.endpoint, headers: { 'x-signature': ticket.token, authorization: 'Bearer ' + session.access_token },
          uploadDataDuringCreation: true, metadata: { bucketName: ticket.bucket, objectName: ticket.path,
            contentType: preparedFile.type, cacheControl: '0' } };
      }
      upload = new tus.Upload(preparedFile, {
        ...transport, chunkSize: 6 * 1024 * 1024, retryDelays: [0, 1000, 3000, 5000],
        storeFingerprintForResuming: false,
        onProgress: (n, total) => {
          progress.value = Math.round(n / total * 100);
          byId('videoState').textContent = '업로드 ' + progress.value + '%';
        },
      });
    }
    if (!uploadFinished) {
      await new Promise((resolve, reject) => {
        upload.options.onError = () => reject(Error('전송이 중단됐습니다. 이어 올리기를 눌러 주세요.'));
        upload.options.onSuccess = resolve;
        upload.start();
      });
      uploadFinished = true;
    }
    byId('videoState').textContent = '업로드한 영상 확인 중';
    const clip = await media('status', { id: ticket.id });
    if (!['ready', 'processing'].includes(clip.state)) {
      throw Error(
        clip.state === 'error'
          ? '영상을 처리할 수 없습니다. 다른 파일을 선택해 주세요.'
          : '서버가 전송을 확인하고 있습니다. 잠시 뒤 다시 확인해 주세요.',
      );
    }
    video = videosByMethod.file = clip;
    b.hidden = true;
    await showVideo();
  } catch (e) {
    b.textContent = upload ? '이어 올리기 · 상태 확인' : '영상 업로드';
    throw e;
  } finally {
    uploading = false;
    syncVideoFields();
  }
}
async function showVideo() {
  const manualReview = video.youtube_id && video.duration == null;
  byId('videoState').textContent = manualReview ? '링크가 등록됐습니다. 영상은 심사 때 확인합니다.' :
    video.state === 'processing'
    ? '전송 완료 · 변환 중에도 지원서를 제출할 수 있습니다.'
    : '영상 연결 완료';
  const host = byId('videoPreview');
  const active = document.createElement('div');
  active.className = 'wm-player';
  host.replaceChildren(active);
  host.hidden = false;
  await player(active, video);
}
function showQaLogin(marker) {
  root.innerHTML = '<section class="wm-paper"><h1>원더몬크 테스트 로그인</h1>' +
    '<p class="wm-gap">채팅에서 받은 숫자 코드를 입력하면 검증용 지원서가 열립니다.</p>' +
    '<form id="qaLogin"><label class="wm-field">일회용 로그인 코드' +
    '<input name="code" type="text" inputmode="numeric" autocomplete="one-time-code" pattern="[0-9]{6,10}" maxlength="10" required></label>' +
    '<div class="wm-actions"><button class="primary" type="submit">로그인하고 테스트 지원서 열기</button></div>' +
    '<p id="qaLoginError" role="alert"></p></form></section>';
  const loginForm = byId('qaLogin');
  loginForm.onsubmit = run(async () => {
    byId('qaLoginError').textContent = '';
    const button = loginForm.querySelector('button');
    if (button.disabled) return;
    button.disabled = true;
    try {
      const token = new FormData(loginForm).get('code');
      const { data, error } = await MONC.sb.auth.verifyOtp({
        email: 'monc-wonder-qa-' + marker + '@example.net', token, type: 'email',
      });
      if (error || !data?.session) {
        byId('qaLoginError').textContent = '코드를 확인해 주세요. 이미 사용했거나 시간이 지난 코드는 다시 발급받아야 합니다.';
        return;
      }
      location.replace(page(program.slug) + '&apply=1');
    } finally {
      button.disabled = false;
    }
  });
}
async function init() {
  const slug = params.get('program') || '', back = byId('backLink');
  const host = slug ? root : byId('courseCohorts');
  if (slug) root.innerHTML = '<p>모집 공고를 불러오는 중입니다.</p>';
  const validInvite = !invite || /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(invite);
  const { data, error } = !validInvite ? { data: [] } : invite
    ? await MONC.sb.rpc('wonder_invite_catalog', { p_slug: slug, p_invite: invite })
    : await MONC.sb.rpc('wonder_catalog', { p_slug: slug });
  if (error) {
    if (servicePending(error)) {
      host.innerHTML = '<p>모집을 준비 중입니다. 일정이 확정되면 이곳에 안내합니다.</p>';
      return;
    }
    host.innerHTML = '<p>모집 일정을 불러오지 못했습니다.</p><button id="retryCatalog">다시 시도</button>';
    byId('retryCatalog').onclick = run(init);
    return;
  }
  if (!slug) {
    const cohorts = data.filter((g) => g.phase === 'draft' || isWonderCourse(g))
      .sort((a, b) => Number(b.open) - Number(a.open));
    if (params.has('apply') && cohorts.length === 1) {
      location.replace(page(cohorts[0].slug) + '&apply=1');
      return;
    }
    host.innerHTML = cohorts.length
      ? '<ul class="wm-list">' + cohorts.map((g) =>
        '<li><div class="wm-line"><a href="' + h(page(g.slug)) + '">' + h(g.name) + '</a><span class="wm-state">' +
        h(stateText(g)) + '</span></div>' +
        (g.phase === 'draft' ? '<p class="hint">지원 전 준비할 내용과 선발 절차를 확인하세요.</p>' :
          '<p class="hint">접수 기간 ' + h(when(g.starts_at, true)) + ' ~ ' + h(when(g.closes_at, true)) + '</p>') + '</li>'
      ).join('') + '</ul>'
      : '<p>다음 기수의 모집 일정은 이곳에 안내합니다.</p>';
    return;
  }
  program = data[0];
  if (!program) {
    root.innerHTML =
      '<section class="wm-paper"><h1>공고를 찾을 수 없습니다</h1><a href="wonder.html">원더몬크 기수별 모집 안내</a></section>';
    return;
  }
  document.title = program.name + ' | MONC';
  const qa = /^wonder-qa-([a-f0-9]{24})$/.exec(slug);
  if (params.has('qa_login') && qa && program.open && p()?.course === 'standalone') {
    showQaLogin(qa[1]);
    return;
  }
  if (program.phase === 'draft') {
    root.innerHTML = '<header class="wm-hero"><p class="wm-kicker">모집 준비 중</p><h1>' + h(program.name) +
      '</h1><p class="prose">접수가 시작되면 이 페이지에서 지원서와 면접 영상을 함께 제출할 수 있습니다.</p></header>' +
      '<section class="wm-paper"><h2>지원 전 준비할 내용</h2><dl class="wm-data">' +
      pair('지원 이력', '승무원 준비 기간과 항공사별 지원 회차, 최종 도달 전형') +
      pair('지원서', '지원 동기, 반복 탈락 원인으로 생각하는 점, 가장 개선하고 싶은 부분, 참여 가능한 요일과 시간대') +
      pair('면접 영상', '질문과 제출 방법은 접수가 시작되면 안내합니다.') +
      pair('선발 절차', '1차 영상면접 → 2차 대면면접 → 최종 선발') + '</dl></section>';
    return;
  }
  if (params.has('apply')) {
    back.href = 'mypage.html';
    back.textContent = '← 마이페이지';
  } else if (isWonderCourse(program)) {
    back.href = 'wonder.html';
    back.textContent = '← 원더몬크';
  }
  landing();
  if (params.has('apply')) await openApplication();
}
run(init)();
