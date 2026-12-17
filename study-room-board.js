'use strict';
window.createStudyRoomBoard = function createStudyRoomBoard({roomId, esc, fmt, session, onChange, onFeedPost, onReplies, onOpen, onBack, showDialog}) {
  const dialog = document.getElementById('board-editor');
  const form = dialog.querySelector('form');
  const confirmDialog = document.getElementById('board-confirm');
  const icon = (path) => `<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${path}"/></svg>`;
  const pinIcon = icon('M15 4l5 5-2 2-2-1-3 3v3l-2 2-5-5 2-2h3l3-3-1-2zM9 16l-5 5');
  const writeIcon = icon('M12 20h8M5 16l-1 4 4-1L20 7l-3-3zM14 7l3 3');
  const fileIcon = icon('M9 12l6-6a3 3 0 0 1 4 4l-9 9a5 5 0 0 1-7-7l9-9m3 7-6 6a1.5 1.5 0 0 1-2-2l6-6');
  const chevron = icon('M9 18l6-6-6-6');
  const playIcon = icon('M9 5l11 7-11 7z');
  const commentIcon = icon('M20 11.5a7.5 7.5 0 0 1-7.5 7.5 8 8 0 0 1-3.2-.7L5 20l.9-4A7.5 7.5 0 1 1 20 11.5Z');
  const likeIcon = icon('M20.8 8.4c0 4.3-8.8 9.1-8.8 9.1s-8.8-4.8-8.8-9.1A4.4 4.4 0 0 1 12 7.5a4.4 4.4 0 0 1 8.8.9z');
  const refreshIcon = icon('M20 7v5h-5M4 17v-5h5m10.8 1a8 8 0 0 1-13.5 4.7M4.2 11a8 8 0 0 1 13.5-4.7L20 9');
  const optionsIcon = '<svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor" aria-hidden="true"><circle cx="5" cy="12" r="1.5"/><circle cx="12" cy="12" r="1.5"/><circle cx="19" cy="12" r="1.5"/></svg>';
  const clock = new Intl.DateTimeFormat('ko-KR',{timeZone:'Asia/Seoul',hour:'numeric',minute:'2-digit',hour12:true});

  let host, room, posts, more, thread, editor, pending, busy, generation = 0;
  let message = '', error = '';
  const drafts = new Map();
  const media = new Map();
  const writable = (state = room) => ['open','closed'].includes(state.status) && ['owner','member'].includes(state.role);
  const currentPost = (id) => thread?.post && thread.post.id === id ? thread.post : posts?.find(post => post.id === id);
  const postTitle = (post) => post.title || post.preview_title || post.body?.trim().split('\n')[0]?.trim().slice(0,100) || post.files[0]?.name.slice(0,100) || '제목 없는 글';
  const playable = (mime) => /^(audio|video)\//.test(mime);
  const uuid = () => crypto.randomUUID();
  const button = (cmd, label, attributes = '') => `<button type="button" data-board="${cmd}" ${attributes}>${label}</button>`;
  const idAttr = (id) => `data-id="${esc(id)}"`;
  const paged = (last) => last ? {before_time:last.created_at,before_id:last.id} : {};

  async function rpc(action, data = {}) {
    const result = await MONC.sb.rpc('study_room_board',{p_room:roomId,p_action:action,p_data:data});
    if (result.error) throw result.error;
    return result.data;
  }

  async function fileRequest(body) {
    const result = await MONC.sb.functions.invoke('study-room-file',{body});
    if (result.data?.ok) return result.data;
    const detail = await result.error?.context?.json?.().catch(() => null);
    throw {code:result.error?.context?.status === 413 ? 'size' : detail?.code || 'board_file'};
  }

  function errorText(failure) {
    if (['PGRST202','42883'].includes(failure.code)) return '게시판을 준비 중입니다. 잠시 뒤 다시 열어 주세요.';
    if (failure.code === '42501' || failure.code === 'permission') return '현재 승인된 팀원만 이용할 수 있습니다.';
    if (failure.code === 'format') return '지원하지 않는 파일입니다. 사진, 영상, 녹음 또는 문서를 선택해 주세요.';
    if (failure.code === 'size') return '파일은 3개까지, 합계 40MB 이내로 첨부할 수 있습니다.';
    if (failure.code === 'changed') return '다른 화면에서 글을 변경했습니다. 이 창을 닫고 게시판을 새로고침해 주세요.';
    if (failure.code === 'download_forbidden') return '영상과 녹음은 스터디룸에서 재생할 수 있습니다.';
    if (failure.code === 'board_file' || failure.code === 'upload') return '첨부를 열거나 저장하지 못했습니다. 다시 시도해 주세요.';
    if (/board_missing/.test(failure.message || '')) return '이 글이나 댓글을 찾을 수 없습니다. 게시판을 새로고침해 주세요.';
    return failure.userMessage || '처리하지 못했습니다. 연결을 확인하고 다시 시도해 주세요.';
  }

  function author(item) {
    const stamp = new Date(item.created_at);
    const day = date => date.toLocaleDateString('en-CA',{timeZone:'Asia/Seoul'});
    const shown = day(stamp) === day(new Date()) ? clock.format(stamp) : fmt(stamp);
    return `<div class="board-author"><b>${esc(item.author)}</b>
      <time datetime="${esc(item.created_at)}">${esc(shown)}</time>${item.edited ? '<span>수정됨</span>' : ''}</div>`;
  }

  function attachment(file) {
    return `<div class="board-attachment" data-board-media="${esc(file.id)}">
      ${button('file',`<span class="board-file-icon">${playable(file.mime) ? playIcon : fileIcon}</span><span class="board-file-name">${esc(file.name)}</span>${chevron}`,`${idAttr(file.id)} title="첨부 열기"`)}
      <div class="board-preview"></div></div>`;
  }

  function comments(post) {
    if (!thread?.commentsOpen || thread.id !== post.id) return '';
    const state = thread;
    const items = state.items?.map(item => `<li>${author(item)}<p class="board-body">${esc(item.body)}</p>
      ${writable() && item.mine ? `<div class="board-links">${button('edit-comment','수정',idAttr(item.id))}${button('delete-comment','삭제',idAttr(item.id))}</div>` : ''}</li>`).join('');
    return `<section class="board-comments" aria-label="댓글" id="board-comments-${esc(post.id)}">
      ${state.error ? `<p role="alert">${esc(state.error)}</p>${button('retry-comments','댓글 다시 불러오기',idAttr(post.id))}` : ''}
      ${state.items ? `${state.more ? button('older-comments','이전 댓글 보기') : ''}${items ? `<ul>${items}</ul>` : '<p class="muted">아직 댓글이 없습니다.</p>'}` : state.error ? '' : '<p role="status">댓글을 불러오는 중입니다.</p>'}
      ${writable() && state.items ? `<form id="board-comment-form">${state.edit ? '<label for="board-comment">댓글 수정</label>' : ''}
        <textarea id="board-comment" name="body" enterkeyhint="enter" data-limit="1000" rows="2" required aria-label="${state.edit ? '댓글 수정' : '댓글 쓰기'}" placeholder="댓글 쓰기">${esc(drafts.get(state.edit || post.id)?.text || '')}</textarea>
        <div class="board-links">${state.edit ? button('cancel-comment-edit','취소') : ''}<button aria-label="${state.edit ? '댓글 저장' : '댓글 등록'}">${state.edit ? '저장' : '등록'}</button></div><p role="alert"></p></form>` : ''}</section>`;
  }

  function postDetail(post) {
    const expanded = thread.commentsOpen;
    const options = [
      writable() && post.mine ? button('edit','글 수정',idAttr(post.id)) + button('delete','글 삭제',idAttr(post.id)) : '',
      writable() && room.role === 'owner' ? button('pin',post.pinned ? '고정 해제' : '상단 고정',idAttr(post.id)) : '',
    ].join('');
    const likes = `${likeIcon}<span>좋아요 ${post.like_count || 0}개</span>`;
    return `<article class="board-post" data-board-post="${esc(post.id)}">
      <h2 id="board-open-title" tabindex="-1">${esc(postTitle(post))}</h2>
      <div class="board-post-head">${author(post)}${options ? `<details class="board-post-menu"><summary aria-label="글 옵션">${optionsIcon}</summary><div>${options}</div></details>` : ''}</div>
      ${post.body ? `<p class="board-body">${esc(post.body)}</p>` : ''}
      ${post.files.length ? `<div class="board-files">${post.files.map(attachment).join('')}</div>` : ''}
      <div class="board-reactions">${writable() ? button('like',likes,`${idAttr(post.id)} aria-pressed="${!!post.liked}"`) : post.like_count ? `<span>${likes}</span>` : ''}
      ${button('comments',`${commentIcon}<span>댓글 ${post.comment_count}개</span>`,`${idAttr(post.id)} aria-expanded="${expanded}"${expanded ? ` aria-controls="board-comments-${esc(post.id)}"` : ''}`)}</div>
      ${comments(post)}</article>`;
  }

  function postRow(post) {
    const marker=post.pinned?`<span class="board-index-pin">${pinIcon}고정 공지</span>`:'';
    const metadata=[post.author,fmt(post.created_at),post.files.length?`첨부 ${post.files.length}개`:'',`댓글 ${post.comment_count}개`].filter(Boolean);
    const label=`<span class="board-index-copy"><span class="board-index-title">${marker}<strong>${esc(postTitle(post))}</strong></span>
      <span class="board-index-meta">${esc(metadata.join(' · '))}</span></span>${chevron}`;
    return `<li>${button('open',label,`${idAttr(post.id)} class="board-index-row"`)}</li>`;
  }

  function render() {
    if (!host?.isConnected) return;
    const focus = document.activeElement;
    const focusKey = host.contains(focus) && focus.dataset.board ? [focus.dataset.board,focus.dataset.id] : null;
    const canRead = room.role !== 'observer';
    const empty = posts?.length === 0;
    const feedback=`<p class="board-feedback" role="status">${esc(message)}</p><p class="board-feedback" role="alert">${esc(error)}</p>`;
    if(thread){
      host.innerHTML=`<div class="board-detail-back">${button('back',thread.fromFeed?'‹ 전체 글로':'목록으로')}</div>${feedback}
        ${thread.post?postDetail(thread.post):error?button('retry-post','글 다시 불러오기'):'<p class="board-state" role="status">게시글을 불러오는 중입니다.</p>'}`;
    }else host.innerHTML = `<div class="board-heading"><h2>게시글</h2><div class="board-links">
      ${canRead && posts ? button('refresh',refreshIcon,'aria-label="새로고침" title="게시글 새로고침"') : ''}
      ${writable() && posts ? button('write',writeIcon + ' 글쓰기','class="primary"') : ''}</div></div>
      ${!canRead ? '<p class="board-state">팀원으로 승인되면 게시판을 이용할 수 있습니다.</p>' : ''}
      ${canRead && room.status === 'ended' ? '<p class="board-state">활동이 끝난 스터디입니다. 지난 게시글과 댓글을 볼 수 있습니다.</p>' : ''}
      ${feedback}
      ${canRead && !posts ? (error ? button('refresh','다시 불러오기') : '<p class="board-state" role="status">게시판을 불러오는 중입니다.</p>') : ''}
      ${empty ? '<div class="board-empty"><h3>아직 올라온 글이 없습니다.</h3><p>연습 영상이나 팀원에게 묻고 싶은 질문을 올려보세요.</p></div>' : ''}
      ${posts?.length?`<ul class="board-index">${posts.map(postRow).join('')}</ul>`:''}${more ? button('more','게시글 더 보기','class="board-more"') : ''}`;
    for (const slot of host.querySelectorAll('[data-board-media]')) {
      const preview = media.get(slot.dataset.boardMedia);
      if (preview) slot.querySelector('.board-preview').append(preview);
    }
    if (focusKey) focusButton(...focusKey);
  }

  function focusButton(cmd, id) {
    const controls = host?.querySelectorAll(`[data-board="${cmd}"]`) || [];
    const control = Array.from(controls).find(control => !id || control.dataset.id === id);
    const menu = control?.closest('.board-post-menu');
    if (menu) menu.open = true;
    control?.focus({preventScroll:true});
  }

  async function list(append = false) {
    const last = append ? posts.filter(post => !post.pinned).at(-1) : null;
    const snapshot = generation;
    const result = await rpc('list',{...paged(last),outline:true});
    if (snapshot !== generation) return;
    if (!append) {
      posts = result.posts;
      media.clear();
    } else {
      posts = [...new Map([...posts,...result.posts].map(post => [post.id,post])).values()];
    }
    more = result.more;
    render();
  }

  async function loadPost(state) {
    const result=await rpc('post',{id:state.id});
    if(thread!==state)return;
    if(!result.posts.length)throw {message:'study:board_missing'};
    state.post=result.posts[0];
    render();
  }

  async function openPost(id, fromFeed = false) {
    closePost();
    const state = thread = {id, fromFeed, commentsOpen:true};
    render();focusButton('back');
    try {
      await loadPost(state);
      if (thread !== state) return;
      await loadComments();
      if (thread === state && host?.isConnected) host.querySelector('#board-open-title')?.focus();
    } catch (failure) {
      if (thread === state) {error = errorText(failure);render();}
    }
  }

  function closePost() {
    for (const preview of media.values()) preview.querySelector('video,audio')?.pause();
    media.clear();thread=null;
  }

  async function loadComments(older = false) {
    const state = thread;
    if (!state?.post) return;
    const last = older ? state.items[0] : null;
    try {
      const result = await rpc('comments',{post:state.id,...paged(last)});
      if (thread !== state) return;
      state.items = older ? [...new Map([...result.comments,...state.items].map(item => [item.id,item])).values()] : result.comments;
      state.more = result.more;
      state.error = '';
      const row=posts?.find(post=>post.id===state.id);
      if(row)row.comment_count=result.total;
      state.post.comment_count=result.total;
      onReplies(state.id,result.total);
    } catch (failure) {
      if (thread !== state) return;
      state.error = errorText(failure);
    }
    render();
  }

  function showEditor(post, fromFeed = false) {
    editor = {fromFeed,id:post?.id || uuid(),change:uuid(),post,removed:new Set()};
    form.reset();
    form.elements.title.value = post ? postTitle(post) : '';
    form.elements.body.value = post?.body || '';
    form.querySelector('[data-board-title]').textContent = post ? '글 수정' : '팀 게시판 글쓰기';
    form.querySelector('[data-board-save]').textContent = post ? '변경 저장' : '글 올리기';
    renderExistingFiles();
    form.elements.files.onchange();
    form.querySelector('[role=alert]').textContent = '';
    form.querySelector('[role=status]').textContent = '';
    showDialog(dialog);
  }

  function renderExistingFiles() {
    const list = form.querySelector('[data-board-existing]');
    const files = editor.post?.files || [];
    list.hidden = files.length === 0;
    list.innerHTML = files.map(file => {
      const removed = editor.removed.has(file.id);
      const action = removed ? '복구' : '제거';
      return `<li><span${removed ? ' class="file-removed"' : ''}>${esc(file.name)}</span><button type="button" data-existing-file="${esc(file.id)}" aria-label="${esc(file.name)} ${action}">${action}</button></li>`;
    }).join('');
  }

  async function savePost(editing, title, content, files, retained) {
    if (!editing.post && !files.length) return rpc('create-post',{id:editing.id,title,body:content});
    const data = new FormData();
    data.set('action',editing.post ? 'board-edit' : 'board-create');
    data.set('room',roomId);
    data.set('id',editing.id);
    data.set('title',title);
    data.set('body',content);
    if (editing.post) {
      data.set('change',editing.change);
      if (editing.post.revision) data.set('revision',editing.post.revision);
      retained.forEach(file => data.append('keep',file.id));
    }
    files.forEach(file => data.append('files',file));
    return fileRequest(data);
  }

  async function openFile(control) {
    const id = control.dataset.id;
    const file = thread?.post?.files.find(file => file.id === id);
    if (!file) return;
    const snapshot = generation;
    const args = {action:'board-read',room:roomId,id};
    const tag = file.mime.startsWith('video/') ? 'video' : file.mime.startsWith('audio/') ? 'audio' : file.mime.startsWith('image/') ? 'img' : '';
    const preview = tag ? await fileRequest(args) : null;
    if (snapshot !== generation || !control.isConnected) return;

    const shown = document.createElement('div');
    if (tag) {
      const element = document.createElement(tag);
      if (tag === 'img') {element.alt = file.name;element.loading = 'lazy';}
      else {
        element.controls = true;element.preload = 'none';element.setAttribute('controlslist','nodownload');
        element.addEventListener('contextmenu',event => event.preventDefault());
      }
      element.src = preview.url;
      shown.append(element);
    }
    if (!playable(file.mime)) {
      const download = document.createElement('button');
      download.type = 'button';
      download.textContent = '파일 다운로드';
      download.dataset.board = 'download';
      download.dataset.id = id;
      shown.append(download);
    }
    media.set(id,shown);
    control.closest('[data-board-media]').querySelector('.board-preview').replaceChildren(shown);
  }

  function confirmDelete(kind, id) {
    pending = {kind,id,post:thread?.id};
    confirmDialog.querySelector('p').textContent = kind === 'post' ? '이 글을 삭제하면 첨부와 댓글도 함께 삭제됩니다.' : '이 댓글을 삭제할까요?';
    confirmDialog.querySelector('[role=alert]').textContent = '';
    showDialog(confirmDialog);
  }

  async function run(action, report = null) {
    if (busy) return;
    busy = true;
    const snapshot = generation;
    error = '';
    message = '';
    if (report) report.textContent = '';
    try {await action();}
    catch (failure) {
      if (snapshot !== generation) return;
      if (report?.isConnected) report.textContent = errorText(failure);
      else {error = errorText(failure);render();}
    } finally {
      if (snapshot === generation) busy = false;
    }
  }

  function click(event) {
    const menu = event.target.closest('.board-post-menu');
    for (const other of host.querySelectorAll('.board-post-menu[open]')) if (other !== menu) other.open = false;
    const control = event.target.closest('[data-board]');
    if (!control) return;
    const {board:cmd,id} = control.dataset;
    const post = currentPost(id);
    run(async () => {
      if (cmd === 'open' && post) {
        onOpen(id);
      }
      if (cmd === 'retry-post' && thread) {
        await loadPost(thread);
        await loadComments();
        host?.querySelector('#board-open-title')?.focus();
      }
      if (cmd === 'back') onBack();
      if (cmd === 'write' || cmd === 'edit') showEditor(post);
      if (cmd === 'delete' || cmd === 'delete-comment') confirmDelete(cmd === 'delete' ? 'post' : 'comment',id);
      if (cmd === 'refresh') await list();
      if (cmd === 'more') await list(true);
      if (cmd === 'pin' && post) {
        await rpc('pin',{id,pinned:!post.pinned});
        onChange();
        post.pinned=!post.pinned;
        message = post.pinned ? '전체 글과 팀 게시판 맨 위에 공지를 고정했습니다.' : '상단 고정을 해제했습니다.';
        await list();
        focusButton('pin',id);
      }
      if (cmd === 'file') await openFile(control);
      if (cmd === 'like' && post) {
        const result = await rpc('set-like',{id,liked:!post.liked});
        post.liked = result.liked;post.like_count = result.like_count;
        control.setAttribute('aria-pressed',String(post.liked));
        control.querySelector('span').textContent = `좋아요 ${post.like_count}개`;
      }
      if (cmd === 'download') {
        const {url} = await fileRequest({action:'board-read',room:roomId,id,download:true});
        const link = document.createElement('a');link.href = url;link.click();
      }
      if (cmd === 'comments') {
        thread.commentsOpen=!thread.commentsOpen;
        render();
        if (thread.commentsOpen&&!thread.items) await loadComments();
      }
      if (cmd === 'retry-comments' || cmd === 'older-comments') await loadComments(cmd === 'older-comments');
      if (cmd === 'edit-comment' || cmd === 'cancel-comment-edit') {
        const row = cmd === 'edit-comment' ? thread.items.find(item => item.id === id) : null;
        if (!row && thread.edit) drafts.delete(thread.edit);
        thread.edit = row?.id;
        if (row && !drafts.has(row.id)) drafts.set(row.id,{text:row.body});
        render();
        host.querySelector('#board-comment')?.focus();
      }
    });
  }

  function submitComment(event) {
    if (event.target.id !== 'board-comment-form') return;
    event.preventDefault();
    const textarea = event.target.elements.body;
    const body = textarea.value.trim();
    if (!body) {textarea.focus();return;}
    const state = thread;
    const button = event.submitter || event.target.querySelector('button:not([type=button])');
    const report = event.target.querySelector('[role=alert]');
    if (busy) {report.textContent='이전 작업이 끝나면 다시 눌러 주세요.';return;}
    const edit = state.edit;
    const key = edit || state.id;
    const draft = drafts.get(key) || {text:textarea.value};
    if (draft.submitted !== body) draft.request = uuid();
    draft.submitted = body;
    drafts.set(key,draft);
    run(async () => {
      button.disabled = true;
      textarea.readOnly = true;
      try {
        const id = edit || draft.request;
        await rpc(edit ? 'edit-comment' : 'create-comment',{id,post:state.id,body}).catch(error=>{
          StudyRoomFiles.reportFailure('comment',key,[],error);
          throw error;
        });
        window.reportOperation?.('comment',key,'ok');
        if (drafts.get(key) === draft) drafts.delete(key);
        if (thread !== state || !host?.isConnected) {onChange();return;}
        const existing = state.items.find(item => item.id === id);
        if (existing) {
          existing.body = body;
          existing.edited = !!edit;
        } else {
          const author = room.members.find(member=>member.mine)?.name || '나';
          state.items.push({id,author,mine:true,body,created_at:new Date().toISOString()});
          state.post.comment_count++;
          onReplies(state.id,state.post.comment_count);
          const row = posts?.find(post => post.id === state.id);
          if (row) row.comment_count = state.post.comment_count;
        }
        state.edit = null;
        message = '댓글을 저장했습니다.';
        render();
        host?.querySelector('#board-comment')?.focus({preventScroll:true});
      } finally {button.disabled = false;textarea.readOnly = false;}
    },report);
  }

  form.elements.files.onchange = () => {
    const files = Array.from(form.elements.files.files);
    const note = form.querySelector('[data-board-selected]');
    note.textContent = files.length > 1 ? files.map(file => file.name).join(' · ') : '';
    form.querySelector('[data-board-clear]').hidden = files.length === 0;
    form.querySelector('[role=alert]').textContent = '';
  };
  form.querySelector('[data-board-clear]').onclick = () => {
    form.elements.files.value = '';
    form.elements.files.onchange();
  };
  form.querySelector('[data-board-existing]').onclick = event => {
    const control = event.target.closest('[data-existing-file]');
    if (!control || !editor || busy) return;
    const id = control.dataset.existingFile;
    if (editor.removed.has(id)) editor.removed.delete(id);
    else editor.removed.add(id);
    renderExistingFiles();
    form.querySelector(`[data-existing-file="${CSS.escape(id)}"]`)?.focus();
  };
  form.onsubmit = event => {
    event.preventDefault();
    const title = form.elements.title.value.trim();
    const content = form.elements.body.value.trim();
    const files = Array.from(form.elements.files.files);
    const save = form.querySelector('[data-board-save]');
    const progress = form.querySelector('[role=status]');
    const editing = editor;
    const retained = editing.post?.files.filter(file => !editing.removed.has(file.id)) || [];
    run(async () => {
      if (!title) {form.elements.title.focus();throw {userMessage:'제목을 입력해 주세요.'};}
      if (!content && !(files.length || retained.length)) {
        form.elements.body.focus();
        throw {userMessage:'내용을 쓰거나 파일을 첨부해 주세요.'};
      }
      if (files.length + retained.length > 3) throw {userMessage:'파일은 기존 첨부를 포함해 3개까지 올릴 수 있습니다.'};
      const fields = [...form.querySelectorAll('input,textarea,[data-board-clear],[data-existing-file]'), save];
      fields.forEach(field => field.disabled = true);
      progress.textContent = files.length ? '첨부를 올리고 있습니다.' : '글을 저장하고 있습니다.';
      try {
        let budget = StudyRoomFiles.limit;
        if (files.length && retained.length) {
          const remaining = await MONC.sb.rpc('study_room_board_upload_budget', {
            p_room:roomId, p_post:editing.id, p_keep:retained.map(file => file.id),
          });
          if (remaining.error) throw remaining.error;
          budget = remaining.data;
        }
        await StudyRoomFiles.upload(files,budget,progress,form.querySelector('[data-compression-cancel]'),session,
          ready => savePost(editing,title,content,ready,retained)).catch(error=>{
            StudyRoomFiles.reportFailure('post',editing.id,files,error);
            throw error;
          });
        window.reportOperation?.('post',editing.id,'ok');
        if (editor !== editing) return;
        dialog.close();
        if (editing.fromFeed) {
          // 팀 게시판에 다시 들어갈 때 새 글까지 불러온다.
          posts = null;
          onFeedPost();
          return;
        }
        onChange();
        message = editing.post ? '글을 수정했습니다.' : '팀 게시판에 글을 올렸습니다.';
        try {
          if(editing.post&&thread?.id===editing.id){media.clear();await loadPost(thread);}
          await list();
        } catch(failure) {error=errorText(failure);render();}
        focusButton(editing.post ? 'edit' : 'write',editing.post?.id);
      } finally {fields.forEach(field => field.disabled = false);progress.textContent = '';}
    },form.querySelector('[role=alert]'));
  };

  confirmDialog.querySelector('form').onsubmit = event => {
    event.preventDefault();
    const target = pending;
    run(async () => {
      await rpc(`delete-${target.kind}`,{id:target.id,post:target.post});
      onChange();
      if (pending !== target) return;
      confirmDialog.close(target.kind === 'post' ? 'post-deleted' : '');
      message = target.kind === 'post' ? '글을 삭제했습니다.' : '댓글을 삭제했습니다.';
      if (target.kind === 'post') {
        drafts.delete(target.id);
        closePost();
        posts = posts?.filter(post => post.id !== target.id);
      } else if (thread?.id === target.post) {
        if (thread.edit === target.id) thread.edit = null;
        drafts.delete(target.id);
        await loadComments();
        focusButton('comments',target.post);
      }
    },confirmDialog.querySelector('[role=alert]'));
  };

  for (const modal of [dialog,confirmDialog]) {
    modal.querySelector('[data-board-cancel]').onclick = () => {if (!busy) modal.close();};
    modal.addEventListener('cancel',event => {if (busy) event.preventDefault();});
  }

  return {
    saving:() => busy,
    feedWriteButton(state) {
      return writable(state) ? `<button type="button" class="primary" data-cmd="feed-write" aria-haspopup="dialog">${writeIcon} 글쓰기</button>` : '';
    },
    writeFromFeed(state) {
      if (!writable(state)) return;
      if (busy) throw {userMessage:'게시판을 불러오는 중입니다. 잠시 후 다시 눌러 주세요.'};
      showEditor(null, true);
    },
    mount(element, state, postId, fromFeed) {
      host = element;
      room = state;
      host.addEventListener('click',click);
      host.addEventListener('submit',submitComment);
      host.addEventListener('input',event => {
        if (event.target.id === 'board-comment' && thread) {
          const key = thread.edit || thread.id;
          drafts.set(key,{...drafts.get(key),text:event.target.value});
        }
      });
      if (postId && room.role !== 'observer') {
        error = message = '';
        openPost(postId,fromFeed);
        return;
      }
      if (thread) {closePost();error = message = '';}
      render();
      if (room.role !== 'observer' && !posts && !error) run(() => list());
    },
    lock() {
      generation++;
      dialog.close();confirmDialog.close();form.reset();
      drafts.clear();closePost();
      host = room = posts = editor = pending = null;
      more = busy = false;
      message = error = '';
    },
  };
};
