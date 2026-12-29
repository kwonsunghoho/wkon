(function roomApp() {
  'use strict';
  const root = document.getElementById('room');
  const editor = document.getElementById('editor');
  const form = document.getElementById('task-form');
  const editorDelete = form.querySelector('[data-editor-delete]');
  const taskConfirm = document.getElementById('task-confirm');
  const deleteForm = taskConfirm.querySelector('form');
  const params = new URLSearchParams(location.search);
  const roomId = params.get('id');
  const fromLog = params.get('tab') === 'log';
  const fromToday = params.has('task');
  const backIcon = '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m14 18-6-6 6-6"/></svg>';
  const back = fromLog ? '<a class="back" href="mypage.html#sec-study-log">마이페이지 · 내 기록</a>' : `<a class="back" href="community.html?view=study&amp;id=${encodeURIComponent(roomId||'')}">${backIcon}모집글</a>`;
  const esc = v => String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const id = () => crypto.randomUUID();
  const tabs = {feed:'전체 글',board:'팀 게시판',task:'과제',team:'팀원 답변',log:'받은 피드백'};
  const fmt = s => new Date(s).toLocaleString('ko-KR',{timeZone:'Asia/Seoul',month:'long',day:'numeric',hour:'2-digit',minute:'2-digit',hour12:false});
  const sessionScope = new AbortController();
  const button = (cmd,label,attrs='') => `<button type="button" data-cmd="${cmd}" ${attrs}>${label}</button>`;
  const weeklyTabs={weekly:'주차별 연습',feed:'전체 글',board:'게시판',task:'과제',team:'팀 답변',log:'피드백'};
  let monstudyKind=null, weeklyPanel=null;
  const canPractice=()=>!!monstudyKind && room?.role!=='observer';
  async function personalNotes(action) {
    const {data,error}=await MONC.sb.rpc('monstudy_weekly',{p_room:roomId,p_action:action,p_data:{}});
    if(error)throw error;
    return data;
  }
  const drafts = new Map();
  const noteDrafts = new Map();
  const tasksById = new Map(), slotsByTask = new Map();
  const repeatFields = document.getElementById('task-repeat');
  const weekdayFields = document.getElementById('task-weekdays');
  let uid, room, taskId, tab=fromLog?'log':'feed', peerId, editId, requestId, deleteId, busy=false, recorder, mic, micTicket=0;
  let feedSource = null;
  let boardPostId = null;
  let viewKey = id();
  const navigation = window.history;
  let message='', error='', started=false, teamAnswer=false;
  const task = () => tasksById.get(taskId);
  const taskName = t => t.title || `과제 ${t.week}`;
  const mine = t => t?.answers.find(a=>a.mine);
  const parentTask = t => tasksById.get(t.parent_id)||t;
  const canDelete = t => t?.editable && room.assignment_management;
  const slotsFor = t => slotsByTask.get(t.id)||[];
  const visibleSlots = t => t.deleted_at?slotsFor(t).filter(slot=>slot.answers.length):slotsFor(t);
  const canSubmit = (t,now=Date.now()) => !t.deleted_at && !t.repetition && room.status!=='ended'
    && (!t.opens||Date.parse(t.opens)<=now) && Date.parse(t.due)>now;
  const slotName = (t,parent) => t.id===parent.id?'기존 제출':parent.repetition.mode==='count'?`${t.slot}회차`
    : new Date(t.opens).toLocaleDateString('ko-KR',{timeZone:'Asia/Seoul',month:'long',day:'numeric',weekday:'short'});
  const feed = window.createStudyRoomFeed({roomId,esc,fmt,attachment,answerTitle(item) {
    const t = tasksById.get(item.task_id);
    if (!t) return item.title;
    const parent = parentTask(t);
    return [taskName(parent), parent.repetition && slotName(t,parent), t.deleted_at && '삭제된 과제'].filter(Boolean).join(' · ');
  }});
  const board = window.createStudyRoomBoard({roomId,esc,fmt,session:sessionScope.signal,
    onChange:() => feed.invalidate(), onReplies:feed.updateReplies, showDialog,
    onFeedPost() {
      // 작성자·과제 필터로 방금 올린 게시글이 가려지지 않게 한다.
      feed.invalidate(true);
      message = '팀 게시판에 글을 올렸습니다.';
      render();
      root.querySelector('[data-cmd="feed-write"]')?.focus({preventScroll:true});
    },
    onOpen(postId) {
      pushView();
      boardPostId = postId;
      render();
    },
    onBack:() => navigation.back(),
  });

  // 방문 기록에는 화면 식별자와 위치만 두고, 작성 중인 글과 파일은 이 탭의 메모리에만 둔다.
  function rememberView(y = window.scrollY) {
    const view = {roomId, key:viewKey, tab, taskId, peerId, teamAnswer, boardPostId, feedSource, y,
      editing:tab === 'task' && !!drafts.get(taskId)?.editing, filters:feed.filters()};
    navigation.replaceState({...navigation.state, studyRoom:view}, '');
  }
  function pushView() {
    rememberView();
    viewKey = id();
    navigation.pushState({...navigation.state, studyRoom:null}, '');
  }
  function restoreView(view) {
    const previousPost = boardPostId, source = feedSource, wasAnswer = teamAnswer;
    stopMic();
    viewKey = view.key;
    tab = view.tab === 'log' && room.role === 'observer' ? 'team' : view.tab;
    feedSource = view.feedSource;
    boardPostId = view.boardPostId;
    taskId = view.taskId;
    peerId = view.peerId;
    selectVisibleTask();
    teamAnswer = !!(view.teamAnswer && task() && canSubmit(task()));
    if (task() && (tab === 'task' || tab === 'team')) {
      const editing = teamAnswer || view.editing;
      if (editing || drafts.has(taskId)) draft().editing = !!editing;
    }
    feed.restoreFilters(view.filters);
    message = error = '';
    render();
    requestAnimationFrame(() => {
      if (viewKey !== view.key) return;
      const focus = tab === 'feed' && source ? `[data-cmd="feed-detail"][data-id="${CSS.escape(source.id)}"]`
        : tab === 'board' && !boardPostId && previousPost ? `[data-board="open"][data-id="${CSS.escape(previousPost)}"]`
        : tab === 'team' && wasAnswer ? '[data-cmd="open-team-answer"]' : '[aria-current=page]';
      root.querySelector(focus)?.focus({preventScroll:true});
      window.scrollTo(0, view.y);
    });
  }
  const roomDialogs = [editor, taskConfirm, document.getElementById('board-editor'), document.getElementById('board-confirm')];
  function showDialog(dialog) {
    rememberView();
    dialog.returnValue = '';
    dialog.showModal();
    navigation.pushState({...navigation.state, studyDialog:dialog.id}, '');
  }
  for (const dialog of roomDialogs) {
    dialog.addEventListener('close', () => {
      if (!started || navigation.state?.studyDialog !== dialog.id || dialog.open) return;
      // 글 삭제 후에는 확인창과 삭제된 글을 함께 벗어난다.
      navigation.go(dialog.returnValue === 'post-deleted' ? -2 : -1);
    });
  }
  window.addEventListener('popstate', event => {
    const state = event.state;
    const view = state?.studyRoom;
    if (!room || !view || view.roomId !== roomId || state.moncNavMenu) return;
    const dialog = roomDialogs.find(item => item.id === state.studyDialog);
    const active = roomDialogs.findLast(item => item.open);
    if (active && active !== dialog && (active === editor || active === taskConfirm ? busy : board.saving())) {
      navigation.pushState({...state, studyDialog:active.id}, '');
      return;
    }
    if (dialog && !dialog.open) {
      navigation.back();
      return;
    }
    if (!dialog) for (const item of roomDialogs) {
      if (item.open) item.close();
    }
    if (dialog === editor && taskConfirm.open) taskConfirm.close();
    if (view.key !== viewKey) restoreView(view);
  });
  function preferredSlot(t,now=Date.now()) {
    if(!t?.repetition) return t;
    const slots=visibleSlots(t);
    return slots.find(slot=>canSubmit(slot,now)&&!mine(slot)) || slots.findLast(slot=>canSubmit(slot,now))
      || slots.find(slot=>Date.parse(slot.opens)>now) || slots.at(-1) || t;
  }
  function taskRoots(){
    return room.tasks.filter(t=>!t.parent_id&&(!t.deleted_at || (tab==='team'&&(t.answers.length||visibleSlots(t).length))));
  }
  function selectVisibleTask(selectId){
    const roots=taskRoots();
    const current=task();
    if(!selectId&&current&&roots.includes(parentTask(current))&&(!current.deleted_at||current.answers.length))return;
    const now=Date.now();
    const next=roots.findLast(t=>{const slot=preferredSlot(t,now);return canSubmit(slot,now)&&!mine(slot);});
    const selected=roots.find(t=>t.id===selectId)||(tab==='log'?roots.at(-1):(next||roots.at(-1)));
    taskId=preferredSlot(selected,now)?.id;
    peerId=null;
  }
  function draft(){
    if(!drafts.has(taskId)) {
      const answer = mine(task());
      drafts.set(taskId,{text:answer?.body||'',file:null,url:null,id:answer?.id||id(),change:id(),revision:answer?.revision||null,removeFile:false,editing:false});
    }
    return drafts.get(taskId);
  }
  function clearDraft(d){if(d?.url) URL.revokeObjectURL(d.url);}
  function stopMic(){
    micTicket++;
    if(recorder){recorder.onstop=null;if(recorder.state!=='inactive') recorder.stop();recorder=null;}
    mic?.getTracks().forEach(t=>t.stop());mic=null;
  }
  async function rpc(action,data={}){
    const res=await MONC.sb.rpc('study_room',{p_room:roomId,p_action:action,p_data:data});
    if(res.error) throw res.error;
    return res.data;
  }
  function human(e){
    const s=`${e?.message||''} ${e?.code||''}`;
    if(/task_not_editable/.test(s))return '이 과제를 수정할 권한이 없습니다.';
    if(/forbidden|login_required|42501/.test(s))return '이 스터디의 승인된 참여자만 이용할 수 있습니다.';
    if(/schedule_has_answers/.test(s))return '이미 제출한 회차가 있어요. 그 회차가 포함되도록 일정이나 횟수를 설정해 주세요.';
    if(/schedule_weekdays/.test(s))return '제출할 요일을 선택해 주세요.';
    if(/schedule_no_days/.test(s))return '설정한 기간에 선택한 요일이 없어요. 날짜나 요일을 바꿔 주세요.';
    if(/schedule_period/.test(s))return '종료일은 시작일 이후로, 제출 기간은 366일 이내로 설정해 주세요.';
    if(/schedule_count/.test(s))return '목표 제출 횟수를 1~100회로 입력해 주세요.';
    if(/schedule_invalid|22007|22008/.test(s))return '제출 시작일, 종료일과 마감 시각을 확인해 주세요.';
    if(/task_deleted/.test(s))return '삭제된 과제입니다. 새로고침하면 과제 목록을 다시 볼 수 있습니다.';
    if(/archived_submission/.test(s))return '기존 제출 기록이에요. 과제의 새 제출 회차를 선택해 주세요.';
    if(/submission_not_open/.test(s))return '아직 제출을 시작할 수 없는 회차입니다.';
    if(/deadline/.test(s))return '제출 마감 시간이 지났습니다.';
    if(/already_submitted|duplicate key/.test(s))return '제출된 답변이 있습니다. 새로고침해서 확인해 주세요.';
    if(/changed/.test(s))return '다른 화면에서 제출을 변경했습니다. 새로고침해서 확인해 주세요.';
    if(/format/.test(s))return '지원하는 사진, 영상, 녹음 또는 문서 파일을 선택해 주세요.';
    if(/size/.test(s))return '40MB 이하의 파일을 선택해 주세요.';
    return e?.userMessage||'처리하지 못했습니다. 연결을 확인한 뒤 다시 시도해 주세요.';
  }
  async function refresh(selectId, initial = false){
    const requestedView = viewKey;
    const data=await rpc('read',{scheduled:true,task_archive:true});
    if(!started || requestedView !== viewKey)return false;
    if(initial&&data.role!=='observer'){
      try{monstudyKind=(await personalNotes('kind'))?.kind;}catch{monstudyKind=null;}
      if(!started||requestedView!==viewKey)return false;
    }
    room=data;
    if(!canPractice() && weeklyPanel){weeklyPanel.lock();weeklyPanel=null;}
    if(initial && canPractice() && !fromToday && !fromLog)tab='weekly';
    tasksById.clear();slotsByTask.clear();
    for(const t of room.tasks) {
      tasksById.set(t.id,t);
      if(t.parent_id) {
        if(!slotsByTask.has(t.parent_id)) slotsByTask.set(t.parent_id,[]);
        slotsByTask.get(t.parent_id).push(t);
      }
    }
    for(const [draftId,pending] of drafts) {
      if(!tasksById.has(draftId)||tasksById.get(draftId).deleted_at) {clearDraft(pending);drafts.delete(draftId);}
    }
    if(room.role==='observer' && tab==='log')tab='team';
    const saved = navigation.state?.studyRoom;
    if (initial && saved?.roomId === roomId && Object.hasOwn(canPractice()?weeklyTabs:tabs, saved.tab)) {
      restoreView(saved);
      return true;
    }
    if (initial && fromToday && room.role!=='observer') {
      const target=tasksById.get(params.get('task')), answer=target && mine(target);
      const feedback=params.has('answer');
      if (target && (feedback ? answer?.id===params.get('answer') : !target.deleted_at && !target.repetition)) {
        taskId=target.id;
        tab=feedback?'team':'task';
        peerId=feedback?answer.id:null;
        render();
        if(feedback)requestAnimationFrame(()=>root.querySelector('.note')?.scrollIntoView({block:'center'}));
        return true;
      }
      error='이 항목은 더 이상 열 수 없습니다. 스터디에서 최신 내용을 확인해 주세요.';
    }
    selectVisibleTask(selectId);
    render();
    return true;
  }
  function notice(text){return `<p role="status">${esc(text)}</p>`;}
  function receivedNotes(before){
    const earlier=before?room.tasks.slice(0,room.tasks.indexOf(before)):room.tasks;
    return earlier.flatMap(t=>{
      const parent=parentTask(t);
      const label=parent.repetition?`${taskName(parent)} · ${slotName(t,parent)}`:taskName(t);
      const a=mine(t);
      return (a?.notes||[]).map((n,i)=>({...n,task:label,last:i===a.notes.length-1?a.id:null,total:a.notes.length}));
    });
  }
  function notes(list,ownAnswer){
    return list.map((n,i)=>{
      const last=n.last || (i===list.length-1 && ownAnswer);
      return `<div class="note"${last?` data-seen="${esc(last)}" data-total="${n.total||list.length}"`:''}><b>${esc(n.name)}</b>${n.task?` · ${esc(n.task)}`:''}<p>${esc(n.body)}</p></div>`;
    }).join('');
  }
  const seenCounts=new Map();
  const visibleFeedback=window.IntersectionObserver && new IntersectionObserver(entries=>{
    for(const entry of entries) {
      if(!entry.isIntersecting || !entry.target.isConnected || document.hidden)continue;
      const {seen,total}=entry.target.dataset;
      if(seenCounts.get(seen)===total)continue;
      seenCounts.set(seen,total);
      MONC.sb.rpc('read_study_feedback',{p_answer:seen,p_count:Number(total)})
        .then(({error})=>{if(error)seenCounts.delete(seen);},()=>seenCounts.delete(seen));
    }
  });
  function attachment(file, action='read'){
    const label = /^(audio|video)\//.test(file.mime) ? '재생' : '열기';
    return `<div class="feed-attachment" data-asset="${esc(file.id)}" data-action="${action}" data-mime="${esc(file.mime)}" data-name="${esc(file.name)}">
      ${button('file-open',`<span>${esc(file.name)}</span><b>${label}</b>`,`data-id="${esc(file.id)}" aria-label="${esc(file.name)} ${label}"`)}<div class="media"></div></div>`;
  }
  function asset(a){
    return (a.body ? `<p class="answer">${esc(a.body)}</p>` : '') +
      (a.file_name ? attachment({id:a.id,name:a.file_name,mime:a.mime}) : '');
  }
  function homework(t){
    if(room.role==='observer')return notice('관리자 계정으로 보고 있습니다. 팀원 답변에서 제출물과 피드백을 확인할 수 있습니다.');
    const a=mine(t), open=canSubmit(t);
    if(a && (!open || !drafts.get(t.id)?.editing))return `<h3>내 제출물</h3>${asset(a)}
      ${open?`<div class="actions">${button('edit-answer','제출 수정')}</div>`:notice(t.repetition?'반복 설정 전의 제출 기록입니다.':'제출 수정 기간이 지났습니다.')}
      <hr><h3>받은 피드백</h3>${notes(a.notes,a.id)||notice('팀원의 첫 피드백을 기다리고 있어요.')}`;
    if(t.repetition)return notice('이 회차에 남긴 기존 제출이 없습니다.');
    if(t.opens&&Date.parse(t.opens)>Date.now())return notice(`${fmt(t.opens)}부터 제출할 수 있습니다.`);
    if(!open)return notice('제출이 마감되었습니다.');
    const d=draft(),previous=receivedNotes(t).at(-1);
    const tip=previous&&!a?`<blockquote><b>이전 과제에서 받은 피드백</b><p>${esc(previous.body)}</p></blockquote>`:'';
    const filename=d.file?.name||(!d.removeFile?a?.file_name:null);
    return `${tip}${canPractice()?button('use-week','내 주차별 기록에서 가져오기'):''}<label>답변<textarea id="body" enterkeyhint="enter" maxlength="10000" rows="4" placeholder="답변을 적거나 영상·녹음을 첨부해 주세요.">${esc(d.text)}</textarea></label>
      <div class="actions answer-tools"><label>${filename?'파일 바꾸기':tab==='team'?'영상·파일 첨부':'파일 첨부'}<input id="upload" type="file" ${recorder?'disabled':''}
        aria-describedby="answer-file-limit" accept="audio/*,video/*,.png,.jpg,.jpeg,.webp,.gif,.avif,.heic,.heif,.pdf,.docx,.hwp,.hwpx,.txt"></label>
        ${button(recorder?'stop':'record',recorder?'녹음 마치기':'직접 녹음')}</div>
      <p id="answer-file-limit" class="muted">파일 1개 · 40MB가 넘는 영상은 자동 압축합니다. 그 외 파일은 최대 40MB입니다.</p>
      ${filename?`<div class="answer-file"><span>${esc(filename)}</span>${button('remove-answer-file','첨부 제거',recorder?'disabled':'')}</div>`:''}
      ${d.file?.type.startsWith('audio/')?`<audio controls controlslist="nodownload" src="${esc(d.url)}"></audio>`:''}
      <p id="submit-progress" role="status" hidden></p><button type="button" id="cancel-compression" hidden>압축 취소</button>
      <div class="actions">${a?button('cancel-answer','취소'):''}${button('send',a?'변경 저장':'과제 제출',`class="primary" ${recorder?'disabled':''}`)}</div>`;
  }
  function panel(t,parent){
    if(tab==='log'){
      const list=receivedNotes();
      return `<h2>받은 피드백</h2>${list.length?`<p>${list.length}개</p>${notes(list)}`:notice('내 과제에 팀원이 남긴 피드백을 모아 볼 수 있습니다.')}`;
    }
    if(!t)return notice('아직 올라온 과제가 없습니다.');
    if(tab==='task')return `<h2>${esc(taskName(parent))}</h2>
      <p class="muted">${esc(t.author?`${t.author} · `:'')}${t.repetition?'기존 제출 기록':`${esc(fmt(t.due))} 마감`}</p>
      ${parent.editable?`<div class="actions">${button('edit','과제 수정')}${canDelete(parent)?button('delete-task','과제 삭제','class="task-danger"'):''}</div>`:''}
      <p class="task-content">${esc(t.question)}</p><hr>${homework(t)}`;
    const canAnswer=room.role!=='observer'&&canSubmit(t);
    if(canAnswer&&teamAnswer)return `<div class="actions">${button('close-team-answer','목록으로','aria-label="팀원 답변 목록으로"')}</div>
      <h2 id="team-answer-heading" tabindex="-1">${esc(taskName(parent))}</h2>${homework(t)}`;
    const teamHeader=`<div class="team-answer-head"><h2>팀원 답변</h2>
      ${canAnswer?button('open-team-answer',mine(t)?'내 답변 수정':'내 답변 올리기','class="primary"'):''}</div>`;
    const a=t.answers.find(a=>a.id===peerId)||t.answers.find(a=>!a.mine)||t.answers[0];
    if(!a)return teamHeader+notice('이 과제에 제출한 답변이 없습니다.');
    peerId=a.id;
    return `${teamHeader}<label>확인할 답변<select id="peer">${t.answers.map(v=>`<option value="${esc(v.id)}" ${v.id===a.id?'selected':''}>${esc(v.name)}${v.mine?' (나)':''}</option>`).join('')}</select></label>
      ${asset(a)}<hr><h3>피드백</h3>${notes(a.notes,a.mine&&a.id)||notice('아직 남긴 피드백이 없습니다.')}
      ${room.role!=='observer'&&!a.mine&&room.status!=='ended'&&!t.deleted_at?`<form id="note" data-answer="${esc(a.id)}"><label>이 답변에서 어떤 점이 궁금했나요?<textarea name="body" enterkeyhint="enter" data-limit="300" required>${esc(noteDrafts.get(a.id)?.text)}</textarea></label><p role="alert"></p><button class="primary">피드백 남기기</button></form>`:''}`;
  }
  function taskChooser(t,parent){
    if(!t||tab==='log')return '';
    const roots=taskRoots();
    const archive=parent.deleted_at?`<p class="muted">${esc(taskName(parent))} · 삭제된 과제의 제출 기록</p>`:'';
    const choices=roots.length>1?`<label for="task-select">과제 선택</label><select id="task-select">${[...roots].reverse().map(item=>`<option value="${esc(item.id)}"${item.id===parent.id?' selected':''}>${esc(taskName(item))}${item.deleted_at?' · 삭제됨':''}</option>`).join('')}</select>`:'';
    if(!parent.repetition) return choices||archive?`<div class="task-select">${choices}${archive}</div>`:'';
    const slots=visibleSlots(parent);
    const entries=parent.answers.length?[...slots,parent]:slots;
    const entriesHTML=entries.map(slot=>`<option value="${esc(slot.id)}"${slot.id===t.id?' selected':''}>${esc(slotName(slot,parent))}${slot.parent_id&&mine(slot)?' · 제출 완료':''}</option>`).join('');
    const progress=room.role==='observer'||parent.deleted_at?'':`<p class="task-progress" aria-live="polite">${slots.filter(mine).length}/${slots.length}회 완료</p>`;
    return `<div class="task-select">${choices}${archive}<label for="slot-select">제출 회차</label><select id="slot-select">${entriesHTML}</select>${progress}</div>`;
  }
  function render(){
    if(!room)return;
    if(tab==='weekly'&&!canPractice())tab='feed';
    const t=task(),parent=t&&parentTask(t),ongoing=room.status!=='ended',canPost=room.role!=='observer'&&ongoing;
    const roleLabel = room.role==='observer' ? '관리자' : room.role==='owner' ? (monstudyKind==='deck'?'담당 선생님':'조장') : '팀원';
    const createTask=tab==='task'&&canPost?`<div class="actions">${button('add','과제 올리기')}</div>`:'';
    root.innerHTML=`<header${tab==='board'||tab==='feed'?' class="room-board-header"':''}><div class="wrap">${back}<h1>${esc(room.title)}</h1>
      <p class="muted">${roleLabel} · ${monstudyKind==='deck'?'학생 '+Math.max(0,room.members.length-1):room.members.length}명 참여 · ${esc(room.schedule)}</p>
      <nav class="tabs${canPractice()?' weekly-tabs':''}" aria-label="스터디 메뉴">${Object.entries(canPractice()?weeklyTabs:tabs).filter(([k])=>k!=='log'||room.role!=='observer').map(([k,v])=>button('tab',v,`data-tab="${k}" ${tab===k?'aria-current="page"':''}`)).join('')}</nav></div></header>
      ${tab==='weekly'?'':tab==='feed'?`<section class="wrap board" aria-label="전체 글" id="study-feed"><div role="alert" id="error">${esc(error)}</div>${message?notice(message):''}<div id="feed-content"></div></section>`:
      tab==='board'?'<section class="wrap board" aria-label="팀 게시판" id="study-board"></section>':`<div class="wrap content${tab==='log'?' feedback-content':''}"><section class="sheet"><div role="alert" id="error">${esc(error)}</div>${message?notice(message):''}
      ${tab==='team'&&feedSource&&!teamAnswer?button('feed-back','‹ 전체 글로','class="feed-back"'):''}
      ${createTask}
      ${taskChooser(t,parent)}
      ${panel(t,parent)}</section>
      ${tab!=='log'?`<aside><h3>모임 안내</h3><p>${esc(t?.notice||'등록된 공지가 없습니다.')}</p>${t?`<hr><h3>팀 제출 현황</h3><p>${t.answers.filter(a=>room.members.some(m=>m.id===a.member)).length} / ${room.members.length}명</p>
      ${room.role==='owner'&&ongoing?`<ul class="roster">${room.members.map(m=>`<li><span>${esc(m.name)}</span><b>${t.answers.some(a=>a.member===m.id)?'제출':'미제출'}</b></li>`).join('')}</ul>`:''}`:''}</aside>`:''}</div>`}`;
    if(tab==='weekly'){
      weeklyPanel ||= monstudyKind==='deck'?window.createAnswerDeck(roomId):window.createMonstudy(roomId);
      weeklyPanel.show();
    }else weeklyPanel?.hide();
    if(tab==='board')board.mount(document.getElementById('study-board'),room,boardPostId,!!feedSource);
    if(tab==='feed')feed.mount(document.getElementById('feed-content'),room,board.feedWriteButton(room));
    visibleFeedback?.disconnect();
    root.querySelectorAll('[data-seen]').forEach(node=>visibleFeedback?.observe(node));
    rememberView();
  }
  function pickFile(file){
    if(!file)return;
    if(!file.size||file.size>StudyRoomFiles.limit&&!StudyRoomFiles.isVideo(file))throw {userMessage:'빈 파일은 올릴 수 없으며, 영상 외 첨부는 최대 40MB입니다.'};
    const d=draft();clearDraft(d);d.file=file;d.url=URL.createObjectURL(file);d.removeFile=false;render();
  }
  async function record(){
    if(!window.MediaRecorder||!navigator.mediaDevices?.getUserMedia)throw {userMessage:'이 브라우저에서 직접 녹음할 수 없습니다. 파일 첨부를 이용해 주세요.'};
    const ticket=++micTicket;
    let media;
    try{media=await navigator.mediaDevices.getUserMedia({audio:true});}catch{throw {userMessage:'마이크 권한을 허용하거나 파일 첨부를 이용해 주세요.'};}
    if(ticket!==micTicket){media.getTracks().forEach(t=>t.stop());return;}
    mic=media;
    try{
      const r=new MediaRecorder(mic);const parts=[];recorder=r;
      r.ondataavailable=e=>{if(e.data.size)parts.push(e.data)};
      r.onstop=()=>{const type=r.mimeType||'audio/webm';stopMic();try{pickFile(new File(parts,'면접 답변.'+(type.includes('mp4')?'m4a':'webm'),{type}));}catch(e){error=human(e);render();}};
      r.start();render();
    }catch(e){stopMic();throw e;}
  }
  async function fileCall(body){
    const {data,error:fail}=await MONC.sb.functions.invoke('study-room-file',{body});
    if(fail||!data?.ok){
      const detail=await fail?.context?.json?.().catch(()=>null);
      throw {code:fail?.context?.status===413?'size':detail?.code,userMessage:'첨부를 처리하지 못했습니다. 잠시 후 다시 시도해 주세요.'};
    }
    return data;
  }
  async function saveAnswer(control){
    const sendingFrom = viewKey;
    const d=draft(),t=task(),body=d.text.trim(),existing=mine(t);
    if(!body&&!d.file&&(d.removeFile||!existing?.file_name))throw {userMessage:'답변을 입력하거나 파일을 첨부해 주세요.'};
    const payload={id:d.id,task:t.id,body,revision:d.revision,change:d.change};
    const progress=root.querySelector('#submit-progress');
    const fields = [...root.querySelectorAll('#body,#upload,#task-select,#slot-select,.answer-tools button,[data-cmd=remove-answer-file],[data-cmd=cancel-answer]')];
    fields.forEach(field => field.disabled = true);
    root.querySelector('#error').textContent='';
    control.disabled=true;progress.hidden=false;progress.textContent='제출물을 저장하고 있습니다.';
    try{
      if(d.file){
        await StudyRoomFiles.upload([d.file], StudyRoomFiles.limit, progress, root.querySelector('#cancel-compression'), sessionScope.signal, ([file])=>{
          const fd=new FormData();fd.set('action','answer-save');fd.set('room',roomId);fd.set('file',file);
          for(const [key,value] of Object.entries(payload))if(value!==null)fd.set(key,value);
          return fileCall(fd);
        });
      }else await rpc('save-answer',{...payload,remove_file:d.removeFile});
      window.reportOperation?.('answer',t.id,'ok');
      clearDraft(d);drafts.delete(t.id);
      if(!started)return;
      feed.invalidate(true);
      if (sendingFrom !== viewKey) {await refresh();return;}
      teamAnswer=false;feedSource=null;boardPostId=null;tab='feed';
      message=existing?'제출물을 수정했습니다.':'과제를 제출했습니다.';
      try {await refresh();}
      catch (failure) {render();throw failure;}
      root.querySelector('[aria-current=page]')?.focus();
    }catch(failure) {
      if(drafts.get(t.id)===d) StudyRoomFiles.reportFailure('answer',t.id,d.file?[d.file]:[],failure);
      throw failure;
    }finally{fields.forEach(field => field.disabled = false);control.disabled=false;progress.hidden=true;}
  }
  function showEditor(edit){
    const t=edit?parentTask(task()):null;editId=t?.id;requestId=editId||id();
    form.querySelector('h2').textContent=edit?'과제 수정':'과제 올리기';
    editorDelete.hidden=!canDelete(t);
    form.elements.title.value=t?.title||'';form.elements.question.value=t?.question||'';form.elements.notice.value=t?.notice||'';
    form.elements.due.value=t?new Date(Date.parse(t.due)+9*3600000).toISOString().slice(0,16):'';
    const repetition=t?.repetition;
    document.getElementById('task-submission-mode').hidden=!room.assignment_scheduling;
    form.elements.submission_mode.value=repetition?.mode||'single';
    form.elements.start.value=repetition?.start||new Date().toLocaleDateString('sv-SE',{timeZone:'Asia/Seoul'});
    form.elements.end.value=repetition?.end||'';
    form.elements.time.value=repetition?.time||'23:59';
    form.elements.count.value=repetition?.count||'3';
    const selectedDays=repetition?.weekdays||[1,2,3,4,5];
    for(const day of form.querySelectorAll('[name=weekdays]')) day.checked=selectedDays.includes(Number(day.value));
    document.getElementById('task-previous-answers').hidden=!t?.answers.length;
    updateEditorMode();
    form.querySelector('[data-error]').textContent='';showDialog(editor);
  }
  function showDeleteTask(parent){
    if(!canDelete(parent))return;
    deleteId=parent.id;
    deleteForm.querySelector('[data-task-delete-name]').textContent=taskName(parent);
    deleteForm.querySelector('[data-task-delete-description]').textContent=parent.repetition
      ? '과제와 모든 회차가 목록에서 사라지고 새 제출이 마감됩니다. 기존 제출과 피드백은 계속 볼 수 있습니다.'
      : '과제가 목록에서 사라지고 새 제출이 마감됩니다. 기존 제출과 피드백은 계속 볼 수 있습니다.';
    deleteForm.querySelector('[role=alert]').textContent='';
    showDialog(taskConfirm);
  }
  function updateEditorMode(){
    const mode=form.elements.submission_mode.value;
    const single=mode==='single',weekdays=mode==='weekdays',count=mode==='count';
    document.getElementById('task-single-due').hidden=!single;
    form.elements.due.disabled=!single;
    repeatFields.hidden=repeatFields.disabled=single;
    weekdayFields.hidden=weekdayFields.disabled=!weekdays;
    document.getElementById('task-target-count').hidden=!count;
    form.elements.count.disabled=!count;
    document.getElementById('task-repeat-time-label').textContent=count?'종료일 마감 시각':'하루 마감 시각';
  }
  form.elements.submission_mode.addEventListener('change',updateEditorMode);
  async function run(fn){
    if(busy)return;busy=true;error='';message='';
    try{await fn();}catch(e){
      error=human(e);
      const target=taskConfirm.open?deleteForm.querySelector('[role=alert]'):editor.open?form.querySelector('[data-error]'):document.getElementById('error');
      if(target)target.textContent=error;
    }
    finally{busy=false;}
  }
  root.addEventListener('click',e=>{
    const b=e.target.closest('[data-cmd]');if(!b||!room)return;
    run(async()=>{
      const cmd=b.dataset.cmd;
      if(cmd==='tab'){
        if (tab===b.dataset.tab && !boardPostId && !teamAnswer && !feedSource) return;
        if (tab===b.dataset.tab && (teamAnswer || boardPostId && !feedSource)) {navigation.back();return;}
        pushView();
        stopMic();
        teamAnswer=false;
        feedSource=null;
        boardPostId=null;
        if(b.dataset.tab==='feed')feed.invalidate();
        tab=b.dataset.tab;
        rememberView(0);
        if(['team','task','log'].includes(tab)){
          try {if (!await refresh()) return;}
          catch(failure) {selectVisibleTask();render();throw failure;}
        } else {selectVisibleTask();render();}
        root.querySelector('[aria-current=page]')?.focus();return;
      }
      if(cmd==='use-week'&&canPractice()){
        const target=taskId, key=viewKey;
        const rows=await personalNotes('answers');
        if(!started||taskId!==target||viewKey!==key||!b.isConnected)return;
        const choices=rows;
        const picker=document.createElement('dialog');
        picker.style.cssText='max-width:min(440px,90vw);border:1px solid #dde4ec;border-radius:16px;padding:20px;color:inherit';
        picker.innerHTML='<h3>팀 과제로 가져올 답변</h3><p>내 답변만 작성 칸에 추가됩니다. 수정 후 과제 제출을 눌러야 팀에 공개됩니다.</p>'+
          choices.map((n,i)=>'<button type="button" style="width:100%;text-align:left;margin-bottom:8px" data-index="'+i+'">'+n.week+'주차 · '+esc(n.content.slice(0,65))+'</button>').join('')+
          (!choices.length?'<p>주차별 연습에서 내 아카이브에 저장한 답변이 여기에 표시됩니다.</p>':'')+'<button type="button">닫기</button>';
        root.append(picker);picker.onclose=()=>picker.remove();
        picker.onclick=e=>{
          const choice=e.target.closest('button');if(!choice)return;
          const selected=choices[choice.dataset.index];
          picker.close();
          if(!selected||taskId!==target||viewKey!==key||!canSubmit(task()))return;
          const field=document.getElementById('body');if(!field)return;
          const text=[field.value,selected.content].filter(Boolean).join('\n\n');
          if(text.length>field.maxLength){alert('답변이 10,000자를 넘어 추가하지 못했습니다.');return;}
          field.value=text;field.dispatchEvent(new Event('input',{bubbles:true}));field.focus();
        };
        picker.showModal();return;
      }
      if(cmd==='feed-write'){board.writeFromFeed(room);return;}
      if(cmd==='feed-back'){navigation.back();return;}
      if(cmd==='feed-detail'){
        const {kind,id,task:sourceTask}=b.dataset;
        if(kind==='answer'){
          if (!await refresh()) return;
          if(!tasksById.get(sourceTask)?.answers.some(a=>a.id===id))throw {userMessage:'이 제출물을 찾을 수 없습니다. 전체 글을 새로고침해 주세요.'};
        }
        pushView();
        if(kind==='answer'){
          tab='team';taskId=sourceTask;peerId=id;teamAnswer=false;
        }else {tab='board';boardPostId=id;}
        feedSource={kind,id};render();
        if(kind==='answer')root.querySelector('.feed-back')?.focus();
        return;
      }
      if(cmd==='record')await record();
      if(cmd==='stop'&&recorder?.state==='recording')recorder.stop();
      if(cmd==='open-team-answer'&&tab==='team'&&room.role!=='observer'&&canSubmit(task())){
        pushView();
        teamAnswer=true;draft().editing=true;render();root.querySelector('#team-answer-heading')?.focus();
      }
      if(cmd==='close-team-answer')navigation.back();
      if(cmd==='edit-answer'){pushView();draft().editing=true;render();root.querySelector('#body')?.focus();}
      if(cmd==='cancel-answer'){stopMic();clearDraft(drafts.get(taskId));drafts.delete(taskId);navigation.back();}
      if(cmd==='remove-answer-file'){
        const d=draft();clearDraft(d);d.file=d.url=null;d.removeFile=true;render();
      }
      if(cmd==='send')await saveAnswer(b);
      if(cmd==='add'||cmd==='edit')showEditor(cmd==='edit');
      if(cmd==='delete-task')showDeleteTask(parentTask(task()));
      if(cmd==='file-open'){
        const asset=b.closest('[data-asset]'), {action,mime,name}=asset.dataset;
        const args={action,room:roomId,id:b.dataset.id};
        const box=asset.querySelector('.media');
        const media=mime.startsWith('audio/')?'audio':mime.startsWith('video/')?'video':mime.startsWith('image/')?'img':null;
        if(media){
          const {url}=await fileCall(args);
          if(!box.isConnected)return;
          const node=document.createElement(media);node.src=url;
          if(media==='img'){node.className='asset-image';node.alt=name;}
          else{
            node.controls=true;node.playsInline=true;node.preload='none';node.setAttribute('controlslist','nodownload');
            node.addEventListener('contextmenu',event=>event.preventDefault());
          }
          box.replaceChildren(node);
          if(media!=='img'){node.play().catch(()=>{});return;}
        }
        const signed=await fileCall({...args,download:true});
        if(!box.isConnected)return;
        const link=document.createElement('a');link.href=signed.url;link.textContent='파일 다운로드';if(!media)box.replaceChildren();box.append(link);
      }
    });
  });
  for (const title of [form.elements.title, document.getElementById('board-post-title')]) {
    title.addEventListener('keydown', event => {
      if (event.key !== 'Enter' || event.isComposing || event.keyCode === 229) return;
      event.preventDefault();
      title.form.querySelector('textarea').focus();
    });
  }
  function checkLength(field) {
    const limit=Number(field.dataset.limit);
    const length=Array.from(field.value).length;
    const warning=length>limit ? `${limit}자까지 등록할 수 있습니다. ${length-limit}자를 줄여 주세요.` : '';
    field.setCustomValidity(warning);
    field.form.querySelector('[role=alert]').textContent=warning;
    return !warning;
  }
  root.addEventListener('submit',event=>{
    const field=event.target.querySelector('textarea[data-limit]');
    if (!field || checkLength(field)) return;
    event.preventDefault();
    event.stopPropagation();
    field.reportValidity();
  },true);
  root.addEventListener('input',e=>{
    const field=e.target;
    if(field.id==='body')draft().text=field.value;
    if(field.form?.id==='note'){
      const answer = field.form.dataset.answer;
      const pending = noteDrafts.get(answer);
      noteDrafts.set(answer,{text:field.value,request:pending?.request,submitted:pending?.submitted});
    }
    if(field.dataset.limit) checkLength(field);
  });
  root.addEventListener('change',e=>{
    if((e.target.id==='task-select'||e.target.id==='slot-select')&&!busy){
      stopMic();
      teamAnswer=false;
      const chosen=tasksById.get(e.target.value);
      taskId=(e.target.id==='task-select'?preferredSlot(chosen):chosen)?.id;
      peerId=null;render();root.querySelector('#'+e.target.id)?.focus();
    }
    if(e.target.id==='peer'&&!busy){peerId=e.target.value;render();}
    if(e.target.id==='upload')run(()=>pickFile(e.target.files[0]));
  });
  root.addEventListener('submit',e=>{
    if(e.target.id!=='note')return;e.preventDefault();
    const f=e.target, field=f.elements.body, body=field.value.trim();
    const answer=f.dataset.answer, result=f.querySelector('[role=alert]');
    if (!body) {result.textContent='피드백을 입력해 주세요.';field.focus();return;}
    if (busy) {result.textContent='이전 작업이 끝나면 다시 눌러 주세요.';return;}
    const pending=noteDrafts.get(answer) || {text:field.value};
    if (pending.submitted!==body) pending.request=id();
    pending.submitted=body;
    noteDrafts.set(answer,pending);
    run(async()=>{
      field.readOnly=true;
      f.querySelector('button').disabled=true;
      result.textContent='';
      try {
        await rpc('note',{id:pending.request,answer,body});
        window.reportOperation?.('note',answer,'ok');
      } catch(failure) {
        StudyRoomFiles.reportFailure('note',answer,[],failure);
        result.textContent=human(failure);
        return;
      } finally {
        field.readOnly=false;
        f.querySelector('button').disabled=false;
      }
      if (!started) return;
      if (noteDrafts.get(answer)===pending) noteDrafts.delete(answer);
      const saved = room.tasks.flatMap(item=>item.answers).find(item=>item.id===answer);
      if (saved) {
        saved.notes.push({name:room.members.find(member=>member.mine)?.name||'나',body});
        feed.updateReplies(answer,saved.notes.length);
      }
      if (!f.isConnected) return;
      message='피드백을 남겼습니다.';
      render();
      try {await refresh();}
      catch {message='피드백을 저장했습니다. 다른 팀원의 최신 피드백은 다시 열면 확인할 수 있습니다.';render();}
    });
  });
  editor.querySelector('[data-cmd=close]').onclick=()=>{if(!busy)editor.close()};
  editor.addEventListener('cancel',event=>{if(busy)event.preventDefault();});
  editorDelete.onclick=()=>run(()=>showDeleteTask(tasksById.get(editId)));
  deleteForm.querySelector('[data-task-delete-cancel]').onclick=()=>{if(!busy)taskConfirm.close();};
  taskConfirm.addEventListener('cancel',event=>{if(busy)event.preventDefault();});
  deleteForm.onsubmit=event=>{event.preventDefault();run(async()=>{
    const submit=deleteForm.querySelector('button.task-danger');
    submit.disabled=true;
    deleteForm.querySelector('[role=alert]').textContent='';
    try {
      await rpc('delete-task',{id:deleteId});
      taskConfirm.close();editor.close();message='과제를 삭제했습니다.';await refresh();
      (root.querySelector('#task-select, [data-cmd=add]')||root.querySelector('[aria-current=page]'))?.focus();
    } finally {submit.disabled=false;}
  });};
  form.onsubmit=e=>{e.preventDefault();run(async()=>{
    const question=form.elements.question.value.trim();if(!question)throw {userMessage:'과제 내용을 입력해 주세요.'};
    const mode=form.elements.submission_mode.value;
    const data={id:requestId,title:form.elements.title.value.trim(),question,notice:form.elements.notice.value.trim()};
    if(room.assignment_scheduling) data.schedule={mode};
    if(mode==='single') data.due=form.elements.due.value+':00+09:00';
    else {
      const {start,end,time,count}=form.elements;
      Object.assign(data.schedule,{start:start.value,end:end.value,time:time.value});
      if(mode==='count') data.schedule.count=Number(count.value);
      if(mode==='weekdays') data.schedule.weekdays=new FormData(form).getAll('weekdays').map(Number);
    }
    await rpc(editId?'edit-task':'create-task',data);
    editor.close();message='과제를 저장했습니다.';await refresh(requestId);
  });};
  function lock(){
    visibleFeedback?.disconnect();seenCounts.clear();
    weeklyPanel?.lock();weeklyPanel=null;monstudyKind=null;
    sessionScope.abort();feed.lock();feedSource=null;
    stopMic();for(const d of drafts.values())clearDraft(d);drafts.clear();noteDrafts.clear();started=false;room=null;editor.close();taskConfirm.close();board.lock();root.innerHTML='';
  }
  window.addEventListener('pagehide',lock);
  window.addEventListener('pageshow',e=>{if(e.persisted)location.reload();});
  async function start(){
    try{
      if(!/^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(roomId||''))throw {userMessage:'스터디 모집글에서 우리 스터디를 열어주세요.'};
      if(!await MONC.requireConsent())return;
      const session=await MONC.getSession();uid=session?.user.id;if(!uid)throw {userMessage:'로그인 후 이용해 주세요.'};
      started=true;MONC.sb.auth.onAuthStateChange((event,next)=>{if(started&&next?.user.id!==uid){lock();location.reload();}});
      await refresh(null,true);
    }catch(e){root.innerHTML=`<div class="wrap">${back}<p role="alert">${esc(human(e))}</p></div>`;}
  }
  start();
})();
