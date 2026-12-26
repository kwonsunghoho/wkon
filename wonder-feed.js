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
 play:'M7 4 20 12 7 20Z',
 clock:'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0M12 7v5l3 2',

};
const ico=(k,size=18)=>`<svg aria-hidden="true" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linejoin="round" stroke-linecap="round"><path d="${icons[k]}"/></svg>`;
const state = { submitted: '정시 제출', upcoming: '대기', late: '지각 제출', excused: '예외 인정', missing: '미제출' };
const time = (at) => clock(at).slice(0, 5);
const typeIcon = (item) => ico(item.kind === 'audio' ? 'mic' : item.kind, 16);
const dateLabel = (d) => Number(d.slice(5, 7)) + '월 ' + Number(d.slice(8)) + '일';
const order = new Map(['보이스', '스피치', '답변', '기업분석'].map((name, i) => [name, i]));
const byTopic = (a, b) => (order.get(a.title) ?? order.size) - (order.get(b.title) ?? order.size);

const clipTime = n => [Math.floor(n/60),n%60].map(v=>String(v).padStart(2,'0')).join(':');
const clipTitle = (post,id) => post.items.find(i=>i.id===id)?.title || '답변 영상';
const authorLine = c => `${c.teacher?'<span class="wf-teacher">선생님</span> ':''}<b>${h(c.name)}${c.own ? ' (나)' : ''}</b> <time>${dateLabel(dayOf(c.sent))} ${time(c.sent)}</time>`;
// 기존 댓글과 같은 본문 한 건으로 저장해 장면과 답글 연결을 유지한다.
const parts = [
  {name:'good', label:'1) 좋은 점', hint:'첫인사 때 미소가 자연스러웠어요.'},
  {name:'improve', label:'2) 보완할 점', hint:'끝 문장을 조금 천천히 말해 보세요.'},
];
function feedbackBody(values) {
  return parts.filter(p=>values[p.name]?.trim())
    .map(p=>p.label+'\n'+values[p.name].trim()).join('\n\n');
}
function readDraft(form) {
  if(!form.classList.contains('wf-feedback')) return form.querySelector('textarea').value;
  return Object.fromEntries(new FormData(form));
}
function feedbackForm(title, draft) {
  return `<form data-comment class="wf-feedback" aria-label="${h(title)}에게 영상 피드백 남기기">
    ${parts.map(p=>`<label><strong class="wf-${p.name}">${p.label}</strong>
      <textarea rows="2" name="${p.name}" placeholder="${p.hint}">${h(draft?.[p.name])}</textarea></label>`).join('')}
    <div><small>한 가지만 적어도 돼요.</small>
      <button aria-label="댓글 등록">등록 ${ico('send',16)}</button></div>
  </form>`;
}
function commentHtml(body) {
  const [good,improve]=parts.map(p=>p.label+'\n');
  const section=(p,value)=>`<div class="wf-point"><strong class="wf-${p.name}">${p.label}</strong><p>${h(value)}</p></div>`;
  if(body.startsWith(improve))return section(parts[1],body.slice(improve.length));
  if(!body.startsWith(good))return `<p>${h(body)}</p>`;
  const split=body.indexOf('\n\n'+improve);
  if(split<0)return section(parts[0],body.slice(good.length));
  return section(parts[0],body.slice(good.length,split))+section(parts[1],body.slice(split+2+improve.length));
}
function threadHtml(post) {
  const canReply=post.items.some(item=>item.intro || item.fullbody);
  const children=new Map();
  for(const c of post.comments){
    if(!c.parent)continue;
    if(!children.has(c.parent))children.set(c.parent,[]);
    children.get(c.parent).push(c);
  }
  return post.comments.filter(c=>!c.parent).map(c=>{
    const replies=children.get(c.id)||[];
    return `<div class="wf-comment">
      ${authorLine(c)}
      ${c.clip?`<div><button data-jump="${h(c.clip)}" data-second="${Number(c.second)}">${h(clipTitle(post,c.clip))} ${clipTime(c.second)}</button></div>`:''}${commentHtml(c.body)}
      ${canReply && c.id ? `<button type="button" data-reply="${h(c.id)}" aria-label="${h(c.name)}님 댓글에 답글 쓰기" aria-expanded="false">답글 쓰기</button>`:''}
      ${replies.length?`<div class="wf-replies">${replies.map(r=>`<div class="wf-reply">${authorLine(r)}<p>${h(r.body)}</p></div>`).join('')}</div>`:''}
    </div>`;
  }).join('');
}

