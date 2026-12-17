'use strict';
window.createStudyRoomFeed = function ({roomId, esc, fmt, answerTitle, attachment}) {
  let host, items = [], authors = [], tasks = [], more = false, loaded = false, pending = false, failure = '';
  let kind = 'all', task = '', author = '', generation = 0;

  function card(item) {
    const post = item.kind === 'post';
    const title = post ? item.title : answerTitle(item);
    const label = post ? (item.pinned ? '고정 공지' : '게시판 글') : '과제 제출물';
    return `<article class="feed-card">
      <div class="feed-byline"><b>${esc(item.author)}</b><span class="feed-kind">${label}</span>
        <time datetime="${esc(item.created_at)}">${esc(fmt(item.created_at))}</time></div>
      ${title ? `<h3>${esc(title)}</h3>` : ''}
      ${item.body ? `<p class="board-body">${esc(item.body)}</p>` : ''}
      ${item.files.map(file => attachment(file, post ? 'board-read' : 'read')).join('')}
      <button type="button" class="feed-discuss" data-cmd="feed-detail" data-kind="${item.kind}" data-id="${esc(item.id)}"
        ${post ? '' : `data-task="${esc(item.task_id)}"`}>${post ? '댓글' : '피드백'} ${Number(item.replies)}개 <span aria-hidden="true">›</span></button>
    </article>`;
  }

  function syncControls() {
    for (const chip of host.querySelectorAll('[data-feed-kind]')) chip.setAttribute('aria-pressed', String(chip.dataset.feedKind === kind));
    const taskSelect = host.querySelector('#feed-task');
    taskSelect.disabled = kind === 'post';
    taskSelect.innerHTML = '<option value="">모든 과제</option>' + tasks.map(t =>
      `<option value="${esc(t.id)}">${esc(t.name)}${t.archived ? ' · 삭제됨' : ''}</option>`).join('');
    taskSelect.value = task;
    const select = host.querySelector('#feed-author');
    select.innerHTML = '<option value="">모든 작성자</option>' + authors.map(a => `<option value="${esc(a.id)}">${esc(a.name)}</option>`).join('');
    select.value = author;
    host.querySelector('[data-feed-refresh]').disabled = pending;
    const action = host.querySelector('[data-feed-next]');
    action.hidden = !failure && !more;
    action.disabled = pending;
    action.textContent = failure ? '다시 불러오기' : '이전 글 더 보기';
    host.querySelector('[role=alert]').textContent = failure;
    host.querySelector('[data-feed-status]').textContent = pending ? '글을 불러오는 중입니다.' :
      failure || items.length ? '' : (kind !== 'all' || task || author) ? '선택한 조건에 맞는 글이 없습니다.' : '아직 올라온 글이 없습니다.';
  }

  async function load(append = false) {
    const request = ++generation;
    const last = append ? items.at(-1) : null;
    const filters = {kind, task:task || null, author:author || null};
    if (last) Object.assign(filters, {before_time:last.created_at, before_id:last.id, before_kind:last.kind});
    if (!append) {
      items = []; more = loaded = false;
      host.querySelector('.feed-list').replaceChildren();
    }
    pending = true; failure = ''; syncControls();
    try {
      const {data, error} = await MONC.sb.rpc('study_room_feed', {p_room:roomId, p_data:filters});
      if (request !== generation) return;
      if (error) throw error;
      // 이전 글을 읽는 동안 공지가 바뀌면 새 순서로 다시 받아 중복과 누락을 막는다.
      const shownPin = items[0]?.pinned ? items[0].id : null;
      if (last && 'pinned_id' in data && data.pinned_id !== shownPin) return load();
      if (data.authors) authors = data.authors;
      if (data.tasks) tasks = data.tasks;
      items.push(...data.items);
      more = data.more; loaded = true;
      host.querySelector('.feed-list').insertAdjacentHTML('beforeend', data.items.map(card).join(''));
    } catch (error) {
      if (request !== generation) return;
      failure = error.code === '42501' ? '이 스터디의 글을 볼 권한이 없습니다.' : '글을 불러오지 못했습니다. 다시 시도해 주세요.';
      if (error.code === '42501') {
        items = []; authors = []; tasks = []; more = loaded = false;
        host.querySelector('.feed-list').replaceChildren();
      }
    } finally {
      if (request === generation) {pending = false; syncControls();}
    }
  }

  function invalidate(resetFilters = false) {
    generation++;
    items = []; loaded = pending = more = false; failure = '';
    if (resetFilters) {kind = 'all'; author = task = ''; authors = []; tasks = [];}
  }

  return {
    invalidate,
    filters: () => ({kind, task, author}),
    restoreFilters(saved) {
      if (!saved || (saved.kind === kind && saved.task === task && saved.author === author)) return;
      invalidate();
      ({kind, task, author} = saved);
    },
    updateReplies(id, count) {
      const item = items.find(entry => entry.id === id);
      if (!item) return;
      item.replies = count;
      if (host?.isConnected) {
        const control = host.querySelector(`[data-cmd="feed-detail"][data-id="${CSS.escape(id)}"]`);
        if (control) control.firstChild.textContent = `${item.kind === 'post' ? '댓글' : '피드백'} ${count}개 `;
      }
    },
    lock() {invalidate(true); host = null;},
    mount(element, room, writeButton = '') {
      host = element;
      const types = room.role === 'observer' ? [['all','전체'],['answer','과제 제출물']] :
        [['all','전체'],['post','게시판 글'],['answer','과제 제출물']];
      host.innerHTML = `<div class="feed-toolbar"><div class="feed-types" role="group" aria-label="글 종류">
        ${types.map(([value,label]) => `<button type="button" data-feed-kind="${value}">${label}</button>`).join('')}</div>
        <button type="button" data-feed-refresh aria-label="전체 글 새로고침" title="새로고침">↻</button></div>
        <div class="feed-filters"><select id="feed-author" aria-label="작성자 필터"></select>
        <select id="feed-task" aria-label="과제 필터"></select>
        ${writeButton}</div>
        <div class="feed-list">${items.map(card).join('')}</div>
        <p role="status" data-feed-status></p><p role="alert"></p><button type="button" data-feed-next hidden></button>`;
      host.addEventListener('click', event => {
        const button = event.target.closest('button');
        if (!button) return;
        if (button.hasAttribute('data-feed-kind')) {
          kind = button.dataset.feedKind;
          if (kind !== 'answer') task = '';
          load();
        } else if (button.hasAttribute('data-feed-next')) load(items.length > 0);
        else if (button.hasAttribute('data-feed-refresh')) load();
      });
      host.addEventListener('change', event => {
        if (event.target.id === 'feed-author') author = event.target.value;
        else if (event.target.id === 'feed-task') {
          task = event.target.value;
          if (task) kind = 'answer';
        } else return;
        load();
      });
      if (!loaded && !pending) load();
      else syncControls();
    },
  };
};
