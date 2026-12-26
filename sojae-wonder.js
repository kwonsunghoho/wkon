import { h, when } from './wonder-common.js?v=20261204-video-storage';

const shell = document.getElementById('wonderSojae');
const host = document.getElementById('swContent');
const notice = document.getElementById('swNotice');
const footer = document.getElementById('swEditorFooter');
const readUrl = () => Object.fromEntries(new URLSearchParams(location.search));
const modes = { new: '작성 전', draft: '작성 중', done: '완료' };
const types = { praise: '칭찬', critique: '지적' };
const marker = { recommend: '추천 소재', explore: '추가 탐색 필요', class: '수업에서 활용', revise: '보완 필요' };
const summaryFields = { title: '소재 제목', scene: '장면', action: '내가 한 행동', feeling: '당시 감정', reason: '그렇게 한 이유',
  traits: '여기서 발견한 나의 모습', keywords: '키워드', questions: '활용 가능한 면접 질문', follow_up: '더 탐색할 점' };
const analysisFields = { behavior: '반복되는 행동', emotion: '감정과 반응', criterion: '선택의 기준', relationship: '관계 속 역할',
  work: '일할 때의 특징', stress: '스트레스 반응과 회복', values: '변하지 않는 가치관', story: '나만의 이야기',
  unused: '면접에서 새로 꺼낼 소재', keyword: '핵심 키워드', sentence: '나를 설명하는 대표 문장' };
let me, boot, route, data, app, editor, changed = false, savingReview = false, channel, channelApp, refreshTimer, activeLoad = 0;
const el = (id) => document.getElementById(id);
const qno = (number) => 'Q' + String(number).padStart(2, '0');
const opt = (value, label, selected) => `<option value="${h(value)}"${String(value) === String(selected) ? ' selected' : ''}>${h(label)}</option>`;
const text = (value, className = 'sw-copy') => value ? `<p class="${className}">${h(value)}</p>` : '';
const btn = (label, action, value = '', primary = false) => `<button type="button" class="sw-btn${primary ? ' primary' : ''}" data-do="${action}" data-value="${h(value)}">${label}</button>`;
const makeUrl = (args = {}) => {
  const params = new URLSearchParams({ category: 'wonder', ...args });
  if (args.app && args.app === boot.practice && !args.view) {
    params.delete('app');
    params.set('view', 'practice');
  }
  return 'sojae.html?' + params;
};
const nav = (label, args, current = false, primary = false) => `<a class="sw-btn${primary ? ' primary' : ''}" data-sw-nav href="${h(makeUrl(args))}"${current ? ' aria-current="page"' : ''}>${label}</a>`;
const mode = () => route.view || '';
const staff = () => mode() === 'staff';
const base = () => staff() ? { view: 'staff', program: data.program, class: data.class, app } : { app };
const cardsFor = (no) => data.cards.filter((c) => c.wonder_question_no === Number(no));
const questionBy = (no) => data.questions.find((q) => q.no === Number(no));
const progressOf = (no) => data.progress.find((p) => p.no === no)?.state || 'new';
const activeQuestions = () => data.questions.filter((q) => q.active);

function show(message = '', error = false, target = notice) {
  if (!target) return;
  target.textContent = message;
  target.classList.toggle('error', error);
}

async function rpc(action, input = {}) {
  const { data: value, error } = await MONC.sb.rpc('wonder_sojae', { p_action: action, p: input });
  if (!error) return value;
  const missing = ['PGRST202','PGRST205','42883'].includes(error.code);
  const message = missing ? '원더몬크 소재 발굴을 준비 중입니다.' : /^[가-힣0-9]/.test(error.message || '')
    ? error.message : error.code === '23505' ? '이미 다른 자리에 배정된 선생님입니다.' : '처리하지 못했어요. 잠시 뒤 다시 시도해 주세요.';
  throw Object.assign(Error(message), { code: error.code });
}

async function invoke(modeName, input = {}) {
  const { data: response, error } = await MONC.sb.functions.invoke('wonder-sojae-coach', { body: { app, mode: modeName, ...input } });
  if (error) {
    const body = await error.context?.json?.().catch(() => null);
    throw Error(body?.error || 'AI 응답을 받지 못했어요. 입력한 경험은 저장되어 있어요.');
  }
  if (!response?.result) throw Error('AI 응답이 비어 있어요. 다시 시도해 주세요.');
  return response.result;
}

function key(application, question) { return `monc:wonder:sojae:${me}:${application}:${question}`; }
function draftFor(application, question) {
  try { return JSON.parse(sessionStorage.getItem(key(application, question))); } catch (_) { return null; }
}
function keep(ed) {
  try {
    const draftKey = key(ed.app, ed.no);
    if (!ed.dirty) sessionStorage.removeItem(draftKey);
    else sessionStorage.setItem(draftKey, JSON.stringify({ id: ed.id, updated_at: ed.updated_at,
      raw: ed.raw, title: ed.title, kind: ed.kind, at: Date.now() }));
  } catch (_) { /* 서버 저장 전에는 화면에 입력을 계속 보존한다. */ }
}

