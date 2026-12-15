import { h } from './wonder-common.js?v=20261204-video-storage';
import { feed, clock, dayOf, nextCheck } from './wonder-feed-api.js?v=20261215a';

const icons={
 pin:'m12 3 9 9-2 2-2-1-5 5-6-6 5-5-1-2zM9 15l-6 6',
 down:'m6 9 6 6 6-6',right:'m9 6 6 6-6 6',
 lock:'M5 10h14v11H5zM8 10V7a4 4 0 1 1 8 0v3m-4 4v3',
 check:'m4 12 5 5L20 6',send:'m3 10 18-7-7 18-3-8zM11 13 21 3',
 chat:'M21 11a9 8 0 0 1-9 8 11 11 0 0 1-4-.7L3 20l1.3-4.5A9 8 0 1 1 21 11Z',
 open:'m6 8 6-5 6 5M6 16l6 5 6-5',close:'M5 5l14 14M5 19 19 5',
 mic:'M8 6a4 4 0 1 1 8 0v5a4 4 0 1 1-8 0zM5 10a7 7 0 1 0 14 0M12 18v4',
 text:'M5 3h10l4 4v14H5zM9 11h6m-6 4h4M15 3v5h4',
 video:'M3 6h12v12H3zM15 10l6-3v10l-6-3',
 clock:'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0M12 7v5l3 2',

};
const ico=(k,size=18)=>`<svg aria-hidden="true" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linejoin="round" stroke-linecap="round"><path d="${icons[k]}"/></svg>`;
const portrait=(i)=>{
 const palette=[['#D8EAFB','#30394D','#4d729d','#ffcfab'],['#fbe7d8','#644138','#b8624d','#ffe0bd'],['#e7e3fc','#2f2c46','#72609c','#f2b894'],['#d9f1ec','#403734','#367c78','#ffd3ae'],['#f6e0ea','#523c45','#a35774','#ffcfb0']][i];
 const [bg,hair,coat,skin]=palette;
 const bangs=['M15 26Q20 8 35 10Q51 11 49 27Q43 24 39 18Q29 26 15 26','M14 26Q13 11 31 10Q49 9 50 28L42 24L39 19L38 24L25 23L24 18L22 23Z','M15 25Q18 10 31 10Q48 9 49 25L43 22L40 18L32 24L36 18Q31 22 15 25','M14 26Q12 13 29 10Q47 8 50 24Q36 24 28 17Q24 23 14 26','M15 26Q17 10 29 10Q45 7 49 26Q39 25 31 18Q25 25 15 26'];
 return `<svg class="face" viewBox="0 0 64 64" aria-hidden="true">
 <circle cx="32" cy="32" r="32" fill="${bg}"/>
 ${[0,3].includes(i)?`<circle cx="${i===0?35:45}" cy="${i===0?12:23}" r="10" fill="${hair}"/>`:''}
 <rect x="13" y="9" width="38" height="${[1,4].includes(i)?43:32}" rx="${i===1?14:18}" fill="${hair}"/>
 <path d="M7 66Q11 47 32 47T57 66" fill="${coat}"/>
 <path d="M24 48L32 63 40 48" fill="#fff"/>
 <rect x="27" y="39" width="10" height="13" rx="4" fill="${skin}"/>
 <circle cx="16" cy="32" r="4" fill="${skin}"/><circle cx="48" cy="32" r="4" fill="${skin}"/>
 <rect x="16" y="13" width="32" height="33" rx="16" fill="${skin}"/><path d="${bangs[i]}" fill="${hair}"/>
 <g fill="#3b3543"><ellipse cx="25" cy="30.5" rx="1.35" ry="1.9"/><ellipse cx="39" cy="30.5" rx="1.35" ry="1.9"/></g>
 <path d="M28.5 37.5q3.5 3.4 7 0" stroke="#a95152" stroke-width="1.6" fill="none" stroke-linecap="round"/>
 <g fill="#ed9d82" opacity=".52"><ellipse cx="22" cy="35" rx="3" ry="1.8"/><ellipse cx="42" cy="35" rx="3" ry="1.8"/></g>
 ${i===2?'<path d="M19.5 29h10v5h-10zm15 0h10v5h-10zm-5 1h5" fill="none" stroke="#58443c" stroke-width="1.1"/>':''}
 <path d="M23 47 33 51 40 47 37 54 31 56Z" fill="#a8c9ed"/></svg>`;
};

