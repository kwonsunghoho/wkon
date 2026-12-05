import { field, h, isoKst, label, localKst, notice, options, rpc, run, when } from './wonder-common.js?v=20261204-video-storage';

const attendanceOptions = [['', '미기록'], ['present', '출석'], ['absent', '결석'], ['excused', '예외 인정']];
export const missionLabel = (task) => ({
  submitted: '정시 제출',
  late: '지각 제출',
  upcoming: '제출 기간',
  missing: '미제출',
  excused: '예외 인정',
})[task.status] || (task.ok ? '인정 완료' : '미완료');

export async function classTraining(host, program) {
  const panel = document.createElement('div');
  panel.className = 'wm-class-training';
  panel.textContent = '반별 출석과 미션을 불러오는 중입니다.';
  host.replaceChildren(panel);
  const classes = await rpc('training_classes', { program });
  if (!panel.isConnected) return;
  if (!classes.length) {
    panel.innerHTML = '<section class="wm-panel"><h2>반별 출석·미션</h2><p>관리할 반이 없습니다. 반 설정에서 클래스를 등록하거나 담당 강사를 지정해 주세요.</p></section>';
    return;
  }
  let group = classes[0].id, current, data, refreshNumber = 0, dirty = false, mission = '', missingOnly = false;
  panel.innerHTML = '<section class="wm-panel"><div class="wm-line"><h2>반별 출석·미션</h2></div>' +
    '<label class="wm-field wm-class-picker"><span>클래스</span><select data-class>' +
    options(classes.map((g) => [g.id, g.name]), group) + '</select></label>' +
    '<div data-sessions></div></section><section class="wm-panel" data-missions></section>';
  const find = (selector) => panel.querySelector(selector);

  async function refresh(session) {
    const revision = ++refreshNumber;
    const next = await rpc('training_class', { program, class: group, session });
    if (!panel.isConnected || revision !== refreshNumber) return;
    data = next;
    current = data.sessions.find((s) => s.id === data.current_session);
    dirty = false;
    renderAttendance();
    renderMissions();
  }

  const mayLeave = () => !dirty || confirm('저장하지 않은 출석 변경이 있습니다. 다른 명단으로 이동할까요?');
  const classPicker = find('[data-class]');
  classPicker.onchange = run(async () => {
    const next = classPicker.value;
    classPicker.value = group;
    if (!mayLeave()) return;
    const previous = group;
    group = next;
    mission = '';
    try {
      await refresh();
      classPicker.value = group;
    } catch (error) {
      group = previous;
      throw error;
    }
  });

  function renderAttendance() {
    const box = find('[data-sessions]');
    const editable = current && !current.cancelled && Date.parse(current.starts_at) <= Date.now();
    box.innerHTML = '<div class="wm-line wm-gap"><h3>회차별 출석</h3>' +
      (data.admin ? '<button type="button" data-new-session>회차 추가</button>' : '') + '</div>' +
      (data.sessions.length
        ? '<label class="wm-field"><span>수업 회차 일시</span><select data-session>' +
          options(data.sessions.map((s) => [s.id, when(s.starts_at) + (s.cancelled ? ' (취소)' : '')]), current?.id) +
          '</select></label><p class="wm-gap"><strong>' + h(current?.title) + '</strong></p>'
        : '<p class="hint">등록된 회차가 없습니다.</p>') +
      (data.admin && current ? '<button type="button" data-edit-session>회차 수정</button>' : '') +
      '<div data-session-editor></div>' +
      (current?.cancelled ? '<p class="hint wm-gap">취소된 회차입니다. 기존 출결 기록은 열람할 수 있습니다.</p>' : '') +
      (current && !current.cancelled && !editable ? '<p class="hint wm-gap">수업 시작 후 출석을 저장할 수 있습니다.</p>' : '') +
      (current && !data.attendance.length ? '<p class="hint wm-gap">이 회차에 배정된 수강생이 없습니다.</p>' : '') +
      (data.attendance.length ? '<form data-attendance class="wm-gap">' +
        '<div class="wm-line"><p data-count role="status"></p>' +
        (editable ? '<button type="button" data-mark-all>미기록 전원 출석</button>' : '') + '</div>' +
        '<ul class="wm-list wm-attendance-list">' + data.attendance.map((student) => {
          const locked = student.locked || !editable;
          const status = student.status || '';
          return '<li data-attendee="' + h(student.app) + '"><div><strong>' + h(student.name) +
            '</strong><p class="hint">WM-' + h(student.number) + (student.locked ? ' · 환급 승인' : '') + '</p></div>' +
            (locked ? '<p>' + h(status ? label(status) : '미기록') + (student.reason ? ' · ' + h(student.reason) : '') + '</p>'
              : '<label class="wm-field"><span>출결</span><select data-status aria-label="' +
                h(student.name) + ' 출결">' + options(attendanceOptions, status) + '</select></label>' +
                '<label class="wm-field wm-attendance-reason"' + (status === 'excused' || student.reason ? '' : ' hidden') +
                '><span>' + (status === 'excused' ? '예외 사유 (필수)' : '정정 사유') +
                '</span><input data-reason aria-label="' + h(student.name) + ' 예외 사유" maxlength="500" value="' +
                h(student.reason) + '"></label>') + '</li>';
        }).join('') + '</ul>' +
        (editable && data.attendance.some((s) => !s.locked) ? '<div class="wm-actions"><button class="primary">출석 저장</button></div>' : '') +
        '</form>' : '');

    const selector = find('[data-session]');
    if (selector) selector.onchange = run(async () => {
      const next = selector.value;
      selector.value = current.id;
      if (mayLeave()) await refresh(next);
    });
    const create = find('[data-new-session]'), edit = find('[data-edit-session]');
    if (create) create.onclick = () => sessionEditor();
    if (edit) edit.onclick = () => sessionEditor(current);
    const attendance = find('[data-attendance]');
    if (!attendance) return;
    const rows = [...attendance.querySelectorAll('[data-attendee]')];
    const changes = () => rows.flatMap((row, i) => {
      const input = row.querySelector('[data-status]');
      if (!input) return [];
      const status = input.value || null;
      const original = data.attendance[i], reason = row.querySelector('[data-reason]').value.trim() || null;
      return status === original.status && reason === original.reason
        ? [] : [{ app: row.dataset.attendee, status, reason }];
    });
    function updateCount() {
      const statuses = rows.map((row, i) => row.querySelector('[data-status]')?.value ?? data.attendance[i].status);
      const recognized = statuses.filter((status) => status === 'present' || status === 'excused').length;
      const blank = statuses.filter((status) => !status).length;
      dirty = changes().length > 0;
      find('[data-count]').textContent = '인정 출석 ' + recognized + '/' + rows.length + '명 · 미기록 ' + blank + '명';
    }
    rows.forEach((row) => {
      const select = row.querySelector('[data-status]');
      if (!select) return;
      const reason = row.querySelector('[data-reason]');
      const reasonLabel = reason.parentElement.querySelector('span');
      const validateReason = () => {
        const excused = select.value === 'excused';
        reason.required = excused;
        reasonLabel.textContent = excused ? '예외 사유 (필수)' : '정정 사유';
        reason.parentElement.hidden = !reason.required && !reason.value;
        reason.setCustomValidity(excused && !reason.value.trim() ? '예외 인정 사유를 입력해 주세요.' : '');
      };
      const changed = () => {
        validateReason();
        updateCount();
      };
      select.onchange = changed;
      reason.oninput = changed;
      validateReason();
    });
    const markAll = find('[data-mark-all]');
    if (markAll) markAll.onclick = () => {
      rows.forEach((row) => {
        const select = row.querySelector('[data-status]');
        if (select && !select.value) {
          select.value = 'present';
          select.onchange();
        }
      });
      updateCount();
    };
    attendance.onsubmit = run(async () => {
      const pending = changes();
      if (!pending.length) return notice('바뀐 출결이 없습니다.');
      const submit = attendance.querySelector('button[type=submit], button.primary');
      submit.disabled = true;
      try {
        const result = await rpc('training_attendance_save', {
          program, class: group, session: current.id, revision: current.revision, changes: pending,
        });
        await refresh(current.id);
        if (panel.isConnected) notice(result.count + '명의 출결을 저장했습니다.');
      } finally {
        submit.disabled = false;
      }
    });
    updateCount();
  }

  function sessionEditor(session) {
    const editor = find('[data-session-editor]');
    const id = session?.id || crypto.randomUUID();
    editor.innerHTML = '<form class="wm-class-editor wm-check wm-gap"><h3>' + (session ? '회차 수정' : '회차 추가') + '</h3>' +
      '<div class="wm-row wm-roster-filters">' + field('회차 이름', 'title', session?.title, { required: true }) +
      field('수업 일시', 'starts_at', localKst(session?.starts_at), { required: true, type: 'datetime-local' }) + '</div>' +
      (session ? '<label class="choice"><input type="checkbox" name="cancelled"' +
        (session.cancelled ? ' checked' : '') + '>회차 취소</label>' : '') +
      '<div class="wm-actions"><button class="primary">회차 저장</button><button type="button" data-close>닫기</button></div></form>';
    editor.querySelector('[data-close]').onclick = () => editor.replaceChildren();
    const form = editor.querySelector('form');
    form.elements.title.maxLength = 100;
    form.elements.title.focus();
    form.onsubmit = run(async () => {
      const input = new FormData(form), submit = form.querySelector('button.primary');
      if (!mayLeave()) return;
      submit.disabled = true;
      try {
        const saved = await rpc('training_session_save', {
          program, class: group, session: id, revision: session?.revision,
          title: String(input.get('title')).trim(), starts_at: isoKst(input.get('starts_at')), cancelled: input.has('cancelled'),
        });
        await refresh(saved.id);
        if (panel.isConnected) notice('회차를 저장했습니다.');
      } finally {
        submit.disabled = false;
      }
    });
  }

  function renderMissions() {
    const box = find('[data-missions]');
    const taskNames = new Map(data.students.flatMap((s) => s.tasks.map((t) => [t.id, t.title])));
    box.innerHTML = '<div class="wm-line"><h3>미션 제출 현황</h3><a href="academy-desk.html">미션·피드백 관리</a></div>' +
      (taskNames.size ? '<div class="wm-row wm-roster-filters"><label class="wm-field"><span>미션</span><select data-mission>' +
        options([['', '전체 미션'], ...taskNames], mission) + '</select></label><label class="choice"><input type="checkbox" data-missing' +
        (missingOnly ? ' checked' : '') + '>미제출만 보기</label></div><p class="hint" data-mission-title></p><ul class="wm-list" data-results></ul>'
        : '<p>제출을 확인할 미션이 없습니다. 기존 수업 관리에서 미션을 등록해 주세요.</p>');
    if (!taskNames.size) return;
    const select = find('[data-mission]'), check = find('[data-missing]');
    function renderList() {
      find('[data-mission-title]').textContent = taskNames.get(mission) || '';
      const entries = data.students.flatMap((s) => {
        const tasks = s.tasks.filter((t) => (!mission || t.id === mission) && (!missingOnly || t.status === 'missing'));
        if (!tasks.length) return [];
        const required = s.tasks.filter((t) => t.required);
        const done = required.filter((t) => t.ok).length;
        return '<li><details><summary><strong>' + h(s.name) + '</strong> · 필수 미션 ' + done + '/' + required.length +
          '건 인정</summary><ul class="wm-list">' + tasks.map((t) =>
            '<li><b>' + h(t.title) + '</b> · ' + (t.required ? '필수' : '선택') + ' · ' + h(missionLabel(t)) +
            '<p class="hint">마감 ' + h(when(t.due_at)) + (t.submitted_at ? ' · 제출 ' + h(when(t.submitted_at)) : '') + '</p></li>'
          ).join('') + '</ul><a href="wonder-training.html?app=' + h(s.app) + '">수강생 기록 보기</a></details>' +
          '<p class="hint">인정 출석 ' + s.present + '/' + s.elapsed + '회' +
          (s.elapsed ? ' · ' + Math.round(s.present * 100 / s.elapsed) + '%' : ' · 집계 전') + '</p></li>';
      });
      find('[data-results]').innerHTML = entries.join('') || '<li>조건에 맞는 미션이 없습니다.</li>';
    }
    select.onchange = () => {
      mission = select.value;
      renderList();
    };
    check.onchange = () => {
      missingOnly = check.checked;
      renderList();
    };
    renderList();
  }

  await refresh();
}
