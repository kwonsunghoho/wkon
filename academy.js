/* 과제 원문은 제출 버전으로 고정한다. 자동 저장은 초안만, 공개된 피드백은 수정하지 않는다. */
(function(){
  'use strict';
  const $=id=>document.getElementById(id), desk=$('academy').dataset.mode==='teacher';
  const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const labels={draft:'작성 중',submitted:'피드백 대기',revision_requested:'수정 요청',approved:'완료',image:'사진',text:'글',video:'영상',audio:'음성'};
  const date=s=>s?new Intl.DateTimeFormat('ko-KR',{timeZone:'Asia/Seoul',month:'long',day:'numeric',hour:'2-digit',minute:'2-digit'}).format(new Date(s)):'';
  const msg=(text,error=false,id='acMessage')=>{const el=$(id);if(el){el.textContent=text;el.classList.toggle('ac-error',error);}};
  let boot,user,offset=0,current=null,dirty=false,blocked=false,timer,saveTail=Promise.resolve(),uploadTicket=null,uploadedId=null,resumeUpload=null,recorder=null,recordStream=null,requestingMic=false,busyUpload=false,submitRequest=null;
  const friendly=e=>e.message==='use_admission'?'정규반 기존 결제자는 반 관리에서 학생 추가를, 신규 결제는 재학생 관리의 상담·결제를 이용하세요.':e.message==='linked_teacher'?'시간표에 배정된 강사입니다. 수업 담당을 해제할 수 없습니다.':/PGRST202|PGRST205|42P01/.test(e.code||'')?'수업 기능을 준비하고 있어요. 등록이 끝나면 이용할 수 있어요.':
    /video_feed_refresh/.test(e.message)?'반 배정이나 공유 설정이 바뀌었어요. 과제를 다시 열어 공유할 반을 확인해 주세요.':
    /mission_unreleased/.test(e.message)?'아직 공개되지 않은 미션입니다. 해당 주차가 시작되면 열 수 있어요.':
    /existing_enrollment_conflict/.test(e.message)?'같은 개강일의 수강 내역이 있습니다. 종료일과 수강 상태를 확인해 주세요.':
    /invalid_period|member_unavailable|selection_required/.test(e.message)?'수업과 회원, 수강 기간을 확인해 주세요.':
    /conflict|40001|new_version/.test((e.code||'')+' '+e.message)?'다른 화면에서 기록이 바뀌었어요. 입력한 글을 복사한 뒤 최신 기록을 다시 불러와 주세요.':
    /42501|forbidden|read_only/.test((e.code||'')+' '+e.message)?'이 작업을 할 권한이 없거나 제출 가능한 기간이 지났어요.':
    /empty_feedback/.test(e.message)?'피드백을 작성해 주세요.':/empty_body/.test(e.message)?'제출할 글을 작성해 주세요.':
    /published_review/.test(e.message)?'이미 전달한 피드백은 수정할 수 없어요.':/invalid_quote/.test(e.message)?'선택한 문장이 원문과 일치하는지 확인해 주세요.':
    '처리하지 못했어요. 입력 내용은 그대로 두었으니 다시 시도해 주세요.';
  async function api(action,p={}){const {data,error}=await MONC.sb.rpc('academy_api',{p_action:action,p});if(error)throw error;return data;}
  async function guarded(fn,target='acMessage'){
    try{await fn();}catch(e){msg(friendly(e),true,target);return false;}return true;
  }
  const backupKey=()=>current?'monc_academy_draft:'+user+':'+current.work.id+(desk?':review':''):null;
  function backup(){try{if(current)sessionStorage.setItem(backupKey(),JSON.stringify({revision:current.work.revision,body:$('acBody')?.value,feedback:$('acFeedback')?.value}));}catch(_){} }
  function clearBackup(){try{sessionStorage.removeItem(backupKey());}catch(_){} }
  function changed(){dirty=true;backup();msg('저장 중…',false,'acSaveStatus');clearTimeout(timer);timer=setTimeout(()=>{flush().catch(()=>{});},1000);}
  function mine(){return current?.versions[0]?.reviews.find(x=>x.author_id===user)||null;}
  function reviewPayload(){return {work_id:current.work.id,version_id:current.versions[0].id,revision:current.work.revision,
    review_revision:mine()?.revision||0,body:$('acFeedback').value,suggestion:'',notes:[]};}
  async function flush(){
    clearTimeout(timer);
    const run=async()=>{
      if(!dirty||!current)return;
      if(blocked)throw new Error('conflict');
      const trace=desk?null:window.WonderSubmission?.attempt({source:'daily',work:current.work.id},'draft');
      const cid=current.work.id,body=$('acBody')?.value,payload=desk?reviewPayload():null;
      msg('저장 중…',false,'acSaveStatus');
      try{
        const r=await api(desk?'review_save':'draft',desk?payload:{work_id:cid,revision:current.work.revision,body});
        trace?.done();
        if(!current||current.work.id!==cid)return;
        if(desk){let m=mine();if(!m){m={author_id:user};current.versions[0].reviews.push(m);}Object.assign(m,{revision:r.review_revision,body:payload.body,suggestion:payload.suggestion,notes:payload.notes});}
        else {current.work.revision=r.revision;current.work.draft=body;}
        dirty=desk?JSON.stringify(reviewPayload())!==JSON.stringify({...payload,review_revision:r.review_revision}):$('acBody').value!==body;
        if(!dirty)clearBackup();else backup();
        msg(dirty?'추가 변경을 저장하고 있어요.':'저장됨',false,'acSaveStatus');
        if(dirty)timer=setTimeout(()=>{flush().catch(()=>{});},300);
      }catch(e){
        trace?.fail(e);
        blocked=/existing_enrollment_conflict/.test(e.message)?'같은 개강일의 수강 내역이 있습니다. 종료일과 수강 상태를 확인해 주세요.':
    /invalid_period|member_unavailable|selection_required/.test(e.message)?'수업과 회원, 수강 기간을 확인해 주세요.':
    /conflict|40001|new_version/.test((e.code||'')+' '+e.message);
        msg(friendly(e),true,'acSaveStatus');throw e;
      }
    };
    saveTail=saveTail.catch(()=>{}).then(run);return saveTail;
  }
  async function fillBoot(){
    const wonder=desk&&new URLSearchParams(location.search).get('scope')==='wonder';
    boot=await api('bootstrap',desk?{scope:wonder?'wonder':'desk'}:{});
    if(desk&&!boot.teacher){msg('담당 수업이 등록된 선생님만 이용할 수 있어요.',true);return false;}
    if(!desk)$('acDeskLink').hidden=!boot.teacher;
    if(desk){
      const prev=$('acCourse').value||new URLSearchParams(location.search).get('course');
      $('acCourse').innerHTML=boot.courses.filter(x=>x.can_teach).map(c=>`<option value="${esc(c.id)}">${esc(c.title)}</option>`).join('');
      if(boot.courses.some(x=>x.id===prev&&x.can_teach))$('acCourse').value=prev;
      else if(boot.regular_courses?.length){
        const first=Array.from($('acCourse').options).find(x=>boot.regular_courses.includes(x.value));
        if(first)$('acCourse').value=first.value;
      }
      const managed=$('acManageCourse').value;
      const options=(boot.management_courses??boot.courses.filter(x=>x.manageable)).filter(x=>!x.removed);
      $('acManageCourse').innerHTML=options.map(c=>`<option value="${esc(c.id)}">${esc(c.title)}</option>`).join('');
      if(options.some(x=>x.id===managed))$('acManageCourse').value=managed;
      $('acPlan').hidden=!boot.plan_class;
      $('acRegister').hidden=!boot.register;
      $('acTools').hidden=!boot.plan_class&&!boot.register;
      $('acScope').textContent=(wonder?'원더몬크 수업 ':'담당 수업 ')+$('acCourse').options.length+'개';
      $('acFeedbackList').hidden=!$('acCourse').value;
      document.querySelector('.ac-intro p').textContent=wonder?'원더몬크 제출물을 확인하고 피드백을 남겨 주세요.':$('acCourse').value?'담당 반의 제출물을 확인하고 피드백을 남겨 주세요.':'담당 반이 지정되면 이곳에 제출물이 표시됩니다.';
      if(!boot.plan_class&&!boot.register)$('acAdmin').hidden=true;
    }else{
      $('acEnrollment').innerHTML=boot.enrollments.map(e=>`<option value="${esc(e.id)}">${esc(boot.courses.find(c=>c.id===e.course_id)?.title||'수업')}${e.status==='completed'?' · 수료':''}</option>`).join('');
      const regular=boot.enrollments.find(e=>boot.timetables?.[e.id]);
      if(regular)$('acEnrollment').value=regular.id;
    }
    $('acList').hidden=false;if(!wonder)window.MoncHub?.notices(desk);msg('');return true;
  }
  // 원더몬크 목록을 열어 둔 경우에만 한국 날짜가 바뀌면 첫 페이지부터 다시 받는다.
  let releaseTimer,releaseAt=0,listVersion=0;
  function refreshReleased(){
    if(!releaseAt||document.hidden||$('acList').hidden||Date.now()<releaseAt)return;
    offset=0;
    guarded(list);
  }
  document.addEventListener('visibilitychange',refreshReleased);
  window.addEventListener('pageshow',refreshReleased);
  // 과제의 작성 대상과 저장 대상은 반드시 동일한 반이어야 한다.
  function taskFor(course){
    const form=$('acTaskForm');
    if(!form||form.dataset.course===course)return;
    form.draft?.detach();form.reset();form.dataset.course=course;
    $('acTaskMessage').textContent='';
    form.querySelector('[type=submit]').textContent=course?$('acCourse').selectedOptions[0].textContent+'에 과제 등록':'반을 선택해 주세요';
    if(course)window.MoncDraft?.bind(form,'task:'+course);
  }
  async function list(){
    const version=++listVersion;
    clearTimeout(releaseTimer);
    releaseAt=0;
    const id=desk?$('acCourse').value:$('acEnrollment').value;
    if(desk)taskFor(id);
    if(boot.learning)globalThis.MONC_LEARN?.({api,boot,desk,id,open,esc,date,guarded,labels,valid:()=>version===listVersion});
    if(!desk)globalThis.MONC_TERM?.student(boot.timetables?.[id]);
    if(!id){$('acTasks').innerHTML='<li class="ac-muted">등록된 수업이 없어요. 수강 등록 여부를 확인해 주세요.</li>';$('acNext').disabled=true;$('acPrevious').disabled=true;return;}
    const r=await api(desk?'queue':'tasks',desk?{course_id:id,state:$('acFilter').value,offset}:{enrollment_id:id,offset});
    if(version!==listVersion)return;
    if(r.mission_now||boot.learning&&!desk){
      const delay=86400000-((r.mission_now?Date.parse(r.mission_now):Date.now())+9*3600000)%86400000+500;
      releaseAt=Date.now()+delay;
      releaseTimer=setTimeout(refreshReleased,delay);
    }
    $('acTasks').innerHTML=r.items.length?r.items.map((t,i)=>`<li><button type="button" class="ac-task" data-task="${i}"><span class="ac-status">${esc(!desk&&!t.challenge?.at&&t.state==='draft'&&boot.timetables?.[id]&&Date.parse(t.due_at)<Date.now()?'미제출':taskLabel(t,t.state))}</span><strong>${esc(t.title)}</strong><span class="ac-muted">${desk?esc(t.display_name)+' · 최근 변경 '+date(t.updated_at):'마감 '+date(t.due_at)}</span></button></li>`).join(''):'<li class="ac-muted">'+(desk?'이 상태의 제출물이 없어요.':'등록된 과제가 없어요.')+'</li>';
    $('acPrevious').disabled=offset===0;$('acNext').disabled=r.items.length<30;
    $('acTasks').querySelectorAll('[data-task]').forEach(b=>b.onclick=()=>guarded(()=>open(r.items[Number(b.dataset.task)].task_id||r.items[Number(b.dataset.task)].id,desk?r.items[Number(b.dataset.task)].enrollment_id:id)));
  }
  function taskLabel(t,state){
    if(t.advanced?.source)return state==='draft'?'오늘의 영상과 함께 제출':'제출 완료';
    if(t.fullbody)return (state==='draft'?'영상 올리기':'제출 완료')+' · '+t.title;
    if(t.intro)return (state==='draft'?'촬영하기':'제출 완료')+' · 1분 자기소개';
    if(!desk&&t.challenge?.at&&state==='draft')
      return '챌린지 자동 반영 · '+(Date.parse(t.challenge.at)<=Date.parse(t.due_at)?'정시':'지각');
    if(!desk&&t.challenge?.mission&&state==='draft')return '챌린지 · DAY '+t.challenge.day;
    return labels[state]+' · '+labels[t.kind];
  }
  function advancedLesson(t){
    const a=t.advanced;
    if(!a)return '';
    const link=a.lesson && a.enrollment && Number.isInteger(a.at) ? 'classroom-watch.html?'+new URLSearchParams({
      enrollment:a.enrollment,lesson:a.lesson,at:a.at,app:a.app,task:t.id,course:t.course_id,due:new Date(Date.parse(t.due_at)+32400000).toISOString().slice(0,10)
    }) : '';
    return `<section class="wa-lesson"><div><small>영합각 심화 ${a.day<=5?'상':'하'} · DAY ${a.day}</small><strong>${esc(a.topic||'오늘의 영상면접 연습')}</strong></div>${link?
      `<a href="${esc(link)}" target="_blank" rel="noopener">강의 보기 ↗</a>`:'<small>강의 이용 기간을 확인해 주세요.</small>'}</section>`;
  }
  function advancedSource(t,v){
    const a=t.advanced;
    const link='academy.html?'+new URLSearchParams({course:t.course_id,task:a.source,due:new Date(Date.parse(t.due_at)+32400000).toISOString().slice(0,10),wonder:a.app});
    return `<div class="ac-card"><h2>${v?'함께 제출 완료':'오늘의 영상으로 제출'}</h2><p>${v?'같은 영상으로 두 과제를 제출했어요.':'영상 한 편을 제출하면 두 과제가 함께 처리돼요.'}</p><a class="ac-primary" href="${esc(link)}">${a.day===3?'1분 자기소개':'전신 답변 영상'} ${v?'보기':'열기'}</a></div>`;
  }
  async function compressPhoto(file){
    const url=URL.createObjectURL(file),img=new Image();
    try{
      img.src=url;await img.decode();
      const ratio=Math.min(1,2048/Math.max(img.naturalWidth,img.naturalHeight));
      const canvas=document.createElement('canvas');
      canvas.width=Math.max(1,Math.round(img.naturalWidth*ratio));
      canvas.height=Math.max(1,Math.round(img.naturalHeight*ratio));
      const ctx=canvas.getContext('2d');
      ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.width,canvas.height);
      ctx.drawImage(img,0,0,canvas.width,canvas.height);
      const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/jpeg',.88));
      if(!blob?.size)throw Error('invalid_photo');
      const preview=$('acPhoto');
      preview.src=canvas.toDataURL('image/jpeg',.75);preview.hidden=false;
      return new File([blob],'심화과제.jpg',{type:'image/jpeg'});
    }finally{URL.revokeObjectURL(url);}
  }
  function instructions(t){
    const text=String(t.prompt||'');
    if(t.challenge?.at)return 'DAY '+esc(t.challenge.day)+' · 챌린지 기록 연동';
    if(t.challenge?.mission)return esc(text);
    const url=text.match(/https:\/\/(?:(?:(?:www|m)\.)?youtube\.com|youtu\.be)\/[^\s<>"']+/i)?.[0];
    if(!url)return esc(text);
    return esc(text).replace(esc(url),'<a class="ac-primary" href="'+esc(url)+'" target="_blank" rel="noopener noreferrer">유튜브 영상 보기 ↗</a>');
  }
  let recordingPreview=null;
  function discardRecordingPreview(){
    if(recordingPreview)URL.revokeObjectURL(recordingPreview);
    recordingPreview=null;
  }
  async function open(taskId,enrollmentId){
    await flush();stopRecording();
    const data=await api('open',{task_id:taskId,enrollment_id:enrollmentId});
    if(desk&&!current)window.MONC_DESK_HISTORY?.open('editor',()=>open(taskId,enrollmentId),()=>guarded(async()=>{
      await flush();
      if(dirty)throw Error('conflict');
      current=null;$('acEditor').hidden=true;$('acList').hidden=false;
    }));
    discardRecordingPreview();
    current=data;current.enrollment_id=enrollmentId;dirty=false;blocked=false;uploadedId=null;uploadTicket=null;resumeUpload=null;submitRequest=null;
    $('acList').hidden=true;$('acEditor').hidden=false;msg('');renderEditor();$('acEditor').scrollIntoView({block:'start'});
  }
  // 이전 형식의 의견도 한 피드백으로 읽을 수 있게 합친다.
  function feedbackText(r){
    return [r?.body,r?.suggestion,...(r?.notes||[]).map(n=>[n.quote,n.comment].filter(Boolean).join('\n'))].filter(Boolean).join('\n\n');
  }
  function publishedHtml(v){
    return (v?.reviews||[]).filter(r=>r.published_at).map(r=>`<article class="ac-review"><h3>피드백 · ${esc(r.author_name||'선생님')}</h3><span class="ac-meta">${esc(date(r.published_at))} · ${esc(labels[r.decision])}</span><p>${esc(feedbackText(r))}</p></article>`).join('');
  }
  let testLesson;
  function closeTestLesson(){testLesson?.dispose();testLesson=null;}
  function openTestLesson(id,kind){
    const slot=$('wvLesson');
    if(!slot||!kind)return;
    slot.textContent='영상을 불러오고 있어요.';
    import('./wonder-voice.js?v=20261226-advanced').then(({practiceLesson})=>{
      if(!slot.isConnected||$('acEditor').hidden)return;
      testLesson=practiceLesson(slot,id,kind);
      if(requestingMic||recorder)testLesson.recording(true);
    }).catch(()=>{slot.textContent='영상 재생기를 열지 못했어요. 새로고침해 주세요.';});
  }
  function renderEditor(){
    closeTestLesson();
    const {task:t,work:w,versions:vs}=current,v=vs[0],linked=!desk&&(t.advanced?.source||t.challenge?.mission&&!v),canEdit=!linked&&!desk&&current.writable&&['draft','revision_requested'].includes(w.state);
    $('acEditor').classList.toggle('wa-editor',!!t.advanced);
    $('acEditor').classList.remove('wi');
    const r=mine();
    const practice=!desk && boot.courses.some(c=>c.id===t.course_id && c.title==='원더몬크 · 관리자 테스트반');
    const lessonKind=!practice?'':t.kind==='audio'&&t.title==='보신각 · 음성 제출'?'voice':
      t.kind==='text'&&t.title==='영합각 · 글 제출'?'expression':
      t.fullbody&&current.video_practice===true&&t.title==='3분 실전 영상면접'?'advanced':'';
    const lessonName={voice:'보신각',expression:'영합각',advanced:'영합각 심화'}[lessonKind];
    const lesson=lessonName?`<div id="wvLesson" aria-label="${lessonName} 영상 수업"></div>`:advancedLesson(t);
    const voiceTest=lessonKind==='voice';
    const voiceMission=!desk&&t.challenge?.code==='voice'&&t.challenge.mission;
    const canReview=desk&&!t.intro&&!t.fullbody&&vs.length&&!r?.published_at;
    if(!desk&&(t.intro||t.fullbody)){
      window.MONC_INTRO.mount({root:$('acEditor'),task:t,work:w,version:v,lesson,practice:current.video_practice===true,stage:current.video_stage,canEdit,
        stopLesson:lessonKind?()=>testLesson?.stop():undefined,
        canRemove:current.can_remove_video===true,creditDay:current.credit_day,esc,date,changed,flush,api,
        leave:async()=>{closeTestLesson();current=null;dirty=false;$('acEditor').hidden=true;$('acList').hidden=false;await list();},
        done:async()=>{clearBackup();dirty=false;await open(t.id,current.enrollment_id);},
        backupKey:backupKey(),friendly});
      if(lessonKind)openTestLesson(t.id,lessonKind);
      return;
    }
    const prompt=lessonKind?(voiceTest?'영상을 보고 녹음해 보세요.':'영상을 보고 답변을 작성해 보세요.')+'\n실제 챌린지에는 제출되지 않아요.':instructions(t);
    $('acEditor').innerHTML=`<div class="ac-actions"><button id="acBack" type="button">← 과제 목록</button></div><div class="ac-card"><span class="ac-status">${practice?'관리자 테스트반 · ':''}${esc(taskLabel(t,w.state))}</span><h1>${lessonName||esc(t.title)}</h1><p class="ac-meta">${desk?esc(current.student)+' · ':''}마감 ${esc(date(t.due_at))}</p>${lessonKind?'':lesson}<p class="ac-prompt">${prompt}</p>
      ${lessonKind?lesson:voiceMission&&v?`<a class="ac-primary" href="challenge-mission.html?id=${encodeURIComponent(voiceMission)}">DAY ${esc(t.challenge.day)} 영상 보기</a>`:''}</div>
      ${t.advanced?.source?advancedSource(t,v):linked?`<div class="ac-card"><h2>${t.challenge.at?'챌린지 제출 자동 반영':'챌린지에서 제출하기'}</h2><p>${t.challenge.at?esc(date(t.challenge.at))+'에 저장한 기록을 반영했어요. 다시 제출할 필요가 없어요.':'이 DAY에 답변, 녹음 또는 연습 메모를 최종 저장하면 자동으로 반영돼요.'}</p><a class="ac-primary" href="challenge-mission.html?id=${encodeURIComponent(t.challenge.mission)}">DAY ${esc(t.challenge.day)} ${voiceMission?'영상과 과제 보기':'열기'}</a></div>`:!desk&&t.challenge&&!v?'<p class="ac-muted">아직 연결된 DAY가 없어요. 공개 시간과 참여 기수를 확인하거나 아래에서 직접 제출하세요.</p>':''}
      <div class="${desk?'ac-split':''}"><div>
      ${vs.length&&!t.advanced?.source?`<div class="ac-card"><h2>제출</h2><p class="ac-meta">${esc(date(v.submitted_at))}${v.late?' · 지각':''}</p><label for="acSource">${t.advanced?'제출한 글':'학생 원문'}</label><textarea id="acSource" class="ac-source" readonly>${esc(v.body)}</textarea>${v.media?`<div class="ac-file"><p>${esc(v.media.name)}</p><p class="ac-meta">${esc(date(v.media.expires_at))}까지 보관</p><div id="acPlayer"><button type="button" id="acPlay">제출 파일 열기</button></div></div>`:''}${publishedHtml(v)}</div>`:''}
      ${!desk&&!linked?`<div class="ac-card"><h2>${canEdit?(w.state==='revision_requested'?'피드백을 반영해 수정하기':'과제 작성'):'제출 상태'}</h2>${canEdit?`<label for="acBody">${t.kind==='text'?'내 글':'함께 남길 글 · 선택'}</label><textarea id="acBody" maxlength="30000">${esc(w.draft)}</textarea>${t.kind!=='text'?`<div class="ac-file"><label for="acFile">${esc(labels[t.kind])} 파일 · 최대 50MB</label><input id="acFile" type="file" accept="${esc(t.kind)}/*">${t.kind==='image'?'<img class="wa-photo" id="acPhoto" alt="선택한 과제 사진" hidden>':''}<p class="ac-meta">${t.kind==='image'?'사진은 기기에서 압축해요. 반 피드에 공유되지 않으며 두 달간 보관돼요.':t.regular?'제출한 파일은 수강 만료일까지 볼 수 있어요. 만료 30일 후 삭제돼요.':'영상·음성은 업로드일부터 2개월 보관해요.'}</p>${t.kind==='audio'?'<div class="ac-actions"><button id="acRecord" type="button">음성 녹음 시작</button><button id="acStopRecord" type="button" disabled>녹음 종료</button></div>':''}<progress id="acProgress" max="100" value="0" aria-label="파일 업로드 진행률" hidden></progress><p id="acUploadStatus" class="ac-notice" role="status"></p><button id="acRetryUpload" type="button" hidden>업로드 다시 시도</button></div>`:''}<p id="acSaveStatus" class="ac-notice" role="status" aria-live="polite">저장됨</p>${t.feed_class?'<p class="ac-notice">제출하면 같은 반 학생과 담당 선생님에게 영상만 자동으로 공유돼요. 함께 남긴 글과 원더로그는 공유되지 않아요.</p>':''}<div class="ac-actions"><button id="acSave" type="button">임시 저장</button><button id="acSubmit" class="ac-primary" type="button">제출</button></div>`:`<p class="ac-muted">${t.advanced?'원더몬크 심화 미션 제출 기록입니다.':practice?'관리자 테스트반 제출 기록입니다.':w.state==='submitted'?'선생님이 확인 중이에요. 피드백이 도착하면 이곳에서 확인할 수 있어요.':w.state==='approved'?'피드백이 완료됐어요. 원문과 피드백은 위 기록에서 확인할 수 있어요.':'제출 기간이 끝나 기록만 확인할 수 있어요.'}</p>`}</div>`:''}
      </div>${desk?`<div class="ac-card"><h2>피드백</h2>${canReview?`<label for="acFeedback">피드백</label>${t.regular?'<p class="ac-meta">강점, 보완점, 다음 연습을 한 줄씩 해당 단어로 시작하면 월간 리포트에 그대로 표시됩니다.</p>':''}<textarea id="acFeedback" maxlength="16000">${esc(feedbackText(r))}</textarea><p id="acSaveStatus" class="ac-notice" role="status" aria-live="polite">${r?'임시 저장된 피드백':'학생에게 전달하기 전까지 선생님만 볼 수 있어요.'}</p><div class="ac-actions"><button id="acSave" type="button">임시 저장</button><button id="acRevision" type="button">수정 요청 전달</button><button id="acApprove" class="ac-primary" type="button">피드백 전달</button></div>`:'<p class="ac-muted">학생에게 피드백을 전달했어요.</p>'}</div>`:''}</div>`;
    if(t.training&&v&&!v.body&&$('acSource')){
      $('acSource').previousElementSibling?.remove();$('acSource').remove();
      if($('acPlay')&&t.kind==='audio')$('acPlay').textContent='녹음 듣기';
    }
    if(lessonKind)openTestLesson(t.id,lessonKind);
    if((t.advanced||voiceTest||t.training&&t.kind==='audio') && canEdit && t.kind!=='text'){
      const label=$('acEditor').querySelector('label[for="acBody"]');
      const file=$('acFile').closest('.ac-file');
      file.parentElement.querySelector('h2').textContent=t.kind==='image'?'사진 제출':'음성 제출';
      label.before(file);
      if(t.training&&t.kind==='audio'){
        const player=document.createElement('audio');
        player.id='vtPlayback';player.controls=true;player.hidden=true;
        player.setAttribute('aria-label','제출 전 녹음 확인');
        $('acUploadStatus').before(player);
        $('acSubmit').textContent='녹음 제출';
        $('acSave').textContent='메모 저장';
        $('acSaveStatus').textContent='';
        file.classList.add('vt-recorder');
        const actions=$('acRecord').parentElement;
        file.prepend(actions);
        $('acRecord').textContent='바로 녹음';
        $('acStopRecord').textContent='녹음 종료';
        const memo=document.createElement('details');
        memo.innerHTML='<summary>메모 남기기 · 선택</summary>';
        file.after(memo);
        memo.append(label,$('acBody'));
        if($('acBody').value)memo.open=true;
      }
      $('acBody').style.minHeight='88px';
    }
    const source=new URLSearchParams(location.search), wonder=source.get('wonder');
    const intro=document.querySelector('.ac-intro .ac-muted');
    if(!desk&&intro){
      intro.dataset.defaultText??=intro.textContent;
      intro.textContent=t.challenge||wonder?'원더몬크 미션과 제출 기록을 확인하세요.':intro.dataset.defaultText;
    }
    if(!desk&&source.get('task')===t.id&&/^[a-f0-9-]{36}$/i.test(wonder)){
      const back=document.createElement('button');
      back.type='button';
      back.textContent=v&&!t.advanced?'반 피드에서 공유 관리':practice?'미션 테스트':'내 원더몬크';
      if(v)back.className='ac-primary';
      back.onclick=()=>guarded(async()=>{
        if(busyUpload||recorder?.state==='recording'){msg('업로드 또는 녹음이 끝난 뒤 이동해 주세요.',true);return;}
        await flush();stopRecording();
        location.href='wonder-training.html?'+new URLSearchParams({app:wonder,day:source.get('due'),mission:t.id});
      });
      $('acBack').after(back);
    }
    $('acBack').onclick=()=>window.MONC_DESK_HISTORY?.back('editor')||guarded(async()=>{if(busyUpload||recorder?.state==='recording'){msg('업로드 또는 녹음이 끝난 뒤 이동해 주세요.',true);return;}await flush();stopRecording();closeTestLesson();discardRecordingPreview();current=null;dirty=false;$('acEditor').hidden=true;$('acList').hidden=false;await list();});
    if($('acPlay'))$('acPlay').onclick=()=>guarded(async()=>{
      testLesson?.stop();
      const data=await MONC_MEDIA.read(v.media.id);
      if(data.expired){$('acPlayer').textContent='보관기간이 끝나 파일을 재생할 수 없어요. 제출 기록과 피드백은 남아 있어요.';return;}
      const el=document.createElement(t.kind==='image'?'img':t.kind==='video'?'video':'audio');if(t.kind==='image'){el.className='wa-photo';el.alt='제출한 과제 사진';}el.controls=true;el.preload='none';el.src=data.url;$('acPlayer').replaceChildren(el);
    });
    if(canEdit){
      $('acBody').oninput=changed;$('acSave').onclick=()=>guarded(flush,'acSaveStatus');
      $('acSubmit').onclick=()=>guarded(submit,'acSaveStatus');
      if($('acFile'))$('acFile').onchange=()=>{const f=$('acFile').files[0];if(f)upload(f);};
      if($('acRecord')){
        $('acRecord').onclick=()=>guarded(record,'acUploadStatus');
        $('acStopRecord').onclick=()=>stopRecording();
      }
    }
    if(canReview){
      $('acFeedback').oninput=changed;
      if(!wonder&&v.body?.trim()&&window.MoncHub){
       $('acFeedback').insertAdjacentHTML('beforebegin','<div class="mh-ai"><button id="startDraft" type="button">AI 초안 작성</button><small role="status">학생이 제출한 글만 사용합니다. 직접 검토하고 전달해 주세요.</small></div>');
       $('startDraft').onclick=e=>MoncHub.draft(e.currentTarget,v.id,$('acFeedback'));
      }
      $('acSave').onclick=()=>guarded(flush,'acSaveStatus');
      $('acRevision').onclick=()=>guarded(()=>publish('revision_requested'),'acSaveStatus');
      $('acApprove').onclick=()=>guarded(()=>publish('approved'),'acSaveStatus');
    }
    if(canEdit||canReview){
      let kept;try{kept=JSON.parse(sessionStorage.getItem(backupKey()));}catch(_){}
      if(kept){
        const b=document.createElement('button');b.type='button';b.textContent='저장되지 않은 입력 복원';b.onclick=()=>{
          if(canEdit)$('acBody').value=kept.body||'';
          else $('acFeedback').value=feedbackText({body:kept.feedback,suggestion:kept.suggestion,notes:kept.notes});
          b.remove();changed();
        };$('acSaveStatus').after(b);
      }
    }
  }
  async function submit(){
    if(requestingMic||recorder||busyUpload){
      const recording=recorder?.state==='recording';
      const hint=requestingMic?'마이크 사용을 허용한 뒤 녹음해 주세요.':
        recording?'먼저 ‘녹음 종료’를 눌러 주세요. 업로드가 끝나면 제출할 수 있어요.':
        recorder?'녹음 파일을 준비하고 있어요. 업로드가 끝나면 제출해 주세요.':
        '파일 업로드가 끝나면 제출해 주세요.';
      msg(hint,false,'acUploadStatus');
      if(recording)$('acStopRecord').focus({preventScroll:true});
      $('acUploadStatus').scrollIntoView({block:'center'});
      return;
    }
    if(current.task.kind!=='text'&&!uploadedId){window.WonderSubmission?.attempt({source:'daily',work:current.work.id},'submit').fail(null,'incomplete');msg('영상·음성 파일을 먼저 업로드해 주세요.',true,'acSaveStatus');return;}
    $('acSubmit').disabled=true;
    try{
      await flush();submitRequest=submitRequest||crypto.randomUUID();
      const data={feed_class:current.task.feed_class,work_id:current.work.id,revision:current.work.revision,body:$('acBody').value,media_id:uploadedId,request_id:submitRequest};
      const send=()=>api('submit',data);
      if(window.WonderSubmission)await WonderSubmission.submit({source:'daily',work:data.work_id},data,send);
      else await send();
      clearBackup();dirty=false;await open(current.task.id,current.enrollment_id);msg('과제를 제출했어요.');
    }finally{if($('acSubmit'))$('acSubmit').disabled=false;}
  }
  async function publish(decision){
    $('acApprove').disabled=true;$('acRevision').disabled=true;
    try{await flush();await api('review_publish',{...reviewPayload(),decision});clearBackup();dirty=false;await open(current.task.id,current.enrollment_id);msg('학생에게 피드백을 전달했어요.');}
    finally{if($('acApprove')){$('acApprove').disabled=false;$('acRevision').disabled=false;}}
  }
  async function upload(file){
    if(busyUpload)return;
    const target={source:'daily',work:current.work.id};
    if(current.task.kind==='image'){
      $('acPhoto').hidden=true;uploadedId=null;uploadTicket=null;resumeUpload=null;$('acRetryUpload').hidden=true;
      if(file.size>50*1024*1024){msg('50MB 이하 사진을 선택해 주세요.',true,'acUploadStatus');return;}
      busyUpload=true;$('acFile').disabled=true;
      try{file=await compressPhoto(file);}
      catch{msg('사진을 열 수 없어요. JPG 또는 PNG 사진으로 다시 선택해 주세요.',true,'acUploadStatus');return;}
      finally{busyUpload=false;$('acFile').disabled=false;}
    }
    if($('vtPlayback')){
      discardRecordingPreview();$('vtPlayback').removeAttribute('src');$('vtPlayback').hidden=true;
      uploadedId=uploadTicket=resumeUpload=null;
      $('acRetryUpload').hidden=true;$('acProgress').hidden=true;
    }
    if(!file.size||file.size>50*1024*1024||!file.type.startsWith(current.task.kind+'/')){
      window.WonderSubmission?.attempt(target,'file').fail(null,!file.size?'empty':file.size>50*1024*1024?'size':'format');
      msg('종류에 맞는 50MB 이하 파일을 선택해 주세요.',true,'acUploadStatus');return;}
    if($('vtPlayback')){
      recordingPreview=URL.createObjectURL(file);
      $('vtPlayback').src=recordingPreview;$('vtPlayback').hidden=false;
    }
    uploadedId=null;uploadTicket=null;resumeUpload=null;$('acProgress').value=0;
    async function attempt(){
      const trace=window.WonderSubmission?.attempt(target,'prepare');
      busyUpload=true;$('acFile').disabled=true;$('acRetryUpload').hidden=true;$('acProgress').hidden=false;
      if($('acRecord'))$('acRecord').disabled=true;
      msg('파일을 업로드하고 있어요.',false,'acUploadStatus');
      try{
        uploadTicket=uploadTicket||await MONC_MEDIA.prepare(current.work.id,file);
        if(trace)trace.stage='upload';
        if(resumeUpload){await resumeUpload();resumeUpload=null;}
        else if(!uploadTicket.uploaded){await MONC_MEDIA.upload(uploadTicket,file,n=>{$('acProgress').value=n;});}
        if(trace){trace.stage='finish';trace.pct=100;}
        uploadTicket.uploaded=true;
        const result=await MONC_MEDIA.finish(uploadTicket.id);uploadedId=result.id;trace?.done();
        if($('vtPlayback'))$('acProgress').hidden=true;
        msg($('vtPlayback')?'업로드 완료 · 녹음을 확인하고 제출해 주세요.':file.name+' · 업로드 완료. 아래 제출 버튼을 눌러 주세요.',false,'acUploadStatus');
      }catch(e){if(trace?.stage==='upload')trace.pct=$('acProgress').value;trace?.fail(e);if(e.resume)resumeUpload=e.resume;msg(e.message||'업로드를 완료하지 못했어요.',true,'acUploadStatus');$('acRetryUpload').hidden=false;$('acRetryUpload').onclick=attempt;}
      finally{busyUpload=false;$('acFile').disabled=false;if($('acRecord'))$('acRecord').disabled=false;}
    }
    await attempt();
  }
  async function record(){
    if(!navigator.mediaDevices?.getUserMedia||!window.MediaRecorder){msg('이 브라우저에서는 녹음 파일을 선택해 올려 주세요.',true,'acUploadStatus');return;}
    if(requestingMic||recorder||busyUpload)return;
    const start=$('acRecord'), stop=$('acStopRecord'), file=$('acFile'), retry=$('acRetryUpload');
    const active=()=>start.isConnected&&!$('acEditor').hidden;
    function release(){
      recordStream?.getTracks().forEach(t=>t.stop());
      recordStream=recorder=null;
      start.disabled=file.disabled=retry.disabled=false;
      stop.disabled=true;
      if(active())testLesson?.recording(false);
    }
    requestingMic=start.disabled=file.disabled=retry.disabled=true;
    $('vtPlayback')?.pause();testLesson?.recording(true);
    msg('마이크 사용 요청이 뜨면 허용해 주세요.',false,'acUploadStatus');
    try{
      recordStream=await navigator.mediaDevices.getUserMedia({audio:true});
      if(!active()){release();return;}
      const mime=['audio/mp4','audio/webm;codecs=opus','audio/ogg;codecs=opus'].find(x=>MediaRecorder.isTypeSupported(x));
      recorder=new MediaRecorder(recordStream,mime?{mimeType:mime}:undefined);
      const chunks=[];
      recorder.ondataavailable=e=>{if(e.data.size)chunks.push(e.data);};
      recorder.onstop=()=>{
        const type=recorder.mimeType;
        release();
        if(active())upload(new File(chunks,'과제-녹음.'+(type.includes('mp4')?'m4a':type.includes('ogg')?'ogg':'webm'),{type}));
      };
      recorder.start();stop.disabled=false;
      msg('녹음 중이에요. 끝나면 녹음 종료를 눌러 주세요.',false,'acUploadStatus');
    }catch(e){
      release();
      if(!active())return;
      const denied=e.name==='NotAllowedError'||e.name==='SecurityError';
      msg(denied?'브라우저의 사이트 설정에서 마이크를 허용한 뒤 다시 녹음해 주세요. 음성 파일을 선택해도 돼요.':
        '녹음을 시작하지 못했어요. 마이크 연결을 확인하거나 음성 파일을 선택해 주세요.',true,'acUploadStatus');
    }finally{requestingMic=false;}
  }
  function stopRecording(){if(recorder?.state==='recording')recorder.stop();}
  async function formWork(form,fn,target){const buttons=form.querySelectorAll('button');buttons.forEach(b=>b.disabled=true);try{await guarded(fn,target);}finally{buttons.forEach(b=>b.disabled=false);}}
  function setupDesk(){
    $('acCourse').onchange=()=>guarded(async()=>{offset=0;await list();});$('acFilter').onchange=$('acCourse').onchange;
    const form=$('acTaskForm');
    taskFor($('acCourse').value);
    form.onsubmit=ev=>{
      ev.preventDefault();
      const course=form.dataset.course;
      if(!course||course!==$('acCourse').value){
        msg('담당 수업을 다시 확인해 주세요.',true,'acTaskMessage');return;
      }
      const payload={course_id:course,title:$('acTaskTitle').value,prompt:$('acTaskPrompt').value,kind:$('acTaskKind').value,due_at:$('acTaskDue').value+':00+09:00'};
      const draft=form.draft;
      form.inert=true;$('acCourse').disabled=true;
      formWork(form,async()=>{
        await api('create_task',payload);
        draft?.drop();
        if(course!==form.dataset.course)return;
        form.reset();
        msg('과제를 등록했어요. 학생의 내 수업에 표시됩니다.',false,'acTaskMessage');
      },'acTaskMessage').finally(()=>{form.inert=false;$('acCourse').disabled=false;});
    };
    const message=text=>msg(text,false,'acAdminMessage');
    const activeCourse=()=>$('acManageCourse').value;
    const resetMember=()=>{$('acMember').replaceChildren();$('acEnrollForm').hidden=true;};
    let lookup=0;
    async function teachers(){
      const course_id=activeCourse(),token=++lookup;
      $('acTeacher').replaceChildren();
      $('acAddTeacher').disabled=$('acRemoveTeacher').disabled=true;
      if(!course_id){message('먼저 수업을 만들어 주세요.');return;}
      const {items}=await api('teachers',{course_id});
      if(token!==lookup||course_id!==activeCourse())return;
      $('acTeacher').innerHTML=items.map(m=>`<option value="${esc(m.id)}" data-assigned="${m.assigned}">${esc(m.name)}${m.assigned?' · 담당 중':''}</option>`).join('');
      $('acTeacher').onchange();
    }
    $('acTeacher').onchange=()=>{
      const v=$('acTeacher').selectedOptions[0]?.dataset.assigned;
      $('acAddTeacher').disabled=v!=='false';
      $('acRemoveTeacher').disabled=v!=='true';
    };
    function listTools(){
      if(!$('acListTools'))return;
      const all=boot.management_courses||[],row=all.find(x=>x.id===activeCourse());
      $('acGoTerm').hidden=!row?.scheduled;
      if(row?.scheduled)$('acGoTerm').href='academy-desk.html?course='+encodeURIComponent(row.id)+'#term';
      $('acListTools').hidden=!(boot.admin&&boot.plan_class);
      $('acRemoveClass').hidden=!row||row.scheduled||row.protected;
      const removed=all.filter(x=>x.removed);
      $('acRemoved').hidden=!removed.length;
      $('acRemovedList').innerHTML=removed.map(x=>`<div><span>${esc(x.title)}</span><button type="button" data-restore="${esc(x.id)}">복구</button></div>`).join('');
    }
    if($('acListTools'))$('acListTools').onclick=async ev=>{
      const btn=ev.target.closest('button');if(!btn||btn.disabled)return;
      const removed=btn.id==='acRemoveClass',course_id=removed?activeCourse():btn.dataset.restore;
      const item=boot.management_courses.find(x=>x.id===course_id);
      if(!item||item.protected||item.scheduled||!confirm(removed?
       '「'+item.title+'」을 기존 반 관리 목록에서 삭제할까요? 학생의 수강 권한과 과제·피드백은 유지되며 나중에 복구할 수 있습니다.':
       '「'+item.title+'」을 관리 목록에 복구할까요?'))return;
      btn.disabled=true;
      try{await guarded(async()=>{
       await api('legacy_course_list',{course_id,removed});
       await fillBoot();if(!removed)$('acManageCourse').value=course_id;
       $('acManageCourse').onchange();
       message(item.title+(removed?'을 관리 목록에서 삭제했습니다.':'을 복구했습니다.'));
      },'acAdminMessage');}finally{btn.disabled=false;}
    };
    $('acManageCourse').onchange=()=>{
      message('');resetMember();lookup++;listTools();
      if(!$('acPlanning').hidden)guarded(teachers,'acAdminMessage');
    };
    function manage(mode){
      const plan=mode==='plan';
      if(!(plan?boot.plan_class:boot.register))return;
      window.MONC_DESK_HISTORY?.open(mode,()=>manage(mode),clearAdmin);
      $('acPlan').setAttribute('aria-expanded',plan);
      $('acRegister').setAttribute('aria-expanded',!plan);
      $('acAdmin').hidden=false;$('acPlanning').hidden=!plan;$('acRegistration').hidden=plan;
      $('acManageTitle').textContent=plan?'기존 반 관리':'기존 반 학생 등록';
      $('acManageCourse').onchange();
    }
    $('acPlan').onclick=()=>manage('plan');
    $('acRegister').onclick=()=>manage('register');
    $('acClose').onclick=()=>window.MONC_DESK_HISTORY?.back($('acPlanning').hidden?'register':'plan')||clearAdmin();
    function clearAdmin(){
      $('acAdmin').hidden=true;resetMember();lookup++;
      $('acPlan').setAttribute('aria-expanded','false');
      $('acRegister').setAttribute('aria-expanded','false');
    };
    const mode=location.hash.slice(1);
    if(['plan','register'].includes(mode))queueMicrotask(()=>manage(mode));
    $('acCourseForm').onsubmit=ev=>{ev.preventDefault();formWork(ev.currentTarget,async()=>{
      const r=await api('create_course',{title:$('acNewCourse').value});await fillBoot();
      $('acManageCourse').value=r.id;$('acNewCourse').value='';listTools();await teachers();message('수업을 만들었습니다. 담당 선생님을 지정해 주세요.');
    },'acAdminMessage');};
    $('acSearch').oninput=()=>{lookup++;resetMember();};
    $('acMemberSearch').onsubmit=ev=>{ev.preventDefault();formWork(ev.currentTarget,async()=>{
      if(!activeCourse())throw Error('selection_required');
      const token=++lookup;resetMember();
      const {items}=await api('members',{query:$('acSearch').value});
      if(token!==lookup)return;
      $('acMember').innerHTML='<option value="">본인 계정을 선택하세요</option>'+items.map(m=>`<option value="${esc(m.id)}">${esc(m.name)} · ${esc(m.email)}</option>`).join('');
      $('acEnrollForm').hidden=!items.length;
      message(items.length?'이름과 이메일을 모두 확인해 주세요.':'일치하는 가입 회원이 없습니다.');
    },'acAdminMessage');};
    $('acStart').onchange=()=>{$('acEnd').min=$('acStart').value;};
    $('acEnrollForm').onsubmit=ev=>{ev.preventDefault();formWork(ev.currentTarget,async()=>{
      if(!activeCourse()||!$('acMember').value)throw Error('selection_required');
      await api('enroll',{course_id:activeCourse(),member_id:$('acMember').value,starts_on:$('acStart').value,ends_on:$('acEnd').value});
      resetMember();$('acSearch').value='';message('수강 등록을 확인했습니다. 기존 자료 혜택은 유지됩니다.');
    },'acAdminMessage');};
    for(const [id,enabled] of [['acAddTeacher',true],['acRemoveTeacher',false]])$(id).onclick=()=>guarded(async()=>{
      if(!$('acTeacher').value||!activeCourse())throw Error('selection_required');
      await api('set_staff',{course_id:activeCourse(),member_id:$('acTeacher').value,enabled});
      await fillBoot();await teachers();await list();message(enabled?'담당 선생님을 지정했습니다.':'담당을 해제했습니다.');
    },'acAdminMessage');
  }
  window.addEventListener('beforeunload',e=>{if(dirty||busyUpload||recorder?.state==='recording'){backup();e.preventDefault();e.returnValue='';}});
  window.addEventListener('pagehide',()=>{testLesson?.stop();if(recordStream)recordStream.getTracks().forEach(t=>t.stop());});
  async function init(){
    const session=await MONC.requireSession();if(!session||!(await MONC.requireConsent()))return;user=session.user.id;window.WonderSubmission?.start(user);
    if(!await fillBoot())return;
    if(desk){window.MoncDraft?.identify(user);window.StaffNav?.academy(boot);setupDesk();if(boot.stage3)MONC_TERM.desk({api,openWork:open,openArchive:async(c,name,box)=>{
      const host=document.createElement('section');host.className='learn';
      let opened=false;
      const restore=()=>{opened=true;box.replaceChildren(host);host.scrollIntoView({block:'start'});};
      await MONC_LEARN({api,boot,desk,id:c.course,open,esc,date,guarded,labels,valid:()=>!opened||host.isConnected,record:{host,name,eid:c.id,restore}});
    },guideAccess:boot.usage_admin,reload:async()=>{await fillBoot();await list();}});if(boot.admin){const usage=await api('media_usage');$('acUsage').textContent='수업·챌린지 미디어 '+(usage.bytes/1e9).toFixed(2)+'GB · 삭제 대기 '+usage.expired+'개 · 삭제 실패 '+usage.failed+'개';}}
    else $('acEnrollment').onchange=()=>guarded(async()=>{offset=0;await list();});
    $('acPrevious').onclick=()=>guarded(async()=>{offset=Math.max(0,offset-30);await list();});$('acNext').onclick=()=>guarded(async()=>{offset+=30;await list();});
    if(!desk){
      const params=new URLSearchParams(location.search);
      const course=params.get('course'),task=params.get('task'),due=params.get('due');
      if(course&&task&&due){
        const enrollment=boot.enrollments.filter(e=>e.course_id===course&&e.starts_on<=due&&(!e.ends_on||e.ends_on>=due))
          .sort((a,b)=>b.starts_on.localeCompare(a.starts_on))[0];
        if(enrollment){
          $('acEnrollment').value=enrollment.id;
          if(await guarded(()=>open(task,enrollment.id)))return;
        }else{
          msg('이 과제와 연결된 수강 기록을 찾지 못했어요. 아래에서 수업을 선택해 주세요.',true);
        }
      }
    }
    if(!desk||!boot.stage3||location.hash!=='#students')await list();
  }
  guarded(init);
})();
