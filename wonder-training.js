import { byId, field, h, label, notice, options, player, rpc, run, when, won } from './wonder-common.js?v=20261204-video-storage';
import { careServices } from './wonder-services.js';
import { weekStarts } from './wonder-mission-periods.js?v=20261222-break';
import { missionLabel } from './wonder-class-training.js?v=20261222-break';
import { dailyFeed, videoLessonTitle } from './wonder-feed.js?v=20261226-100s';
import { createWeeklyGuide, weeklyState } from './wonder-weekly-guide.js?v=20261223-saturday';
import { dayOf } from './wonder-feed-api.js?v=20261215a';
let app = new URLSearchParams(location.search).get('app');
const host = byId('content');
const issueParams = new URLSearchParams(location.search);
let week=Number(issueParams.get('issueWeek'))||undefined, stopFeed, missionWeek;
const parts = [['summary', '이번 주 배운 점'], ['review', '이번 주 수업 후기'], ['change', '나의 변화'], [
  'goal',
  '다음 주 훈련 목표',
]];
const koreaDate = (value) => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Seoul' }).format(new Date(value));
const missionUrl = (task) => task.challenge?.mission && (!task.submitted_at || task.challenge.at)
  ? 'challenge-mission.html?id=' + encodeURIComponent(task.challenge.mission)
  : 'academy.html?' + new URLSearchParams({
  course: task.course_id, task: task.id, due: koreaDate(task.due_at), wonder: app,
});
async function init() {
  const session=await MONC.requireSession();
  if (!session || !await MONC.requireConsent()) return;
  window.WonderSubmission?.start(session.user?.id);
  if (issueParams.get('practice') === '1') {
    const {data,error} = await MONC.sb.rpc('wonder_admin_practice');
    if (error || !data) {
      host.textContent = '';
      throw Error(error?.code === '42501' ? '관리자만 미션 테스트를 이용할 수 있어요.' : '테스트반을 열지 못했어요. 다시 시도해 주세요.');
    }
    app = data;
  }
  if (!app) throw Error('마이페이지에서 수강 기록을 선택해 주세요.');
  await refresh();
}
async function refresh() {
  const d = await rpc('training', { app }), r = d.receipt;
  const today = koreaDate(Date.now());
  const opened = new Set([...host.querySelectorAll('details[id][open]')].map((detail) => detail.id));
  byId('trainingTitle').textContent = d.practice ? '미션 테스트' : d.own ? '나의 원더몬크' : '수강 기록';
  if (d.practice) {
    const back = document.querySelector('.wm-back');
    back.href = 'wonder-desk.html?tab=missions';
    back.textContent = '← 원더몬크 관리';
  }
  byId('student').textContent = [r.class, d.own ? '' : d.student].filter(Boolean).join(' · ');
  let serverTime = Date.parse(d.mission_now);
  let receivedAt = performance.now();
  const now = () => Number.isFinite(serverTime) ? serverTime + performance.now() - receivedAt : Date.now();
  const guide = d.own && !d.practice && !d.can_teach && d.weeks.length === 6 &&
    d.weeks.every((item,i) => item.week === i+1 && item.report_opens_at)
    ? document.createElement('section') : null;
  const initial = guide && weeklyState(d.weeks, now());
  const w = (guide ? initial.report : d.weeks.find((x) => x.week === week)) ||
    d.weeks.find((x) => Date.parse(x.deadline) >= now()) ||
    d.weeks.filter((x) => x.deadline).at(-1) || d.weeks[0];
  week = w.week;
  const sessions = d.sessions || [];
  const weekSessions = sessions.filter((s) => s.week === week);
  const attendanceTotal = d.attendance_total ?? d.week_count;
  const attendanceElapsed = d.attendance_elapsed ?? d.week_count;
  const bySession = Object.hasOwn(w, 'report_opens_at') && !!w.report_opens_at;
  const reportFields = w => parts.map(([k, title]) =>
    field(title, k, w.report?.[k], { required: true, long: true })
  ).join('');
  function reportMarkup(w, expanded) {
    const week = w.week;
    const bySession = !!w.report_opens_at;
    const upcoming = bySession && now() < Date.parse(w.report_opens_at);
    const expired = bySession && now() > Date.parse(w.deadline);
    const canSend = !r.refund_state && !upcoming && !(expired && w.report_at);
    const reportState = w.exception_note && w.report_at ? '예외 인정'
      : w.report_at ? (w.deadline && Date.parse(w.report_at)>Date.parse(w.deadline) ? '마감 후 제출' : '제출 완료')
      : upcoming ? '수업 예정' : w.deadline ? '미제출' : '마감 미정';
    return '<details id="weekReport" class="wm-training-section"' +
      (guide && !weeklyState(d.weeks, now()).report ? ' hidden' : '') +
      (expanded || !d.own ? ' open' : '') + '><summary><span>주간 미션</span><small>' +
      week + '주차 · ' + reportState + '</small></summary>' +
      (guide ? '' : '<label class="wm-field wm-training-week"><span>주차</span><select id="week">' +
      options(d.weeks.map((v) => [v.week, v.week + '주차' + (v.report_at ? ' · 제출 완료' : '')]), week) + '</select></label>') +
      '<p class="hint">' + (w.deadline ? '마감 ' + h(when(w.deadline)) : '아직 마감일이 정해지지 않았습니다.') +
      (w.report_at ? ' · ' + h(when(w.report_at)) + ' 제출' : '') + '</p>' +
      (upcoming ? '<p class="hint">' + h(when(w.report_opens_at)) + ' 수업 시작 후 제출할 수 있어요.</p>' : '') +
      (expired && !w.report_at ? '<p class="hint">마감 후 제출은 선생님의 예외 인정이 있어야 환급에 반영됩니다.</p>' : '') +
      (w.exception_note ? '<p>예외 인정 · ' + h(w.exception_note) + '</p>' : '') +
      (d.own
        ? '<form id="report"><fieldset style="padding:0;border:0;min-width:0"' + (canSend ? '' : ' disabled') + '>' +
          reportFields(w) + '</fieldset>' + (d.practice ? '' : '<label class="choice"><input name="consent" id="consent" type="checkbox" ' + (w.consent_at ? 'checked' : '') +
          '>이번 수업 후기를 이름 없이 MONC 홈페이지·인스타그램에 소개하는 데 동의합니다. (선택)</label>' +
          '<p class="hint">후기 내용과 홍보 동의 여부는 과제 인정에 영향을 주지 않습니다.</p>') + '<div class="wm-actions">' +
          (canSend ? '<button class="primary">' + (w.report_at ? '주간 미션 다시 제출' : expired ? '마감 후 제출' : '주간 미션 제출') + '</button>' : '') +
          (!d.practice && w.report_at ? '<button type="button" id="saveConsent">홍보 동의 변경</button>' : '') +
          '</div></form>'
        : '<dl class="wm-data">' +
          parts.map(([k, title]) => '<dt>' + title + '</dt><dd class="prose">' + h(w.report?.[k] || '미제출') + '</dd>')
            .join('') +
          '</dl>') +
      (d.can_teach && w.report_at && !r.refund_state
        ? '<form id="reportException" class="wm-row">' + field('마감 후 제출 인정 사유', 'reason', w.exception_note, { required: true }) +
          '<button>제출 인정</button></form>' : '') + '</details>';
  }
  const reportSection = reportMarkup(w, opened.has('weekReport'));
  const attendanceEntries = [
    ...sessions.map((s) => '<li><div><strong>' + h(s.title) + '</strong><p class="hint">' + h(when(s.starts_at)) +
      '</p></div><span>' + h(s.cancelled ? '휴강' : s.status ? label(s.status) : Date.parse(s.starts_at) > Date.now() ? '수업 예정' : '확인 중') +
      '</span>' + (s.reason ? '<p class="hint wm-record-reason">' + h(s.reason) + '</p>' : '') + '</li>'),
    ...d.weeks.filter((v) => v.attendance && !sessions.some((s) => v.week === s.week)).map((v) =>
      '<li><strong>' + v.week + '주차 수업</strong><span>' + h(label(v.attendance)) + '</span></li>'),
  ];
  const attendanceSection = '<details id="myAttendance" class="wm-training-section"' +
    (opened.has('myAttendance') ? ' open' : '') + '><summary><span>' + (d.own ? '내 출석' : '출석 기록') +
    '</span><small>' + d.present + '회 출석 인정</small></summary>' +
    (attendanceEntries.length ? '<ul class="wm-record-list">' + attendanceEntries.join('') + '</ul>'
      : '<p class="hint">표시할 수업이나 출석 기록이 없습니다.</p>') +
    (attendanceElapsed ? '<p class="hint">지난 수업 출석률 ' + Math.round(d.present * 100 / attendanceElapsed) + '%' +
      (d.attendance_unrecorded ? ' · 확인 중인 수업 ' + d.attendance_unrecorded + '회' : '') + '</p>' : '') +
    d.weeks.filter((v) => v.correction).map((v) =>
      '<p class="wm-check">' + v.week + '주차 확인 요청 · ' + h(v.correction) + '</p>').join('') +
    (d.own
      ? '<details id="correction" class="wm-record-request"' + (opened.has('correction') ? ' open' : '') +
        '><summary>출석·미션 기록 문의</summary><form id="correct">' +
        '<label class="wm-field"><span>확인할 주차</span><select name="week">' +
        options(d.weeks.map((v) => [v.week, v.week + '주차']), week) + '</select></label>' +
        field('확인이 필요한 내용', 'reason', '', { required: true }) + '<button>확인 요청 보내기</button></form></details>'
      : (d.can_teach && !weekSessions.length && !r.refund_state
        ? '<form id="attendance" class="wm-check"><p>' + week + '주차 출석</p><div class="wm-row"><label class="wm-field"><span>출석 상태</span><select name="value">' +
          options([['present', '출석'], ['absent', '결석'], ['excused', '예외 인정']], w.attendance) + '</select></label>' +
          field('예외 인정 사유', 'reason') + '<button>출석 기록 저장</button></div></form>'
        : '')) + '</details>';
  const taskRow = (t, submitted = false, primary = false) => {
    const lesson=videoLessonTitle(t,d.practice);
    const name=lesson||t.title;
    const action=t.video_pending?'임시 영상 확인':lesson?(submitted?'영상·제출본 보기':'영상 보기'):submitted?'제출본 보기':
      t.fullbody?'영상 올리기':t.intro?'촬영하기':t.challenge?.mission?'챌린지 열기':'미션 열기';
    return '<li><div><strong>' + h(name) + '</strong>' +
      '<p class="hint">' + (t.required ? '필수' : '선택') + ' · ' + h(when(t.due_at)) + ' 마감</p>' +
      (t.video_pending ? '<p class="hint">임시 제출 · 최종 확정 전</p>' : '') +
      (t.challenge ? '<p class="hint">DAY ' + h(t.challenge.day) + ' · ' +
        (t.challenge.at ? '챌린지 제출 자동 반영' : t.submitted_at ? '직접 제출' : t.challenge.mission ? '챌린지에서 한 번만 제출하세요.' : '연결 전 · 직접 제출 가능') + '</p>' : '') + '</div>' +
      (!d.own || t.status !== 'upcoming' ? '<span class="wm-mission-state" data-state="' +
        h(t.status) + '">' + h(missionLabel(t)) + '</span>' : '') +
      (t.reason ? '<p class="hint wm-record-reason">' + h(t.reason) + '</p>' : '') +
      (d.own && (t.status !== 'excused' || t.submitted_at) ? '<a class="wm-btn ' + (primary ? 'primary' : 'quiet') +
        ' wm-mission-action" href="' + h(missionUrl(t)) +
        '" aria-label="' + h(name + ' ' + action) + '">' + action + '</a>' : '') +
      (d.admin && !d.own && t.reopen_version && !r.refund_state
        ? '<button class="wm-mission-action" data-reopen-video="' + h(t.id) + '">영상 확정 해제</button>' : '') +
      (d.admin && !r.refund_state
        ? '<button class="wm-mission-action" data-task="' + h(t.id) + '" data-required="' + t.required + '">' +
          (t.required ? '선택 미션으로 변경' : '필수 미션으로 변경') + '</button>' : '') + '</li>';
  };
  const needsSubmission = (task) => ['upcoming', 'missing'].includes(task.status);
  function studentMissions(data, historyOpen) {
    const start = Date.parse(data.mission_start);
    const numbered = Number.isFinite(start) && data.mission_now && data.week_count;
    const starts = numbered ? weekStarts(data.mission_start, data.week_count, data.break_start) : [];
    const weekOf = day => Math.max(1, starts.filter((first) => first <= day).length);
    const serverDay = numbered && dayOf(data.mission_now);
    if (numbered && serverDay < data.mission_start) {
      return '<h2>주차별 미션</h2><p class="hint">1주차 미션은 ' + h(data.mission_start) + ' 00:00에 공개됩니다. (한국 시간)</p>';
    }
    const latest = numbered ? weekOf(serverDay) : 1;
    const selected = missionWeek && missionWeek < latest ? missionWeek : latest;
    const tasks = data.tasks.filter(t => !numbered || weekOf(dayOf(t.due_at)) === selected);
    const pending = tasks.filter(needsSubmission).sort((a,b) => Number(a.status === 'missing') - Number(b.status === 'missing'));
    const finished = tasks.filter(t => !needsSubmission(t));
    const heading = numbered ? '<div class="wf-week-heading"><h2>주차별 미션</h2>' +
      '<select aria-label="미션 주차" data-mission-week>' +
      options(Array.from({ length:latest },(_,i) => {
        const n = latest-i, date = Date.parse(starts[n-1]);
        const short = at => new Date(at).toISOString().slice(5,10).replace("-","/");
        return [n,n+'주차 · '+short(date)+' ~ '+short(date+6*86400000)];
      }),selected) + '</select></div>' : '<h2>해야 할 미션</h2>';
    return heading +
      (pending.length ? '<ul class="wm-record-list">' + pending.map((t,i) => taskRow(t,false,i===0)).join('') + '</ul>' :
        '<p class="hint">' + (tasks.length ? '남은 미션이 없습니다.' : '공개된 미션이 없습니다.') + '</p>') +
      (finished.length ? '<details id="missionHistory" class="wm-record-request"' +
        (historyOpen || selected < latest ? ' open' : '') + '><summary>제출 기록·피드백</summary><ul class="wm-record-list">' +
        finished.map(t => taskRow(t,true)).join('') + '</ul></details>' : '');
  }
  const taskSection = '<section class="wm-training-section">' +
    (d.own ? '<div id="studentMissions">' + studentMissions(d,opened.has('missionHistory')) + '</div>'
      : '<h2>미션 기록</h2><ul class="wm-record-list">' + d.tasks.map((t) => taskRow(t)).join('') + '</ul>' +
        (d.tasks.length ? '' : '<p class="hint">등록된 미션이 없습니다.</p>')) +
    (d.can_teach && d.tasks.length && !r.refund_state
      ? '<form id="taskException" class="wm-row"><label class="wm-field"><span>예외 인정할 미션</span><select name="task">' +
        options(d.tasks.map((t) => [t.id, t.title])) + '</select></label>' +
        field('인정 사유', 'reason', '', { required: true }) + '<button>예외 승인</button></form>'
      : '') +
    '</section>';
  const refundStatus = r.refund_state ? label(r.refund_state) : d.eligible ? '승인 대기' : '조건 확인 중';
  stopFeed?.();
  host.innerHTML = d.practice
    ? '<p class="hint">확정한 영상은 관리자끼리만 볼 수 있어요. 실제 반과 챌린지에는 기록되지 않아요.</p><div id="wmFeed" hidden></div>' +
      '<section class="wm-training-section"><a class="wm-btn" href="sojae.html?category=wonder&amp;view=practice">원더몬크 소재 발굴 테스트</a></section>' + taskSection + reportSection
    : (d.own ? '<div id="wmFeed" hidden></div>' +
    '<section class="wm-training-section"><a class="wm-btn" href="' + h('sojae.html?' + new URLSearchParams({
      category: 'wonder', app, tab: 'archive',
    })) + '">원더몬크 소재 아카이브</a></section>' : '') + taskSection + reportSection + attendanceSection +
    '<details id="myRefund" class="wm-training-section"' + (opened.has('myRefund') || !d.own ? ' open' : '') +
    '><summary><span>환급·완주</span><small>' + h(refundStatus) + '</small></summary><dl class="wm-data">' +
    '<dt>출석 인정</dt><dd>' + d.present + ' / ' + attendanceTotal + '회</dd>' +
    '<dt>필수 데일리 미션 인정</dt><dd>' + (d.tasks_total ? d.tasks_done + ' / ' + d.tasks_total + '개' : '등록 전') + '</dd>' +
    '<dt>주간 미션 인정</dt><dd>' + d.reports + ' / ' + d.week_count + '개</dd>' +
    (bySession ? '<dt>환급 기준</dt><dd>출석·필수 데일리 미션·주간 미션 모두 100% 인정 및 수강료 확인 후, 마지막 주간 미션 마감 뒤 승인</dd>' : '') +
    '<dt>환급</dt><dd>' + h(r.refund_state ? refundStatus + ' · ' + won(r.refund_amount) : refundStatus) + '</dd>' +
    '<dt>완주</dt><dd>' + (r.completed ? h(when(r.completed)) + ' 승인' : '확인 전') + '</dd><dt>올케어 기간</dt><dd>' +
    (r.care
      ? h(r.care.starts_on) + ' ~ ' + h(r.care.ends_on) + ' · 잔여 ' +
        Math.max(
          0,
          Math.ceil(
            (Date.parse(r.care.ends_on + 'T00:00:00+09:00') + 86400000 -
              Math.max(Date.now(), Date.parse(r.care.starts_on + 'T00:00:00+09:00'))) / 86400000,
          ),
        ) + '일'
      : d.allcare_available === false && r.completed
      ? '정규반 연결 준비 중'
      : '부여 전') +
    '</dd></dl>' +
    (guide ? '<div id="closedReportActions"></div>' : '') +
    (r.care
      ? '<ul class="wm-list">' + careServices.filter(([k]) =>
        d.services[k]
      ).map(([k, title, href]) =>
        '<li>' + (today >= r.care.starts_on && today <= d.services[k]
          ? '<a class="wm-btn" href="' + (d.service_courses[k] ? 'academy.html' : href) + '">' + title + '</a>'
          : title + (today < r.care.starts_on ? ' · 이용 예정' : ' · 이용 종료')) +
        ' <span class="hint">' + h(d.services[k]) + '까지</span></li>'
      ).join('') + '</ul>'
      : '') +
    (d.admin
      ? (!r.refund_state && d.eligible ? '<div class="wm-actions"><button id="approve">환급 승인</button></div>' : '') +
        (r.refund_state === 'approved'
          ? '<form id="paid" class="wm-row">' + field('계좌이체 확인번호 또는 메모', 'reference', '', { required: true }) +
            '<button>지급 완료 기록</button></form>' : '') +
        '<form id="complete" class="wm-row">' +
        field('완주 확인 근거', 'reason', '', { required: true }) + '<button>완주 승인</button></form>' +
        (d.allcare_available === false
          ? '<p class="hint">정규반 올케어 권한 연결을 준비 중입니다.</p>'
          : r.care
          ? '<form id="extend" class="wm-row">' +
            field('연장 종료일', 'end', r.care.ends_on, { type: 'date', required: true, min: r.care.ends_on }) +
            '<button>올케어 연장</button></form>'
          : '<form id="care" class="wm-row">' + field('올케어 시작일', 'start', '', { type: 'date', required: true }) +
            field('종료일 (비우면 기수 설정 적용)', 'end', '', { type: 'date' }) +
            '<button>기존 정규반 권한 연결</button></form>')
      : '') +
    '</details><details id="myGrowth" class="wm-training-section"' + (opened.has('myGrowth') ? ' open' : '') +
    '><summary><span>성장 기록</span></summary><details><summary>최초 영상과 훈련 영상 비교</summary><p class="prose">' +
    h(d.baseline.improve || '') +
    '</p><div class="wm-grid"><div><button id="baseline">최초 영상 재생</button><div id="basePlayer"></div></div><div>' +
    (d.training_videos?.length
      ? '<label class="wm-field"><span>비교할 훈련 영상</span><select id="later">' +
        options(d.training_videos.map((v) => [v.id, v.title + ' · ' + when(v.at)])) +
        '</select></label><button id="compare">훈련 영상 재생</button><video controls playsinline id="laterPlayer" class="wm-local" hidden></video>'
      : '<p class="hint">제출한 훈련 영상이 이곳에 표시됩니다.</p>') +
    '</div></div>' +
    '<p><a href="academy.html">훈련 이후 영상·피드백 보기</a></p></details>' +
    (d.can_teach
      ? '<details><summary>선발 당시 강점과 보완점</summary>' + d.diagnostics.map((x) =>
        '<h3>' + (x.stage === 'video' ? '영상면접' : '대면면접') + '</h3><dl class="wm-data">' +
        [['강점', x.strength], ['보완점', x.improve], ['성장 가능성', x.growth]].filter(([, v]) =>
          v
        ).map(([k, v]) => '<dt>' + k + '</dt><dd>' + h(v) + '</dd>').join('') + '</dl>'
      ).join('') + '</details><form id="guidance">' +
        field('수강생과 공유할 지도 방향', 'note', d.guidance, { required: true, long: true }) +
        '<button>지도 방향 저장</button></form>'
      : (d.guidance ? '<h3>담당 강사 지도 방향</h3><p class="prose">' + h(d.guidance) + '</p>' : '')) +
    '<h3>항공사별 채용 결과</h3><ul class="wm-list">' +
    d.outcomes.map((x) => '<li>' + h(x.airline) + ' · ' + h(x.round_name) + ' · ' + h(x.stage) + '</li>').join('') +
    '</ul>' +
    (d.own
      ? '<form id="outcome"><div class="wm-grid">' + field('항공사', 'airline', '', { required: true }) +
        field('채용 회차', 'round', '', { required: true }) + field('도달 전형·결과', 'stage', '', { required: true }) +
        '</div><button>채용 결과 저장</button></form>'
      : '') +
    '</details>';

  if (guide) {
    guide.hidden = true;
    byId('wmFeed').after(guide);
  }
  let renderGuide, currentWeek = w;
  // 안내가 먼저 바뀌는 토요일에도 마감 전 작성 중인 제출란은 그대로 둔다.
  function updateReport(next) {
    const report = byId('report');
    const changed = [...report.querySelectorAll('textarea')].some(field => field.value !== field.defaultValue) ||
      byId('consent').checked !== byId('consent').defaultChecked;
    const draft = changed && next.week === currentWeek.week && !report.querySelector('fieldset').disabled
      ? formData('report') : null;
    const section = byId('weekReport');
    const expanded = section.open && next.week === currentWeek.week;
    currentWeek = next;
    week = next.week;
    section.outerHTML = reportMarkup(next, expanded);
    if (draft && !byId('report').querySelector('fieldset').disabled) {
      for (const [name] of parts) byId('report').elements[name].value = draft[name];
      byId('consent').checked = !!draft.consent;
    }
    bindStudentReport(next);
  }
  if (!guide) byId('week').onchange = run(async (e) => {
    week = Number(e.target.value);
    await refresh();
    byId('week').focus({ preventScroll: true });
  });
  if (!d.practice) byId('baseline').onclick = run(async () => {
    const el = byId('basePlayer');
    el.className = 'wm-player';
    await player(el, d.video);
  });
  for(const button of host.querySelectorAll('[data-reopen-video]')){
    button.onclick=run(async()=>{
      const task=d.tasks.find(x=>x.id===button.dataset.reopenVideo);
      if(!task?.reopen_version || !d.admin || d.own)return;
      if(!confirm(d.student+' 학생의 '+task.title+' ('+when(task.due_at)+' 마감) 확정을 해제할까요?\n\n학생만 보는 임시 영상으로 돌아갑니다. 반 공유와 연결 과제 인정이 해제되며 다시 확정한 시각으로 지각 여부를 판정합니다.'))return;
      const {data,error}=await MONC.sb.rpc('academy_api',{p_action:'reopen_video',p:{
        app,task_id:task.id,version_id:task.reopen_version
      }});
      if(error || !data?.reopened)throw Error('확정을 해제하지 못했습니다. 최신 수강 기록과 권한을 확인해 주세요.');
      await refresh();
      notice('확정을 해제했습니다. 학생이 임시 영상을 확인하고 다시 확정할 수 있습니다.');
    });
  }
  if (byId('compare')) {
    byId('compare').onclick = run(async () => {
      const res = await MONC.sb.functions.invoke('academy-media', {
        body: { action: 'read', params: { id: byId('later').value } },
      });
      if (res.error || !res.data?.url) throw Error('훈련 영상의 보관 기간과 재생 권한을 확인해 주세요.');
      byId('laterPlayer').src = res.data.url;
      byId('laterPlayer').hidden = false;
    });
  }
  const formData = (id) => Object.fromEntries(new FormData(byId(id)));
  async function update(action, args, msg) {
    const send=()=>rpc(action,{app,...args});
    if(action==='report' && window.WonderSubmission) {
      try { await WonderSubmission.submit({source:'weekly',app,week:args.week},{app,...args},send); }
      catch(e) { throw Error(/^[가-힣]/.test(e.message)?e.message:'주간 미션 제출을 확인하지 못했어요. 연결을 확인하고 다시 시도해 주세요.'); }
    } else await send();
    await refresh();
    notice(msg);
  }
  function submitReport(week, form) {
    const raw = Object.fromEntries(new FormData(form));
    return update('report', {
      week,
      report: Object.fromEntries(parts.map(([k]) => [k, raw[k]])),
      consent: !!raw.consent,
    }, '주간 미션을 제출했습니다.');
  }
  // 마감한 과제는 안내를 다시 열지 않고 예외 제출과 홍보 동의 변경만 지원한다.
  function syncClosedActions(data, at) {
    const root = byId('closedReportActions');
    const closed = data.weeks.filter(row => Date.parse(row.deadline) + 1 <= at &&
      (row.report_at || !data.receipt.refund_state));
    for (const item of [...root.children]) {
      if (!closed.some(row => row.week === Number(item.dataset.week))) item.remove();
    }
    for (const row of closed) {
      const { week, report_at, consent_at } = row;
      const key = JSON.stringify([report_at, consent_at]);
      let item = root.querySelector('[data-week="'+week+'"]');
      if (item?.dataset.key === key) continue;
      if (!item) {
        item = document.createElement('details');
        item.dataset.week = week;
        root.append(item);
      }
      item.dataset.key = key;
      const action = report_at ? '후기 홍보 동의 변경' : '마감 후 제출';
      item.innerHTML = '<summary>'+week+'주차 '+action+'</summary><form>' +
        (report_at ? '' : '<p class="hint">환급에 반영하려면 선생님의 예외 인정이 필요합니다.</p>'+reportFields(row)) +
        '<label class="choice"><input type="checkbox" name="consent" '+(consent_at ? 'checked' : '')+
        '>이 후기를 이름 없이 MONC 홈페이지·인스타그램에 소개하는 데 동의합니다. (선택)</label>' +
        '<button>'+action+'</button></form>';
      const form = item.querySelector('form');
      if (!report_at && currentWeek.week === week && !byId('report').querySelector('fieldset').disabled) {
        const draft = formData('report');
        for (const [name] of parts) form.elements[name].value = draft[name];
        form.elements.consent.checked = !!draft.consent;
      }
      form.onsubmit = run(() => report_at
        ? update('consent', { week, consent: form.elements.consent.checked }, '이 후기의 홍보 동의를 변경했습니다.')
        : submitReport(week, form));
    }
  }
  function bindStudentReport(w) {
    const week = w.week;
    const form = byId('report');
    const canSend = !form.querySelector('fieldset').disabled;
    form.onsubmit = run(() => canSend && submitReport(week, form));
    if (byId('saveConsent')) {
      byId('saveConsent').onclick = run(() => {
        if (canSend && byId('consent').checked && formData('report').review !== w.report.review) {
          throw Error('수정한 후기 내용을 먼저 제출해 주세요.');
        }
        return update('consent', { week, consent: byId('consent').checked }, '이 후기의 홍보 동의를 변경했습니다.');
      });
    }
  }
  if (d.own) {
    bindStudentReport(w);
    if (guide) syncClosedActions(d, now());
    if (!d.practice) byId('correct').onsubmit = run(() => {
      const request = formData('correct');
      return update('correct', { week: Number(request.week), reason: request.reason }, '담당 강사에게 확인을 요청했습니다.');
    });
    if (!d.practice) byId('outcome').onsubmit = run(() => update('outcome', formData('outcome'), '채용 결과를 기록했습니다.'));
  }
  if (d.can_teach) {
    byId('guidance').onsubmit = run(() =>
      update('guidance', { ...formData('guidance'), previous: d.guidance || '' }, '지도 방향을 저장했습니다.')
    );
    const attendance = byId('attendance');
    if (attendance) {
      const requireReason = () => {
        const reason = attendance.elements.reason;
        reason.required = attendance.elements.value.value === 'excused';
        reason.disabled = !reason.required;
        reason.closest('label').hidden = !reason.required;
      };
      attendance.elements.value.onchange = requireReason;
      requireReason();
      attendance.onsubmit = run(() => update('attendance', { week, ...formData('attendance') }, '출결을 저장했습니다.'));
    }
    if (byId('reportException')) byId('reportException').onsubmit = run(() =>
      update('exception', { week, ...formData('reportException') }, '예외 사유를 기록했습니다.')
    );
    if (byId('taskException')) {
      const target=issueParams.get('issueTask');
      if(target && d.tasks.some(t=>t.id===target)) byId('taskException').elements.task.value=target;
      byId('taskException').onsubmit = run(() =>
        update('task_exception', formData('taskException'), '과제 예외를 승인했습니다.')
      );
    }
  }
  // 선생님은 보고 있는 학생의 문서로, 학생은 자기 문서로 이동한다.
  const anchor = host.firstElementChild;
  if (!d.practice) void MONC.sb.rpc('wonder_log', { act: 'entry', p: { app } }).then(({ data, error }) => {
    if (error || !data?.enabled || !anchor?.isConnected) return;
    const link = document.createElement('a');
    link.className = 'wm-btn primary';
    link.href = data.trial ? 'wonder-log.html?trial=1' : 'wonder-log.html?app=' + encodeURIComponent(data.app);
    link.textContent = data.teacher ? '담당 학생 원더로그' : '원더로그';
    link.style.fontFamily = 'Pretendard, sans-serif';
    link.style.marginBottom = '14px';
    anchor.before(link);
    if (guide && !data.trial && !data.teacher && data.app === app) {
      renderGuide = createWeeklyGuide(guide, link.href);
      renderGuide(weeklyState(d.weeks, now()).guide, now(), r.refund_state);
    }
  }).catch(() => {});
  if (d.own) {
    const feedRoot = byId('wmFeed');
    const box = byId('studentMissions');
    const feed = dailyFeed(feedRoot, app, d.tasks, missionUrl, null, d.practice, guide);
    let latest = d, midnight, syncing = false;
    box.onchange = event => {
      if (!event.target.matches('[data-mission-week]')) return;
      missionWeek = Number(event.target.value);
      box.innerHTML = studentMissions(latest,false);
      box.querySelector('select')?.focus({ preventScroll:true });
    };
    // 0시 경계와 백그라운드 복귀 시 목록만 다시 받아 작성 중인 주간 미션과 댓글을 보존한다.
    function schedule() {
      clearTimeout(midnight);
      if (!latest.mission_now || !latest.mission_start) return;
      const tomorrow = Date.parse(dayOf(latest.mission_now) + 'T00:00:00+09:00') + 86400000;
      const boundaries = guide ? latest.weeks.flatMap(row => [Date.parse(row.report_opens_at), Date.parse(row.deadline)+1]) : [];
      const next = Math.min(tomorrow, ...boundaries.filter(at => at > Date.parse(latest.mission_now)));
      midnight = setTimeout(syncMissions,next-Date.parse(latest.mission_now)+500);
    }
    async function syncMissions() {
      if (document.hidden || syncing || !box.isConnected) return;
      if (!latest.mission_now) return feed.updateTasks(latest.tasks);
      syncing = true;
      try {
        const fresh = await rpc('training',{app});
        if (!box.isConnected || !fresh.own) return;
        if (dayOf(fresh.mission_now) !== dayOf(latest.mission_now)) missionWeek = null;
        if (guide) {
          const at = Date.parse(fresh.mission_now);
          const before = Date.parse(latest.mission_now);
          serverTime = at;
          receivedAt = performance.now();
          d.weeks = fresh.weeks;
          const state = weeklyState(fresh.weeks, at);
          renderGuide?.(state.guide, at, fresh.receipt.refund_state);
          syncClosedActions(fresh, at);
          const next = state.report;
          if (!next) byId('weekReport').hidden = true;
          else if (byId('weekReport').hidden || next.week !== currentWeek.week ||
            next.report_at !== currentWeek.report_at || next.deadline !== currentWeek.deadline ||
            next.consent_at !== currentWeek.consent_at || next.exception_note !== currentWeek.exception_note ||
            next.report_opens_at !== currentWeek.report_opens_at ||
            (before < Date.parse(next.report_opens_at) && at >= Date.parse(next.report_opens_at))) {
            updateReport(next);
          }
        }
        latest = fresh;
        box.innerHTML = studentMissions(fresh,byId('missionHistory')?.open);
        feed.updateTasks(fresh.tasks);
        schedule();
      } catch {
        if (!box.isConnected) return;
        clearTimeout(midnight);
        midnight = setTimeout(syncMissions,60000);
      } finally { syncing=false; }
    }
    const stop = () => {
      clearTimeout(midnight);
      document.removeEventListener('visibilitychange',syncMissions);
      window.removeEventListener('pagehide',onHide);
      feed.dispose();
    };
    schedule();
    document.addEventListener('visibilitychange',syncMissions);
    window.addEventListener('pagehide',onHide);
    function onHide(event) {
      if (!event.persisted) stop();
    }
    stopFeed = stop;
  }
  if (d.admin) {
    host.querySelectorAll('[data-task]').forEach((b) =>
      b.onclick = run(() => {
        if (confirm('이 반 수강생 모두에게 변경된 필수 과제 기준을 적용할까요?')) {
          return update(
            'task_required',
            { task: b.dataset.task, required: b.dataset.required !== 'true' },
            '과제 기준을 변경했습니다.',
          );
        }
      })
    );
    if (byId('approve')) byId('approve').onclick = run(() => {
      if (confirm('현재 이행 기록으로 환급을 승인할까요?')) {
        return update('refund', { value: 'approved' }, '환급을 승인했습니다.');
      }
    });
    if (byId('paid')) byId('paid').onsubmit = run(() => {
      if (confirm('실제 이체가 끝난 건으로 기록할까요?')) {
        return update('refund', { value: 'paid', ...formData('paid') }, '지급 완료를 기록했습니다.');
      }
    });
    byId('complete').onsubmit = run(() => update('complete', formData('complete'), '완주를 승인했습니다.'));
    if (byId('care')) {
      byId('care').onsubmit = run(() => {
        const v = formData('care');
        return update('care', { start: v.start, end: v.end || null }, '정규반 올케어 이용 권한을 연결했습니다.');
      });
    }
    if (byId('extend')) {
      byId('extend').onsubmit = run(() => update('care_extend', formData('extend'), '올케어 종료일을 연장했습니다.'));
    }
  }
}
run(init)();
window.addEventListener('pageshow', (event) => {
  if (event.persisted) run(init)();
});
