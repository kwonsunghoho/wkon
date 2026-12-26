import {
  applicantTitle,
  byId,
  csv,
  field,
  h,
  isoKst,
  label,
  localKst,
  notice,
  options,
  page,
  rpc,
  run,
  when,
  won,
} from './wonder-common.js?v=20261208-review-submission-order';
import { placementDesk, registration, selectedTitle } from './wonder-placement.js?v=20261222-break';
import { classList } from './wonder-class-list.js?v=20261222-teacher';
import { formSettings, groups, reviewers, settings } from './wonder-settings.js?v=20261222-qr';
import { bankPage } from './wonder-bank.js';
import { classTraining } from './wonder-class-training.js?v=20261222-manual';
import { downloadIntakeContacts, downloadInterviewContacts } from './wonder-roster-export.js';
const params = new URLSearchParams(location.search), host = byId('content');
let gid = params.get('program'),
  tab = params.get('tab') === 'groups' ? 'slots' : params.get('tab') || 'roster',
  me,
  desk,
  filter = 'all',
  term = '',
  sort = 'number';
const deskUrl = (view) => '?program=' + encodeURIComponent(gid) + '&tab=' + view;
const canLeaveAttendance = () => !host.querySelector('[data-unsaved]') || confirm('저장하지 않은 변경이 있습니다. 이동할까요?');
window.addEventListener('beforeunload', event => {
  if (host.querySelector('[data-unsaved]')) {
    event.preventDefault();
    event.returnValue = '';
  }
});
document.querySelector('.wm-home-nav .home-logo-link')?.addEventListener('click', (event) => {
  if (event.button === 0 && !event.metaKey && !event.ctrlKey && !event.altKey && !event.shiftKey && !canLeaveAttendance()) {
    event.preventDefault();
  }
});
const reviewUrl = (stage, app) =>
  'wonder-review.html?program=' + encodeURIComponent(gid) + '&stage=' + stage +
  (app ? '&app=' + encodeURIComponent(app) : '');
const metrics = [
  ['all', '지원서 전체', () => true],
  ['submitted', '제출 완료', (r) => r.version > 0],
  ['qualified', '기재 자격 충족', (r) => r.qualified],
  ['video', '영상 제출', (r) => r.version > 0 && ['ready', 'processing'].includes(r.video_state)],
  ['confirmed', '신청비 확인', (r) => r.entry_pay === 'confirmed'],
  ['pending', '입금 미확인', (r) => r.version > 0 && r.entry_pay !== 'confirmed'],
  ['issue', '영상 확인 필요', (r) => r.video_state === 'error'],
  ['todo', '미심사', (r) => r.version > 0 && r.entry_pay === 'confirmed' && !r.reviewed],
  ['reviewed', '배정 심사 완료', (r) => r.assigned > 0 && r.reviewed >= r.assigned],
  ['dispute', '재검토·이견', (r) => r.disagreement],
  ['first', '1차 합격', (r) => r.first_result === 'passed'],
  ['interview', '면접 배정', (r) => !!r.slot_id],
  ['passed', '최종 합격', (r) => r.final_result === 'passed'],
  ['waiting', '예비 합격', (r) => r.final_result === 'waiting'],
  ['enrolled', '등록 완료', (r) => !!r.enrollment_id],
  ['test', '테스트 지원', (r) => r.removable_test],
];
const stages = [
  ['접수', [['roster', '지원자 목록'], ['application-settings', '지원서 수정'], ['bank', '입금 대조']]],
  ['영상면접', [['review', '영상 심사'], ['video-totals', '합산 점수'], ['first', '1차 결과'], ['reviewers', '심사위원 배정']]],
  ['대면면접', [['interview', '면접 평가'], ['slots', '면접 일정'], ['final', '최종 결과']]],
  ['등록·배정', [['registration', '등록·반 배정']]],
];
let feedClasses=[], disposeFeed, feedProgram;
const teaching = [['class-list', '반별 명단'], ['class-training', '출석 체크'], ['week-plan', '미션 관리'], ['missions', '미션 현황'], ['class-feed','반 피드'], ['issues', '제출 오류 현황'], ['students', '교육·환급']];
const staffViews = ['review', 'interview', 'class-training', 'missions', 'issues', 'students'];
const viewParents = { archive: 'students', classes: 'class-list', scoring: 'review' };
const isTeaching = (key) => teaching.some(([id]) => id === (viewParents[key] ?? key));
const canSeeVideoTotals = () => me.desks.some((program) => program.id === gid && program.joint_video_review);
const canDecideInterviewResults = () => me.desks.some((program) => program.id === gid && program.can_decide_interview_results);
const canOpenView = (key) => key==='class-feed' ? feedClasses.length>0 || tab==='class-feed' : key === 'video-totals' ? canSeeVideoTotals() : me.admin || staffViews.includes(key);
const rosterViews = {
  roster: { title: '지원자 목록', matches: () => true, filters: ['all', 'submitted', 'qualified', 'video', 'confirmed', 'pending', 'issue', 'test'], columns: ['입금', '영상', '준비 기간', '지원 횟수', '최고 전형'] },
  first: { title: '1차 결과 명단', matches: (r) => r.version > 0, filters: ['all', 'todo', 'reviewed', 'dispute', 'first'], columns: ['영상', '담당 강사', '평가', '1차 결과'] },
  interview: { title: '대면면접 명단', matches: (r) => r.first_result === 'passed', filters: ['all', 'interview'], columns: ['1차 결과', '면접 일정', '면접 응답'] },
  final: { title: '최종 결과 명단', matches: (r) => r.first_result === 'passed' || !!r.final_result, filters: ['all', 'passed', 'waiting'], columns: ['평가', '면접 출결', '최종 결과'] },
  registration: { title: '등록 명단', matches: (r) => r.final_result === 'passed' || !!r.enrollment_id, filters: ['all', 'enrolled'], columns: ['등록 응답', '수강료', '클래스'] },
};
const scopedRows = () => desk.rows.filter(r => (tab === 'registration' || !r.direct_joined_at) && rosterViews[tab].matches(r));
const jointVideo = () => desk.program.policy.joint_video_review === true;
const bySubmission = (a, b) =>
  (a.submission_order ?? Infinity) - (b.submission_order ?? Infinity) || (a.number ?? Infinity) - (b.number ?? Infinity);
