import { byId, csv, h, label, notice, options, rpc, won } from './wonder-common.js?v=20261208-review-submission-order';

const firstSchedules = new Map([
  ['1반', { time: '화 15–17시', band: '평일 오후' }],
  ['2반', { time: '토 14–16시', band: '주말 오후' }],
  ['3반', { time: '토 19–21시', band: '주말 저녁' }],
]);

// 1기 수업은 2시간이다. 반 설정에 저장한 한국 시각을 명단과 배정표에서 함께 사용한다.
export function firstSchedule(group) {
  if (!group.starts_at) return firstSchedules.get(group.name);
  const start = new Date(Date.parse(group.starts_at) + 9 * 3600000);
  const day = start.getUTCDay(), hour = start.getUTCHours(), minute = start.getUTCMinutes();
  const time = (h) => (h % 24) + (minute ? ':' + String(minute).padStart(2,'0') : '');
  const band = ([0,6].includes(day) ? '주말 ' : '평일 ') + (hour < 12 ? '오전' : hour < 18 ? '오후' : '저녁');
  return { time: '일월화수목금토'[day] + ' ' + time(hour) + '–' + time(hour+2) + (minute ? '' : '시'), band };
}

function availability(r, first) {
  const day = r.direct_joined_at ? '<span class="wp-day">직접 초대</span>' : first
    ? `<span class="wp-day${r.preferred_day ? '' : ' empty'}">${r.preferred_day ? h(r.preferred_day) + ' 희망' : '요일 미기재'}</span>`
    : '';
  const bands = (r.availability || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  const times = bands.map((s) => `<span data-band="${h(s)}">${h(s)}</span>`).join(' · ');
  return `<div class="wp-availability">${day}<span>${times || '시간대 미기재'}</span></div>`;
}

async function placement(p) {
  const { data, error } = await MONC.sb.rpc('wonder_placement', { p });
  if (!error) return data;
  if (p.action === 'load' && ['PGRST202', '42883'].includes(error.code)) return rpc('desk', { program: p.program });
  throw Error(
    /^[가-힣]/.test(error.message) ? error.message : '반 편성 내역을 확인하지 못했습니다. 새로고침해 주세요.',
  );
}
export async function placementDesk(program) {
  const desk = await placement({ action: 'load', program });
  if (!desk.placements) return desk;
  desk.groups = desk.groups.filter((g) => g.kind !== 'class' || desk.classes.includes(g.id));
  if (desk.program.slug === 'wonder-1') {
    for (const g of desk.groups) if (g.kind === 'class') g.schedule = firstSchedule(g);
  }
  for (const r of desk.rows) Object.assign(r, desk.placements[r.id]);
  return desk;
}
export const selectionNumber = (r) => (r.seq ? String(r.seq).padStart(2, '0') : '');
export const selectedTitle = (r) => (r.seq ? selectionNumber(r) + '번 · ' : '') + r.name;
function stage(r) {
  if (r.enrollment_id || r.class_id) return '정식 배정';
  if (r.reply === 'declined') return '등록 포기';
  if (!r.final_at || Date.parse(r.final_at) > Date.now()) return '발표 전';
  if (r.reply !== 'accepted') return '등록 응답 대기';
  return r.tuition_pay === 'confirmed' ? '확정 가능' : '수강료 확인 전';
}

export function registration(host, desk, person, refresh, settingsUrl) {
  const groups = desk.groups.filter((g) => g.kind === 'class');
  const rows = desk.rows
    .filter((r) => r.final_result === 'passed' || r.enrollment_id)
    .sort((a, b) => (a.seq ?? Infinity) - (b.seq ?? Infinity));
  const classId = (r) => r.class_id || r.planned;
  const name = (id) => groups.find((g) => g.id === id)?.name || '';
  const first = desk.program.slug === 'wonder-1';
  const schedule = (id) => groups.find((g) => g.id === id)?.schedule;
  const fullName = (id) => [name(id), schedule(id)?.time].filter(Boolean).join(' · ');
  const count = (id) => rows.filter((r) => classId(r) === id).length;
  const choices = groups.map((g) => [g.id, g.name]);
  const selected = new Set();
  let visible,
    busy = false;
  const amount = Number(desk.program.policy.tuition || 0);
  host.innerHTML = `<section class="wm-panel wp">
    <div class="wm-line"><h2>반 배정 <span>${rows.length}명</span></h2>
      <div class="wm-row"><a class="wm-btn" data-desk-view="classes" href="${h(settingsUrl)}">반 설정</a>
      <button id="reload">새로고침</button></div></div>
    <div class="wp-counts${first ? ' wp-scheduled' : ''}" aria-label="반별 명단">
      ${[['all', '전체'], ['none', '미배정'], ...choices]
        .map(
          ([id, text]) =>
            `<button data-show="${h(id)}" aria-pressed="${id === 'all'}">${h(text)}<strong>${
              id === 'all' ? rows.length : id === 'none' ? rows.filter((r) => !classId(r)).length : count(id)
            }명</strong>${schedule(id) ? '<span>' + h(schedule(id).time) + '</span>' : ''}</button>`,
        )
        .join('')}
    </div>
    <div class="wp-filters">
      <input type="search" id="search" aria-label="이름·선발번호·입금자명·희망 요일·시간대 검색" placeholder="이름·선발번호·요일·시간대">
      <select id="filter" aria-label="배정 상태">${options([
        ['all', '전체 상태'],
        ['plan', '가배정'],
        ['ready', '확정 가능'],
        ['enrolled', '정식 배정'],
      ])}</select>
      <select id="sort" aria-label="정렬">${options([
        ['seq', '선발번호순'],
        ['name', '이름순'],
        ['score', '높은 점수순'],
      ])}</select>
    </div>
    <div class="wp-tools">
      <div class="wp-line"><label><input type="checkbox" id="wpAll"> 전체 선택</label>
        <strong id="wpTotal" aria-live="polite"></strong><button id="wpReset">선택 해제</button></div>
      <div class="wp-controls">
        <select id="wpMode" aria-label="배정 방식">${options([
          ['plan', '가배정'],
          ['confirm', '정식 배정'],
          ['clear', '가배정 해제'],
        ])}</select>
        <select id="wpGroup" aria-label="배정할 반">${options([['', '반 선택'], ...groups.map((g) => [g.id, fullName(g.id)])])}</select>
        <button id="wpSave" class="primary">저장</button>
      </div>
      <p id="wpHelp" role="status"></p>
    </div>
    <div id="rows"></div>
    <div class="wm-actions"><button id="export">목록 다운로드</button></div>
    <p class="hint">${amount ? '수강료 확인액 ' + won(amount * rows.filter((r) => r.tuition_pay === 'confirmed').length) : ''}</p>
    </section><section id="person"></section>`;
  const mode = byId('wpMode'),
    target = byId('wpGroup'),
    all = byId('wpAll'),
    save = byId('wpSave');
  const list = byId('rows'),
    help = byId('wpHelp'),
    panel = host.querySelector('.wp');
  let scope = 'all';
  const complete = rows.length > 0 && rows.every((r) => r.enrollment_id || r.class_id);
  if (complete) mode.value = 'confirm';
  const eligible = (r) =>
    r.seq && r.reply !== 'declined' &&
    (mode.value === 'confirm' || (!r.class_id && !r.enrollment_id && (mode.value !== 'clear' || !!r.planned)));
  const picked = () => rows.filter((r) => selected.has(r.id));
  function update() {
    const group = groups.find((g) => g.id === target.value);
    for (const slot of list.querySelectorAll('[data-band]')) {
      slot.classList.toggle('wp-match', slot.dataset.band === group?.schedule?.band);
    }
    const clear = mode.value === 'clear',
      formal = mode.value === 'confirm';
    const chosen = picked(),
      n = chosen.length;
    const available = visible.filter(eligible);
    all.disabled = !available.length;
    all.checked = available.length > 0 && available.every((r) => selected.has(r.id));
    all.indeterminate = !all.checked && available.some((r) => selected.has(r.id));
    byId('wpTotal').textContent = n + '명 선택';
    byId('wpReset').disabled = !n;
    target.hidden = clear;
    save.textContent = clear ? '해제' : formal ? '확정' : '저장';
    const total = group && count(group.id) + chosen.filter((r) => r.planned !== group.id).length;
    let block = '';
    const waiting = formal ? chosen.filter((r) => stage(r) !== '확정 가능') : [];
    if (complete || chosen.some((r) => r.enrollment_id || r.class_id)) {
      help.textContent = complete
        ? '전원 정식 배정 완료 · 이미 등록된 학생은 중복 확정할 수 없습니다.'
        : '이미 정식 배정된 학생이 있습니다. 확정 가능 필터에서 선택해 주세요.';
      help.classList.remove('wp-error');
      save.disabled = true;
      return;
    }
    if (waiting.length) {
      const needs = [
        ['합격 발표', waiting.filter((r) => stage(r) === '발표 전').length],
        ['등록 수락', waiting.filter((r) => r.reply !== 'accepted').length],
        ['수강료 확인', waiting.filter((r) => r.tuition_pay !== 'confirmed').length],
      ];
      block = '확정 전 필요 항목 · ' + needs.filter(([, n]) => n).map(([step, n]) => step + ' ' + n + '명').join(' · ');
    } else if (formal && !desk.program.policy.training_start) block = '모집 설정에서 교육 시작일을 정해 주세요.';
    else if (formal && group && !group.capacity) block = '반 설정에서 정원을 먼저 저장해 주세요.';
    else if (formal && new Set(chosen.map((r) => r.planned).filter(Boolean)).size > 1)
      block = '가배정된 반이 다릅니다. 위에서 한 반을 누른 뒤 전체 선택해 주세요.';
    else if (formal && group && chosen.some((r) => r.planned && r.planned !== group.id))
      block = '가배정된 반이 다릅니다. 먼저 가배정을 변경해 주세요.';
    else if (!clear && group?.capacity && total > group.capacity) block = '정원 ' + group.capacity + '명을 초과합니다.';
    help.classList.toggle('wp-error', !!block);
    help.textContent =
      block ||
      (clear
        ? '선택한 학생의 가배정만 해제합니다.'
        : (group
            ? fullName(group.id) +
              ' · ' +
              total +
              '명' +
              (group.capacity ? ' / 정원 ' + group.capacity + '명' : ' · 정원 미정') +
              ' · '
            : '') +
          (formal ? '발표·등록 수락·수강료 확인 후 확정할 수 있습니다.' : '가배정은 학생에게 보이지 않습니다.'));
    save.disabled = busy || !n || (!clear && !group) || !!block;
  }
  function draw() {
    const term = byId('search').value.trim().toLowerCase(),
      filter = byId('filter').value;
    visible = rows.filter(
      (r) =>
        (scope === 'all' || (scope === 'none' ? !classId(r) : classId(r) === scope)) &&
        (filter === 'all' ||
          (filter === 'plan' ? r.planned : filter === 'enrolled' ? r.enrollment_id : stage(r) === '확정 가능')) &&
        (!term ||
          [
            r.name,
            selectionNumber(r),
            r.payer,
            'WM-' + r.number,
            r.preferred_day || (first ? '요일 미기재' : ''),
            r.availability,
          ].some((s) =>
            String(s || '')
              .toLowerCase()
              .includes(term),
          )),
    );
    if (byId('sort').value === 'name') visible.sort((a, b) => a.name.localeCompare(b.name, 'ko'));
    if (byId('sort').value === 'score')
      visible.sort((a, b) => (b.video_total ?? b.score ?? -1) - (a.video_total ?? a.score ?? -1));
    list.innerHTML =
      visible
        .map(
          (r) => `<div class="wp-person">
      <label><input type="checkbox" data-pick="${h(r.id)}" aria-label="${h(selectedTitle(r))} 선택"
        ${eligible(r) ? '' : 'disabled'} ${selected.has(r.id) ? 'checked' : ''}><b>${selectionNumber(r)}</b></label>
      <button data-app="${h(r.id)}">${h(r.name)}</button>
      ${availability(r, first)}
      <span class="wp-state">${h(stage(r))}</span>
      <span class="wp-pay">${r.enrollment_id ? '등록 완료' : r.reply ? h(label(r.reply)) : '등록 대기'} · 수강료 ${h(label(r.tuition_pay))}</span>
      <strong class="wp-class">${classId(r) ? h(name(classId(r))) + (r.planned ? ' 가배정' : ' 확정') : '미배정'}</strong>
      </div>`,
        )
        .join('') || '<p class="wm-empty">조건에 맞는 학생이 없습니다.</p>';
    update();
  }
  function reset() {
    selected.clear();
    draw();
  }
  function autoTarget() {
    if (mode.value === 'confirm') {
      const plans = new Set(picked().map((r) => r.planned).filter(Boolean));
      if (plans.size) target.value = plans.size === 1 ? [...plans][0] : '';
      else if (!selected.size) target.value = name(scope) ? scope : '';
    }
  }
  for (const button of panel.querySelectorAll('[data-show]'))
    button.onclick = () => {
      panel.querySelector('[aria-pressed=true]').setAttribute('aria-pressed', 'false');
      button.setAttribute('aria-pressed', 'true');
      scope = button.dataset.show;
      target.value = mode.value === 'confirm' && name(scope) ? scope : '';
      reset();
    };
  list.onchange = (e) => {
    const id = e.target.dataset.pick;
    if (!id) return;
    if (e.target.checked) selected.add(id);
    else selected.delete(id);
    autoTarget();
    update();
  };
  list.onclick = (e) => {
    if (e.target.dataset.app) person(e.target.dataset.app);
  };
  all.onchange = () => {
    for (const r of visible.filter(eligible)) {
      if (all.checked) selected.add(r.id);
      else selected.delete(r.id);
    }
    autoTarget();
    draw();
  };
  byId('wpReset').onclick = reset;
  byId('search').oninput = draw;
  byId('filter').onchange = reset;
  byId('sort').onchange = draw;
  mode.onchange = () => {
    target.value = '';
    for (const r of picked()) if (!eligible(r)) selected.delete(r.id);
    autoTarget();
    draw();
  };
  target.onchange = update;
  byId('reload').onclick = () => refresh().catch((e) => notice(e.message, true));
  byId('export').onclick = () =>
    csv('원더몬크-반배정', [
      [
        '선발번호',
        '이름',
        '희망 요일',
        '참여 가능 시간대',
        '가배정',
        '정식 배정',
        '등록 응답',
        '수강료',
        '지원번호',
        '입금자명',
        '신청비',
        '국내 지원 횟수',
        '영상 합계',
        '만점',
        '심사 완료 인원',
        '심사 배정 인원',
        '평균',
        '1차',
        '최종',
        '환급',
      ],
      ...visible.map((r) => [
        selectionNumber(r),
        r.name,
        r.preferred_day,
        r.availability,
        fullName(r.planned),
        fullName(r.class_id),
        label(r.reply),
        label(r.tuition_pay),
        r.number,
        r.payer,
        r.direct_joined_at ? '해당 없음' : label(r.entry_pay),
        r.attempts,
        r.video_total,
        r.video_maximum,
        r.reviewed,
        r.assigned,
        r.score,
        r.direct_joined_at ? '직접 초대' : label(r.first_result),
        label(r.final_result),
        r.refund_amount,
      ]),
    ]);
  save.onclick = async () => {
    if (save.disabled || busy) return;
    const chosen = picked(),
      action = mode.value,
      group = target.value || null;
    const desc = (group ? fullName(group) + ' ' : '') + mode.selectedOptions[0].text;
    if (
      !confirm(
        chosen.length +
          '명 · ' +
          desc +
          '\n' +
          chosen.map(selectedTitle).join(', ') +
          (action === 'confirm' ? '\n수강 등록과 수업 권한이 연결됩니다.' : '') +
          '\n진행할까요?',
      )
    )
      return;
    busy = panel.inert = true;
    let saved = false;
    try {
      await placement({
        program: desk.program.id,
        action,
        group,
        items: chosen.map((r) => ({ id: r.id, planned: r.planned || null })),
      });
      saved = true;
      if (!panel.isConnected) return;
      await refresh();
      const status = byId('wpHelp');
      if (status) status.textContent = chosen.length + '명 · ' + desc + ' 완료';
    } catch (e) {
      help.classList.add('wp-error');
      help.textContent = saved ? '저장했습니다. 목록을 새로고침해 주세요.' : e.message;
    } finally {
      busy = panel.inert = false;
    }
  };
  draw();
}
