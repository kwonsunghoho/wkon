// 같은 메뉴에서 화면만 전환한다. 열람과 수정 권한은 기존 서버가 판정한다.
window.StaffNav=(()=>{
 const host=()=>document.getElementById('staffNav');
 // 일정이 있는 직원은 첫 화면과 후속 화면에서 같은 메뉴를 쓴다.
 const paths=['M3 5H21V21H3ZM3 10H21M8 3V7M16 3V7M7 14H9M14 14H16M7 17H9','M3 5Q8 3 12 6Q16 3 21 5V20Q16 18 12 21Q8 18 3 20ZM12 6V21','M8 5H4V21H20V5H16M8 3H16V7H8ZM8 14L11 17L16 11','M3 4H21V18H10L5 22V18H3ZM7 9H17M7 13H13','M3 3H10V10H3ZM14 3H21V10H14ZM14 14H21V21H14ZM3 14H10V21H3Z','M9 6L15 12L9 18','M6 6L18 18M18 6L6 18'];
 const icon=i=>'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="'+paths[i]+'"/></svg>';
 let manager=null,state=null,page='',identity='';
 const ops=key=>(document.getElementById('opsApp')?'':'operations.html')+'#'+key;
 const school='academy-desk.html#';
 const hasClass=d=>d.teacher||d.plan_class||d.register;
 const hasIntake=d=>(d.intake??d.register)&&d.stage3!==false;
 function menu(){
  const d=state,dialog=document.getElementById('staffMenu');
  const rows=[
   ['일정',ops('calendar')],['주간표 · 빈자리',ops('schedule'),null,'일정 편집'],['오늘 업무 · 검수 · 미제출',ops('today')],
   ...(hasClass(d)?[['수업 · 반 관리',school+'term']]:[]),
   ...(d.teacher?[['과제 · 피드백','academy-desk.html'],['내 수업','academy.html']]:[]),
   ...(hasIntake(d)?[['상담 · 등록',school+'intake']]:[]),
   ...(d.work?[['업무 · 공지',ops('work')],[(d.sales_all??d.management)?'매출 관리':'내 실적',ops('sales')]]:[]),
   ...(d.work&&!d.researcher?[['매뉴얼 · 교육',ops('learn')],['성과 · 보고',ops('report')]]:[]),
   ...(d.content?[['홈페이지 편집',ops('content')]]:[]),
   ...(d.staff_admin===true&&d.staff_profiles===true?[['직원 권한',ops('staff')]]:[])
  ];
  const sections=[['학원 운영',rows]];
  if(manager)sections.unshift(['관리자',manager.links]);
  const input=dialog.querySelector('input'),results=dialog.querySelector('#calResults');
  const norm=s=>s.toLowerCase().replace(/[\s·]/g,'');
  const filter=()=>{
   const term=norm(input.value);
   results.innerHTML=sections.map(([title,list])=>{
    const links=list.filter(([label,,,words=''])=>norm(label+words).includes(term)).map(([label,url,tab])=>
     '<a href="'+url+'"'+(tab?' data-route="'+tab+'"':'')+((tab?page===tab&&!document.getElementById('opsApp'):location.href===new URL(url,location.href).href)?' aria-current="page"':'')+'>'+label+icon(5)+'</a>');
    return links.length?'<section><h3>'+title+'</h3><div>'+links.join('')+'</div></section>':'';
   }).join('')||'<p>일치하는 메뉴가 없습니다.</p>';
  };
  if(!dialog.open)input.value='';
  input.oninput=filter;filter();
  if(!dialog.open){
   // 일정에서 전체를 연 뒤 뒤로 가면 선택 날짜와 업무 화면은 유지한다.
   if(document.getElementById('opsApp')&&!history.state?.staffMenu)history.pushState({...history.state,staffMenu:true},'');
   dialog.showModal();results.scrollTop=0;
  }
 }
 function current(key){
  page=key;
  const root=host();
  if(!root?.classList.contains('staff-bar'))return;
  const selected=({calendar:'home',schedule:'home',term:'classes',class:'classes',intake:'intake',
   work:'jobs',report:'jobs',learn:'jobs'})[key]||'all';
  for(const el of root.querySelectorAll('nav [data-cal]')){
   if(el.dataset.cal===selected)el.setAttribute('aria-current','page');
   else el.removeAttribute('aria-current');
  }
  root.querySelector('.staff-member').classList.toggle('selected',key==='members');
 }
 function bar(d,key){
  state=d;
  let root=host();
  if(!root){root=document.createElement('header');root.id='staffNav';}
  if(!root.classList.contains('staff-bar')){
   root.className='staff-bar';
   root.innerHTML='<div class="staff-inner"><a class="staff-logo" href="index.html" aria-label="몬크 홈"><img src="images/MONC_Logo_Full_Package/assets/web/monc-logo-transparent-640.webp" alt="MONC"></a>'+
    '<nav aria-label="학원 운영"></nav><div class="staff-actions"><a href="admin.html?tab=members" data-route="members" class="staff-member" hidden>회원 관리</a>'+
    '<button type="button" data-cal="bell" aria-label="업무 알림" hidden>알림</button><a class="staff-me" href="mypage.html"></a></div></div>'+
    '<dialog id="staffMenu" aria-labelledby="staffMenuTitle"><div class="staff-title"><h2 id="staffMenuTitle">전체 메뉴</h2><button type="button" autofocus aria-label="전체 메뉴 닫기">'+icon(6)+'</button></div>'+
    '<input type="search" id="calSearch" aria-label="메뉴 찾기" placeholder="메뉴 찾기"><div id="calResults"></div>'+
    '<div class="staff-foot"><button type="button" data-tool="find" hidden>상세 검색</button><button type="button" data-tool="guide" hidden>사용법</button><button type="button" data-tool="logout">로그아웃</button></div></dialog>';
   const dialog=root.querySelector('dialog');
   let leaving=false;
   function dismiss(after){
    if(leaving)return;
    if(history.state?.staffMenu){
     leaving=true;
     window.addEventListener('popstate',()=>{leaving=false;after?.();},{once:true});
     history.back();
    }else{dialog.close();after?.();}
   }
   if(document.getElementById('opsApp')){
    window.addEventListener('popstate',()=>{
     if(!root.isConnected)return;
     if(history.state?.staffMenu)menu();else dialog.close();
    });
    dialog.addEventListener('cancel',e=>{e.preventDefault();dismiss();});
   }
   root.addEventListener('click',e=>{
    const target=e.target.closest('button,a');
    if(!target)return;
    if(target.dataset.cal==='all'){menu();return;}
    if(target.dataset.cal==='bell'){
     const local=document.getElementById('opBell');
     if(local)local.click();else location.href='operations.html#inbox';
     return;
    }
    if(target.dataset.cal==='home'&&page==='calendar'&&!e.ctrlKey&&!e.metaKey&&!e.shiftKey&&!e.altKey){
     e.preventDefault();document.querySelector('#calHome [data-cal=today]')?.click();return;
    }
    if(dialog.contains(target)){
     if(e.ctrlKey||e.metaKey||e.shiftKey||e.altKey||e.defaultPrevented)return;
     if(target.href&&history.state?.staffMenu){
      e.preventDefault();dismiss(()=>{location.href=target.href;});return;
     }
     dismiss(()=>{
      if(target.dataset.tool==='find')manager?.find();
      if(target.dataset.tool==='guide')manager?.guide();
      if(target.dataset.tool==='logout')MONC.signOut();
     });
    }
   });
   dialog.addEventListener('click',e=>{
    if(e.target!==dialog)return;
    const r=dialog.getBoundingClientRect();
    if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)dismiss();
   });
   const skip=document.querySelector('body>.skip-link');
   if(skip)skip.after(root);else document.body.prepend(root);
   root.hidden=false;
   document.body.classList.add('staff-layout');
  }
  const entries=[
   ['일정','home',ops('calendar')],['수업','classes',hasClass(d)&&school+'term'],
   ['업무','jobs',d.work&&ops('work')],['상담','intake',hasIntake(d)&&school+'intake'],['전체','all',true]
  ];
  const links=entries.map(([label,k,url],i)=>{
   if(!url)return '';
   const control=k==='all'?'button':'a';
   const attrs=k==='all'?'type="button" aria-haspopup="dialog" aria-controls="staffMenu"':'href="'+url+'"';
   return '<'+control+' '+attrs+' data-cal="'+k+'">'+icon(i)+label+'</'+control+'>';
  }).join('');
  if(root.dataset.key!==links){
   root.dataset.key=links;root.querySelector('nav').innerHTML=links;
  }
  root.querySelector('.staff-me').textContent=(identity||document.getElementById('opsIdentity')?.textContent||'내 정보')+' ›';
  root.querySelector('[data-cal=bell]').hidden=!d.work;
  root.querySelectorAll('.staff-member,[data-tool=find],[data-tool=guide]').forEach(x=>x.hidden=!manager);
  current(key);
 }
 function admin(d,profile,links,find,guide,key){
  if(!d.allowed||!d.schedule)return;
  if(d.management&&profile.role==='admin')manager={links,find,guide};
  identity=profile.name;
  const initial=document.getElementById('opsApp')?location.hash.slice(1)||'calendar':
   document.querySelector('main.ac-desk')?(location.hash==='#intake'?'intake':'class'):key;
  bar(state||d,page||initial);
  // 먼저 연 전체 메뉴에도 뒤늦게 확인된 관리자 권한을 반영한다.
  if(document.getElementById('staffMenu')?.open)menu();
 }
 function clear(){
  manager=null;state=null;identity='';page='';
  const root=host();
  if(root?.classList.contains('staff-bar')){
   root.querySelector('dialog').close();
   root.remove();document.body.classList.remove('staff-layout');
  }
 }
 function paint(d,key){
  const root=host();
  if(!root)return;
  const ops='operations.html#',school='academy-desk.html',canClass=d.teacher||d.plan_class||d.register;
  const personal=d.researcher===true;
  const main=document.querySelector('main.ops-main,main.ac-desk');
  const active=({content:'today',schedule:personal?'schedule':'today',report:'work',learn:'work',staff:'work',term:'class',intake:personal?'sales':'intake'})[key]||key;
  main.dataset.workspace=personal?'personal':'office';
  main.dataset.section=key==='intake'?'intake':active;
  if(d.schedule){
   const heading=main.querySelector('.ops-heading h1');
   if(heading)heading.textContent=key==='work'?'업무':'학원 운영';
   bar(d,key);return;
  }
  if(personal&&!document.getElementById('staffTop')){
   const head=document.createElement('header');
   head.id='staffTop';
   head.innerHTML='<div><a href="index.html" aria-label="몬크 홈"><img src="images/MONC_Logo_Full_Package/assets/web/monc-logo-transparent-640.webp" alt="MONC"></a><b>연구원</b><a href="mypage.html">내 정보 ›</a></div>';
   main.before(head);
  }
  const title=main.querySelector('.ops-heading h1');
  if(title)title.textContent=personal?'학원 운영':'수업·업무 관리';
  const entries=[
   [d.allowed||d.work||d.schedule,'today',d.schedule?'일정':'오늘',ops+(d.schedule?'calendar':'today')],
   [canClass,'class',personal?'내 수업':'반 관리',school+'#term'],
   [personal&&d.schedule,'schedule','주간표',ops+'schedule'],
   [!personal&&(d.intake??canClass)&&d.stage3!==false,'intake','상담·등록',school+'#intake'],
   [d.work,'work',personal?'내 업무':'직원 업무',ops+'work'],
   [d.work&&typeof d.management==='boolean','sales',(d.sales_all??!personal)?'매출 관리':'내 실적',ops+'sales']
  ].filter(x=>x[0]);
  const links=entries.map(([,id,label,url])=>'<a href="'+url+'"'+(active===id?' aria-current="page"':'')+'>'+label+'</a>').join('');
  if(root.dataset.key!==links){
   root.dataset.key=links;
   root.innerHTML='<nav aria-label="학원 운영">'+links+'</nav>';
  }
  root.hidden=false;
 }
 let permissions=null,mode='class';
 function academy(boot){
  if(!host()||!boot.stage3||new URLSearchParams(location.search).get('scope')==='wonder')return;
  MONC.sb.rpc('operations_api',{p_action:'access',p:{}}).then(({data,error})=>{
   if(error||!data?.allowed)return;
   permissions={...data,teacher:boot.teacher,stage3:boot.stage3};
   paint(permissions,mode);
  }).catch(()=>{});
 }
 function change(view){mode=view||'class';if(permissions)paint(permissions,mode);}
 return {paint,academy,change,admin,current,clear};
})();

