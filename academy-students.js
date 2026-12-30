// 수업과 학생을 다시 고르지 않도록 현재 탭에서만 선택과 검색 조건을 유지한다.
window.MONC_STUDENTS=({api,box,esc,wrap,openWork,archive,assign})=>{
 const card=window.frameElement?.studentCard;
 let first=true;
 const ui={q:'',filter:'all',sort:'priority',waiting:false};
 const $=id=>box.querySelector('#'+id);
 const day=stamp=>new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Seoul'}).format(new Date(stamp));
 const md=d=>Number(d.slice(5,7))+'월 '+Number(d.slice(8,10))+'일';
 const iso=d=>d.replaceAll('-','.');
 const norm=s=>String(s||'').replace(/\s/g,'').toLowerCase();
 const button=(action,text,cl='')=>'<button type="button" class="'+cl+'" data-sc="'+action+'">'+text+'</button>';
 const choices=[['priority','피드백 우선'],['missing','미제출 많은 순'],['rate','제출률 낮은 순'],['expiry','만료 가까운 순'],['activity','최근 활동순'],['name','이름순']];
 const chevron='<svg width="16" height="16" viewBox="0 0 20 20" aria-hidden="true"><path d="m5 8 5 5 5-5" stroke="currentColor" stroke-width="1.8" fill="none"/></svg>';
 let data,rows,shown,expanded='',scroll=0,booksOnly=false;
 const byName=(a,b)=>a.name.localeCompare(b.name,'ko');
 const sorters={
  priority:(a,b)=>Number(!a.pending.length)-Number(!b.pending.length)||a.first.localeCompare(b.first)||b.missing-a.missing,
  missing:(a,b)=>b.missing-a.missing,rate:(a,b)=>(a.rate??101)-(b.rate??101),
  expiry:(a,b)=>a.end.localeCompare(b.end),activity:(a,b)=>b.last.localeCompare(a.last),name:byName
 };
 function summary(s){
  const cs=s.classes,all=k=>cs.reduce((v,c)=>v+c[k],0);
  const pending=cs.flatMap(c=>c.pending.map(t=>({...t,c}))).sort((a,b)=>a.at.localeCompare(b.at));
  const end=cs.map(c=>c.ends).sort()[0],days=Math.round((Date.parse(end)-Date.parse(data.today))/86400000);
  const total=all('total'),sent=all('sent');
  return {...s,first:pending[0]?.at||'',pending,missing:cs.reduce((v,c)=>v+c.missing.length,0),
   end,days,total,sent,rate:total?Math.round(sent/total*100):null,
   last:cs.map(c=>c.last||'').sort().pop(),key:cs[0].id,books:cs.filter(c=>c.book)};
 }
 const filters=[['all','전체',()=>true],['pending','피드백',s=>s.pending.length],['missing','미제출',s=>s.missing],['expiry','만료 임박',s=>s.days<=14]];
 function render(){
  rows=data.students.map(summary);
  if(!data.register)ui.waiting=false;
  const w=ui.waiting;
  booksOnly=!rows.some(s=>s.total||s.pending.length);
  if(booksOnly){
   if(['missing','pending'].includes(ui.filter))ui.filter='all';
   if(['missing','rate','priority'].includes(ui.sort))ui.sort='name';
  }
  const options=booksOnly?choices.filter(([k])=>['activity','expiry','name'].includes(k)):choices;
  box.innerHTML='<section class="sc'+(booksOnly?' books-only':'')+'" id="scRoot"><header><h2>재학생 통합 관리</h2>'+button('refresh','<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M20 11a8 8 0 1 0-2 6M20 4v7h-7"/></svg>새로고침','sc-refresh')+'</header>'+
   (data.register?'<nav aria-label="학생 구분">'+button('active','수강생 <b>'+rows.length+'</b>',!w?'on':'')+button('waiting','반 미배정 <b>'+data.unplaced.length+'</b>',w?'on':'')+'</nav>':'')+
   '<div class="sc-controls"><label><svg viewBox="0 0 24 24" width="18" height="18" stroke="currentColor" fill="none" stroke-width="2" aria-hidden="true"><circle cx="10" cy="10" r="7"/><path d="m15 15 6 6"/></svg><input id="scQuery" aria-label="학생 찾기" type="search" autocomplete="off" value="'+esc(ui.q)+'" placeholder="'+(w?'이름 또는 끝번호':'이름, 반'+(data.register?', 끝번호':''))+'"></label>'+
   (w?'':'<select id="scSort" aria-label="학생 정렬">'+options.map(([v,l])=>'<option value="'+v+'" '+(ui.sort===v?'selected':'')+'>'+l+'</option>').join('')+'</select>')+'</div>'+
   (w?'<p class="sc-note">현재 수강 중이거나 개강 예정인 반이 없는 재학생입니다.</p>':'<div id="scFilters"></div>')+
   '<div id="scResults"></div></section>';
  $('scQuery').oninput=e=>{ui.q=e.target.value;draw()};
  if(!w)$('scSort').onchange=e=>{ui.sort=e.target.value;draw()};
  $('scRoot').onclick=wrap(click);
  draw();
  if(scroll){window.scrollTo({top:scroll,behavior:'instant'});scroll=0;}
 }
 const matches=s=>!ui.q.trim()||[s.name,s.tail,...(s.classes||[]).map(c=>c.title)].some(v=>norm(v).includes(norm(ui.q)));
 function draw(){
  const w=ui.waiting;
  const pool=(w?data.unplaced:rows).filter(matches);
  if(!w){
   $('scFilters').innerHTML=filters.filter(([k])=>!booksOnly||k==='all'||k==='expiry').map(([key,label,test])=>'<button type="button" data-sc="filter" data-key="'+key+'" aria-pressed="'+(ui.filter===key)+'">'+label+' <b>'+pool.filter(test).length+'</b></button>').join('');
   shown=pool.filter(filters.find(f=>f[0]===ui.filter)[2]).sort((a,b)=>sorters[ui.sort](a,b)||byName(a,b));
  }else shown=pool.sort(byName);
  const other=data.register&&ui.q.trim()&&(w?rows:data.unplaced).filter(matches).length;
  const cross=other?'<button type="button" class="sc-cross" data-sc="'+(w?'active':'waiting')+'" data-keep="1">'+(w?'수강생':'반 미배정')+'에서 '+other+'명 보기 ›</button>':'';
  const head='<div class="sc-grid sc-labels"><span>학생 / 반</span><span>제출률</span><span>피드백 대기</span><span>'+(booksOnly?'로그북 작성일':'최근 활동')+'</span><span>수강 만료</span><span>바로가기</span></div>';
  const hint=ui.filter==='expiry'?'오늘부터 14일 이내에 끝나는 수강 기록입니다.':booksOnly?'학생 이름을 누르면 수강 기간과 아카이브를 확인할 수 있습니다.':'제출률은 마감된 과제 기준이며 지각 제출을 포함합니다. 최근 활동은 과제 제출 또는 로그북 작성일입니다.';
  $('scResults').innerHTML=cross+(!shown.length?'<div class="sc-empty">'+(ui.q?'검색 결과가 없습니다.':w?'미배정 학생이 없습니다.':ui.filter==='all'?'표시할 수강생이 없습니다.':'해당하는 학생이 없습니다.')+((ui.q||!w&&ui.filter!=='all')?button('reset','전체 보기'):'')+'</div>':
   w?shown.map((s,i)=>'<article class="sc-free" data-i="'+i+'"><div><strong>'+esc(s.name)+'</strong> <small>끝번호 '+esc(s.tail)+'</small><small>재학생 자격 '+iso(s.until)+'까지</small></div>'+button('assign','반 배정','sc-soft')+'<div class="sc-pick" hidden></div></article>').join(''):
   head+shown.map(row).join('')+'<p class="sc-note">'+hint+'</p>');
 }
 function row(s,i){
  const c=s.classes[0],open=expanded===s.key,n=s.pending.length;
  const main=n?button('work','피드백 쓰기','sc-solid'):s.books.length===1?button('book','로그북','sc-soft'):button('more',open?'접기':'상세 보기','sc-soft');
  const rate=s.total?'<strong>'+s.rate+'%</strong> <small>'+s.sent+'/'+s.total+'</small>':'<small>집계 전</small>';
  const extra=s.classes.length>1?' 외 '+(s.classes.length-1)+'개':'';
  return '<article data-i="'+i+'" class="sc-line'+(open?' expanded':'')+'"><div class="sc-grid">'+
   '<button class="sc-name" type="button" data-sc="more" aria-expanded="'+open+'"><span><strong>'+esc(s.name)+'</strong> '+(s.tail&&rows.some(r=>r!==s&&r.name===s.name)?'<small>끝번호 '+esc(s.tail)+'</small>':'')+chevron+'</span><small>'+esc(c.title)+extra+'</small></button>'+
   '<div class="sc-rate"><span>제출률 </span>'+rate+(s.missing?'<em>미제출 '+s.missing+'</em>':'')+'</div>'+
   '<div class="sc-count">'+(n?'<b>피드백 '+n+'건</b>':'<small>없음</small>')+'</div>'+
   '<div class="sc-last"><span>최근 작성 </span>'+(s.last?md(day(s.last)):booksOnly?'기록 없음':'–')+'</div>'+
   '<div class="sc-end'+(s.days<=14?' soon':'')+'"><span>만료 </span>'+md(s.end)+(s.days<=14?' <b>'+(s.days?'D-'+s.days:'오늘')+'</b>':'')+'</div>'+
   '<div class="sc-main">'+main+'</div></div>'+
   (open?'<div class="sc-detail">'+s.classes.map(course).join('')+'</div>':'')+'</article>';
 }
 function course(c,i){
  return '<section data-course="'+i+'"><strong>'+esc(c.title)+'</strong><small>'+iso(c.starts)+' – '+iso(c.ends)+'</small>'+
   '<div class="sc-actions">'+(c.book?button('book','승준로그북'):'')+(c.archive?button('archive','승준 아카이브'):'')+'</div>'+
   (c.total?'<p>제출 '+c.sent+' / '+c.total+'건 · 지각 '+c.late+'건 · 미제출 '+c.missing.length+'건</p>':'')+
   c.pending.map((t,k)=>'<button type="button" class="sc-task" data-sc="work" data-task-idx="'+k+'"><span>'+md(day(t.at))+' · '+esc(t.title)+'</span><b>피드백 ›</b></button>').join('')+
   (c.missing.length?'<details><summary>미제출 과제 '+c.missing.length+'건</summary>'+c.missing.map(t=>'<p>'+md(day(t.due))+' · '+esc(t.title)+'</p>').join('')+'</details>':'')+'</section>';
 }
 async function click(e){
  const b=e.target.closest('[data-sc]');if(!b)return;
  const a=b.dataset.sc,el=b.closest('article'),s=el&&shown[+el.dataset.i];
  if(a==='refresh'){await load();return;}
  if(a==='active'||a==='waiting'){ui.waiting=a==='waiting';if(!b.dataset.keep)ui.q='';ui.filter='all';render();return;}
  if(a==='filter'){ui.filter=b.dataset.key;draw();return;}
  if(a==='reset'){ui.filter='all';ui.q='';render();return;}
  if(a==='more'){expanded=expanded===s.key?'':s.key;draw();$('scResults').querySelector('[data-i="'+el.dataset.i+'"] .sc-name').focus({preventScroll:true});return;}
  if(a==='assign'){
   const p=el.querySelector('.sc-pick');
   if(!p.hidden){p.hidden=true;return;}
   const board=await api('term_board',{filter:'open'});
   if(!el.isConnected)return;
   const terms=board.terms.filter(t=>t.track==='regular'&&t.lessons.at(-1)?.day>=data.today);
   p.hidden=false;
   p.innerHTML=terms.length?'<select aria-label="배정할 정규반"><option value="">정규반 선택</option>'+terms.map((t,i)=>'<option value="'+i+'">'+esc(t.title)+' · '+md(t.starts)+' 개강</option>').join('')+'</select>':'배정 가능한 정규반이 없습니다.';
   if(terms.length)p.querySelector('select').onchange=wrap(async ev=>{
    const v=ev.target.value;if(!v)return;
    ev.target.value='';scroll=window.scrollY;await assign(terms[+v],s.member);
   });
   return;
  }
  const c=s.classes[b.closest('[data-course]')?.dataset.course];
  if(a==='book'){await window.MONC_BOOK({api,esc,students:[{id:(c||s.books[0]).id}],enrollment:(c||s.books[0]).id});return;}
  scroll=window.scrollY;
  if(a==='archive')await archive(c,s.name);
  if(a==='work'){
   const t=c?c.pending[+b.dataset.taskIdx]:s.pending[0];
   await openWork(t.task,(c||t.c).id);
  }
 }
 async function load(){
  try{
   data=await api('student_center');
   if(!card){render();return}
   data.students=data.students.filter(s=>s.member===card.member);
   data.unplaced=[...data.unplaced,...(data.reassignable||[])].filter(s=>s.member===card.member);
   ui.waiting=!data.students.length&&!!data.unplaced.length;
   expanded=data.students[0]?.classes[0]?.id||'';
   if(!expanded&&!ui.waiting){box.innerHTML='<p class="sc-empty">배정 상태가 변경되었거나 열람 권한이 없습니다. 학생카드로 돌아가 다시 확인하세요.</p>';return}
   render();
   if(!first)return;
   first=false;
   const s=shown[0],c=s?.classes?.find(c=>c.id===card.enrollment);
   if(ui.waiting&&card.action==='assign'){await click({target:box.querySelector('[data-sc=assign]')});return}
   if(!c)return;
   if(card.action==='book'&&c.book)await window.MONC_BOOK({api,esc,students:[{id:c.id}],enrollment:c.id});
   if(card.action==='archive'&&c.archive)await archive(c,s.name);
   if(card.action==='work'&&c.pending.some(t=>t.task===card.task))await openWork(card.task,c.id);
  }
  catch(e){box.innerHTML='<p class="sc-empty">학생 목록을 열 수 없습니다. 담당 수업과 연결 상태를 확인해 주세요.</p>'+button('refresh','다시 시도');box.querySelector('[data-sc]').onclick=wrap(load);throw e;}
 }
 return {load};
};