const state = { submitted: '정시 제출', upcoming: '대기', late: '지각 제출', excused: '예외 인정', missing: '미제출' };
const time = (at) => clock(at).slice(0, 5);
const typeIcon = (item) => ico(item.kind === 'audio' ? 'mic' : item.kind, 16);
const dateLabel = (d) => Number(d.slice(5, 7)) + '월 ' + Number(d.slice(8)) + '일';
const key = (name) => [...name].reduce((a, c) => a + c.codePointAt(0), 0) % 5;
const order = new Map(['보이스', '스피치', '답변', '기업분석'].map((name, i) => [name, i]));
const byTopic = (a, b) => (order.get(a.title) ?? order.size) - (order.get(b.title) ?? order.size);

function postHtml(post, open, draft) {
  const title = post.name + (post.own ? ' (나)' : '');
  return `<details class="wf-post" data-post="${post.id}" ${open ? 'open' : ''}>
    <summary>${portrait(key(post.name))}
      <span class="wf-name"><strong>${h(title)}</strong> <time>${time(post.posted)}</time>
        <small>${post.items.map((s) => h(s.title)).join(' · ')}</small>
      </span>
      <span class="wf-count" aria-label="댓글 ${post.comments.length}개">${ico('chat')} ${post.comments.length}</span>${ico('down', 16)}
    </summary>
    ${post.items.map((s) => s.kind === 'text'
      ? `<div class="wf-item"><b>${typeIcon(s)} ${h(s.title)}</b><p>${h(s.body)}</p></div>`
      : `<div class="wf-item"><button data-play="${s.id}">${typeIcon(s)} ${h(s.title)}
        <span>재생 · ${(s.bytes / 1048576).toFixed(1)} MB</span>${ico('right', 15)}</button></div>`).join('')}
    <div class="wf-talk">${ico('chat')} 댓글 ${post.comments.length}개<button data-focus>댓글 쓰기</button></div>
    ${post.comments.map((c) => `<div class="wf-comment">${portrait(key(c.name))}<div>
      <b>${h(c.name)}${c.own ? ' (나)' : ''}</b> <time>${dateLabel(dayOf(c.sent))} ${time(c.sent)}</time>
      <p>${h(c.body)}</p></div></div>`).join('')}
    <form><textarea rows="2" maxlength="1200" required placeholder="피드백을 남겨 주세요" aria-label="${h(title)}에게 댓글 쓰기">${h(draft)}</textarea>
      <button aria-label="댓글 등록">${ico('send', 20)}</button></form><p class="wf-error" role="status"></p>
  </details>`;
}

