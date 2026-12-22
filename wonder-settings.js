import {
  byId,
  field,
  h,
  isoKst,
  isWonderCourse,
  label,
  localKst,
  media,
  notice,
  options,
  page,
  rpc,
  run,
  when,
} from './wonder-common.js';
import { careServices } from './wonder-services.js';
import { applicationFieldLabel, applicationFieldLabels } from './wonder-form-fields.js';
import { downloadInterviewContacts } from './wonder-roster-export.js';
function rubricEditor(initial) {
  const rows = byId('rubricRows'), add = byId('addCriterion');
  function append(item, focus = false) {
    const row = document.createElement('div');
    row.className = 'wm-row wm-rubric-row';
    row.innerHTML = field('평가 항목명', 'criterion', item.label, { placeholder: '예: 전달력' }) +
      field('배점', 'criterion_score', item.max, { type: 'number', min: 1, max: 999 }) +
      '<button type="button" aria-label="평가 항목 삭제">삭제</button>';
    row.querySelector('button').onclick = () => {
      row.remove();
      add.focus();
    };
    rows.append(row);
    if (focus) row.querySelector('input').focus();
  }
  for (const item of initial) append(item);
  add.onclick = () => append({ max: 10 }, true);
  return () => {
    const rubric = [], names = new Set();
    for (const row of rows.children) {
      const [name, score] = row.querySelectorAll('input');
      const label = name.value.trim();
      if (!label && !score.value) continue;
      if (!label || label.length > 100 || !score.value || names.has(label)) {
        (label && !score.value ? score : name).focus();
        throw Error(names.has(label) ? '같은 심사 항목을 한 번만 입력해 주세요.' : '평가 항목명과 배점을 확인해 주세요.');
      }
      names.add(label);
      rubric.push({ label, max: score.valueAsNumber });
    }
    return rubric;
  };
}

function questionEditor(initial) {
  const rows = byId('questionRows'), add = byId('addQuestion');
  function append(question = '', focus = false) {
    const row = document.createElement('div');
    row.className = 'wm-row wm-question-row';
    row.innerHTML = field('추가 문항 내용', 'question', question, { long: true }) +
      '<button type="button" aria-label="추가 문항 삭제">삭제</button>';
    const input = row.querySelector('textarea');
    input.rows = 2;
    input.maxLength = 200;
    row.querySelector('button').onclick = () => {
      const next = row.nextElementSibling || row.previousElementSibling;
      row.remove();
      (next?.querySelector('textarea') || add).focus();
    };
    rows.append(row);
    if (focus) input.focus();
  }
  for (const question of initial) append(question);
  add.onclick = () => append('', true);
}

