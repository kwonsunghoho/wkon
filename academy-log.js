// 정규반 수업 기록. 수강 번호별로 학생 작성과 선생님 평가를 구분한다.
(()=>{
 'use strict';
 const chapters=['자기탐색','스피치와 보이스','면접 이미지','답변 다듬기','중간 모의면접','항공사 분석','지원 답변','상황 롤플레이','최종 모의면접'];
 const tips=['경험에서 반복해서 드러나는 내 모습을 찾아보세요.','읽을 문장과 말할 때 신경 쓸 부분을 함께 적어 보세요.','첫인상과 말하는 모습을 나눠 살펴보세요.','초안에서 전하고 싶은 한 가지를 골라 다시 써 보세요.','지금의 모습과 최종 면접에서 달라질 점을 기록하세요.','관심 있는 항공사와 내 경험 사이의 연결점을 찾아보세요.','지난주에 찾은 연결점을 내 말로 풀어 보세요.','상황과 대응 순서를 정리한 뒤 직접 말해 보세요.','중간 평가를 돌아보고 달라진 부분을 확인하세요.'];
 const reflection=['이번 주에 배운 점','다음 수업 전까지의 목표'];
 const evaluation=['이미지와 태도','답변 완성도','다음 연습 방향'];
 const questions=Array.from({length:4},(_,i)=>['질문 '+(i+1),'답변 메모 '+(i+1)]).flat();
 const fields=[
  ['스스로 보는 나','관계 속에서의 나','주변이 보는 나','일할 때의 나','어려움에 대처하는 방식','중요하게 여기는 가치','삶의 기준이 되는 말','주변에 물어본 이야기','나를 표현하는 세 단어'],
  ['연습 스크립트','발음과 호흡','목소리와 말의 속도',...reflection],
  ['현재 이미지','표정과 시선','자세와 동작','바꿔 보고 싶은 점',...reflection],
  ['면접 질문','첫 답변','핵심 경험','다듬은 답변',...reflection],
  ['이미지와 태도 돌아보기','내 답변 돌아보기','다음 면접 목표'],
  ['항공사','주요 특징','최근 소식과 출처','내 경험과의 연결점',...reflection],
  ['면접 질문','답변 초안','수정한 답변',...reflection],
  ['상황과 역할','우선 확인할 점','응대 순서','실제로 할 말',...reflection],[]];
 const teacherFields=u=>u===8?[...questions,...evaluation]:u===4?evaluation:u===1?['스피치 피드백','보이스 피드백']:['선생님 피드백'];
 window.MONC_BOOK_DEFAULT=()=>chapters.map((title,u)=>({title,tip:tips[u],task:'',kind:'',questions:fields[u].slice(),teacher:u?teacherFields(u).slice():[]}));
 const tag=u=>u?u+'주차':'시작 전';
 const icon='<svg width="25" height="25" viewBox="0 0 28 28" fill="none" aria-hidden="true"><rect x="3" y="2" width="21" height="24" rx="4" fill="#193b6b"/><path d="M8 3v22M12 13h8M12 17h6" stroke="white" stroke-width="1.5"/><path d="M16 2h5v8l-2.5-2L16 10z" fill="#ffce54"/></svg>';
 const art=u=>{
  const mic='<rect x="44" y="9" width="25" height="45" rx="12.5" fill="#fff"/><path d="M36 38a20.5 20.5 0 0 0 41 0M56.5 59v13M45 72h23M44 24h7m-7 7h7m-7 7h7M62 24h7m-7 7h7m-7 7h7M24 34v8m6-13v18m53-18v18m6-13v8"/>';
  const note='<path d="M34 17h45v53H34z" fill="white"/><rect x="45" y="10" width="23" height="13" rx="4" fill="#fff"/><path d="M42 33l3 3 6-7m-9 16 3 3 6-7m-9 16 3 3 6-7M57 33h13M57 45h13M57 57h8"/>';
  const plane='<path d="M24 40l20-3 23-23q8-7 13-2t-3 13L55 48l-3 20-6 4-6-21-21-6zM46 35 27 19l5-4 26 8M58 46l15 18 4-4-8-26" fill="white"/>';
  return '<svg class="bk-art" viewBox="0 0 107 84" aria-hidden="true"><circle cx="53" cy="42" r="35" fill="#dfeaf9"/><g fill="none" stroke="#244974" stroke-width="2.4" stroke-linejoin="round" stroke-linecap="round">'+([1,7].includes(u)?mic:[5,6].includes(u)?plane:note)+'</g><path d="m84 5 2.6 7 7 2.6-7 2.6-2.6 7-2.6-7-7-2.6 7-2.6z" fill="#ffbf30"/></svg>';
 };
 // 개강 전 과제북의 순서와 답변 번호를 편집·미리보기·학생 화면에서 공유한다.
 window.MONC_SHEET=(w,field,note)=>{
  const pair=(a,b)=>Array.from({length:b-a+1},(_,j)=>field(a+j)).join('');
  const head=i=>note('sheet',i,'h3'),p=i=>note('sheet',i,'p');
  return '<div class="bk-original">'+p(0)+note('title',null,'h2')+
   '<div class="bk-ident">'+pair(0,1)+'</div>'+note('tip',null,'p')+head(1)+p(2)+
   [[2,5],[6,9],[10,14],[15,18],[19,21],[22,24],[25,26]].map(([a,b],j)=>head(j+3)+pair(a,b)).join('')+
   head(10)+p(11)+'<div class="bk-grid">'+[27,28,29].map(i=>'<b>'+note('questions',i,'span')+'</b>').join('')+
   Array.from({length:9},(_,j)=>field(27+j,true)).join('')+'</div>'+
   head(12)+p(13)+head(14)+pair(36,37)+head(15)+pair(38,39)+p(16)+head(17)+pair(40,41)+head(18)+field(42)+p(19)+'</div>';
 };
 // 주차별 표와 안내 순서는 관리 양식과 수강생 로그북에서 공유한다.
 window.MONC_PRINT=(u,w,field,note,image)=>{
  const p=(i,tag='p')=>note('print',i,tag);
  const range=(start,n,fn)=>Array.from({length:n},(_,j)=>fn(start+j)).join('');
  const q=(i,guide='')=>field(u===8?'teacher':'questions',i,guide);
  const pair=(i)=>'<div class="bk-pair">'+p(i,'b')+p(i+1,'b')+'</div>';
  const grade=(from,i)=>pair(i)+range(from,6,j=>q(j,j===from?p(i+2):''));
  const appearance=(from,i)=>p(i,'h3')+pair(i+1)+range(from,6,j=>q(j,p(i+3+j-from)));
  let body='';
  switch(u){
   case 2:
    body=range(0,12,i=>q(i))+range(0,28,i=>p(i,[0,1,10,15,21,27].includes(i)?'h3':'p'))+
     pair(28)+range(12,6,i=>q(i));break;
   case 3:body=range(0,9,i=>q(i,p(i)))+image(0,'직무 역량 정의')+grade(9,9);break;
   case 4:body=appearance(0,0)+p(9,'h3')+grade(6,10);break;
   case 5:body=q(0)+q(1,p(0))+p(1,'h3')+range(2,4,i=>q(i));break;
   case 6:body=range(0,6,i=>q(i));break;
   case 7:body=p(0)+range(0,4,i=>q(i))+image(1,'항공용어');break;
   case 8:body=range(0,8,i=>q(i))+appearance(8,0)+image(2,'최종 모의면접 질문');break;
  }
  return '<div class="bk-print">'+note('tip',null,'h2')+body+'</div>';
 };
 window.MONC_BOOK=async({api,esc,enrollment,students=[],preview=null,start=0,voiceImages=[],plates=[]})=>{
  if(document.querySelector('#acBook'))return;
  const dialog=document.createElement('dialog');
  dialog.id='acBook';dialog.setAttribute('aria-label','승준로그북');
  document.body.append(dialog);
  const $=s=>dialog.querySelector(s);
  let memos,book,unit=0,dirty=false,saving=null,timer,locked=false,conflict=false;
  const chapterNames=()=>book.units?.map(w=>w.title)||(!book.visible&&book.custom?chapters.map((_,i)=>i?'나의 기록':'준비 기록'):chapters);
  const labels=(u,t)=>{
   if(!book.visible&&book.custom)return Array.from({length:u===0?43:u===2?18:16},(_,i)=>'기록 '+(i+1));
   return book.units?.[u]?.[t?'teacher':'questions']||(t?teacherFields(u):fields[u]);
  };
  const get=(u,t)=>book.pages.find(x=>x.unit===u&&x.teacher===t);
  const pageText=(u,t,i)=>get(u,t)?.content['f'+i]||'';
  const written=(u,t)=>Object.values(get(u,t)?.content||{}).some(v=>v.trim());
  const current=()=>book.lessons?.filter(l=>l.day<=book.today).at(-1)?.seq||0;
  const notice=(s,error=false)=>{
   const status=$('#bkStatus');status.textContent=s;status.classList.toggle('bk-error',error);
  };
  const value=()=>Object.fromEntries([...dialog.querySelectorAll('.bk-week textarea')].map(el=>[el.name,el.value]));
  const refresh=()=>{
   for(const item of dialog.querySelectorAll('[data-bk-to]')){
    const u=+item.dataset.bkTo;
    item.classList.toggle('bk-has',written(u,false)||written(u,true));
   }
  };
  async function save(){
   clearTimeout(timer);
   if(saving)return saving;
   if(!dirty||conflict)return !dirty;
   const data=value(),prev=get(unit,book.teacher),target=unit;
   notice('저장 중');
   saving=(async()=>{
    try{
     const result=await api('log_write',{enrollment,edition:book.edition,unit:target,revision:prev?.revision||0,content:data});
     const saved={...result,unit:target,teacher:book.teacher,content:data};
     if(prev)Object.assign(prev,saved);else book.pages.push(saved);
     dirty=JSON.stringify(data)!==JSON.stringify(value());
     notice(dirty?'편집 중':book.teacher?'전달 완료':'저장됨');
     if($('#bkSend'))$('#bkSend').disabled=!dirty;
     $('#bkAlert').hidden=true;refresh();return true;
    }catch(err){
     conflict=/conflict/.test(err.message);
     notice('미저장',true);
     const alert=$('#bkAlert');
     alert.hidden=false;alert.innerHTML=conflict?'다른 화면에서 먼저 저장했어요. 입력한 글을 복사하고 다시 열어 주세요.':'저장하지 못했어요. 입력한 글은 이 화면에 남아 있어요. <button type="button" id="bkRetry">다시 저장</button>';
     if($('#bkRetry'))$('#bkRetry').onclick=save;
     return false;
    }finally{saving=null;if(dirty&&!book.teacher&&!conflict&&$('#bkAlert').hidden)timer=setTimeout(save,550);}
   })();
   return saving;
  }
  // 주차별 답변과 미전송 피드백은 그대로 둔 채 별도 공유 메모를 연다.
  function setupMemos(){
   const row=$('#bkTabs');
   if(!row)return;
   const key=enrollment, list=$('#bkTabList'), panel=$('#bkMemo'), status=$('#bkMemoStatus');
   const title=$('#bkTitle'), body=$('#bkBody'), alert=$('#bkMemoAlert');
   let current=null,tabs=[],archived=[],copyId,changed=false,stale=false,pending,delay,version=0,scroll=0;
   const live=()=>row.isConnected&&dialog.open;
   const call=(op,data={})=>api('memo_'+op,{enrollment:key,...data});
   const mark=(text,error=false)=>{status.textContent=text;status.classList.toggle('bk-error',error);};
   const fields=()=>({title:title.value,body:body.value});
   const render=(items,removed=archived)=>{
    tabs=items;archived=removed;
    row.hidden=!items.length&&!removed.length;
    $('#bkArchive').hidden=!current?.id;
    const bin=$('#bkBin');
    bin.hidden=!removed.length;bin.querySelector('summary').textContent='보관한 메모 '+removed.length;
    bin.querySelector('div').replaceChildren(...removed.map(item=>{
     const b=document.createElement('button');b.type='button';b.textContent=item.title+' · 복원';
     b.onclick=()=>moveMemo(item,true);
     return b;
    }));
    list.replaceChildren(...items.map(item=>{
     const b=document.createElement('button');
     b.type='button';b.textContent=item.title;b.title=item.title;
     if(item.id===current?.id)b.setAttribute('aria-current','page');
     b.onclick=()=>switchTo(item.id);
     return b;
    }));
    const selected=list.querySelector('[aria-current]');
    if(selected){
     const index=$('.bk-index');
     if(index.scrollHeight>index.clientHeight){
      const bottom=selected.getBoundingClientRect().bottom-index.getBoundingClientRect().bottom;
      if(bottom>0)index.scrollTop+=bottom+6;
     }
    }
   };
   const report=(text,label,fn)=>{
    alert.hidden=false;alert.textContent=text+' ';
    const b=document.createElement('button');b.textContent=label;b.onclick=fn;alert.append(b);
   };
   function display(data){
    if(!current)scroll=dialog.scrollTop;
    current=data.memo;
    const active=!!current;
    $('.bk-week').hidden=$('#bkStatus').hidden=active;
    $('#bkAlert').classList.toggle('bk-away',active);
    $('#bkNav').classList.remove('bk-open');$('#bkMenu').setAttribute('aria-expanded','false');
    panel.hidden=status.hidden=!active;
    for(const btn of dialog.querySelectorAll('[data-bk-to="'+unit+'"]')){
     if(active)btn.removeAttribute('aria-current');else btn.setAttribute('aria-current','page');
    }
    if(active){
     title.value=current.title;body.value=current.body;body.scrollTop=0;
     mark(current.id?'저장됨':'새 메모');
    }
    alert.hidden=true;changed=stale=false;
    copyId=null;render(data.tabs,data.archived);
    dialog.scrollTop=active?0:scroll;
   }
   async function persist(copy=false){
    clearTimeout(delay);
    if(pending)return pending;
    if(!changed||stale&&!copy)return !changed;
    const data=fields();
    if(!current.id&&!data.title.trim()&&!data.body.trim()&&!current.attempted){
     changed=false;mark('새 메모');return true;
    }
    const payload=copy?{title:(data.title.trim()||'새 메모').slice(0,54)+' (사본)',body:data.body}:data;
    mark('저장 중');
    pending=(async()=>{
     try{
      const creating=copy||!current.id;
      if(creating)current.attempted=true;
      const result=creating?await call('create',{request_id:copy?(copyId??=crypto.randomUUID()):current.request,...payload}):
       await call('write',{id:current.id,revision:current.revision,...payload});
      current=result.memo;copyId=null;stale=false;alert.hidden=true;render(result.tabs,result.archived);
      changed=title.value!==data.title||body.value!==data.body||(creating&&(current.body!==payload.body||current.title!==(payload.title.replace(/^ +| +$/g,'')||'새 메모')));
      if(copy&&!changed)title.value=current.title;
      mark(changed?'편집 중':'저장됨');
      if(changed)delay=setTimeout(persist,650);
      return true;
     }catch(e){
      stale=copy||/conflict/.test(e.message);mark('미저장',true);
      if(stale)report('다른 화면에서 먼저 저장했어요. 지금 쓴 글은 별도 탭에 보관할 수 있어요.','사본 저장',()=>persist(true));
      else report('저장하지 못했어요. 입력한 글은 남아 있어요.','다시 저장',()=>persist());
      return false;
     }finally{pending=null;}
    })();
    return pending;
   }
   async function flush(){
    if(pending)await pending;
    if(changed&&!stale)await persist();
    return !changed;
   }
   async function moveMemo(item,restore){
    if(locked||(!restore&&!current?.id))return;
    locked=true;version++;panel.inert=true;
    try{
     if(!await flush())return;
     const target=restore?item:current;
     display(await call(restore?'restore':'archive',{id:target.id,revision:target.revision}));
     $('#bkBin').open=false;
    }catch{
     report('메모 상태를 확인할 수 없어요.','새로고침',sync);
    }finally{panel.inert=false;locked=false;}
   }
   $('#bkArchive').onclick=()=>moveMemo(current,false);
   async function switchTo(id){
    if(locked||id===current?.id||(!current&&id==='lessons'))return;
    locked=true;version++;panel.inert=true;
    try{
     if(!await flush())return;
     const result=id==='lessons'?{memo:null,tabs}:id==='new'?{memo:{request:crypto.randomUUID(),title:'',body:''},tabs}:await call('read',{id});
     display(result);panel.inert=false;
     if(id==='new'){title.focus();title.select();}
     else if(current)body.focus({preventScroll:true});
    }catch{
     report('메모를 열지 못했어요.','다시 시도',()=>switchTo(id));
    }finally{panel.inert=false;locked=false;}
   }
   async function sync(){
    if(!live()||locked||changed||pending||document.hidden||(current&&!current.id))return;
    const ticket=++version;
    try{
     const result=await call('read',{id:current?.id});
     if(!live()||ticket!==version||changed||locked)return;
     $('#bkAdd').hidden=false;
     if(current&&!result.memo)display(result);
     else if(current&&result.memo.revision!==current.revision){
      display(result);mark('업데이트됨');
     }else if(JSON.stringify(tabs)!==JSON.stringify(result.tabs)||JSON.stringify(archived)!==JSON.stringify(result.archived||[]))render(result.tabs,result.archived);
     alert.hidden=true;
    }catch(e){
     if(!live()||ticket!==version||changed||locked)return;
     if(/forbidden/.test(e.message)){
      display({memo:null,tabs:[],archived:[]});title.value=body.value='';$('#bkAdd').hidden=true;stop();
     }else report('공유 메모를 불러오지 못했어요.','다시 시도',sync);
    }
   }
   title.oninput=body.oninput=()=>{
    changed=true;version++;clearTimeout(delay);
    if(!stale){mark('편집 중');delay=setTimeout(persist,650);}
   };
   title.onblur=()=>{if(current?.id&&!title.value.trim())title.value='새 메모';};
   title.onkeydown=e=>{if(e.key==='Enter'&&!e.isComposing){e.preventDefault();body.focus();}};
   $('#bkAdd').onclick=()=>switchTo('new');
   status.onclick=()=>changed?persist():sync();
   const interval=setInterval(sync,15000);
   const stop=()=>{clearInterval(interval);window.removeEventListener('focus',sync);};
   window.addEventListener('focus',sync);setTimeout(sync,0);
   return {stop,flush,dirty:()=>changed,backToWeek:()=>switchTo('lessons')};
  }
  async function leave(fn){
   if(locked)return;
   locked=true;dialog.inert=true;
   try{
    if(memos&&!await memos.flush()&&!confirm('저장되지 않은 메모가 있어요. 변경 내용을 버리고 나갈까요?'))return;
    if(saving)await saving;
    if(dirty&&(!book.teacher&&!conflict))await save();
    if(dirty&&!confirm('저장하지 않은 글이 있습니다. 이 글을 버리고 이동할까요?'))return;
    clearTimeout(timer);dirty=false;conflict=false;memos?.stop();await fn();
   }finally{locked=false;dialog.inert=false;}
  }
  const unload=e=>{if(dirty||memos?.dirty()){e.preventDefault();e.returnValue='';}};
  // 담당자가 학생 명단이나 교재 미리보기에서 연 로그북을 한 단계만 기록한다.
  // 학생과 주차를 바꿔도 뒤로가기 한 번이면 원래 명단으로 돌아간다.
  const fromList=students.length>0||!!preview;
  const listUrl=location.href;
  const inBook=()=>fromList&&history.state?.moncStudentBook===true;
  function addEntry(){
   if(fromList&&!inBook())history.pushState({...history.state,moncStudentBook:true},'');
  }
  const close=()=>leave(()=>{
   window.removeEventListener('beforeunload',unload);
   window.removeEventListener('popstate',onBack);
   dialog.close();dialog.remove();
   if(inBook())history.back();
  });
  async function onBack(){
   if(inBook()||!dialog.open)return;
   const zoom=$('.bk-enlarged[open]');
   if(zoom)zoom.close();
   else await close();
   // 확대 자료만 닫았거나 미전송 피드백을 계속 작성하면 다음 뒤로가기도 보호한다.
   if(dialog.open&&location.href===listUrl)addEntry();
  }
  const nav=()=>chapterNames().map((c,i)=>`<button data-bk-to="${i}" ${i===unit?'aria-current="page"':''}><b>${i?String(i).padStart(2,'0'):'주차'}</b>${esc(c)}</button>`).join('');
  const show=(u,t,i,label)=>`<div class="bk-read"><b>${esc(label)}</b><p>${esc(pageText(u,t,i))}</p></div>`;
  const prior=(u,t,title)=>written(u,t)?`<details class="bk-prior" ${unit===8&&t?'open':''}><summary>${title}</summary>${labels(u,t).map((l,i)=>pageText(u,t,i).trim()?show(u,t,i,l):'').join('')}</details>`:'';
  function fieldsFor(t){
   const editable=preview?true:book.teacher===t&&book.editable;
   if(!editable&&!written(unit,t))return `<p class="bk-empty">${t?'아직 선생님이 남긴 기록이 없어요.':'아직 작성한 내용이 없어요.'}</p>`;
   return labels(unit,t).map((label,i)=>{
    const text=pageText(unit,t,i);
    if(!editable)return text.trim()?show(unit,t,i,label):'';
    const hint=!book.units&&unit===1&&i===0?'소리 내어 읽을 문장을 적어 보세요.':t?'학생에게 전달할 내용을 적어 주세요.':'여기에 기록하세요.';
    return `<label class="bk-field"><span>${esc(label)}</span><textarea ${preview?'readonly':''} name="f${i}" rows="${unit===1&&i===0?5:2}" maxlength="4000" placeholder="${hint}">${esc(text)}</textarea></label>`;
   }).join('');
  }
  function worksheet(w){
   const canWrite=!preview&&!book.teacher&&book.editable;
   return window.MONC_SHEET(w,(i,cell)=>{
    const label=w.questions[i],text=pageText(0,false,i);
    return `<label class="bk-field">${cell?'':'<span>'+esc(label)+'</span>'}<textarea aria-label="${esc(label)}" ${canWrite?'':'readonly'} name="f${i}" rows="${i<2?1:2}" maxlength="4000">${esc(text)}</textarea></label>`;
   },(key,i,tag)=>'<'+tag+'>'+esc(i==null?w[key]:w[key][i])+'</'+tag+'>');
  }
  function voicePage(w){
   const media=book.voiceImages||[];
   const img=(i,label,cls='')=>media[i]?`<button class="bk-scan ${cls}" type="button" aria-label="${label} 확대"><img src="data:image/png;base64,${esc(media[i])}" alt="${label}"></button>`:'';
   const field=(teacher,i)=>{
    const label=(teacher?w.teacher:w.questions)[i],text=pageText(1,teacher,i);
    if(!preview&&book.editable&&book.teacher===teacher)return `<label class="bk-field"><span>${esc(label)}</span><textarea name="f${i}" rows="3" maxlength="4000">${esc(text)}</textarea></label>`;
    return show(1,teacher,i,label);
   };
   return `<section class="bk-original bk-voice"><h2>${esc(w.title)}</h2>
    ${media.length!==4?'<p role="alert">스크립트 이미지를 불러오지 못했습니다. 새로고침해 주세요.</p>':''}
    ${img(0,'보이스 스크립트 1','bk-topcut')}${img(0,'보이스 스크립트 2','bk-lowcut')}
    ${img(1,'스피치 스크립트 1')}${img(2,'스피치 스크립트 7')}
    <section class="bk-teacher"><h3>${esc(w.tip)}</h3>${field(true,0)}${field(true,1)}
    ${book.teacher&&book.editable?'<button id="bkSend" disabled>학생에게 전달</button>':''}</section>
    ${w.questions.map((_,i)=>field(false,i)).join('')}${img(3,'영상 촬영 체크리스트')}
    ${w.task?'<section class="bk-week-task"><p>'+esc(w.task)+'</p></section>':''}</section>`;
  }
    function printed(w){
   const field=(key,i,guide)=>{
    const teacher=key==='teacher',label=w[key][i],text=pageText(unit,teacher,i);
    const input=preview||book.editable&&book.teacher===teacher;
    return `<div class="bk-print-row"><strong>${esc(label)}</strong>${guide}${input?
     `<textarea aria-label="${esc(label)}" name="f${i}" rows="3" maxlength="4000" ${preview?'readonly':''}>${esc(text)}</textarea>`:
     `<div class="bk-answer">${esc(text)}</div>`}</div>`;
   };
   const note=(key,i,tag)=>'<'+tag+'>'+esc(i==null?w[key]:w[key][i])+'</'+tag+'>';
   const img=(i,label)=>book.plates?.[i]?`<button class="bk-scan" type="button" aria-label="${label} 확대"><img src="data:image/png;base64,${esc(book.plates[i])}" alt="${label}"></button>`:'<p role="alert">자료를 불러오지 못했습니다. 새로고침해 주세요.</p>';
   const compare=unit===8?prior(4,true,'4주차 중간 평가 다시 보기')+prior(4,false,'4주차 나의 기록'):unit===6?prior(5,false,'5주차 항공사 분석 다시 보기'):'';
   const extra=unit!==8&&(book.teacher||written(unit,true))?'<section class="bk-teacher">'+fieldsFor(true)+'</section>':'';
   return compare+window.MONC_PRINT(unit,w,field,note,img)+
    (w.task?'<section class="bk-week-task"><p>'+esc(w.task)+'</p></section>':'')+extra+
    (book.teacher&&book.editable?'<button type="button" id="bkSend" disabled>학생에게 전달</button>':'');
  }
  function draw(){
   const t=book.teacher,lesson=book.lessons?.[unit-1],edit=book.editable&&(t?unit>0:unit<8);
   const notes=!preview&&book.visible&&enrollment!=='waiting';
   const idx=students.findIndex(x=>x.id===enrollment),number=students[idx]?.number;
   const mobileName=preview?'미리보기 · 입력 내용은 저장되지 않습니다':esc(book.student)+(number?' '+esc(number):'')+' · '+esc(book.course);
   const w=book.units?.[unit];
   dialog.innerHTML=`<div class="bk-top"><div class="bk-line">
     <button class="bk-back" aria-label="로그북 닫기" id="bkExit">‹</button>${icon}<strong>승준로그북</strong>
     <button id="bkStatus" aria-live="polite"></button><button id="bkMemoStatus" aria-live="polite" hidden></button>
     ${idx>=0&&students.length>1?'<button id="bkNext">다음 학생 ›</button>':''}
    </div><div class="bk-sub"><span>${mobileName}</span><button id="bkMenu" aria-expanded="false" aria-controls="bkNav">목차 ﹀</button>
     ${notes?'<button id="bkAdd" aria-label="새 메모 탭 추가" hidden><span aria-hidden="true">＋</span> 메모</button>':''}</div>
    <div id="bkMemoAlert" role="alert" hidden></div>
    <div id="bkAlert" role="alert" hidden></div></div>
    <div class="bk-sheet"><div class="bk-index">
    ${book.originals?.length?'<button type="button" id="bkOriginal">이관 과제북 열기 ›</button>':''}
    <aside id="bkNav"><strong>8주 수업 기록</strong>${nav()}</aside>
    <div class="bk-controls" aria-label="주차 선택">${chapterNames().map((c,i)=>`<button data-bk-to="${i}" aria-label="${i?tag(i):'주차 · 시작 전'} ${esc(c)}" ${unit===i?'aria-current="page"':''}>${i||'주차'}</button>`).join('')}</div>
    ${notes?`<nav id="bkTabs" aria-label="메모 탭" hidden>
     <strong>${enrollment==='admin-practice'?'연습 메모':'공유 메모'}</strong>
     <div id="bkTabList"></div>
     <details id="bkBin" hidden><summary>보관한 메모</summary><div></div></details>
    </nav>`:''}
    </div>
    ${notes?`<article id="bkMemo" class="bk-paper" hidden>
     <div class="bk-scope"><button type="button" id="bkArchive" hidden>보관</button><svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><rect x="5" y="10" width="14" height="11" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3M12 14v3"/></svg>${enrollment==='admin-practice'?'관리자 연습용 · 나만 볼 수 있어요':t?'이 학생과 담당 선생님만 함께 편집해요':'나와 담당 선생님만 함께 편집해요'}</div>
     <input id="bkTitle" aria-label="메모 제목" maxlength="60" placeholder="메모 제목">
     <textarea id="bkBody" aria-label="메모 내용" maxlength="30000" placeholder="여기에 자유롭게 적어 보세요."></textarea>
    </article>`:''}
    <article class="bk-paper bk-week">
    ${!unit&&book.visible&&w?.sheet?worksheet(w):unit===1&&book.visible&&w?.voice?voicePage(w):book.visible&&w?.print?printed(w):`<header class="bk-banner"><div><span>${tag(unit)}${lesson?'　'+Number(lesson.day.slice(5,7))+'월 '+Number(lesson.day.slice(8))+'일':''}</span>
    <h2>${esc(chapterNames()[unit])}</h2><small>${lesson?esc(lesson.name)+' 선생님':unit?'나의 수업 기록':'나를 알아가는 시간'}</small></div>${art(unit)}</header>
    <p class="bk-intro">${!book.visible?'수강 기간이 끝나 내가 쓴 글만 볼 수 있어요.':w?esc(w.tip):unit===8&&!t?'마지막 수업은 선생님이 기록해요.':tips[unit]}</p>
    ${w?.task&&book.visible?`<section class="bk-week-task"><h3>${unit===0?'준비 과제':'이번 주 과제'}</h3><p>${esc(w.task)}</p></section>`:''}
    ${unit===8?prior(4,true,'4주차 중간 평가 다시 보기')+prior(4,false,'4주차 나의 기록'):unit===6?prior(5,false,'5주차 항공사 분석 다시 보기'):''}
    ${unit<8?`<section class="bk-student"><h3>${t?'학생 기록':'나의 기록'}</h3>${fieldsFor(false)}</section>`:''}
    ${unit&&book.visible?`<section class="bk-teacher"><h3>${unit===8?'8주차 최종 평가':unit===4?'선생님 평가':'선생님 피드백'}</h3>${t&&edit?'<small>전달하면 학생도 바로 볼 수 있습니다.</small>':''}${fieldsFor(true)}
     ${t&&edit?'<button id="bkSend" disabled>학생에게 전달</button>':''}</section>`:''}
    `}
    <div class="bk-footer"><button data-bk-step="-1" ${!unit?'disabled':''}>‹ 이전</button><button id="bkRefresh">새로고침</button>${unit<8?'<button data-bk-step="1">다음 주차 ›</button>':'<button id="bkFinish">닫기</button>'}</div>
    </article></div>`;
   refresh();notice(preview?'미리보기':!edit?'열람 중':t?'선생님':written(unit,false)?'저장됨':'자동 저장');
   $('#bkStatus').disabled=t||!edit;
   $('#bkStatus').onclick=save;
   $('#bkExit').onclick=close;
   for(const btn of dialog.querySelectorAll('.bk-scan'))btn.onclick=()=>{
    const panel=document.createElement('dialog');panel.className='bk-enlarged';
    const back=document.createElement('button');back.textContent='닫기';back.onclick=()=>panel.close();
    const copy=btn.cloneNode(true);copy.onclick=()=>panel.close();
    panel.append(back,copy);dialog.append(panel);panel.onclose=()=>panel.remove();panel.showModal();
   };
   if($('#bkFinish'))$('#bkFinish').onclick=close;
   if($('#bkNext'))$('#bkNext').onclick=()=>leave(()=>load(students[(idx+1)%students.length].id,unit));
   if($('#bkOriginal'))$('#bkOriginal').onclick=()=>window.MONC_LEGACY({api,student:book.student,versions:book.originals,context:book.scope});
   if(preview)$('#bkRefresh').hidden=true;
   $('#bkRefresh').onclick=()=>leave(()=>load(enrollment,unit));
   if($('#bkSend'))$('#bkSend').onclick=save;
   $('#bkMenu').onclick=()=>$('#bkMenu').setAttribute('aria-expanded',String($('#bkNav').classList.toggle('bk-open')));
   dialog.querySelectorAll('[data-bk-to],[data-bk-step]').forEach(b=>b.onclick=()=>{
    const target=b.dataset.bkTo!==undefined?+b.dataset.bkTo:unit+Number(b.dataset.bkStep);
    if(target===unit&&$('.bk-week').hidden)return memos.backToWeek();
    return leave(()=>{unit=target;draw();});
   });
   const grow=el=>{el.style.height='auto';el.style.height=(el.scrollHeight+3)+'px';};
   dialog.querySelectorAll('.bk-week textarea').forEach(el=>{
    grow(el);
    el.oninput=()=>{
     dirty=true;grow(el);notice('편집 중');clearTimeout(timer);
     if(t)$('#bkSend').disabled=false;
     else timer=setTimeout(save,650);
    };
   });
   memos=setupMemos();
   dialog.scrollTop=0;$('#bkExit').focus({preventScroll:true});
  }
  async function load(id,u){
   try{
    const data=await api('log_read',{enrollment:id});
    if(!dialog.open)return;
    book=data;enrollment=id;unit=u??current();draw();
    if(window.MONC_LEGACY&&id!=='admin-practice'&&data.visible){
     const scope=id==='waiting'?{}:{enrollment:id};
     api('drive_shelf',scope).then(items=>{
      if(!dialog.open||book!==data||!items?.length)return;
      data.originals=items;data.scope=scope;
      const entry=document.createElement('button');entry.type='button';entry.id='bkOriginal';entry.textContent='이관 과제북 열기 ›';
      entry.onclick=()=>window.MONC_LEGACY({api,student:data.student,versions:items,context:scope});
      if(!$('#bkOriginal'))dialog.querySelector('.bk-index')?.prepend(entry);
     }).catch(()=>{});
    }
   }catch{
    if(!dialog.open)return;
    dialog.innerHTML='<div class="bk-fail" role="alert"><strong>로그북을 열지 못했어요.</strong><p>수강 기간과 담당 반, 연결 상태를 확인해 주세요.</p><button>돌아가기</button></div>';
    $('.bk-fail button').onclick=close;
   }
  }
  dialog.oncancel=e=>{e.preventDefault();close();};
  window.addEventListener('beforeunload',unload);
  dialog.textContent='승준로그북을 불러오는 중입니다.';dialog.showModal();
  if(fromList){
   window.MONC_DESK_HISTORY?.book(()=>window.MONC_BOOK({api,esc,enrollment,students,preview,start:unit,voiceImages,plates}));
   addEntry();window.addEventListener('popstate',onBack);
  }
  if(preview){
   book={voiceImages,plates,student:'',course:'',today:'',visible:true,editable:false,teacher:false,units:preview,pages:[]};
   unit=start;draw();
  }else await load(enrollment);
 };
})();
