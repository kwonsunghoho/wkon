// 같은 메뉴에서 화면만 전환한다. 열람과 수정 권한은 기존 서버가 판정한다.
window.StaffNav=(()=>{
 const host=()=>document.getElementById('staffNav');
 function paint(d,key){
  const root=host();
  if(!root)return;
  const ops='operations.html#',school='academy-desk.html',canClass=d.teacher||d.plan_class||d.register;
  const active=({report:'work',learn:'settings',staff:'settings',term:'class'})[key]||key;
  const entries=[
   [d.allowed||d.work||d.schedule,'today','오늘',ops+'today'],
   [d.schedule,'schedule','통합 일정',ops+'schedule'],
   [canClass,'class','수업·과제',school+(d.plan_class||d.register?'#term':'')],
   [canClass&&d.stage3!==false,'intake','상담·등록',school+'#intake'],
   [d.work,'work','직원 업무',ops+'work'],
   [d.staff_admin||d.work,'settings','설정',ops+(d.staff_admin?'staff':'learn')]
  ].filter(x=>x[0]);
  const links=entries.map(([,id,label,url])=>'<a href="'+url+'"'+(active===id?' aria-current="page"':'')+'>'+label+'</a>').join('');
  if(root.dataset.key!==links){
   root.dataset.key=links;
   root.innerHTML='<nav aria-label="학원 운영">'+links+'</nav>';
  }
  root.hidden=false;
  root.closest('main').dataset.section=active;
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
