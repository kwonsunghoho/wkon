(function roomApp() {
  'use strict';
  const root = document.getElementById('room');
  const editor = document.getElementById('editor');
  const form = document.getElementById('task-form');
  const params = new URLSearchParams(location.search);
  const roomId = params.get('id');
  const fromLog = params.get('tab') === 'log';
  const backIcon = '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m14 18-6-6 6-6"/></svg>';
  const back = fromLog ? '<a class="back" href="mypage.html#sec-study-log">마이페이지 · 내 기록</a>' : `<a class="back" href="community.html?view=study&amp;id=${encodeURIComponent(roomId||'')}">${backIcon}모집글</a>`;
  const esc = v => String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const id = () => crypto.randomUUID();
  const tabs = {board:'팀 게시판',task:'과제',team:'팀원 답변',log:'받은 피드백'};
  const fmt = s => new Date(s).toLocaleString('ko-KR',{timeZone:'Asia/Seoul',month:'long',day:'numeric',hour:'2-digit',minute:'2-digit',hour12:false});
  const board = window.createStudyRoomBoard({roomId,esc,fmt});
  const button = (cmd,label,attrs='') => `<button type="button" data-cmd="${cmd}" ${attrs}>${label}</button>`;
  const drafts = new Map();
  let uid, room, taskId, tab=fromLog?'log':'board', peerId, editId, requestId, busy=false, recorder, mic, micTicket=0;
  let message='', error='', started=false;
  const task = () => room.tasks.find(t=>t.id===taskId);
  const taskName = t => t.title || `과제 ${t.week}`;
  const mine = t => t?.answers.find(a=>a.mine);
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
    if(/deadline/.test(s))return '제출 마감 시간이 지났습니다.';
    if(/already_submitted|duplicate key/.test(s))return '제출된 답변이 있습니다. 새로고침해서 확인해 주세요.';
    if(/changed/.test(s))return '다른 화면에서 제출을 변경했습니다. 새로고침해서 확인해 주세요.';
    if(/format/.test(s))return '지원하는 사진, 영상, 녹음 또는 문서 파일을 선택해 주세요.';
    if(/size/.test(s))return '40MB 이하의 파일을 선택해 주세요.';
    return e?.userMessage||'처리하지 못했습니다. 연결을 확인한 뒤 다시 시도해 주세요.';
  }
  async function refresh(){
    const data=await rpc('read');
    if(!started)return;
    room=data;
    if(room.role==='observer' && tab==='log')tab='team';
    if(!task()){
      const next=room.tasks.findLast(t=>!mine(t)&&Date.parse(t.due)>Date.now());
      const latest=room.tasks.at(-1);
      taskId=(tab==='log'?latest:(next||latest))?.id;
    }
    render();
  }
  function notice(text){return `<p role="status">${esc(text)}</p>`;}
  function history(before=Infinity){
    return room.tasks.filter(t=>t.week<before).flatMap(t=>(mine(t)?.notes||[]).map(n=>({...n,task:taskName(t)})));
  }
  function notes(list){
    return list.map(n=>`<div class="note"><b>${esc(n.name)}</b>${n.task?` · ${esc(n.task)}`:''}<p>${esc(n.body)}</p></div>`).join('');
  }
  function asset(a){
    const text = a.body ? `<p class="answer">${esc(a.body)}</p>` : '';
    const file = a.file_name ? `<div data-asset="${esc(a.id)}"><p>${esc(a.file_name)}</p><div class="actions">${button('file-open','첨부 열기',`data-id="${esc(a.id)}"`)}</div><div class="media"></div></div>` : '';
    return text+file;
  }
  function homework(t){
    if(room.role==='observer')return notice('관리자 열람 중입니다. 팀원 답변에서 제출물과 피드백을 확인할 수 있습니다.');
    const a=mine(t), open=room.status!=='ended' && Date.parse(t.due)>Date.now();
    if(a && (!open || !drafts.get(t.id)?.editing))return `<h3>내 제출물</h3>${asset(a)}
      ${open?`<div class="actions">${button('edit-answer','제출 수정')}</div>`:notice('제출 수정 기간이 지났습니다.')}
      <hr><h3>받은 피드백</h3>${notes(a.notes)||notice('팀원의 첫 피드백을 기다리고 있어요.')}`;
    if(!open)return notice('제출이 마감되었습니다.');
    const d=draft(),previous=history(t.week).at(-1);
    const tip=previous&&!a?`<blockquote><b>이전 과제에서 받은 피드백</b><p>${esc(previous.body)}</p></blockquote>`:'';
    const filename=d.file?.name||(!d.removeFile?a?.file_name:null);
    return `${tip}<h3>${a?'제출 수정':'과제 제출'}</h3>
      <label>답변<textarea id="body" maxlength="10000" rows="4" placeholder="답변을 적거나 영상·녹음을 첨부해 주세요.">${esc(d.text)}</textarea></label>
      <div class="actions answer-tools"><label>${filename?'파일 바꾸기':'파일 첨부'}<input id="upload" type="file" ${recorder?'disabled':''}
        aria-describedby="answer-file-limit" accept="audio/*,video/*,.png,.jpg,.jpeg,.webp,.gif,.avif,.heic,.heif,.pdf,.docx,.hwp,.hwpx,.txt"></label>
        ${button(recorder?'stop':'record',recorder?'녹음 마치기':'직접 녹음')}</div>
      <p id="answer-file-limit" class="muted">사진·영상·녹음·문서, 최대 40MB</p>
      ${filename?`<div class="answer-file"><span>${esc(filename)}</span>${button('remove-answer-file','첨부 제거',recorder?'disabled':'')}</div>`:''}
      ${d.file?.type.startsWith('audio/')?`<audio controls controlslist="nodownload" src="${esc(d.url)}"></audio>`:''}
      <p id="submit-progress" role="status" hidden></p>
      <div class="actions">${a?button('cancel-answer','취소'):''}${button('send',a?'변경 저장':'과제 제출',`class="primary" ${recorder?'disabled':''}`)}</div>`;
  }
  function panel(t){
    if(tab==='log'){
      const list=history();
      return `<h2>받은 피드백</h2>${list.length?`<p>${list.length}개</p>${notes(list)}`:notice('내 과제에 팀원이 남긴 피드백을 모아 볼 수 있습니다.')}`;
    }
    if(!t)return notice('아직 올라온 과제가 없습니다.');
    if(tab==='task')return `<h2>${esc(taskName(t))}</h2><p class="muted">${esc(t.author?`${t.author} · `:'')}${esc(fmt(t.due))} 마감</p><p class="task-content">${esc(t.question)}</p><hr>${homework(t)}`;
    const a=t.answers.find(a=>a.id===peerId)||t.answers.find(a=>!a.mine)||t.answers[0];
    if(!a)return '<h2>팀원 답변</h2>'+notice('이 과제에 제출한 답변이 없습니다.');
    peerId=a.id;
    return `<h2>팀원 답변</h2><label>확인할 답변<select id="peer">${t.answers.map(v=>`<option value="${esc(v.id)}" ${v.id===a.id?'selected':''}>${esc(v.name)}${v.mine?' (나)':''}</option>`).join('')}</select></label>
      ${asset(a)}<hr><h3>한 줄 피드백</h3>${notes(a.notes)||notice('아직 남긴 피드백이 없습니다.')}
      ${room.role!=='observer'&&!a.mine&&room.status!=='ended'?`<form id="note"><label>이 답변에서 어떤 점이 궁금했나요?<textarea name="body" maxlength="300" required></textarea></label><button class="primary">피드백 남기기</button></form>`:''}`;
  }
  function render(){
    if(!room)return;
    const t=task(),ongoing=room.status!=='ended',canPost=room.role!=='observer'&&ongoing;
    root.innerHTML=`<header${tab==='board'?' class="room-board-header"':''}><div class="wrap">${back}<h1>${esc(room.title)}</h1>
      <p class="muted">${room.members.length}명 참여 · ${esc(room.schedule)}</p>
      <nav class="tabs" aria-label="스터디 메뉴">${Object.entries(tabs).filter(([k])=>k!=='log'||room.role!=='observer').map(([k,v])=>button('tab',v,`data-tab="${k}" ${tab===k?'aria-current="page"':''}`)).join('')}</nav></div></header>
      ${tab==='board'?'<section class="wrap board" aria-label="팀 게시판" id="study-board"></section>':`<div class="wrap content${tab==='log'?' feedback-content':''}"><section class="sheet"><div role="alert" id="error">${esc(error)}</div>${message?notice(message):''}
      ${canPost&&tab==='task'?`<div class="actions">${button('add','과제 올리기')}${t?.editable?button('edit','과제 수정'):''}</div>`:''}
      ${t&&tab!=='log'&&room.tasks.length>1?`<div class="task-select"><label for="task-select">과제 선택</label><select id="task-select">${[...room.tasks].reverse().map(v=>`<option value="${esc(v.id)}"${v.id===taskId?' selected':''}>${esc(taskName(v))}</option>`).join('')}</select></div>`:''}
      ${panel(t)}</section>
      ${tab!=='log'?`<aside><h3>모임 안내</h3><p>${esc(t?.notice||'등록된 공지가 없습니다.')}</p>${t?`<hr><h3>팀 제출 현황</h3><p>${t.answers.filter(a=>room.members.some(m=>m.id===a.member)).length} / ${room.members.length}명</p>
      ${room.role==='owner'&&ongoing?`<ul class="roster">${room.members.map(m=>`<li><span>${esc(m.name)}</span><b>${t.answers.some(a=>a.member===m.id)?'제출':'미제출'}</b></li>`).join('')}</ul>`:''}`:''}</aside>`:''}</div>`}`;
    if(tab==='board')board.mount(document.getElementById('study-board'),room);
  }
  function pickFile(file){
    if(!file)return;
    if(!file.size||file.size>41943040)throw {userMessage:'1바이트 이상 40MB 이하의 파일을 선택해 주세요.'};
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
      throw {code:detail?.code,userMessage:'첨부를 처리하지 못했습니다. 잠시 후 다시 시도해 주세요.'};
    }
    return data;
  }
  async function saveAnswer(control){
    const d=draft(),t=task(),body=d.text.trim(),existing=mine(t);
    if(!body&&!d.file&&(d.removeFile||!existing?.file_name))throw {userMessage:'답변을 입력하거나 파일을 첨부해 주세요.'};
    const payload={id:d.id,task:t.id,body,revision:d.revision,change:d.change};
    const progress=root.querySelector('#submit-progress');
    control.disabled=true;progress.hidden=false;progress.textContent='제출물을 저장하고 있습니다.';
    try{
      if(d.file){
        const fd=new FormData();fd.set('action','answer-save');fd.set('room',roomId);fd.set('file',d.file);
        for(const [key,value] of Object.entries(payload))if(value!==null)fd.set(key,value);
        await fileCall(fd);
      }else await rpc('save-answer',{...payload,remove_file:d.removeFile});
      clearDraft(d);drafts.delete(t.id);message=existing?'제출물을 수정했습니다.':'과제를 제출했습니다.';await refresh();
    }finally{control.disabled=false;progress.hidden=true;}
  }
  function showEditor(edit){
    const t=edit?task():null;editId=t?.id;requestId=editId||id();
    form.querySelector('h2').textContent=edit?'과제 수정':'과제 올리기';
    form.elements.title.value=t?.title||'';form.elements.question.value=t?.question||'';form.elements.notice.value=t?.notice||'';
    form.elements.due.value=t?new Date(Date.parse(t.due)+9*3600000).toISOString().slice(0,16):'';
    form.querySelector('[data-error]').textContent='';editor.showModal();
  }
  async function run(fn){
    if(busy)return;busy=true;error='';message='';
    try{await fn();}catch(e){error=human(e);const target=editor.open?form.querySelector('[data-error]'):document.getElementById('error');if(target)target.textContent=error;}
    finally{busy=false;}
  }
  root.addEventListener('click',e=>{
    const b=e.target.closest('[data-cmd]');if(!b||!room)return;
    run(async()=>{
      const cmd=b.dataset.cmd;
      if(cmd==='tab'){
        stopMic();
        tab=b.dataset.tab;
        render();root.querySelector('[aria-current=page]')?.focus();return;
      }
      if(cmd==='record')await record();
      if(cmd==='stop'&&recorder?.state==='recording')recorder.stop();
      if(cmd==='edit-answer'){draft().editing=true;render();root.querySelector('#body')?.focus();}
      if(cmd==='cancel-answer'){stopMic();clearDraft(drafts.get(taskId));drafts.delete(taskId);render();}
      if(cmd==='remove-answer-file'){
        const d=draft();clearDraft(d);d.file=d.url=null;d.removeFile=true;render();
      }
      if(cmd==='send')await saveAnswer(b);
      if(cmd==='add'||cmd==='edit')showEditor(cmd==='edit');
      if(cmd==='file-open'){
        const a=task().answers.find(a=>a.id===b.dataset.id);
        const box=b.closest('[data-asset]').querySelector('.media');
        const media=a.mime.startsWith('audio/')?'audio':a.mime.startsWith('video/')?'video':a.mime.startsWith('image/')?'img':null;
        if(media){
          const {url}=await fileCall({action:'read',room:roomId,id:a.id});
          const node=document.createElement(media);node.src=url;
          if(media==='img'){node.className='asset-image';node.alt=a.file_name;}
          else{
            node.controls=true;node.preload='none';node.setAttribute('controlslist','nodownload');
            node.addEventListener('contextmenu',event=>event.preventDefault());
          }
          box.replaceChildren(node);
          if(media!=='img')return;
        }
        const signed=await fileCall({action:'read',room:roomId,id:a.id,download:true});
        const link=document.createElement('a');link.href=signed.url;link.textContent='파일 다운로드';if(!media)box.replaceChildren();box.append(link);
      }
    });
  });
  root.addEventListener('input',e=>{if(e.target.id==='body')draft().text=e.target.value;});
  root.addEventListener('change',e=>{
    if(e.target.id==='task-select'&&!busy){stopMic();taskId=e.target.value;peerId=null;render();root.querySelector('#task-select')?.focus();}
    if(e.target.id==='peer'&&!busy){peerId=e.target.value;render();}
    if(e.target.id==='upload')run(()=>pickFile(e.target.files[0]));
  });
  root.addEventListener('submit',e=>{
    if(e.target.id!=='note')return;e.preventDefault();
    const f=e.target,body=f.elements.body.value.trim();
    run(async()=>{if(!body)throw {userMessage:'피드백을 입력해 주세요.'};
      f.dataset.request||=id();await rpc('note',{id:f.dataset.request,answer:peerId,body});message='피드백을 남겼습니다.';await refresh();});
  });
  editor.querySelector('[data-cmd=close]').onclick=()=>{if(!busy)editor.close()};
  form.onsubmit=e=>{e.preventDefault();run(async()=>{
    const question=form.elements.question.value.trim();if(!question)throw {userMessage:'과제 내용을 입력해 주세요.'};
    await rpc(editId?'edit-task':'create-task',{id:requestId,title:form.elements.title.value.trim(),question,due:form.elements.due.value+':00+09:00',notice:form.elements.notice.value.trim()});
    taskId=requestId;editor.close();message='과제를 저장했습니다.';await refresh();
  });};
  function lock(){
    stopMic();for(const d of drafts.values())clearDraft(d);drafts.clear();started=false;room=null;editor.close();board.lock();root.innerHTML='';
  }
  window.addEventListener('pagehide',lock);
  window.addEventListener('pageshow',e=>{if(e.persisted)location.reload();});
  async function start(){
    try{
      if(!/^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(roomId||''))throw {userMessage:'스터디 모집글에서 우리 스터디를 열어주세요.'};
      if(!await MONC.requireConsent())return;
      const session=await MONC.getSession();uid=session?.user.id;if(!uid)throw {userMessage:'로그인 후 이용해 주세요.'};
      started=true;MONC.sb.auth.onAuthStateChange((event,next)=>{if(started&&next?.user.id!==uid){lock();location.reload();}});
      await refresh();
    }catch(e){root.innerHTML=`<div class="wrap">${back}<p role="alert">${esc(human(e))}</p></div>`;}
  }
  start();
})();