function postHtml(post, open, draft, teaching) {
  const title = post.name + (post.own ? ' (나)' : '');
  return `<details class="wf-post" data-post="${post.id}" ${open ? 'open' : ''}>
    <summary>
      <span class="wf-name"><strong>${h(title)}</strong> <time>${time(post.posted)}</time>
        <small>${post.items.map((s) => h(s.title)).join(' · ')}</small>
      </span>
      <span class="wf-count" aria-label="댓글 ${post.comments.length}개">${ico('chat')} ${post.comments.length}</span>${ico('down', 16)}
    </summary>
    ${post.items.map((s) => s.kind === 'text'
      ? `<div class="wf-item"><b>${typeIcon(s)} ${h(s.title)}</b><p>${h(s.body)}</p></div>`
      : `<div class="wf-item"><button data-play="${s.id}">${typeIcon(s)} ${h(s.title)}
        <span>재생 · ${(s.bytes / 1048576).toFixed(1)} MB</span>${ico('play', 16)}</button>
        ${s.intro||s.fullbody?'<button type="button" data-mark="'+s.id+'" hidden>이 장면에 댓글 쓰기</button>':''}</div>`).join('')}
    <div class="wf-talk">${ico('chat')} 댓글 ${post.comments.length}개<button data-focus>댓글 쓰기</button></div>
    ${threadHtml(post)}
    <button data-stamp hidden></button>
    ${post.items.some(s=>s.kind==='video'||s.intro||s.fullbody) ? feedbackForm(title,draft) : `<form data-comment><textarea rows="2" maxlength="1200" required placeholder="${teaching?'영상에 대한 피드백을 남겨 주세요':'팀원의 과제에 피드백을 남겨 주세요'}" aria-label="${h(title)}에게 댓글 쓰기">${h(typeof draft==='string'?draft:'')}</textarea>
      <button aria-label="댓글 등록">${ico('send', 20)}</button></form>`}<p class="wf-error" role="status"></p>
  </details>`;
}

export function videoLessonTitle(task, practice){
  if(!practice)return task.challenge?.code==='voice' && task.challenge.mission ? task.title : '';
  switch(task.title){
    case '보신각 · 음성 제출':return '보신각 · 영상과 음성 제출';
    case '영합각 · 글 제출':return '영합각 · 영상과 글 제출';
    case '3분 실전 영상면접':return '영합각 심화 · 3분 실전 영상면접';
    default:return '';
  }
}