export function formSettings(host, { program }, refresh, scoring) {
  const title = scoring ? '심사 항목 설정' : '지원서 수정';
  const c = program.policy;
  const defaults = applicationFieldLabels(c);
  host.innerHTML = '<section class="wm-panel wm-form-settings"><h2>' + title + '</h2><form id="formSettings">' +
    (scoring
      ? '<p class="hint wm-gap">심사표 항목의 이름과 배점을 입력하세요. 심사가 저장되기 전에는 접수된 지원서에도 적용됩니다.</p>' +
        '<div id="rubricRows"></div><button type="button" id="addCriterion">평가 항목 추가</button>'
      : '<h3 class="wm-gap">기본 항목 수정</h3><p class="hint">지원자에게 보이는 문구를 바꿀 수 있습니다.</p>' +
        '<div class="wm-grid wm-gap">' + Object.entries(defaults).map(([key, label]) =>
          field(label, 'label_' + key, applicationFieldLabel(c, defaults, key), { required: true })).join('') + '</div>' +
        '<h3 class="wm-gap">추가 문항</h3><p class="hint">추가 문항은 지원자가 필수로 답합니다.</p>' +
        '<div id="questionRows"></div><button type="button" id="addQuestion">문항 추가</button>' +
        '<label class="choice wm-gap"><input type="checkbox" name="edit"' + (c.edit ? ' checked' : '') +
        '>마감 전 지원자가 제출한 지원서를 수정할 수 있게 허용</label>') +
    '<div class="wm-actions"><button type="submit" class="primary">저장</button></div></form></section>';
  const readRubric = scoring ? rubricEditor(c.rubric || []) : null;
  const form = byId('formSettings');
  if (!scoring) {
    questionEditor(c.questions || []);
    for (const key of Object.keys(defaults)) form.elements.namedItem('label_' + key).maxLength = 100;
  }
  const save = form.querySelector('button[type="submit"]');
  form.onsubmit = run(async () => {
    if (save.disabled) return;
    const d = new FormData(form);
    const changes = scoring ? { rubric: readRubric() }
      : {
        labels: Object.fromEntries(Object.entries(defaults).flatMap(([key, label]) => {
          const value = d.get('label_' + key).trim();
          return value && value !== label ? [[key, value]] : [];
        })),
        questions: d.getAll('question').map((question) => question.trim()).filter(Boolean),
        edit: d.has('edit'),
      };
    save.disabled = true;
    try {
      const result = await rpc(scoring ? 'scoring_settings' : 'application_settings', {
        program: program.id, revision: program.revision, ...changes,
      });
      await refresh();
      notice(scoring && result.updated
        ? '심사 항목을 저장했습니다. 접수된 지원서 ' + result.updated + '건에 적용했습니다.'
        : scoring && result.started
          ? '심사 항목을 저장했습니다. 이후 제출부터 적용됩니다.'
          : scoring ? '심사 항목 설정을 저장했습니다.' : '지원서 수정 내용을 저장했습니다.');
    } finally {
      save.disabled = false;
    }
  });
}