async function saveEditor(ed = editor, manual = false) {
  if (!ed) return;
  clearTimeout(ed.timer);
  if (ed.saving) await ed.saving;
  if (!ed.dirty) {
    if (manual && !ed.updated_at) throw Error('경험을 짧게라도 적어 주세요.');
    return;
  }
  if (!ed.raw.trim()) throw Error('경험을 짧게라도 적어 주세요.');
  const patch = { raw: ed.raw, title: ed.title, kind: ed.kind };
  const status = ed === editor ? el('swSaveStatus') : null;
  show('저장 중…', false, status);
  const request = rpc('save', { app: ed.app, card: ed.id, question: ed.no, updated_at: ed.updated_at, ...patch });
  ed.saving = request;
  try {
    const saved = await request;
    ed.updated_at = saved.updated_at;
    ed.dirty = Object.entries(patch).some(([keyName, value]) => ed[keyName] !== value);
    if (ed === editor) {
      const index = data.cards.findIndex((c) => c.id === saved.id);
      if (index >= 0) data.cards[index] = { ...data.cards[index], ...saved };
      else data.cards.push(saved);
      if (el('swCardCount')) el('swCardCount').textContent = countText(questionBy(ed.no), cardsFor(ed.no));
      show(ed.dirty ? '저장 대기 중…' : '저장 완료', false, status);
      if (el('swRetry')) el('swRetry').hidden = true;
      if (el('swRecover')) el('swRecover').hidden = true;
    }
    keep(ed);
  } catch (error) {
    if (ed === editor) {
      show(error.code === '40001' ? '다른 화면에 저장된 기록이 있어요. 이 입력을 새 경험으로 저장할 수 있어요.'
        : '저장 실패. 입력한 글은 이 화면에 보관했어요.', true, status);
      if (el('swRetry')) el('swRetry').hidden = false;
      if (el('swRecover')) el('swRecover').hidden = error.code !== '40001';
    }
    throw error;
  } finally { ed.saving = null; }
  if (manual && ed.dirty) await saveEditor(ed, true);
}

function countText(q, cards) {
  if (q.no === 12) {
    const praise = cards.filter((c) => c.wonder_kind === 'praise').length;
    return `칭찬 ${praise}/${q.recommended} · 지적 ${cards.length - praise}/${q.critique} · ${q.required ? '필수' : '권장'}`;
  }
  return `경험 ${cards.length}/${q.recommended}개 · ${q.required ? '필수' : '권장'}`;
}

function links() {
  if (!app) return '';
  const args = base();
  const current = route.tab || (staff() ? 'archive' : 'questions');
  return '<nav class="sw-actions" aria-label="원더몬크 기록">' +
    (staff() ? nav('반별 학생', { view: 'staff', program: data.program, class: data.class }) : nav('전체 질문', args, current === 'questions' && !route.question)) +
    (staff() ? nav('문항별 기록', { ...args, tab: 'records' }, current === 'records') : '') +
    nav(staff() ? '학생 소재' : '내 소재', { ...args, tab: 'archive' }, current === 'archive') +
    nav('캐릭터 분석', { ...args, tab: 'analysis' }, current === 'analysis') +
    (!staff() && boot.admin && app !== boot.practice ? nav('학생으로 테스트', { view: 'practice' }) : '') +
    (!staff() && boot.staff.length ? nav('담당 반 아카이브', { view: 'staff' }) : '') + '</nav>';
}

function progressMarkup() {
  const label = `${data.completed}/30문항 완료 · ${Math.round(data.completed / 30 * 100)}%`;
  return `<div class="sw-progress"><span>${label}</span><progress max="30" value="${data.completed}" aria-label="${label}"></progress></div>`;
}

function rows() {
  const questions = activeQuestions();
  const pending = questions.find((q) => progressOf(q.no) !== 'done');
  const drafts = questions.map((q) => ({ q, draft: draftFor(app, q.no) })).filter((row) => row.draft?.raw?.trim())
    .sort((a, b) => b.draft.at - a.draft.at);
  const latestCard = data.cards.filter((card) => questionBy(card.wonder_question_no)?.active && progressOf(card.wonder_question_no) !== 'done')
    .sort((a, b) => b.updated_at.localeCompare(a.updated_at))[0];
  const resume = drafts[0] ? { question: drafts[0].q.no, card: drafts[0].draft.id }
    : latestCard ? { question: latestCard.wonder_question_no, card: latestCard.id } : null;
  return `<div class="sw-stack">
    <header class="sw-stack"><h2>${h(data.curriculum.title)}</h2>${text(data.curriculum.intro)}</header>
    <details class="sw-card"><summary>작성 안내</summary>${text(data.curriculum.writing)}</details>
    ${progressMarkup()}<div class="sw-actions">
      ${resume ? nav('이어서 작성하기', { app, ...resume }, false, true) : pending ? nav('시작하기', { app, question: pending.no }, false, true) : ''}
      ${data.completed === 30 ? nav('나의 캐릭터 분석하기', { app, tab: 'analysis' }, false, true) : ''}
      ${btn('전체 질문 보기', 'viewQuestions')}
    </div><div id="swQuestions" class="sw-stack" tabindex="-1">
    ${data.areas.map((area, index) => {
      const section = questions.filter((q) => q.area === index + 1);
      return `<section class="sw-card sw-area"><h3>${h(area.title)} <small>${section.filter((q) => progressOf(q.no) === 'done').length}/${section.length}</small></h3>
        <ul class="sw-list">${section.map((q) => `<li><a class="sw-row" data-sw-nav href="${h(makeUrl({ app, question: q.no }))}">
          <span class="sw-id">${qno(q.no)}</span><span>${h(q.content)}</span><small class="${progressOf(q.no)}">${modes[progressOf(q.no)]}</small>
        </a></li>`).join('')}</ul></section>`;
    }).join('')}</div></div>`;
}

