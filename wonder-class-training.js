import { field, h, isoKst, label, localKst, notice, options, rpc, run, when } from './wonder-common.js?v=20261204-video-storage';

import { feed, clock, dayOf, nextCheck } from './wonder-feed-api.js?v=20261215a';
import { missionCalendar, missionSummary, states, dayName, shortDate } from './wonder-mission-periods.js?v=20261222-break';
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

export async function classTraining(host, program, showMissions = false, policy, groups = []) {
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

  const params = new URLSearchParams(location.search);
  const locationGroup = params.get('class');
  let group = classes.find((item) => item.id === locationGroup)?.id ?? classes[0].id;
  let current, data, refreshNumber = 0, dirty = false;
  let period = ['week', 'all'].includes(params.get('period')) ? params.get('period') : 'day';
  let cursor = params.get('day'), mission = params.get('mission') || '';
  let filter = Object.hasOwn(states, params.get('state')) ? params.get('state') : '';
  panel.innerHTML = (showMissions
    ? '<div class="wm-line wm-mission-head"><h2>미션 현황</h2><button data-recheck>새로고침</button></div><div class="wm-mission-controls">'
    : '<h2>' + heading + '</h2><div class="wm-class-pickers">') +
    (classes.length > 1
      ? picker('반', 'class', classes.map((item) => [item.id, item.name]), group)
      : '<p class="wm-class-name">' + h(classes[0].name) + '</p>') +
    '<div data-context></div></div>' + (showMissions ? '<div data-mission-create></div>' : '') +
    '<div data-work></div><div data-schedule></div>';
  const find = (selector) => panel.querySelector(selector);
  const classPicker = find('[data-class]');

  async function refresh(session, keepEdits = false) {
    const revision = ++refreshNumber;
    const next = await rpc('training_class', { program, class: group, session });
    if (!panel.isConnected || revision !== refreshNumber || (keepEdits && dirty)) return;
    data = next;
    current = data.sessions.find((s) => s.id === data.current_session);
    dirty = false;
    panel.removeAttribute('data-unsaved');
    if (showMissions) {
      renderMissionSetup();
      renderMissions();
    }
    else renderAttendance();
  }

  function renderMissionSetup() {
    const target = find('[data-mission-create]');
    if (target.dataset.group === group) return;
    target.dataset.group = group;
    const selectedClass = groups.find((item) => item.id === group);
    target.replaceChildren();
    if (!data.admin) return;
    if (!selectedClass?.course_id) {
      target.insertAdjacentHTML('afterbegin', '<p class="hint wm-gap">반에 수강생을 등록·배정하면 미션을 등록할 수 있습니다.</p>');
      return;
    }
    target.insertAdjacentHTML('afterbegin',
      '<details class="wm-mission-editor"><summary>미션 등록</summary><form>' +
      '<p class="wm-mission-target">등록할 반 <strong>' + h(selectedClass.name) + '</strong></p>' +
      '<label class="wm-field"><span>미션 제목</span><input name="title" required maxlength="160"></label>' +
      '<label class="wm-field"><span>과제 안내</span><textarea name="prompt" rows="3" maxlength="12000"></textarea></label>' +
      '<label class="wm-field"><span>제출 방식</span><select name="kind" required>' +
      '<option value="">선택해 주세요</option><option value="text">글</option><option value="video">영상</option>' +
      '<option value="audio">음성</option></select></label>' +
      '<label class="wm-field"><span>마감일시 · 한국 시간</span><input name="deadline" type="datetime-local" required></label>' +
      '<div class="wm-mission-footer"><button type="submit" class="primary">이 반에 미션 등록</button>' +
      '<p class="hint" role="status"></p></div></form></details>');
    const form = target.querySelector('form');
    const button = form.querySelector('button');
    const status = form.querySelector('[role=status]');
    form.onsubmit = async (event) => {
      event.preventDefault();
      if (button.disabled || selectedClass.id !== group) return;
      const values = new FormData(form);
      const title = values.get('title').trim();
      if (!title) {
        status.textContent = '미션 제목을 입력해 주세요.';
        form.elements.title.focus();
        return;
      }
      button.disabled = true;
      if (classPicker) classPicker.disabled = true;
      status.textContent = '미션을 등록하고 있습니다.';
      try {
        const due = values.get('deadline');
        const gap = Date.parse(due.slice(0,10)) - Date.parse(data.break_start);
        if (gap >= 0 && gap < 7 * 86400000) {
          status.textContent = '이 반의 휴강 주입니다. 다른 주차의 마감일을 선택해 주세요.';
          return;
        }
        const { error } = await MONC.sb.rpc('academy_api', {
          p_action: 'create_task',
          p: { course_id: selectedClass.course_id, title, prompt: values.get('prompt'), kind: values.get('kind'), due_at: isoKst(due) },
        });
        if (error) throw error;
        form.reset();
        status.textContent = '미션을 등록했습니다.';
        cursor = due.slice(0, 10);
        period = 'day';
        mission = filter = '';
        try {
          await refresh();
        } catch {
          status.textContent = '미션을 등록했습니다. 현황은 새로고침으로 확인해 주세요.';
        }
      } catch (error) {
        status.textContent = error?.code === '42501'
          ? '이 반에 미션을 등록할 권한이 없습니다.'
          : '등록 결과를 확인하지 못했습니다. 현황을 확인한 뒤 다시 시도해 주세요.';
      } finally {
        button.disabled = false;
        if (classPicker) classPicker.disabled = false;
      }
    };
  }

  const mayLeave = () => !dirty || confirm('저장하지 않은 출석 체크가 있습니다. 다른 명단으로 이동할까요?');
  if (classPicker) classPicker.onchange = run(async () => {
    const next = classPicker.value;
    classPicker.value = group;
    if (!mayLeave()) return;
    const previous = group;
    group = next;
    const previousMission = mission, previousFilter = filter;
    mission = '';
    filter = '';
    classPicker.disabled = true;
    if (showMissions) find('[data-work]').inert = find('[data-context]').inert = find('[data-mission-create]').inert = true;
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
      mission = previousMission;
      filter = previousFilter;
      throw error;
    } finally {
      classPicker.disabled = false;
      if (showMissions) find('[data-work]').inert = find('[data-context]').inert = find('[data-mission-create]').inert = false;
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
        (!current.cancelled && !editable ? '<p class="hint wm-gap" data-before-start>수업 시작 후 출석을 체크할 수 있습니다.</p>' : '') +
        (data.attendance.length ? attendanceForm(editable) : '<p class="hint wm-gap">이 수업의 수강생이 없습니다.</p>');
    find('[data-schedule]').innerHTML = !data.admin ? '' : (current
      ? '<details class="wm-lesson-settings"><summary>수업 일정 편집</summary><div>' +
        '<button type="button" data-new-session>수업 추가</button><button type="button" data-edit-session>선택한 수업 수정</button></div></details>'
      : '<div class="wm-actions"><button type="button" class="primary" data-new-session>수업 추가</button></div>') +
      '<div data-session-editor></div>';

    if (current && data.attendance.length && !current.cancelled) {
      const qr = document.createElement('div');
      box.prepend(qr);
      // QR 모듈을 받지 못해도 출석부는 독립적으로 동작한다.
      const session = current;
      const warn = (message) => {
        if (!box.isConnected || current?.id !== session.id) return;
        const hint = document.createElement('p');
        hint.className = 'hint wm-gap';
        hint.setAttribute('role', 'alert');
        hint.textContent = message;
        box.prepend(hint);
      };
      import('./wonder-attendance.js?v=20261222-manual').then(({ mountQR }) => {
        if (qr.isConnected) mountQR(qr, session, (id) => refresh(id, true), () => dirty, warn);
      }).catch(() => {
        qr.textContent = 'QR을 불러오지 못했습니다. 수업 시작 후 아래 명단에서 직접 체크해 주세요.';
      });
    }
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
    if (!editable && !current.cancelled) {
      // 수업 전에 열어 둔 화면에서도 일정 편집 내용과 QR을 유지한 채 명단만 활성화한다.
      const start = Date.parse(current.starts_at);
      const enable = () => {
        if (!form.isConnected || !Number.isFinite(start)) return;
        const delay = start - Date.now();
        if (delay > 0) return setTimeout(enable, Math.min(delay + 30, 2147483647));
        find('[data-before-start]')?.remove();
        form.outerHTML = attendanceForm(true);
        bindAttendance(find('[data-attendance]'));
      };
      enable();
      return;
    }
    bindAttendance(form);
  }

  function bindAttendance(form) {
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

  let timer, deskId = 0, serverOffset = 0;
  const modes = { day:'일별', week:'주차별', all:'전체 기간' };
  const refreshMissions = async () => {
    if (!panel.isConnected || document.hidden || classPicker?.disabled) return;
    try {
      await refresh();
    } catch {
      if (panel.isConnected) notice('명단을 갱신하지 못했습니다. 새로고침해 주세요.', true);
    }
  };

  function saveView() {
    const url = new URL(location.href);
    const view = { class:group, period, day:cursor, mission, state:filter };
    for (const [key, value] of Object.entries(view)) {
      if (value) url.searchParams.set(key, value);
      else url.searchParams.delete(key);
    }
    history.replaceState(null, '', url);
  }

  function renderMissions() {
    clearTimeout(timer);
    const rev = ++deskId, classId = group;
    const box = find('[data-work]'), context = find('[data-context]');
    const today = dayOf(new Date(Date.now() + serverOffset).toISOString());
    const calendar = missionCalendar(data.students, { ...policy, break_start:data.break_start }, today);
    const { ordered, dates, assigned, weeks, weekOf, defaultDay } = calendar;
    if (!dates.includes(cursor)) cursor = null;
    const day = cursor || defaultDay, week = weekOf(day);
    const weekDays = weeks.get(week).days;
    const choices = period === 'day' ? dates : [...weeks.keys()];
    const position = choices.indexOf(period === 'day' ? day : week);
    const inScope = ordered.filter((t) => period === 'all' ||
      (period === 'day' ? t.day === day : weekDays.includes(t.day)));
    if (!inScope.some((t) => t.id === mission)) mission = '';
    const tasks = mission ? inScope.filter((t) => t.id === mission) : inScope;
    const selected = tasks.length === 1 ? tasks[0] : null;
    const selectedDay = period === 'day' ? day : selected?.day;
    const exactTime = (at) => dayOf(at) + ' ' + clock(at);
    const taskLabel = (t) => (period === 'day' ? '' : shortDate(t.day) + ' ') + clock(t.due_at) + ' · ' + t.title;
    const weekLabel = (first) => {
      const w = weeks.get(first);
      return (w.label ? w.label + ' · ' : '') + shortDate(first) + ' ~ ' + shortDate(w.days[6]);
    };
    const dateLabel = (d) => (d === today ? '오늘 · ' : '') + d.replaceAll('-', '.') + ' (' + dayName(d) + ')';
    const weekMode = period === 'week';
    const rangeChoices = choices.map((d) => [d, weekMode ? weekLabel(d) :
      dateLabel(d) + (assigned.has(d) || !data.students.length ? '' : ' · 미션 없음')]);
    const periodName = weekMode ? '주차' : '날짜';
    const go = (value) => {
      cursor = weekMode ? weeks.get(value).days.find((d) => dates.includes(d)) : value;
      mission = '';
      renderMissions();
    };
    context.innerHTML = '<div class="wm-period-tabs" role="group" aria-label="조회 기간">' +
      Object.entries(modes).map(([key, title]) => '<button data-period="' + key +
        '" aria-pressed="' + (key === period) + '">' + title + '</button>').join('') + '</div>' +
      (period === 'all' ? '' :
        '<div class="wm-period-nav"><button data-step="-1" aria-label="이전 ' + periodName + '"' +
        (position <= 0 ? ' disabled' : '') + '>‹</button>' +
        picker(periodName, 'range', rangeChoices, choices[position]) +
        '<button data-step="1" aria-label="다음 ' + periodName + '"' +
        (position >= choices.length - 1 ? ' disabled' : '') + '>›</button></div>') +
      (weekMode && !calendar.scheduled ? '<p class="hint">교육 시작일을 확인할 수 없어 월요일부터 일요일까지 표시합니다.</p>' : '') +
      (inScope.length ? picker('미션', 'mission', [
        ['', '전체 미션 ' + inScope.length + '개'], ...inScope.map((t) => [t.id, taskLabel(t)]),
      ], mission) : '');
    context.onclick = (event) => {
      const button = event.target.closest('button');
      if (!button) return;
      if (button.dataset.period) {
        period = button.dataset.period;
        mission = '';
        renderMissions();
        find('[data-period="' + period + '"]').focus({ preventScroll:true });
      } else if (button.dataset.step) {
        go(choices[position + Number(button.dataset.step)]);
        find('[data-step="' + button.dataset.step + '"]').focus({ preventScroll:true });
      }
    };
    if (find('[data-range]')) find('[data-range]').onchange = (event) => go(event.target.value);
    if (find('[data-mission]')) find('[data-mission]').onchange = (event) => {
      mission = event.target.value;
      filter = '';
      renderMissions();
    };
    saveView();

    const expanded = new Set([...box.querySelectorAll('[data-person][open]')].map((el) => el.dataset.person));
    const calendarOpen = find('[data-days]')?.open ?? !filter;
    const units = selected ? '명' : '건';
    const deadline = selected ? exactTime(selected.due_at) + ' 마감 (한국)' :
      tasks.length && tasks.every((t) => t.due_at === tasks[0].due_at) ? clock(tasks[0].due_at) + ' 마감 (한국)' :
      '한국 시간 마감일 기준';
    const dailyTable = () => {
      const dailyRows = weekDays.map((d) => {
        const daily = tasks.filter((t) => t.day === d);
        const { counts } = missionSummary(data.students, daily);
        const caption = shortDate(d) + ' ' + dayName(d);
        return '<tr><th scope="row">' + (daily.length
          ? '<button data-open-day="' + d + '" aria-label="' + caption + ' 일별 보기">' + caption + '</button>'
          : caption) + '</th>' + Object.keys(states).map((key) =>
            '<td' + (key === 'missing' && counts[key] ? ' class="wm-overdue"' : '') + '>' +
            (daily.length ? counts[key] : '–') + '</td>').join('') + '</tr>';
      });
      return '<details class="wm-period-days" data-days' + (calendarOpen ? ' open' : '') +
        '><summary>날짜별 내역</summary><table aria-label="날짜별 과제 건수"><thead><tr><th>마감일</th>' +
        Object.values(states).map((s) => '<th scope="col">' + s + '</th>').join('') +
        '</tr></thead><tbody>' + dailyRows.join('') + '</tbody></table></details>';
    };

    box.innerHTML = (tasks.length ? '<p class="hint" data-mission-deadline>' + deadline + '</p>' +
      '<div class="wm-status-filter" data-counts></div>' +
      (weekMode && !mission ? dailyTable() : '') +
      '<div class="wm-mission-total" data-total></div><ul class="wm-list wm-mission-list" data-results></ul>' +
      '<p class="hint wm-gap" data-feedback-note>같은 반 팀원이 공유한 과제에 참여자들이 댓글로 서로 피드백합니다.</p>' :
      !data.students.length ? '<p class="wm-gap">집계할 수강생이 없습니다.' +
        (data.admin ? ' 편성한 일정은 미션 관리에서 확인해 주세요.' : '') + '</p>' :
      '<p class="wm-gap">이 ' + (period === 'all' ? '반' : weekMode ? '주차' : '날짜') + '에 배정된 미션이 없습니다.</p>');
    if (find('[data-days]')) find('[data-days]').onclick = (event) => {
      const button = event.target.closest('[data-open-day]');
      if (!button) return;
      cursor = button.dataset.openDay;
      period = 'day';
      mission = '';
      renderMissions();
      find('[data-period=day]').focus({ preventScroll:true });
    };

    function renderList() {
      if (!tasks.length) return;
      const { counts, rows, total, matches } = missionSummary(data.students, tasks, filter);
      const countBox = find('[data-counts]');
      countBox.innerHTML = [['', '전체'], ...Object.entries(states)].map(([key, title]) =>
        '<button data-filter="' + key + '" aria-pressed="' + (filter === key) + '"><span>' + title +
        '</span><span><b>' + (key ? counts[key] : total) + '</b><small>' + units + '</small></span></button>').join('');
      countBox.onclick = (event) => {
        const button = event.target.closest('[data-filter]');
        if (!button) return;
        filter = button.dataset.filter;
        if (filter && find('[data-days]')) find('[data-days]').open = false;
        saveView();
        renderList();
        countBox.querySelector('[aria-pressed=true]').focus({preventScroll:true});
      };
      find('[data-total]').textContent = (states[filter] || '전체') + ' ' +
        (selected ? '' : matches + '건 · ') + rows.length + '명';
      const feedback = (s) => selectedDay ? '<p class="hint" data-peers="' + h(s.app) + '"></p>' : '';
      const submitted = (t) => t.submitted_at ? '<p class="hint">최초 제출 ' + exactTime(t.submitted_at) + '</p>' : '';
      const status = (t) => '<span class="wm-mission-state" data-state="' + h(t.status) + '">' + h(missionLabel(t)) + '</span>';
      find('[data-results]').innerHTML = rows.map(({ student, assigned, visible }) => {
        const link = 'wonder-training.html?app=' + h(student.app);
        if (selected) return '<li><div class="wm-line"><a href="' + link + '">' + h(student.name) +
          '</a>' + status(visible[0]) + '</div>' + submitted(visible[0]) + feedback(student) + '</li>';
        const required = assigned.filter((t) => t.required);
        const missing = assigned.filter((t) => t.status === 'missing').length;
        const countText = filter ? states[filter] + ' ' + visible.length + '건' :
          '제출 ' + assigned.filter((t) => t.submitted_at).length + '/' + assigned.length;
        return '<li><details data-person="' + h(student.app) + '"' + (expanded.has(student.app) ? ' open' : '') +
          '><summary><strong>' + h(student.name) + '</strong><span>' + countText + '</span>' +
          (!filter && missing ? '<b>미제출 ' + missing + '</b>' : '') + '</summary>' +
          '<p class="hint">기간 내 필수 미션 인정 ' + required.filter((t) => t.ok).length + '/' + required.length + '건</p>' +
          feedback(student) + '<ul class="wm-list">' + visible.map((t) =>
            '<li><div class="wm-line"><strong>' + h(t.title) + '</strong>' + status(t) + '</div>' +
            '<p class="hint">' + exactTime(t.due_at) + ' 마감 · ' + (t.required ? '필수' : '선택') +
            '</p>' + submitted(t) + '</li>').join('') + '</ul>' +
          '<a href="' + link + '">수강생 기록</a></details></li>';
      }).join('') || '<li>해당하는 학생이 없습니다.</li>';
      renderFeedback();
    }

    // 기한이 정해지지 않은 팀원 피드백은 하루 단위로만 본다. 주차별로 중복 합산하지 않는다.
    let peers;
    function renderFeedback() {
      if (!peers || !selectedDay || !tasks.length) return;
      find('[data-feedback-note]').textContent = '참여자끼리 댓글로 피드백합니다. 같은 날 같은 팀원에게 여러 번 남겨도 한 명으로 셉니다.';
      for (const el of box.querySelectorAll('[data-peers]')) {
        el.textContent = '피드백 보낸 대상 ' + (peers[el.dataset.peers] || 0) + '명';
      }
    }
    find('[data-recheck]').onclick = run(refreshMissions);
    renderList();

    const upcoming = data.students.flatMap((s) => s.tasks);
    const schedule = (now) => {
      clearTimeout(timer);
      timer = nextCheck(upcoming, now, refreshMissions);
    };
    schedule(new Date(Date.now() + serverOffset).toISOString());
    const slot = find('[data-schedule]');
    if (slot.dataset.group !== classId) slot.replaceChildren();
    feed('desk', { class: classId, day: selectedDay }).then((info) => {
      if (rev !== deskId || !panel.isConnected || group !== classId || !info?.now) return;
      serverOffset = Date.parse(info.now) - Date.now();
      if (!cursor && today !== dayOf(info.now)) return renderMissions();
      schedule(info.now);
      peers = info.feedback;
      renderFeedback();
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
      if (rev === deskId && panel.isConnected && find('[data-feedback-note]')) {
        find('[data-feedback-note]').textContent = '반 피드 정보는 잠시 후 다시 확인해 주세요.';
      }
    });
  }

  // 스케줄에서 지정한 회차는 서버가 이 반의 회차인지 다시 확인한다.
  const requested = params.get('classSession');
  const session = !showMissions && group === locationGroup && params.get('program') === program &&
    /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(requested) ? requested : undefined;
  await refresh(session);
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
