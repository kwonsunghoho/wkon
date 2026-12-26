/* 촬영본은 제출 전까지 현재 화면의 메모리에만 보관한다. */
window.MONC_INTRO = (() => {
  'use strict';
  const introSeconds = 100;
  const time = n => String(Math.floor(n/60)).padStart(2,'0')+':'+String(n%60).padStart(2,'0');
  const icons = {
    trash:'M4 6h16M9 6V3h6v3M6 6l1 15h10l1-15M10 10v7m4-7v7',
    upload:'M12 16V3m-5 5 5-5 5 5M4 15v5h16v-5',
    camera:'M3 6h12v12H3z M15 10l6-3v10l-6-3',
    rotate:'M3 10h18a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1v-9a1 1 0 0 1 1-1Zm15 4v3M6 7a7 7 0 0 1 12-2l1 2m0-4v4h-4',
    check:'M4 12l5 5L20 6', arrow:'M5 12h14m-6-6 6 6-6 6',
    back:'M19 12H5m6-6-6 6 6 6', mic:'M9 5a3 3 0 1 1 6 0v6a3 3 0 1 1-6 0zM5 10a7 7 0 0 0 14 0m-7 7v5',
  };
  const icon = name => `<svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="${icons[name]}"/></svg>`;

  function mount({root,task,work,version,lesson='',stopLesson,practice,stage,canEdit,canRemove,creditDay,esc,date,changed,flush,api,leave,done,backupKey,friendly}) {
    const $ = id => root.querySelector('#'+id);
    const abort = new AbortController(), events = {signal:abort.signal};
    if(stopLesson)root.addEventListener('play',e=>{
      if(e.target.matches('video')&&!e.target.closest('#wvLesson'))stopLesson();
    },{...events,capture:true});
    const full = !!task.fullbody;
    const auto = !!task.feed_class;
    const savedPrompt = (task.prompt || '').replace(' 반에 공유하면 같은 반 친구들과 영상에 댓글을 남길 수 있어요.', '');
    const prompt = full ? savedPrompt || '전신이 보이도록 직접 촬영한 답변 영상을 올려 주세요.'
      : !savedPrompt || savedPrompt === '가로 화면으로 1분 자기소개를 촬영해 제출해 주세요.'
        ? `가로 화면으로 최대 ${introSeconds}초까지 촬영할 수 있어요.` : savedPrompt;
    const day = new Date(Date.parse(task.due_at)+9*3600000).toISOString().slice(0,10);
    const feedUrl = task.intro_app && 'wonder-training.html?'+new URLSearchParams({app:task.intro_app,day,mission:task.id});
    const prev = task.previous, first = task.first_clip;
    const clips = [first && {...first,label:'첫 영상'},prev && first?.media_id!==prev.media_id && {...prev,label:'직전 영상'}].filter(x=>x?.media_id);
    const saved = version ? version.body : work.revision || work.draft ? work.draft : prev?.body;
    const live = !version && !stage && canEdit;
    const pair=full && (!!task.advanced || (practice && task.title==='3분 실전 영상면접'));
    const canShoot=live && (!full || pair);
    let busy=false, chosen=null, pending=null, confirmed=false, take=0;
    root.classList.add('wi');
    root.innerHTML=`
      <div class="wi-top"><button id="wiBack">${icon('back')} ${practice?'미션 테스트':feedUrl?'내 원더몬크':'과제 목록'}</button><span>${esc(date(task.due_at))} 마감</span></div>
      <h1>${full?esc(task.title):'1분 자기소개'}</h1>${lesson}
      ${live ? `<p class="wi-copy">${esc(prompt)}</p>
      <div id="wiStudio">
        ${full?'<input type="file" id="wiFile" accept="video/*,.mp4,.mov,.webm" hidden>':''}
        ${canShoot?cuePanel(pair,saved,esc):''}
        <div id="wiSlate" ${canShoot?'hidden':''}>
          <svg class="wi-person" viewBox="0 0 200 145" fill="none" aria-hidden="true" stroke-linecap="round" stroke-linejoin="round">
            <path stroke="#a8c7f0" stroke-width="2" d="M47 29V10h19m68 0h19v19M47 113v19h19m68 0h19v-19"/>
            <g stroke="#d3e4f9" stroke-width="2"><circle cx="100" cy="24" r="10"/>
            <path d="M90 42l-1 28 3 49h6l2-43 2 43h6l3-49-1-28m-21 25-7 8-4-3 5-28q2-6 12-7l5 6 5-6q10 1 12 7l5 28-4 3-7-8M89 70h22"/></g>
            <path stroke="#a8c7f0" d="M75 121h50" stroke-dasharray="3 4"/>
          </svg><small>머리부터 발끝까지 화면에 담아 주세요</small>
        </div>
        <video hidden class="${full?'wi-answer':''}" id="wiReview" playsinline controls></video>
        ${auto && practice ? '<div class="wi-sharing" id="wiSharing"><strong>최종 확정하면 테스트반에만 공유돼요</strong><span>실제 학생에게는 보이지 않아요. 개인 원고는 비공개예요.</span></div>' : auto?'<div class="wi-sharing" id="wiSharing"><strong>최종 확정하면 반 피드에 올라가요</strong><span>같은 반 학생과 담당 선생님만 볼 수 있어요. 개인 원고와 원더로그는 공유되지 않아요.</span></div>':''}
        ${canShoot?'<p class="wi-orient">'+icon('rotate')+'휴대폰을 가로로 돌려야 5초 점검이 시작돼요.</p>':''}
        ${canShoot && pair?'<button id="wiPractice" class="ac-primary">'+icon('camera')+' 3분 실전 촬영</button>':''}
        <div class="wi-btns"><button class="${pair?'':'ac-primary'}" id="wiOpen">${full?icon('upload')+' 영상 파일 선택':icon('camera')+' 카메라 연결'}</button>
          <button class="ac-primary" id="wiSubmit" hidden>임시 제출 ${icon('arrow')}</button></div>
        <button id="wiCancel" hidden>압축 취소</button>
        <progress aria-label="영상 처리 진행률" id="wiProgress" max="100" value="0" hidden></progress>
        <p id="wiStatus" role="status"></p>
        <p class="ac-meta" id="wiHelp">${pair?'두 문항을 연속으로 촬영해요. 미리 찍은 영상도 제출할 수 있어요.':full?'파일을 선택하면 기기에서 자동으로 압축해요. 미리 본 뒤 제출할 수 있어요.':`점검 영상에서 내 목소리를 확인한 뒤 최대 ${introSeconds}초간 촬영해요. 제출 전까지 다시 찍을 수 있어요.`}</p>
      </div>` : stage || version ? `<div class="wi-result">
        ${stage?`<div class="wi-line"><strong>임시 제출</strong><span>나만 보기</span></div>
          <p>${esc(date(stage.saved_at))} 저장</p>`:`<strong>${icon('check')} 최종 확정 완료${version.late?' · 지각':''}</strong>
        <p>${esc(date(version.submitted_at))} 제출</p>`}
        <button id="wiPlay">내 영상 보기</button><div id="wiPlayer"></div>
        ${stage?`<div class="wi-decision">
            <p><b>최종 확정해야 제출로 인정돼요.</b><br>확정한 시각을 기준으로 지각 여부를 판단해요.</p>
            <p>${practice?'확정하면 관리자 테스트반에만 공개돼요. 테스트반에서는 확정 후에도 삭제할 수 있어요.':(auto?'확정하면 같은 반에 공개돼요. ':'')+'확정 후에는 직접 삭제할 수 없어요.'}</p>
            ${creditDay?`<p>영합각 심화 DAY ${esc(creditDay)}도 함께 인정돼요.</p>`:''}
            ${canEdit?'<button id="wiFinal" class="ac-primary">최종 확정</button>':'<p>제출 가능 기간이 끝났어요.</p>'}
          </div>`:feedUrl?`<p>${task.feed_shared?'같은 반 피드에 영상을 공유했어요. 공유를 꺼도 제출 기록은 남아요.':'이 영상은 현재 반 피드에 공유되지 않아요.'}</p><button id="wiFeed" class="ac-primary">반 피드에서 공유 관리 ${icon('arrow')}</button>`:''}
        ${version&&!canRemove?'<p class="ac-meta">다시 제출해야 한다면 관리자에게 확정 해제를 요청해 주세요.</p>':''}
        ${(stage?canEdit:canRemove)?`<div class="wi-remove">
          <button id="wiRemove" aria-expanded="false" aria-controls="wiConfirm">${icon('trash')} ${stage?'임시 영상 삭제':'제출 영상 삭제'}</button>
          <div id="wiConfirm" hidden role="group" aria-labelledby="wiQuestion">
            <h2 id="wiQuestion">이 영상을 삭제할까요?</h2>
            <p>${stage?'삭제하면 새 영상을 올릴 수 있어요. 삭제한 영상은 복구할 수 없어요.':'영상은 복구할 수 없고, 다시 제출할 때까지 미제출로 표시돼요.'}${full&&!pair?'':' 원고는 남아요.'}</p>
            ${task.feed_shared?'<p>반 피드에서 이 영상과 장면 댓글이 사라져요.</p>':''}
            ${!stage&&creditDay?`<p>영합각 심화 DAY ${esc(creditDay)}도 다시 제출하면 함께 인정돼요.</p>`:''}
            <p class="wi-deadline">마감 후 다시 제출하면 지각으로 처리돼요.</p>
            <div><button id="wiKeep">취소</button><button id="wiDelete">영상 삭제</button></div>
          </div>
          <p id="wiStatus" role="status"></p>
        </div>`:''}
      </div>`:'<p>지금은 제출할 수 없는 미션이에요.</p>'}
      ${(!full || pair) && !live && saved?`<section class="wi-script">
        <div class="wi-line"><label for="acBody">내 원고</label><span>나만 보기</span></div>
        <textarea id="acBody" rows="6" readonly>${pair?MONC_INTERVIEW.readback(saved,esc):esc(saved)}</textarea>
      </section>`:''}
      ${clips.length?`<section class="wi-history"><h2>지난 자기소개</h2>
        ${clips.map((c,i)=>`<button data-history="${i}">${c.label} · ${esc(date(c.due_at).split('일')[0])}일 ${icon('arrow')}</button><div id="wiOld${i}"></div>`).join('')}</section>`:''}
      ${canShoot?`<dialog id="wiCamera" aria-label="영상면접 장비 점검과 촬영">
        <div class="wi-frame">
          <video id="wiLive" autoplay muted playsinline></video>
          <video id="wiTest" playsinline controls hidden></video>
          <div id="wiReference" tabindex="-1" hidden><img id="wiPage" alt="내 발표 자료" hidden><div id="wiText"></div><div id="wiTarget" hidden></div></div>
          <div id="wiResults" hidden></div>
          <div class="wi-livebar"><span id="wiMode"></span><b id="wiTime"></b></div>
          <div id="wiRotate" hidden role="status">${icon('rotate')}<strong>휴대폰을 가로로 돌려 주세요</strong><span>5초 점검은 가로 화면에서만 시작돼요.</span></div>
          <p id="wiOrientationWarning" hidden>${icon('rotate')}<span>세로로 돌리면 촬영이 중단돼요.</span></p>
          <div id="wiCount" hidden></div>
        </div>
        <div class="wi-controls">
          <audio id="wiVoice" preload="none" src="audio/wonder-camera-guide.wav"></audio>
          <div id="wiMeter" hidden><span id="wiSound"></span><meter id="wiLevel" min="0" max="1" value="0" aria-label="마이크 입력 세기"></meter></div>
          <div id="wiPager" class="wi-step" hidden><button aria-label="이전 장">‹</button><span></span><button aria-label="다음 장">›</button></div>
          <p id="wiTip" role="status"></p>
          <button id="wiListen" hidden>음성 안내 듣기</button>
          <button id="wiCheck">${icon('mic')} 5초 점검</button>
          <button id="wiNext" hidden>발표 준비</button>
          <button id="wiGaze" hidden>시선 연습</button>
          <button id="wiStart" class="ac-primary" aria-describedby="wiOrientationWarning" hidden>촬영 시작</button>
          <div id="wiGazeMenu" hidden>
            <label for="wiSpot">시선 연습 · 10초</label>
            <select id="wiSpot"><option>자료 중앙</option><option>자료 상단</option><option>카메라 렌즈 근처</option><option>자료 왼쪽</option><option>자료 오른쪽</option></select>
            <button id="wiTry">10초 녹화</button>
            <button id="wiCompare" hidden>결과 비교</button>
            <button id="wiReturn">발표 준비로</button>
          </div>
          <button id="wiContinue" hidden>계속 촬영</button>
          <button id="wiStop" hidden>촬영 종료</button>
          <button id="wiClose">닫기</button>
        </div>
      </dialog>`:''}`;
    const status = (text,error=false) => {
      const el=$('wiStatus');
      if(el){el.textContent=text;el.classList.toggle('ac-error',error);}
    };
    const protect = e => {if(busy || chosen || $('wiCamera')?.open){e.preventDefault();e.returnValue='';}};
    window.addEventListener('beforeunload',protect,events);
    const capture=canShoot?$(pair?'wiPractice':'wiOpen'):null;
    const captureLabel=capture?.innerHTML;
    const material=canShoot?cues($,events,pair,updateCapture):null;
    const camera=canShoot ? cameraRoom($,events,accept,status,material) : null;
    function updateCapture(){
      if(!capture||events.signal.aborted)return;
      const label=busy?($('wiCancel').hidden?'영상 저장 중…':'영상 압축 중…'):
        pending?.submitting?'저장 확인 필요':material.preparing()?'자료 준비 중…':'';
      capture.disabled=!!label;
      capture.innerHTML=label||(chosen?'다시 촬영':captureLabel);
    }
    function reset(){
      camera?.close();
      if(chosen)URL.revokeObjectURL(chosen.url);
      chosen=null;
      if(!confirmed)root.classList.remove('wi');
      abort.abort();
    }
    $('wiBack').onclick=async()=>{
      if(busy || (chosen && !confirm('이 화면을 나가면 제출하지 않은 영상이 사라집니다. 이동할까요?')))return;
      try{
        await flush();
        if(feedUrl){reset();location.href=feedUrl;}
        else {reset();await leave();}
      }catch(e){status(friendly(e),true);}
    };
    async function watch(id,box){
      stopLesson?.();
      box.textContent='영상을 불러오고 있어요.';
      try {
        const r=await MONC_MEDIA.read(id);
        if(r.expired){box.textContent='보관 기간이 끝난 영상이에요.';return;}
        const video=document.createElement('video');
        video.playsInline=video.controls=true;
        if(full)video.classList.add('wi-answer');
        video.src=r.url;
        box.replaceChildren(video);
        await video.play().catch(()=>{});
      }catch{box.textContent='영상을 열지 못했어요. 다시 시도해 주세요.';}
    }
    root.querySelectorAll('[data-history]').forEach(b=>b.onclick=()=>{
      const i=b.dataset.history;
      watch(clips[i].media_id,$('wiOld'+i));
    });
    if($('wiFeed'))$('wiFeed').onclick=()=>location.href=feedUrl;
    if($('wiPlay'))$('wiPlay').onclick=()=>watch(stage?.media_id||version.media.id,$('wiPlayer'));
    if($('wiFinal')){
      const request=crypto.randomUUID();
      $('wiFinal').onclick=async()=>{
        if(busy)return;
        busy=true;
        const controls=[...root.querySelectorAll('button')];
        controls.forEach(b=>b.disabled=true);
        $('wiPlayer').querySelector('video')?.pause();
        try{
          if(!confirmed){
            status('제출을 확정하고 있어요.');
            const payload={work_id:work.id,revision:work.revision,media_id:stage.media_id,body:work.draft||'',
              feed_class:task.feed_class,request_id:request,confirm_video:true};
            const send=()=>api('submit',payload);
            const result=window.WonderSubmission
              ? await WonderSubmission.submit({source:'daily',work:work.id},payload,send) : await send();
            if(!result?.ok)throw Error('confirm_failed');
            confirmed=true;
          }
          await done();
          reset();
        }catch(e){
          if(confirmed)$('wiFinal').textContent='제출 기록 열기';
          status(confirmed?'확정됐어요. 제출 기록을 다시 열어 주세요.':
            /video_feed_refresh|conflict|40001/.test(e.code+' '+e.message)?'제출 정보가 바뀌었어요. 미션을 다시 열어 확인해 주세요.':
            '확정 여부를 확인하지 못했어요. 다시 시도해 주세요.',true);
        }finally{
          busy=false;
          if(!abort.signal.aborted)controls.forEach(b=>b.disabled=confirmed && b.id!=='wiFinal' && b.id!=='wiBack');
        }
      };
    }
    if($('wiRemove')){
      function confirmRemoval(open){
        $('wiConfirm').hidden=!open;
        $('wiRemove').hidden=open;
        if($('wiFinal'))$('wiFinal').hidden=open;
        $('wiRemove').setAttribute('aria-expanded',String(open));
        status('');
        $(open?'wiKeep':'wiRemove').focus();
      }
      $('wiRemove').onclick=()=>{
        $('wiPlayer').querySelector('video')?.pause();
        confirmRemoval(true);
      };
      $('wiKeep').onclick=()=>confirmRemoval(false);
      $('wiConfirm').onkeydown=e=>{if(!busy && e.key==='Escape')confirmRemoval(false);};
      $('wiDelete').onclick=async()=>{
        if(busy)return;
        busy=true;
        const controls=[...root.querySelectorAll('button')];
        controls.forEach(b=>b.disabled=true);
        try{
          if(!confirmed){
            status('제출 영상을 삭제하고 있어요.');
            const result=await api(stage?'discard_video':'withdraw_video',{work_id:work.id,revision:work.revision,
              ...(stage?{media_id:stage.media_id}:{version_id:version.id})});
            if(!result?.removed)throw Error('remove_failed');
            confirmed=true;
            $('wiPlayer').replaceChildren();
          }
          await done();
          reset();
          const next=$('wiStatus');
          if(next)next.textContent=full?'삭제했어요. 새 영상을 올려 주세요.':'삭제했어요. 다시 촬영해 주세요.';
        }catch(e){
          if(confirmed){
            $('wiDelete').textContent='다시 열기';
            status('영상은 삭제됐어요. 제출 화면을 다시 열어 주세요.',true);
          }else{
            status(e.code==='40001'?'제출 기록이 바뀌었어요. 과제를 다시 열어 확인해 주세요.':
              e.code==='42501'?friendly(e):'삭제 여부를 확인하지 못했어요. 과제를 다시 열어 확인해 주세요.',true);
          }
        }finally{
          busy=false;
          if(!abort.signal.aborted)controls.forEach(b=>b.disabled=confirmed && b.id!=='wiDelete' && b.id!=='wiBack');
        }
      };
    }
    if(!live)return;
    const body=$('acBody');
    if(body)body.oninput=changed;
    if(body)try {
      const kept=JSON.parse(sessionStorage.getItem(backupKey));
      if(kept?.revision===work.revision && typeof kept.body==='string' && kept.body!==body.value){
        const b=document.createElement('button');
        b.textContent='저장되지 않은 원고 복원';
        b.onclick=()=>{body.value=kept.body;material.restore();changed();b.remove();};
        $('acSaveStatus').after(b);
      }
    }catch{}
    if(capture)capture.onclick=()=>{
      if(busy||pending?.submitting||material.preparing())return;
      stopLesson?.();
      root.querySelectorAll('video').forEach(v=>v.pause());
      if(chosen&&!full)status('다시 촬영을 마칠 때까지 '+take+'번째 영상이 유지돼요.');
      if(material.ready())camera.open();
    };
    if(full)$('wiOpen').onclick=()=>{
      stopLesson?.();
      root.querySelectorAll('video').forEach(v=>v.pause());
      $('wiFile').click();
    };
    if(full)$('wiFile').onchange=e=>{
      const file=e.target.files[0];
      e.target.value='';
      if(file)accept(file);
    };
    const size=n=>n<104858 ? Math.ceil(n/1024)+' KB' : (n/1048576).toFixed(1)+' MB';
    async function accept(source){
      if(busy)return;
      let file=source;
      // 카메라는 촬영 중에 압축한다. 기기가 비트율 설정을 무시한 경우에만 재압축한다.
      if(full || source.size>10*1024*1024){
        busy=true;
        const controller=new AbortController(), progress=$('wiProgress');
        const stop=()=>controller.abort();
        abort.signal.addEventListener('abort',stop,{once:true});
        $('wiOpen').disabled=$('wiBack').disabled=$('wiSubmit').disabled=true;
        $('wiCancel').onclick=stop;
        $('wiCancel').hidden=progress.hidden=false;
        updateCapture();
        progress.value=0;
        status('영상을 확인하고 있어요. 화면을 켜 두세요.');
        try{
          const {prepareMissionVideo}=await import('./wonder-video-file.js?v=20261222-full');
          file=await prepareMissionVideo(source,(fraction,attempt)=>{
            progress.value=Math.floor(fraction*100);
            status((attempt>1?'다시 압축 중 ':'압축 중 ')+progress.value+'% · 화면을 켜 두세요.');
          },controller.signal);
          controller.signal.throwIfAborted();
        }catch(e){
          const reason=controller.signal.aborted?'압축을 취소했어요.':/^[가-힣]/.test(e.message)?e.message:'영상을 준비하지 못했어요. 다시 시도해 주세요.';
          status(reason+(chosen?' 이전 영상이 유지돼요.':''),!controller.signal.aborted);
          return;
        }finally{
          busy=false;
          abort.signal.removeEventListener('abort',stop);
          if(!abort.signal.aborted){
            $('wiCancel').hidden=progress.hidden=true;
            $('wiOpen').disabled=$('wiBack').disabled=$('wiSubmit').disabled=false;
            updateCapture();
          }
        }
      }
      if(chosen)URL.revokeObjectURL(chosen.url);
      if(pair)capture.classList.remove('ac-primary');
      take++;
      chosen={file,url:URL.createObjectURL(file)};
      $('wiSubmit').textContent=full?'임시 제출':take+'번째 영상 임시 제출';
      $('wiReview').setAttribute('aria-label',full?task.title+' 미리보기':take+'번째 자기소개 영상');
      pending=null;
      $('wiProgress').value=0;
      $('wiReview').src=chosen.url;
      $('wiSlate').hidden=true;
      $('wiReview').hidden=$('wiSubmit').hidden=false;
      $('wiOpen').classList.remove('ac-primary');
      if(full)$('wiOpen').textContent='다시 선택';
      updateCapture();
      $('wiHelp').textContent='임시 제출한 영상은 나만 볼 수 있어요. 최종 확정 전까지 삭제하고 다시 올릴 수 있어요.';
      const amount=file.size<source.size ? size(source.size)+' → '+size(file.size) : size(file.size);
      status(amount+' · 소리와 화면을 확인해 주세요.');
    }
    $('wiSubmit').onclick=async()=>{
      if(!chosen||busy)return;
      busy=true;
      const progress=$('wiProgress'),target={source:'daily',work:work.id};
      let trace;
      $('wiReview').pause();
      $('wiOpen').disabled=$('wiBack').disabled=$('wiSubmit').disabled=true;
      updateCapture();
      if(body){
        body.readOnly=true;
        $('wiScriptPanel').inert=true;
      }
      try {
        await flush();
        pending ||= {};
        const p=pending;
        if(!confirmed){
          status('영상을 올리고 있어요. 화면을 닫지 마세요.');
          progress.hidden=false;
          if(!p.media)trace=window.WonderSubmission?.attempt(target,'prepare');
          p.ticket ||= await MONC_MEDIA.prepare(work.id,chosen.file);
          if(!p.sent){
            if(trace)trace.stage='upload';
            if(p.resume)await p.resume();
            else await MONC_MEDIA.upload(p.ticket,chosen.file,n=>progress.value=n);
            p.sent=true;
          }
          if(trace){trace.stage='finish';trace.pct=100;}
          p.media ||= await MONC_MEDIA.finish(p.ticket.id);
          trace?.done();
          trace=null;
          status('나만 볼 수 있도록 저장하고 있어요.');
          p.submitting=true;
          const result=await api('stage_video',{work_id:work.id,revision:work.revision,body:body?.value||'',media_id:p.media.id});
          if(!result?.staged)throw Error('stage_failed');
          confirmed=true;
        }
        await done();
        reset();
      }catch(e){
        if(trace?.stage==='upload')trace.pct=progress.value;
        trace?.fail(e);
        if(e.resume && pending)pending.resume=e.resume;
        $('wiSubmit').textContent=confirmed?'임시 영상 열기':'다시 시도';
        status(confirmed?'임시 저장됐어요. 영상을 다시 열어 주세요.':/video_feed_refresh/.test(e.message)?friendly(e):pending?.submitting?'임시 저장 여부를 확인하지 못했어요. 다시 시도해 주세요.':
          pending?'업로드를 완료하지 못했어요. 이 화면에서 다시 시도해 주세요.':friendly(e),true);
      }finally{
        busy=false;
        progress.hidden=true;
        if(!abort.signal.aborted){
          $('wiBack').disabled=$('wiSubmit').disabled=false;
          $('wiOpen').disabled=!!pending?.submitting;
          updateCapture();
          if(body)body.readOnly=$('wiScriptPanel').inert=!!pending?.submitting;
        }
      }
    };
  }

  // 비공개 원고와 본 촬영에 표시할 자료를 분리한다.
  function cuePanel(pair,saved,esc){
    return `<div class="wi-cues">
      <div class="wi-line"><strong>촬영 중 볼 자료</strong><small>나만 보기</small></div>
      <div class="wi-types" role="group" aria-label="촬영 자료 선택">
        <button data-cue="script" aria-pressed="true">스크립트 입력</button>
        <button data-cue="slides" aria-pressed="false">PPT 업로드</button>
      </div>
      ${MONC_INTERVIEW.form(pair,saved,esc)}
      <div id="wiSlidesPanel" hidden>
        <input type="file" id="wiDeck" hidden accept=".pptx,.pdf,.png,.jpg,.jpeg,.webp">
        <button id="wiPick">자료 선택</button>
        <small id="wiFilename" role="status">PPTX · PDF · 이미지 한 파일, 최대 20장 · 50MB</small>
        <img id="wiPreview" alt="촬영 자료 미리보기" hidden>
        <div id="wiBrowse" class="wi-step" hidden><button aria-label="이전 장 미리보기">‹</button><span></span><button aria-label="다음 장 미리보기">›</button></div>
      </div>
      <p>촬영 중에는 왼쪽 위에 내 얼굴이 작게 보여요. 발표자료는 영상에 녹화되지 않아요.</p>
    </div>`;
  }
  function cues($,events,pair,updateCapture){
    const summary=MONC_INTERVIEW.setup($,pair,events);
    const controls=$('wiScriptPanel').closest('.wi-cues'),tabs=controls.querySelectorAll('[data-cue]');
    const image=$('wiPreview'),file=$('wiDeck'),pick=$('wiPick'),name=$('wiFilename');
    const stage=$('wiReference'),screen=$('wiPage'),text=$('wiText'),browse=$('wiBrowse'),pager=$('wiPager');
    let kind='script',pages=[],index=0,loading=false;
    const release=list=>list.forEach(src=>{if(src.startsWith('blob:'))URL.revokeObjectURL(src);});
    function show(n){
      index=Math.max(0,Math.min(pages.length-1,n));
      if(pages.length){
        image.src=pages[index];
        if(!stage.hidden && kind==='slides')screen.src=pages[index];
      }
      for(const row of [browse,pager]){
        row.hidden=kind!=='slides'||pages.length<2;
        row.firstElementChild.disabled=index===0;
        row.lastElementChild.disabled=index===pages.length-1;
        row.querySelector('span').textContent=(index+1)+' / '+pages.length;
      }
    }
    for(const row of [browse,pager]){
      row.firstElementChild.onclick=()=>show(index-1);
      row.lastElementChild.onclick=()=>show(index+1);
    }
    for(const tab of tabs)tab.onclick=()=>{
      kind=tab.dataset.cue;
      for(const t of tabs)t.setAttribute('aria-pressed',String(t===tab));
      $('wiSlidesPanel').hidden=kind!=='slides';
      $('wiScriptPanel').hidden=kind!=='script';
      show(index);
      updateCapture();
    };
    pick.onclick=()=>file.click();
    file.onchange=async()=>{
      const f=file.files[0];file.value='';
      if(!f||loading)return;
      loading=pick.disabled=true;
      updateCapture();
      name.textContent='자료를 준비하고 있어요.';
      release(pages);pages=[];image.hidden=browse.hidden=true;image.removeAttribute('src');
      try{
        const {readSlides}=await import('./wonder-slides.js?v=2');
        const result=await readSlides(f);
        if(events.signal.aborted){release(result);return;}
        if(!result.length)throw Error('표시할 장이 없어요.');
        pages=result;show(0);image.hidden=false;pick.textContent='다른 자료 선택';
        name.textContent=f.name+(/\.pptx$/i.test(f.name)?' · 글꼴이나 배치가 다르면 PDF로 저장해 주세요.':'');
      }catch(e){name.textContent=/[가-힣]/.test(e.message)?e.message:'자료를 열지 못했어요. PDF나 이미지로 다시 선택해 주세요.';}
      finally{loading=pick.disabled=false;updateCapture();}
    };
    let down;
    stage.addEventListener('touchstart',e=>{down=e.touches[0]?.clientX;},{passive:true,...events});
    stage.addEventListener('touchend',e=>{
      const delta=e.changedTouches[0]?.clientX-down;
      if(kind==='slides' && Math.abs(delta)>45)show(index+(delta<0?1:-1));
    },events);
    document.addEventListener('keydown',e=>{
      if(!$('wiCamera').open||stage.hidden||kind!=='slides'||!['ArrowLeft','ArrowRight'].includes(e.key))return;
      e.preventDefault();show(index+(e.key==='ArrowLeft'?-1:1));
    },events);
    events.signal.addEventListener('abort',()=>{release(pages);pages=[];},{once:true});
    return {
      seconds:()=>pair?180:introSeconds,restore:summary.restore,
      preparing:()=>kind==='slides' && loading,
      ready(){
        if(kind==='slides' && !pages.length){if(!loading)pick.click();return false;}
        if(kind==='script')return summary.ready();
        return true;
      },
      display(){
        const deck=kind==='slides';
        stage.hidden=false;
        screen.hidden=!deck;text.hidden=deck;
        if(!deck)summary.display(text);
        show(index);
      },
      hide(){stage.hidden=pager.hidden=true;screen.removeAttribute('src');text.textContent='';}
    };
  }

  function cameraRoom($,events,accept,status,material){
    const dialog=$('wiCamera'),live=$('wiLive'),test=$('wiTest'),start=$('wiStart'),check=$('wiCheck'),
      stop=$('wiStop'),exit=$('wiClose'),tip=$('wiTip'),clock=$('wiTime'),mode=$('wiMode'),count=$('wiCount');
    let stream,rec,ticker,deadline,testURL,stage='',generation=0;
    const landscape=()=>live.videoWidth>live.videoHeight && live.videoHeight>0 &&
      (!matchMedia('(pointer:coarse)').matches || matchMedia('(orientation:landscape)').matches);
    const rotate=$('wiRotate'),rotateCaption=rotate.querySelector('span'),warning=$('wiOrientationWarning');
    const initialCaption=rotateCaption.textContent;
    const listen=$('wiListen'),guide=$('wiVoice'),meter=$('wiMeter'),sound=$('wiSound'),bar=$('wiLevel');
    let audio,analyser,samples,peak=0,heard=false,guided=false;
    function stopVoice(){
      guide.pause();
    }
    function quiet(){
      stopVoice();
      if(audio)audio.close().catch(()=>{});
      audio=analyser=samples=null;
      listen.hidden=meter.hidden=true;
    }
    function measure(){
      if(!analyser||audio.state!=='running')return;
      analyser.getByteTimeDomainData(samples);
      let sum=0;
      for(const value of samples)sum+=((value-128)/128)**2;
      const rms=Math.sqrt(sum/samples.length);
      peak=Math.max(peak,rms);
      bar.value=Math.min(1,rms*8);
      sound.textContent=rms>.008?'목소리 감지':'마이크 입력';
      meter.hidden=false;
    }
    function startMeter(){
      peak=0;
      try{
        const Context=window.AudioContext||window.webkitAudioContext;
        if(!audio){
          audio=new Context();
          analyser=audio.createAnalyser();analyser.fftSize=1024;
          samples=new Uint8Array(analyser.fftSize);
          audio.createMediaStreamSource(stream).connect(analyser);
        }
        audio.resume().catch(()=>{});
      }catch{meter.hidden=true;}
    }
    async function playSound(){
      if(!rotate.hidden||stage!=='ready'&&stage!=='tested')return;
      const player=stage==='ready'?guide:test;
      const id=generation;
      try{
        player.muted=false;player.defaultMuted=false;
        if(player.volume===0)player.volume=1;
        if(player.readyState)player.currentTime=0;
        await player.play();
        if(id!==generation)return;
        if(player===test&&stage==='tested'){heard=true;position();}
      }catch{
        if(id!==generation||!rotate.hidden||player===test&&stage!=='tested'||player===guide&&(stage!=='ready'||!guided))return;
        tip.textContent=player===guide?'음성 안내 듣기를 누르거나 화면의 인사말을 읽어 주세요.':'내 목소리 듣기를 눌러 소리를 확인해 주세요.';
      }
    }
    listen.onclick=playSound;
    function clear(){clearInterval(ticker);clearTimeout(deadline);count.hidden=true;}
    function stopDevices(){
      if(rec && rec.state!=='inactive')rec.stop();
      rec=null;
      stream?.getTracks().forEach(t=>t.stop());
      live.srcObject=stream=null;
    }
    function dropTest(){
      test.pause();
      test.removeAttribute('src');
      if(testURL)URL.revokeObjectURL(testURL);
      testURL=null;
      test.hidden=true;
      live.hidden=false;
    }
    function close(){
      ++generation;
      clear();quiet();stopDevices();dropTest();material.hide();dialog.classList.remove('wi-answering','wi-gazing');
      clearTrials();exit.hidden=false;next.hidden=gaze.hidden=menu.hidden=target.hidden=resume.hidden=true;
      stop.textContent='촬영 종료';
      stage='';rotate.hidden=warning.hidden=true;
      if(dialog.open)dialog.close();
    }
    function fail(message){
      close();
      status(message,true);
    }
    function position(){
      if(!stream)return;
      const ok=landscape();
      if(!ok && ['record','check','count','gaze','trial','preview'].includes(stage)){
        fail('가로 화면이 바뀌어 촬영을 중단했어요. 가로로 돌린 뒤 다시 연결해 주세요.');
        return;
      }
      if(stage!=='ready'&&stage!=='tested')return;
      const reviewed=stage==='tested';
      check.disabled=check.hidden=listen.hidden=!ok;
      next.hidden=next.disabled=!ok||!reviewed;
      if(!ok){
        if(rotate.hidden)rotateCaption.textContent=reviewed?
          '점검 영상은 그대로 있어요. 가로로 돌리면 이어서 준비할 수 있어요.':initialCaption;
        rotate.hidden=false;
        if(reviewed)test.pause();
        else if(guided){stopVoice();guided=false;}
        tip.textContent='화면이 그대로라면 회전 잠금을 풀어 주세요.';
        return;
      }
      rotate.hidden=true;
      if(!reviewed){
        tip.textContent='“안녕하세요. 만나서 반갑습니다.”라고 말해 보세요.';
        if(!guided){guided=true;playSound();}
      }else{
        tip.textContent=audio?.state==='running' && peak<.008?
          '목소리가 작거나 들리지 않아요. 마이크를 확인하고 다시 점검해 주세요.':
          heard?'내 목소리를 확인한 뒤 촬영을 시작하세요.':'내 목소리 듣기로 소리를 확인해 주세요.';
      }
    }
    const valid=()=>stream && [stream.getAudioTracks()[0],stream.getVideoTracks()[0]].every(t=>t && t.readyState==='live' && !t.muted);
    async function open(){
      check.innerHTML=icon('mic')+' 5초 점검';
      if(!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder){
        status('카메라 녹화를 지원하는 브라우저에서 열어 주세요.',true);return;
      }
      close();
      const id=generation;
      if($('wiStatus').classList.contains('ac-error'))status('');
      stage='loading';guided=false;
      mode.textContent='장비 점검';clock.textContent='00:05';
      tip.textContent='카메라와 마이크 사용을 허용해 주세요.';
      start.hidden=check.hidden=stop.hidden=true;
      exit.textContent='닫기';
      dialog.showModal();
      try{
        const s=await navigator.mediaDevices.getUserMedia({
          video:{facingMode:'user',width:{ideal:1280},height:{ideal:720},frameRate:{ideal:25}},audio:{echoCancellation:true}
        });
        if(id!==generation){s.getTracks().forEach(t=>t.stop());return;}
        stream=s;
        for(const track of s.getTracks()){
          track.onended=()=>{if(id===generation)fail('장비 연결이 끊겼어요. 카메라와 마이크를 다시 연결해 주세요.');};
          track.onmute=()=>{if(id===generation && ['record','check','count','trial','preview','gaze'].includes(stage))fail('카메라나 마이크가 중단됐어요. 다시 연결해 주세요.');};
        }
        live.srcObject=s;
        await live.play();
        if(id!==generation)return;
        stage='ready';listen.textContent='음성 안내 듣기';position();
      }catch(e){
        if(id===generation)fail(e.name==='NotAllowedError'?'카메라와 마이크 권한을 허용한 뒤 다시 연결해 주세요.':'카메라와 마이크를 연결하지 못했어요. 다른 앱에서 사용 중인지 확인해 주세요.');
      }
    }
    function run(seconds,draw,finish){
      clear();
      const end=performance.now()+seconds*1000;
      const tick=()=>draw(Math.max(0,Math.ceil((end-performance.now())/1000)));
      tick();ticker=setInterval(tick,100);
      deadline=setTimeout(()=>{clear();finish();},seconds*1000);
    }
    function record(kind){
      const trial=kind==='check',gazing=kind==='gaze';
      if(!valid()||!landscape()){fail('가로 화면과 장비 연결을 확인한 뒤 다시 시도해 주세요.');return;}
      const id=generation, chunks=[];
      stage=gazing?'trial':kind;
      listen.hidden=true;
      start.hidden=check.hidden=true;stop.hidden=trial||gazing;exit.hidden=stage==='record';
      exit.textContent='취소';
      mode.textContent=trial?'장비 점검 중':gazing?'시선 연습 중':'촬영 중';
      tip.textContent=trial?'안녕하세요. 만나서 반갑습니다.':'';
      const type=['video/mp4;codecs=avc1.42E01E,mp4a.40.2','video/mp4','video/webm;codecs=vp8,opus','video/webm'].find(t=>MediaRecorder.isTypeSupported(t));
      try{
        const r=rec=new MediaRecorder(stream,{...(type?{mimeType:type}:{}),videoBitsPerSecond:1100000,audioBitsPerSecond:96000});
        r.ondataavailable=e=>{if(e.data.size)chunks.push(e.data);};
        r.onerror=()=>{if(id===generation)fail('촬영에 실패했어요. 장비 연결을 확인해 주세요.');};
        r.onstop=()=>{
          if(id!==generation)return;
          if(!chunks.length||stage!=='finishing'||!valid()||(!trial&&!landscape())){
            fail('촬영이 중단됐어요. 장비를 확인하고 다시 촬영해 주세요.');return;
          }
          const mime=(chunks[0].type||r.mimeType||type||'video/webm').split(';')[0];
          const file=new File(chunks,(material.seconds()===180?'영상면접.':'1분-자기소개.')+(mime==='video/mp4'?'mp4':'webm'),{type:mime});
          if(gazing){
            const place=spot.value;
            if(trials.has(place))URL.revokeObjectURL(trials.get(place));
            trials.set(place,URL.createObjectURL(file));
            practice();review();
          }else if(trial){
            stage='tested';mode.textContent='점검 영상';clock.textContent='00:05';
            heard=false;meter.hidden=true;listen.hidden=false;listen.textContent='내 목소리 듣기';
            live.hidden=true;test.hidden=false;
            test.src=testURL=URL.createObjectURL(file);
            check.textContent='다시 점검';
            position();playSound();
          }else{close();accept(file);}
        };
        r.start();
        run(trial?5:gazing?10:material.seconds(),n=>{clock.textContent=time(n);if(trial)measure();},finish);
      }catch{fail('이 기기에서 촬영을 시작하지 못했어요. 다른 브라우저에서 다시 시도해 주세요.');}
    }
    function finish(){
      if(rec?.state!=='recording')return;
      clear();stage='finishing';stop.hidden=resume.hidden=true;rec.stop();
    }
    const next=$('wiNext'),gaze=$('wiGaze'),menu=$('wiGazeMenu'),spot=$('wiSpot'),target=$('wiTarget'),
      compare=$('wiCompare'),resume=$('wiContinue'),results=$('wiResults'),back=$('wiReturn');
    const trials=new Map();
    function clearTrials(){
      for(const url of trials.values())URL.revokeObjectURL(url);
      trials.clear();results.replaceChildren();results.hidden=true;
    }
    function review(){
      if(!trials.size || stage!=='gaze')return;
      results.replaceChildren();
      for(const [label,url] of trials){
        const box=document.createElement('div'),title=document.createElement('b'),video=document.createElement('video');
        title.textContent=label;
        video.src=url;video.controls=video.playsInline=true;
        video.onplay=()=>results.querySelectorAll('video').forEach(v=>{if(v!==video)v.pause();});
        box.append(title,video);results.append(box);
      }
      results.hidden=false;target.hidden=true;compare.hidden=true;
      $('wiSpot').hidden=$('wiTry').hidden=true;
      back.textContent='다시 연습';
      mode.textContent='시선 비교';
    }
    function setSpot(){
      const [x,y]=[[50,50],[50,10],[50,0],[22,50],[78,50]][spot.selectedIndex];
      target.style.left=x+'%';target.style.top=y+'%';
      target.classList.toggle('wi-lens',spot.selectedIndex===2);
      target.hidden=false;
    }
    function practice(){
      if(!valid()||!landscape())return fail('카메라를 확인하고 가로로 다시 연결해 주세요.');
      stage='gaze';results.replaceChildren();results.hidden=true;
      warning.hidden=true;
      exit.textContent='닫기';mode.textContent='시선 연습';clock.textContent='00:10';
      dialog.classList.add('wi-gazing');
      menu.hidden=exit.hidden=$('wiSpot').hidden=$('wiTry').hidden=back.hidden=false;
      start.hidden=gaze.hidden=true;
      compare.hidden=!trials.size;back.textContent='발표 준비로';
      setSpot();
    }
    function prepare(){
      if(!valid()||!landscape())return fail('카메라를 확인하고 가로로 다시 연결해 주세요.');
      quiet();dropTest();live.play().catch(()=>{});
      stage='preview';start.hidden=gaze.hidden=exit.hidden=false;
      warning.hidden=!matchMedia('(pointer:coarse)').matches;
      next.hidden=check.hidden=menu.hidden=target.hidden=results.hidden=true;
      results.replaceChildren();
      dialog.classList.remove('wi-gazing');
      dialog.classList.add('wi-answering');
      material.display();mode.textContent='발표 준비';clock.textContent=time(material.seconds());
      tip.textContent='';exit.textContent='닫기';
      $('wiReference').focus({preventScroll:true});
    }
    compare.onclick=review;
    back.onclick=()=>results.hidden?prepare():practice();
    spot.onchange=setSpot;
    gaze.onclick=practice;
    $('wiTry').onclick=()=>{
      if(stage!=='gaze'||!results.hidden)return;
      menu.hidden=true;record('gaze');
    };
    next.onclick=prepare;
    function testNow(){
      if(!['ready','tested'].includes(stage)||!landscape())return;
      stopVoice();dropTest();startMeter();next.hidden=true;record('check');
    }
    check.onclick=testNow;
    guide.onended=()=>{if(stage==='ready')testNow();};
    start.onclick=()=>{
      if(stage!=='preview')return;
      clearTrials();target.hidden=menu.hidden=start.hidden=gaze.hidden=warning.hidden=true;
      stage='count';mode.textContent='촬영 준비';clock.textContent=time(material.seconds());
      exit.textContent='취소';
      run(5,n=>{count.hidden=false;count.textContent=n;},()=>record('record'));
    };
    function stopPrompt(ask){
      resume.hidden=!ask;stop.textContent=ask?'종료하고 저장':'촬영 종료';
      mode.textContent=ask?'종료할까요?':'촬영 중';
    }
    stop.onclick=()=>{if(stage==='record')resume.hidden?stopPrompt(true):finish();};
    resume.onclick=()=>stopPrompt(false);
    exit.onclick=close;
    dialog.oncancel=e=>{
      e.preventDefault();
      if(stage==='record')stopPrompt(resume.hidden);
      else if(stage!=='finishing')close();
    };
    live.onresize=position;
    matchMedia('(orientation:landscape)').addEventListener('change',position,events);
    window.addEventListener('resize',position,events);
    window.addEventListener('pagehide',close,events);
    document.addEventListener('visibilitychange',()=>{
      if(document.hidden && dialog.open)fail('화면을 벗어나 장비 연결을 종료했어요. 다시 연결해 주세요.');
    },events);
    return {open,close};
  }
  return {mount};
})();
