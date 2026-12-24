// 같은 메뉴에서 화면만 전환한다. 열람과 수정 권한은 기존 서버가 판정한다.
window.StaffNav=(()=>{
 const host=()=>document.getElementById('staffNav');
 function paint(d,key){
  const root=host();
  if(!root)return;
  const ops='operations.html#',school='academy-desk.html',canClass=d.teacher||d.plan_class||d.register;
  const personal=d.researcher===true;
  const main=host().closest('main');
  main.dataset.workspace=personal?'personal':'office';
  if(personal&&!document.getElementById('staffTop')){
   const head=document.createElement('header');
   head.id='staffTop';
   head.innerHTML='<div><a href="index.html" aria-label="몬크 홈"><img src="images/MONC_Logo_Full_Package/assets/web/monc-logo-transparent-640.webp" alt="MONC"></a><b>연구원</b><a href="mypage.html">내 정보 ›</a></div>';
   main.before(head);
  }
  const title=main.querySelector('.ops-heading h1');
  if(title)title.textContent=personal?'학원 운영':'수업·업무 관리';
  const active=({content:'today',schedule:personal?'schedule':'today',report:'work',learn:'work',staff:'work',term:'class',intake:personal?'sales':'intake'})[key]||key;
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
  main.dataset.section=key==='intake'?'intake':active;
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
 return {paint,academy,change};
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
