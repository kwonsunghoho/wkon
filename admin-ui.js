/* 운영 홈과 관리자 내비게이션. 모든 탭 이동은 편집 이탈 확인을 거친다. */
(() => {
'use strict';
const icons={
plane:'M10 8 3 12v2l7-2v5l-2 2v2l4-1 4 1v-2l-2-2v-5l7 2v-2l-7-4V4a2 2 0 0 0-4 0z',
folder:'M3 6q0-2 2-2h5l2 3h8q1 0 1 2v10q0 1-1 1H4q-1 0-1-1z M3 10h18',
screen:'M3 4h18v13H3z M12 17v4M8 21h8M10 8l4 2.5-4 2.5z',
layout:'M3 4h18v16H3z M3 9h18M9 9v11',
approve:'M14 8a4 4 0 1 1-8 0 4 4 0 1 1 8 0M3 20q0-6 7-6l2 .3M15 17l2 2 5-6',


home:'M3 10 12 3l9 7v10H15v-6H9v6H3z',
inbox:'M3 14 6 4h12l3 10v6H3z M3 14h5l1 3h6l1-3h5',
file:'M6 4h12a2 2 0 0 1 2 2v15H4V6a2 2 0 0 1 2-2 M9 2h6v4H9zM8 11h8M8 15h5',
users:'M15 8a4 4 0 1 1-8 0 4 4 0 0 1 8 0M3 21v-1a6 5 0 0 1 6-5h4a6 5 0 0 1 6 5v1 M18 5q5 3 0 6M20 15q3 2 2 5',
chat:'M3 6q0-2 2-2h14q2 0 2 2v10q0 2-2 2h-9l-6 4v-4q-1 0-1-2z M7 9h10M7 13h6',
book:'M3 4h4q5 0 5 3 0-3 5-3h4v15h-4q-4 0-5 2-1-2-5-2H3zM12 7v14',
grid:'M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z',
cal:'M3 6q0-1 1-1h16q1 0 1 1v15H3z M3 10h18M8 3v4M16 3v4',
more:'M3 6h18M3 12h18M3 18h18M7 4v4M17 10v4M9 16v4',
search:'M18 10.5a7.5 7.5 0 1 0-15 0 7.5 7.5 0 1 0 15 0M16 16l5 5',x:'M5 5l14 14M5 19 19 5',next:'M9 5l7 7-7 7',
wallet:'M4 6l13-3v4M5 7h16v13H5q-2 0-2-2V8q0-2 2-2M21 12h-6v4h6',
bell:'M5 11a7 7 0 0 1 14 0v3l2 4H3l2-4zM10 21h4M12 2v2',
video:'M3 5h13v14H3zM16 10l5-3v10l-5-3z',
upload:'M3 16v5h18v-5M12 16V3M6 9l6-6 6 6',

};
const el=s=>document.querySelector(s),icon=k=>'<svg aria-hidden="true" viewBox="0 0 24 24"><path d="'+icons[k]+'"/></svg>';


const desk = document.currentScript.dataset.adminSection;
const groups = [
 ['운영 홈','home',[['today','운영 홈']]],
 ['원더몬크','plane',[['wonder','원더몬크']]],
 ['커뮤니티','chat',[['community','커뮤니티 관리']]],
 ['자료실','folder',[['labfiles','연구실 자료']]],
 ['신청·결제','inbox',[['apps','신청자 현황','결제 환불 입금 확인'],['waitlist','오픈 알림'],['creditpay','크레딧 충전']]],
 ['회원 관리','users',[['members','회원 목록'],['credits','회원별 크레딧','지급 회수 잔액 원장']]],
 ['수업·과제','book',[['academy-desk.html','수업·과제 피드백']]],
 ['교육 과정','screen',[['rounds','챌린지'],['onlinecourses','온라인 강의'],['lectures','특강'],['questions','소재 문제']]],
 ['홈 편집','layout',[['homebanners','메인 배너 관리'],['homevideos','홈 유튜브'],['reviews','수강 후기 관리']]],
 ['학원 운영','cal',[['ops','학원 운영']]],
 ['설정','more',[['creditsettings','크레딧 설정','무료 제공량 단가 상품'],['terms','첨삭 표현 사전','감점 사전']]]
];
const lessons = [
 ['wonder-desk.html?tab=class-training','출석 체크','반별 수업과 출석'],
 ['wonder-desk.html?tab=students','교육·환급','학생별 진행 상황']
];
const wonderSections = [
 ['recruit','모집·등록','approve',[
  ['wonder-desk.html?tab=roster','모집·선발','지원자 목록, 영상 심사와 선발 결과'],
  ['wonder-desk.html?tab=registration','등록·반 배정','기수별 등록과 반 편성']
 ]],
 ['lessons','수업·학생 관리','book',lessons],
 ['mission','미션','cal',[
  ['wonder-desk.html?tab=week-plan','미션 관리','주차별 편성·반 복사·마감 수정'],
  ['wonder-desk.html?tab=missions','미션 현황','제출과 피드백 확인']
 ]],
 ['material','소재','folder',[
  ['sojae.html?category=wonder&view=questions','소재 문제 관리','원더몬크 전용 문항'],
  ['sojae.html?category=wonder&view=staff','소재 피드백','학생별 소재 확인']
 ]]
];
const ops = [['operations.html','학원 일정·업무','직원 일정과 업무 관리'],['talent-admin.html','인재 채용','채용 지원서 확인']];
const extra = [['members/students','재학생 승인','회원 관리'],['community/studies','스터디·활동','커뮤니티'],['community/history','처리 이력','커뮤니티'],
 ['labfiles/form','자료 등록','자료실'],['labfiles/log','열람 기록','자료실'],['rounds/upload','영상 업로드','챌린지']];
const arr='<span class="arr">'+icon('next')+'</span>';
const brand='<a class="brand" href="index.html" aria-label="몬크 홈으로"><img src="images/MONC_Logo_Full_Package/assets/web/monc-logo-transparent-640.webp" alt="MONC" width="88" height="29"><span>관리자</span></a>';
const go=(to,body,cls='')=>{
 const [tab,focus]=to.split('/');
 const attrs=tab.includes('.html')?'href="'+to+'"':'href="'+(desk?'admin.html':'')+'?tab='+tab+(focus?'&amp;focus='+(focus==='upload'?'challenge-upload':focus):'')+'" data-route="'+to+'"';
 return '<a class="'+cls+'" '+attrs+'>'+body+'</a>';
};
const head=(name,right='')=>'<div class="head"><h1>'+name+'</h1>'+right+'</div>';
const sub=name=>'<div class="subhead"><h2>'+name+'</h2></div>';
const nav=(a,b,short=false)=>groups.slice(a,b).map(([name,key,items])=>go(items[0][0],icon(key)+(short&&key==='home'?'홈':name))).join('');
const searchBtn='<button data-find aria-label="메뉴 찾기">'+icon('search')+'</button>';
let popup;
const menuHTML='<aside>'+brand+'<button data-find class="searchbtn">'+icon('search')+'메뉴 찾기<kbd>/</kbd></button><nav aria-label="관리자 메뉴">'+nav(0,4)+'<div class="hr"></div>'+nav(4,9)+'<div class="hr"></div>'+nav(9,11)+'</nav><div class="end"><small id="snWho"></small><button id="logoutBtn">로그아웃</button></div></aside><header class="phone">'+brand+searchBtn+'</header><nav class="dock" aria-label="주요 업무">'+nav(0,4,true)+go('menu',icon('grid')+'전체')+'</nav>';
// 전용 업무 페이지에서 강사와 직원의 기존 권한은 그대로 둔다.
if(desk){
 mountDesk().catch(()=>{}); // 프로필 확인 실패 시에는 본래 업무 화면만 유지한다.
 return;
}
popup=el('#opsSearch');
el('#tabs').innerHTML=menuHTML;
const tiles=(name,a,b)=>sub(name)+'<div class="tiles">'+nav(a,b)+'</div>';
el('#all').innerHTML=head('전체 메뉴')+tiles('주요 업무',0,4)+tiles('회원·수업·콘텐츠',4,9)+tiles('운영 관리',9,11)+'<button id="opsLogout">로그아웃</button>';
const entryLinks=items=>items.map(([url,title,note])=>go(url,'<span><b>'+title+'</b><small>'+note+'</small></span>'+arr,'entry')).join('');
const hub=(name,items)=>head(name)+entryLinks(items);
const wonderRoot=el('#opsWonder');
const lastSection='monc_admin_wonder_section';
let expanded='lessons';
try{expanded=sessionStorage.getItem(lastSection)??expanded}catch{}
wonderRoot.innerHTML=head('원더몬크')+wonderSections.map(([id,title,key,items])=>
 '<details class="wonder-group" name="wonder-menu" data-group="'+id+'"'+(expanded===id?' open':'')+'>'+
 '<summary><span class="group-icon">'+icon(key)+'</span>'+title+'<span class="item-count">'+items.length+'</span>'+arr+'</summary>'+
 '<div class="group-list">'+entryLinks(items)+'</div></details>'
).join('');
wonderRoot.addEventListener('toggle',e=>{
 if(!e.target.matches('details.wonder-group'))return;
 const selected=wonderRoot.querySelector('details[open]')?.dataset.group||'';
 try{sessionStorage.setItem(lastSection,selected)}catch{}
},true);
el('#opsWork').innerHTML=hub('학원 운영',ops);

// 탭 버튼은 초기화 전에 한 번만 생성한다. 보조 경로와 기존 주소도 같은 권한과 이동 규칙을 쓴다.
const tabButton=([id,label])=>'<button type="button" class="tabbtn'+(id==='today'?' active':'')+'" data-tab="'+id+'">'+label+'</button>';
el('#opsSections').innerHTML=groups.map(([name,,items])=>items[0][0].includes('.html')?'':'<div hidden data-section="'+items[0][0]+'"><h1>'+name+'</h1><nav class="tabs" aria-label="'+name+' 세부 메뉴">'+items.map(tabButton).join('')+'</nav></div>').join('')+
 '<div hidden>'+[['menu','전체'],['feedback','판정 피드백'],['approgram','일문일답'],['reccal','채용 캘린더']].map(tabButton).join('')+'</div>';
const quick=[['wonder-desk.html?tab=roster','plane','모집·선발'],['community/studies','chat','스터디 관리'],['labfiles/form','upload','자료 등록'],['rounds/upload','video','영상 업로드']];
el('#opsHome').innerHTML=head('운영 홈','<small><time>'+icon('cal')+'<span id="opsDate"></span></time></small>')+
 '<div class="pair"><section>'+sub('확인할 일<i hidden></i>')+'<div id="opsTasks" aria-live="polite">불러오는 중…</div></section><section>'+sub('빠른 작업')+
 '<div class="quick">'+quick.map(([id,k,name])=>go(id,'<i>'+icon(k)+'</i><b>'+name+'</b>')).join('')+'</div></section></div><section id="trend">운영 현황을 불러오는 중…</section><p id="opsStamp" class="foot"></p>';
function sync(){
 const current=el('#opsSections .active');
 const section=current.closest('[data-section]');
 const key=section?.dataset.section || current.dataset.tab;
 document.querySelectorAll('#opsSections [data-section]').forEach(s=>{
   s.hidden=s!==section || (s.querySelectorAll('button').length===1 && key!=='labfiles');
   s.querySelector('nav').hidden=s.querySelectorAll('button').length===1;
 });
 selectMenu(el('#tabs'),key);
}
function selectMenu(root,key){
 root.querySelectorAll('nav a').forEach(a=>{
  const selected=a.closest('.dock')&&!groups.slice(0,4).some(g=>g[2][0][0]===key)?'menu':key;
  if((a.dataset.route||a.getAttribute('href'))===selected)a.setAttribute('aria-current','page');else a.removeAttribute('aria-current');
 });
}
function tasks(rows,failed){
 el('#opsDate').textContent=new Date().toLocaleDateString('ko-KR',{timeZone:'Asia/Seoul',month:'long',day:'numeric',weekday:'long'});
 el('#opsHome .subhead i').hidden=!rows.length;
 const list=el('#opsTasks');
 list.innerHTML=rows.map(([id,key,name,hint,n,u])=>go(id,'<i>'+icon(key)+'</i><span><b>'+name+'</b><small>'+hint+'</small></span><strong><em>'+n+'</em>'+u+'</strong>'+arr,'todo')).join('');
 if(failed.length){
  const p=document.createElement('p');
  p.textContent=failed.join(' · ')+' 조회에 실패했습니다.';
  list.append(p);
  const retry=document.createElement('button');
  retry.textContent='다시 불러오기';
  retry.onclick=()=>location.reload();
  list.append(retry);
 }else if(!rows.length)list.textContent='지금 확인할 일이 없습니다.';
}
const metrics=[['materials','자료 이용','건','일반 회원 열람·다운로드','labfiles/log','자료실'],['applications','원더몬크 지원','건','원더몬크 지원서 제출','wonder-desk.html?tab=roster','모집·선발'],['moderation','커뮤니티 관리','건','커뮤니티 운영 조치','community/history','처리 이력'],['signups','신규 가입','명','전체 신규 가입','members','회원 목록']];
let period=30,active=0,dates=[],series=[],loading=false;
const points=i=>series.slice(-period).map(r=>Number(r[metrics[i][0]]));
async function refresh(){
 if(loading)return;
 loading=true;
 try{
  const {data,error}=await MONC.sb.rpc('admin_activity_series');
  if(error||data?.length!==90||data.some(r=>!/^\d{4}-\d{2}-\d{2}$/.test(r.day)||metrics.some(([k])=>!Number.isSafeInteger(Number(r[k])))))throw Error();
  series=data;
  dates=data.map(r=>r.day.slice(5).replace('-','.'));
  trends();
  el('#opsStamp').textContent=new Date().toLocaleString('ko-KR',{timeZone:'Asia/Seoul',dateStyle:'medium',timeStyle:'short'})+' 기준 · 한국 시간';
 }catch{
  el('#opsStamp').textContent='';
  el('#trend').innerHTML=sub('운영 현황')+'<p role="alert">집계를 불러오지 못했습니다.</p><button>다시 불러오기</button>';
  el('#trend button').onclick=refresh;
 }finally{loading=false}
}
function trends(){
 const panel=el('#trend');if(!panel)return;
 let [k,label,unit,name,r,link]=metrics[active];
 panel.innerHTML='<div class="subhead"><h2>운영 현황</h2><div class="period" role="group" aria-label="집계 기간">'+[7,30,90].map(n=>'<button data-period="'+n+'" class="'+(n===period?'on':'')+'" aria-pressed="'+(n===period)+'">'+n+'일</button>').join('')+'</div></div><div class="chartbox"><div class="sumbox">'+metrics.map(([id,n,u],i)=>'<button data-metric="'+i+'" aria-pressed="'+(active===i)+'" class="num '+(active===i?'on':'')+'">'+n+'<strong>'+points(i).reduce((a,b)=>a+b,0)+'<small>'+u+'</small></strong></button>').join('')+'</div><div class="legend"><span><i></i>'+name+'</span>'+go(r,link+arr)+'</div><div class="plot" tabindex="0" role="group" aria-label="'+name+' 일별 집계, 좌우 방향키로 날짜 이동"></div></div>';
 draw();
}
function draw(){
 const box=el('#trend .plot');if(!box?.clientWidth)return;
 const w=box.clientWidth,h=box.clientHeight,l=27,r=w-16,t=9,b=h-27,days=dates.slice(-period),v=points(active),n=v.length,unit=metrics[active][2];
 let max=Math.max(1,...v),step=max<=6?Math.ceil(max/3):max<=12?4:max<=30?10:Math.ceil(max/15)*5;
 const x=i=>l+i*(r-l)/(n-1),y=value=>b-(b-t)*value/(step*3);
 let svg='<svg viewBox="0 0 '+w+' '+h+'" aria-hidden="true"><defs><linearGradient id="adminGradient" x1="0" y1="0" x2="0" y2="1"><stop stop-color="#497ed6" stop-opacity=".2"/><stop offset="1" stop-color="#497ed6" stop-opacity=".01"/></linearGradient></defs>';
 for(let i=0;i<=3;i++)svg+='<path d="M'+l+' '+y(step*i)+'H'+r+'" stroke="#e5eaf1" stroke-width="1"/><text x="0" y="'+(y(i*step)+4)+'">'+step*i+'</text>';
 const count=w<400?4:7;
 for(let j=0;j<count;j++){let i=Math.round(j*(n-1)/(count-1));svg+='<text x="'+x(i)+'" y="'+(h-5)+'" text-anchor="middle">'+days[i]+'</text>'}
 let line='M'+v.map((value,i)=>x(i)+' '+y(value)).join('L');
 svg+='<path d="'+line+'L'+r+' '+b+'H'+l+'Z" fill="url(#adminGradient)"/><path d="'+line+'" stroke="#316ac1" stroke-width="2.3"/><circle cx="'+r+'" cy="'+y(v.at(-1))+'" r="4.2" fill="#316ac1" stroke="white" stroke-width="2"/><g id="picker" visibility="hidden"><path d="M0 '+t+'V'+b+'" stroke="#7494be" stroke-width="1" stroke-dasharray="4 4"/><circle r="4.5" fill="#1b4e98" stroke="#fff" stroke-width="2"/></g></svg><output aria-live="polite"></output>';
 box.innerHTML=svg;
 const note=box.querySelector('output'),pick=box.querySelector('g');let cursor=n-1;
 const focus=i=>{cursor=Math.max(0,Math.min(n-1,i));pick.setAttribute('visibility','visible');pick.setAttribute('transform','translate('+x(cursor)+',0)');pick.querySelector('circle').setAttribute('cy',y(v[cursor]));note.className='show';note.textContent=days[cursor]+' · '+v[cursor]+unit;note.style.left=Math.min(w-note.offsetWidth,Math.max(0,x(cursor)-note.offsetWidth/2))+'px'};
 box.onpointerdown=box.onpointermove=e=>focus(Math.round((e.clientX-box.getBoundingClientRect().left-l)*(n-1)/(r-l)));
 box.onpointerleave=box.onblur=()=>{pick.setAttribute('visibility','hidden');note.className=''};
 box.onkeydown=e=>{if(e.key==='ArrowRight'||e.key==='ArrowLeft'){e.preventDefault();focus(cursor+(e.key==='ArrowRight'?1:-1))}};
}


// 오너는 반별 권한을 관리하고, 담당 선생님은 학생 명단에서 공동 편집을 시작한다.
function bindWonderLog(profile){
 if(profile?.role!=='admin')return;
 let seq=0;
 function display(entry){
  const pos=lessons.findIndex(([,label])=>label==='원더로그 관리');
  if((pos<0&&!entry)||(pos>=0&&lessons[pos][0]===entry?.[0]))return;
  if(pos>=0)lessons.splice(pos,1);
  if(entry)lessons.unshift(entry);
  if(!desk){
   const box=wonderRoot.querySelector('[data-group="lessons"]');
   box.querySelector('.item-count').textContent=lessons.length;
   box.querySelector('.group-list').innerHTML=entryLinks(lessons);
  }
  if(popup?.open)search(popup.querySelector('input').value);
 }
 async function check(){
  const token=++seq;
  if(profile.is_owner===true){
   display(['wonder-log.html?manage=1','원더로그 관리','반별 선생님 권한 부여·회수']);
   return;
  }
  try{
   const {data,error}=await MONC.sb.rpc('wonder_log',{act:'teacher_home',p:{}});
   if(token===seq)display(!error&&data===true?['wonder-log.html','원더로그 관리','담당 학생 기록 확인·공동 편집']:null);
  }catch{if(token===seq)display(null)}
 }
 function refreshLog(){if(!document.hidden)check()}
 function stop(){
  ++seq;
  display(null);
  document.removeEventListener('visibilitychange',refreshLog);
  window.removeEventListener('pageshow',resume);
 }
 function resume(e){if(e.persisted)refreshLog()}
 MONC.sb.auth.onAuthStateChange((event,session)=>{
  if(event==='SIGNED_OUT'||(session&&session.user.id!==profile.id))stop();
 });
 document.addEventListener('visibilitychange',refreshLog);
 window.addEventListener('pageshow',resume);
 check();
}
function search(input){
 const norm=s=>s.toLowerCase().replace(/[\s·]/g,'');
 const entries=groups.flatMap(([name,,items])=>items.map(([r,label,keywords])=>[r,label,name,keywords||'']));
 const results=[...entries,...extra,...wonderSections.flatMap(([,section,,items])=>items.map(([r,label,words])=>[r,label,'원더몬크 · '+section,words])),...ops].filter(([,name,h,k])=>norm(name+h+(k||'')).includes(norm(input)));
 el('#opsSearch .results').innerHTML=results.map(([r,label,name])=>go(r,'<span>'+label+(name===label?'':'<br><small>'+name+'</small>')+'</span>'+arr)).join('')||'<p>검색한 메뉴가 없습니다.</p>';
}
function openSearch(){
 popup.innerHTML='<div class="titlebtn"><h2 id="opsSearchTitle">메뉴 찾기</h2><button class="close" aria-label="닫기">'+icon('x')+'</button></div><label class="finder">'+icon('search')+'<input type="search" aria-label="메뉴 검색" placeholder="크레딧, 배너, 오픈 알림 등"></label><div class="results"></div>';
 popup.querySelector('.close').onclick=()=>popup.close();
 popup.showModal();
 const input=popup.querySelector('input');
 input.oninput=()=>search(input.value);
 search('');input.focus();
}
async function mountDesk(){
 const profile=await window.MONC.getMyProfile();
 if(profile?.role!=='admin')return;
 const css=document.createElement('link');
 css.rel='stylesheet';
 css.href='admin-ui.css?v=20261217-depth';
 await new Promise((resolve,reject)=>{css.onload=resolve;css.onerror=reject;document.head.append(css)});
 const root=document.createElement('div');
 root.className='ops';
 root.id='deskNav';
 root.innerHTML=menuHTML+'<dialog class="pop" id="opsSearch" aria-labelledby="opsSearchTitle"></dialog>';
 popup=root.querySelector('dialog');
 root.querySelector('#snWho').textContent=profile.name||profile.email||'관리자';
 root.querySelector('#logoutBtn').onclick=()=>MONC.signOut();
 selectMenu(root,desk);
 document.body.prepend(root);
 document.body.classList.add('admin-desk');
 bindSearch(root);
 bindWonderLog(profile);
 MONC.sb.auth.onAuthStateChange((event,session)=>{
  if(event==='SIGNED_OUT'||(session&&session.user.id!==profile.id)){
   popup.close();
   root.remove();
   document.body.classList.remove('admin-desk');
   css.remove();
  }
 });
}
function init(profile){
 sync();
 bindWonderLog(profile);
 bindSearch(el('#tabs'));
 el('#opsLogout').onclick=()=>el('#logoutBtn').click();
 document.addEventListener('click',e=>{
  const b=e.target.closest('.ops [data-route],#trend [data-period],#trend [data-metric]');
  if(!b||e.defaultPrevented)return;
  if(b.dataset.route){
   if(e.button!==0||e.ctrlKey||e.metaKey||e.shiftKey||e.altKey)return;
   e.preventDefault();
   if(popup.open)popup.close();
   const [id,focus]=b.dataset.route.split('/');
   const target=el('#opsSections [data-tab="'+id+'"]');
   if(!target)return;
   target.dataset.focus=focus||'';
   target.click();
   delete target.dataset.focus;
   return;
  }
  if(b.dataset.period)period=Number(b.dataset.period);else active=Number(b.dataset.metric);
  trends();el(b.dataset.period?'#trend [data-period].on':'#trend [data-metric].on').focus({preventScroll:true});
 });
 if(window.ResizeObserver)new ResizeObserver(draw).observe(el('#trend'));
 else window.addEventListener('resize',draw);
 refresh();
}
function bindSearch(root){
 root.querySelectorAll('[data-find]').forEach(b=>b.addEventListener('click',openSearch));
 popup.addEventListener('keydown',e=>{
  if(e.key==='Escape'){e.preventDefault();popup.close()}
 });
 popup.addEventListener('click',e=>{
  if(e.target!==popup)return;
  const r=popup.getBoundingClientRect();
  if(e.clientX<r.x||e.clientX>r.right||e.clientY<r.y||e.clientY>r.bottom)popup.close();
 });
 document.addEventListener('keydown',e=>{
  if(e.key==='/'&&!e.ctrlKey&&!e.metaKey&&!e.altKey&&(desk?root.isConnected:document.body.classList.contains('authed'))&&!el('dialog[open]')&&!e.target.closest('input,textarea,select,[contenteditable]')){
   e.preventDefault();openSearch();
  }
 });
}
window.MONCAdminUI={init,sync,tasks,refresh};
})();
