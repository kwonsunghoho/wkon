// 같은 메뉴에서 화면만 전환한다. 열람과 수정 권한은 기존 서버가 판정한다.
window.StaffNav=(()=>{
 const host=()=>document.getElementById('staffNav');
 // 일정과 운영 권한은 별도로 확인한다. 분류에 허용된 항목이 없으면 메뉴에서도 뺀다.
 const sharedBar=d=>d.schedule===true||d.management===true;
 const paths=['M3 5H21V21H3ZM3 10H21M8 3V7M16 3V7M7 14H9M14 14H16M7 17H9','M3 5Q8 3 12 6Q16 3 21 5V20Q16 18 12 21Q8 18 3 20ZM12 6V21','M8 5H4V21H20V5H16M8 3H16V7H8ZM8 14L11 17L16 11','M3 4H21V18H10L5 22V18H3ZM7 9H17M7 13H13','M3 3H10V10H3ZM14 3H21V10H14ZM14 14H21V21H14ZM3 14H10V21H3Z','M9 6L15 12L9 18','M6 6L18 18M18 6L6 18'];
 const icon=i=>'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="'+paths[i]+'"/></svg>';
 let manager=null,state=null,page='',identity='';
 const ops=key=>(document.getElementById('opsApp')?'':'operations.html')+'#'+key;
 const school='academy-desk.html#';
 const hasClass=d=>d.teacher||d.plan_class||d.register;
 const hasIntake=d=>(d.intake??d.register)&&d.stage3!==false;
 // 같은 목록에서 권한별 메뉴, 검색 결과와 고정 가능한 바로가기를 만든다.
 paths.push('M6 9l6 6 6-6','M18 10a8 8 0 1 1-16 0 8 8 0 0 1 16 0M16 16l6 6','M14 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0M3 21v-2q0-5 7-5t7 5v2M17 4q5 3 0 6M19 15q3 1 3 6','M12 3l2.9 5.9L21.5 10l-4.8 4.6 1.1 6.4-5.8-3-5.8 3 1.1-6.4L2.5 10l6.6-1.1Z');
 paths.push('M4 20V10M10 20V4M16 20V14M22 20H2','M12 3 2 9l10 6 10-6-10-6ZM6 12v5q6 5 12 0v-5M22 9v7');
 let sections=[],pins=[],pinKey='',openKey='',hoverTimer,hideTimer,byHover=false;
 const folds=new Map();
 let foldPrefix='';
 const code=link=>link[2]||link[1].replace(/^operations\.html#/,'#');
 const shortName=name=>name.replace('원더몬크 ','원더 ').replace('주간표 · 빈자리','주간표').replace('관리자 전체 메뉴','관리자 메뉴').replace('무료 이용 설정','무료 이용').replace('회원 처리 현황','회원 현황');
 function subgroup(key,item){
  const id=code(item);
  if(key==='home')return ['#learn','#report'].includes(id)?'교육 · 보고':'';
  if(key==='office')return ['apps','apps/unpaid','creditpay'].includes(id)?'결제 관리':'';
  if(key==='programs')return id.startsWith('wonder')?'원더몬크':'챌린지 · 강의';
  if(key==='members')return ['members/all','members/enrolled','members/short','members/paid'].includes(id)?'회원 조회':'관리 도구';
  if(key==='manage'){
   if(['questions','terms'].includes(id))return '학습 도구';
   if(['community','community/studies','labfiles','labfiles/form','reccal'].includes(id))return '커뮤니티 · 자료';
   if(['homebanners','homevideos','reviews','reviews/pending','#content'].includes(id))return '홈페이지';
   return '설정 · 기타';
  }
  return '';
 }
 const teamSales=d=>d.sales_all??d.management;
 function destinations(d){
  const groups=[
   ['home',d.schedule?'일정·업무':'업무',d.schedule?0:2,[
    ...(d.schedule===true?[['스케줄',ops('calendar'),null,'월간 일정'],['주간표 · 빈자리',ops('schedule'),null,'일정 편집']]:[]),
    ...(d.work?[['업무 · 공지',ops('work'),null,'내 업무']]:[]),
    ['오늘 업무',ops('today'),null,'검수 미제출'],
    ...(d.work&&!teamSales(d)?[['내 실적',ops('sales'),null,'개인 매출']]:[]),
    ...(d.work&&!d.researcher?[['매뉴얼 · 교육',ops('learn')],['성과 · 보고',ops('report')]]:[])
   ]],
   ['programs','프로그램',12,[]],
   ['classes','재학생 관리',1,[
    ...(manager?manager.links.classes:d.teacher||d.register?[['재학생 통합 관리',school+'students',null,'학생 찾기 수강생 만료 미배정 제출률 로그북']]:[]),
    ...(hasClass(d)?[['반별 명단',school+'term',null,'정규반 단기반 1:1 수업 반 관리']]:[]),
    ...(d.teacher?[['과제 · 피드백','academy-desk.html',null,'정규반 수업'],['학생 화면 ↗','academy.html',null,'내 수업 과제 제출']]:[]),
    ...(hasIntake(d)?[['상담·결제',school+'intake',null,'상담 관리 상담·등록 상담 예약 문의 접수 반 배정 결제 확인']]:[]),
   ]],
   ['members','회원 관리',9,[]],
   ['office','운영',11,[]],
   ['manage','사이트',4,d.content&&!manager?[['홈 편집',ops('content'),null,'홈페이지 편집 메인 배너 홈 유튜브']]:[]]
  ];
  if(manager)for(const [key,,,list] of groups)if(key!=='classes')list.push(...manager.links[key]||[]);
  const office=groups.find(([key])=>key==='office')[3];
  if(d.work&&teamSales(d))office.splice(1,0,['매출 관리',ops('sales'),null,'전체 매출 실적']);
  if(d.staff_admin===true&&d.staff_profiles===true)office.push(['직원 권한',ops('staff')]);
  for(const [id,,,items] of groups){
   if(id!=='manage')continue;
   const order=['커뮤니티 · 자료','학습 도구','홈페이지','설정 · 기타'];
   items.sort((a,b)=>order.indexOf(subgroup(id,a))-order.indexOf(subgroup(id,b)));
  }
  return groups.filter(([,,,links])=>links.length);
 }
 function attrs(link){
  // 학생용 내 수업은 운영 화면을 유지한 채 별도 탭에서 연다.
  const external=link[1]==='academy.html'?' target="_blank" rel="noopener" aria-label="학생용 내 수업 (새 탭)"':'';
  return 'href="'+link[1]+'"'+external+(link[2]?' data-route="'+link[2]+'"':'');
 }
 const listed=()=>sections.flatMap(g=>g[3]);
 // 화면에 따라 주소가 달라도 같은 홈 편집 메뉴다. 기존 단일 고정값도 순서의 첫 항목으로 읽는다.
 const canonical=id=>['members/students',school+'students'].includes(id)?'members/enrolled':['homevideos','#content'].includes(id)?'homebanners':id;
 const pinId=item=>canonical(code(item));
 function readPins(raw){
  if(!raw)return [];
  let ids;
  try{ids=JSON.parse(raw);}catch{ids=[raw];}
  return Array.isArray(ids)?[...new Set(ids.filter(id=>typeof id==='string').map(canonical))]:[];
 }
 // 저장값으로 주소를 만들지 않는다. 권한 확인이 끝난 현재 메뉴와 일치하는 항목만 사용한다.
 function favorites(){
  const allowed=new Map(listed().map(item=>[pinId(item),item]));
  return pins.map(id=>allowed.get(id)).filter(Boolean);
 }
 function shortcut(){
  const root=host(),items=listed(),chosen=favorites();
  const links=chosen.length?chosen.slice(0,3):[items.find(x=>x[2]==='members/all')||items.find(x=>code(x)==='#work')||items[0]];
  const box=root.querySelector('.staff-quick');
  const button=root.querySelector('[data-cal=favorites]');
  button.querySelector('span').textContent=chosen.length||'';
  button.setAttribute('aria-label','즐겨찾기 '+chosen.length+'개 열기');
  box.innerHTML=links.map((link,i)=>'<a class="'+(i?'staff-extra':'staff-member')+'" '+attrs(link)+' title="'+link[0]+' 바로가기"><span>'+shortName(link[0])+'</span></a>').join('');
  highlightShortcuts();
 }
 function activeLink(a){
  const [tab,view]=a.dataset.route?.split('/')||[];
  const focus=new URLSearchParams(location.search).get('focus');
  if(tab==='members'&&page==='members'&&document.getElementById('layout')?.classList.contains('mr-school'))return view==='enrolled';
  if(tab)return tab===page&&(page==='members'?view===(focus||'all'):view===(focus||undefined));
  const url=new URL(a.href,location.href);
  if(url.pathname!==location.pathname)return false;
  if(document.querySelector('main.ac-desk'))return (url.hash.slice(1)||'class')===page;
  if(document.getElementById('opsApp'))return url.hash==='#'+page;
  return url.search===location.search&&url.hash===location.hash;
 }
 function highlightShortcuts(){
  for(const a of host().querySelectorAll('.staff-quick a'))a.classList.toggle('selected',activeLink(a));
 }
 function refreshPins(){
  const root=host();
  if(!root?.classList.contains('staff-bar')||!sections.length)return;
  shortcut();
  const group=sections.find(s=>s[0]===openKey);
  if(group)for(const star of root.querySelectorAll('#staffPanel [data-pin]')){
   star.setAttribute('aria-pressed',String(pins.includes(pinId(group[3][Number(star.dataset.pin)]))));
  }
  const dialog=root.querySelector('#staffMenu');
  if(dialog.open&&dialog.dataset.favorites)renderFavorites(dialog);
 }
 function savePins(){
  let saved=false;
  try{if(pinKey){localStorage.setItem(pinKey,JSON.stringify(pins));saved=true;}}catch{}
  refreshPins();
  return saved?'':' 이 화면에서만 반영됩니다.';
 }
 function togglePin(item){
  const id=pinId(item),remove=pins.includes(id);
  if(remove)pins=pins.filter(x=>x!==id);
  else pins.push(id);
  return item[0]+(remove?' 즐겨찾기 해제':' 즐겨찾기 추가')+savePins();
 }
 function owner(id){
  if(!id||pinKey)return;
  pinKey='monc:staff:shortcut:'+id;
  foldPrefix='monc:staff:fold:'+id+':';
  try{pins=readPins(localStorage.getItem(pinKey));}catch{}
  refreshPins();
 }
 window.addEventListener('storage',event=>{
  if(!pinKey||(event.key!==pinKey&&event.key!==null))return;
  pins=readPins(event.newValue);
  refreshPins();
 });
 // 접을 수 있는 그룹만 빈 문자열을 허용한다. 좌우 메뉴는 항상 한 분류를 보여 준다.
 function lastFold(key,names){
  let saved=folds.get(key);
  if(saved===undefined&&pinKey)try{saved=localStorage.getItem(foldPrefix+key);}catch{}
  return saved===''||names.includes(saved)?saved:names[0];
 }
 function foldRow(id,title,body,open){
  return '<section class="staff-fold"><h3><button type="button" data-fold="'+title+'" aria-expanded="'+open+'" aria-controls="'+id+'">'+
   title+icon(7)+'</button></h3><div id="'+id+'"'+(open?'':' hidden')+'>'+body+'</div></section>';
 }
 function toggleFold(btn){
  const box=btn.closest('#calResults,.staff-links-grid');
  const split=box.classList.contains('staff-split');
  const show=btn.getAttribute('aria-expanded')==='false';
  if(split&&!show)return;
  for(const row of box.querySelectorAll('[data-fold]')){
   const active=row===btn&&show;
   row.setAttribute('aria-expanded',String(active));
   document.getElementById(row.getAttribute('aria-controls')).hidden=!active;
  }
  if(box.id!=='calResults'){
   const name=show?btn.dataset.fold:'';
   folds.set(openKey,name);
   if(pinKey)try{localStorage.setItem(foldPrefix+openKey,name);}catch{}
   byHover=false;cancelTimers();
   box.closest('#staffPanel').querySelector('[role=status]').textContent='';
  }
  if(split)return;
  // 작은 화면에서 앞의 묶음이 접혀도 방금 누른 제목과 첫 항목이 보이게 한다.
  const top=btn.getBoundingClientRect().top-box.getBoundingClientRect().top;
  if(top<0||top+(show?100:44)>box.clientHeight)box.scrollTop+=top;
 }
 function directory(dialog){
  const input=dialog.querySelector('input'),results=dialog.querySelector('#calResults');
  const norm=s=>s.toLowerCase().replace(/[\s·]/g,'');
  const filter=()=>{
   const term=norm(input.value);
   results.innerHTML=sections.map(([key,title,,list])=>{
    const links=list.filter(item=>norm([title,subgroup(key,item),item[0],item[3]].join(' ')).includes(term));
    if(!links.length)return '';
    const body=links.map(x=>'<a '+attrs(x)+'>'+x[0]+icon(5)+'</a>').join('');
    return term?'<section><h3>'+title+'</h3><div>'+body+'</div></section>':foldRow('results-'+key,title,body,false);
   }).join('')||'<p>일치하는 메뉴가 없습니다.</p>';
   results.scrollTop=0;
  };
  if(!dialog.open)input.value='';
  input.oninput=filter;filter();
  input.onkeydown=e=>{if(e.key==='Enter'&&!e.isComposing){e.preventDefault();results.querySelector('div:not([hidden])>a')?.click();}};
 }
 function renderFavorites(dialog){
  const mode=dialog.dataset.favorites,adding=mode==='add',editing=mode==='edit';
  const all=listed(),chosen=favorites(),box=dialog.querySelector('#staffFavorites');
  const search=box.querySelector('input'),list=box.querySelector('.fav-list');
  const norm=s=>s.toLowerCase().replace(/[\s·]/g,'');
  const term=norm(search.value);
  dialog.querySelector('.fav-tools b').textContent=chosen.length;
  dialog.querySelector('[data-fav=add]').hidden=adding;
  const edit=dialog.querySelector('[data-fav=edit]');
  edit.textContent=mode==='list'?'편집':'완료';
  edit.hidden=mode==='list'&&!chosen.length;
  search.hidden=!adding;
  box.querySelector('p').textContent=adding?'별표를 눌러 메뉴를 추가하거나 뺄 수 있어요.':
   editing?'화살표로 순서를 바꾸고 별표로 뺄 수 있어요.':
   chosen.length?'자주 쓰는 메뉴를 앞에 두면 상단에서 바로 열 수 있어요.':'메뉴 옆 별표를 눌러 나만의 바로가기를 만드세요.';
  list.innerHTML=(adding?all:chosen).map((item,i)=>{
   const group=sections.find(s=>s[3].includes(item));
   if(adding&&term&&!norm([group[1],subgroup(group[0],item),item[0],item[3]].join(' ')).includes(term))return '';
   const name=item[0],active=pins.includes(pinId(item)),id=all.indexOf(item);
   const title='<span class="fav-name"><small>'+group[1]+'</small>'+name+'</span>';
   const rank=adding?'':'<span class="fav-rank">'+(i+1)+'</span>';
   const star='<button type="button" data-fav="star" aria-label="'+name+' 즐겨찾기" aria-pressed="'+active+'">'+icon(10)+'</button>';
   const move=(dir,label,limit)=>'<button type="button" data-fav="'+dir+'" aria-label="'+name+' '+label+'"'+(limit?' disabled':'')+'>'+icon(7)+'</button>';
   const row=adding?'<button type="button" data-fav="star" aria-pressed="'+active+'">'+title+icon(10)+'</button>':
    editing?rank+title+move('up','위로',i===0)+move('down','아래로',i===chosen.length-1)+star:
    '<a '+attrs(item)+'>'+rank+title+icon(5)+'</a>';
   return '<div class="fav-row" data-item="'+id+'">'+row+'</div>';
  }).join('')||(adding?'<p>일치하는 메뉴가 없습니다.</p>':'');
 }
 function favoritesView(dialog,mode){
  dialog.dataset.favorites=mode;
  const box=dialog.querySelector('#staffFavorites'),search=box.querySelector('input');
  search.value='';
  box.querySelector('[role=status]').textContent='';
  renderFavorites(dialog);
  box.querySelector('.fav-list').scrollTop=0;
  if(dialog.open)(mode==='add'?search:dialog.querySelector('[data-fav=edit]:not([hidden]),[data-fav=add]')).focus();
 }
 function manageFavorite(dialog,button){
  const action=button.dataset.fav;
  if(action==='add'||action==='edit'){
   favoritesView(dialog,action==='edit'&&dialog.dataset.favorites!=='list'?'list':action);
   return;
  }
  const box=dialog.querySelector('#staffFavorites'),row=button.closest('.fav-row');
  const item=listed()[Number(row.dataset.item)],chosen=favorites(),i=chosen.indexOf(item);
  const status=box.querySelector('[role=status]');
  if(action==='star'){
   status.textContent=togglePin(item);
  }else{
   const next=i+(action==='up'?-1:1);
   if(i<0||!chosen[next])return;
   const a=pins.indexOf(pinId(item)),b=pins.indexOf(pinId(chosen[next]));
   [pins[a],pins[b]]=[pins[b],pins[a]];
   status.textContent=item[0]+' '+(next+1)+'번째로 이동'+savePins();
  }
  const moved=box.querySelector('[data-item="'+row.dataset.item+'"]');
  const focus=moved?.querySelector('[data-fav="'+action+'"]:enabled')||moved?.querySelector('button:enabled')||
   box.querySelectorAll('[data-fav=star]')[Math.min(i,chosen.length-2)]||dialog.querySelector('[data-fav=add]');
  focus.focus({preventScroll:true});
  focus.scrollIntoView({block:'nearest'});
 }
 function menu(fav=false){
  collapse();
  const dialog=document.getElementById('staffMenu');
  dialog.querySelector('#staffMenuTitle').textContent=fav?'즐겨찾기':'전체 메뉴';
  dialog.querySelector('.staff-title>button').setAttribute('aria-label',fav?'즐겨찾기 닫기':'전체 메뉴 닫기');
  dialog.querySelector('.fav-tools').hidden=!fav;
  dialog.querySelector('#staffFavorites').hidden=!fav;
  if(fav){
   favoritesView(dialog,(dialog.open&&dialog.dataset.favorites)||(favorites().length?'list':'add'));
  }else{
   delete dialog.dataset.favorites;
   directory(dialog);
  }
  if(!dialog.open){
   if(document.getElementById('opsApp')&&!history.state?.staffMenu)history.pushState({...history.state,staffMenu:fav?'favorites':true},'');
   dialog.showModal();
   const focus=fav?dialog.querySelector('#staffFavorites input:not([hidden]),.fav-list a'):dialog.querySelector('#calSearch');
   focus?.focus({preventScroll:true});
  }
 }
 function selectedGroup(){
  if(document.getElementById('opsApp')){
   if(page==='calendar'||page==='schedule')return 'home';
   if(page==='staff')return 'office';
   if(page==='sales')return teamSales(state)?'office':'home';
   return page==='content'?'manage':'home';
  }
  if(document.querySelector('main.ac-desk'))return 'classes';
  if(page==='members')return document.getElementById('layout')?.classList.contains('mr-school')?'classes':'members';
  if(location.pathname.endsWith('/talent-admin.html'))return 'office';
  return sections.find(g=>g[3].some(x=>x[2]?.split('/')[0]===page))?.[0]||'manage';
 }
 function current(key){
  page=key;
  const root=host();
  if(!root?.classList.contains('staff-bar'))return;
  const selected=selectedGroup();
  for(const el of root.querySelectorAll('nav [data-cal]')){
   if(el.dataset.cal===selected)el.setAttribute('aria-current','page');
   else el.removeAttribute('aria-current');
  }
  highlightShortcuts();
 }
 function cancelTimers(){clearTimeout(hoverTimer);clearTimeout(hideTimer);}
 function collapse(focus=false){
  cancelTimers();
  const root=host();
  if(!openKey||!root)return;
  const trigger=root.querySelector('nav [aria-expanded=true]');
  trigger?.setAttribute('aria-expanded','false');
  root.querySelector('#staffPanel').hidden=true;
  openKey='';byHover=false;
  if(focus)trigger?.focus({preventScroll:true});
 }
 function expand(key,hover=false){
  cancelTimers();
  const root=host(),section=sections.find(x=>x[0]===key);
  if(!section||root.querySelector('dialog').open)return;
  const panel=root.querySelector('#staffPanel');
  for(const b of root.querySelectorAll('nav [data-cal]'))b.setAttribute('aria-expanded',String(b.dataset.cal===key));
  const trigger=root.querySelector('nav [aria-expanded=true]');
  const rect=trigger.getBoundingClientRect();
  panel.style.setProperty('--trigger',rect.left+rect.width/2+'px');
  panel.setAttribute('aria-labelledby',trigger.id);
  openKey=key;byHover=hover;
  const list=panel.querySelector('.staff-links-grid');
  const groups=new Map();
  section[3].forEach((item,i)=>{
   const active=pins.includes(pinId(item));
   const group=subgroup(key,item);
   const label=group==='원더몬크'?item[0].replace('원더몬크 ','').replace(/^원더몬크$/,'전체 보기'):item[0];
   const link='<div class="staff-dest"><a '+attrs(item)+'>'+label+'</a><button type="button" data-pin="'+i+'" aria-label="'+item[0]+' 즐겨찾기" title="즐겨찾기" aria-pressed="'+active+'">'+icon(10)+'</button></div>';
   groups.set(group,(groups.get(group)||'')+link);
  });
  const names=[...groups.keys()];
  // 일정과 업무의 기본 동작은 바로 보이고 교육·보고만 접는다.
  const folded=names.length>1;
  const split=folded&&!groups.has('');
  const chosen=folded?(lastFold(key,names)||(split?names[0]:'')):'';
  list.classList.toggle('staff-split',split);
  list.innerHTML=names.map((name,i)=>folded&&name?foldRow('sub-'+key+'-'+i,name,groups.get(name),chosen===name):groups.get(name)).join('');
  if(split){
   // 열의 높이를 가장 긴 목록에 맞춰 모바일에서도 전환할 때 위치가 바뀌지 않게 한다.
   const rows=Array.from(list.children);
   rows.forEach((row,i)=>row.style.setProperty('--slot',i));
   list.style.setProperty('--groups',rows.length);
   list.style.setProperty('--items',Math.max(...rows.map(row=>row.querySelectorAll('a').length)));
  }
  for(const a of list.querySelectorAll('a'))if(activeLink(a))a.setAttribute('aria-current','page');
  panel.querySelector('[role=status]').textContent='';
  panel.hidden=false;list.scrollTop=0;
 }
 function bindAccordion(root){
  const nav=root.querySelector('nav'),panel=root.querySelector('#staffPanel');
  const desktop=matchMedia('(hover:hover) and (pointer:fine) and (min-width:731px)');
  nav.addEventListener('pointerover',e=>{
   const b=e.target.closest('[data-cal]');
   if(!b||!desktop.matches||e.pointerType!=='mouse'||b.contains(e.relatedTarget))return;
   cancelTimers();
   if(b.dataset.cal!==openKey)hoverTimer=setTimeout(()=>expand(b.dataset.cal,true),160);
  });
  nav.addEventListener('pointerout',e=>{
   const b=e.target.closest('[data-cal]');
   if(b&&!b.contains(e.relatedTarget))clearTimeout(hoverTimer);
  });
  for(const area of [nav,panel]){
   area.addEventListener('pointerenter',()=>clearTimeout(hideTimer));
   area.addEventListener('pointerleave',()=>{if(byHover)hideTimer=setTimeout(()=>collapse(),240);});
  }
  root.addEventListener('keydown',e=>{
   if(e.key==='Escape'&&openKey){e.preventDefault();collapse(true);return;}
   const group=e.target.closest('.staff-split [data-fold]');
   if(group&&['ArrowDown','ArrowUp','ArrowRight'].includes(e.key)){
    e.preventDefault();
    const options=Array.from(panel.querySelectorAll('[data-fold]'));
    const step=e.key==='ArrowRight'?0:e.key==='ArrowDown'?1:-1;
    const target=options[(options.indexOf(group)+step+options.length)%options.length];
    toggleFold(target);
    (step?target:document.getElementById(target.getAttribute('aria-controls')).querySelector('a'))?.focus();
    return;
   }
   if(e.key==='ArrowLeft'&&e.target.closest('.staff-split .staff-dest')){
    e.preventDefault();panel.querySelector('[data-fold][aria-expanded=true]')?.focus();return;
   }
   const b=e.target.closest('nav [data-cal]');
   if(b&&['ArrowDown','ArrowUp'].includes(e.key)){
    e.preventDefault();expand(b.dataset.cal);
    (panel.querySelector('.staff-split [data-fold][aria-expanded=true]')||panel.querySelector('[data-fold],a'))?.focus();
   }
  });
  root.addEventListener('focusout',e=>{
   if(e.relatedTarget&&!root.contains(e.relatedTarget))collapse();
  });
  document.addEventListener('pointerdown',e=>{if(!root.contains(e.target))collapse();});
  window.addEventListener('resize',()=>collapse());
  window.addEventListener('pagehide',()=>collapse());
  panel.addEventListener('click',e=>{
   const btn=e.target.closest('[data-pin]');
   if(!btn)return;
   const item=sections.find(s=>s[0]===openKey)[3][Number(btn.dataset.pin)];
   panel.querySelector('[role=status]').textContent=togglePin(item);
  });
 }
 function bar(d,key){
  state=d;
  if(!d.management)manager=null;
  let root=host();
  if(!root){root=document.createElement('header');root.id='staffNav';}
  if(!root.classList.contains('staff-bar')){
   root.className='staff-bar';
   root.innerHTML='<div class="staff-inner"><a class="staff-logo" href="index.html" aria-label="몬크 홈"><img src="images/MONC_Logo_Full_Package/assets/web/monc-logo-transparent-640.webp" alt="MONC"></a>'+
    '<nav aria-label="학원 운영"></nav>'+
    '<section id="staffPanel" hidden>'+
    '<div class="staff-links-grid"></div><div role="status"></div></section>'+
    '<div class="staff-actions"><div class="staff-hub"><button type="button" data-cal="favorites" title="즐겨찾기" aria-haspopup="dialog">'+icon(10)+'<span></span></button><span class="staff-quick"></span></div><button type="button" data-cal="all" aria-label="전체 메뉴 검색" aria-haspopup="dialog">'+icon(8)+'</button>'+
    '<button type="button" data-cal="bell" aria-label="업무 알림" hidden>알림</button><a class="staff-me" href="mypage.html"></a></div></div>'+
    '<dialog id="staffMenu" aria-labelledby="staffMenuTitle"><div class="staff-title"><h2 id="staffMenuTitle">전체 메뉴</h2><button type="button" autofocus aria-label="전체 메뉴 닫기">'+icon(6)+'</button>'+
    '<div class="fav-tools" hidden><b></b><button type="button" data-fav="add">추가</button><button type="button" data-fav="edit">편집</button></div></div>'+
    '<input type="search" id="calSearch" aria-label="메뉴 찾기" placeholder="메뉴 찾기"><div id="calResults"></div>'+
    '<div id="staffFavorites" hidden>'+
    '<p></p><input type="search" aria-label="즐겨찾기 메뉴 검색" placeholder="메뉴 검색"><div class="fav-list"></div><div role="status"></div></div>'+
    '<div class="staff-foot"><button type="button" data-tool="find" hidden>상세 검색</button><button type="button" data-tool="guide" hidden>사용법</button><button type="button" data-tool="logout">로그아웃</button></div></dialog>';
   const dialog=root.querySelector('dialog');
   dialog.querySelector('#staffFavorites input').oninput=()=>{
    renderFavorites(dialog);
    dialog.querySelector('.fav-list').scrollTop=0;
   };
   bindAccordion(root);
   window.MONC?.getSession?.().then(session=>{if(root.isConnected)owner(session?.user?.id);}).catch(()=>{});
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
     collapse();if(history.state?.staffMenu)menu(history.state.staffMenu==='favorites');else dialog.close();
    });
    dialog.addEventListener('cancel',e=>{e.preventDefault();dismiss();});
   }
   root.addEventListener('click',e=>{
    const target=e.target.closest('button,a');
    if(!target)return;
    if(target.hasAttribute('data-pin'))return;
    if(target.hasAttribute('data-fav')){manageFavorite(dialog,target);return;}
    if(target.hasAttribute('data-fold')){toggleFold(target);return;}
    if(target.closest('nav')){
     const group=target.dataset.cal;
     if(openKey!==group)expand(group);
     else if(byHover){byHover=false;cancelTimers();}
     else collapse();
     return;
    }
    collapse();
    if(target.dataset.cal==='favorites'){menu(true);return;}
    if(target.dataset.cal==='all'){menu();return;}
    if(target.dataset.cal==='bell'){
     const local=document.getElementById('opBell');
     if(local)local.click();else location.href='operations.html#inbox';
     return;
    }
    if(target.getAttribute('href')==='#calendar'&&!dialog.contains(target)&&page==='calendar'&&!e.ctrlKey&&!e.metaKey&&!e.shiftKey&&!e.altKey){
     e.preventDefault();document.querySelector('#calHome [data-cal=today]')?.click();return;
    }
    if(dialog.contains(target)){
     if(e.ctrlKey||e.metaKey||e.shiftKey||e.altKey||e.defaultPrevented)return;
     if(target.target==='_blank'){dismiss();return;}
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
  sections=destinations(d);
  const links=sections.map(([key,label,i])=>'<button type="button" aria-expanded="false" aria-controls="staffPanel" id="group-'+key+'" data-cal="'+key+'">'+icon(i)+'<span>'+label+'</span>'+icon(7)+'</button>').join('');
  if(root.dataset.key!==links){
   collapse();
   root.dataset.key=links;root.querySelector('nav').innerHTML=links;
  }
  shortcut();
  const me=root.querySelector('.staff-me');
  const who=identity||document.getElementById('opsIdentity')?.textContent||'내 정보';
  me.title=who+' 마이페이지';me.setAttribute('aria-label',me.title);
  me.innerHTML=icon(9)+'<span></span>';me.querySelector('span').textContent=who+' ›';
  root.querySelector('[data-cal=bell]').hidden=!d.work;
  if(openKey)expand(openKey,byHover);
  root.querySelectorAll('[data-tool=find],[data-tool=guide]').forEach(x=>x.hidden=!manager);
  current(key);
 }
 function admin(d,profile,links,find,guide,key){
  if(!d.allowed||!sharedBar(d))return;
  manager=d.management===true&&profile.role==='admin'?{links,find,guide}:null;
  owner(profile.id);
  identity=profile.name;
  const initial=document.getElementById('opsApp')?location.hash.slice(1)||(d.schedule?'calendar':'today'):
   document.querySelector('main.ac-desk')?(location.hash==='#intake'?'intake':'class'):key;
  bar(state||d,page||initial);
  // 먼저 연 전체 메뉴에도 뒤늦게 확인된 관리자 권한을 반영한다.
  const dialog=document.getElementById('staffMenu');
  if(dialog?.open)menu(!!dialog.dataset.favorites);
 }
 function clear(){
  collapse();sections=[];pinKey='';pins=[];foldPrefix='';folds.clear();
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
  const active=({content:'today',schedule:personal?'schedule':'today',report:'work',learn:'work',staff:'work',term:'class'})[key]||key;
  main.dataset.workspace=personal?'personal':'office';
  main.dataset.section=active;
  if(sharedBar(d)){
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
   [personal&&d.schedule,'schedule','주간표',ops+'schedule'],
   [hasIntake(d),'intake','상담·결제',school+'#intake'],
   [d.work,'work',personal?'내 업무':'직원 업무',ops+'work'],
   [d.work&&typeof d.management==='boolean'&&!teamSales(d),'sales','내 실적',ops+'sales'],
   [canClass,'class',personal?'내 수업':'반 관리',school+'#term'],
   [d.work&&teamSales(d),'sales','매출 관리',ops+'sales']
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
