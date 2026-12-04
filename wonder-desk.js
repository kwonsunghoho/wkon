import {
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
} from './wonder-common.js?v=20261204-video-storage';
import { groups, settings } from './wonder-settings.js?v=20261204-simple-intake';
import { bankPage } from './wonder-bank.js';
const params = new URLSearchParams(location.search), host = byId('content');
let gid = params.get('program'),
  tab = params.get('tab') || 'roster',
  me,
  desk,
  filter = 'all',
  term = '',
  sort = 'number';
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
];
const tabs = [
  ['roster', '지원자·선발'],
  ['review', '심사'],
  ['groups', '면접·반·강사 배정'],
  ['bank', '입금 대조'],
  ['students', '교육·환급'],
  ['archive', '주간 리포트'],
  ['quotes', '홍보용 글 후기'],
  ['settings', '모집 설정'],
];
const rosterFields = ['선택', '지원자', '입금', '영상', '준비 기간', '지원 횟수', '최고 전형', '담당 강사', '평가', '최종 결과'];
function list() {
  const rule = metrics.find((x) => x[0] === filter)?.[2] || metrics[0][2];
  return desk.rows.filter((r) =>
    rule(r) &&
    (!term || [r.name, r.number, r.payer].some((x) => String(x ?? '').toLowerCase().includes(term.toLowerCase())))
  )
    .sort((a, b) =>
      sort === 'score'
        ? (Number(b.score ?? -1) - Number(a.score ?? -1))
        : sort === 'name'
        ? String(a.name || '').localeCompare(b.name || '', 'ko')
        : (a.number ?? Infinity) - (b.number ?? Infinity)
    );
}
async function render() {
  if (me.admin) desk = await rpc('desk', { program: gid });
  const available = me.admin ? tabs : tabs.filter((t) => ['review', 'students'].includes(t[0]));
  if (!available.some((t) => t[0] === tab)) tab = available[0][0];
  byId('tabs').innerHTML = available.map(([key, title]) =>
    '<button aria-current="' + (tab === key) + '" data-tab="' + key + '">' + title + '</button>'
  ).join('');
  byId('tabs').querySelectorAll('button').forEach((b) =>
    b.onclick = run(async () => {
      tab = b.dataset.tab;
      await render();
    })
  );
  if (tab === 'settings') {
    settings(host, desk, render);
    return;
  }
  if (tab === 'groups') {
    groups(host, desk, render);
    return;
  }
  if (tab === 'bank') {
    bankPage(host, desk, render);
    return;
  }
  if (tab === 'review') {
    host.innerHTML = '<div class="wm-grid">' +
      [['video', '영상면접 심사', '지원 영상과 심사표를 한 화면에서 확인합니다.'], [
        'interview',
        '대면면접 심사',
        '이전 전형의 질문을 확인하고 현장 평가를 기록합니다.',
      ]].map(([s, t, ex]) =>
        '<section class="wm-panel"><h2>' + t + '</h2><p>' + ex + '</p><a class="wm-btn primary wm-gap" href="' +
        h(reviewUrl(s)) + '">심사 시작</a></section>'
      ).join('') + '</div>';
    return;
  }
  if (tab === 'students') {
    await studentsPage();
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
  overview();
}
async function studentsPage() {
  const items = await rpc('students', { program: gid });
  host.innerHTML =
    '<section class="wm-panel"><h2>수강생 훈련 기록</h2><a href="academy-desk.html">기존 수업 과제·영상 피드백 관리</a><div class="wm-metrics"><div>환급 조건 충족<strong>' +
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
        (desk.allcare_available === false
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
  host.innerHTML = '<section class="wm-panel"><h2>주간 리포트</h2><p>제출 ' + items.filter((x) => x.at).length + ' / ' +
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
function totals() {
  const sum = desk.rows.filter((r) => r.entry_pay === 'confirmed').length * (desk.program.policy.entry_fee || 0),
    completed = desk.rows.filter((r) => r.assigned > 0 && r.reviewed >= r.assigned).length,
    eligible = desk.rows.filter((r) => r.version > 0 && r.entry_pay === 'confirmed').length;
  const tuition = desk.rows.filter((r) => r.tuition_pay === 'confirmed').length * (desk.program.policy.tuition || 0);
  return '신청비 확인액 ' + won(sum) + ' · 수강료 확인액 ' + won(tuition) + ' · 배정 심사 완료 ' + completed +
    ' / 심사 대상 ' + eligible + '명 (' + (eligible ? Math.round(100 * completed / eligible) : 0) + '%)';
}
function overview() {
  host.innerHTML = '<div class="wm-line"><h2>지원 현황</h2><a href="' + h(page(desk.program.slug)) +
    '">모집 공고</a></div><div class="wm-metrics">' +
    metrics.map(([k, t, rule]) =>
      '<button data-filter="' + k + '" aria-pressed="' + (k === filter) + '"><span>' + t + '</span><strong>' +
      desk.rows.filter(rule).length + '</strong></button>'
    ).join('') + '</div>' +
    '<p class="hint" id="totals">' + h(totals()) + '</p>' +
    '<section class="wm-panel"><div class="wm-line"><h2>지원자 목록</h2><button id="reload">새로고침</button></div><div class="wm-row wm-roster-filters"><label class="wm-field"><span>이름·지원번호·입금자명</span><input id="search" type="search" value="' +
    h(term) + '"></label>' +
    '<label class="wm-field"><span>상태</span><select id="filter">' +
    options(metrics.map((x) => [x[0], x[1]]), filter) +
    '</select></label><label class="wm-field"><span>정렬</span><select id="sort">' +
    options([['number', '지원번호순'], ['name', '이름순'], ['score', '높은 점수순']], sort) +
    '</select></label></div>' +
    '<div id="rows" class="wm-table"></div><div class="wm-actions"><button id="export">목록 다운로드</button><button id="confirmBatch">선택한 신청비 입금 확인</button></div><p id="batchNote" role="status"></p></section><section id="person"></section>';
  host.querySelectorAll('[data-filter]').forEach((b) =>
    b.onclick = () => {
      filter = b.dataset.filter;
      overview();
    }
  );
  byId('search').oninput = (e) => {
    term = e.target.value.trim();
    table();
  };
  byId('filter').onchange = (e) => {
    filter = e.target.value;
    overview();
  };
  byId('sort').onchange = (e) => {
    sort = e.target.value;
    table();
  };
  byId('reload').onclick = run(render);
  byId('export').onclick = () =>
    csv('원더몬크-지원자', [
      ['지원번호', '이름', '입금자명', '신청비', '국내 지원 횟수', '평균', '1차', '최종', '등록', '환급'],
      ...list().map(
        (r) => [
          r.number,
          r.name,
          r.payer,
          label(r.entry_pay),
          r.attempts,
          r.score,
          label(r.first_result),
          label(r.final_result),
          r.enrollment_id ? '등록 완료' : label(r.reply),
          r.refund_amount,
        ],
      ),
    ]);
  byId('confirmBatch').onclick = run(async () => {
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
  if (byId('totals')) byId('totals').textContent = totals();
  if (!rows.length) {
    box.innerHTML = '<p class="wm-empty">조건에 맞는 지원자가 없습니다.</p>';
    return;
  }
  box.innerHTML = '<table class="wm-roster" role="table" aria-label="지원자 목록"><thead role="rowgroup"><tr role="row">' +
    rosterFields.map((title) => '<th scope="col" role="columnheader">' + title + '</th>').join('') +
    '</tr></thead><tbody role="rowgroup">' +
    rows.map((r) => {
      const controls = [
        r.version
          ? '<label class="wm-roster-select"><input type="checkbox" data-check="' + h(r.id) + '" aria-label="' + h(r.name) + ' 선택"></label>'
          : '',
        (r.version ? '<button data-app="' + h(r.id) + '">WM-' + h(r.number) + ' · ' + h(r.name) + '</button>' : '작성 중') +
          (r.removable_test ? '<button type="button" data-delete-test="' + h(r.id) + '">테스트 지원 삭제</button>' : ''),
        h(label(r.entry_pay)),
        r.version ? '<a href="' + h(reviewUrl('video', r.id)) + '">' + h(label(r.video_state)) + '</a>' : h(label(r.video_state)),
        h(r.prep_years > 0 ? r.prep_years + '년 차' : r.months ? r.months + '개월' : '미입력'),
        h(r.attempts) + '회',
        h(r.furthest || '미입력'),
        h((r.reviewers || []).join(', ') || '미배정'),
        h(r.score ?? '미심사') + (r.disagreement ? ' · 재검토' : ''),
        h(label(r.final_result)),
      ];
      return '<tr role="row">' + controls.map((content, i) =>
        '<td role="cell">' + (i > 1 ? '<span class="wm-roster-label" aria-hidden="true">' + rosterFields[i] + '</span>' : '') +
        content + '</td>'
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
function person(id) {
  const r = desk.rows.find((x) => x.id === id), box = byId('person');
  if (!r) return;
  const sel = (key, title, items, val) =>
    '<label class="wm-field"><span>' + title + '</span><select name="' + key + '">' + options(items, val) +
    '</select></label>';
  const btn = (key, txt) => '<button type="button" data-op="' + key + '">' + txt + '</button>';
  const groupSelect = (
    kind,
    actual,
  ) => [
    ['', '선택'],
    ...desk.groups.filter((x) => x.kind === kind && x.capacity > 0).map((x) => [
      x.id,
      x.name + ' · ' + desk.rows.filter((r) => (kind === 'slot' ? r.slot_id : r.class_id) === x.id).length + '/' +
      x.capacity + '명',
    ]),
  ];
  const payOpts = ['pending', 'investigate', 'confirmed', 'returned'].map((v) => [v, label(v)]);
  box.innerHTML = '<div class="wm-paper"><div class="wm-line"><h2>WM-' + h(r.number) + ' · ' + h(r.name) +
    '</h2><a href="' + h(reviewUrl('video', id)) + '">영상·평가 보기</a></div><p>' + h(r.availability || '') +
    '</p><form id="ops"><section class="wm-check"><h3>입금 확인</h3><p class="hint">입금자명 ' + h(r.payer) +
    '</p><div class="wm-row">' + sel('entry', '신청비', payOpts, r.entry_pay) + btn('entry', '신청비 저장') +
    sel('tuition', '수강료', payOpts, r.tuition_pay) + btn('tuition', '수강료 저장') + '</div></section>' +
    '<section class="wm-check"><h3>심사 배정·영상 보완</h3><div class="wm-row">' +
    sel('member', '심사위원', [['', '선택'], ...desk.reviewers.map((m) => [m.id, m.name])]) +
    btn('assign', '추가 배정') + btn('replace', '재배정') + '</div><div class="wm-row">' +
    field('영상 보완 기한', 'repair', '', { type: 'datetime-local' }) + btn('reopen', '영상만 다시 열기') +
    '</div></section>' +
    ['first', 'final'].map((k) =>
      '<section class="wm-check"><h3>' + (k === 'first' ? '1차 선발' : '최종 선발') + '</h3><div class="wm-row">' +
      sel(k, k === 'first' ? '1차 결과' : '최종 결과', [
        ['', '선택'],
        ...['passed', 'waiting', 'failed', 'hold'].map((v) => [v, label(v)]),
      ], r[k + '_result']) +
      field('발표 시각 (비워 두면 비공개)', k + '_at', localKst(r[k + '_at']), { type: 'datetime-local' }) +
      (k === 'final' ? field('등록 응답 기한', 'due', localKst(r.reply_due), { type: 'datetime-local' }) : '') +
      btn(k, '결과 미리보기·저장') + '</div></section>'
    ).join('') +
    '<section class="wm-check"><h3>면접·클래스 배정</h3><div class="wm-row">' +
    sel('slot', '면접 시간', groupSelect('slot'), r.slot_id) + btn('slot', '면접 배정') +
    sel('att', '면접 당일 참석', [['present', '출석'], ['absent', '결석']], r.attendance) +
    btn('att', '면접 출결 저장') + '</div><p class="hint">면접 응답 ' + h(label(r.interview_reply)) + ' · 등록 응답 ' +
    h(label(r.reply)) + '</p><div class="wm-row">' + sel('class', '클래스', groupSelect('class'), r.class_id) +
    btn('class', '클래스 등록') + '</div></section></form></div>';
  box.scrollIntoView({ block: 'start', behavior: 'smooth' });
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
      if (k === 'first' || k === 'final') {
        action = 'decide';
        args = { stage: k, value: d.get(k), at: isoKst(d.get(k + '_at')), due: isoKst(d.get('due')) };
        if (!args.value) throw Error('선발 결과를 선택해 주세요.');
        if (
          !confirm(
            r.name + ' · ' + label(args.value) + ' · ' + (args.at ? when(args.at) + ' 공개' : '비공개 저장') +
              '\n이 내용으로 저장할까요?',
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
async function init() {
  if (!await MONC.requireSession() || !await MONC.requireConsent()) return;
  me = await rpc('home');
  const select = byId('cohort');
  if (!me.desks.length) {
    host.textContent = '배정된 모집 업무가 없습니다.';
    select.disabled = true;
    return;
  }
  if (!me.desks.some((x) => x.id === gid)) gid = me.desks[0].id;
  select.innerHTML = options(me.desks.map((x) => [x.id, x.name]), gid);
  select.onchange = run(async () => {
    gid = select.value;
    filter = 'all';
    term = '';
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
        host.querySelectorAll('[data-filter]').forEach((b) => {
          b.querySelector('strong').textContent = desk.rows.filter(
            metrics.find((x) => x[0] === b.dataset.filter)[2],
          ).length;
        });
      }
    } catch {
    } finally {
      polling = false;
    }
  }, 30000);
}
run(init)();
