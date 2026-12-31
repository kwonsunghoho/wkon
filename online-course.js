/* 실제 강의 연결. 화면의 시간·금액으로 권한을 부여하지 않고 서버 응답만 사용한다. */
(() => {
 'use strict';
 const $=s=>document.querySelector(s), page=document.body.dataset.coursePage;
 const params=new URLSearchParams(location.search), courseId=params.get('course')||'expression-advanced';
 const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const fmt=v=>{v=Math.max(0,Math.floor(Number(v)||0));return String(Math.floor(v/60)).padStart(2,'0')+':'+String(v%60).padStart(2,'0');};
 const day=v=>new Date(v).toLocaleDateString('ko-KR',{timeZone:'Asia/Seoul',year:'numeric',month:'2-digit',day:'2-digit'});
 const money=v=>Number(v).toLocaleString('ko-KR')+'원';
 const messages={refund_in_progress:'환불 처리 중에는 강의를 시작할 수 없습니다. 관리자에게 처리 상태를 확인해 주세요.',not_ready:'강의를 준비하고 있습니다. 잠시 후 다시 확인해 주세요.',not_published:'아직 판매 준비 중인 과정입니다.',not_for_sale:'아직 판매가 시작되지 않았습니다.',content_not_ready:'영상 또는 자료를 준비하고 있습니다.',not_authenticated:'로그인이 필요합니다.',consent_required:'로그인 화면에서 이용 동의를 확인해 주세요.',purchase_consent_required:'가격·기간과 이용 안내를 확인하고 체크해 주세요.',offer_changed:'판매 조건이 변경되었습니다. 새로고침 후 다시 확인해 주세요.',already_enrolled:'이미 수강 중인 과정입니다. 내 강의실에서 확인해 주세요.',not_enrolled:'이 계정에 해당하는 수강권을 찾을 수 없습니다.',access_expired:'수강 기간이 종료되었거나 이용이 취소되었습니다.',lesson_unavailable:'이 강의는 현재 이용할 수 없습니다.',start_video_first:'첫 영상을 재생하면 연습 자료도 이용할 수 있습니다.',not_paid:'결제 완료를 아직 확인하지 못했습니다. 다시 결제하지 말고 잠시 후 내 강의실에서 확인해 주세요.',payment_failed:'결제가 완료되지 않았습니다.',refunded:'결제가 취소되어 수강권이 지급되지 않았습니다.',refund_required:'결제 취소를 확인 중입니다. 추가로 결제하지 말아 주세요.',refund_pending:'결제 취소를 확인 중입니다. 잠시 후 다시 확인해 주세요.',save_failed:'진도를 저장하지 못했습니다. 연결이 회복되면 다시 저장합니다.'};
 let session=null, offset=0, library=[], filter='active', view=null, selected=null, busy=false, saveQueue=Promise.resolve(), savedTime=0, mediaExpires=0, repeatA=null,repeatB=null,loadedLesson=null,mediaReady=false;
 let noteEditor=null,switching=false,initialJump=null;
 const video=$('#course-video');
 if(page==='watch')window.moncWatchReturn=()=>{
  const dest=new URL(location.href);
  if(selected){
   dest.searchParams.set('lesson',selected.id);
   if(mediaReady&&loadedLesson===selected)dest.searchParams.set('at',String(Math.floor(video.currentTime)));
   else if(initialJump!=null)dest.searchParams.set('at',String(initialJump));
   else dest.searchParams.delete('at');
  }
  return dest.href;
 };
 let seekNoticeTimer;
 function playerNotice(text){const el=$('#oc-player-notice');if(el){el.textContent=text||'';el.hidden=!text;}}
 function seekNotice(seconds){const el=$('#oc-seek-notice');if(!el)return;clearTimeout(seekNoticeTimer);el.textContent=seconds<0?'↶ 10초':'10초 ↷';el.dataset.direction=seconds<0?'back':'forward';el.hidden=false;seekNoticeTimer=setTimeout(()=>{el.hidden=true;},700);}
 if(video)video.addEventListener('contextmenu',e=>e.preventDefault());
 function message(text,id='course-message'){const el=$('#'+id);if(el){el.textContent=text||'';el.hidden=!text;}if(id==='course-message'&&$('#purchase-message')){$('#purchase-message').textContent=text||'';$('#purchase-message').hidden=!text;}}
 function errorText(e){return messages[e?.code]||'연결을 확인한 뒤 다시 시도해 주세요.';}
 async function call(action,args={},signal){const r=await MONC.sb.functions.invoke('online-course',{body:{action,courseId,...args},signal});if(signal?.aborted)throw new Error('aborted');if(r.error)throw Object.assign(new Error('network'),{code:'network'});if(!r.data?.ok)throw Object.assign(new Error(r.data?.error||'unavailable'),{code:r.data?.error});if(r.data.serverNow)offset=Date.parse(r.data.serverNow)-Date.now();return r.data;}
 async function guard(){
  session=await MONC.getSession();
  if(!session){
   // 로그인 복귀에는 알려진 문서명과 현재 강의·회차·재생 위치만 전달한다.
   const file={catalog:'course.html',library:'classroom.html',watch:'classroom-watch.html'}[page];
   location.href='login.html?returnTo='+encodeURIComponent(file+location.search+location.hash);
   return false;
  }
  return await MONC.requireConsent();
 }
 const pendingKey=()=>`monc_pending_online_course:${session.user.id}`;
 async function verify(paymentId,cid=courseId,quiet=false){
  const r=await MONC.sb.functions.invoke('verify-payment',{body:{paymentId,courseId:cid}});
  if(r.error||!r.data){if(!quiet)message('결제 확인이 지연되고 있습니다. 다시 결제하지 말고 내 강의실에서 확인해 주세요.');return null;}
  if(r.data.ok||r.data.terminal)moncPends.drop(pendingKey(),paymentId);
  if(!r.data.ok&&!quiet)message(messages[r.data.error]||'결제 확인이 지연되고 있습니다. 잠시 후 다시 확인해 주세요.');
  return r.data.ok?true:r.data.error==='not_paid'||r.data.error==='payment_failed'?false:null;
 }
 async function recover(){if(!session||!window.moncPends)return;for(const p of moncPends.load(pendingKey()))await verify(p.paymentId,p.courseId,true);}
 async function catalog(){
  if(!params.get('course')){location.replace('online-courses.html');return;}
  let c=null,access=null,confirming=false;
  const purchaseDialog=$('#purchase-dialog');
  $('#purchase-close')?.addEventListener('click',()=>purchaseDialog.close());
  $('#purchase-confirm')?.addEventListener('click',()=>{confirming=true;$('#purchase-button').click();});
  async function refreshAccess(){
   session=await MONC.getSession();
   access=session?await call('access'):null;
   const direct=access&&(access.enrollmentId||['admin','student'].includes(access.kind));
   $('#purchase-button').textContent=direct?(access.kind==='admin'?'관리자 바로보기':access.kind==='student'?'재학생 무료 수강':'강의 바로보기'):'수강 신청';
   $('#purchase-consent-wrap').hidden=!!direct||!c?.saleOpen;
   $('#course-price').textContent=direct?(access.kind==='student'?'재학생 무료':access.kind==='admin'?'관리자 무료 열람':'수강권 보유'):c?.price?money(c.price):'준비 중';
   if(direct)$('#course-sale-note').textContent=access.kind==='student'?'재학생 무료 · 첫 재생일부터 수강 기간이 시작됩니다.':'결제 없이 강의실로 바로 이동합니다.';
  }
  try{const r=await call('catalog');c=r.course;if(!c||c.id!==courseId)throw {code:'not_ready'};
   document.title=c.title+' — MONC 몬크';
   for(const id of ['course-heading','course-purchase-title','purchase-course-title']){const el=$('#'+id);if(el){if(id==='course-heading'){const words=c.title.trim().split(/\s+/);el.innerHTML=words.length>1?esc(words.slice(0,-1).join(' '))+' <span>'+esc(words.at(-1))+'</span>':esc(c.title);}else el.textContent=c.title;}}
   if($('#purchase-scope'))$('#purchase-scope').textContent='수강권은 ‘'+c.title+'’ 과정에만 적용됩니다.';
   for(const name of ['og:title','twitter:title'])document.querySelector('meta[property="'+name+'"],meta[name="'+name+'"]')?.setAttribute('content',document.title);
   document.querySelector('meta[property="og:url"]')?.setAttribute('content','https://monc.ai.kr/course.html?course='+encodeURIComponent(c.id));
   $('.cover')?.removeAttribute('hidden');
   if(c.id==='expression-advanced'&&$('.intro .lead'))$('.intro .lead').textContent='답변 구성부터 표정·시선·촬영까지. 승무원 영상면접을 더 구체적으로 준비하세요.';
   // 다른 과정에서 영합각 전용 장면·소개를 재사용하지 않는다.
   if(c.id!=='expression-advanced'){
    const cover=$('.cover');if(cover){cover.classList.add('generic-cover');cover.innerHTML='<span>MONC ONLINE CLASS</span><strong>'+esc(c.title)+'</strong><span>승무원 면접 전문 브랜드</span>';cover.hidden=false;}
    if($('.intro .lead'))$('.intro .lead').textContent=c.description||'내 속도에 맞춰 학습하는 온라인 과정입니다.';
    if($('.crumb b'))$('.crumb b').textContent='승무원 면접';
    if($('.purchase .policy'))$('.purchase .policy').textContent='개별 피드백은 과정 전체 1회 제공됩니다. 첫 재생일부터 '+Math.min(14,c.accessDays||14)+'일 이내에 과제·피드백에서 제출해 주세요. 답변은 영업일 5일 이내 제공되며, 받은 피드백 글은 수강 종료 후에도 확인할 수 있습니다. 과정별 구매·환불 조건은 결제 전 안내를 확인해 주세요.';
   }
   $('#course-description').textContent=c.description;$('#course-price').textContent=c.price?money(c.price):'준비 중';$('#course-period').textContent=c.accessDays?`첫 재생일부터 ${c.accessDays}일`:'준비 중';$('#purchase-consent-wrap').hidden=!c.saleOpen;$('#course-purchase-notice').textContent=c.purchaseNotice||'';$('#course-purchase-notice').hidden=!c.purchaseNotice;$('#course-sale-note').textContent=c.saleOpen?'결제 후 내 강의실에서 시작할 수 있습니다.':'판매 준비 중입니다.';
   if($('#purchase-price')){$('#purchase-price').textContent=c.price?money(c.price):'준비 중';$('#purchase-period').textContent=$('#course-period').textContent;$('#purchase-confirm').textContent=c.price?money(c.price)+' 결제하기':'결제하기';}
   if(!r.lessons.length){$('#course-count').textContent='강의 준비 중';$('#course-curriculum').innerHTML='<p>강의 구성을 준비하고 있습니다.</p>';}
   if(r.lessons.length){
    if($('#course-count')){
     const seconds=r.lessons.reduce((sum,l)=>sum+(Number(l.duration)||0),0);
     const total=`${Math.floor(seconds/60)}분 ${Math.floor(seconds%60)}초`;
     $('#course-count').textContent=`${r.lessons.length}개 강의 · 총 ${total}`;$('#course-duration').textContent=total;
     const count=r.lessons.reduce((n,l)=>n+(Array.isArray(l.chapters)?l.chapters.length:0),0);$('#course-duration').textContent=r.lessons.length+'개 강의 · 총 '+total;
     $('#course-curriculum').innerHTML=(count?'<p class="curriculum-lead">'+count+'개 챕터로 학습합니다.</p>':'')+r.lessons.map((l,i)=>{const chapters=Array.isArray(l.chapters)?l.chapters:[];const part=/[（(]([상하])[）)]/.exec(l.title);return '<details class="curriculum-part" '+(!matchMedia('(max-width:800px)').matches||i===0?'open':'')+'><summary><span class="part-tag">'+esc(part?part[1]+'편':(i+1)+'강')+'</span><span class="part-name">'+esc(part?l.title.replace(/\s*[（(][상하][）)]/,''):l.title)+'<span class="part-meta">'+(chapters.length?chapters.length+'개 챕터 · ':'')+Math.floor(l.duration/60)+'분 '+Math.floor(l.duration%60)+'초</span></span><span class="part-toggle" aria-hidden="true"></span></summary>'+(chapters.length?'<ul class="chapter-list">'+chapters.map(ch=>'<li><span class="chapter-order" aria-hidden="true">•</span><span class="chapter-title">'+esc(ch.title)+'</span></li>').join('')+'</ul>':'<p class="curriculum-empty">'+esc(l.chapter||'세부 커리큘럼 준비 중')+'</p>')+'</details>'}).join('');
    }else{const groups=[...new Set(r.lessons.map(l=>l.chapter))];$('#course-curriculum').innerHTML=groups.map((g,i)=>`<details ${i===0?'open':''}><summary>${esc(g)}</summary><ol>${r.lessons.filter(l=>l.chapter===g).map(l=>`<li>${esc(l.title)}<span>${fmt(l.duration)}</span></li>`).join('')}</ol></details>`).join('');}
   }
  }catch(e){c=null;if($('#course-heading'))$('#course-heading').textContent='강의를 확인할 수 없습니다.';$('.cover')?.setAttribute('hidden','');message(errorText(e));}
  $('#purchase-button').addEventListener('click',async()=>{
   if(busy)return;
   const fromConfirmation=confirming;confirming=false;
   try{await refreshAccess();}catch(e){message(errorText(e));return;}
   if(access&&(access.enrollmentId||['admin','student'].includes(access.kind))){
    if(!(await guard()))return;
    busy=true;$('#purchase-button').disabled=true;
    try{const r=await call('access',{claim:true});if(!r.enrollmentId)throw {code:'not_enrolled'};location.href='classroom-watch.html?enrollment='+encodeURIComponent(r.enrollmentId);}
    catch(e){message(errorText(e));}finally{busy=false;$('#purchase-button').disabled=false;}return;
   }
   if(!c?.saleOpen){message('현재 판매 준비 중입니다. 가격·기간·강의가 확정되면 신청할 수 있습니다.');return;}
   if(purchaseDialog&&!fromConfirmation){message('');$('#purchase-consent').checked=false;purchaseDialog.showModal();return;}
   if(!$('#purchase-consent').checked){message(messages.purchase_consent_required);$('#purchase-consent').focus();return;}
   if(!(await guard()))return;
   if(purchaseDialog?.open)purchaseDialog.close();
   const channelKey=await moncPay.choose();if(!channelKey)return;
   busy=true;$('#purchase-button').disabled=true;message('결제를 준비하고 있습니다.');
   try{
    await recover();
    const order=await call('order',{amount:c.price,accessDays:c.accessDays,accepted:true});
    if(order.reused){const checked=await verify(order.paymentId,order.courseId,true);if(checked){location.href='classroom.html';return;}if(checked===null){message('이전 결제 확인이 지연되고 있습니다. 잠시 후 내 강의실에서 확인해 주세요.');return;}}
    // 이전 주문의 조건을 숨긴 채 결제하지 않는다.
    if(order.courseId!==c.id||order.amount!==c.price||order.accessDays!==c.accessDays){message('이전 미결 주문의 조건이 달라 확인이 필요합니다. 고객센터로 문의해 주세요.');return;}
    moncPends.add(pendingKey(),{paymentId:order.paymentId,courseId:order.courseId});
    const profile=await MONC.getMyProfile();
    const redirectUrl=new URL('course.html',location.href);redirectUrl.searchParams.set('course',order.courseId);redirectUrl.searchParams.set('payresult','1');
    const res=await PortOne.requestPayment({storeId:moncPay.storeId,channelKey,paymentId:order.paymentId,orderName:'몬크 · '+order.title,totalAmount:order.amount,currency:'KRW',payMethod:'EASY_PAY',customer:{customerId:session.user.id,fullName:profile?.name||undefined,phoneNumber:profile?.phone||undefined},customData:{k:'online-course',oid:order.paymentId,cid:order.courseId,uid:session.user.id},redirectUrl:redirectUrl.href});
    if(res?.code){message('결제창이 종료되었습니다. 결제 여부는 내 강의실에서 다시 확인할 수 있습니다.');return;}
    if(await verify(order.paymentId,order.courseId))location.href='classroom.html';
   }catch(e){message(errorText(e));}finally{busy=false;$('#purchase-button').disabled=false;}
  });
  session=await MONC.getSession();
  if(session){if(params.get('paymentId')){moncPends.add(pendingKey(),{paymentId:params.get('paymentId'),courseId});if(await verify(params.get('paymentId'))){location.href='classroom.html';return;}}await recover();}
  try{await refreshAccess();}catch(e){message('수강 권한을 확인하지 못했습니다. 새로고침 후 다시 확인해 주세요.');return;}
  $('#purchase-button').disabled=false;
 }
 const ended=e=>!!(view&&view.enrollment===e&&view.expired)||!!e.revoked_at||!!e.expires_at&&Date.parse(e.expires_at)<=Date.now()+offset;
 function drawLibrary(){
  const rows=library.filter(e=>filter==='ended'?ended(e):!ended(e));
  $('#course-library').innerHTML=rows.length?rows.map(e=>{
   const progress=e.progress||[],last=progress.slice().sort((a,b)=>Date.parse(b.updated_at)-Date.parse(a.updated_at))[0];
   const state=e.revoked_at?'이용 취소':ended(e)?'수강 종료':e.started_at?'수강 중':'학습 전';
   const period=e.started_at?`${day((e.wonder_free||e.short_offer_id)?Date.parse(e.expires_at)-1:e.expires_at)}까지`:`첫 재생일부터 ${e.access_days}일`;
   return `<article class="course-card recent"><div class="oc-library-cover" aria-hidden="true"><span>MONC · INTERVIEW CLASS</span><strong>${esc(e.title)}</strong><small>승무원 영상면접 심화과정</small></div><div class="course-content"><div class="course-topline"><span class="course-level">온라인 심화과정</span><span class="course-period">${e.admin_preview?'관리자 테스트 · ':e.wonder_free?'원더몬크 포함 · ':e.short_offer_id?'단기 수강 · ':''}${state}</span></div><h2>${esc(e.title)}</h2><p class="course-description">영상을 보고 내 메모로 정리하며 학습합니다.</p><div class="resume-context"><span>${progress.filter(p=>p.completed).length}강 학습 완료</span><p>${e.started_at?'최근 학습 위치 '+fmt(last?.position_seconds):'아직 수강 기간이 시작되지 않았습니다.'}</p></div><a class="resume-action" href="classroom-watch.html?enrollment=${encodeURIComponent(e.id)}${last?'&lesson='+encodeURIComponent(last.lesson_id):''}"><strong>${ended(e)?'수강 기록 보기':e.started_at?'이어서 학습하기':'강의실 입장'}</strong><span aria-hidden="true">→</span></a>${e.short_offer_id?'':e.wonder_free?'<a class="fb-library-link" href="index.html?wonder=mine">원더몬크 과제 열기</a>':`<a class="fb-library-link" data-feedback-course="${esc(e.course_id)}" href="course-feedback.html?enrollment=${encodeURIComponent(e.id)}">과제·피드백<span class="fb-entry-status"></span></a>`}<p class="course-until">${esc(period)}</p></div></article>`;
  }).join(''):`<p class="oc-empty">${filter==='ended'?'종료된 강의가 없습니다.':'아직 구매한 강의가 없습니다.'}</p>`;
 }
 async function loadLibrary(){
  if(!(await guard()))return;
  await recover();
  const r=await call('library');
  library=r.enrollments;drawLibrary();window.MONCCourseFeedback?.refresh();
  const tabs=document.querySelectorAll('[data-course-filter]');
  tabs.forEach(b=>{
   b.addEventListener('click',()=>{
    filter=b.dataset.courseFilter;
    tabs.forEach(t=>t.setAttribute('aria-pressed',String(t===b)));
    drawLibrary();window.MONCCourseFeedback?.refresh();
   });
   b.disabled=false;
  });
 }
 // 초기 조회가 끝나기 전에는 수강 목록과 플레이어를 조작할 수 없다.
 // 재시도는 같은 주소를 새로 열어 이벤트나 재생 확인 타이머가 중복되지 않게 한다.
 function showLoadFailure(text){
  message(text);
  $('#course-library')?.replaceChildren();
  const grid=$('.watch-grid');
  if(grid)grid.hidden=true;
  const retry=document.createElement('button');
  retry.type='button';retry.className='oc-primary';retry.textContent='다시 불러오기';
  retry.addEventListener('click',()=>{retry.disabled=true;location.reload();});
  $('#course-message').append(document.createElement('br'),retry);
 }
 function enrollmentArgs(){return {enrollmentId:view.enrollment.id,lessonId:selected?.id};}
 function period(){const e=view.enrollment;$('#watch-period').textContent=(e.admin_preview?'관리자 테스트 · ':e.wonder_free?'원더몬크 포함 · ':e.short_offer_id?'단기 수강 · ':'')+(e.revoked_at?'이용이 취소된 수강권입니다.':ended(e)?'수강 기간이 종료되었습니다.':e.started_at?`${day((e.wonder_free||e.short_offer_id)?Date.parse(e.expires_at)-1:e.expires_at)}까지 수강 가능`:`첫 재생일부터 ${e.access_days}일 동안 수강`); }
 function stopAccess(){view.expired=true;resetMedia();$('#oc-controls').hidden=true;$('#oc-video-cover').hidden=false;$('#first-play-note').textContent=messages.access_expired;$('#oc-start').disabled=true;period();}
 function drawLessons(){const groups=[...new Set(view.lessons.map(l=>l.chapter))];$('#watch-lessons').innerHTML=groups.map(g=>`<details class="chapter" ${view.lessons.some(l=>l.chapter===g&&l.id===selected?.id)?'open':''}><summary>${esc(g)}</summary><div class="chapter-content">${view.lessons.filter(l=>l.chapter===g).map(l=>`<button class="lesson-row" data-lesson="${esc(l.id)}" aria-current="${l.id===selected?.id}"><span>${l.position}</span><span><strong>${esc(l.title)}</strong><small>${fmt(l.duration)}</small></span><span class="lesson-state">${view.progress.some(p=>p.lesson_id===l.id&&p.completed)?'완료':l.id===selected?.id?'현재':''}</span></button>${l.id===selected?.id&&l.chapters?.length?`<div class="oc-chapters" aria-label="영상 구간">${l.chapters.map(c=>`<button data-chapter-seconds="${Number(c.seconds)}"><span>${fmt(c.seconds)}</span><strong>${esc(c.title)}</strong></button>`).join('')}</div>`:''}`).join('')}</div></details>`).join('');markChapter();}
 function markChapter(){const list=[...document.querySelectorAll("[data-chapter-seconds]")];const last=mediaReady?list.filter(b=>Number(b.dataset.chapterSeconds)<=video.currentTime).at(-1):null;list.forEach(b=>b.setAttribute("aria-current",String(b===last)));}
 function showPlayer(){
  const player=$('.player-wrap');
  const rect=player.getBoundingClientRect();
  const top=$('#navbar')?.getBoundingClientRect().bottom||0;
  if(rect.top<top-1||rect.bottom>window.innerHeight)player.scrollIntoView({block:'start',behavior:'instant'});
 }
 async function jump(seconds){if(ended(view.enrollment)){message(messages.access_expired);return;}showPlayer();repeatA=null;repeatB=null;$('#oc-repeat-status').textContent='';if(mediaReady)await seekTo(seconds);else await play(seconds);}
 function selectLesson(l){initialJump=null;message('');message('','progress-status');resetMedia();lastRecovery=0;selected=l;repeatA=null;repeatB=null;$('#oc-repeat-panel').hidden=true;$('#oc-repeat').setAttribute('aria-expanded','false');$('#oc-repeat-status').textContent='';$('#oc-controls').hidden=true;$('#oc-video-cover').hidden=false;$('#watch-lesson-title').textContent=l.title;$('#video-lesson-title').textContent=l.title;$('#watch-lesson-number').textContent=`${view.lessons.indexOf(l)+1} / ${view.lessons.length}강`;$('#first-play-note').textContent=view.enrollment.started_at?'재생 버튼을 누르면 이어서 학습합니다.':`처음 재생하면 ${view.enrollment.access_days}일의 수강 기간이 시작됩니다.`;$('#oc-start').textContent='강의 재생';$('#oc-start').disabled=!l.hasVideo||ended(view.enrollment);$('#oc-next').disabled=view.lessons.indexOf(l)===view.lessons.length-1;period();drawLessons();if(ended(view.enrollment))stopAccess();}
 // 현재 선택 항목과 실제로 로드된 영상의 신원을 분리한다.
 function save(){
  if(!view||!loadedLesson||!mediaReady||busy||!video.currentSrc||!view.enrollment.started_at||ended(view.enrollment))return saveQueue;
  const args={enrollmentId:view.enrollment.id,lessonId:loadedLesson.id,position:Math.floor(video.currentTime)},duration=loadedLesson.duration;
  saveQueue=saveQueue.catch(()=>false).then(async()=>{
   try{await call('progress',args);const p=view.progress.find(p=>p.lesson_id===args.lessonId),completed=duration>0&&args.position>=duration*.95;
    if(p){p.position_seconds=args.position;p.completed=p.completed||completed;p.updated_at=new Date().toISOString();}
    else view.progress.push({lesson_id:args.lessonId,position_seconds:args.position,completed,updated_at:new Date().toISOString()});
    message('학습 위치 저장됨','progress-status');
    // 저장 때 목차를 다시 만들면 접힘 상태와 키보드 초점이 사라진다.
    if(completed){
     const row=[...document.querySelectorAll('#watch-lessons [data-lesson]')].find(el=>el.dataset.lesson===args.lessonId);
     if(row)row.querySelector('.lesson-state').textContent='완료';
    }
    return true;
   }catch(e){message(messages.save_failed,'progress-status');if(e.code==='access_expired')stopAccess();return false;}
  });return saveQueue;
 }
 // 재생 요청마다 같은 회차의 수강권을 확인한다. 교체 중에는 기존 주소를 중복 갱신하지 않는다.
 const failedLessons=new Set();
 let request=null,stallTimer,lastRecovery=0,checking=false;
 const REFRESH_MARGIN=12000;
 function reportPlayback(ok){
  const id=selected?.id;
  if(!id)return;
  if(ok){
   if(!failedLessons.delete(id))return;
  }else{
   if(failedLessons.has(id))return;
   failedLessons.add(id);
  }
  window.reportOperation?.('playback',id,ok?'ok':'open');
 }
 function syncTimeline(){
  const seek=$('#oc-seek');
  const duration=Number.isFinite(video.duration)?video.duration:selected.duration;
  seek.max=duration;
  seek.value=video.currentTime;
  // 초 단위로 올려 표시하는 강의 목차와 맞추되 탐색은 실제 영상 길이를 따른다.
  const label=fmt(video.ended?Math.ceil(duration):video.currentTime)+' / '+fmt(Math.ceil(duration));
  if($('#oc-time').textContent!==label){
   $('#oc-time').textContent=label;
   seek.setAttribute('aria-valuetext',label);
  }
 }
 function syncPlayButton(){
  $('#oc-play').title=video.paused?'재생':'일시정지';
  $('#oc-play').setAttribute('aria-label',video.paused?'재생':'일시정지');
 }
 function unload(){
  clearTimeout(stallTimer);stallTimer=null;
  mediaReady=false;loadedLesson=null;mediaExpires=0;
  video.pause();video.removeAttribute('src');video.load();
 }
 function resetMedia(){
  request?.controller.abort();request=null;busy=false;
  unload();playerNotice('');
 }
 function retryAt(position,reason){
  initialJump=position;
  resetMedia();
  $('#oc-video-cover').hidden=false;
  $('#oc-controls').hidden=true;
  $('#oc-start').disabled=false;
  $('#oc-start').textContent='다시 재생';
  $('#first-play-note').textContent=fmt(position)+'부터 이어서 볼 수 있습니다.';
  message(reason||'영상 연결이 끊겼습니다. 연결을 확인하고 다시 재생해 주세요.');
  reportPlayback(false);
 }
 function mediaEvent(name,run,signal){return new Promise((resolve,reject)=>{
  const cleanup=()=>{
   clearTimeout(timer);
   video.removeEventListener(name,ready);video.removeEventListener('error',failed);
   signal.removeEventListener('abort',failed);
  };
  const ready=()=>{cleanup();resolve();},failed=()=>{cleanup();reject(new Error('media_unavailable'));};
  const timer=setTimeout(failed,20000);
  video.addEventListener(name,ready,{once:true});video.addEventListener('error',failed,{once:true});
  signal.addEventListener('abort',failed,{once:true});
  try{run()?.catch?.(e=>{cleanup();reject(e);});}catch(e){cleanup();reject(e);}
 });}
 async function play(resumeOverride,autoplay=true,refresh=false){
  if(busy||switching||!selected||!selected.hasVideo||ended(view.enrollment))return;
  const task={controller:new AbortController(),awaitingUrl:true,stayPaused:false};
  const {controller}=task;request=task;
  let resume=resumeOverride??(mediaReady?video.currentTime:initialJump??view.progress.find(p=>p.lesson_id===selected.id)?.position_seconds??0);
  const reconnecting=mediaReady||initialJump!==null;
  const began=Date.now();
  const active=()=>request===task;
  // 만료 임박 시에는 응답을 기다리는 동안 기존 재생을 유지한다. 만료·오류 주소는 즉시 해제한다.
  const keepPlaying=refresh&&!video.error&&mediaExpires>began;
  if(mediaReady&&!keepPlaying){save();unload();}
  busy=true;
  $('#oc-start').disabled=true;
  if(!keepPlaying){
   message('');
   playerNotice(reconnecting?'다시 연결하는 중…':'영상을 불러오는 중…');
  }
  // 첫 재생은 수강 정보·메모를 동시에 받는 동안 늦어질 수 있다. 기존 주소 갱신 기한은 유지한다.
  const initialLoad=!refresh&&!keepPlaying&&$('#oc-controls').hidden;
  const slowNotice=initialLoad?setTimeout(()=>{
   if(active()&&task.awaitingUrl)playerNotice('연결이 평소보다 오래 걸리고 있어요. 잠시만 기다려 주세요.');
  },8000):null;
  const timeout=setTimeout(()=>{
   // 통신 모듈이 취소 신호를 늦게 처리하더라도 수동 복구는 바로 허용한다.
   if(active())retryAt(mediaReady?video.currentTime:task.atExpiry??resume,initialLoad?'강의 연결이 지연되고 있어요. 다시 재생을 눌러 주세요.':undefined);
  },initialLoad?35000:15000);
  try{
   const r=await call('play',enrollmentArgs(),controller.signal);
   clearTimeout(slowNotice);clearTimeout(timeout);task.awaitingUrl=false;
   if(!active())return;
   view.enrollment.started_at=r.startedAt;view.enrollment.expires_at=r.expiresAt;period();
   if(ended(view.enrollment)){stopAccess();return;}
   // 응답 지연까지 유효 시간에 포함해 오래된 주소를 뒤늦게 연결하지 않는다.
   const expires=began+Math.min(90000,Date.parse(r.urlExpiresAt)-Date.parse(r.serverNow));
   if(!r.url||!Number.isFinite(expires)||expires<=Date.now())throw new Error('media_unavailable');
   if(keepPlaying){
    resume=task.atExpiry??video.currentTime;
    autoplay=task.atExpiry!==undefined||!video.paused&&!video.ended;
    if(video.ended)return;
   }
   playerNotice(reconnecting?'다시 연결하는 중…':'영상을 불러오는 중…');
   mediaReady=false;initialJump=resume;
   mediaExpires=expires;
   await mediaEvent('loadedmetadata',()=>{video.preload='auto';video.src=r.url;video.load();},controller.signal);
   if(!active())return;
   // 새로 입장한 완료 강의만 처음부터 재생한다. 연결을 바꾸면서 마지막 1초를 잃지 않는다.
   const target=!reconnecting&&resume>=video.duration-1?0:Math.max(0,Math.min(resume,video.duration));
   if(target>0){
    await mediaEvent('seeked',()=>{video.currentTime=target;},controller.signal);
    // 일부 WebKit은 첫 프레임에서 탐색 완료를 먼저 알린다. 재생을 시작하기 전에 한 번만 보정한다.
    if(active()&&!video.seeking&&Math.abs(video.currentTime-target)>.2){
     await mediaEvent('seeked',()=>{video.currentTime=target;},controller.signal);
    }
   }
   if(!active())return;
   if(ended(view.enrollment)){stopAccess();return;}
   if(Date.now()>=mediaExpires)throw new Error('media_unavailable');
   loadedLesson=selected;mediaReady=true;initialJump=null;savedTime=Date.now();
   video.playbackRate=Number($('#oc-speed').value);
   $('#oc-video-cover').hidden=true;$('#oc-controls').hidden=false;message('');period();
   if(autoplay&&!document.hidden&&!task.stayPaused){
    try{await mediaEvent('playing',()=>video.play(),controller.signal);}
    catch(e){
     if(!active())return;
     if(e.name==='NotAllowedError'||e.name==='AbortError'&&video.paused&&!video.error){
      message('재생 버튼을 눌러 이어서 시청하세요.');
     }else throw e;
    }
   }
  }catch(e){
   if(!active())return;
   if(e.code==='access_expired'||e.code==='not_enrolled'||ended(view.enrollment)){stopAccess();return;}
   retryAt(mediaReady?video.currentTime:task.atExpiry??resume,messages[e.code]);
  }finally{
   clearTimeout(slowNotice);clearTimeout(timeout);
   if(active()){
    request=null;busy=false;playerNotice('');
    if(mediaReady){syncPlayButton();syncTimeline();markChapter();}
    $('#oc-start').disabled=ended(view.enrollment)||!selected.hasVideo;
   }
  }
 }
 async function seekTo(position){
  if(busy||switching||!mediaReady||!Number.isFinite(video.duration))return;
  const target=Math.max(0,Math.min(video.duration,position));
  if(Date.now()>=mediaExpires){await play(target,!video.paused);save();}
  else {video.currentTime=target;}
 }
 async function switchLesson(l){
  if(switching||!l||l===selected)return;
  switching=true;
  try{
   if(request){
    // 갱신 응답이 이전 회차의 영상을 되살리지 못하게 한다.
    request.controller.abort();request=null;busy=false;playerNotice('');
    if(!mediaReady){unload();$('#oc-video-cover').hidden=false;$('#oc-controls').hidden=true;$('#oc-start').disabled=ended(view.enrollment);}
   }
   video.pause();
   if(await save()===false)return;
   if(!await noteEditor.flush()){message('메모 저장을 확인한 뒤 이동할 수 있습니다. 아래 내 메모의 저장 상태를 확인해 주세요.');return;}
   if(!await noteEditor.select(l)){message('다음 강의의 메모를 불러오지 못했습니다. 잠시 후 다시 이동해 주세요.');return;}
   selectLesson(l);
   showPlayer();
  }finally{switching=false;}
 }
 function reconnect(){
  if(busy||switching||!mediaReady||video.ended||document.hidden)return;
  if(ended(view.enrollment)){stopAccess();return;}
  if(Date.now()-lastRecovery<30000){save();retryAt(video.currentTime);return;}
  lastRecovery=Date.now();
  void play(video.currentTime,!video.paused);
 }
 function watchConnection(){
  if(!view||view.expired)return;
  if(ended(view.enrollment)){stopAccess();return;}
  if(!mediaReady||switching||video.ended)return;
  const remaining=mediaExpires-Date.now();
  if(busy){
   // 느린 갱신 응답을 기다리는 동안 만료 주소로 새 조각을 받지 않는다.
   if(remaining<=0&&request?.awaitingUrl){request.atExpiry=video.currentTime;request.stayPaused||=video.paused;unload();}
   return;
  }
  if(video.paused){
   // 일시정지 중에도 미디어를 읽는 브라우저에서는 만료된 주소만 회수한다.
   if((remaining<=3000||document.hidden)&&video.networkState===video.NETWORK_LOADING){
    initialJump=video.currentTime;save();unload();playerNotice('');
    $('#oc-controls').hidden=true;$('#oc-video-cover').hidden=false;
    $('#oc-start').textContent='이어서 재생';
    $('#first-play-note').textContent=fmt(initialJump)+'에서 일시정지했습니다.';
   }
   return;
  }
  const accessLeft=Date.parse(view.enrollment.expires_at)-offset-Date.now();
  if(remaining<=0){reconnect();return;}
  if(remaining<=REFRESH_MARGIN&&accessLeft>REFRESH_MARGIN+1000&&Date.now()-lastRecovery>=30000){
   lastRecovery=Date.now();
   void play(undefined,true,true);
  }
 }
 function watchStall(){
  if(busy||!mediaReady||video.paused||video.ended||document.hidden)return;
  if(Date.now()>=mediaExpires){reconnect();return;}
  if(stallTimer)return;
  stallTimer=setTimeout(()=>{
   stallTimer=null;
   if(!video.paused&&video.readyState<3)reconnect();
  },4000);
 }
 async function watch(){
  const stage=$('.oc-video-stage');
  stage.insertAdjacentHTML('beforeend','<div id="oc-seek-notice" class="oc-seek-notice" aria-hidden="true" hidden></div><div id="oc-player-notice" class="oc-player-notice" role="status" hidden></div>');
  video.addEventListener('seeked',()=>{if(video.readyState>=3||video.paused)playerNotice('');});
  if(!(await guard()))return;const eid=params.get('enrollment');if(!eid)throw {code:'not_enrolled'};
  view=await call('view',{enrollmentId:eid});$('#watch-course-name').textContent=view.course.title;$('.list-course>span').textContent=view.course.title;
  if(view.enrollment.short_offer_id)$('#course-feedback-link')?.remove();
  if(view.enrollment.wonder_free){
   const a=$('#course-feedback-link');
   if(a){
    a.removeAttribute('id');
    a.textContent='원더몬크 과제 열기';
    const back=new URLSearchParams({course:params.get('course'),task:params.get('task'),wonder:params.get('app'),due:params.get('due')});
    a.href=['course','task','app'].every(k=>/^[a-f0-9-]{36}$/i.test(params.get(k))) && /^\d{4}-\d\d-\d\d$/.test(params.get('due'))?'academy.html?'+back:'index.html?wonder=mine';
   }
  }
  if(!view.lessons.length){showLoadFailure('강의가 아직 등록되지 않았습니다.');return;}
  noteEditor=MONCCourseNotes.editor($('#watch-notes'),{ownerId:session.user.id,getTime:()=>mediaReady&&loadedLesson?.id===selected?.id?video.currentTime:null,onJump:jump});
  selectLesson(view.lessons.find(l=>l.id===params.get('lesson'))||view.lessons[0]);
  noteEditor.select(selected);
  const at=Number(params.get('at'));if(params.has('at')&&Number.isFinite(at)&&at>=0&&at<selected.duration)initialJump=at;
  $('#watch-lessons').addEventListener('click',e=>{const chapter=e.target.closest('[data-chapter-seconds]');if(chapter){if(!busy&&!switching)jump(Number(chapter.dataset.chapterSeconds));return;}const button=e.target.closest('[data-lesson]');if(!button||switching)return;switchLesson(view.lessons.find(l=>l.id===button.dataset.lesson));});
  $('#oc-start').addEventListener('click',()=>play());
  $('#oc-play').addEventListener('click',async()=>{
   if(switching)return;
   if(request){
    request.stayPaused=true;
    video.pause();
    return;
   }
   if(!mediaReady)return;
   if(!video.paused){video.pause();return;}
   if(video.error||Date.now()+REFRESH_MARGIN>=mediaExpires){await play(video.ended?0:video.currentTime);return;}
   video.play().catch(()=>message('재생 버튼을 다시 눌러 주세요.'));
  });
  video.addEventListener('play',syncPlayButton);
  video.addEventListener('playing',()=>{
   clearTimeout(stallTimer);stallTimer=null;playerNotice('');
   if(mediaReady){reportPlayback(true);message('');}
  });
  video.addEventListener('pause',()=>{
   syncPlayButton();if(!busy)playerNotice('');
   if(request&&mediaReady)request.stayPaused=true;
   clearTimeout(stallTimer);stallTimer=null;save();
  });
  video.addEventListener('ended',save);
  video.addEventListener('seeked',()=>{if(mediaReady&&!busy)message('');save();});
  video.addEventListener('error',()=>{if(video.error)reconnect();});
  video.addEventListener('stalled',watchStall);
  video.addEventListener('waiting',()=>{playerNotice('불러오는 중…');watchStall();});
  video.addEventListener('timeupdate',()=>{if(!mediaReady||busy)return;markChapter();if(ended(view.enrollment)){stopAccess();return;}if(repeatA!==null&&repeatB!==null&&video.currentTime>=repeatB)seekTo(repeatA);syncTimeline();if(Date.now()-savedTime>15000){savedTime=Date.now();save();}});
  $('#oc-seek').addEventListener('change',()=>seekTo(Number($('#oc-seek').value))); 
  $('#oc-back').addEventListener('click',()=>{if(!busy&&mediaReady){seekNotice(-10);seekTo(video.currentTime-10);}});$('#oc-forward').addEventListener('click',()=>{if(!busy&&mediaReady){seekNotice(10);seekTo(video.currentTime+10);}});$('#oc-speed').addEventListener('change',()=>{video.playbackRate=Number($('#oc-speed').value);});
  $('#oc-next').addEventListener('click',()=>{switchLesson(view.lessons[view.lessons.indexOf(selected)+1]);});
  $('#oc-outline').addEventListener('click',()=>{const collapsed=$('.watch-grid').classList.toggle('is-outline-collapsed');$('#oc-outline').setAttribute('aria-expanded',String(!collapsed));$('#oc-outline').textContent=collapsed?'목차 펼치기':'목차 접기';});
  const panel=$('#oc-repeat-panel'),info=$('.lesson-info');
  const expand=$('#oc-fullscreen'),exit=$('#oc-exit'),background=[];
  function syncFullscreen(){
   if(document.fullscreenElement===stage||stage.classList.contains('is-window-full'))stage.append(panel);
   else if(panel.parentElement===stage)info.prepend(panel);
  }
  document.addEventListener('fullscreenchange',syncFullscreen);
  // Keep the same video element mounted so switching views never restarts playback.
  function windowFull(open){
   stage.classList.toggle('is-window-full',open);
   syncFullscreen();
   if(open){
    for(let current=stage;current!==document.body;current=current.parentElement){
     for(const el of current.parentElement.children){
      if(el!==current&&!el.inert&&el instanceof HTMLElement&&el.getClientRects().length){
       el.inert=true;
       background.push(el);
      }
     }
    }
   }else{
    for(const el of background.splice(0))el.inert=false;
   }
   (open?exit:expand).focus({preventScroll:true});
  }
  expand.addEventListener('click',async()=>{
   try{
    if(stage.requestFullscreen&&document.fullscreenEnabled!==false){
     await stage.requestFullscreen();
     return;
    }
    if(mediaReady&&video.webkitEnterFullscreen){video.webkitEnterFullscreen();return;}
   }catch{ /* Some embedded browsers expose fullscreen but reject the request. */ }
   windowFull(true);
  });
  exit.addEventListener('click',()=>{
   if(document.fullscreenElement===stage)document.exitFullscreen();
   else if(stage.classList.contains('is-window-full'))windowFull(false);
  });
  document.addEventListener('keydown',event=>{
   if(event.key==='Escape'&&stage.classList.contains('is-window-full'))windowFull(false);
  });
  $('#oc-repeat').addEventListener('click',()=>{const open=$('#oc-repeat-panel').hidden;$('#oc-repeat-panel').hidden=!open;$('#oc-repeat').setAttribute('aria-expanded',String(open));});
  $('#oc-mark-a').addEventListener('click',()=>{repeatA=video.currentTime;repeatB=null;$('#oc-repeat-status').textContent='시작 '+fmt(repeatA)+' · 끝점을 지정하세요.';});
  $('#oc-mark-b').addEventListener('click',()=>{if(repeatA===null){$('#oc-repeat-status').textContent='먼저 시작점을 지정하세요.';return;}if(video.currentTime<=repeatA){$('#oc-repeat-status').textContent='끝점은 시작점보다 뒤에 지정하세요.';return;}repeatB=video.currentTime;$('#oc-repeat-status').textContent=fmt(repeatA)+'–'+fmt(repeatB)+' 구간을 반복합니다.';});
  $('#oc-repeat-clear').addEventListener('click',()=>{repeatA=null;repeatB=null;$('#oc-repeat-status').textContent='구간 반복을 해제했습니다.';});
  setInterval(watchConnection,1000);
  async function checkAccess(){
   if(checking||busy||switching||document.hidden||view.expired)return;
   checking=true;
   const priorRequest=mediaExpires;
   try{
    const r=await call('view',{enrollmentId:view.enrollment.id});
    if(r.expired||ended(r.enrollment)){stopAccess();return;}
    if(!busy&&mediaExpires===priorRequest&&!view.expired){view.enrollment=r.enrollment;period();}
   }catch(e){
    if(e.code==='access_expired'||e.code==='not_enrolled')stopAccess();
    else if(!busy&&mediaReady&&mediaExpires===priorRequest){
     save();retryAt(video.currentTime,'수강 권한을 확인하지 못했습니다. 연결을 확인한 뒤 다시 재생해 주세요.');
    }
   }finally{checking=false;}
  }
  setInterval(checkAccess,60000);
  document.querySelectorAll('a[href="classroom.html"]').forEach(a=>a.addEventListener('click',async e=>{e.preventDefault();if(busy)return;video.pause();if(await save()===false)return;if(await noteEditor.flush())location.href=a.href;else message('메모 저장을 확인한 뒤 이동할 수 있습니다. 아래 내 메모의 저장 상태를 확인해 주세요.');}));
  document.addEventListener('visibilitychange',()=>{
   if(document.hidden){
    if(request)request.stayPaused=true;
    if(!video.paused)video.pause();
    save();
    watchConnection();
   }else{
    watchConnection();
    if(mediaReady&&video.error)reconnect();
    else if(!busy)void checkAccess();
   }
  });
  $('#oc-outline').disabled=false;
  $('#oc-fullscreen').disabled=false;
 }
 window.addEventListener('pageshow',e=>{if(e.persisted){if(page==='catalog'){busy=false;$('#purchase-button').disabled=false;recover();}else location.reload();}});
 window.addEventListener('pagehide',()=>{if(video)video.pause();});
 async function init(){
  try{
   if(!window.MONC?.sb)throw {code:'not_ready'};
   if(page==='catalog')await catalog();
   if(page==='library')await loadLibrary();
   if(page==='watch')await watch();
   MONC.sb.auth?.onAuthStateChange((event,s)=>{if(session&&(!s||s.user.id!==session.user.id)){if(video)resetMedia();location.reload();}});
  }catch(e){
   if(page==='library'||page==='watch')showLoadFailure(errorText(e));
   else message(errorText(e));
  }
 }
 init();
})();
