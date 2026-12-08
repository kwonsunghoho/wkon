import {
  airlineHistory, applicantDetails, applicantTitle, byId, field, h, label, notice, options, player, preparation, rpc, run,
} from './wonder-common.js?v=20261208-review-submission-order';
const route = new URLSearchParams(location.search),
  gid = route.get('program'),
  stage = route.get('stage') === 'interview' ? 'interview' : 'video',
  root = byId('content');
let user, admin, jointVideo, rows = [], current, detail, timer, saves = Promise.resolve(), dirty = false, loading = false, generation = 0;
const cursorKey = () => ['monc', 'wonder', user, gid, stage].join(':');
const filtered = () =>
  rows.filter((r) =>
    byId('filter').value === 'all' ||
    (byId('filter').value === 'todo' ? !r.done : r.flag || r.recommendation === 'hold')
  );
const titles = [['strength', '강점'], ['improve', '보완점'], ['growth', '성장 가능성'], [
  'question',
  '대면면접에서 확인할 질문',
], ['memo', '심사위원 개인 메모']];
function scoreInput(item, index, selected) {
  const name = 'mark' + index;
  const title = h(item.label) + ' / ' + h(item.max) + '점';
  if (Number(item.max) !== 10) {
    return '<label class="wm-field"><span>' + title + '</span><input id="' + name + '" name="' + name +
      '" type="number" min="0" max="' + h(item.max) + '" step="1" required value="' + h(selected ?? '') + '"></label>';
  }
  return '<fieldset class="wm-review-criterion"><legend>' + title + '</legend><div class="wm-score-choices">' +
    Array.from({ length: 11 }, (_, score) => '<label><input type="radio" name="' + name + '" value="' + score +
      '" aria-label="' + score + '점" required' + (String(selected) === String(score) ? ' checked' : '') +
      '><span>' + score + '</span></label>').join('') + '</div></fieldset>';
}
function marksFromForm() {
  const fields = byId('evaluation').elements;
  return Object.fromEntries(detail.rubric.flatMap((item, index) => {
    const value = fields.namedItem('mark' + index).value;
    return value === '' ? [] : [[item.label, Number(value)]];
  }));
}
function updateTotal() {
  const marks = Object.values(marksFromForm());
  const total = marks.length ? marks.reduce((sum, score) => sum + score, 0) : '–';
  const maximum = detail.rubric.reduce((sum, item) => sum + Number(item.max), 0);
  byId('scoreTotal').textContent = '합계 ' + total + ' / ' + maximum + '점';
}
function values() {
  return {
    marks: marksFromForm(),
    notes: Object.fromEntries(titles.map(([key]) => [key, byId('note-' + key).value])),
    recommendation: byId('verdict').value || null,
    flag: byId('flag').checked,
  };
}
async function save(done) {
  clearTimeout(timer);
  if (!detail || (!dirty && !done)) return saves;
  const id = current, gen = generation, d = detail, data = values();
  const pending = saves.catch(() => {}).then(async () => {
    if (gen !== generation) return;
    // 임시 저장이 완료 버튼을 추월하지 않도록 같은 지원자의 요청을 순서대로 보낸다.
    const next = await rpc('review_save', {
      ...data,
      app: id,
      version: d.version,
      revision: d.review?.revision || 0,
      stage,
      done: done || false,
    });
    d.review = { ...data, ...next };
    const r = rows.find((x) => x.id === id);
    Object.assign(r, { done: next.done, flag: data.flag, recommendation: data.recommendation });
    if (gen === generation) {
      dirty = JSON.stringify(values()) !== JSON.stringify(data);
      byId('saved').textContent = dirty ? '저장 대기' : next.done ? '평가 완료' : '임시 저장 완료';
    }
  });
  saves = pending;
  return pending;
}
function changed() {
  if (loading) return;
  dirty = true;
  byId('saved').textContent = '저장 대기';
  clearTimeout(timer);
  timer = setTimeout(() =>
    save(false).catch((e) => {
      notice(e.message, true);
      byId('saved').textContent = '저장 실패 · 입력 보존';
    }), 750);
}
function detailsList(obj) {
  return Object.entries(obj).filter(([, v]) => v != null && v !== '').map(([k, v]) =>
    '<dt>' + h(k) + '</dt><dd class="prose">' + h(v) + '</dd>'
  ).join('');
}
async function display(id) {
  const token = ++generation;
  if (!id) {
    current = null;
    detail = null;
    root.innerHTML = '<div class="wm-panel wm-empty"><h2>이 목록에는 심사할 지원자가 없습니다.</h2><a href="' +
      h(byId('deskLink').href) + '">선발 관리로 돌아가기</a></div>';
    return;
  }
  const found = await rpc('review_get', { app: id, stage });
  if (token !== generation) return;
  detail = found;
  current = id;
  dirty = false;
  localStorage.setItem(cursorKey(), id);
  const a = found.answers, r = found.review || {}, entries = filtered(), index = entries.findIndex((x) => x.id === id);
  const attempts = (a.history || []).reduce((total, x) => total + (Number(x.count) || 1), 0);
  const settingsLink = admin ? '<a href="wonder-desk.html?program=' + encodeURIComponent(gid) +
    '&amp;tab=scoring">심사 항목 수정</a>' : '';
  const totalsLink = jointVideo && stage === 'video' ? '<a id="totalsLink" href="wonder-desk.html?program=' + encodeURIComponent(gid) +
    '&amp;tab=video-totals">심사 합계 보기</a>' : '';
  const isVideo = stage === 'video';
  root.innerHTML = '<div class="wm-line"><p class="wm-kicker">' + (index + 1) + ' / ' + entries.length +
    '번째 · 미심사 ' + rows.filter((x) => !x.done).length + '명</p><label class="wm-field"><span id="jumpLabel">지원자 이동</span>' +
    '<select id="jump" aria-labelledby="jumpLabel">' +
    options(entries.map((x) => [x.id, applicantTitle(isVideo ? x : { ...x, submission_order: null })]), id) + '</select></label></div>' +
    '<div class="wm-review wm-gap"><section>' +
    (found.video?.youtube_id && found.video.duration == null
      ? '<p class="hint">YouTube 원본에서 재생 여부, 일부 공개 설정과 영상 길이를 확인해 주세요.</p>' : '') +
    '<div class="wm-player" id="player" aria-live="polite">영상을 불러오는 중입니다.</div><button id="playAgain" class="wm-gap">영상 다시 열기</button><div class="wm-panel"><h2>' +
    h(a.name) + '</h2><p class="hint">WM-' + h(found.number) + ' · 준비 ' + h(preparation(a)) + ' · 국내 지원 ' +
    h(attempts) + '회</p><dl class="wm-data">' +
    detailsList(a.started_year ? applicantDetails(a) : { '지원 동기': a.motive, '반복 탈락 원인': a.difficulty, '개선 목표': a.improve }) +
    '</dl><details><summary>전체 지원 답변</summary><dl class="wm-data">' +
    detailsList({
      '지원 이력': airlineHistory(a).join('\n'),
      '참여 시간대': a.availability,
      '수강 경험': a.returning,
      ...(a.extra || {}),
    }) + '</dl></details>' +
    (found.previous?.length
      ? '<details><summary>제출된 전형별 평가</summary>' + found.previous.map((v) =>
        '<p>' + h(v.stage === 'video' ? '영상' : '대면') + ' · ' + h(label(v.recommendation)) + ' · ' +
        h(
          Object.values(v.marks).reduce((a, b) =>
            a + b, 0),
        ) + '점</p><p>' + h(v.question || '') + '</p>'
      ).join('') + '</details>'
      : '') +
    '</div></section>' +
    '<section class="wm-panel" id="score"><div class="wm-line wm-score-heading"><div><h2>심사표</h2>' +
    (isVideo ? '<p class="hint" id="scoreApplicant">' + h(applicantTitle({ ...found, name: a.name })) + '</p>' : '') + '</div>' +
    '<output id="scoreTotal" aria-live="polite"></output></div>' +
    (settingsLink || totalsLink ? '<p class="wm-score-settings">' + [settingsLink, totalsLink].filter(Boolean).join(' · ') + '</p>' : '') +
    '<form id="evaluation"><div class="wm-review-marks">' +
    found.rubric.map((item, index) => scoreInput(item, index, r.marks?.[item.label])).join('') + '</div>' +
    '<label class="wm-field"><span>추천 의견</span><select id="verdict" required>' +
    options([['', '선택'], ['recommend', '합격 추천'], ['hold', '보류'], ['reject', '불합격 추천']], r.recommendation) +
    '</select></label>' + (totalsLink ? '<p class="hint">모든 항목의 점수를 입력하고 저장하면 보류 의견도 합계에 반영됩니다.</p>' : '') +
    '<label class="choice"><input type="checkbox" id="flag" ' + (r.flag ? 'checked' : '') +
    '>다시 검토할 지원자</label><details class="wm-review-notes"><summary>평가 메모 (선택)</summary>' +
    titles.map(([key, title]) =>
      '<label class="wm-field"><span>' + h(title) + '</span><textarea rows="2" id="note-' + key + '">' +
      h(r.notes?.[key] || '') + '</textarea></label>'
    ).join('') + '</details></form></section></div>' +
    '<div class="wm-bar"><button id="prev">이전 지원자</button><button id="draft">임시 저장</button><button id="next" class="primary">저장 후 다음 지원자</button><button id="undone">다음 미심사 지원자</button><span class="hint" id="saved" role="status">' +
    (r.done ? '평가 완료' : r.revision ? '임시 저장 완료' : '미심사') + '</span></div>';
  const host = byId('player');
  const load = () =>
    player(host, found.video).catch((e) => {
      host.textContent = e.message;
    });
  void load();
  byId('playAgain').onclick = run(load);
  updateTotal();
  byId('evaluation').oninput = (event) => {
    if (event.target.name?.startsWith('mark')) updateTotal();
    changed();
  };
  byId('evaluation').onsubmit = (e) => e.preventDefault();
  if (totalsLink) {
    const link = byId('totalsLink');
    const openTotals = run(async () => {
      if (loading) return;
      await save(false);
      location.assign(link.href);
    });
    link.onclick = (event) => {
      if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
      event.preventDefault();
      return openTotals();
    };
  }
  byId('jump').onchange = run(async () => {
    const target = byId('jump').value;
    byId('jump').value = current;
    await move(target, false);
  });
  byId('draft').onclick = run(async () => {
    await save(false);
    notice('현재 평가를 저장했습니다.');
  });
  byId('prev').onclick = run(() => move(entries[Math.max(0, index - 1)]?.id, false));
  byId('next').onclick = run(async () => {
    if (!byId('evaluation').reportValidity()) return;
    await move(entries[index + 1]?.id || null, true);
  });
  byId('undone').onclick = run(() => {
    const list = entries.slice(index + 1).concat(entries.slice(0, index));
    const next = list.find((x) => !x.done);
    if (next) return move(next.id, false);
    notice('다른 미심사 지원자가 없습니다.');
  });
}
async function move(target, done) {
  if (loading) return;
  loading = true;
  clearTimeout(timer);
  const form = byId('evaluation');
  form?.querySelectorAll('input,textarea,select').forEach((x) => x.disabled = true);
  try {
    if (detail) {
      await saves.catch(() => {});
      await save(done);
    }
    if (!target && done) target = filtered().find((x) => !x.done)?.id;
    await display(target);
    window.scrollTo(0, 0);
    if (done) notice('평가를 저장했습니다.');
  } finally {
    loading = false;
    form?.querySelectorAll('input,textarea,select').forEach((x) => x.disabled = false);
  }
}
async function init() {
  const session = await MONC.requireSession();
  if (!session || !await MONC.requireConsent()) return;
  user = session.user.id;
  const home = await rpc('home'), g = home.desks.find((x) => x.id === gid);
  if (!g) throw Error('배정된 모집 기수가 없습니다.');
  admin = home.admin;
  jointVideo = g.joint_video_review === true;
  const link = byId('deskLink');
  link.href = 'wonder-desk.html?program=' + encodeURIComponent(gid) + '&tab=' + (stage === 'interview' ? 'interview' : 'review');
  byId('round').textContent = g.name;
  byId('stageTitle').textContent = stage === 'interview' ? '대면면접 심사' : '영상면접 심사';
  rows = await rpc('queue', { program: gid, stage });
  let sel = 'all';
  byId('filter').onchange = run(async () => {
    const newValue = byId('filter').value;
    try {
      await move(filtered()[0]?.id, false);
      sel = newValue;
    } catch (e) {
      byId('filter').value = sel;
      throw e;
    }
  });
  const explicit = route.get('app');
  if (explicit && !rows.some((r) => r.id === explicit)) {
    const target = await rpc('review_get', { app: explicit, stage });
    if (target.program !== gid) throw Error('현재 모집에 속한 지원자를 선택해 주세요.');
    rows.push({
      id: target.app, name: target.answers.name, number: target.number,
      submission_order: target.submission_order, done: !!target.review?.done,
    });
    if (stage === 'video') rows.sort((a, b) =>
      (a.submission_order ?? a.number) - (b.submission_order ?? b.number)
    );
  }
  const preferred = explicit || localStorage.getItem(cursorKey());
  await display(rows.find((r) => r.id === preferred)?.id || rows.find((r) => !r.done)?.id || rows[0]?.id);
}
window.addEventListener('beforeunload', (e) => {
  if (dirty) {
    e.preventDefault();
    e.returnValue = '';
  }
});
run(init)();
