// 공지는 본인이 직접 펼친 시점에만 읽음으로 기록한다.
window.MoncHub=(()=>{
 const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const tracks={regular:'객실 정규반',short:'단기반',one3:'1대1 3회',one6:'1대1 6회',ke20:'KE20',pilot:'운항승무원',care:'올케어'};
 async function api(action,p={}){
  const {data,error}=await MONC.sb.rpc('monc_hub_api',{action,p});
  if(error||data==null)throw Error(error?.message||'unavailable');return data;
 }
 const date=d=>new Date(d).toLocaleString('ko-KR',{timeZone:'Asia/Seoul',month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit'});
 async function assist(body){
  const {error,data}=await MONC.sb.functions.invoke('monc-assist',{body});
  if(error||!data)throw Error('error');return data;
 }
 async function push(root){
  const button=root.querySelector('[data-enable]'),status=root.querySelector('[data-hint]');
  if(!button)return;
  if(!('serviceWorker'in navigator&&'PushManager'in window&&'Notification'in window)){
   button.hidden=true;status.textContent='기기 알림은 지원 브라우저에서 켤 수 있어요. 아이폰은 홈 화면에 추가한 뒤 열어 주세요.';return;
  }
  let sub,on=false;
  const draw=()=>{button.disabled=false;button.textContent=on?'기기 알림 끄기':'기기 알림 켜기';};
  try{
   const reg=await navigator.serviceWorker.getRegistration('./monc-alert/');
   if(reg?.scope===new URL('./monc-alert/',location.href).href)sub=await reg.pushManager.getSubscription();
   if(sub)on=(await api('device',{endpoint:sub.endpoint})).on;
  }catch{status.textContent='알림 상태를 확인하지 못했어요.'}
  draw();button.onclick=async()=>{
   button.disabled=true;
   try{
    if(on){await api('disable',{endpoint:sub.endpoint});await sub.unsubscribe();on=false;sub=null;}
    else{
     if(await Notification.requestPermission()!=='granted'){status.textContent='브라우저 설정에서 알림을 허용해 주세요.';return;}
     const reg=await navigator.serviceWorker.register('./monc-alert.js',{scope:'./monc-alert/'});
     const {key}=await assist({action:'publicKey'});
     const bytes=Uint8Array.from(atob(key.replace(/-/g,'+').replace(/_/g,'/')),c=>c.charCodeAt(0));
     if(!reg.active)await new Promise((resolve,reject)=>{const w=reg.installing||reg.waiting;if(!w)return reject();w.addEventListener('statechange',()=>{if(w.state==='activated')resolve();if(w.state==='redundant')reject();});setTimeout(reject,9000);});
     sub=await reg.pushManager.getSubscription()||await reg.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:bytes});
     await api('enable',sub.toJSON());on=true;
    }
    status.textContent=on?'이 기기로 알림을 받습니다.':'알림을 껐습니다.';
   }catch{status.textContent='알림 설정을 저장하지 못했어요. 브라우저 권한을 확인해 주세요.';}finally{draw();}
  };
 }
 const toggle='<button type="button" data-enable disabled>기기 알림 설정</button><small role="status" data-hint></small>';
 async function notices(desk){
  const el=document.getElementById('hubNotices');if(!el)return;
  const update=async()=>{
   const d=await api('notices'),rows=desk?d.sent||[]:d.items;
   if(desk&&!d.plan)return;
   const targets=d.targets||[],label=x=>x.target==='all'?'전체 수강생':x.target.startsWith('course:')?'반 · '+x.label:'과정 · '+tracks[x.label];
   const count=desk?rows.length:rows.filter(x=>!x.seen).length;
   el.innerHTML=`<details class="mh-shell" ${count&&!desk?'open':''}><summary>${desk?'수강생 공지':'수업 공지'} <b>${desk?'발송 '+count:'미확인 '+count}</b></summary>
    ${desk?`<form><label>받는 대상<select required><option value="">대상을 선택하세요</option>${targets.map((x,i)=>`<option value="${i}">${esc(label(x))} · ${x.n}명</option>`).join('')}</select></label>
     <label>제목<input required maxlength="90" placeholder="공지 제목"></label><label>내용<textarea required rows="4" maxlength="3000" placeholder="수강생에게 전할 내용을 적어 주세요."></textarea></label>
     <small>대상자의 내 수업에 표시하고 기기 알림을 켠 수강생에게만 푸시를 보냅니다.</small>
     <button class="mh-main">대상 확인 후 등록</button><small role="status"></small></form>`:toggle}
    ${rows.map((x,i)=>`<details class="mh-row"><summary><small>${date(x.created)}</small><span>${esc(x.title)}</span><b>${desk?'읽음 '+x.seen+' / '+x.n:x.seen?'읽음':'새 공지'}</b></summary><p>${esc(x.body)}</p><div role="status"></div></details>`).join('')||'<small>등록된 공지가 없습니다.</small>'}
   </details>`;
   el.hidden=false;
   const form=el.querySelector('form');
   if(form){
    let key=crypto.randomUUID();form.oninput=()=>{key=crypto.randomUUID();};
    form.onsubmit=async e=>{
     e.preventDefault();const t=targets[form.querySelector('select').value],btn=form.querySelector('button');
     if(!t||!confirm(label(t)+' '+t.n+'명에게 공지를 등록할까요?'))return;
     btn.disabled=true;
     try{
      await api('send',{id:key,target:t.target,count:t.n,title:form.querySelector('input').value,body:form.querySelector('textarea').value});
      await update();el.firstChild.open=true;
     }catch(err){form.querySelector('[role=status]').textContent=err.message==='audience_changed'?'대상 인원이 바뀌었습니다. 새로고침해 주세요.':'등록 상태를 확인해 주세요.';btn.disabled=false;}
    };
   }else push(el);
   el.querySelectorAll('.mh-row').forEach((row,i)=>row.ontoggle=async()=>{
    if(!row.open)return;const x=rows[i],panel=row.querySelector('div');
    try{
     if(desk){
      const list=await api('readers',{id:x.id});
      panel.innerHTML=`<strong>미확인 ${list.filter(r=>!r.seen).length}명</strong>`+list.map(r=>`<small>${esc(r.name)} · ${r.seen?date(r.seen):'미확인'}</small>`).join('');
     }else if(!x.seen){
      await api('seen',{id:x.id});x.seen=true;row.querySelector('b').textContent='읽음';
      el.querySelector('.mh-shell>summary b').textContent='미확인 '+rows.filter(a=>!a.seen).length;
     }
    }catch{panel.textContent='읽음 상태를 확인하지 못했습니다. 다시 열어 주세요.';}
   });
  };
  try{await update();}catch{el.hidden=false;el.textContent='공지를 불러오지 못했습니다.';}
 }
 function staff(){
  const root=document.getElementById('hubAlerts');if(!root)return;
  root.innerHTML=toggle;push(root);
 }
 async function draft(button,version,field){
  const before=field.value;button.disabled=true;const msg=button.nextElementSibling;
  msg.textContent='제출한 글을 바탕으로 작성 중입니다.';
  try{
   const {text}=await assist({action:'draft',version});
   if(!field.isConnected||!text)return;
   if(field.value!==before||field.value.trim()){
    msg.textContent='기존 글을 유지했습니다. 초안을 검토한 뒤 필요한 문장을 복사하세요.\n'+text;return;
   }
   field.value=text;field.dispatchEvent(new Event('input',{bubbles:true}));
   msg.textContent='초안의 사실관계를 확인하고 수정한 뒤 직접 전달하세요.';
  }catch{msg.textContent='초안을 만들지 못했습니다. 잠시 후 다시 시도하거나 직접 작성하세요.';}
  finally{button.disabled=false;}
 }
 async function calendar(state,render){
  const d=state.date,serial=state.fetchMeet=(state.fetchMeet||0)+1;
  try{
   const list=await api('calendar',{day:d});
   if(serial!==state.fetchMeet||!Array.isArray(list)||d!==state.date)return;
   const names={kal:'대한항공',asiana:'아시아나항공',jinair:'진에어',jejuair:'제주항공',airbusan:'에어부산',airseoul:'에어서울',eastarjet:'이스타항공',airpremia:'에어프레미아',aerok:'에어로케이'};
   state.meetings=list.map(x=>({...x,airline:names[x.airline]||x.airline,date:x.day,interview:true}));
   if(state.tab==='schedule'||state.tab==='today')render();
  }catch{state.meetings=[];}
 }
 async function posts(){
  const el=document.getElementById('hubPosts');if(!el)return;
  try{
   const items=await api('posts');if(!items.length)return;
   const labels={account:'계정 연결 필요',multiple:'여러 게시물 일치',duplicate:'다른 업무와 중복',unavailable:'채널 확인 불가',verified:'게시 확인',waiting:'게시 대기'};
   el.innerHTML='<h3>콘텐츠 게시 확인</h3>'+items.map(x=>`<p><b>${esc(x.title)}</b> · ${esc(x.name)}<small>${x.day} · ${x.channel==='youtube'?'유튜브':'인스타그램'} · ${esc(x.keyword)} · ${labels[x.state]||'확인 예정'} ${x.url?' <a target="_blank" rel="noopener" href="'+esc(x.url)+'">게시물 보기</a>':''}</small></p>`).join('');
   el.hidden=false;
  }catch{el.textContent='게시 확인을 불러오지 못했습니다.';}
 }
 return {api,notices,staff,draft,calendar,posts};
})();