export function dailyFeed(root, app, allTasks, missionUrl) {
  const find = (selector) => root.querySelector(selector);
  const params = new URLSearchParams(location.search);
  const drafts = new Map(), requests = new Map(), media = new Map();
  const abort = new AbortController();
  let day = params.get('day'), active, loadId = 0, timer, busy = false;
  if (!/^\d{4}-\d\d-\d\d$/.test(day) || !allTasks.some((t) => dayOf(t.due_at) === day)) day = null;
  let followToday = !day;

  function release(container) {
    for (const [node, url] of media) {
      if (!container.contains(node)) continue;
      node.pause();
      URL.revokeObjectURL(url);
      node.remove();
      media.delete(node);
    }
  }
  function clear() {
    ++loadId;
    clearTimeout(timer);
    release(root);
    find('dialog')?.close();
    root.replaceChildren();
    active = null;
  }
  function dispose() {
    abort.abort();
    clear();
  }

  function overview(data) {
    const { tasks, posts, start, class_name: group } = data;
    const today = dayOf(data.now), label = day === today ? '오늘' : dateLabel(day);
    const n = tasks.filter((t) => t.submitted_at).length;
    const due = tasks.find((t) => t.status === 'upcoming') || tasks.at(-1);
    const multi = new Set(tasks.map((t) => t.due_at)).size > 1;
    const dayNumber = Math.round((Date.parse(day) - Date.parse(start)) / 86400000) + 1;
    const notice = data.notice || '제출한 과제 중 원하는 항목만 같은 반에 공유해 주세요. 이름을 누르면 공유한 과제와 댓글이 펼쳐집니다.';
    const dates = [...new Set([today, day, ...allTasks.filter((t) => t.course_id === data.course).map((t) => dayOf(t.due_at))])].sort().reverse();
    return `<details class="wf-pin"><summary>${ico('pin')}<b>고정 공지</b><span>${h(notice.split('\n')[0])}</span>${ico('down',16)}</summary>
      <p>${h(notice)}</p></details>
      <button class="wf-mission" data-mine>
        <span class="wf-art"><img alt="" src="images/wonder-training-plane.svg"></span>
        <span class="wf-title">${dayNumber > 0 ? dayNumber + '일 차 · ' : ''}내 과제 <strong>${n}<small> / ${tasks.length}</small></strong>${ico('right',16)}</span>
        <span class="wf-due">${ico('clock',14)}${label} ${due ? clock(due.due_at) + ' 마감' + (multi ? ' · 항목별 상이' : '') : '마감 과제 없음'}</span>
        <span class="wf-ticks">${tasks.map((t) => `<span><i class="${t.submitted_at ? 'done' : ''}">${t.submitted_at ? ico('check',13) : ''}</i>${h(t.title)}</span>`).join('')}</span>
      </button>
      <div class="wf-tools"><label>${label}의 반 피드 ${ico('down',14)}
        <select aria-label="반 피드 날짜">${dates.map((d) => `<option value="${d}" ${day === d ? 'selected' : ''}>${d === today ? '오늘 · ' : ''}${d}</option>`).join('')}</select></label>
        ${posts.length ? `<button data-all>${ico('open',16)}<span>모두 펼치기</span></button>` : ''}</div>
      <div class="wf-posts"></div>
      <div class="wf-tail">${ico('lock',14)}<span>${h(group)}에서 공유한 과제만 보여요.</span><button data-reload>새로고침</button></div>
      <dialog aria-labelledby="wf-dialog-title"></dialog>`;
  }

  function myTasks(message = '', confirmTask) {
    const dialog = find('dialog');
    const { tasks, mine, class_name: group, posts } = active;
    const current = mine.find((m) => m.task === confirmTask);
    const chosen = tasks.find((t) => t.id === confirmTask);
    const own = posts.find((p) => p.own);
    const panel = current && chosen
      ? `<h3>${typeIcon(current)} ${h(chosen.title)} · ${current.number}차 제출본</h3>
        <p>${h(group)}에 ${current.kind === 'text' ? '아래 글 전체' : '제출 파일만'} 공유할까요?</p>
        ${current.kind === 'text' ? `<p class="wf-preview">${h(current.body)}</p>` : '<p>함께 남긴 글은 공유되지 않아요.</p>'}
        <p>개인정보와 비공개 소재가 없는지 확인해 주세요.</p>
        <button class="wf-main" data-confirm="${current.task}">같은 반에 공유</button><button class="wf-cancel" data-cancel>취소</button>`
      : `<p>제출 상태는 나와 운영진만 볼 수 있어요. 공유를 꺼도 제출 기록은 남아요.</p>
        <div class="wf-head">제출 ${tasks.filter((t) => t.submitted_at).length} / ${tasks.length}<span>${h(group)} 공유</span></div>
        ${tasks.map((t) => {
          const m = mine.find((x) => x.task === t.id);
          const shared = !!m?.share;
          return `<div class="wf-row">
            <a href="${h(missionUrl(t))}">${h(t.title)} ${ico('right',14)}<small>${clock(t.due_at)} 마감</small></a>
            <span data-state="${h(t.status)}">${h(state[t.status])}</span>
            ${m && (shared || m.available)
              ? `<button role="switch" aria-checked="${shared}" aria-label="${h(t.title)} 반 공유" data-toggle="${t.id}"><i></i></button>`
              : m ? '<small>보관 종료</small>' : t.status === 'excused' ? '' : `<a class="wf-link" href="${h(missionUrl(t))}">미션 열기</a>`}
            ${shared && m.shared_version !== m.version ? '<small class="wf-old">이전 제출본 공유 중 · 새 제출본은 공유를 껐다가 다시 켜 주세요.</small>' : ''}
          </div>`;
        }).join('') || '<p>이날 마감하는 과제가 없습니다.</p>'}
        <p>${dateLabel(day)} · 한국 시간 기준</p>
        ${own ? '<button class="wf-main" data-view>내 공유 글 보기</button>' : ''}`;
    dialog.innerHTML = `<div class="wf-cap"><h2 id="wf-dialog-title">${current ? '공유 전 확인' : dateLabel(day) + ' · 내 과제'}</h2>
      <button aria-label="닫기" data-close>${ico('close',22)}</button></div>
      <div class="wf-body">${panel}<p class="wf-error" role="status">${h(message)}</p></div>`;
    if (!dialog.open) dialog.showModal();
    dialog.scrollTop = 0;
  }

  function syncAll() {
    const button = find('[data-all]');
    if (button) button.querySelector('span').textContent = find('.wf-post:not([open])') ? '모두 펼치기' : '모두 접기';
  }

  async function load({ modal = false, message = '' } = {}) {
    if (!root.isConnected || abort.signal.aborted) return;
    const id = ++loadId;
    clearTimeout(timer);
    try {
      const data = await feed('list', { app, day: followToday ? null : day });
      if (loadId !== id || !root.isConnected) return;
      data.tasks.sort((a, b) => Date.parse(a.due_at) - Date.parse(b.due_at) || byTopic(a, b));
      for (const p of data.posts) p.items.sort(byTopic);
      const expanded = new Set([...root.querySelectorAll('.wf-post[open]')].map((el) => el.dataset.post));
      const pin = find('.wf-pin')?.open;
      const reopen = modal || find('dialog')?.open;
      release(root);
      find('dialog')?.close();
      if (active && active.class !== data.class) {
        drafts.clear();
        requests.clear();
      }
      active = data;
      day = data.day;
      document.getElementById('student').innerHTML = ico('lock', 14) + ' ' + h(data.class_name);
      root.hidden = false;
      root.innerHTML = overview(data);
      find('.wf-pin').open = !!pin;
      find('.wf-posts').innerHTML = data.posts.map((p) => postHtml(p, expanded.has(p.id), drafts.get(p.id))).join('') ||
        '<p class="wf-empty">아직 공유한 과제가 없어요.</p>';
      syncAll();
      if (reopen) myTasks(message);
      timer = nextCheck(data.tasks, data.now, () => load());
    } catch (err) {
      if (loadId !== id) return;
      clear();
      root.hidden = ['42501', 'PGRST202', 'PGRST205', '42P01', '42883'].includes(err?.code);
      if (!root.hidden) root.innerHTML = '<p>반 피드를 불러오지 못했습니다. 아래에서 과제를 열 수 있어요. <button data-reload>다시 시도</button></p>';
    }
  }

  // 미디어는 재생을 누른 뒤에만 요청한다. 기기에 저장되는 공유 URL은 만들지 않는다.
  async function play(button, post) {
    const item = active.posts.find((p) => p.id === post.dataset.post).items.find((s) => s.id === button.dataset.play);
    const label = button.querySelector('span');
    button.disabled = true;
    try {
      const parts = [], chunk = 4 * 1024 * 1024;
      for (let offset = 0; offset < item.bytes; offset += chunk) {
        if (!button.isConnected || !post.open) return;
        label.textContent = '불러오는 중 ' + Math.floor(offset * 100 / item.bytes) + '%';
        const { data, error } = await MONC.sb.functions.invoke('wonder-feed-media', { body: { share: item.id, offset } });
        if (error || !(data instanceof Blob) || data.size !== Math.min(chunk, item.bytes - offset)) throw Error();
        parts.push(data);
      }
      if (!button.isConnected || !post.open) return;
      const node = document.createElement(item.kind === 'audio' ? 'audio' : 'video');
      node.src = URL.createObjectURL(new Blob(parts, { type: item.mime }));
      media.set(node, node.src);
      node.playsInline = true;
      node.controls = true;
      node.setAttribute('aria-label', item.title);
      node.onerror = () => {
        label.textContent = '재생 오류 · 다시 시도';
        release(button.parentElement);
      };
      button.after(node);
      await node.play().catch(() => {});
    } catch {
      label.textContent = '파일 확인 실패 · 재시도';
    } finally {
      button.disabled = false;
      if (label.textContent.startsWith('불러오는')) label.textContent = '재생';
    }
  }

  root.addEventListener('toggle', (event) => {
    const el = event.target;
    if (!el.matches('.wf-post')) return;
    if (!el.open) release(el);
    syncAll();
  }, { capture: true, signal: abort.signal });
  root.onchange = (event) => {
    if (!event.target.matches('.wf-tools select')) return;
    day = event.target.value;
    followToday = day === dayOf(active.now);
    const url = new URL(location.href);
    url.searchParams.set('day', day);
    url.searchParams.delete('mission');
    history.replaceState(null, '', url);
    load();
  };
  root.oninput = (event) => {
    if (event.target.matches('textarea')) drafts.set(event.target.closest('[data-post]').dataset.post, event.target.value);
  };
  root.onsubmit = async (event) => {
    event.preventDefault();
    const form = event.target;
    const post = form.closest('[data-post]').dataset.post;
    const field = form.querySelector('textarea'), body = field.value.trim();
    if (!body || field.disabled) return;
    const request = requests.get(post)?.body === body ? requests.get(post).id : crypto.randomUUID();
    requests.set(post, { id: request, body });
    field.disabled = true;
    try {
      await feed('comment', { app, class: active.class, day: active.day, post, body, request });
      drafts.delete(post);
      requests.delete(post);
      await load();
    } catch {
      form.nextElementSibling.textContent = '댓글을 등록하지 못했어요. 공유 상태를 확인하고 다시 시도해 주세요.';
    } finally {
      field.disabled = false;
    }
  };
  root.onclick = async (event) => {
    const b = event.target.closest('button');
    if (!b || (b.type === 'submit' && b.form)) return;
    const dialog = find('dialog');
    const post = b.closest('[data-post]');
    if (b.hasAttribute('data-reload')) return load();
    if (b.hasAttribute('data-mine') || b.hasAttribute('data-cancel')) return myTasks();
    if (b.hasAttribute('data-close')) return dialog.close();
    if (b.hasAttribute('data-view')) {
      dialog.close();
      const own = find('[data-post="' + active.posts.find((p) => p.own).id + '"]');
      own.open = true;
      own.scrollIntoView({ block: 'start' });
    } else if (b.hasAttribute('data-all')) {
      const open = !!find('.wf-post:not([open])');
      root.querySelectorAll('.wf-post').forEach((el) => { el.open = open; });
      syncAll();
    } else if (b.hasAttribute('data-focus')) {
      post.querySelector('textarea').focus();
    } else if (b.dataset.play) {
      if (b.nextElementSibling) b.nextElementSibling.play().catch(() => {});
      else await play(b, post);
    } else if (!busy && (b.dataset.toggle || b.dataset.confirm)) {
      const m = active.mine.find((x) => x.task === (b.dataset.toggle || b.dataset.confirm));
      if (!m.share && !b.dataset.confirm) return myTasks('', m.task);
      busy = true;
      b.disabled = true;
      try {
        const action = m.share ? 'withdraw' : 'share';
        await feed(action, { app, class: active.class, day: active.day, task: m.task, share: m.share, version: m.version });
        await load({ message: m.share ? '공유를 껐어요. 제출 기록은 그대로입니다.' : '같은 반에 공유했어요.' });
      } catch {
        await load({ message: '공유 상태를 다시 확인해 주세요. 제출 기록은 그대로입니다.' });
      } finally {
        busy = false;
      }
    }
  };
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && !busy) load();
  }, { signal: abort.signal });
  window.addEventListener('pagehide', dispose, { signal: abort.signal, once: true });
  load({ modal: allTasks.some((t) => t.id === params.get('mission')) });
  return dispose;
}
