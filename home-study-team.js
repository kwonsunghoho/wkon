;(function(){const by=id=>document.getElementById(id), root=by('monstudy'), one=s=>root.querySelector(s), many=s=>[...root.querySelectorAll(s)];const weeks=[
 ['강점·약점·이력 카드 3장','지원동기·직무·서비스 카드 3장','협업·성취·회복·가치관 카드 4장','카드 없이 랜덤 모의면접'],
 ['직장인의 덕목과 팀워크','기내 상황별 승객 응대','정답 없는 질문에 내 기준으로 답하기','이력서로 꼬리질문 연습하기'],
 ['대한항공 기출 모의면접','국내 LCC 지원동기 준비하기','기내 판매와 승객 응대 롤플레이','토론면접과 상황 대처']
 ];
 const tabs=many('.tb-choices button');
 const film=one('.tb-film');
 function reveal(i,initial=false){
  tabs.forEach((tab,j)=>tab.setAttribute('aria-pressed',String(j===i)));
  one('#studyWeeks ol').innerHTML=weeks[i].map((s,j)=>'<li><span>'+(j+1)+'주차</span>'+s+'</li>').join('');
  if(!matchMedia('(prefers-reduced-motion: reduce)').matches)by('studyWeeks').animate([{opacity:.65},{opacity:1}],{duration:320,easing:'ease-out'});
  if(!initial)film.style.backgroundImage='var(--im-'+['practice','counsel','study'][i]+')';
 }
 tabs.forEach((tab,i)=>tab.onclick=()=>reveal(i));reveal(0,true);
 window.moncHomeNear(film,()=>{
  if(!film.style.backgroundImage)film.style.backgroundImage='var(--im-practice)';
 });
 })();
;(function(){
 const root=document.getElementById('homeTeam'),rail=root.querySelector('.team-rail'), panel=document.getElementById('teamPanel');
 // 연구진 페이지와 같은 공개 명단을 사용한다.
 const focus={kwon:33,park:20,kim:18,'kim-yongwi':16,hyun:32,choi:5};
 for (const person of window.MONC_RESEARCHERS || []) {
   const card=document.createElement('button');
   card.type='button';
   card.className='team-entry';
   card.setAttribute('aria-label',person.name+' '+person.role+' · '+person.homeSpecialty+' 프로필 보기');
   card.setAttribute('aria-haspopup','dialog');
   card.style.setProperty('--focus','center '+(focus[person.id]??18)+'%');
   Object.assign(card.dataset,{name:person.name,role:person.role,category:person.homeSpecialty,
     bio:(person.bio||'').replace(/<\/?strong>/g,''),focus:(person.tags||[]).join('  ·  ')});
   card.innerHTML='<img loading="lazy" draggable="false" alt=""><span class="team-caption"><span class="team-name"><b></b><small></small></span><span class="team-sub"></span><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true"><path d="M5 19 19 5M5 5H19V19"/></svg></span>';
   const image=card.querySelector('img');
   image.src=person.photo;
   image.alt=person.name;
   card.querySelector('b').textContent=person.name;
   card.querySelector('small').textContent=person.role;
   card.querySelector('.team-sub').textContent=person.homeSpecialty;
   rail.append(card);
 }
 const list=Array.from(rail.children);
 if(!list.length)return;
 const flow=window.moncHomeFlow(root,rail);
 const by=id=>document.getElementById(id);
 const reduce=matchMedia('(prefers-reduced-motion: reduce)');
 let at=0, origin;
 function present(n){
  at=(n+list.length)%list.length;
  const member=list[at], img=member.querySelector('img'), portrait=by('tmPhoto');
  portrait.src=img.src;
  portrait.alt=member.dataset.name;
  portrait.style.objectPosition=member.style.getPropertyValue('--focus');
  by('tmName').textContent=member.dataset.name;
  by('tmRole').textContent=member.dataset.role;
  by('tmCategory').textContent=member.dataset.category;
  by('tmBio').textContent=member.dataset.bio;
  by('tmFocus').textContent=member.dataset.focus;
  by('tmCount').textContent=(at+1)+' / '+list.length;
  panel.scrollTop=0;
  if(!reduce.matches)panel.querySelector('.tm-grid').animate([{opacity:.6},{opacity:1}],{duration:290,easing:'ease-out'});
 }
 rail.addEventListener('click',e=>{
   const button=e.target.closest('.team-entry');if(!button)return;
   origin=button;
   flow.hold(true);
   present(Number(button.dataset.flowItem));
   panel.showModal();
 });
 const move=d=>present(at+d);
 panel.querySelector('[data-back]').onclick=()=>move(-1);
 panel.querySelector('[data-forward]').onclick=()=>move(1);
 panel.querySelector('.tm-close').onclick=()=>panel.close();
 panel.addEventListener('click',e=>{
   if(e.target!==panel)return;
   const r=panel.getBoundingClientRect();
   if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)panel.close();
 });
 panel.onkeydown=e=>{
   if(e.key!=='ArrowLeft'&&e.key!=='ArrowRight')return;
   e.preventDefault();move(e.key==='ArrowRight'?1:-1);
 };
 let touch;
 panel.addEventListener('touchstart',e=>{touch=e.touches.length===1?e.touches[0]:null},{passive:true});
 panel.addEventListener('touchend',e=>{
  if(!touch||e.changedTouches.length!==1)return;
  const p=e.changedTouches[0],dx=p.clientX-touch.clientX,dy=p.clientY-touch.clientY;
  touch=null;
  if(Math.abs(dx)>50&&Math.abs(dx)>1.4*Math.abs(dy))move(dx<0?1:-1);
 },{passive:true});
 panel.onclose=()=>{
   if(origin?.isConnected&&!origin.hasAttribute('aria-hidden'))origin.focus({preventScroll:true});
   flow.hold(false);
 };
 if(['#monstudy','#homeTeam','#doors','#moncField','#moncNow','#researchFeatures'].includes(location.hash)){
   const link=location.hash.slice(1);
   addEventListener('load',()=>requestAnimationFrame(()=>document.getElementById(link).scrollIntoView({block:'start',behavior:'instant'})),{once:true});
 }
})();