export function settings(host, desk, refresh) {
  const g = desk.program, c = g.policy, compact = c.min_years != null;
  const text = (k, title, long = false) => field(title, k, c[k], { long });
  const num = (k, title, min = 0, max = 99999999) => field(title, k, c[k], { type: 'number', min, max });
  const dt = (k, title, val) => field(title, k, localKst(val), { type: 'datetime-local' });
  const section = (title, body, open = false) =>
    '<details class="wm-setting"' + (open ? ' open' : '') + '><summary>' + title + '</summary>' + body + '</details>';
  const grid = (body) => '<div class="wm-grid">' + body + '</div>';
  const choice = (k, title, checked) =>
    '<label class="choice"><input type="checkbox" name="' + k + '"' + (checked ? ' checked' : '') +
    '>' + title + '</label>';
  const schedule = grid(
    field('모집 프로그램명', 'name', g.name, { required: true }) +
    '<label class="wm-field"><span>모집 상태</span><select name="phase">' +
    options(['draft', 'open', 'closed', 'reviewing', 'finished'].map((k) => [k, k === 'draft' ? '준비 중' : label(k)]),
      g.phase) + '</select></label>' +
    dt('starts_at', '접수 시작 (한국 시간)', g.starts_at) + dt('closes_at', '접수 마감 (한국 시간)', g.closes_at) +
    text('intro', '모집 소개', true)
  );
  const intake = grid(
    '<label class="wm-field"><span>지원서 방식</span><select name="intake_type">' +
    options([['months', '개월 수와 채용 회차'], ['years', '준비 햇수와 항공사별 횟수']], c.min_years != null ? 'years' : 'months') +
    '</select></label>' +
    '<div id="intakeMonths">' + num('min_months', '최소 준비 기간 (개월)') + '</div>' +
    '<div id="intakeYears">' + field('최소 준비 햇수', 'min_years', c.min_years ?? 1, { type: 'number', min: 1, max: 99 }) + '</div>' +
    num('min_attempts', '국내 항공사 최소 지원 횟수') +
    num('entry_fee', '신청비 (원)') + text('bank', '입금 계좌·확인 안내', true)
  );
  const videoReview = grid(
    text('video_question', compact ? '영상 제출 추가 안내 (선택)' : '영상면접 질문', true) +
    num('video_seconds', '영상 최대 길이 (초)', 1, 9999) +
    num('video_mb', '영상 최대 용량 (MB)', 1, 9999)
  ) + choice('file', '직접 업로드 허용', c.methods?.includes('file')) +
    choice('youtube', 'YouTube 일부 공개 링크 허용', c.methods?.includes('youtube'));
  const privacy = grid(
    text('consent', '심사·교육 이용 동의문', true) + num('retention_days', '영상 보관 일수', 1, 9999) +
    num('record_days', '기수·개인 활동 종료 후 지원 기록 보관 일수', 1, 9999)
  );
  const training = grid(
    field('교육 시작일', 'training_start', c.training_start, { type: 'date' }) + num('weeks', '교육 주수', 1, 52) +
    field('커리큘럼 (한 줄에 한 항목)', 'curriculum', Array.isArray(c.curriculum) ? c.curriculum.join('\n') : '', { long: true }) +
    num('tuition', compact ? '참가비 (원)' : '수강료 (원)') + num('refund', '조건 충족 시 환급액 (원)') +
    text('refund_rule', compact ? '완주 기준·지급 일정' : '환급 조건·지급 일정', true) +
    num('care_months', compact ? '몬크 케어 이용 개월' : '올케어 이용 개월', 1, 60) +
    text('completion_rule', '완주 기준·혜택 범위', true)
  );
  const extras = grid(
    '<label class="wm-field"><span>홈페이지 교육 과정</span><select name="course">' +
    options([['wondermonc', '원더몬크'], ['standalone', '별도 모집']],
      isWonderCourse(g) ? 'wondermonc' : 'standalone') + '</select></label>' +
    '<label class="wm-field"><span>모집 준비 중 공개 범위</span><select name="share_preview">' +
    options([['hidden', '비공개'], ['link', '지원 링크로만 공개'], ['course', '원더몬크 교육과정 목록과 지원 링크에 공개']],
      c.share_preview === true ? 'link' : c.share_preview === 'course' ? 'course' : 'hidden') + '</select></label>' +
    text('project', '프로젝트명') + text('series', '프로그램·기수') + text('coach', compact ? '면접관' : '지도자') +
    text('poster', '모집 포스터 주소 (HTTPS)') +
    '<label class="wm-field"><span>모집 포스터 파일</span><input type="file" id="posterFile" accept="image/jpeg,image/png,image/webp"></label>' +
    num('seats', '최종 선발 인원 (심사 후 결정 가능)', 1)
  ) + choice('email_enabled', '안내를 이메일로도 발송', c.email_enabled);
  const care = (desk.allcare_available === false
    ? '<p class="hint">정규반 권한 연결 준비 중입니다. 아래 설정을 저장하고 수강생의 완주를 기록할 수 있습니다.</p>'
    : '') + grid(
    '<label class="wm-field"><span>완주 승인 후 올케어 시작</span><select name="care_mode">' +
    options([['manual', '개인별 시작일 지정'], ['approval', '완주 승인 당일'], ['next', '완주 승인 다음 날'],
      ['date', '기수 지정일']], c.care_mode || 'manual') + '</select></label>' +
    field('올케어 기수 지정일', 'care_start', c.care_start, { type: 'date' }) +
    (g.slug === 'wonder-1' ? '<p class="hint">주간 미션은 다음 수업 전날 23:59에 마감합니다. 마지막 주는 마지막 수업 6일 뒤 23:59까지입니다.</p>' : field(
      '주간 미션 마감 (1주차부터 한 줄에 한국 시각 YYYY-MM-DDTHH:mm)',
      'report_deadlines',
      (c.report_deadlines || []).map(localKst).join('\n'),
      { long: true },
    )) +
    '<label class="wm-field"><span>연결할 기존 정규반 올케어 수업</span><select name="care_course">' +
    options([['', '수업 선택'], ...desk.courses.map((x) => [x.id, x.name])], c.care_course) +
    '</select></label>') +
    '<details><summary>서비스별 올케어 이용 범위</summary><p class="hint">개월 수를 비우면 전체 올케어 기간을 적용합니다. 0은 혜택 제외입니다. 개별 수업은 기존 수강 관리에서 연결할 수업을 선택하세요.</p>' +
    careServices.map(([k, title]) =>
      '<div class="wm-grid">' +
      field(title + ' 이용 개월', 'months_' + k, c.care_services?.[k]?.months ?? '', {
        type: 'number',
        min: 0,
        max: 60,
      }) +
      (!['lecture', 'challenge'].includes(k)
        ? '<label class="wm-field"><span>' + title + ' 연결 수업</span><select name="course_' + k + '">' +
          options([['', '기본 서비스'], ...desk.courses.map((x) => [x.id, x.name])], c.care_services?.[k]?.course) +
          '</select></label>'
        : '') +
      '</div>'
    ).join('') + '</details>';
  host.innerHTML = '<section class="wm-panel"><div class="wm-line"><h2>모집 공고 설정</h2><div class="wm-actions"><a href="' +
    h(page(g.slug)) + '">지원 링크 열기</a><button type="button" id="copyLink">지원 링크 복사</button></div></div>' +
    '<p class="hint">접수 일정부터 정하세요. 작성 중에는 준비 중 상태로 저장할 수 있습니다.</p>' +
    '<div class="wm-actions"><a class="wm-btn" data-desk-view="application-settings" href="?program=' + h(g.id) +
    '&amp;tab=application-settings">지원서 수정</a><a id="scoringSettingsLink" class="wm-btn" data-desk-view="scoring" href="?program=' +
    h(g.id) + '&amp;tab=scoring">심사 항목 설정</a></div>' +
    '<form id="config" class="wm-settings">' +
    section('접수 일정과 공고', schedule, true) +
    section('지원 조건과 신청비', intake) +
    section('영상면접과 심사', videoReview) +
    section('심사 동의와 자료 보관', privacy) +
    section('교육 일정과 환급 안내', training) +
    section('정원·공개 범위 등 추가 설정', extras) +
    section('교육 운영과 올케어 연결', care) +
    '<div class="wm-actions"><button class="primary">모집 설정 저장</button></div></form></section>' +
    '<details class="wm-panel wm-setting"><summary>다음 기수 개설</summary><form id="clone"><div class="wm-grid">' +
    field('새 기수 이름', 'name', '', { required: true }) +
    field('지원 링크에 쓸 영문·숫자 이름', 'slug', '', { required: true }) +
    '</div><button>설정 복사해 개설</button></form></details>' +
    '<details class="wm-panel wm-setting"><summary>자료 보관 관리</summary><p class="hint">종료된 기수의 보관 기간이 지난 기록을 확인합니다.</p><div class="wm-actions"><button id="expiry">만료된 지원 기록 확인</button><button id="cleanup">만료 영상 정리</button></div><div id="expiryResult" aria-live="polite"></div></details>';
  const config = byId('config');
  const intakeType = config.elements.intake_type;
  function renderIntakeType() {
    const years = intakeType.value === 'years';
    byId('intakeYears').hidden = !years;
    byId('intakeMonths').hidden = years;
    config.elements.min_years.disabled = !years;
    config.elements.min_months.disabled = years;
  }
  intakeType.onchange = renderIntakeType;
  renderIntakeType();
  const reveal = (input) => {
    for (let detail = input.closest('details'); detail; detail = detail.parentElement.closest('details')) detail.open = true;
  };
  config.addEventListener('invalid', (event) => reveal(event.target), true);
  byId('copyLink').onclick = run(async () => {
    await navigator.clipboard.writeText(new URL(page(g.slug), location.href).href);
    notice('지원 링크를 복사했습니다.');
  });
  config.onsubmit = run(async () => {
    const d = new FormData(config), v = (k) => String(d.get(k) || '').trim(), policy = { ...c };
    if (v('phase') === 'open') {
      const missing = [
        'starts_at', 'closes_at', ...(v('intake_type') !== 'years' || Number(v('entry_fee')) ? ['bank'] : []),
        ...(v('intake_type') !== 'years' ? ['video_question'] : []), 'video_seconds', 'video_mb',
        'consent', 'retention_days', 'record_days', 'training_start', 'refund', 'refund_rule', 'completion_rule',
      ].find((name) => !v(name));
      if (missing) {
        const input = config.elements[missing];
        reveal(input);
        input.focus();
        notice('접수 전에 ‘' + input.labels[0].textContent.trim() + '’ 항목을 설정해 주세요.', true);
        return;
      }
      if (!d.has('file') && !d.has('youtube')) {
        const input = config.elements.file;
        reveal(input);
        input.focus();
        notice('영상 제출 방법을 하나 이상 선택해 주세요.', true);
        return;
      }
    }
    for (
      const k of [
        'project',
        'series',
        'coach',
        'intro',
        'poster',
        'bank',
        'consent',
        'video_question',
        'training_start',
        'refund_rule',
        'completion_rule',
        'care_course',
      ]
    ) policy[k] = v(k) || null;
    policy.course = v('course');
    policy.care_mode = v('care_mode');
    policy.care_start = policy.care_mode === 'date' ? v('care_start') || null : null;
    const services = {};
    for (const [k] of careServices) {
      const months = v('months_' + k), course = v('course_' + k);
      if (months !== '' || course) {
        services[k] = { months: months === '' ? null : Number(months), course: course || null };
      }
    }
    if (Object.keys(services).length) policy.care_services = services;
    else delete policy.care_services;
    for (
      const k of [
        'seats',
        'min_months',
        'min_attempts',
        'entry_fee',
        'tuition',
        'refund',
        'retention_days',
        'record_days',
        'video_seconds',
        'video_mb',
        'weeks',
        'care_months',
      ]
    ) policy[k] = v(k) === '' ? null : Number(v(k));
    if (v('intake_type') === 'years') {
      if (!v('min_years')) {
        reveal(config.elements.min_years);
        config.elements.min_years.focus();
        throw Error('최소 준비 햇수를 입력해 주세요.');
      }
      policy.min_years = Number(v('min_years'));
      policy.min_months = c.min_months;
    } else {
      delete policy.min_years;
    }
    const curriculum = v('curriculum').split('\n').map((x) => x.trim()).filter(Boolean);
    if (curriculum.length) policy.curriculum = curriculum;
    else delete policy.curriculum;
    if (v('phase') === 'open' && !policy.rubric?.length) {
      byId('scoringSettingsLink').focus();
      throw Error('심사 항목 설정에서 평가 항목을 추가해 주세요.');
    }
    policy.report_deadlines = g.slug === 'wonder-1' ? c.report_deadlines : v('report_deadlines').split('\n').map((x) => x.trim()).filter(Boolean).map(isoKst);
    policy.methods = ['file', 'youtube'].filter((k) => d.has(k));
    policy.share_preview = v('share_preview') === 'course' ? 'course' : v('share_preview') === 'link';
    if (policy.share_preview === 'course' && policy.course !== 'wondermonc') {
      reveal(config.elements.share_preview);
      throw Error('교육과정 목록에 공개하려면 홈페이지 교육 과정에서 원더몬크를 선택해 주세요.');
    }
    policy.email_enabled = d.has('email_enabled');
    if (v('phase') === 'open' && g.phase !== 'open' && !confirm('이 공고와 운영 조건을 공개할까요?')) return;
    const poster = byId('posterFile').files[0];
    if (poster) {
      const ext = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' }[poster.type];
      if (!ext || poster.size > 8 * 1024 * 1024) throw Error('8MB 이하의 JPG·PNG·WebP 포스터를 선택해 주세요.');
      const bucket = MONC.sb.storage.from('lecture-images'),
        key = 'wonder/' + g.id + '/' + crypto.randomUUID() + '.' + ext;
      const uploaded = await bucket.upload(key, poster, { contentType: poster.type, upsert: false });
      if (uploaded.error) throw Error('포스터를 올리지 못했습니다. 파일을 확인해 주세요.');
      policy.poster = bucket.getPublicUrl(key).data.publicUrl;
      byId('config').elements.poster.value = policy.poster;
      byId('posterFile').value = '';
    }
    await rpc('settings', {
      program: g.id,
      revision: g.revision,
      phase: v('phase'),
      name: v('name'),
      policy,
      starts_at: isoKst(v('starts_at')),
      closes_at: isoKst(v('closes_at')),
    });
    await refresh();
    notice('모집 설정을 저장했습니다.');
  });
  byId('clone').onsubmit = run(async () => {
    const d = new FormData(byId('clone'));
    const id = await rpc('clone', { program: g.id, ...Object.fromEntries(d) });
    location.href = 'wonder-desk.html?program=' + encodeURIComponent(id) + '&tab=settings';
  });
  byId('cleanup').onclick = run(async () => {
    const { removed } = await media('cleanup', {});
    notice('만료된 영상 ' + removed + '건을 정리했습니다.');
  });
  byId('expiry').onclick = run(async () => {
    const preview = await rpc('retention_preview', { program: g.id });
    byId('expiryResult').innerHTML = '<p>보관 기간이 지난 지원 기록 ' + preview.count + '건</p>' +
      (preview.count ? '<button id="purge">확인한 기록 삭제</button>' : '');
    if (preview.count) {
      byId('purge').onclick = run(async () => {
        if (!confirm('지원 기록 ' + preview.count + '건과 연결된 원더몬크 심사·주간 미션를 영구 삭제할까요?')) return;
        const result = await rpc('retention_purge', { program: g.id, check: preview.check });
        await refresh();
        notice(result.count + '건을 삭제했습니다.');
      });
    }
  });
}
export function reviewers(host, desk, refresh) {
  const g = desk.program;
  const jointVideo = g.policy.joint_video_review === true;
  host.innerHTML = '<section class="wm-panel"><h2>심사위원 배정</h2><ul class="wm-list">' +
    desk.reviewers.map((r) =>
      '<li class="wm-line"><span>' + h(r.name) + ' · 완료 ' + r.finished + ' / ' + r.assigned + '명 (' +
      (r.assigned ? Math.round(r.finished * 100 / r.assigned) : 0) + '%)</span>' +
      '<button type="button" data-remove-reviewer="' + h(r.id) + '" aria-label="' + h(r.name) +
      ' 심사위원 배정 해제">배정 해제</button></li>'
    ).join('') + '</ul>' + (!desk.reviewers.length ? '<p>지정된 심사위원이 없습니다.</p>' : '') +
    '<form id="find" class="wm-row">' +
    field('회원 이름 또는 이메일', 'query', '', { required: true }) +
    '<button>회원 찾기</button></form><ul id="matches" class="wm-list"></ul>' +
    (jointVideo ? '<p class="hint">접수 완료된 지원자는 등록된 심사위원 모두에게 배정됩니다.</p>' :
      '<button id="distribute">미배정 지원자 균등 배정</button>') + '</section>';
  host.querySelectorAll('[data-remove-reviewer]').forEach((button) => {
    button.onclick = run(async () => {
      const member = button.dataset.removeReviewer;
      const reviewer = desk.reviewers.find((r) => r.id === member);
      if (!confirm(reviewer.name + '님의 이 기수 심사 배정을 해제할까요?\n' +
        '저장한 평가는 보관되고 현재 합산 점수에서 제외됩니다.')) return;
      const result = await rpc('reviewer_remove', { program: g.id, member });
      await refresh();
      notice(result.removed ? '심사위원 배정을 해제했습니다.' : '이미 배정이 해제됐습니다.');
    });
  });
  byId('find').onsubmit = run(async () => {
    const found = await rpc('people', { query: new FormData(byId('find')).get('query') });
    const list = byId('matches');
    list.innerHTML = found.length
      ? found.map((m) =>
        '<li><button data-member="' + h(m.id) + '">' + h(m.name || '회원') + ' · ' + h(m.email) +
        ' 심사위원 지정</button></li>'
      ).join('')
      : '일치하는 회원이 없습니다.';
    list.querySelectorAll('button').forEach((b) =>
      b.onclick = run(async () => {
        await rpc('reviewer', { program: g.id, member: b.dataset.member });
        await refresh();
        notice('심사위원을 지정했습니다.');
      })
    );
  });
  const distribute = byId('distribute');
  if (distribute) distribute.onclick = run(async () => {
    const r = await rpc('distribute', { program: g.id });
    await refresh();
    notice('미배정 ' + r.count + '명을 나누어 배정했습니다.');
  });
}
function teacherPicker(group, reviewers) {
  const current = group.teachers || [];
  const selected = new Set(current.map((r) => r.id));
  const people = new Map([...reviewers, ...current].map((r) => [r.id, r.name]));
  return `<fieldset class="wm-teachers">
    <legend>담당 선생님 <output aria-live="polite">${selected.size}명 선택</output></legend>
    <div>${Array.from(people, ([id, name]) =>
      `<label><input type="checkbox" name="teachers" value="${h(id)}"${selected.has(id) ? ' checked' : ''}>${h(name)}</label>`
    ).join('') || '이 기수에 등록된 선생님이 없습니다.'}</div>
    <p>출결·수업 기록 담당자를 모두 선택하세요.<br>원더로그·소재 권한은 별도입니다.</p>
  </fieldset>`;
}
export function groups(host, desk, refresh, kind) {
  const g = desk.program, isSlot = kind === 'slot', title = isSlot ? '면접 시간' : '클래스';
  const groups = desk.groups.filter((x) => x.kind === kind);
  const fixed = !isSlot && g.slug === 'wonder-1' && !!desk.placements;
  const planned = x => desk.rows.filter(a => a.planned === x.id);
  const members = (x) => desk.rows.filter((a) => (isSlot ? a.slot_id : a.class_id) === x.id);
  host.innerHTML = '<section class="wm-panel"><h2>' + title + '</h2>' +
    (isSlot ? '' : '<a class="wm-btn" data-desk-view="class-list" href="?program=' + h(g.id) + '&amp;tab=class-list">반별 명단으로 돌아가기</a>') +
    '<ul class="wm-list">' +
    groups.map((x) =>
      '<li><button data-group="' + h(x.id) + '">' + h(x.name) + '</button> ' +
      (x.capacity ? '잔여 ' + (x.capacity - members(x).length - planned(x).length) + ' / ' + h(x.capacity) + '석' : '정원 미정') +
      ' · ' + h(x.schedule?.time || when(x.starts_at)) +
      (isSlot ? '' : '<div class="wm-class-staff">담당 · ' + h(x.teachers?.map((r) => r.name).join(', ') || '미지정') + '</div>') +
      (planned(x).length ? '<details><summary>가배정 ' + planned(x).length + '명</summary>' +
        planned(x).map(a => '<p>' + h(String(a.seq).padStart(2,'0')) + '번 · ' + h(a.name) + '</p>').join('') + '</details>' : '') +
      '<details><summary>배정 명단 ' + members(x).length + '명</summary>' + members(x).map((a) =>
        '<p>' + (a.seq ? h(String(a.seq).padStart(2,'0')) + '번' : 'WM-' + h(a.number)) + ' · ' + h(a.name) + (isSlot ? ' · ' + h(label(a.attendance)) : '') + '</p>'
      ).join('') + '</details></li>'
    ).join('') + '</ul>' +
    (isSlot ? '<div class="wm-actions"><button id="autoSlots">1차 합격자 빈 면접 시간에 자동 배정</button><button id="groupExport">조별 면접 명단 다운로드</button></div>' : '') +
    '<form id="groupForm"></form></section>';
  if (!isSlot && g.slug === 'wonder-1') {
    const panel = byId('groupForm')?.parentElement;
    void MONC.getMyProfile().then(profile => {
      if (!profile?.is_owner || !panel?.isConnected) return;
      const link = document.createElement('a');
      link.href = 'wonder-log.html?manage=1';
      link.className = 'wm-btn';
      link.textContent = '원더로그 선생님 권한';
      panel.querySelector('h2').after(link);
    }).catch(() => {});
  }
  if (isSlot) {
    byId('groupExport').onclick = run(() =>
      downloadInterviewContacts(g.id, groups.flatMap((x) => members(x)), groups, '조별-대면면접-명단'));
    byId('autoSlots').onclick = run(async () => {
      if (!confirm('미배정 합격자를 빈 면접 시간에 나눠 배정할까요?')) return;
      const r = await rpc('auto_slots', { program: g.id });
      await refresh();
      notice(r.count + '명의 면접 시간을 배정했습니다.');
    });
  }
  function edit(x = {}) {
    const f = byId('groupForm');
    const heading = !isSlot && x.id ? h(x.name) + ' 설정' + (x.schedule ? ' · ' + h(x.schedule.time) : '') : title + (x.id ? ' 수정' : ' 추가');
    f.innerHTML = '<h3 class="wm-gap">' + heading +
      '</h3><div class="wm-grid">' +
      field('이름·시간대', 'name', x.name, { required: true }) +
      field('정원', 'capacity', x.capacity || '', { type: 'number', min: 1, max: 1000 }) +
      field('시작 시각 (한국 시간)', 'starts_at', localKst(x.starts_at), { type: 'datetime-local' }) +
      (isSlot ? '<label class="wm-field"><span>담당 강사</span><select name="teacher">' +
        options([['', '미지정'], ...desk.reviewers.map((r) => [r.id, r.name])], x.teacher) +
        '</select></label></div>' : '</div>' + teacherPicker(x, [...desk.reviewers, ...(desk.class_instructors || [])])) +
      '<div class="wm-actions"><button>' + (isSlot ? title : '반 설정') + ' 저장</button><button type="button" id="newGroup">새 ' + title + '</button></div>';
    if (!isSlot) f.querySelector('.wm-teachers').onchange = () => {
      f.querySelector('output').value = f.querySelectorAll('[name="teachers"]:checked').length + '명 선택';
    };
    byId('newGroup').hidden = fixed;
    byId('newGroup').onclick = () => edit();
    f.elements.capacity.required = isSlot;
    f.elements.capacity.placeholder = isSlot ? '' : '미정';
    f.onsubmit = run(async () => {
      const d = Object.fromEntries(new FormData(f));
      if (!isSlot && !d.capacity) d.capacity = 0;
      if (!isSlot && x.id && Number(d.capacity) && Number(d.capacity) < members(x).length + planned(x).length)
        throw Error('정원이 가배정과 정식 배정 인원보다 적습니다.');
      if (isSlot) d.teacher = d.teacher || null;
      else {
        d.teachers = new FormData(f).getAll('teachers');
        d.previous_teachers = (x.teachers || []).map((r) => r.id);
      }
      const saved = await rpc('group', { ...d, kind, program: g.id, id: x.id, starts_at: isoKst(d.starts_at) });
      await refresh();
      if (!isSlot && saved.id) host.querySelector('[data-group="' + CSS.escape(saved.id) + '"]')?.click();
      notice(isSlot ? '배정 그룹을 저장했습니다.' : '반 설정을 저장했습니다.');
    });
  }
  host.querySelectorAll('[data-group]').forEach((b) =>
    b.onclick = () => {
      edit(groups.find((x) => x.id === b.dataset.group));
      if (!isSlot) byId('groupForm').scrollIntoView({block:'center'});
    }
  );
  if (!fixed || groups.length) edit(fixed ? groups[0] : undefined);
}