const byVideoTotal = (a, b) => Number(b.video_total ?? -1) - Number(a.video_total ?? -1);
function videoScore(r) {
  if (!r.video_maximum) return '미배정';
  return '<strong>' + h(r.video_total ?? '–') + ' / ' + h(r.video_maximum) + '점</strong>' +
    '<p class="hint">배정 심사 ' + h(r.reviewed) + '/' + h(r.assigned) + '명 완료' +
    (r.video_extra ? ' · 관리자 평가 포함' : '') +
    (r.video_held ? ' · 보류 점수 포함' : '') + '</p>';
}
function list() {
  const rule = metrics.find((x) => x[0] === filter)?.[2] || metrics[0][2];
  return scopedRows().filter((r) =>
    rule(r) &&
    (!term || [r.name, r.number, r.payer].some((x) => String(x ?? '').toLowerCase().includes(term.toLowerCase())))
  )
    .sort((a, b) =>
      sort === 'score'
        ? (jointVideo() ? byVideoTotal(a, b) : Number(b.score ?? -1) - Number(a.score ?? -1)) || bySubmission(a, b)
        : sort === 'name'
        ? String(a.name || '').localeCompare(b.name || '', 'ko')
        : bySubmission(a, b)
    );
}
async function openView(key) {
  const more = byId('deskMore');
  if (tab === key) {
    more.open = false;
    return false;
  }
  if (!canLeaveAttendance()) return false;
  tab = key;
  filter = 'all';
  term = '';
  more.open = false;
  const target = new URL(location.href);
  target.searchParams.set('program', gid);
  target.searchParams.set('tab', tab);
  history.replaceState(null, '', target);
  await render();
  return true;
}
function renderNavigation() {
  const operating = isTeaching(tab);
  const title = operating ? '원더몬크 수업 운영' : '모집·선발 관리';
  byId('deskTitle').textContent = title;
  document.title = title + ' — MONC 몬크';
  byId('cohortLabel').textContent = operating ? '수업 기수' : '모집 기수';
  document.body.classList.toggle('wm-operating', operating);
  const other = byId('switchDesk');
  byId('practiceEntry').hidden = !operating || !me.admin;
  other.hidden = operating && me.admin;
  other.href = deskUrl(operating ? 'review' : me.admin ? 'class-list' : 'class-training');
  other.textContent = operating ? '심사 업무' : '수업 운영';
  const available = (operating ? [[title, teaching]] : stages).map(([title, views]) => [title, views.filter(([key]) => canOpenView(key))])
    .filter(([, views]) => views.length);
  const active = viewParents[tab] ?? tab;
  const current = available.find(([, views]) => views.some(([key]) => key === active));
  byId('tabs').hidden = operating;
  byId('tabs').innerHTML = operating ? '' : available.map(([title, views]) =>
    '<button type="button" data-tab="' + views[0][0] + '" aria-current="' + (views === current?.[1] ? 'page' : 'false') +
    '">' + title + '</button>'
  ).join('');
  const views = byId('deskViews');
  views.hidden = (current?.[1].length || 0) < 2;
  views.innerHTML = views.hidden ? '' : current[1].map(([key, title]) =>
    '<button type="button" data-tab="' + key + '" aria-current="' + (key === active) + '">' + title + '</button>'
  ).join('');
  const more = byId('deskMore');
  more.hidden = operating || !me.admin;
  [byId('tabs'), views, more].forEach((nav) => {
    nav.querySelectorAll('[data-tab]').forEach((button) => {
      button.onclick = run(async () => {
        if (!await openView(button.dataset.tab)) return;
        const focus = nav === more ? more.querySelector('summary') : nav.querySelector('[aria-current="page"],[aria-current="true"]');
        focus?.focus({ preventScroll: true });
      });
    });
  });
}
async function render() {
  disposeFeed?.();
  disposeFeed=null;
  if (tab === 'students') host.textContent = '수강생 훈련 기록을 불러오고 있습니다.';
  if(isTeaching(tab) && (feedProgram!==gid || tab==='class-feed')){
    const program=gid,view=tab;
    if(tab==='class-feed') host.textContent='담당 반을 확인하고 있어요.';
    const {data,error}=await MONC.sb.rpc('wonder_feed',{p_action:'teacher_classes',p:{program}}).then(r=>r,error=>({error}));
    if(program!==gid || view!==tab)return;
    feedProgram=error?null:program;
    feedClasses=Array.isArray(data)?data:[];
  }
  const valid = [...stages.flatMap(([, views]) => views.map(([key]) => key)), ...teaching.map(([key]) => key), ...Object.keys(viewParents), 'settings', 'quotes'];
  if (!valid.includes(tab) || !canOpenView(tab)) tab = me.admin ? 'roster' : 'review';
  if (me.admin && !['video-totals', 'class-training', 'class-feed', 'issues', 'students'].includes(tab)) {
    const program = gid, view = tab;
    const fresh = ['registration', 'classes'].includes(view) ? await placementDesk(program) : await rpc('desk', { program });
    if (program !== gid || view !== tab) return;
    desk = fresh;
  }
  renderNavigation();
  const practice = byId('practiceBanner');
  practice.hidden = !isPractice(me.desks.find((program) => program.id === gid));
  practice.querySelector('a').href = 'wonder-desk.html?tab=' + encodeURIComponent(tab);
  if (tab==='class-feed') {
    if(!feedProgram){
      host.innerHTML='<p class="hint">담당 반을 불러오지 못했습니다. <button type="button" class="wm-btn">다시 시도</button></p>';
      host.querySelector('button').onclick=run(render);
      return;
    }
    const program=gid;
    const {teacherFeed}=await import('./wonder-feed.js?v=20261223-feedback');
    if(tab==='class-feed' && program===gid) disposeFeed=teacherFeed(host,program,feedClasses);
    return;
  }
  if (tab === 'issues') {
    const program=gid;
    const {issuePanel}=await import('./wonder-issues.js?v=20261222-issues');
    if(tab==='issues'&&program===gid) await issuePanel(host,program);
    return;
  }
  if (tab === 'class-list') {
    await classList(host, desk, deskUrl, render,feedClasses);
    return;
  }
  if (tab === 'settings') {
    settings(host, desk, render);
    return;
  }
  if (tab === 'application-settings' || tab === 'scoring') {
    formSettings(host, desk, render, tab === 'scoring');
    return;
  }
  if (tab === 'slots' || tab === 'classes') {
    groups(host, desk, render, tab === 'slots' ? 'slot' : 'class');
    return;
  }
  if (tab === 'reviewers') {
    reviewers(host, desk, render);
    return;
  }
  if (tab === 'bank') {
    bankPage(host, desk, render);
    return;
  }
  if (tab === 'review' || (!me.admin && tab === 'interview')) {
    host.innerHTML = reviewSummary(tab === 'interview');
    return;
  }
  if (tab === 'video-totals') {
    await videoTotalsPage();
    return;
  }
  if (tab === 'students') {
    await studentsPage();
    return;
  }
  if (tab === 'week-plan') {
    const program = gid;
    const { weekPlan } = await import('./wonder-week-manager.js?v=20261223-advanced');
    if (tab === 'week-plan' && gid === program) await weekPlan(host, desk);
    return;
  }
  if (tab === 'class-training' || tab === 'missions') {
    const program = gid, view = tab;
    let policy = me.admin && view === 'missions' ? desk.program.policy : null;
    if (view === 'missions' && !policy) {
      // 담당 강사에게는 모집 관리 데이터 대신 공개된 기수의 교육 일정만 사용한다.
      const slug = me.desks.find((p) => p.id === program)?.slug;
      if (slug) {
        try {
          const res = await MONC.sb.rpc('wonder_catalog', { p_slug: slug });
          policy = res.data?.find((p) => p.id === program)?.policy;
        } catch {
          policy = null;
        }
      }
    }
    if (gid === program && tab === view) {
      await classTraining(host, program, view === 'missions', policy, me.admin && view === 'missions' ? desk.groups : []);
    }
    return;
  }
  if (tab === 'archive') {
    await archivePage();
    return;
  }
  if (tab === 'quotes') {
    const items = await rpc('public_reviews', { program: gid });
    host.innerHTML =
      '<section class="wm-panel"><h2>홍보에 동의한 수업 후기</h2><p class="hint">이름 없이 소개하기로 동의한 글만 표시합니다. 게시 직전에 동의 상태를 다시 확인해 주세요.</p><ul class="wm-list">' +
      items.map((x) => '<li><b>' + h(x.week) + '주차</b><p class="prose">' + h(x.review) + '</p></li>').join('') +
      '</ul>' +
      (items.length ? '<button id="download">후기 다운로드</button>' : '<p>동의한 후기가 없습니다.</p>') + '</section>';
    if (byId('download')) {
      byId('download').onclick = run(async () => {
        const fresh = await rpc('public_reviews', { program: gid });
        csv('동의한-글-후기', [['주차', '수업 후기'], ...fresh.map((x) => [x.week, x.review])]);
      });
    }
    return;
  }
  if (tab === 'registration' && desk.placements) {
    const current = desk;
    registration(host, desk, person, () => current === desk && tab === 'registration' && current.program.id === gid ? render() : Promise.resolve(), deskUrl('classes'));
    return;
  }
  overview();
}
function resultControls(row, stage) {
  const value = row[stage + '_result'];
  const publication = row[stage + '_at'];
  const result = (stage === 'first' ? '1차 결과 ' : '') + (value ? label(value) : '미정');
  if (publication) {
    return '<p class="hint">' + h(result) + ' · ' +
      (Date.parse(publication) > Date.now() ? '발표 예약' : '발표 완료') + '</p>';
  }
  if (stage === 'final' && row.entry_pay !== 'confirmed') {
    return '<p class="hint">' + h(result) + ' · 신청비 확인 필요</p>';
  }
  return '<div class="wm-actions" data-' + stage + '-result="' + h(row.id) + '"><span class="hint" role="status">' +
    h(result) + '</span>' + ['passed', 'failed'].map((option) =>
    '<button type="button" data-result-value="' + option + '" aria-pressed="' + (value === option) + '"' +
    (value === option ? ' class="primary"' : '') + ' aria-label="' +
    h(applicantTitle(row) + ' ' + label(option) + ' 저장') + '">' + h(label(option)) + '</button>'
  ).join('') + '</div>';
}
async function videoTotalsPage() {
  const program = gid;
  const canDecide = me.desks.some((g) => g.id === program && g.can_decide_video_results);
  host.innerHTML = '<section class="wm-panel"><div class="wm-line"><h2>영상면접 합산 점수</h2>' +
    '<div class="wm-line"><select id="totalsSort" aria-label="정렬">' +
    options([['submission', '제출순'], ['score', '종합 점수 높은 순']], 'submission') + '</select>' +
    '<button type="button" id="refreshTotals">새로고침</button></div></div>' +
    (canDecide ? '<div class="wm-line wm-gap"><p class="hint">합격·불합격은 비공개로 저장됩니다.</p>' +
      '<a href="' + h(deskUrl('first')) + '">1차 결과 및 발표</a></div>' : '') +
    '<div id="reviewTotalsList">합산 점수를 불러오는 중입니다.</div></section>';
  const list = byId('reviewTotalsList');
  const sort = byId('totalsSort');
  let rows;
  const draw = () => {
    if (!rows) return;
    const ordered = [...rows].sort((a, b) =>
      (sort.value === 'score' ? byVideoTotal(a, b) : 0) || bySubmission(a, b)
    );
    list.innerHTML = ordered.length ? '<ul class="wm-list">' + ordered.map((r) =>
      '<li class="wm-line"><a href="' + h(reviewUrl('video', r.id)) + '">' + h(applicantTitle(r)) +
      '</a><div>' + videoScore(r) + '</div>' + (canDecide ? resultControls(r, 'first') : '') + '</li>'
    ).join('') + '</ul>' : '<p>배정된 지원자가 없습니다.</p>';
    list.querySelectorAll('[data-result-value]').forEach((button) => {
      button.onclick = run(async () => {
        const controls = button.closest('[data-first-result]');
        const row = rows.find((r) => r.id === controls.dataset.firstResult);
        const value = button.dataset.resultValue;
        if (!row || row.first_result === value) return;
        const buttons = controls.querySelectorAll('button');
        buttons.forEach((b) => b.disabled = true);
        try {
          const saved = await rpc('review_first_result', {
            program, app: row.id, value, previous: row.first_result ?? null,
          });
          if (!list.isConnected || program !== gid || tab !== 'video-totals') return;
          const displayed = rows?.find((r) => r.id === row.id);
          if (displayed) displayed.first_result = saved.first_result;
          draw();
          list.querySelector('[data-first-result="' + row.id + '"] [data-result-value="' + value + '"]')
            ?.focus({ preventScroll: true });
          notice(label(saved.first_result) + '으로 비공개 저장했습니다.');
        } finally {
          buttons.forEach((b) => b.disabled = false);
        }
      });
    });
  };
  const refresh = run(async () => {
    try {
      const fresh = await rpc('review_totals', { program });
      if (!list.isConnected || program !== gid || tab !== 'video-totals') return;
      rows = fresh;
      draw();
    } catch (error) {
      if (!list.isConnected) return;
      rows = null;
      list.textContent = '새로고침을 눌러 합산 점수를 다시 불러와 주세요.';
      throw error;
    }
  });
  sort.onchange = draw;
  byId('refreshTotals').onclick = refresh;
  await refresh();
}
function reviewSummary(inPerson) {
  const title = inPerson ? '대면면접 평가' : '영상면접 심사';
  return '<section class="wm-desk-focus"><div><h2>' + title + '</h2><p>' +
    (inPerson ? '면접 일정과 이전 평가를 확인할 수 있습니다.' : '마지막으로 보던 지원자부터 심사를 이어갈 수 있습니다.') +
    '</p></div><div class="wm-actions">' +
    (me.admin ? '<a class="wm-btn" data-desk-view="scoring" href="' + h(deskUrl('scoring')) + '">심사 항목 설정</a>' : '') +
    '<a class="wm-btn primary" href="' + h(reviewUrl(inPerson ? 'interview' : 'video')) +
    '">' + (inPerson ? '대면면접 평가 열기' : '영상 심사 이어서') + '</a></div></section>';
}
async function studentsPage() {
  const program = gid;
  const loading = host.firstChild;
  const current = () => tab === 'students' && gid === program && host.firstChild === loading;
  let items, info;
  try {
    [items, info] = await Promise.all([
      rpc('students', { program }),
      me.admin ? rpc('desk', { program }) : null,
    ]);
    if (!Array.isArray(items) || (me.admin && !info)) throw Error();
  } catch {
    if (!current()) return;
    host.innerHTML = '<section class="wm-panel"><h2>수강생 훈련 기록</h2>' +
      '<p role="alert">수강생 명단과 환급 현황을 불러오지 못했습니다.</p>' +
      '<button class="wm-btn" type="button">다시 시도</button></section>';
    host.querySelector('button').onclick = run(render);
    return;
  }
  if (!current()) return;
  host.innerHTML =
    '<section class="wm-panel"><div class="wm-line"><h2>수강생 훈련 기록</h2>' +
    (me.admin ? '<a class="wm-btn" data-desk-view="archive" href="' + h(deskUrl('archive')) + '">주간 미션</a>' : '') +
    '</div><div class="wm-actions"><a href="academy-desk.html?scope=wonder">수업 과제·영상 피드백</a><a href="' +
    h('sojae.html?' + new URLSearchParams({ category: 'wonder', view: 'staff', program: gid })) +
    '">원더몬크 소재 아카이브</a></div><div class="wm-metrics"><div>환급 조건 충족<strong>' +
    items.filter((s) => s.eligible).length + '명</strong></div><div>승인 후 지급 대기<strong>' +
    h(won(items.filter((s) => s.refund === 'approved').reduce((n, s) => n + Number(s.amount || 0), 0))) +
    '</strong></div></div><ul class="wm-list">' +
    items.map((s) =>
      '<li><a href="wonder-training.html?app=' + h(s.id) + '">' + h(s.class) + ' · ' + h(s.name) +
      '</a><p class="hint">' +
      (s.refund ? h(label(s.refund)) : s.eligible ? '환급 조건 충족' : '환급 조건 확인 중') + ' · ' +
      (s.completed ? '완주 승인' : '교육 중') + ' · ' + (s.care ? '올케어 연결' : '올케어 미부여') + '</p></li>'
    ).join('') + '</ul>' +
    (!items.length ? '<p>등록된 수강생이 없습니다.</p>' : '') +
    (me.admin
      ? '<button id="refundExport">환급 명단 다운로드</button>' +
        (info.allcare_available === false
          ? '<p class="hint">완주 승인을 기록할 수 있습니다. 정규반 올케어 권한 연결은 준비 중입니다.</p>'
          : '<form id="bulkCare" class="wm-row">' +
            field('올케어 시작일', 'start', '', { type: 'date', required: true }) +
            '<button>완주 승인자 일괄 연결</button></form>')
      : '') +
    '</section>';
  if (me.admin) {
    byId('refundExport').onclick = () =>
      csv('환급-명단', [
        ['반', '이름', '조건 충족', '지급 상태', '승인 금액'],
        ...items.filter((s) => s.eligible || s.refund).map(
          (s) => [s.class, s.name, s.eligible ? '충족' : '미충족', label(s.refund), s.amount],
        ),
      ]);
    if (!byId('bulkCare')) return;
    byId('bulkCare').onsubmit = run(async () => {
      const start = new FormData(byId('bulkCare')).get('start'), todo = items.filter((s) => s.completed && !s.care);
      if (!todo.length) {
        notice('연결을 기다리는 완주 승인자가 없습니다.');
        return;
      }
      if (!confirm(todo.length + '명의 기존 정규반 권한을 연결할까요?')) return;
      const failed = [];
      for (const s of todo) {
        try {
          await rpc('care', { app: s.id, start });
        } catch (e) {
          failed.push(s.name + ' · ' + e.message);
        }
      }
      await render();
      notice(
        '연결 ' + (todo.length - failed.length) + '명' + (failed.length ? ' / 확인 필요 ' + failed.join(', ') : ''),
        !!failed.length,
      );
    });
  }
}
async function archivePage() {
  const items = await rpc('archive', { program: gid });
  host.innerHTML = '<section class="wm-panel"><h2>주간 미션</h2><p>제출 ' + items.filter((x) => x.at).length + ' / ' +
    items.length + '건</p><div class="wm-row">' + field('수강생 이름', 'student', '') +
    '<label class="wm-field"><span>상태</span><select id="archiveFilter"><option value="all">전체</option><option value="missing">미제출</option><option value="done">제출 완료</option><option value="featured">우수 후기</option></select></label><label class="wm-field"><span>주차</span><select id="wk">' +
    options([['', '전체'], ...Array.from(new Set(items.map((x) => x.week))).map((n) => [n, n + '주차'])]) +
    '</select></label></div><ul id="reports" class="wm-list"></ul></section>';
  const list = () => {
    const name = host.querySelector('[name=student]').value.trim(),
      filter = byId('archiveFilter').value,
      w = byId('wk').value;
    byId('reports').innerHTML = items.filter((s) =>
      s.name.includes(name) && (!w || s.week === Number(w)) &&
      (filter === 'all' || (filter === 'done' ? !!s.at : filter === 'featured' ? s.featured : !s.at))
    ).map((s) =>
      '<li><details><summary>' + h(s.name) + ' · ' + s.week + '주차 · ' + (s.at ? '제출 완료' : '미제출') +
      '</summary>' +
      (s.report
        ? ['summary', 'review', 'change', 'goal'].map((k, i) =>
          '<h3>' + ['훈련 서머리', '수업 후기', '나의 변화', '다음 목표'][i] + '</h3><p class="prose">' +
          h(s.report[k]) + '</p>'
        ).join('') + '<p class="hint">글 후기 홍보 ' + (s.consent ? '동의' : '미동의') + '</p><button data-feature="' +
          h(s.app) + '" data-week="' + s.week + '" data-value="' + !s.featured + '">' +
          (s.featured ? '우수 후기 해제' : '우수 후기 보관') + '</button> '
        : '') +
      '<a href="wonder-training.html?app=' + h(s.app) + '">수강 기록 열기</a></details></li>'
    ).join('');
    byId('reports').querySelectorAll('[data-feature]').forEach((b) =>
      b.onclick = run(async () => {
        const rec = items.find((x) => x.app === b.dataset.feature && x.week === Number(b.dataset.week));
        const value = b.dataset.value === 'true';
        await rpc('feature', { app: rec.app, week: rec.week, value });
        rec.featured = value;
        list();
      })
    );
  };
  host.querySelector('[name=student]').oninput = list;
  byId('archiveFilter').onchange = list;
  byId('wk').onchange = list;
  list();
}
function overview() {
  const view = rosterViews[tab];
  const quickFinal = tab === 'final' && canDecideInterviewResults();
  const filters = '<label class="wm-field"><span>이름·지원번호·입금자명</span><input id="search" type="search" value="' +
    h(term) + '"></label><label class="wm-field"><span>상태</span><select id="filter">' +
    options(metrics.filter(([key]) => view.filters.includes(key)).map(([key, title]) =>
      [key, key === 'all' && tab !== 'roster' ? '전체' : title]
    ), filter) + '</select></label>';
  const sortSelect = '<select id="sort" aria-label="정렬">' +
    options([['number', '제출순'], ['name', '이름순'], ['score', jointVideo() ? '종합 점수 높은 순' : '높은 점수순']], sort) +
    '</select>';
  const header = tab === 'interview' ? reviewSummary(true) : tab === 'roster'
    ? '<section class="wm-desk-focus"><div><h2 id="intakeCount"></h2><p id="videoCount"></p></div><a class="wm-btn" href="' +
      h(page(desk.program.slug)) + '">모집 공고 보기</a></section>'
    : '';
  host.innerHTML = header +
    '<section class="wm-panel"><div class="wm-line"><h2>' + view.title +
    '</h2><div class="wm-row">' + (tab === 'registration' ? '<a class="wm-btn" data-desk-view="classes" href="' + h(deskUrl('classes')) + '">반 설정</a>' : '') +
    (quickFinal ? sortSelect : '') + '<button id="reload">새로고침</button></div></div>' +
    (quickFinal
      ? '<p class="hint">합격·불합격은 비공개로 저장됩니다. 이름을 누르면 발표 설정을 열 수 있습니다.</p>' +
        '<details><summary>검색·필터</summary><div class="wm-row wm-roster-filters">' + filters + '</div></details>'
      : '<div class="wm-row wm-roster-filters">' + filters +
        '<label class="wm-field"><span>정렬</span>' + sortSelect + '</label></div>') +
    '<div id="rows"' + (quickFinal ? '' : ' class="wm-table"') + '></div><div class="wm-actions"><button id="export">' +
    (tab === 'roster' ? '연락처 명단 다운로드' : tab === 'interview' ? '대면면접 명단 다운로드' : '목록 다운로드') + '</button>' +
    (tab === 'roster' ? '<button id="confirmBatch">선택한 신청비 입금 확인</button>' : '') +
    '</div><p class="hint" id="paymentTotal"></p><p id="batchNote" role="status"></p></section><section id="person"></section>';
  byId('search').oninput = (e) => {
    term = e.target.value.trim();
    table();
  };
  byId('filter').onchange = (e) => {
    filter = e.target.value;
    byId('person').replaceChildren();
    table();
  };
  byId('sort').onchange = (e) => {
    sort = e.target.value;
    table();
  };
  byId('reload').onclick = run(render);
  byId('export').onclick = run(async () => {
    if (tab === 'roster') {
      await downloadIntakeContacts(desk.program.id, list());
      return;
    }
    if (tab === 'interview' || (tab === 'first' && filter === 'first')) {
      await downloadInterviewContacts(desk.program.id, list(), desk.groups);
      return;
    }
    csv('원더몬크-지원자', [
      ['지원번호', '이름', '입금자명', '신청비', '국내 지원 횟수',
        ...(jointVideo() ? ['영상 합계', '만점', '심사 완료 인원', '심사 배정 인원'] : ['평균']),
        '1차', '최종', '등록', '환급'],
      ...list().map(
        (r) => [
          r.number,
          r.name,
          r.payer,
          label(r.entry_pay),
          r.attempts,
          ...(jointVideo() ? [r.video_total, r.video_maximum, r.reviewed, r.assigned] : [r.score]),
          label(r.first_result),
          label(r.final_result),
          r.enrollment_id ? '등록 완료' : label(r.reply),
          r.refund_amount,
        ],
      ),
    ]);
  });
  const batch = byId('confirmBatch');
  if (batch) batch.onclick = run(async () => {
    const ids = [...host.querySelectorAll('[data-check]:checked')].map((b) => b.dataset.check);
    if (!ids.length) throw Error('입금을 확인할 지원자를 선택해 주세요.');
    if (!confirm(ids.length + '명의 신청비 입금을 확인할까요?')) return;
    const failures = [];
    let ok = 0;
    for (const id of ids) {
      try {
        await rpc('payment', { app: id, kind: 'entry', value: 'confirmed' });
        ok++;
      } catch (e) {
        failures.push((desk.rows.find((r) => r.id === id)?.name || '지원자') + ' · ' + e.message);
      }
    }
    await render();
    byId('batchNote').textContent = ok + '건 확인' + (failures.length ? ' / 확인 필요 ' + failures.join(', ') : '');
  });
  table();
}
function table() {
  const rows = list();
  const box = byId('rows');
  if (tab === 'roster') {
    byId('intakeCount').textContent = '제출된 지원서 ' + desk.rows.filter((r) => r.version > 0).length + '건';
    const issues = desk.rows.filter((r) => r.video_state === 'error').length;
    byId('videoCount').textContent = issues ? '영상 확인 필요 ' + issues + '건' : '지원서와 제출 영상을 확인합니다.';
  }
  const intake = tab === 'roster';
  if (intake || tab === 'registration') {
    const kind = intake ? 'entry' : 'tuition';
    const amount = Number(desk.program.policy[intake ? 'entry_fee' : 'tuition'] || 0);
    byId('paymentTotal').textContent = amount
      ? (intake ? '신청비' : '수강료') + ' 확인액 ' + won(amount * scopedRows().filter((r) => r[kind + '_pay'] === 'confirmed').length)
      : '';
  }
  if (!rows.length) {
    box.innerHTML = '<p class="wm-empty">조건에 맞는 지원자가 없습니다.</p>';
    return;
  }
  if (tab === 'final' && canDecideInterviewResults()) {
    box.innerHTML = '<ul class="wm-list wm-final-results">' + rows.map((r) =>
      '<li class="wm-line"><a href="#person" data-app="' + h(r.id) + '">' + h(applicantTitle(r)) +
      '</a>' + resultControls(r, 'final') + '</li>'
    ).join('') + '</ul>';
    box.querySelectorAll('[data-app]').forEach((link) => link.onclick = run(() => person(link.dataset.app)));
    box.onclick = (event) => {
      const button = event.target.closest('[data-final-result] [data-result-value]');
      if (button) return saveInterviewResult(button);
    };
    return;
  }
  const { title, columns } = rosterViews[tab];
  const names = new Map(desk.groups.map((group) => [group.id, group.name]));
  const fields = ['선택', '지원자', ...columns];
  const columnLabel = (fieldName) => fieldName === '평가' && jointVideo() ? '영상 합계' : fieldName;
  box.innerHTML = '<table class="wm-roster" role="table" aria-label="' + title + '"><thead role="rowgroup"><tr role="row">' +
    fields.map((fieldName) => '<th scope="col" role="columnheader">' + columnLabel(fieldName) + '</th>').join('') +
    '</tr></thead><tbody role="rowgroup">' +
    rows.map((r) => {
      const values = {
        선택: tab === 'roster' && r.version
          ? '<label class="wm-roster-select"><input type="checkbox" data-check="' + h(r.id) + '" aria-label="' + h(r.name) + ' 선택"></label>'
          : '',
        지원자: (r.version ? '<button data-app="' + h(r.id) + '">' + h(applicantTitle(r)) + '</button>' : '작성 중') +
          (tab === 'roster' && r.removable_test ? '<button type="button" data-delete-test="' + h(r.id) + '">테스트 지원 삭제</button>' : ''),
        입금: h(label(r.entry_pay)),
        영상: r.version ? '<a href="' + h(reviewUrl('video', r.id)) + '">' + h(label(r.video_state)) + '</a>' : h(label(r.video_state)),
        '준비 기간': h(r.prep_years > 0 ? r.prep_years + '년 차' : r.months ? r.months + '개월' : '미입력'),
        '지원 횟수': h(r.attempts) + '회',
        '최고 전형': h(r.furthest || '미입력'),
        '담당 강사': h((r.reviewers || []).join(', ') || '미배정'),
        평가: (jointVideo() ? videoScore(r) : h(r.score ?? '미심사')) + (r.disagreement ? ' · 재검토' : ''),
        '1차 결과': h(label(r.first_result)),
        '면접 일정': h(names.get(r.slot_id) || '미배정'),
        '면접 응답': h(label(r.interview_reply)),
        '면접 출결': h(label(r.attendance)),
        '최종 결과': h(label(r.final_result)),
        '등록 응답': h(label(r.reply)),
        수강료: h(label(r.tuition_pay)),
        클래스: h(names.get(r.class_id) || '미배정'),
      };
      return '<tr role="row">' + fields.map((fieldName, i) =>
        '<td role="cell">' + (i > 1 ? '<span class="wm-roster-label" aria-hidden="true">' + columnLabel(fieldName) + '</span>' : '') +
        values[fieldName] + '</td>'
      ).join('') + '</tr>';
    }).join('') + '</tbody></table>';
  box.querySelectorAll('[data-app]').forEach((b) => b.onclick = run(() => person(b.dataset.app)));
  box.querySelectorAll('[data-delete-test]').forEach((button) => {
    button.onclick = run(async () => {
      const row = rows.find((r) => r.id === button.dataset.deleteTest);
      const title = [row.number ? 'WM-' + row.number : '작성 중인 지원서', row.name].filter(Boolean).join(' · ');
      if (!confirm(title + '\n이 테스트 지원서와 연결된 영상·심사 기록을 삭제할까요? 삭제하면 복구할 수 없습니다.')) return;
      await rpc('delete_test_application', { program: desk.program.id, app: row.id });
      await render();
      byId('search')?.focus();
      notice('테스트 지원을 삭제했습니다.');
    });
  });
}
const saveInterviewResult = (button) => run(async () => {
  const control = button.closest('[data-final-result]');
  const current = desk;
  const program = gid;
  const row = current.rows.find((r) => r.id === control.dataset.finalResult);
  const value = button.dataset.resultValue;
  if (!row || button.disabled || row.final_result === value) return;
  const buttons = control.querySelectorAll('button');
  buttons.forEach((item) => item.disabled = true);
  try {
    const saved = await rpc('review_final_result', { program, app: row.id, value, previous: row.final_result ?? null });
    if (program !== gid || current !== desk || tab !== 'final') return;
    row.final_result = saved.final_result;
    const openResult = document.querySelector('#ops[data-applicant="' + row.id + '"] [name=final]');
    if (openResult) openResult.value = saved.final_result;
    const selector = '[data-final-result="' + row.id + '"]';
    const visible = byId('rows').querySelector(selector);
    if (!list().includes(row)) {
      table();
      byId('filter').focus();
    } else if (visible) {
      visible.outerHTML = resultControls(row, 'final');
      byId('rows').querySelector(selector + ' [data-result-value="' + value + '"]')?.focus({ preventScroll: true });
    }
    notice(label(value) + '으로 비공개 저장했습니다.');
  } finally {
    buttons.forEach((item) => item.disabled = false);
  }
})();
function person(id) {
  const r = desk.rows.find((x) => x.id === id), box = byId('person');
  if (!r) return;
  const program = gid;
  const sel = (key, title, items, val) =>
    '<label class="wm-field"><span>' + title + '</span><select name="' + key + '">' + options(items, val) +
    '</select></label>';
  const btn = (key, txt) => '<button type="button" data-op="' + key + '">' + txt + '</button>';
  const groupSelect = (kind) => [
    ['', '선택'],
    ...desk.groups.filter((x) => x.kind === kind && x.capacity > 0).map((x) => [
      x.id,
      x.name + (x.schedule ? ' · ' + x.schedule.time : '') + ' · ' + desk.rows.filter((r) => (kind === 'slot' ? r.slot_id : r.class_id) === x.id).length + '/' +
      x.capacity + '명',
    ]),
  ];
  const payOpts = ['pending', 'investigate', 'confirmed', 'returned'].map((v) => [v, label(v)]);
  const title = r.direct_joined_at ? selectedTitle(r) + ' · 직접 초대' :
    r.seq ? selectedTitle(r) + ' · 지원번호 WM-' + r.number : applicantTitle(r);
  const heading = '<div class="wm-paper"><div class="wm-line"><h2>' + h(title) +
    '</h2>' + (r.direct_joined_at ? '' : '<a href="' + h(reviewUrl(tab === 'interview' || tab === 'final' ? 'interview' : 'video', id)) +
    '">영상·평가 보기</a>') + '</div><p>' + h([r.preferred_day && r.preferred_day + ' 희망', r.availability].filter(Boolean).join(' · ')) +
    '</p><div class="wm-row wm-gap" data-applicant-phone></div><form id="ops" data-applicant="' + h(id) + '">';
  const payment = (kind, title) =>
    '<section class="wm-check"><h3>' + title + ' 확인</h3><p class="hint">입금자명 ' + h(r.payer) +
    '</p><div class="wm-row">' + sel(kind, title, payOpts, r[kind + '_pay']) + btn(kind, title + ' 저장') +
    '</div></section>';
  let controls;
  if (tab === 'roster') {
    controls = payment('entry', '신청비') +
      '<section class="wm-check"><h3>영상 보완</h3><div class="wm-row">' +
      field('영상 보완 기한', 'repair', '', { type: 'datetime-local' }) + btn('reopen', '영상만 다시 열기') + '</div></section>';
  } else if (tab === 'interview') {
    controls = '<section class="wm-check"><h3>면접 배정·출결</h3><p class="hint">면접 응답 ' + h(label(r.interview_reply)) +
      '</p><div class="wm-row">' + sel('slot', '면접 시간', groupSelect('slot'), r.slot_id) + btn('slot', '면접 배정') +
      sel('att', '면접 당일 참석', [['present', '출석'], ['absent', '결석']], r.attendance) + btn('att', '면접 출결 저장') + '</div></section>';
  } else if (tab === 'registration') {
    controls = payment('tuition', '수강료') + (desk.placements && !r.class_id
      ? '<p class="hint">명단에서 학생을 선택한 뒤 가배정하거나 정식 배정해 주세요.</p>'
      :
      '<section class="wm-check"><h3>클래스 배정</h3><p class="hint">등록 응답 ' + h(label(r.reply)) +
      '</p><div class="wm-row">' + sel('class', '클래스', groupSelect('class'), r.class_id) + btn('class', '클래스 등록') + '</div></section>');
  } else {
    const k = tab;
    controls = '<section class="wm-check"><h3>' + (k === 'first' ? '1차 선발' : '최종 선발') + '</h3><div class="wm-row">' +
      sel(k, k === 'first' ? '1차 결과' : '최종 결과', [
        ['', '선택'],
        ...['passed', 'waiting', 'failed', 'hold'].map((v) => [v, label(v)]),
      ], r[k + '_result']) +
      field('예약 발표 시각', k + '_at', localKst(r[k + '_at']), { type: 'datetime-local' }) +
      (k === 'final' ? field('등록 응답 기한', 'due', localKst(r.reply_due), { type: 'datetime-local' }) : '') +
      '</div><p class="hint">발표 시각을 비워 두고 발표를 확정하면 바로 공개됩니다.</p><div class="wm-actions">' +
      btn(k, '비공개 저장') + btn('publish_' + k, '발표 미리보기') + '</div></section>';
    if (k === 'first' && !jointVideo()) {
      controls += '<section class="wm-check"><h3>심사위원 배정</h3><div class="wm-row">' +
        sel('member', '심사위원', [['', '선택'], ...desk.reviewers.map((m) => [m.id, m.name])]) +
        btn('assign', '추가 배정') + btn('replace', '재배정') + '</div></section>';
    }
  }
  const overviewScores = jointVideo() && ['first', 'interview', 'final'].includes(tab) && r.video_maximum
    ? '<section class="wm-check"><h3>영상면접 합산 점수</h3><div class="wm-line">' + videoScore(r) +
      '</div><ul class="wm-list">' + (r.video_reviews || []).map((review) =>
        '<li class="wm-line"><span>' + h(review.name) + (review.extra ? ' (관리자 평가)' : '') + '</span><strong>' +
        (review.score == null ? '심사 대기' : h(review.score) + '점') + '</strong></li>'
      ).join('') + '</ul></section>'
    : '';
  box.innerHTML = heading + overviewScores + controls + '</form></div>';
  box.scrollIntoView({ block: 'start', behavior: 'smooth' });
  const phoneBox = box.querySelector('[data-applicant-phone]');
  async function loadPhone() {
    phoneBox.textContent = '연락처를 불러오는 중입니다.';
    try {
      const { phone } = await rpc('applicant_contact', { program, app: id });
      if (!phoneBox.isConnected) return;
      const dial = (phone || '').replace(/[^+0-9]/g, '');
      phoneBox.innerHTML = '<strong>지원서 연락처</strong>' +
        (/^\+?\d{8,15}$/.test(dial) ? '<a class="wm-btn" href="tel:' + h(dial) + '">' + h(phone) + ' 전화 걸기</a>'
          : '<span>' + h(phone || '등록된 번호 없음') + '</span>');
    } catch (_) {
      if (!phoneBox.isConnected) return;
      phoneBox.innerHTML = '<button type="button">연락처 다시 불러오기</button>';
      phoneBox.querySelector('button').onclick = loadPhone;
    }
  }
  if (r.direct_joined_at) phoneBox.textContent = '초대 수락 · ' + when(r.direct_joined_at, true);
  else void loadPhone();
  box.querySelectorAll('[data-op]').forEach((b) =>
    b.onclick = run(async () => {
      const d = new FormData(byId('ops')), k = b.dataset.op;
      let action, args;
      if (k === 'entry' || k === 'tuition') {
        action = 'payment';
        args = { kind: k, value: d.get(k) };
      }
      if (k === 'assign' || k === 'replace') {
        action = 'assign';
        args = { member: d.get('member'), replace: k === 'replace' };
        if (!args.member) throw Error('심사위원을 선택해 주세요.');
      }
      if (k === 'reopen') {
        action = 'reopen';
        args = { at: isoKst(d.get('repair')) };
      }
      if (k === 'att') {
        action = 'interview_attendance';
        args = { value: d.get('att') };
      }
      if (k === 'slot' || k === 'class') {
        action = 'place_' + k;
        args = { group: d.get(k) };
        if (!args.group) throw Error('배정할 그룹을 선택해 주세요.');
      }
      if (['first', 'final', 'publish_first', 'publish_final'].includes(k)) {
        const publish = k.startsWith('publish_');
        const stage = k.replace('publish_', '');
        const scheduled = isoKst(d.get(stage + '_at'));
        action = 'decide';
        args = { stage, value: d.get(stage), at: publish ? scheduled || new Date().toISOString() : null, due: isoKst(d.get('due')) };
        if (!args.value) throw Error('선발 결과를 선택해 주세요.');
        const publication = publish
          ? (scheduled && Date.parse(scheduled) > Date.now() ? when(scheduled) + ' 공개' : '즉시 공개')
          : (r[stage + '_at'] ? '기존 발표를 취소하고 비공개 저장' : '비공개 저장');
        const { policy, slug } = desk.program;
        const privateTryout = policy.min_years != null || (policy.course ?? (slug === 'wonder-1' ? 'wondermonc' : 'standalone')) === 'wondermonc';
        if (
          !confirm(
            r.name + ' · ' + label(args.value) + ' · ' + publication +
              (publish && stage === 'first' && args.value === 'passed' && privateTryout ? '\n지원 현황에서 트라이아웃 안내도 열립니다.' : '') +
              '\n이 내용으로 ' + (publish ? '발표할까요?' : '저장할까요?'),
          )
        ) return;
      }
      await rpc(action, { app: id, ...args });
      await render();
      person(id);
      notice('변경 내용을 저장했습니다.');
    })
  );
}
const isPractice = (program) => /^wonder-(?:qa-|attendance-verification$)/.test(program?.slug || '');
async function init() {
  if (!await MONC.requireSession() || !await MONC.requireConsent()) return;
  me = await rpc('home');
  if (me.admin && !params.has('tab') && !gid) tab = 'class-list';
  const select = byId('cohort');
  if (!me.desks.length) {
    host.textContent = '배정된 업무가 없습니다.';
    select.disabled = true;
    return;
  }
  if (!me.desks.some((x) => x.id === gid)) {
    const programs = (me.programs || []).filter((g) => (g.policy.course ?? g.slug) === 'wondermonc' || g.slug === 'wonder-1');
    const now = Date.now();
    const open = (g) => g.phase === 'open' && Date.parse(g.starts_at) <= now && now < Date.parse(g.closes_at);
    const primary = (isTeaching(tab)
      ? programs.find((g) => !isPractice(g) && g.phase !== 'draft' && !open(g) && g.policy.training_start)
      : programs.find(open)) || programs.find((g) => !isPractice(g) && g.phase !== 'draft') || programs[0];
    gid = primary?.id || (me.desks.find((program) => !isPractice(program)) ?? me.desks[0]).id;
  }
  const cohorts = [...me.desks].sort((a, b) => Number(isPractice(a)) - Number(isPractice(b)));
  select.innerHTML = options(cohorts.map((x) => [x.id, (isPractice(x) ? '[테스트] ' : '') + x.name]), gid);
  select.onchange = run(async () => {
    if (!canLeaveAttendance()) {
      select.value = gid;
      return;
    }
    gid = select.value;
    filter = 'all';
    term = '';
    const target = new URL(location.href);
    target.searchParams.set('program', gid);
    target.searchParams.delete('class');
    for (const key of ['period', 'day', 'week', 'mission', 'state']) target.searchParams.delete(key);
    history.replaceState(null, '', target);
    await render();
  });
  await render();
  // 편집 중인 폼은 보존하고 목록만 갱신한다.
  let polling = false;
  setInterval(async () => {
    if (
      polling || document.hidden || tab !== 'roster' || byId('person')?.textContent ||
      host.querySelector('[data-check]:checked')
    ) return;
    const original = gid;
    polling = true;
    try {
      const update = await rpc('desk', { program: original });
      if (
        gid === original && tab === 'roster' && !byId('person')?.textContent &&
        !host.querySelector('[data-check]:checked')
      ) {
        desk = update;
        table();
      }
    } catch {
    } finally {
      polling = false;
    }
  }, 30000);
}
host.addEventListener('click', (event) => {
  const link = event.target.closest('[data-desk-view]');
  if (!link || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
  run(() => openView(link.dataset.deskView))(event);
});
run(init)();