function openEditor(q) {
  const cards = cardsFor(q.no), local = draftFor(app, q.no);
  const mostRecent = cards.slice().sort((a, b) => b.updated_at.localeCompare(a.updated_at))[0];
  const initial = route.card || local?.id || mostRecent?.id || crypto.randomUUID();
  const saved = cards.find((c) => c.id === initial);
  const draft = local?.id === initial ? local : null;
  editor = { app, no: q.no, id: initial, updated_at: draft ? draft.updated_at : saved?.updated_at || null,
    raw: draft?.raw ?? saved?.wonder_raw ?? '', title: draft?.title ?? saved?.title ?? '',
    kind: draft?.kind ?? saved?.wonder_kind ?? (q.no === 12 ? 'praise' : null), dirty: Boolean(draft) };
  const canEdit = q.active || Boolean(saved);
  const previous = activeQuestions()[activeQuestions().findIndex((item) => item.no === q.no) - 1];
  if (canEdit) {
    footer.hidden = false;
    footer.innerHTML = `<p id="swSaveStatus" class="sw-status" role="status">${draft ? '이 탭에 보관했던 입력을 불러왔어요.' : saved ? '저장 완료' : ''}</p>
      <div class="sw-actions">${q.active ? btn('경험 추가', 'add') : ''}${btn('AI와 더 찾아보기', 'openCoach')}${btn('임시 저장', 'save')}${q.active ? btn('저장하고 다음으로', 'complete', '', true) : ''}</div>
      <div class="sw-actions"><button type="button" class="sw-btn" id="swRetry" data-do="save" hidden>다시 저장</button>
        <button type="button" class="sw-btn" id="swRecover" data-do="recover" hidden>이 글을 새 경험으로 저장</button></div>`;
  }
  return `<div class="sw-editor">
    <header class="sw-question"><p class="sw-muted">${h(data.areas[q.area - 1].title)} · ${qno(q.no)}</p><h2>${h(q.content)}</h2></header>
    <div class="sw-stack sw-guide">${text(q.guidance)}${text(q.example)}</div>
    <p class="sw-muted" id="swCardCount">${countText(q, cards)}</p>
    ${cards.length ? `<div class="sw-actions" aria-label="이 문항의 경험">${cards.map((card, index) => nav(`경험 ${index + 1}${card.wonder_kind ? ' · ' + types[card.wonder_kind] : ''}`, { app, question: q.no, card: card.id }, initial === card.id)).join('')}</div>` : ''}
    ${q.no === 12 ? `<label>들은 말의 종류<select id="swKind"${canEdit ? '' : ' disabled'}>${Object.entries(types).map(([id, label]) => opt(id, label, editor.kind)).join('')}</select></label>` : ''}
    <label>작성 원문<textarea id="swRaw" rows="4" maxlength="12000"${canEdit ? '' : ' readonly'}>${h(editor.raw)}</textarea></label>
    <section class="sw-card" id="swCoachBox" hidden aria-label="원더몬크 AI 코치">
      <h3>AI 소재 발굴 코치</h3><div class="sw-stack" id="swTurns"></div>
      <label>코치에게 답하기<textarea id="swMessage" rows="2" maxlength="2000"></textarea></label>
      <div class="sw-actions">${btn('보내기', 'send', '', true)}${btn('소재 정리 받기', 'summarize')}${btn('대화 접기', 'closeCoach')}</div>
      <p id="swCoachStatus" class="sw-status" role="status"></p>
    </section>
    <div id="swSummary">${saved ? summaryEditor(saved) : ''}</div>
    <div class="sw-actions">${previous ? nav('이전 질문', { app, question: previous.no }) : ''}${nav('질문 목록', { app })}</div>
  </div>`;
}

function summaryEditor(card) {
  if (!card.wonder_summary) return '';
  return `<form class="sw-card" data-form="summary" data-card="${h(card.id)}">
    <h3>소재 확인 및 저장</h3>${card.summary_current ? '' : '<p class="sw-muted">원문이 바뀌었어요. 다시 정리하거나 내용을 직접 고칠 수 있어요.</p>'}
    ${Object.entries(summaryFields).map(([name, label]) => `<label>${label}<textarea name="${name}" rows="${name === 'title' ? 1 : 2}"
      maxlength="${name === 'title' ? 160 : 3000}">${h(card.wonder_summary[name] || (name === 'title' ? card.title : ''))}</textarea></label>`).join('')}
    <div class="sw-actions"><button class="sw-btn primary">정리 저장</button>${btn('다시 정리하기', 'summarize')}</div>
  </form>`;
}

function turnMarkup(turns) {
  return turns.map(({ student_text, coach_text }) =>
    (student_text ? `<div class="sw-turn mine"><b>내 이야기</b>${text(student_text)}</div>` : '') +
    `<div class="sw-turn"><b>코치</b>${text(coach_text)}</div>`).join('');
}

function cardMarkup(card) {
  const q = questionBy(card.wonder_question_no);
  const mine = card.flags?.find((tag) => tag.mine)?.flags || [];
  const all = [...new Set(card.flags?.flatMap((tag) => tag.flags) || [])];
  const open = route.card === card.id;
  return `<details class="sw-card sw-record" id="swRecord-${h(card.id)}"${open ? ' open' : ''}>
    <summary>${h(card.title)} <span class="sw-tag">${qno(card.wonder_question_no)}${card.wonder_kind ? ' · ' + types[card.wonder_kind] : ''}${card.wonder_favorite ? ' · 즐겨찾기' : ''}</span></summary>
    ${text(q?.content, 'sw-muted sw-copy')}${all.length ? `<p class="sw-tag">${h(all.map((tag) => marker[tag]).join(' · '))}</p>` : ''}
    <h4>작성 원문</h4>${text(card.wonder_raw)}
    <details data-turn-card="${h(card.id)}"><summary>AI와 나눈 대화</summary><div class="sw-stack"></div></details>
    ${card.wonder_summary ? `<details><summary>소재 정리</summary><div class="sw-stack">${Object.entries(summaryFields)
      .filter(([name]) => card.wonder_summary[name]).map(([name,label]) => `<div><b>${label}</b>${text(card.wonder_summary[name])}</div>`).join('')}</div></details>` : ''}
    ${card.uses?.length ? `<details><summary>면접 답변 사용 이력 (${card.uses.length})</summary><ul class="sw-list">${card.uses.map((use) => `<li>${h(use.question || `${use.day}일차 질문`)}</li>`).join('')}</ul></details>` : ''}
    ${staff() ? data.can_feedback ? `<form data-form="flags" data-card="${h(card.id)}"><div class="sw-controls">${Object.entries(marker).map(([tag,label]) =>
      `<label class="sw-flag"><input type="checkbox" name="flags" value="${tag}"${mine.includes(tag) ? ' checked' : ''}> ${label}</label>`).join('')}</div>
      <button class="sw-btn">표시 저장</button></form>` : '' : `<div class="sw-actions">
      ${nav('수정·추가 탐색', { app, question: card.wonder_question_no, card: card.id })}${btn(card.wonder_favorite ? '즐겨찾기 해제' : '즐겨찾기', 'favorite', card.id)}${btn('삭제', 'archiveCard', card.id)}
    </div>`}
  </details>`;
}

