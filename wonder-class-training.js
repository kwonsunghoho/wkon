import { field, h, isoKst, label, localKst, notice, options, rpc, run, when } from './wonder-common.js?v=20261204-video-storage';

import { feed, clock, dayOf, nextCheck } from './wonder-feed-api.js?v=20261215a';
const attendanceChoices = [['present', '출석'], ['absent', '결석'], ['excused', '예외 인정']];
const picker = (caption, key, choices, selected) =>
  '<label class="wm-field"><span>' + caption + '</span><span class="wm-picker-value">' +
  '<span class="wm-picker-caption" aria-hidden="true">' + h(choices.find(([id]) => id === selected)?.[1]) + '</span>' +
  '<select aria-label="' + caption + '" data-' + key + '>' + options(choices, selected) + '</select></span></label>';
export const missionLabel = (task) => ({
  submitted: '제출 완료',
  late: '마감 후 제출',
  upcoming: '제출 전',
  missing: '미제출',
  excused: '예외 인정',
})[task.status] || (task.ok ? '인정 완료' : '미완료');

export async function classTraining(host, program, showMissions = false) {
  const panel = document.createElement('section');
  panel.className = 'wm-panel wm-class-training';
  panel.textContent = '반을 불러오는 중입니다.';
  host.replaceChildren(panel);
  const classes = await rpc('training_classes', { program });
  if (!panel.isConnected) return;
  const heading = showMissions ? '미션 현황' : '출석 체크';
  if (!classes.length) {
    panel.innerHTML = '<h2>' + heading + '</h2><p class="wm-gap">담당 반을 지정하면 명단이 여기에 표시됩니다.</p>';
    return;
  }

  const locationGroup = new URLSearchParams(location.search).get('class');
  let group = classes.find((item) => item.id === locationGroup)?.id ?? classes[0].id;
  let current, data, refreshNumber = 0, dirty = false, mission, filter = '';
  panel.innerHTML = '<h2>' + heading + '</h2><div class="wm-class-pickers">' +
    (classes.length > 1
      ? picker('반', 'class', classes.map((item) => [item.id, item.name]), group)
      : '<p class="wm-class-name">' + h(classes[0].name) + '</p>') +
    '<div data-context></div></div><div data-work></div><div data-schedule></div>';
  const find = (selector) => panel.querySelector(selector);
  const classPicker = find('[data-class]');

  async function refresh(session) {
    const revision = ++refreshNumber;
    const next = await rpc('training_class', { program, class: group, session });
    if (!panel.isConnected || revision !== refreshNumber) return;
    data = next;
    current = data.sessions.find((s) => s.id === data.current_session);
    dirty = false;
    panel.removeAttribute('data-unsaved');
    if (showMissions) renderMissions();
    else renderAttendance();
  }

  const mayLeave = () => !dirty || confirm('저장하지 않은 출석 체크가 있습니다. 다른 명단으로 이동할까요?');
  if (classPicker) classPicker.onchange = run(async () => {
    const next = classPicker.value;
    classPicker.value = group;
    if (!mayLeave()) return;
    const previous = group;
    group = next;
    mission = undefined;
    filter = '';
    try {
      await refresh();
      if (!panel.isConnected) return;
      classPicker.value = group;
      classPicker.previousElementSibling.textContent = classPicker.selectedOptions[0].text;
      const url = new URL(location.href);
      url.searchParams.set('class', group);
      history.replaceState(null, '', url);
    } catch (error) {
      group = previous;
      throw error;
    }
  });

  function renderAttendance() {
    const box = find('[data-work]');
    const editable = current && !current.cancelled && Date.parse(current.starts_at) <= Date.now();
    find('[data-context]').innerHTML = data.sessions.length
      ? picker('수업', 'session', data.sessions.map((s) =>
        [s.id, when(s.starts_at) + ' · ' + s.title + (s.cancelled ? ' (휴강)' : '')]), current?.id)
      : '';

    box.innerHTML = !current
      ? '<p class="wm-gap">등록된 수업이 없습니다.' + (data.admin ? ' 일정을 먼저 등록해 주세요.' : '') + '</p>'
      : (current.cancelled ? '<p class="hint wm-gap">휴강한 수업입니다.</p>' : '') +
        (!current.cancelled && !editable ? '<p class="hint wm-gap">수업 시작 후 출석을 체크할 수 있습니다.</p>' : '') +
        (data.attendance.length ? attendanceForm(editable) : '<p class="hint wm-gap">이 수업의 수강생이 없습니다.</p>');
    find('[data-schedule]').innerHTML = !data.admin ? '' : (current
      ? '<details class="wm-lesson-settings"><summary>수업 일정 편집</summary><div>' +
        '<button type="button" data-new-session>수업 추가</button><button type="button" data-edit-session>선택한 수업 수정</button></div></details>'
      : '<div class="wm-actions"><button type="button" class="primary" data-new-session>수업 추가</button></div>') +
      '<div data-session-editor></div>';

    const selector = find('[data-session]');
    if (selector) selector.onchange = run(async () => {
      const next = selector.value;
      selector.value = current.id;
      if (mayLeave()) {
        await refresh(next);
        find('[data-session]')?.focus({ preventScroll: true });
      }
    });
    const create = find('[data-new-session]'), edit = find('[data-edit-session]');
    if (create) create.onclick = () => sessionEditor();
    if (edit) edit.onclick = () => sessionEditor(current);

    const form = find('[data-attendance]');
    if (!form) return;
    const rows = [...form.querySelectorAll('[data-attendee]')];
    const tracked = rows.map((row, index) => ({
      row, original: data.attendance[index], choices: [...row.querySelectorAll('[data-choice]')],
      reason: row.querySelector('[data-reason]'),
    }));
    const markAll = find('[data-mark-all]');
    const submit = find('[data-save-attendance]');

    const changes = () => tracked.flatMap(({ row, original, reason }) => {
      if (!reason) return [];
      const status = row.dataset.status || null;
      const note = status === 'excused' ? reason.value.trim() || null : status === original.status ? original.reason : null;
      return status === original.status && note === original.reason ? [] : [{ app: original.app, status, reason: note }];
    });

    function updateCount() {
      const blank = rows.filter((row) => !row.dataset.status).length;
      dirty = changes().length > 0;
      panel.toggleAttribute('data-unsaved', dirty);
      find('[data-count]').textContent = blank ? '아직 체크 안 한 학생 ' + blank + '명' : '전원 체크 완료';
      if (submit) find('[data-save-status]').textContent = dirty ? '저장할 변경사항이 있습니다.' : '';
      if (markAll) markAll.disabled = !tracked.some(({ row, reason }) => reason && !row.dataset.status);
      if (submit) submit.disabled = !dirty;
    }

    function setChoice(item, value, focusReason = false) {
      const { row, choices, reason } = item;
      row.dataset.status = value;
      choices.forEach((button) => button.setAttribute('aria-pressed', String(button.dataset.choice === value)));
      const excused = value === 'excused';
      reason.required = excused;
      reason.parentElement.hidden = !excused;
      reason.setCustomValidity(excused && !reason.value.trim() ? '예외 인정 사유를 입력해 주세요.' : '');
      if (focusReason && excused) reason.focus();
    }

    tracked.forEach((item) => {
      const { row, choices, reason } = item;
      if (!reason) return;
      choices.forEach((button) => {
        button.onclick = () => {
          const chosen = row.dataset.status === button.dataset.choice ? '' : button.dataset.choice;
          setChoice(item, chosen, !reason.value.trim());
          updateCount();
        };
      });
      reason.oninput = () => {
        setChoice(item, row.dataset.status);
        updateCount();
      };
      setChoice(item, row.dataset.status);
    });

    if (markAll) markAll.onclick = () => {
      tracked.forEach((item) => {
        if (item.reason && !item.row.dataset.status) setChoice(item, 'present');
      });
      updateCount();
    };
    if (submit) form.onsubmit = run(async () => {
      const pending = changes();
      if (!pending.length) return;
      const session = current, savedGroup = group;
      submit.disabled = true;
      try {
        const result = await rpc('training_attendance_save', {
          program, class: savedGroup, session: session.id, revision: session.revision, changes: pending,
        });
        if (panel.isConnected && savedGroup === group && session.id === current?.id) {
          await refresh(session.id);
          if (panel.isConnected) notice(result.count + '명의 출석을 저장했습니다.');
        }
      } finally {
        if (form.isConnected) updateCount();
      }
    });
    updateCount();
  }

  function attendanceForm(editable) {
    const canEdit = editable && data.attendance.some((student) => !student.locked);
    const sameNames = new Set();
    const names = new Set();
    data.attendance.forEach(({ name }) => {
      if (names.has(name)) sameNames.add(name);
      names.add(name);
    });
    const entries = data.attendance.map((student) => {
      const status = student.status || '';
      const locked = student.locked || !editable;
      const name = student.name + (sameNames.has(student.name) && student.number ? ' · WM-' + student.number : '');
      return '<li data-attendee="' + h(student.app) + '" data-status="' + h(status) + '"><strong>' + h(name) + '</strong>' +
        (locked ? '<div><p>' + h(status ? label(status) : '미체크') + (student.locked ? ' · 환급 승인' : '') +
          '</p>' + (student.reason ? '<p class="hint">' + h(student.reason) + '</p>' : '') + '</div>'
          : '<div class="wm-attendance-choices" role="group" aria-label="' + h(name) + ' 출석 체크">' +
            attendanceChoices.map(([key, text]) => '<button type="button" data-choice="' + key +
              '" aria-label="' + h(name + ' ' + text) + '" aria-pressed="' + (key === status) + '">' + text + '</button>').join('') +
            '</div>' +
            '<label class="wm-field wm-attendance-reason"' + (status === 'excused' ? '' : ' hidden') +
            '><span>예외 사유 (필수)</span><input data-reason aria-label="' + h(name) + ' 예외 사유" maxlength="500" value="' +
            h(student.reason) + '"></label>') + '</li>';
    }).join('');
    return '<form data-attendance class="wm-gap"><div class="wm-line wm-attendance-overview"><p data-count role="status"></p>' +
      (canEdit ? '<button type="button" data-mark-all>남은 학생 모두 출석</button>' : '') + '</div>' +
      '<ul class="wm-list wm-attendance-list">' + entries + '</ul>' +
      (canEdit ? '<div class="wm-attendance-save"><p class="hint" data-save-status role="status"></p>' +
        '<button type="submit" class="primary" data-save-attendance>출석 기록 저장</button></div>' : '') + '</form>';
  }

  function sessionEditor(session) {
    const editor = find('[data-session-editor]');
    const id = session?.id || crypto.randomUUID();
    const labelText = session ? '수업 수정' : '수업 추가';
    const settings = find('.wm-lesson-settings');
    if (settings) settings.open = false;
    editor.innerHTML = '<form class="wm-class-editor wm-check wm-gap"><h3>' + labelText + '</h3>' +
      '<div class="wm-row wm-roster-filters">' + field('수업 이름', 'title', session?.title, { required: true }) +
      field('수업 일시', 'starts_at', localKst(session?.starts_at), { required: true, type: 'datetime-local' }) + '</div>' +
      (session ? '<label class="choice"><input type="checkbox" name="cancelled"' +
        (session.cancelled ? ' checked' : '') + '>수업 취소</label>' : '') +
      '<div class="wm-actions"><button class="primary">' + (session ? '일정 수정' : '일정 등록') +
      '</button><button type="button" data-close>닫기</button></div></form>';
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
          if (panel.isConnected) notice(session ? '수업 일정을 수정했습니다.' : '수업 일정을 등록했습니다.');
      } finally {
        submit.disabled = false;
      }
    });
  }

  let timer, deskId = 0;
  const filters = { submitted:'정시', late:'지각', missing:'미제출', upcoming:'대기', excused:'예외' };
  const refreshMissions = async () => {
    if (!panel.isConnected || document.hidden) return;
    try {
      await refresh();
    } catch {
      if (panel.isConnected) notice('명단을 갱신하지 못했습니다. 새로고침해 주세요.', true);
    }
  };

  function renderMissions() {
    clearTimeout(timer);
    const box = find('[data-work]');
    const tasks = new Map(data.students.flatMap((student) => student.tasks.map((task) => [task.id, task])));
    const context = find('[data-context]');
    const ordered = [...tasks.values()].sort((a, b) => Date.parse(b.due_at) - Date.parse(a.due_at));
    if (mission === undefined || (mission && !tasks.has(mission))) {
      const now = new Date().toISOString();
      mission = ([...ordered].reverse().find((t) => dayOf(t.due_at) === dayOf(now) && Date.parse(t.due_at) > Date.now()) ??
        ordered.find((t) => Date.parse(t.due_at) <= Date.now()) ?? ordered.at(-1))?.id;
    }
    context.innerHTML = tasks.size ? picker('미션', 'mission', [...ordered.map((task) =>
      [task.id, dayOf(task.due_at).slice(5).replace('-', '/') + ' ' + clock(task.due_at) + ' · ' + task.title]), ['', '전체 미션']], mission) : '';
    box.innerHTML = '<div class="wm-line wm-gap"><p class="hint" data-mission-deadline></p>' +
      '<button data-recheck>새로고침</button></div><div class="wm-status-filter" data-counts></div>' +
      '<p class="hint" data-feedback-note></p><ul class="wm-list wm-mission-list" data-results></ul>' +
      '<p class="wm-gap"><a href="academy-desk.html">미션 등록·피드백 열기</a></p>';
    const select = find('[data-mission]'), selected = tasks.get(mission);
    const selectedDay = selected && dayOf(selected.due_at);
    find('[data-mission-deadline]').textContent = selected
      ? selectedDay + ' ' + clock(selected.due_at) + ' 마감 (한국)' : tasks.size ? '전체 미션 · 과제 건수' : '등록된 미션이 없습니다.';
    const entries = data.students.flatMap((student) =>
      student.tasks.filter((t) => !mission || t.id === mission));
    let feedback;
    function renderList() {
      const counts = find('[data-counts]');
      counts.innerHTML = [['','전체'], ...Object.entries(filters)].map(([key, text]) =>
        '<button data-filter="' + key + '" aria-pressed="' + (filter === key) + '">' + text +
        '<b>' + entries.filter((t) => !key || t.status === key).length + '</b></button>').join('');
      counts.onclick = (event) => {
        const button = event.target.closest('button');
        if (!button) return;
        filter = button.dataset.filter;
        renderList();
        counts.querySelector('[aria-pressed=true]').focus({preventScroll:true});
      };
      const rows = data.students.flatMap((student) => {
        const visible = student.tasks.filter((task) =>
          (!mission || task.id === mission) && (!filter || task.status === filter)
        );
        if (!visible.length) return [];
        if (selected) {
          const t = visible[0];
          return '<li><div class="wm-line"><a href="wonder-training.html?app=' + h(student.app) + '">' + h(student.name) +
            '</a><span class="wm-mission-state" data-state="' + h(t.status) + '">' + h(missionLabel(t)) +
            '</span></div>' + (t.submitted_at ? '<p class="hint">최초 제출 ' + dayOf(t.submitted_at) + ' ' + clock(t.submitted_at) + '</p>' : '') +
            (feedback ? '<p class="hint">피드백 보낸 대상 ' + (feedback[student.app] || 0) + '명</p>' : '') + '</li>';
        }
        const required = student.tasks.filter((task) => task.required);
        return '<li><details><summary><strong>' + h(student.name) + '</strong> · 필수 미션 ' +
          required.filter((task) => task.ok).length + '/' + required.length + '개 완료</summary><ul class="wm-list">' +
          visible.map((task) => '<li>' + h(task.title) + ' · ' + h(missionLabel(task)) + '</li>').join('') +
          '</ul><a href="wonder-training.html?app=' + h(student.app) + '">수강생 기록</a></details></li>';
      });
      find('[data-results]').innerHTML = rows.join('') || '<li>해당하는 학생이 없습니다.</li>';
    }
    if (select) select.onchange = () => {
      mission = select.value;
      filter = '';
      renderMissions();
    };
    find('[data-recheck]').onclick = run(refreshMissions);
    renderList();

    const rev = ++deskId, classId = group;
    const upcoming = data.students.flatMap((s) => s.tasks);
    const schedule = (now) => {
      clearTimeout(timer);
      timer = nextCheck(upcoming, now, refreshMissions);
    };
    schedule(new Date().toISOString());
    const slot = find('[data-schedule]');
    if (slot.dataset.group !== classId) slot.replaceChildren();
    feed('desk', { class: classId, day: selectedDay }).then((info) => {
      if (rev !== deskId || !panel.isConnected || group !== classId || !info?.now) return;
      schedule(info.now);
      if (selected) {
        feedback = info.feedback;
        find('[data-feedback-note]').textContent = '이날 피드에서 댓글을 받은 팀원은 한 명씩만 셉니다. 완주에는 반영되지 않습니다.';
        renderList();
      }
      if (slot.dataset.group === classId && slot.querySelector('details[open]')) return;
      slot.dataset.group = classId;
      slot.innerHTML = '<details class="wm-gap"><summary>반 피드 고정 공지</summary><form>' +
        '<label class="wm-field">같은 반에 표시할 안내<textarea maxlength="1000" rows="4">' + h(info.notice) +
        '</textarea></label><button>공지 저장</button></form></details>';
      slot.querySelector('form').onsubmit = run(async () => {
        if (group !== classId) return;
        await feed('notice', { class: classId, body: slot.querySelector('textarea').value.trim() });
        notice('반 피드 공지를 저장했습니다.');
      });
    }).catch(() => {
      if (rev === deskId && panel.isConnected) find('[data-feedback-note]').textContent = '반 피드 정보는 잠시 후 다시 확인해 주세요.';
    });
  }

  await refresh();
  if (showMissions && panel.isConnected) {
    const observer = new MutationObserver(() => {
      if (panel.isConnected) return;
      observer.disconnect();
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', refreshMissions);
      window.removeEventListener('pageshow', refreshMissions);
    });
    observer.observe(host, { childList: true });
    document.addEventListener('visibilitychange', refreshMissions);
    window.addEventListener('pageshow', refreshMissions);
  }
}