// 업무 초안은 로그인한 직원과 이 탭에만 연결한다. 결제·회원 검색 입력은 저장하지 않는다.
window.MoncDraft=(()=>{
 const memory=new Map(),prefix='monc:staff:draft:',ttl=12*60*60*1000;
 let owner='';
 function identify(id){owner=id||'';}
 function bind(form,scope,options={}){
  if(!owner||!form)return;
  form.draft?.detach();
  const key=prefix+owner+':'+scope;
  const bar=document.createElement('div'),label=document.createElement('span'),clear=document.createElement('button');
  bar.className='staff-draft';bar.hidden=true;label.setAttribute('role','status');
  clear.type='button';clear.textContent='초안 지우기';bar.append(label,clear);form.before(bar);
  const controls=()=>Array.from(form.querySelectorAll('input:not([type=hidden]),select,textarea')).filter(c=>(c.name||c.id)&&!c.readOnly&&c.type!=='file');
  function capture(){
   const data={};
   for(const c of controls()){
    const k=c.name||c.id;
    (data[k]??=[]).push(c.type==='checkbox'?{id:c.value,checked:c.checked}:c.value);
   }
   return data;
  }
  const defaults=capture();
  function apply(data){
   options.prepare?.(data);
   const pos={};
   for(const el of controls()){
    const k=el.name||el.id,values=data[k];if(!Array.isArray(values))continue;
    if(el.type==='checkbox'){el.checked=!!values.find(v=>v.id===el.value)?.checked;continue;}
    const i=pos[k]||0;pos[k]=i+1;
    if(typeof values[i]==='string')el.value=values[i];
   }
   options.after?.(data);
  }
  function drop(){
   memory.delete(key);try{sessionStorage.removeItem(key);}catch{}
   bar.hidden=true;
  }
  function write(){
   const data=capture();
   if(JSON.stringify(data)===JSON.stringify(defaults)){drop();return;}
   const record={at:Date.now(),data};
   memory.set(key,record);bar.hidden=false;
   try{
    sessionStorage.removeItem(key);
    if(options.private?.())throw Error('private');
    sessionStorage.setItem(key,JSON.stringify(record));
    label.textContent='이 탭에 임시 저장됨';
   }catch{
    label.textContent='이 화면에서만 유지돼요. 새로고침 전에 저장하세요.';
   }
  }
  let saved=memory.get(key);
  try{saved??=JSON.parse(sessionStorage.getItem(key));}catch{}
  if(saved?.data&&Date.now()-saved.at<ttl){
   apply(saved.data);bar.hidden=false;
   label.textContent='작성하던 초안을 불러왔어요';
  }else if(saved)drop();
  clear.onclick=()=>{
   if(!confirm('작성 중인 초안을 지울까요?'))return;
   apply(defaults);drop();options.discard?.();
  };
  const detach=()=>{form.removeEventListener('input',write);form.removeEventListener('change',write);bar.remove();};
  form.addEventListener('input',write);
  form.addEventListener('change',write);
  form.draft={drop,detach};
  return form.draft;
 }
 window.addEventListener('beforeunload',e=>{
  for(const key of memory.keys()){
   let kept=false;try{kept=!!sessionStorage.getItem(key);}catch{}
   if(!kept){e.preventDefault();e.returnValue='';break;}
  }
 });
 return {identify,bind};
})();