function similar(cards) {
  const tokens = (card) => new Set((card.wonder_raw || '').toLowerCase().match(/[\p{L}\p{N}]{2,}/gu) || []);
  const readings = cards.map((card) => [card, tokens(card)]);
  for (const [index, [card, words]] of readings.entries()) {
    const pair = readings.slice(index + 1).find(([, compare]) => {
      const overlap = [...words].filter((word) => compare.has(word)).length;
      return overlap >= 3 && overlap / (words.size + compare.size - overlap) >= 0.52;
    });
    if (pair) return `<details class="sw-card"><summary>비슷한 소재 비교</summary><div class="sw-compare">${[card, pair[0]].map((entry) =>
      `<div><b>${h(entry.title)}</b>${text(entry.wonder_raw)}</div>`).join('')}</div></details>`;
  }
  return '';
}

function archive() {
  return `<div class="sw-stack"><h2>${staff() ? h(data.student) + ' 학생의 아카이브' : '내 소재'}</h2>${progressMarkup()}
    ${route.source ? `<div class="sw-actions"><span class="sw-tag">${qno(Number(route.source))} 소재</span>${nav('모든 소재 보기', { ...base(), tab: 'archive' })}</div>` : ''}
    <div class="sw-controls"><label>소재 검색<input id="swSearch" type="search"></label><label>영역<select id="swArea">
      ${opt('', '전체 영역')}${data.areas.map((a, i) => opt(i + 1, a.title)).join('')}</select></label>
      <label class="sw-flag"><input type="checkbox" id="swFavorites"> 즐겨찾기만</label></div>
    <div id="swMaterials" class="sw-stack"></div><section class="sw-stack"><h3>선생님 피드백</h3>${feedbackMarkup()}</section></div>`;
}

function renderMaterials() {
  const target = el('swMaterials');
  if (!target) return;
  const search = el('swSearch').value.trim().toLowerCase(), area = el('swArea').value;
  const cards = data.cards.filter((card) => (!area || questionBy(card.wonder_question_no)?.area === Number(area)) &&
    (!route.source || card.wonder_question_no === Number(route.source)) &&
    (!el('swFavorites').checked || card.wonder_favorite) &&
    (!search || [card.title, card.wonder_raw, card.wonder_summary?.keywords, questionBy(card.wonder_question_no)?.content]
      .some((value) => String(value || '').toLowerCase().includes(search))));
  target.innerHTML = cards.length ? (staff() ? '' : similar(cards)) + cards.map(cardMarkup).join('') : '<p class="sw-muted">표시할 소재가 없어요.</p>';
  target.querySelectorAll('[data-turn-card]').forEach((details) => {
    details.ontoggle = async () => {
      if (!details.open || details.dataset.loaded) return;
      const targetBox = details.lastElementChild;
      try {
        const turns = await rpc('turns', { app, card: details.dataset.turnCard });
        targetBox.innerHTML = turns.length ? turnMarkup(turns) : '<p class="sw-muted">아직 나눈 대화가 없어요.</p>';
        details.dataset.loaded = 'true';
      } catch (error) { targetBox.textContent = error.message; }
    };
  });
}

function feedbackMarkup() {
  const mine = data.feedback.find((entry) => entry.mine);
  return (data.feedback.length ? data.feedback.map((entry) => `<article class="sw-card"><h4>${h(entry.teacher_name)}</h4>
    ${text(entry.body)}${entry.internal_note ? `<div><b>내부 메모</b>${text(entry.internal_note)}</div>` : ''}</article>`).join('') : '<p class="sw-muted">아직 받은 피드백이 없어요.</p>') +
    (staff() && data.can_feedback ? `<form class="sw-card" data-form="feedback" data-revision="${h(mine?.updated_at)}">
      <label>학생에게 보여줄 피드백<textarea rows="5" maxlength="8000" name="body">${h(mine?.body)}</textarea></label>
      <label>내부 메모<textarea rows="4" maxlength="8000" name="internal_note">${h(mine?.internal_note)}</textarea></label>
      <label class="sw-flag"><input type="checkbox" name="checked"${mine?.checked ? ' checked' : ''}> 검토 완료</label>
      <button class="sw-btn primary">내 피드백 저장</button></form>` : '');
}

function staffRecords() {
  return `<div class="sw-stack"><h2>${h(data.student)} 학생의 문항별 기록</h2>${progressMarkup()}
    ${data.areas.map((area, i) => {
      const questions = data.questions.filter((q) => q.area === i + 1);
      return `<section class="sw-card sw-area"><h3>${h(area.title)} <small>${questions.filter((q) => progressOf(q.no) === 'done').length}/${questions.length}</small></h3>
      <ul class="sw-list">${questions.map((q) => `<li><a class="sw-row" data-sw-nav href="${h(makeUrl({ ...base(), tab: 'archive', source: q.no }))}">
      <span class="sw-id">${qno(q.no)}</span><span>${h(q.content)}</span><small>${modes[progressOf(q.no)]} · ${cardsFor(q.no).length}개</small></a></li>`).join('')}</ul></section>`;
    }).join('')}</div>`;
}

