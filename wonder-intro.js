/* 촬영본은 제출 전까지 현재 화면의 메모리에만 보관한다. */
window.MONC_INTRO = (() => {
  'use strict';
  const time = n => String(Math.floor(n/60)).padStart(2,'0')+':'+String(n%60).padStart(2,'0');
  const icons = {
    camera:'M3 6h12v12H3z M15 10l6-3v10l-6-3',
    check:'M4 12l5 5L20 6', arrow:'M5 12h14m-6-6 6 6-6 6',
    back:'M19 12H5m6-6-6 6 6 6', mic:'M9 5a3 3 0 1 1 6 0v6a3 3 0 1 1-6 0zM5 10a7 7 0 0 0 14 0m-7 7v5',
  };
  const icon = name => `<svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="${icons[name]}"/></svg>`;

  function mount({root,task,work,version,canEdit,esc,date,changed,flush,api,leave,done,backupKey,friendly}) {
    const $ = id => root.querySelector('#'+id);
    const abort = new AbortController(), events = {signal:abort.signal};
    const day = new Date(Date.parse(task.due_at)+9*3600000).toISOString().slice(0,10);
    const feedUrl = task.intro_app && 'wonder-training.html?'+new URLSearchParams({app:task.intro_app,day,mission:task.id});
    const prev = task.previous, first = task.first_clip;
    const clips = [first && {...first,label:'첫 영상'},prev && first?.media_id!==prev.media_id && {...prev,label:'직전 영상'}].filter(x=>x?.media_id);
    const saved = version ? version.body : work.revision || work.draft ? work.draft : prev?.body;
    const live = !version && canEdit;
    let busy=false, chosen=null, pending=null, confirmed=false, take=0;
    root.classList.add('wi');
    root.innerHTML=`
      <div class="wi-top"><button id="wiBack">${icon('back')} ${feedUrl?'내 원더몬크':'과제 목록'}</button><span>${esc(date(task.due_at))} 마감</span></div>
      <h1>1분 자기소개</h1>
      ${live ? `<p class="wi-copy">${esc(task.prompt || '가로 화면으로 1분 자기소개를 촬영해 제출해 주세요. 반에 공유하면 같은 반 친구들과 영상에 댓글을 남길 수 있어요.')}</p>
      <div id="wiStudio">
        <div id="wiSlate">
          <div class="wi-line"><span>${icon('camera')} 가로 촬영</span><b>01:00</b></div>
          <svg class="wi-guide" viewBox="0 0 300 150" fill="none" aria-hidden="true" stroke-linecap="round">
            <path stroke="#a8c7f0" stroke-width="2" d="M17 37V18h20m226 0h20v19M17 113v19h20m226 0h20v-19"/>
            <path stroke="#d3e4f9" stroke-width="1.7" d="M88 143c4-22 35-21 43-36l1-10m36 0 1 10c8 15 39 14 43 36M123 63c0-45 54-45 54 0 0 22-13 39-27 39s-27-17-27-39Z"/>
            <path stroke="#a8c7f0" stroke-dasharray="3 5" d="M32 64h236"/><circle fill="#fff" cx="150" cy="15" r="3"/>
          </svg>
          <small>눈높이에 카메라를 맞춰 주세요</small>
        </div>
        <video hidden id="wiReview" playsinline controls></video>
        <div class="wi-btns"><button class="ac-primary" id="wiOpen">${icon('camera')} 카메라 연결</button>
          <button class="ac-primary" id="wiSubmit" hidden>이 영상 제출하기 ${icon('arrow')}</button></div>
        <progress id="wiProgress" max="100" value="0" hidden></progress>
        <p id="wiStatus" role="status"></p>
        <p class="ac-meta" id="wiHelp">5초간 장비를 점검한 뒤 촬영할 수 있어요. 제출 전에는 몇 번이든 다시 찍을 수 있어요.</p>
      </div>` : version ? `<div class="wi-result"><strong>${icon('check')} 제출 완료${version.late?' · 지각':''}</strong>
        <p>${esc(date(version.submitted_at))} 제출</p>
        <button id="wiPlay">내 영상 보기</button><div id="wiPlayer"></div>
        ${feedUrl?`<p>반 공유를 켜면 같은 반 친구들이 영상에 댓글을 남길 수 있어요. 원고는 공유되지 않아요.</p><button id="wiFeed" class="ac-primary">제출 확인 · 반 공유 ${icon('arrow')}</button>`:''}
      </div>`:'<p>지금은 제출할 수 없는 미션이에요.</p>'}
      ${live || saved?`<section class="wi-script">
        <div class="wi-line"><label for="acBody">자기소개 원고</label><span>나만 보기</span></div>
        <textarea id="acBody" maxlength="30000" rows="5" placeholder="표정과 시선을 연습할 자기소개를 적어 보세요." ${live?'':'readonly'}>${esc(saved)}</textarea>
        <p id="acSaveStatus" role="status" class="ac-meta">${live ? (!work.revision && prev?.body?'직전 원고를 불러왔어요. 수정하면 자동 저장돼요.':'선택 사항 · 입력하면 자동 저장돼요.') : ''}</p>
      </section>`:''}
      ${clips.length?`<section class="wi-history"><h2>지난 자기소개</h2>
        ${clips.map((c,i)=>`<button data-history="${i}">${c.label} · ${esc(date(c.due_at).split('일')[0])}일 ${icon('arrow')}</button><div id="wiOld${i}"></div>`).join('')}</section>`:''}
      ${live?`<dialog id="wiCamera" aria-label="1분 자기소개 촬영">
        <div class="wi-frame">
          <video id="wiLive" autoplay muted playsinline></video>
          <video id="wiTest" playsinline controls hidden></video>
          <div class="wi-livebar"><span id="wiMode"></span><b id="wiTime"></b></div>
          <div id="wiCount" hidden></div>
        </div>
        <div class="wi-controls">
          <p id="wiTip" role="status"></p>
          <button id="wiCheck">${icon('mic')} 5초 점검</button>
          <button id="wiStart" class="ac-primary">촬영 시작</button>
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
    const camera=live ? cameraRoom($,events,accept,status) : null;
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
      box.textContent='영상을 불러오고 있어요.';
      try {
        const r=await MONC_MEDIA.read(id);
        if(r.expired){box.textContent='보관 기간이 끝난 영상이에요.';return;}
        const video=document.createElement('video');
        video.playsInline=video.controls=true;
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
    if($('wiPlay'))$('wiPlay').onclick=()=>watch(version.media.id,$('wiPlayer'));
    if(!live)return;
    const body=$('acBody');
    body.oninput=changed;
    try {
      const kept=JSON.parse(sessionStorage.getItem(backupKey));
      if(kept?.revision===work.revision && typeof kept.body==='string' && kept.body!==body.value){
        const b=document.createElement('button');
        b.textContent='저장되지 않은 원고 복원';
        b.onclick=()=>{body.value=kept.body;changed();b.remove();};
        $('acSaveStatus').after(b);
      }
    }catch{}
    $('wiOpen').onclick=()=>{
      root.querySelectorAll('video').forEach(v=>v.pause());
      if(chosen)status('다시 촬영을 마칠 때까지 '+take+'번째 영상이 유지돼요.');
      camera.open();
    };
    function accept(file){
      if(chosen)URL.revokeObjectURL(chosen.url);
      take++;
      chosen={file,url:URL.createObjectURL(file)};
      $('wiSubmit').textContent=take+'번째 영상 제출';
      $('wiReview').setAttribute('aria-label',take+'번째 자기소개 영상');
      pending=null;
      $('wiProgress').value=0;
      $('wiReview').src=chosen.url;
      $('wiSlate').hidden=true;
      $('wiReview').hidden=$('wiSubmit').hidden=false;
      $('wiOpen').classList.remove('ac-primary');
      $('wiOpen').textContent='다시 촬영';
      $('wiHelp').textContent='제출 후에는 바꿀 수 없어요. 영상은 2개월간 보관되며 반 공유는 제출 후에 선택해요.';
      status(take+'번째 영상의 소리와 화면을 확인해 주세요.');
    }
    $('wiSubmit').onclick=async()=>{
      if(!chosen||busy)return;
      busy=true;
      const progress=$('wiProgress'),target={source:'daily',work:work.id};
      let trace;
      $('wiReview').pause();
      $('wiOpen').disabled=$('wiBack').disabled=$('wiSubmit').disabled=body.readOnly=true;
      try {
        await flush();
        pending ||= {request_id:crypto.randomUUID()};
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
          status('제출을 확인하고 있어요.');
          p.submitting=true;
          const payload={work_id:work.id,revision:work.revision,body:body.value,media_id:p.media.id,request_id:p.request_id};
          const send=()=>api('submit',payload);
          if(window.WonderSubmission)await WonderSubmission.submit(target,payload,send);
          else await send();
          confirmed=true;
        }
        await done();
        reset();
      }catch(e){
        if(trace?.stage==='upload')trace.pct=progress.value;
        trace?.fail(e);
        if(e.resume && pending)pending.resume=e.resume;
        $('wiSubmit').textContent=confirmed?'제출 기록 열기':'다시 시도';
        status(confirmed?'제출됐어요. 기록을 다시 열어 주세요.':pending?.submitting?'제출 확인이 지연되고 있어요. 같은 영상으로 다시 시도해 주세요.':
          pending?'업로드를 완료하지 못했어요. 이 화면에서 다시 시도해 주세요.':friendly(e),true);
      }finally{
        busy=false;
        progress.hidden=true;
        if(!abort.signal.aborted){
          $('wiBack').disabled=$('wiSubmit').disabled=false;
          $('wiOpen').disabled=body.readOnly=!!pending?.submitting;
        }
      }
    };
  }

  function cameraRoom($,events,accept,status){
    const dialog=$('wiCamera'),live=$('wiLive'),test=$('wiTest'),start=$('wiStart'),check=$('wiCheck'),
      stop=$('wiStop'),exit=$('wiClose'),tip=$('wiTip'),clock=$('wiTime'),mode=$('wiMode'),count=$('wiCount');
    let stream,rec,ticker,deadline,testURL,stage='',generation=0;
    const landscape=()=>live.videoWidth>live.videoHeight && live.videoHeight>0 &&
      (!matchMedia('(pointer:coarse)').matches || matchMedia('(orientation:landscape)').matches);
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
      clear();stopDevices();dropTest();
      stage='';
      if(dialog.open)dialog.close();
    }
    function fail(message){
      close();
      status(message,true);
    }
    function position(){
      if(!stream)return;
      const ok=landscape();
      if(!ok && ['record','check','count'].includes(stage)){
        fail('가로 화면이 바뀌어 촬영을 중단했어요. 가로로 돌린 뒤 다시 연결해 주세요.');
      }else if(stage==='ready'){
        check.disabled=!ok;
        start.disabled=true;
        tip.textContent=ok?'“안녕하세요. 만나서 반갑습니다.”라고 말해 보세요.':'휴대폰을 가로로 돌려 주세요. 화면 회전 잠금도 확인해 주세요.';
      }else if(stage==='tested'){
        start.disabled=check.disabled=!ok;
        tip.textContent=ok?'소리와 화면을 확인하세요. 시작을 누르면 5초 뒤에 촬영해요.':'가로로 돌려 주세요.';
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
      stage='loading';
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
          track.onmute=()=>{if(id===generation && ['record','check'].includes(stage))fail('카메라나 마이크가 중단됐어요. 다시 연결해 주세요.');};
        }
        live.srcObject=s;
        await live.play();
        if(id!==generation)return;
        stage='ready';check.hidden=false;position();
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
    function record(trial){
      if(!valid()||!landscape()){fail('가로 화면과 장비 연결을 확인한 뒤 다시 시도해 주세요.');return;}
      const id=generation, chunks=[];
      stage=trial?'check':'record';
      start.hidden=check.hidden=true;stop.hidden=trial;
      exit.textContent='취소';
      mode.textContent=trial?'장비 점검 중':'촬영 중';
      tip.textContent=trial?'안녕하세요. 만나서 반갑습니다.':'카메라를 보며 이야기해 주세요.';
      const type=['video/mp4;codecs=avc1.42E01E,mp4a.40.2','video/mp4','video/webm;codecs=vp8,opus','video/webm'].find(t=>MediaRecorder.isTypeSupported(t));
      try{
        const r=rec=new MediaRecorder(stream,{...(type?{mimeType:type}:{}),videoBitsPerSecond:2500000});
        r.ondataavailable=e=>{if(e.data.size)chunks.push(e.data);};
        r.onerror=()=>{if(id===generation)fail('촬영에 실패했어요. 장비 연결을 확인해 주세요.');};
        r.onstop=()=>{
          if(id!==generation)return;
          if(!chunks.length||stage!=='finishing'||!valid()||!landscape()){
            fail('촬영이 중단됐어요. 장비를 확인하고 다시 촬영해 주세요.');return;
          }
          const mime=(chunks[0].type||r.mimeType||type||'video/webm').split(';')[0];
          const file=new File(chunks,'1분-자기소개.'+(mime==='video/mp4'?'mp4':'webm'),{type:mime});
          if(file.size>50*1024*1024){fail('영상이 50MB를 넘었어요. 해상도를 낮춰 다시 촬영해 주세요.');return;}
          if(trial){
            stage='tested';mode.textContent='점검 영상';clock.textContent='00:05';
            live.hidden=true;test.hidden=false;
            test.src=testURL=URL.createObjectURL(file);
            start.hidden=check.hidden=false;check.textContent='다시 점검';
            position();
          }else{close();accept(file);}
        };
        r.start();
        run(trial?5:60,n=>clock.textContent=time(n),finish);
      }catch{fail('이 기기에서 촬영을 시작하지 못했어요. 다른 브라우저에서 다시 시도해 주세요.');}
    }
    function finish(){
      if(rec?.state!=='recording')return;
      clear();stage='finishing';stop.hidden=true;rec.stop();
    }
    check.onclick=()=>{dropTest();record(true);};
    start.onclick=()=>{
      dropTest();stage='count';start.hidden=check.hidden=true;mode.textContent='촬영 준비';clock.textContent='01:00';
      tip.textContent='카메라를 바라봐 주세요.';
      run(5,n=>{count.hidden=false;count.textContent=n;},()=>record(false));
    };
    stop.onclick=finish;
    exit.onclick=close;
    dialog.oncancel=e=>{e.preventDefault();close();};
    live.onresize=position;
    window.addEventListener('resize',position,events);
    window.addEventListener('pagehide',close,events);
    document.addEventListener('visibilitychange',()=>{
      if(document.hidden && dialog.open)fail('화면을 벗어나 장비 연결을 종료했어요. 다시 연결해 주세요.');
    },events);
    return {open,close};
  }
  return {mount};
})();