export function dailyFeed(root, app, allTasks, missionUrl, teaching = null, practice = false, weeklyGuide = null) {
  const find = (selector) => root.querySelector(selector);
  const params = new URLSearchParams(location.search);
  const drafts = new Map(), requests = new Map(), media = new Map();
  const stamps=new Map();
  function stamp(post,point){
    const label=post.querySelector('[data-stamp]');
    if(point){
      stamps.set(post.dataset.post,point);
      label.textContent=clipTitle(active.posts.find(p=>p.id===post.dataset.post),point.clip)+' '+clipTime(point.second)+' · 취소 ×';
    }else stamps.delete(post.dataset.post);
    label.hidden=!point;
  }
  const abort = new AbortController();
  let day = params.get('day'), active, loadId = 0, timer, busy = false;
  if (!/^\d{4}-\d\d-\d\d$/.test(day) || (!teaching && !allTasks.some((t) => dayOf(t.due_at) === day))) day = null;
  let followToday = !day;

  function release(container) {
    for (const [node, url] of media) {
      if (!container.contains(node)) continue;
      node.pause();
      const marker=node.parentElement.querySelector('[data-mark]');
      if(marker)marker.hidden=true;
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

  function teacherOverview(data) {
    const dates=[...new Set([day,...data.days])].sort().reverse();
    return `<div class="wf-tools"><label>${dateLabel(day)} ${ico('down',14)}
      <select aria-label="반 피드 날짜">${dates.map(d=>`<option value="${d}" ${day===d?'selected':''}>${d}</option>`).join('')}</select></label>
      ${data.posts.length?`<button data-all>${ico('open',16)}<span>모두 펼치기</span></button>`:''}</div>
      <div class="wf-posts"></div><div class="wf-tail">${ico('lock',14)}<span>같은 반 학생과 담당 선생님만 볼 수 있어요.</span><button data-reload>새로고침</button></div>`;
  }
  function overview(data) {
    const { tasks, posts, start } = data;
    const today = dayOf(data.now), label = day === today ? '오늘' : dateLabel(day);
    const n = tasks.filter((t) => t.submitted_at).length;
    const due = tasks.find((t) => t.status === 'upcoming') || tasks.at(-1);
    const multi = new Set(tasks.map((t) => t.due_at)).size > 1;
    const dayNumber = Math.round((Date.parse(day) - Date.parse(start)) / 86400000) + 1;
    const notice = practice ? '하루에 각 과제를 한 번씩 제출할 수 있어요. 내 과제에서 영상 공유를 끌 수 있어요.' : data.notice || '제출한 데일리 영상은 같은 반 학생과 담당 선생님이 볼 수 있어요. 내 과제에서 영상별로 공유를 끌 수 있어요.';
    const dates = [...new Set([today, day, ...allTasks.filter((t) => t.course_id === data.course).map((t) => dayOf(t.due_at))])].sort().reverse();
    return `<details class="wf-pin"><summary>${ico('pin')}<b>고정 공지</b><span>${h(notice.split('\n')[0])}</span>${ico('down',16)}</summary>
      <p>${h(notice)}</p></details>
      <button class="wf-mission" data-mine>
        <span class="wf-mission-head">
          <span class="wf-day">${dayNumber > 0 ? dayNumber + '일 차 · ' : ''}${dateLabel(day)}</span>
          <span class="wf-title">내 과제 <strong>${n}<small> / ${tasks.length}</small></strong>${ico('right',18)}</span>
          <span class="wf-due">${ico('clock',15)}<span>${due ? (multi ? (due.status === 'upcoming' ? '다음 마감 ' : '마지막 마감 ') + clock(due.due_at) : label + ' ' + clock(due.due_at) + ' 마감') : '마감 과제 없음'}</span></span>
          <img class="wf-project-logo" src="images/MONC_Logo_Full_Package/assets/web/monc-logo-transparent-640.webp" alt="" aria-hidden="true">
        </span>
        ${tasks.length ? `<span class="wf-ticks">${tasks.map((t) => `<span><i class="${t.submitted_at ? 'done' : ''}" role="img" aria-label="${h(state[t.status])}">${t.submitted_at ? ico('check',13) : ''}</i>${h(t.title)}</span>`).join('')}</span>` : ''}
      </button>
      <div class="wf-tools"><label>${label}의 반 피드 ${posts.length ? `<b>${posts.length}</b>` : ''} ${ico('down',14)}
        <select aria-label="반 피드 날짜">${dates.map((d) => `<option value="${d}" ${day === d ? 'selected' : ''}>${d === today ? '오늘 · ' : ''}${d}</option>`).join('')}</select></label>
        ${posts.length ? `<button data-all>${ico('open',16)}<span>모두 펼치기</span></button>` : ''}</div>
      <div class="wf-posts"></div>
      <div class="wf-tail">${ico('lock',14)}<span>${practice ? '관리자끼리 피드백해요.' : '같은 반 학생과 담당 선생님이 피드백해요.'}</span><button data-reload>새로고침</button></div>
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
      : `<p>데일리 영상만 자동으로 공유돼요. 공유를 꺼도 제출 기록은 남아요. 개인 원고와 원더로그는 비공개예요.</p>
        <div class="wf-head">제출 ${tasks.filter((t) => t.submitted_at).length} / ${tasks.length}<span>${h(group)} 공유</span></div>
        ${tasks.map((t) => {
          const m = mine.find((x) => x.task === t.id);
          const shared = !!m?.share;
          const lesson = videoLessonTitle(t,practice);
          return `<div class="wf-row">
            <a href="${h(missionUrl(t))}">${h(lesson||t.title)} ${ico('right',14)}<small>${t.challenge ? 'DAY '+h(t.challenge.day)+' · ' : ''}${clock(t.due_at)} 마감</small></a>
            <span data-state="${h(t.status)}">${h(state[t.status])}</span>
            ${m && (shared || m.available)
              ? `<button role="switch" aria-checked="${shared}" aria-label="${h(t.title)} 반 공유" data-toggle="${t.id}"><i></i></button>`
              : m ? (t.title.startsWith('영합각 심화 DAY ')?'<small>비공개</small>':'<small>보관 종료</small>') : t.status === 'excused' ? '' : t.challenge?.at ? '<small>자동 반영</small>'
              : `<a class="wf-link" href="${h(missionUrl(t))}">${lesson ? '영상 보기' : t.fullbody ? '영상 올리기' : t.intro ? '촬영하기' : t.challenge?.mission ? '챌린지' : '미션 열기'}</a>`}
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
      const data = teaching ? await feed('teacher_list', {...teaching,day}) : await feed('list', { app, day: followToday ? null : day });
      if (loadId !== id || !root.isConnected) return;
      data.tasks.sort((a, b) => Date.parse(a.due_at) - Date.parse(b.due_at) || byTopic(a, b));
      for (const p of data.posts) p.items.sort(byTopic);
      const expanded = new Set([...root.querySelectorAll('.wf-post[open]')].map((el) => el.dataset.post));
      const pin = find('.wf-pin')?.open;
      const reopen = modal || find('dialog')?.open;
      release(root);
      find('dialog')?.close();
      if (active && active.class !== data.class) {
        stamps.clear();
        drafts.clear();
        requests.clear();
      }
      active = data;
      day = data.day;
      if(!teaching) document.getElementById('student').innerHTML = ico('lock', 14) + ' ' + h(data.class_name);
      root.hidden = false;
      root.innerHTML = teaching ? teacherOverview(data) : overview(data);
      // 피드를 갱신해도 학생이 고른 주차와 원더로그 권한 확인 결과를 유지한다.
      if (weeklyGuide) find('.wf-mission').after(weeklyGuide);
      if(!teaching) find('.wf-pin').open = !!pin;
      find('.wf-posts').innerHTML = data.posts.map((p) => postHtml(p, expanded.has(p.id), drafts.get(p.id),teaching)).join('') ||
        (teaching?'<p class="wf-empty">이 날짜에 공유된 영상이 없습니다.</p>':'<p class="wf-empty">아직 공유한 과제가 없어요.</p>');
      for(const post of root.querySelectorAll('[data-post]')){
        const point=stamps.get(post.dataset.post);
        if(point)stamp(post,[...post.querySelectorAll('[data-mark]')].some(b=>b.dataset.mark===point.clip)?point:null);
      }
      syncAll();
      if (!teaching && reopen) myTasks(message);
      timer = nextCheck(data.tasks, data.now, () => load());
    } catch (err) {
      if (loadId !== id) return;
      clear();
      if (teaching) {
        root.hidden=false;
        root.innerHTML=err?.code==='42501'?'<p class="wf-empty">이 반의 피드에 접근할 수 없습니다.</p>':'<p class="wf-empty">영상을 불러오지 못했어요. <button data-reload>다시 시도</button></p>';
        return;
      }
      root.hidden = ['42501', 'PGRST202', 'PGRST205', '42P01', '42883'].includes(err?.code);
      if (weeklyGuide) root.after(weeklyGuide);
      if (!root.hidden) root.innerHTML = '<p>반 피드를 불러오지 못했습니다. 아래에서 과제를 열 수 있어요. <button data-reload>다시 시도</button></p>';
    }
  }

  // 미디어는 재생을 누른 뒤에만 요청한다. 기기에 저장되는 공유 URL은 만들지 않는다.
  async function play(button, post, second) {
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
      if(item.fullbody)node.classList.add('wf-answer');
      node.controls = true;
      node.setAttribute('aria-label', item.title);
      node.onerror = () => {
        label.textContent = '재생 오류 · 다시 시도';
        release(button.parentElement);
      };
      button.after(node);
      const mark=button.parentElement.querySelector('[data-mark]');
      if(mark)mark.hidden=false;
      if(second!=null)node.addEventListener('loadedmetadata',()=>{node.currentTime=second;},{once:true});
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
  const draftKey=form=>form.dataset.parent?'reply:'+form.dataset.parent:form.closest('[data-post]').dataset.post;
  function toggleReply(button,post){
    const thread=button.closest('.wf-comment');
    const parent=button.dataset.reply;
    const current=active.posts.find(p=>p.id===post.dataset.post)?.comments.find(c=>c.id===parent && !c.parent);
    if(!current)return;
    const editor=thread.querySelector('.wf-reply-editor');
    if(editor?.querySelector('textarea').disabled)return;
    button.setAttribute('aria-expanded',String(!editor));
    button.textContent=editor?'답글 쓰기':'취소';
    button.setAttribute('aria-label',editor?current.name+'님 댓글에 답글 쓰기':'답글 작성 취소');
    if(editor){editor.remove();button.focus();return;}
    thread.insertAdjacentHTML('beforeend',`<div class="wf-reply-editor">
      <form data-parent="${h(parent)}"><textarea rows="2" maxlength="1200" required
        placeholder="${h(current.name)}님에게 답글 쓰기" aria-label="${h(current.name)}님에게 답글 쓰기">${h(drafts.get('reply:'+parent))}</textarea>
        <button aria-label="답글 등록">${ico('send',20)}</button></form><p class="wf-error" role="status"></p>
      </div>`);
    thread.querySelector('textarea').focus();
  }
  root.oninput = (event) => {
    if (!event.target.matches('.wf-post form textarea'))return;
    const form=event.target.form;
    drafts.set(draftKey(form),readDraft(form));
    form.nextElementSibling.textContent='';
  };
  root.onsubmit = async (event) => {
    event.preventDefault();
    const form = event.target;
    const post = form.closest('[data-post]').dataset.post;
    const field=form.querySelector('textarea');
    if(field.disabled)return;
    const values=readDraft(form);
    const body=typeof values==='string'?values.trim():feedbackBody(values);
    const excess=Array.from(body).length-1200;
    if(!body || excess>0){
      form.nextElementSibling.textContent=excess>0 ? `제목 포함 1,200자까지 등록할 수 있어요. ${excess}자를 줄여 주세요.` :
        typeof values==='string'?'내용을 입력해 주세요.':'좋은 점이나 보완할 점을 한 가지 이상 적어 주세요.';
      if(!body)field.focus();
      return;
    }
    const parent=form.dataset.parent, draft=draftKey(form);
    const point=parent?{parent}:stamps.get(post);
    const key=JSON.stringify([body,point]);
    const request = requests.get(draft)?.key === key ? requests.get(draft).id : crypto.randomUUID();
    requests.set(draft, { id: request, key });
    for(const control of form.elements)control.disabled=true;
    try {
      await feed(teaching?'teacher_comment':'comment', { ...(teaching || {app}), class: active.class, day: active.day, post, body, request, ...point });
      if(!parent)stamps.delete(post);
      drafts.delete(draft);
      requests.delete(draft);
      await load();
      if(parent){
        const button=[...root.querySelectorAll('[data-reply]')].find(b=>b.dataset.reply===parent);
        button?.closest('.wf-comment').querySelector('.wf-reply:last-child')?.scrollIntoView({block:'nearest'});
      }
    } catch (error) {
      if(teaching && error?.code==='42501'){await load();return;}
      form.nextElementSibling.textContent = parent ? '답글을 등록하지 못했어요. 공유 상태를 확인하고 다시 시도해 주세요.' : '댓글을 등록하지 못했어요. 공유 상태를 확인하고 다시 시도해 주세요.';
    } finally {
      for(const control of form.elements)control.disabled=false;
    }
  };
  root.onclick = async (event) => {
    const b = event.target.closest('button');
    if (!b || (b.type === 'submit' && b.form)) return;
    if(teaching && (b.dataset.toggle || b.dataset.confirm || b.hasAttribute('data-mine')))return;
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
    } else if(b.dataset.reply){
      toggleReply(b,post);
    } else if (b.hasAttribute('data-focus')) {
      post.querySelector('[data-comment] textarea').focus();
    } else if(b.dataset.mark){
      const video=b.parentElement.querySelector('video');
      if(!video)return;
      video.pause();
      const item=active.posts.find(p=>p.id===post.dataset.post)?.items.find(i=>i.id===b.dataset.mark);
      if(!item)return;
      const second=Math.floor(video.currentTime);
      stamp(post,{clip:item.id,second:item.fullbody?second:Math.min(100,second)});
      post.querySelector('[data-comment] textarea').focus();
    } else if(b.hasAttribute('data-stamp')){
      stamp(post,null);
    } else if (b.dataset.play || b.dataset.jump) {
      const button=b.dataset.jump?[...post.querySelectorAll('[data-play]')].find(el=>el.dataset.play===b.dataset.jump):b;
      if(!button || button.disabled)return;
      const mediaNode=button.parentElement.querySelector('video,audio');
      const second=b.dataset.jump?Number(b.dataset.second):null;
      if(b.dataset.jump)button.scrollIntoView({block:'center'});
      if(mediaNode){
        if(second!=null)mediaNode.currentTime=second;
        mediaNode.play().catch(()=>{});
      }else await play(button,post,second);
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
  function updateTasks(tasks) {
    allTasks = tasks;
    if (!busy) load();
  }
  // 영상에서 돌아온 직후만 내 과제를 열고, 주간 미션 변경 시에는 다시 열지 않는다.
  const showTasks = allTasks.some((t) => t.id === params.get('mission'));
  if (showTasks) {
    const url = new URL(location.href);
    url.searchParams.delete('mission');
    history.replaceState(history.state, '', url);
  }
  load({ modal: showTasks });
  return { dispose, updateTasks };
}

export function teacherFeed(host,program,classes) {
  const params = new URLSearchParams(location.search);
  let selected=classes.find(g=>g.id===params.get('class'))||classes[0], current;
  if (!selected) {
    host.innerHTML='<p class="hint">이 기수에 담당하는 반이 없습니다.</p>';
    return;
  }
  host.innerHTML=`<section class="wf-desk">
    <h2>반 피드</h2>
    <div class="wf-classes" role="group" aria-label="담당 반 선택">${classes.map(g=>
      `<button type="button" data-feed-class="${h(g.id)}">${h(g.name)}</button>`).join('')}</div>
    <div id="wmFeed"></div>
  </section>`;
  const root=host.querySelector('#wmFeed');
  const buttons=host.querySelectorAll('[data-feed-class]');
  function show(group,initial=false) {
    current?.dispose();
    selected=group;
    const url=new URL(location.href);
    url.searchParams.set('class',group.id);
    if(!initial || params.get('class')!==group.id)url.searchParams.delete('day');
    history.replaceState(null,'',url);
    buttons.forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.feedClass===group.id)));
    root.textContent='공유된 영상을 확인하고 있어요.';
    current=dailyFeed(root,null,[],null,{program,class:group.id});
  }
  buttons.forEach(b=>b.onclick=()=>{
    const group=classes.find(g=>g.id===b.dataset.feedClass);
    if(group && group!==selected)show(group);
  });
  show(selected,true);
  return ()=>current?.dispose();
}