function analysisMarkup() {
  const report = data.analysis;
  const canRun = !staff() && data.completed === 30;
  return `<div class="sw-report"><h2>${staff() ? h(data.student) + ' 학생의 ' : '나의 '}캐릭터 분석</h2>${progressMarkup()}
    ${canRun ? `<div class="sw-actions">${btn(report ? '다시 분석하기' : '나의 캐릭터 분석하기', 'analyze', report ? 'again' : '', true)}</div>` : ''}
    ${!report ? `<p class="sw-muted">${data.completed === 30 ? '아직 생성된 분석이 없어요.' : '30문항 모두 완료하면 분석을 시작할 수 있어요.'}</p>`
      : (report.current ? '' : '<p class="sw-muted">분석 이후 경험이 바뀌었어요. 이전 분석을 표시하고 있어요.</p>') + Object.entries(analysisFields).map(([kind,label]) => {
        const items = report.items.map((item,index) => ({ ...item, no: index + 1 })).filter((item) => item.kind === kind);
        if (!items.length) return '';
        return `<section class="sw-stack"><h3>${label}</h3>${items.map((item) => {
          const choice = report.choices.find((it) => it.item_no === item.no);
          const recs = report.recommendations.filter((it) => it.item_no === item.no);
          const selected = choice?.representative ? '내 대표 캐릭터' : ({ fit: '나와 잘 맞아요', different: '조금 달라요', explore: '다시 탐색하기' })[choice?.decision];
          return `<article class="sw-card">${text(item.text)}${selected ? text(selected, 'sw-tag') : ''}
            ${recs.length ? text('선생님 추천 · ' + recs.map((r) => r.teacher).join(', '), 'sw-tag') : ''}
            <div class="sw-actions">${item.evidence.map((ref) => {
              const card = data.cards.find((c) => c.id === ref.card);
              return card ? nav(`${qno(ref.question)} · ${h(card.title)}`, { ...base(), ...(staff() ? { tab: 'archive' } : { question: ref.question }), card: ref.card }) : '';
            }).join('')}</div>
            ${staff() ? data.can_feedback && kind === 'sentence' ? `<div class="sw-actions">${btn('대표 문장으로 추천', 'characterRecommend', item.no)}</div>` : '' :
              `<div class="sw-actions">${btn('나와 잘 맞아요', 'characterChoice', `${item.no}:fit`)}${btn('조금 달라요', 'characterChoice', `${item.no}:different`)}
              ${btn('다시 탐색하기', 'characterChoice', `${item.no}:explore`)}${kind === 'sentence' ? btn('대표 캐릭터로 선택', 'characterChoice', `${item.no}:representative`) : ''}</div>`}
          </article>`;
        }).join('')}</section>`;
      }).join('')}
    </div>`;
}

async function deskMarkup() {
  const practice = boot.admin ? '<div class="sw-actions"><a class="sw-btn" href="sojae.html?category=wonder&amp;view=practice">학생으로 테스트</a></div>' : '';
  if (!boot.staff.length) return practice + '<p class="sw-card">배정된 원더몬크 반이 없습니다.</p>';
  const program = boot.staff.find((item) => item.id === route.program)?.id || boot.staff[0].id;
  let roster = await rpc('roster', { program, class: route.class || null });
  const group = roster.classes.find((item) => item.id === route.class)?.id || roster.classes[0]?.id;
  if (group && group !== route.class) roster = await rpc('roster', { program, class: group });
  return `<div class="sw-stack"><h2>원더몬크 소재 아카이브</h2>${practice}<div class="sw-controls">
    <label>기수<select id="swProgram">${boot.staff.map((item) => opt(item.id, item.name, program)).join('')}</select></label>
    ${group ? `<label>수업반<select id="swClass" data-program="${h(program)}">${roster.classes.map((item) => opt(item.id, item.name, group)).join('')}</select></label>` : ''}
    </div>${group ? '' : '<p class="sw-muted">등록된 수업반이 없습니다.</p>'}
    ${boot.admin && group ? `<section class="sw-card"><h3>담당 선생님 배정</h3>
      <form class="sw-stack" data-form="teacher" data-program="${h(program)}" data-class="${h(group)}">
        <label>선생님 자리<select name="slot">${[1,2,3].map((number) => opt(number,
          number + ' · ' + (roster.teachers.find((teacher) => teacher.slot === number)?.name || '미배정'))).join('')}</select></label>
        <div class="sw-controls"><label>회원 이름 또는 이메일<input name="query" type="search" minlength="2" maxlength="100"></label>
          ${btn('회원 찾기', 'findTeacher')}</div><label>검색 결과<select name="member"><option value="">회원을 먼저 찾아 주세요</option></select></label>
        <div class="sw-actions"><button class="sw-btn primary">선생님 배정</button>${btn('선택한 자리 해제', 'removeTeacher')}</div>
      </form></section>` : ''}
    ${roster.students.length ? `<ul class="sw-stack sw-list">${roster.students.map((person) => `<li class="sw-card">
      ${nav(h(person.name), { view: 'staff', program, class: group, app: person.id, tab: 'archive' })}
      <p>${person.completed}/30문항 · 소재 ${person.card_count}개 · 선생님 확인 ${person.reviews}/3</p>
      <p class="sw-muted">${Object.entries(person.areas).map(([area, n]) => `${area}영역 ${n}개`).join(' · ')}</p>
      <p class="sw-muted">${person.analyzed ? '분석 완료' : '분석 전'}${person.recent ? ' · 최근 기록 ' + h(when(person.recent)) : ''}</p>
    </li>`).join('')}</ul>` : '<p class="sw-muted">이 반에 등록된 학생이 없습니다.</p>'}</div>`;
}

async function questionsMarkup() {
  const pack = await rpc('questions');
  const q = pack.questions.find((item) => item.no === Number(route.question));
  if (!pack.questions.length) return '<p class="sw-card">등록된 원더몬크 교재가 없습니다.</p>';
  if (!q) return `<div class="sw-stack"><h2>원더몬크 문항 관리</h2><ul class="sw-list">${pack.questions.map((question) =>
    `<li><a class="sw-row" data-sw-nav href="${h(makeUrl({ view: 'questions', question: question.no }))}"><span class="sw-id">${qno(question.no)}</span>
      <span>${h(question.content)}</span><small>${question.active ? '활성' : '숨김'}</small></a></li>`).join('')}</ul></div>`;
  return `<form class="sw-stack" data-form="question" data-no="${q.no}" data-revision="${q.revision}">
    <h2>${qno(q.no)} 문항 수정</h2>
    <div class="sw-controls"><label>영역<select name="area">${pack.areas.map((area, i) => opt(i + 1, area.title, q.area)).join('')}</select></label>
    <label>노출 순서<input type="number" name="position" min="1" max="999" value="${q.position}" required></label></div>
    <label>질문 원문<textarea name="content" rows="3" required>\n${h(q.content)}</textarea></label>
    <label>보충 안내<textarea name="guidance" rows="3">\n${h(q.guidance)}</textarea></label>
    <label>예시<textarea name="example" rows="3">\n${h(q.example)}</textarea></label>
    <div class="sw-controls"><label>${q.no === 12 ? '칭찬 권장 수' : '권장 경험 수'}<input type="number" name="recommended" min="1" max="30" value="${q.recommended}" required></label>
    ${q.no === 12 ? `<label>지적 권장 수<input type="number" name="critique" min="1" max="30" value="${q.critique}" required></label>` : ''}</div>
    <div class="sw-actions"><label class="sw-flag"><input type="checkbox" name="required"${q.required ? ' checked' : ''}> 경험 수 필수</label>
    <label class="sw-flag"><input type="checkbox" name="active"${q.active ? ' checked' : ''}> 활성</label></div>
    <div class="sw-actions"><button class="sw-btn primary">문항 저장</button>${nav('문항 목록', { view: 'questions' })}</div></form>`;
}

