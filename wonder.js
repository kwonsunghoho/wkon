import {
  byId,
  field,
  h,
  isWonderCourse,
  label,
  media,
  notice,
  options,
  page,
  player,
  rpc,
  run,
  servicePending,
  when,
  won,
  ytId,
} from './wonder-common.js?v=20261204-form-steps';
const root = byId('content'), params = new URLSearchParams(location.search);
let program, record, video, ticket, selectedFile, upload, objectUrl, profile;
let saved = '', lastRead = '', timer, writes = Promise.resolve(), editing = false, uploading = false;
const p = () => program.policy;
const pair = (k, v) => '<dt>' + h(k) + '</dt><dd>' + h(v) + '</dd>';
function stateText(g) {
  if (g.open) return '접수 중';
  if (g.phase === 'draft') return '모집 준비 중';
  if (g.phase === 'open') return new Date(g.starts_at).getTime() > Date.now() ? '접수 예정' : '접수 마감';
  return label(g.phase);
}
function receipt() {
  editing = false;
  clearTimeout(timer);
  const a = record;
  root.innerHTML = '<p class="wm-kicker">' + h(program.name) +
    '</p><h1>내 지원 현황</h1><section class="wm-paper"><h2>지원번호 WM-' + h(a.number) + '</h2><dl class="wm-data">' +
    pair('지원서', '제출 완료 · ' + when(a.submitted_at)) + pair('신청비', label(a.entry_pay)) +
    pair('영상', label(a.video?.state)) +
    pair('1차 결과', a.first_result ? label(a.first_result) : '발표 대기') +
    (a.slot ? pair('면접 일정', a.slot.name + ' · ' + when(a.slot.starts_at)) : '') +
    (a.final_result ? pair('최종 결과', label(a.final_result)) : '') +
    (a.final_result === 'passed'
      ? pair('수강료', won(p().tuition) + ' · ' + label(a.tuition_pay)) +
        pair('등록 의사', a.reply ? label(a.reply) : '응답 대기')
      : '') +
    (a.class ? pair('배정 클래스', a.class) : '') + '</dl><p class="hint">' + h(p().bank || '') +
    '</p><div class="wm-actions" id="next"></div></section>';
  const actions = byId('next');
  function button(title, fn) {
    const b = document.createElement('button');
    b.textContent = title;
    b.onclick = run(fn);
    actions.append(b);
  }
  if (a.resubmit_until && Date.parse(a.resubmit_until) > Date.now()) {
    button('영상 보완 제출 · ' + when(a.resubmit_until) + '까지', () => form(true));
  } else if (program.open && p().edit && !a.first_result) button('지원서 수정', () => form(false));
  if (a.slot && a.first_result === 'passed') {
    for (
      const [val, name] of [['attending', '면접 참석 확인'], ['change', '면접 시간 변경 요청'], [
        'declined',
        '면접 불참',
      ]]
    ) {
      button(name, async () => {
        if (!confirm(name + '으로 응답할까요?')) return;
        await respond('interview', val);
      });
    }
  }
  if (a.interview_reply) {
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
function landing() {
  const pol = p();
  root.innerHTML = '<header class="wm-hero"><p class="wm-kicker">' +
    h([pol.project, pol.series].filter(Boolean).join(' · ')) + '</p><h1>' + h(program.name) + '</h1><p class="prose">' +
    h(pol.intro) + '</p><div class="wm-actions"><button class="primary" id="apply">' +
    (program.open ? '지원서 작성하기' : '내 지원 현황 확인') + '</button></div>' + poster(pol.poster) +
    '</header>' +
    '<section class="wm-paper"><div class="wm-line"><h2>트라이아웃 안내</h2><span class="wm-state">' +
    h(stateText(program)) + '</span></div><dl class="wm-data">' +
    pair('지원 기간', when(program.starts_at, true) + ' ~ ' + when(program.closes_at, true) + ' (한국 시간)') +
    pair('지원 자격', '준비 ' + pol.min_months + '개월 이상 · 국내 항공사 지원 ' + pol.min_attempts + '회 이상') +
    pair('선발 전형', '영상면접 → 대면면접') + pair('최종 선발 인원', pol.seats ? pol.seats + '명' : '심사 후 결정') +
    pair('지도자', pol.coach) +
    pair('신청비', won(pol.entry_fee)) +
    pair('교육', (pol.training_start || '일정 미정') + ' 시작 · ' + pol.weeks + '주') +
    pair('수강료', won(pol.tuition)) +
    pair('환급', won(pol.refund) + ' · ' + (pol.refund_rule || '추후 안내')) +
    pair('완주 혜택', '정규반 올케어 ' + pol.care_months + '개월 · ' + (pol.completion_rule || '추후 안내')) +
    '</dl></section><section class="wm-panel"><h2>영상면접 질문</h2><p class="prose">' + h(pol.video_question) +
    '</p><p class="hint">영상 ' + h(pol.video_seconds) + '초 이내 · ' + h(pol.video_mb) + 'MB 이내</p></section>';
  byId('apply').onclick = run(openApplication);
}
async function openApplication() {
  if (!await MONC.requireSession() || !await MONC.requireConsent()) return;
  record = await rpc('start', { program: program.id });
  if (!record) {
    notice('현재 접수 기간이 아닙니다.');
    return;
  }
  if (record.number) {
    receipt();
    return;
  }
  profile = await MONC.getMyProfile();
  form(false);
}
function historyRow(x = {}) {
  const row = document.createElement('div');
  row.className = 'wm-row';
  row.innerHTML = field('국내 항공사', 'airline', x.airline, { placeholder: '예: 대한항공', list: 'pastAirlines' }) +
    field('채용 회차', 'round', x.round, { placeholder: '예: 2026년 상반기' }) +
    field('최종 도달 전형', 'stage', x.stage, { list: 'interviewStages' }) +
    '<button type="button" data-remove>삭제</button>';
  row.querySelector('button').onclick = () => {
    const next = row.nextElementSibling || row.previousElementSibling;
    row.remove();
    changed();
    (next?.querySelector('input') || byId('addHistory')).focus();
  };
  return row;
}
function answers() {
  const f = byId('applyForm');
  if (!f) return {};
  const raw = Object.fromEntries(new FormData(f));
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
  a.history = [...byId('history').children].map((row) =>
    Object.fromEntries([...row.querySelectorAll('input')].map((el) => [el.name, el.value.trim()]))
  ).filter((x) => x.airline || x.round || x.stage);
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
  const count = new Set(complete.map((x) => JSON.stringify([x.airline.toLowerCase(), x.round.toLowerCase()]))).size;
  byId('eligibility').textContent = '작성한 지원 이력 ' + count + '건 · 지원 기준 ' + p().min_attempts + '건';
  byId('pastAirlines').innerHTML = [...new Set(v.history.map((x) => x.airline).filter(Boolean))]
    .map((airline) => '<option value="' + h(airline) + '"></option>').join('');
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
  video = onlyVideo ? null : record.video;
  ticket = null;
  selectedFile = null;
  upload = null;
  uploading = false;
  const a = record.answers || {}, pol = p();
  const steps = ['지원 자격', '지원서 작성', '영상 및 제출'];
  const contact = [
    ['이름', 'name', 'text', 'name'],
    ['연락처', 'phone', 'tel', 'tel'],
    ['이메일', 'email', 'email', 'email'],
  ];
  root.innerHTML = '<h1>' + h(program.name) + (onlyVideo ? ' 영상 보완' : ' 지원서') +
    '</h1>' + (onlyVideo ? '' : '<ol class="wm-steps" aria-label="지원서 진행 단계">' +
    steps.map((title, i) => '<li id="applyStep' + i + '">' + (i + 1) + '. ' + title + '</li>').join('') + '</ol>') +
    '<form id="applyForm" class="wm-application" novalidate>' +
    '<section class="wm-panel" id="eligibilityStep" hidden><h2 tabindex="-1">지원 자격</h2>' +
    '<p class="hint">준비 ' + h(pol.min_months) + '개월 이상 · 국내 항공사 ' + h(pol.min_attempts) + '회 이상 지원</p>' +
    '<div class="wm-grid wm-gap">' +
    field('승무원 준비 기간 (개월)', 'months', a.months, { required: true, type: 'number', min: 0, max: 999 }) +
    '</div><h3 class="wm-gap">국내 항공사 지원 이력</h3><p class="hint" id="eligibility"></p>' +
    '<div id="history"></div><datalist id="pastAirlines"></datalist>' +
    '<datalist id="interviewStages"><option value="서류"><option value="영상면접"><option value="대면면접"><option value="최종면접"></datalist>' +
    '<button type="button" id="addHistory">지원 이력 추가</button></section>' +
    '<section class="wm-panel" id="details" hidden><h2 tabindex="-1">지원서 작성</h2><div class="wm-grid">' +
    field('원더몬크 지원 동기', 'motive', a.motive, { required: true, long: true }) +
    field('반복 탈락 원인으로 생각하는 점', 'difficulty', a.difficulty, { required: true, long: true }) +
    field('가장 개선하고 싶은 부분', 'improve', a.improve, { required: true, long: true }) +
    field('참여 가능한 요일·시간대', 'availability', a.availability, { required: true, placeholder: '예: 평일 저녁, 토요일 오전' }) +
    (pol.questions || []).map((q, i) => field(q, 'q' + i, a.extra?.[q], { long: true, required: true })).join('') +
    '<label class="wm-field"><span>MONC 수강 경험</span><select name="returning" required>' +
    options([['', '선택'], ['있음', '있음'], ['없음', '없음']], a.returning) + '</select></label>' +
    '</div><details class="wm-setting"' + (contact.every(([, k]) => a[k] || profile?.[k]) ? '' : ' open') +
    '><summary>이름·연락처·이메일</summary><div class="wm-grid">' +
    contact.map(([title, key, type, autocomplete]) =>
      field(title, key, a[key] || profile?.[key], { required: true, type, autocomplete })).join('') +
    '</div></details></section>' +
    '<div id="videoStep" hidden><section class="wm-panel"><h2 tabindex="-1">영상면접</h2><p class="prose">' + h(pol.video_question) +
    '</p><p class="hint">최대 ' + h(pol.video_seconds) + '초 · ' + h(pol.video_mb) + 'MB</p>' +
    (pol.methods.includes('file')
      ? '<label class="wm-field"><span>영상 파일</span><input type="file" id="file" accept="video/*,.mov,.mp4,.webm"></label><video class="wm-local" id="local" controls playsinline hidden></video><progress id="progress" max="100" value="0" hidden></progress><button type="button" id="sendFile" hidden>영상 업로드</button>'
      : '') +
    (pol.methods.includes('youtube')
      ? '<label class="wm-field"><span>YouTube 일부 공개 링크</span><input id="youtube" type="url" placeholder="https://youtu.be/…"></label><button type="button" id="checkLink">링크 확인</button>'
      : '') +
    '<p id="videoState" class="hint" role="status"></p><div id="videoPreview" hidden></div></section>' +
    '<section class="wm-panel"><h2>제출 확인</h2>' +
    (onlyVideo ? '' : field('신청비 입금자명', 'payer', a.payer, { required: true }) + '<p class="prose">' + h(pol.bank) + '</p>') +
    '<p class="prose">' + h(pol.consent) +
    '</p><p class="hint">영상은 업로드 후 ' + h(pol.retention_days) + '일, 지원 기록은 기수·개인 활동 종료 후 ' +
    h(pol.record_days) +
    '일 동안 보관합니다.</p><label class="choice"><input type="checkbox" id="agree" required>개인정보와 영상의 심사·교육 이용에 동의합니다.</label></section></div>' +
    '<p id="stepError" role="alert"></p><div class="wm-bar"><button type="button" id="stepBack">이전</button>' +
    '<button type="submit" id="stepNext" class="primary">다음</button><button type="button" id="draft">임시 저장</button>' +
    '<span id="saveStatus" class="hint" role="status"></span></div></form><dialog id="preview"><h2>제출 전 확인</h2><div id="summary"></div><div class="wm-actions"><button id="back">다시 작성</button><button class="primary" id="submit">최종 제출</button></div><p id="submitError" role="alert"></p></dialog>';
  const list = byId('history');
  const panels = ['eligibilityStep', 'details', 'videoStep'].map(byId);
  const stepError = byId('stepError');
  let step = 0;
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
      if (Number(data.months) < pol.min_months) return '승무원 준비 기간은 ' + pol.min_months + '개월 이상이어야 합니다.';
      if (data.history.some((x) => !x.airline || !x.round || !x.stage)) return '입력한 지원 이력의 빈칸을 채워 주세요.';
      const unique = new Set(data.history.map((x) => JSON.stringify([x.airline.toLowerCase(), x.round.toLowerCase()])));
      if (unique.size !== data.history.length) return '같은 항공사의 같은 채용 회차는 한 번만 적어 주세요.';
      if (unique.size < pol.min_attempts) return '지원 이력을 ' + pol.min_attempts + '건 이상 작성해 주세요.';
    }
    if (i === 1 && (!/^[0-9+() -]{8,22}$/.test(data.phone) || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(data.email))) {
      byId('details').querySelector('details').open = true;
      return '연락처와 이메일을 확인해 주세요.';
    }
    return '';
  }
  function stepInputs(i) {
    return [...panels[i].querySelectorAll('input, select, textarea')];
  }
  byId('stepBack').onclick = () => showStep(step - 1);
  for (const x of (a.history?.length ? a.history : pol.min_attempts ? [{}] : [])) list.append(historyRow(x));
  byId('addHistory').onclick = () => {
    const row = historyRow();
    list.append(row);
    row.querySelector('input').focus();
    changed();
  };
  byId('applyForm').oninput = changed;
  byId('applyForm').onchange = changed;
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
      if (uploading) return;
      selectedFile = byId('file').files[0];
      ticket = null;
      upload = null;
      if (!selectedFile) return;
      if (selectedFile.size > pol.video_mb * 1048576) {
        selectedFile = null;
        throw Error('파일 크기 제한을 확인해 주세요.');
      }
      if (objectUrl) URL.revokeObjectURL(objectUrl);
      objectUrl = URL.createObjectURL(selectedFile);
      const local = byId('local');
      local.src = objectUrl;
      local.hidden = false;
      byId('sendFile').hidden = false;
      byId('sendFile').textContent = '영상 업로드';
      byId('videoState').textContent = '선택한 파일을 확인하고 업로드해 주세요.';
    });
  }
  if (byId('sendFile')) byId('sendFile').onclick = run(sendFile);
  if (byId('youtube') && video?.youtube_id) byId('youtube').value = 'https://youtu.be/' + video.youtube_id;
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
    if (selectedFile && !byId('sendFile').hidden) throw Error('선택한 영상의 업로드를 완료해 주세요.');
    const url = byId('youtube')?.value.trim();
    if (url && (!video?.youtube_id || ytId(url) !== video.youtube_id)) await checkLink();
    if (!video?.id) throw Error('영상을 업로드하거나 링크를 확인해 주세요.');
    if (!record.number) {
      await queueDraft();
    }
    byId('summary').innerHTML = '<dl class="wm-data">' + pair('이름', data.name) + pair('연락처', data.phone) +
      pair('이메일', data.email) + pair('준비 기간', data.months + '개월') +
      pair('지원 이력', data.history.map((x) => [x.airline, x.round, x.stage].join(' · ')).join(' / ')) +
      pair('지원 동기', data.motive) + pair('탈락 원인', data.difficulty) + pair('개선 목표', data.improve) +
      pair('참여 시간', data.availability) + pair('수강 경험', data.returning) + pair('입금자명', data.payer) +
      Object.entries(data.extra || {}).map(([k, v]) => pair(k, v)).join('') +
      pair('영상', video.youtube_id ? '확인된 YouTube 링크' : label(video.state)) + '</dl>';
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
        answers: onlyVideo ? record.answers : answers(),
        video: video.id,
        revision: record.revision,
        expected_version: record.version,
        consent: byId('agree').checked,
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
  else if (!record.number && a.months != null && a.months !== '') {
    const data = answers();
    while (firstStep < 2 && stepInputs(firstStep).every((input) => input.validity.valid) && !stepProblem(firstStep, data)) {
      firstStep++;
    }
    if (Object.keys(a).length) byId('saveStatus').textContent = '저장한 내용 불러옴';
  }
  showStep(firstStep, false);
  if (video) showVideo().catch((e) => notice(e.message, true));
}
async function checkLink() {
  const id = ytId(byId('youtube').value.trim());
  if (!id) throw Error('올바른 YouTube 영상 링크를 입력해 주세요.');
  video = await media('youtube', { app: record.id, youtube_id: id });
  selectedFile = null;
  if (byId('sendFile')) byId('sendFile').hidden = true;
  await showVideo();
}
async function sendFile() {
  if (!selectedFile) return;
  const b = byId('sendFile'), progress = byId('progress'), f = selectedFile;
  const duration = byId('local').duration;
  if (Number.isFinite(duration) && duration > p().video_seconds + .5) throw Error('영상 길이 제한을 확인해 주세요.');
  uploading = true;
  byId('file').disabled = true;
  if (byId('checkLink')) byId('checkLink').disabled = true;
  try {
    if (!window.tus) throw Error('업로드 도구를 불러오지 못했습니다. 새로고침해 주세요.');
    if (!ticket) ticket = await media('prepare', { app: record.id, bytes: f.size });
    progress.hidden = false;
    await new Promise((resolve, reject) => {
      if (!upload) {
        upload = new tus.Upload(f, {
          uploadUrl: ticket.upload_url,
          chunkSize: 12 * 1024 * 1024,
          retryDelays: [0, 1000, 3000, 5000],
          storeFingerprintForResuming: false,
          onProgress: (n, total) => {
            progress.value = Math.round(n / total * 100);
            byId('videoState').textContent = '업로드 ' + progress.value + '%';
          },
        });
      }
      upload.options.onError = () => reject(Error('전송이 중단됐습니다. 이어 올리기를 눌러 주세요.'));
      upload.options.onSuccess = resolve;
      upload.start();
    });
    video = await media('status', { id: ticket.id });
    if (!['ready', 'processing'].includes(video.state)) {
      throw Error(
        video.state === 'error'
          ? '영상을 처리할 수 없습니다. 다른 파일을 선택해 주세요.'
          : '서버가 전송을 확인하고 있습니다. 잠시 뒤 다시 확인해 주세요.',
      );
    }
    if (byId('youtube')) byId('youtube').value = '';
    b.hidden = true;
    await showVideo();
  } catch (e) {
    b.textContent = '이어 올리기 · 상태 확인';
    throw e;
  } finally {
    uploading = false;
    byId('file').disabled = false;
    if (byId('checkLink')) byId('checkLink').disabled = false;
  }
}
async function showVideo() {
  byId('videoState').textContent = video.state === 'processing'
    ? '전송 완료 · 변환 중에도 지원서를 제출할 수 있습니다.'
    : '영상 연결 완료';
  const host = byId('videoPreview');
  host.className = 'wm-player';
  host.hidden = false;
  await player(host, video);
}
async function init() {
  const slug = params.get('program') || '', back = byId('backLink');
  const host = slug ? root : byId('courseCohorts');
  if (slug) root.innerHTML = '<p>모집 공고를 불러오는 중입니다.</p>';
  const { data, error } = await MONC.sb.rpc('wonder_catalog', { p_slug: slug });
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
