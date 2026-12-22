import { h, options, rpc, run, when, notice } from './wonder-common.js?v=20261208-review-submission-order';
import { firstSchedules } from './wonder-placement.js?v=20261222-ops';

// 배정 화면을 열 때의 선발번호 부여 작업 없이 기존 수강 기록만 읽는다.
export function classList(host, desk, url, refresh) {
  const first = desk.program.slug === 'wonder-1';
  const classes = desk.groups.filter((group) => group.kind === 'class');
  const time = (group) => (first && firstSchedules.get(group.name)?.time) || group.schedule?.time || when(group.starts_at);
  const students = desk.rows.filter((r) => r.enrollment_id && classes.some((g) => g.id === r.class_id))
    .sort((a, b) => String(a.name).localeCompare(b.name, 'ko'));
  const link = (key, g) => h(url(key) + '&class=' + encodeURIComponent(g.id));
  const row = (r) => `<li>
    <a href="wonder-training.html?app=${h(encodeURIComponent(r.id))}">${h(r.name)}</a>
    <button type="button" data-move="${h(r.id)}" aria-label="${h(r.name)} 반 변경">반 변경</button>
  </li>`;
  host.innerHTML = `<section class="wo-list">
    <div class="wm-line"><h2>수강생 ${students.length}명</h2>
      <a class="wm-btn" data-desk-view="classes" href="${h(url('classes'))}">반·선생님 설정</a></div>
    <div class="wo-grid">${classes.map((g) => {
      const members = students.filter((r) => r.class_id === g.id);
      return `<article>
        <div class="wo-title"><h3>${h(g.name)}</h3><strong>${h(time(g))}</strong><span>${members.length}명</span></div>
        <p>담당 선생님 · ${h(g.teachers?.map((t) => t.name).join(', ') || '미지정')}</p>
        <div class="wo-actions">
          <a href="${link('class-training', g)}">출석 체크</a><a href="${link('missions', g)}">미션 현황</a>
        </div>
        ${members.length ? `<details><summary>${h(g.name)} 명단</summary><ul>${members.map(row).join('')}</ul></details>`
          : '<p>정식 배정된 학생이 없습니다.</p>'}
      </article>`;
    }).join('') || '<p>등록된 반이 없습니다.</p>'}</div></section>`;
  for (const button of host.querySelectorAll('[data-move]')) {
    button.onclick = () => {
      const r = students.find((s) => s.id === button.dataset.move);
      const previous = classes.find((g) => g.id === r.class_id);
      const old = host.querySelector('.wo-move');
      old?.remove();
      if (old?.dataset.app === r.id) return;
      const box = document.createElement('div');
      box.className = 'wo-move';
      box.dataset.app = r.id;
      button.parentElement.append(box);
      if (r.reply !== 'accepted' || r.tuition_pay !== 'confirmed' || !r.final_at || Date.parse(r.final_at) > Date.now()) {
        box.textContent = '기존 배정 기준에 따라 합격 발표·등록 수락·수강료 확인 후 반을 변경할 수 있습니다.';
        return;
      }
      const choices = classes.filter((g) => g.id !== r.class_id && g.capacity > 0);
      if (!choices.length) {
        box.textContent = '정원이 설정된 다른 반이 없습니다.';
        return;
      }
      box.innerHTML = `<select aria-label="${h(r.name)} 이동할 반">${options([['', '이동할 반 선택'], ...choices.map((g) => [g.id, g.name + ' · ' + time(g)])])}</select>
        <button type="button" class="primary" disabled>변경</button><p role="status"></p>`;
      const target = box.querySelector('select'), save = box.querySelector('button');
      target.onchange = () => { save.disabled = !target.value; };
      target.focus();
      save.onclick = run(async () => {
        const next = choices.find((g) => g.id === target.value);
        if (!next || !confirm(r.name + ' 님을 ' + previous.name + '에서 ' + next.name + '으로 변경할까요?')) return;
        target.disabled = true;
        try {
          await rpc('place_class', { app: r.id, group: next.id });
        } catch (error) {
          target.disabled = false;
          box.querySelector('p').textContent = error.message;
          return;
        }
        if (!box.isConnected) return;
        box.remove();
        await refresh();
        notice(r.name + ' 님을 ' + next.name + '으로 변경했습니다.');
      });
    };
  }
}