function renderWorkspace() {
  const q = !staff() && route.question ? questionBy(route.question) : null;
  editor = null;
  footer.hidden = true;
  footer.replaceChildren();
  const hint = app === boot.practice && !staff() ? '<p class="sw-tag">관리자 테스트반 · 내 계정에만 저장돼요.</p>' : '';
  host.innerHTML = `<div class="sw-stack">${hint}${links()}${q ? openEditor(q) : route.tab === 'analysis' ? analysisMarkup()
    : staff() && route.tab === 'records' ? staffRecords() : staff() || route.tab === 'archive' ? archive() : rows()}</div>`;
  if (el('swRaw')) el('swRaw').value = editor.raw;
  renderMaterials();
  if (route.tab === 'archive' && route.card) el('swRecord-' + route.card)?.scrollIntoView({ block: 'nearest' });
}

function watch(application) {
  if (channelApp === application) return;
  if (channel) void MONC.sb.removeChannel?.(channel);
  channelApp = application;
  channel = null;
  if (!application || !MONC.sb.channel) return;
  const refreshLater = () => {
    clearTimeout(refreshTimer);
    refreshTimer = setTimeout(() => { if (app === application) void refreshWorkspace(true); }, 300);
  };
  const filter = { schema: 'public', table: 'wonder_sojae_updates', filter: `app_id=eq.${application}` };
  channel = MONC.sb.channel('wonder-sojae:' + application)
    .on('postgres_changes', { ...filter, event: 'INSERT' }, refreshLater)
    .on('postgres_changes', { ...filter, event: 'UPDATE' }, refreshLater)
    .subscribe((status) => { if (status === 'SUBSCRIBED') refreshLater(); });
}

async function refreshWorkspace(quiet = false) {
  if (!app || (quiet && (editor || changed || savingReview))) return;
  const current = app, locationKey = location.search;
  try {
    const update = await rpc('read', { app: current, staff: staff() });
    if (current !== app || locationKey !== location.search || (quiet && (editor || changed || savingReview))) return;
    if (quiet && JSON.stringify(update) === JSON.stringify(data)) return;
    const scroll = shell.scrollTop;
    const filters = quiet ? { search: el('swSearch')?.value, area: el('swArea')?.value, favorites: el('swFavorites')?.checked,
      opened: [...host.querySelectorAll('.sw-record[open]')].map((detail) => detail.id) } : null;
    data = update;
    renderWorkspace();
    if (filters?.search != null && el('swSearch')) {
      el('swSearch').value = filters.search;
      el('swArea').value = filters.area;
      el('swFavorites').checked = filters.favorites;
      renderMaterials();
      filters.opened.forEach((id) => { if (el(id)) el(id).open = true; });
    }
    shell.scrollTop = scroll;
  } catch (error) {
    if (!quiet) throw error;
    if (error.code === '42501') {
      host.replaceChildren();
      data = null;
      show(error.message, true);
      watch(null);
    }
  }
}

async function renderRoute() {
  const load = ++activeLoad;
  route = readUrl();
  // 학생용 테스트에는 관리 메뉴를 넣지 않는다.
  if (boot.admin && (staff() || mode() === 'questions') && !document.querySelector('script[data-admin-section]')) {
    const menu = document.createElement('script');
    menu.dataset.adminSection = 'wonder';
    menu.src = 'admin-ui.js?v=20261217-guide';
    document.head.append(menu);
  }
  data = null;
  app = null;
  editor = null;
  footer.hidden = true;
  footer.replaceChildren();
  changed = false;
  savingReview = false;
  host.replaceChildren();
  show('불러오는 중…');
  try {
    if (mode() === 'questions') {
      const markup = await questionsMarkup();
      if (load === activeLoad) host.innerHTML = markup;
    } else if (staff() && !route.app) {
      const markup = await deskMarkup();
      if (load === activeLoad) host.innerHTML = markup;
    } else {
      const own = boot.mine.find((entry) => entry.id === route.app);
      let requested = staff() ? route.app : route.app ? own?.id : boot.mine.length === 1 ? boot.mine[0].id : null;
      if (mode() === 'practice' && !boot.admin) throw Error('관리자만 테스트반을 이용할 수 있어요.');
      const defaultPractice = !mode() && !route.app && !boot.mine.length;
      if (boot.admin && (mode() === 'practice' || defaultPractice)) {
        // 주소에 있는 타인의 ID로 테스트를 시작하지 않고 서버가 확인한 본인 기록만 사용한다.
        if (!boot.practice) {
          const result = await MONC.sb.rpc('wonder_admin_practice');
          if (load !== activeLoad) return;
          if (result.error || !result.data) throw Error('관리자 테스트반을 열지 못했어요. 다시 시도해 주세요.');
          boot.practice = result.data;
        }
        requested = !route.app || route.app === boot.practice ? boot.practice : null;
      }
      if (requested) {
        const loaded = await rpc('read', { app: requested, staff: staff() });
        if (load !== activeLoad) return;
        if (loaded.curriculum && loaded.areas?.length) {
          app = requested;
          data = loaded;
          renderWorkspace();
        } else host.innerHTML = '<p class="sw-card">원더몬크 교재를 준비하고 있어요.</p>';
      } else {
        host.innerHTML = '<div class="sw-stack"><h2>원더몬크</h2>' + (route.app ? '<p class="sw-card">이 수강 기록을 열 수 없어요.</p>' :
          boot.mine.length ? `<div class="sw-actions">${boot.mine.map((entry) => nav(h(entry.name), { app: entry.id })).join('')}</div>`
            : '<p class="sw-card">원더몬크 수강 등록을 마치면 소재 발굴을 시작할 수 있어요.</p>') +
          (boot.admin ? nav('학생으로 테스트', { view: 'practice' }) : '') +
          (boot.staff.length ? nav('선생님용 학생 아카이브', { view: 'staff' }) : '') + '</div>';
      }
    }
    if (load !== activeLoad) return;
    watch(app);
    show();
  } catch (error) {
    if (load === activeLoad) { watch(null); show(error.message, true); }
  }
}

