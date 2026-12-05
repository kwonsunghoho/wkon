import { byId, field, h, label, notice, options, player, rpc, run, when, won } from './wonder-common.js?v=20261204-video-storage';
import { careServices } from './wonder-services.js';
import { missionLabel } from './wonder-class-training.js?v=20261205-class-sessions';
const app = new URLSearchParams(location.search).get('app'), host = byId('content');
let data, week = 1;
const parts = [['summary', '이번 주 훈련 서머리'], ['review', '이번 주 수업 후기'], ['change', '나의 변화'], [
  'goal',
  '다음 주 훈련 목표',
]];
function metric(title, value) {
  return '<div><span>' + h(title) + '</span><strong>' + h(value) + '</strong></div>';
}
async function init() {
  if (!await MONC.requireSession() || !await MONC.requireConsent()) return;
  if (!app) throw Error('마이페이지에서 수강 기록을 선택해 주세요.');
  await refresh();
}
async function refresh() {
  data = await rpc('training', { app });
  const d = data, r = d.receipt;
  const today = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Seoul' }).format(new Date());
  byId('student').textContent = [r.class, d.student].filter(Boolean).join(' · ');
  const w = d.weeks.find((x) => x.week === week) || d.weeks[0];
  week = w.week;
  const sessions = (d.sessions || []).filter((s) => s.week === week);
  const attendanceTotal = d.attendance_total ?? d.week_count;
  const attendanceNow = d.attendance_elapsed ?? d.week_count;
  host.innerHTML = '<div class="wm-metrics">' + metric('인정 출석', d.present + ' / ' + attendanceTotal) +
    metric('필수 과제', d.tasks_done + ' / ' + d.tasks_total) +
    metric('주간 리포트 인정', d.reports + ' / ' + d.week_count) +
    metric('환급 조건', d.eligible ? '충족' : '확인 중') + '</div>' +
    (d.sessions?.length
      ? '<p class="hint">진행된 출석 기준 ' + (attendanceNow ? Math.round(d.present * 100 / attendanceNow) + '%' : '집계 전') +
        ' · 미기록 ' + d.attendance_unrecorded + '회</p>' : '') +
    '<section class="wm-paper"><div class="wm-line"><h2>주간 훈련 리포트</h2><label>훈련 주차 <select id="week">' +
    options(d.weeks.map((v) => [v.week, v.week + '주차']), week) + '</select></label></div>' +
    '<p class="hint">리포트 마감 ' + h(when(w.deadline)) + ' · 출결 ' +
    (sessions.length ? w.recognized + '/' + w.required_sessions + '회 인정' : h(label(w.attendance))) + ' · ' +
    (w.report_at ? '제출 ' + h(when(w.report_at)) : '미제출') + '</p>' +
    (sessions.length
      ? '<ul class="wm-list">' + sessions.map((s) => '<li><strong>' + h(s.title) + '</strong> · ' +
        h(s.cancelled ? '회차 취소' : s.status ? label(s.status) : Date.parse(s.starts_at) > Date.now() ? '예정' : '미기록') +
        '<p class="hint">' + h(when(s.starts_at)) + (s.reason ? ' · ' + h(s.reason) : '') + '</p></li>').join('') + '</ul>'
      : '') +
    (w.correction ? '<p class="wm-check">정정 요청 · ' + h(w.correction) + '</p>' : '') +
    (w.exception_note ? '<p>예외 인정 · ' + h(w.exception_note) + '</p>' : '') +
    (d.own
      ? '<form id="report">' + parts.map(([k, title]) =>
        field(title, k, w.report?.[k], { required: true, long: true })
      ).join('') +
        '<label class="choice"><input name="consent" id="consent" type="checkbox" ' + (w.consent_at ? 'checked' : '') +
        '>이번 수업 후기 문항의 글을 이름 없이 MONC 홈페이지·인스타그램에 소개하는 데 동의합니다. (선택)</label>' +
        '<p class="hint">후기 내용과 홍보 동의 여부는 과제 인정에 영향을 주지 않습니다.</p><div class="wm-actions">' +
        (!r.refund_state ? '<button class="primary">주간 리포트 제출</button>' : '') +
        (w.report_at ? '<button type="button" id="saveConsent">홍보 동의 변경</button>' : '') +
        '</div></form><form id="correct" class="wm-row">' +
        field('출결·과제 정정 요청', 'reason', '', { required: true }) + '<button>정정 요청</button></form>'
      : '<dl class="wm-data">' +
        parts.map(([k, title]) => '<dt>' + title + '</dt><dd class="prose">' + h(w.report?.[k] || '미제출') + '</dd>')
          .join('') +
        '</dl>') +
    (d.can_teach && !sessions.length && !r.refund_state
      ? '<form id="attendance" class="wm-check"><div class="wm-row"><label class="wm-field"><span>주차별 출결</span><select name="value">' +
        options([['present', '출석'], ['absent', '결석'], ['excused', '예외 인정']], w.attendance) +
        '</select></label>' +
        field('예외 인정 사유', 'reason') +
        '<button>출결 저장</button></div></form>'
      : '') +
    (d.can_teach && w.report_at && !r.refund_state
      ? '<form id="reportException" class="wm-row">' + field('리포트 지각 인정 사유', 'reason', w.exception_note, { required: true }) +
        '<button>리포트 지각 인정</button></form>'
      : '') +
    '</section>' +
    '<section class="wm-panel"><h2>수업 과제</h2><a href="' + (data.can_teach ? 'academy-desk.html' : 'academy.html') +
    '">수업 과제·영상·피드백 열기</a><ul class="wm-list">' +
    d.tasks.map((t) =>
      '<li><b>' + h(t.title) + '</b> · ' + (t.required ? '필수' : '선택') + ' · ' + h(missionLabel(t)) +
      '<p class="hint">' + h(when(t.due_at)) + ' 마감' + (t.reason ? ' · ' + h(t.reason) : '') + '</p>' +
      (d.admin && !r.refund_state
        ? '<button data-task="' + h(t.id) + '" data-required="' + t.required + '">' +
          (t.required ? '반 선택 과제로 변경' : '반 필수 과제로 변경') + '</button>'
        : '') +
      '</li>'
    ).join('') + '</ul>' +
    (!d.tasks.length ? '<p>등록된 필수 과제가 없습니다.</p>' : '') +
    (d.can_teach && d.tasks.length && !r.refund_state
      ? '<form id="taskException" class="wm-row"><label class="wm-field"><span>예외 인정 과제</span><select name="task">' +
        options(d.tasks.map((t) => [t.id, t.title])) + '</select></label>' +
        field('인정 사유', 'reason', '', { required: true }) + '<button>예외 승인</button></form>'
      : '') +
    '</section><section class="wm-panel"><h2>환급·완주·올케어</h2><dl class="wm-data"><dt>환급</dt><dd>' +
    h(
      r.refund_state ? label(r.refund_state) + ' · ' + won(r.refund_amount) : d.eligible ? '승인 대기' : '조건 확인 중',
    ) + '</dd>' +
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
    '</section><section class="wm-panel"><details><summary>최초 진단과 훈련 영상 비교</summary><p class="prose">' +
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
    '</section>' +
    '<section class="wm-panel"><h2>항공사별 채용 결과</h2><ul class="wm-list">' +
    d.outcomes.map((x) => '<li>' + h(x.airline) + ' · ' + h(x.round_name) + ' · ' + h(x.stage) + '</li>').join('') +
    '</ul>' +
    (d.own
      ? '<form id="outcome"><div class="wm-grid">' + field('항공사', 'airline', '', { required: true }) +
        field('채용 회차', 'round', '', { required: true }) + field('도달 전형·결과', 'stage', '', { required: true }) +
        '</div><button>채용 결과 저장</button></form>'
      : '') +
    '</section>';
  byId('week').onchange = run(async (e) => {
    week = Number(e.target.value);
    await refresh();
  });
  byId('baseline').onclick = run(async () => {
    const el = byId('basePlayer');
    el.className = 'wm-player';
    await player(el, d.video);
  });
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
    await rpc(action, { app, ...args });
    await refresh();
    notice(msg);
  }
  if (d.own) {
    byId('report').onsubmit = run(async () => {
      const raw = formData('report');
      await update('report', {
        week,
        report: Object.fromEntries(parts.map(([k]) => [k, raw[k]])),
        consent: byId('consent').checked,
      }, '주간 리포트를 제출했습니다.');
    });
    if (byId('saveConsent')) {
      byId('saveConsent').onclick = run(() => {
        if (byId('consent').checked && formData('report').review !== w.report.review) {
          throw Error('수정한 후기 내용을 먼저 제출해 주세요.');
        }
        return update('consent', { week, consent: byId('consent').checked }, '이 후기의 홍보 동의를 변경했습니다.');
      });
    }
    byId('correct').onsubmit = run(() =>
      update('correct', { week, ...formData('correct') }, '담당 강사에게 정정을 요청했습니다.')
    );
    byId('outcome').onsubmit = run(() => update('outcome', formData('outcome'), '채용 결과를 기록했습니다.'));
  }
  if (d.can_teach) {
    byId('guidance').onsubmit = run(() =>
      update('guidance', { ...formData('guidance'), previous: d.guidance || '' }, '지도 방향을 저장했습니다.')
    );
    const attendance = byId('attendance');
    if (attendance) {
      const requireReason = () => attendance.elements.reason.required = attendance.elements.value.value === 'excused';
      attendance.elements.value.onchange = requireReason;
      requireReason();
      attendance.onsubmit = run(() => update('attendance', { week, ...formData('attendance') }, '출결을 저장했습니다.'));
    }
    if (byId('reportException')) byId('reportException').onsubmit = run(() =>
      update('exception', { week, ...formData('reportException') }, '예외 사유를 기록했습니다.')
    );
    if (byId('taskException')) {
      byId('taskException').onsubmit = run(() =>
        update('task_exception', formData('taskException'), '과제 예외를 승인했습니다.')
      );
    }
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