async function go(args, { flush = true, keepScroll = false } = {}) {
  if (flush && editor?.dirty) await saveEditor(editor, true);
  const url = typeof args === 'string' ? args : makeUrl(args);
  history.pushState(null, '', url);
  await renderRoute();
  if (!keepScroll) shell.scrollTop = 0;
}

async function requestCoach(ed, message) {
  const target = el('swCoachStatus');
  if (!ed.coachRequest || ed.coachRequest.message !== message) ed.coachRequest = { request: crypto.randomUUID(), message };
  show('코치 답변을 기다리는 중…', false, target);
  try {
    await invoke('coach', { card: ed.id, ...ed.coachRequest });
    const turns = await rpc('turns', { app: ed.app, card: ed.id });
    if (editor !== ed) return;
    ed.coachRequest = null;
    el('swTurns').innerHTML = turnMarkup(turns);
    if (el('swMessage').value.trim() === message) el('swMessage').value = '';
    show('', false, target);
  } catch (error) { show(error.message, true, target); }
}

const actions = {
  viewQuestions() {
    el('swQuestions')?.scrollIntoView({ block: 'start' });
    el('swQuestions')?.focus({ preventScroll: true });
  },
  save: () => saveEditor(editor, true),
  async add() {
    if (editor.dirty) await saveEditor(editor, true);
    if (!editor.updated_at) { el('swRaw').focus(); return; }
    await go({ app, question: editor.no, card: crypto.randomUUID() });
    el('swRaw')?.focus();
  },
  async recover() {
    editor.id = crypto.randomUUID();
    editor.updated_at = null;
    editor.dirty = true;
    history.replaceState(null, '', makeUrl({ app, question: editor.no, card: editor.id }));
    keep(editor);
    await saveEditor(editor, true);
  },
  async complete() {
    const q = editor.no, current = app;
    if (editor.dirty) await saveEditor(editor, true);
    if (!cardsFor(q).length) throw Error('경험을 한 개 이상 적어 주세요.');
    await rpc('complete', { app: current, question: q });
    const nextData = await rpc('read', { app: current });
    if (current !== app || editor?.no !== q) return;
    data = nextData;
    const questions = activeQuestions(), pos = questions.findIndex((item) => item.no === q);
    const next = [...questions.slice(pos + 1), ...questions.slice(0, pos)].find((item) => progressOf(item.no) !== 'done');
    await go(next ? { app, question: next.no } : data.completed === 30 ? { app, tab: 'analysis' } : { app }, { flush: false });
  },
  async openCoach() {
    const ed = editor;
    await saveEditor(ed, true);
    if (editor !== ed) return;
    el('swCoachBox').hidden = false;
    el('swCoachBox').scrollIntoView({ block: 'nearest' });
    const turns = await rpc('turns', { app: ed.app, card: ed.id });
    if (editor !== ed) return;
    el('swTurns').innerHTML = turnMarkup(turns);
    if (!turns.length) await requestCoach(ed, '');
  },
  async send() {
    const ed = editor, message = el('swMessage').value.trim();
    if (!message) return el('swMessage').focus();
    await saveEditor(ed, true);
    if (editor === ed) await requestCoach(ed, message);
  },
  closeCoach() { el('swCoachBox').hidden = true; },
  async summarize() {
    const ed = editor;
    await saveEditor(ed, true);
    if (editor !== ed) return;
    show('소재 정리 중…');
    const saved = await invoke('summary', { card: ed.id, request: crypto.randomUUID() });
    if (editor !== ed) return;
    ed.updated_at = saved.updated_at;
    el('swSummary').innerHTML = summaryEditor(saved);
    el('swSummary').scrollIntoView({ block: 'nearest' });
    show('정리 초안을 확인하고 필요하면 고쳐 주세요.');
  },
  async favorite(card) {
    const entry = data.cards.find((c) => c.id === card);
    await rpc('favorite', { app, card, favorite: !entry.wonder_favorite });
    await refreshWorkspace(true);
  },
  async archiveCard(card) {
    if (!confirm('이 소재를 내 소재 목록에서 삭제할까요?')) return;
    const entry = data.cards.find((c) => c.id === card);
    await rpc('archive', { app, card, updated_at: entry.updated_at });
    await refreshWorkspace(true);
    show('소재를 목록에서 삭제했어요.');
  },
  async analyze(value) {
    const current = location.search;
    show('30문항의 경험과 근거를 읽는 중이에요. 잠시 기다려 주세요.');
    await invoke('analysis', { request: crypto.randomUUID(), regenerate: value === 'again' });
    if (current === location.search) { await refreshWorkspace(); show('캐릭터 분석을 저장했어요.'); }
  },
  async characterChoice(value) {
    const [item, decision] = value.split(':');
    const { id, items } = data.analysis;
    await rpc('character_choice', { app, report: id, item: Number(item), decision });
    const ref = decision === 'explore' && items[Number(item) - 1]?.evidence.find((e) => data.cards.some((c) => c.id === e.card));
    if (ref) await go({ app, question: ref.question, card: ref.card });
    else await refreshWorkspace();
    show('내 선택을 저장했어요.');
  },
  async characterRecommend(item) {
    await rpc('character_recommend', { app, report: data.analysis.id, item: Number(item) });
    await refreshWorkspace();
    show('선생님 추천을 저장했어요.');
  },
  async findTeacher(_, button) {
    const form = button.closest('form');
    const query = form.elements.query.value.trim();
    if (query.length < 2) throw Error('이름 두 글자 이상 또는 이메일 전체를 입력해 주세요.');
    const members = await rpc('find_member', { program: form.dataset.program, query });
    form.elements.member.innerHTML = members.length ? opt('', '회원을 선택해 주세요') + members.map((person) =>
      opt(person.id, [person.name, person.email].filter(Boolean).join(' · '))).join('') : opt('', '검색 결과 없음');
  },
  async removeTeacher(_, button) {
    if (!confirm('선택한 자리의 담당 선생님을 해제할까요?')) return;
    const form = button.closest('form');
    await rpc('assign_teacher', { program: form.dataset.program, class: form.dataset.class, slot: Number(form.elements.slot.value), member: null });
    await go({ view: 'staff', program: form.dataset.program, class: form.dataset.class });
    show('선생님 배정을 해제했어요.');
  },
};

async function submit(form) {
  const input = new FormData(form), fields = Object.fromEntries(input);
  const button = form.querySelector('button:not([type="button"])');
  if (button.disabled) return;
  button.disabled = true;
  savingReview = true;
  try {
    const type = form.dataset.form;
    if (type === 'feedback') {
      await rpc('feedback', { app, ...fields, checked: input.has('checked'), updated_at: form.dataset.revision || null });
      changed = false;
      await refreshWorkspace();
      show('내 피드백을 저장했어요.');
    } else if (type === 'flags') {
      await rpc('flags', { app, card: form.dataset.card, flags: input.getAll('flags') });
      changed = false;
      await refreshWorkspace();
      show('소재 표시를 저장했어요.');
    } else if (type === 'summary') {
      const ed = editor;
      await saveEditor(ed, true);
      const result = await rpc('summary', { app: ed.app, card: ed.id, summary: fields, updated_at: ed.updated_at });
      if (ed === editor) {
        ed.updated_at = result.updated_at;
        ed.title = result.title;
        show('경험과 정리 내용을 같은 소재에 저장했어요.');
      }
    } else if (type === 'question') {
      const saved = await rpc('edit_question', { ...fields, no: Number(form.dataset.no), revision: Number(form.dataset.revision),
        critique: Number(fields.critique || 0), active: input.has('active'), required: input.has('required') });
      form.dataset.revision = saved.revision;
      show('문항 변경을 저장했어요.');
    } else if (type === 'teacher') {
      if (!fields.member) throw Error('배정할 회원을 선택해 주세요.');
      await rpc('assign_teacher', { program: form.dataset.program, class: form.dataset.class, slot: Number(fields.slot), member: fields.member });
      await go({ view: 'staff', program: form.dataset.program, class: form.dataset.class });
      show('선생님을 배정했어요.');
    }
  } catch (error) { show(error.message, true); }
  finally { button.disabled = false; savingReview = false; }
}

function bindEvents() {
  shell.parentElement.addEventListener('click', async (event) => {
    const link = event.target.closest('[data-sw-nav]');
    if (link && event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey) {
      event.preventDefault();
      try { await go(link.href); } catch (error) { show(error.message, true); }
      return;
    }
    const button = event.target.closest('button[data-do]'), action = actions[button?.dataset.do];
    if (!button || button.disabled || !action) return;
    button.disabled = true;
    show();
    try { await action(button.dataset.value, button); }
    catch (error) {
      const target = footer.contains(button) && !button.matches('[data-do="openCoach"]') ? el('swSaveStatus')
        : button.closest('#swCoachBox') ? el('swCoachStatus') : notice;
      if (button.dataset.do !== 'save' || !target?.classList.contains('error')) show(error.message, true, target);
    }
    finally { button.disabled = false; }
  });
  host.addEventListener('input', ({ target }) => {
    if (target.closest('[data-form="feedback"], [data-form="flags"]')) changed = true;
    if (['swArea','swSearch','swFavorites'].includes(target.id)) renderMaterials();
    if (!editor || !['swRaw','swKind'].includes(target.id)) return;
    const ed = editor;
    if (target.id === 'swRaw') ed.raw = target.value;
    else ed.kind = target.value;
    ed.dirty = true;
    keep(ed);
    clearTimeout(ed.timer);
    show('저장 대기 중…', false, el('swSaveStatus'));
    ed.timer = setTimeout(() => { void saveEditor(ed).catch(() => {}); }, 620);
  });
  host.addEventListener('change', ({ target }) => {
    const args = target.id === 'swProgram' ? { view: 'staff', program: target.value }
      : target.id === 'swClass' ? { view: 'staff', program: target.dataset.program, class: target.value } : null;
    if (args) void go(args).catch((error) => show(error.message, true));
  });
  host.addEventListener('submit', (event) => {
    if (!event.target.dataset.form) return;
    event.preventDefault();
    void submit(event.target);
  });
  window.addEventListener('popstate', () => { if (readUrl().category === 'wonder') void renderRoute(); });
  window.addEventListener('online', () => { if (editor?.dirty) void saveEditor().catch(() => {}); });
  window.addEventListener('pageshow', () => { void refreshWorkspace(true); });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden && editor?.dirty && editor.raw.trim()) void saveEditor().catch(() => {});
    else if (!document.hidden) void refreshWorkspace(true);
  });
  window.addEventListener('beforeunload', (event) => {
    if (!editor?.dirty || !editor.raw.trim()) return;
    event.preventDefault();
    event.returnValue = '';
  });
}

export async function init() {
  shell.hidden = false;
  document.body.classList.remove('booting');
  const back = document.querySelector('.appbar .back');
  back.href = 'sojae.html';
  back.setAttribute('aria-label', '소재 발굴 카테고리로 돌아가기');
  const session = await MONC.requireSession();
  if (!session || !await MONC.requireConsent() || !await MONC.requireVerified()) return;
  me = session.user.id;
  try { boot = await rpc('boot'); } catch (error) { show(error.message, true); return; }
  bindEvents();
  await renderRoute();
}
