// 수업용 질문과 개인 자료는 방 참여 확인 후에만 가져온다.
window.createAnswerDeck=function(room){
 'use strict';
 const panel=document.getElementById('weeklyPanel'),root=panel.querySelector('#weekly'),dlg=panel.querySelector('#picker');
 const qs=new URLSearchParams(location.search),esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const $=id=>panel.querySelector('#'+id),num=n=>String(n).padStart(2,'0');
 const weeks=[[],[1,2,3],[4,5,6],[7,8,9,10],[]],titles=['','강점·약점·이력','지원동기·직무·서비스','협업·성취·회복·가치관','파이널 랜덤 모의면접'];
 const guides=['','파란 펜으로 내 성격과 성장 과정에서 실제 행동이 보이는 장면을 골라요. 첫 모임에서 조장을 정하세요.','초록 펜으로 직업을 택한 이유와 이 회사를 택한 이유를 구분하고, 고객의 불편을 해결한 장면을 찾아요.','주황 펜으로 갈등을 풀었던 첫마디, 성취 경험, 체력·마음 회복 습관과 선택의 기준을 표시해요.','마인드맵과 카드 10장을 덮으세요. 항공사 질문은 물론 취향과 일상까지, 질문을 듣고 3초 안에 시작해 보세요.'];
 const button=(act,label,value='',cls='')=>`<button type="button" data-deck="${act}" data-val="${esc(value)}" class="${cls}">${label}</button>`;
 const select=(id,items,current)=>`<select id="${id}">${items.map(([k,v])=>`<option value="${esc(k)}" ${String(current)===String(k)?'selected':''}>${esc(v)}</option>`).join('')}</select>`;
 const text=(id,label,value='',max=200,hint='')=>`<label>${label}<input id="${id}" maxlength="${max}" value="${esc(value)}" placeholder="${esc(hint)}"></label>`;
 const area=(id,label,value,max)=>`<label>${label}<textarea rows="3" id="${id}" maxlength="${max}">${esc(value)}</textarea></label>`;
 const val=id=>$(id)?.value.trim()||'';
 const storage=()=>MONC.sb.storage.from('monstudy-deck');
 let d,who,week=Number(qs.get('week')),locked=false,busy=false,dirty=false,timer,toast,stream,recorder,recorded,preview,seq=0;
 const card=n=>d.cards.find(c=>c.slot===n),task=()=>d.tasks.find(t=>t.week===week)||{};
 const archive=n=>'academy.html?room='+encodeURIComponent(room)+'&week='+(n?weeks.findIndex(slots=>slots.includes(n)):week)+(n?'&slot='+n:'')+'#archive';
 const date=t=>new Date(t).toLocaleString('ko-KR',{timeZone:'Asia/Seoul',month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit',hour12:false});
 const due=kind=>d.first?Date.parse(d.first+'T22:00:00+09:00')+((week-1)*7-(kind==='photo'?2:1))*86400000:0;
 const status=(kind,at)=>!at?'미제출':due(kind)&&Date.parse(at)>due(kind)?'지각':'제출';
 const count=()=>d.cards.filter(c=>c.winner).length;
 const tip=msg=>{clearTimeout(toast);$('toast').textContent=msg;$('toast').hidden=false;toast=setTimeout(()=>$('toast').hidden=true,3100)};
 const tell=msg=>{throw {userMessage:msg}};
 async function api(action,body={}){
   const {data,error}=await MONC.sb.rpc('monstudy_deck',{p_room:room,p_action:action,p_data:body});
   if(error||locked||!data)throw error||Error('locked');
   return data;
 }
 async function load(target=who){
   const item=await api('read',target&&target!==d?.uid?{student:target}:{});
   if(item.teacher&&!target&&item.roster.length)return load(item.roster[0].id);
   d=item;who=target||d.uid;
   // 수업 다음 날에 다음 주 준비를 열어 D-2 과제를 놓치지 않게 한다.
   const day=86400000;
   const elapsed=(Date.parse(d.now)-Date.parse(d.first+'T00:00:00+09:00'))/day;
   if(!Number.isInteger(week)||week<1||week>4)week=d.first?Math.max(1,Math.min(4,1+Math.floor((elapsed+6)/7))):1;
   render();
 }
 function clearMedia(){
   seq++;clearInterval(timer);
   if(recorder){recorder.onstop=null;if(recorder.state!=='inactive')recorder.stop();recorder=null;}
   stream?.getTracks().forEach(t=>t.stop());stream=null;
   if(preview)URL.revokeObjectURL(preview);
   preview=null;recorded=null;
 }
 function close(){dirty=false;clearMedia();dlg.close();dlg.replaceChildren()}
 function open(title,html){
   clearMedia();dirty=false;
   dlg.innerHTML=`<div class="row"><h2 id="pickerTitle">${esc(title)}</h2>${button('close','닫기','','text')}</div>${html}<p id="dkWarn" role="alert"></p>`;
   dlg.showModal();dlg.scrollTop=0;
 }
 const current=()=>d.roster?.find(m=>m.id===who);
 const schedule=()=>`<details class="dk-info"><summary>수업 120분 진행 순서</summary>
   <ol>${[['00–10','도입 · 휴대폰과 대본 넣기'],['10–55','A/B조 카드 뽑기 · 40초 발화 후 카드 뒷면에 메모'],['55–85','선생님 판정 · 우승 카드와 3줄 처방전'],['85–115','15분씩 역할 교대 · 모의면접과 꼬리질문'],['115–120','카드 링 정리 · 다음 과제 확인']].map(([range,label],i)=>`<li><small>${range}분</small> ${label} ${d.captain||d.teacher?button('timer',['10분','45분','30분','15분','5분'][i],[600,2700,1800,900,300][i],'text'):''}</li>`).join('')}</ol>
   <p class="meta">조별 연습은 최대 5명씩 두 조로 나눠요. 공지는 스터디룸 게시판에서 확인하세요.</p></details>`;
 function staff(){
   if(!d.roster)return '';
   const people=d.roster.map(m=>[m.id,m.team+'조 · '+m.name]);
   return `<section class="dk-staff"><div class="row"><h3>${d.teacher?'선생님 · 학생별 판정':'조장 · 출결과 과제'}</h3>${button('refresh','새로고침','','text')}</div>
    ${d.teacher&&people.length?`<label>학생 선택${select('dkStudent',people,who)}</label>`:''}
    <details class="dk-info"><summary>${week}주차 출결·과제 현황 · ${people.length}명</summary>
     ${d.teacher&&!d.ended?`<label>조장 지정${select('dkLead',[[d.uid,'지정 안 함'],...people],d.leader)}</label>${button('leader','조장 설정 저장')}
     ${!d.monthly?`<label>첫 수업일<input type="date" id="dkStart" value="${esc(d.first)}"></label>${button('start','첫 수업일 저장')}`:''}`:''}
     ${d.roster.map(m=>{const t=m.weeks[week-1];return `<div class="dk-person"><div><b>${m.team}조 · ${esc(m.name)}${m.id===d.leader?' (조장)':''}</b>
       <small>${week===4?(t.done?'회고 작성':'회고 전'):'카드 '+t.count+'/'+weeks[week].length+' · 쪽지 '+(t.slips?'준비':'미완료')}
       ${[2,3].includes(week)?'<br>사진 '+status('photo',t.photo_at)+' · 녹음 '+status('voice',t.voice_at):''}</small></div>
       <label><span class="dk-sr">${esc(m.name)} 출결</span><select data-person="${m.id}" ${d.ended?'disabled':''}>${[['','미확인'],['true','출석'],['false','결석']].map(([v,label])=>`<option value="${v}" ${String(t.present??'')===v?'selected':''}>${label}</option>`).join('')}</select></label></div>`}).join('')}
    </details></section>`;
 }
 function assignment(kind){
   const t=task(),at=t[kind+'_at'],deadline=due(kind);
   return `<div class="dk-file"><div><b>${kind==='photo'?'카드 앞면 사진':'40초 원테이크 녹음'}</b><small>${deadline?date(deadline)+'까지':'첫 수업일 설정 필요'}</small>
   <small>${at?status(kind,at)+' · '+date(at):deadline&&Date.parse(d.now)>deadline?'기한 지남 · 미제출':'미제출'}</small></div>
   ${at?button('view','보기',kind,'text'):''}${!d.ended&&!d.teacher&&deadline?button('upload',at?'교체':'제출',kind):''}</div>`;
 }
 function render(){
   if(locked)return;
   const t=task(),first=weeks[week][0],total=count();
   root.innerHTML=`<div class="dk">
    <div class="row dk-top"><b>${d.teacher?'만능답변 10개 설계반':(d.captain?'조장 · ':d.team+'조 · ')+'확정 카드 '+total+' / 10'}</b>${!d.teacher?`<a href="${archive()}">내 아카이브 →</a>`:''}</div>
    <nav aria-label="연습 주차">${[1,2,3,4].map(w=>`<button data-deck="week" data-val="${w}" ${w===week?'aria-current="step"':''}>${w}주차</button>`).join('')}</nav>
    ${staff()}
    <section class="dk-intro dk-w${week}"><p class="kicker">${first?'경험단어 카드 '+num(first)+'–'+num(weeks[week].at(-1)):'01–10 · 확장 질문'}</p>
      <h2>${titles[week]}</h2><p>${guides[week]}</p>
      <div class="dk-actions">${button('drill',week===4?'모의면접 시작':'40초 카드 연습','','primary')+button('questions','기출 질문 보기')}</div>
      ${first?schedule():''}</section>
    ${d.ended?'<p>종료된 방입니다. 저장한 내용만 볼 수 있어요.</p>':''}
    ${d.teacher&&!current()?'<p>등록된 학생이 없습니다.</p>':`<div class="dk-grid ${week===2||week===3?'has-upload':''}"><section class="dk-box">
      <h3>${d.teacher?esc(current().name)+' · ':''}${first?'이번 주 경험카드':'나의 카드 10장'}</h3>
      <p class="meta">${d.teacher?'학생이 작성한 카드를 골라 판정하세요.':'카드를 고르면 경험 후보와 선생님 피드백을 볼 수 있어요.'}</p>
      ${(first?weeks[week]:Array.from({length:10},(_,i)=>i+1)).map(n=>{const c=card(n);return `<button class="dk-card" data-deck="card" data-val="${n}" ${!c&&(d.teacher||d.ended)?'disabled':''}>
       <span>${num(n)}</span><span>${esc(d.topics[n-1])}${c?'<small>'+esc(c.choices[(c.winner||1)-1])+'</small>':''}</span>
       <em>${c?.winner?c.answer?'답변 완료':'확정':c?'판정 대기':d.teacher||d.ended?'미작성':'작성하기'}</em></button>`}).join('')}
      ${!d.teacher?'<p class="meta">작성한 카드와 과제는 본인과 담당 선생님이 봅니다. 확정 카드는 내 아카이브에 자동 저장돼요.</p>':''}
     </section><section class="dk-box">
      <h3>${first?'수업 전 준비':'모의면접 회고'}</h3>
      ${first?`<p>${week===1?'워크북과 A4 마인드맵, 카드 3장, 기출 쪽지 3개를 지참하세요.':'카드 앞면을 한 사진에 담고 녹음은 한 번에 제출하세요. 수업 날에는 기출 쪽지 3개를 가져오세요.'}</p>
       ${week!==1?assignment('photo')+assignment('voice'):''}
       ${button('prep',(week===1?'마인드맵 · ':'')+'기출 쪽지 '+(t.slips?.length||0)+'/3','','dk-wide')}`:
       `<p class="dk-wrap">${esc(t.review||'어떤 질문에서 멈췄나요? 다음 면접에서 바꿀 점을 남겨 보세요.')}</p>
       ${!d.ended&&!d.teacher?button('final','회고 '+(t.review?'수정':'작성'),'','dk-wide'):''}`}
     </section></div>`}
    <div id="dkError" role="alert"></div></div>`;
 }
 function detail(n){
   const c=card(n),title=num(n)+' · '+d.topics[n-1],choice=c?.choices||['','',''];
   const read=!!c?.winner||d.teacher||d.ended;
   let html=`<p class="meta">${esc(d.prompts[n-1][1])}</p>`;
   if(!read){
    html+=`<div class="row"><b>경험 후보</b><a href="sojae.html" target="_blank" rel="noopener">소재발굴 ↗</a></div>
     <label>내 소재에서 가져오기${select('dkSource',[['','직접 입력'],...d.materials.map(m=>[m.id,m.title])],c?.source_id)}</label>
     <p id="dkScene" class="meta"></p>
     ${choice.map((str,i)=>text('dkChoice'+i,'ABC'[i]+(i===0?' · 대표 경험':' · 다른 후보 (선택)'),str,200,'경험을 떠올릴 짧은 단어')).join('')}
     ${text('dkWorry','고민 한 줄',c?.worry,240,'선생님께 확인받고 싶은 점')}
     <details class="dk-info"><summary>카드 뒷면 · 조원 반응</summary>
      <p class="meta">질문과 맞는지, 장면이 선명한지, 내 행동이 보이는지, 승무원 역량과 이어지는지 비교해 보세요.</p>
      ${area('dkPeer','조원과 나눈 피드백 (선택)',c?.peer_note,400)}</details>
     ${button('saveCard','선생님께 카드 제출',n,'primary dk-wide')}`;
   }else if(c){
    html+=`<div class="dk-feedback">${choice.map((str,i)=>str?`<p><b>${'ABC'[i]}</b> · ${esc(str)}</p>`:'').join('')}
     ${c.worry?'<p>고민 · '+esc(c.worry)+'</p>':''}${c.peer_note?'<p>조원 반응 · '+esc(c.peer_note)+'</p>':''}</div>`;
    if(c.winner)html+=`<section class="dk-feedback"><b>우승 카드 ${('ABC')[c.winner-1]} · ${c.light} 신호등</b>
     <p>살릴 한 컷 · ${esc(c.keep_line)}</p><p>뺄 한 컷 · ${esc(c.drop_line)}</p><p>복창 · ${esc(c.repeat_line)}</p></section>`;
    if(d.teacher&&!d.ended){
     const options=choice.flatMap((str,i)=>str&&(!(c.answer||c.saved_id)||i+1===c.winner)?[[i+1,'ABC'[i]+' · '+str]]:[]);
     html+=`<label>우승 카드${select('dkWinner',options,c.winner)}</label>
      <label>신호등 판정${select('dkLight',['초록','노랑','빨강'].map(x=>[x,x]),c.light)}</label>
      ${['살릴 한 컷','뺄 한 컷','복창'].map((label,i)=>text('dkLine'+i,label,[c.keep_line,c.drop_line,c.repeat_line][i],300)).join('')}
      ${button('judge','판정과 3줄 처방전 저장',n,'primary dk-wide')}`;
    }
    if(c.winner&&!d.teacher&&!d.ended)html+=`${area('dkAnswer','내 말로 정리한 답변',c.answer,2000)}
     ${button('answer','내 아카이브에 답변 저장',n,'primary dk-wide')}
     <div class="row"><a href="${archive(n)}">아카이브 열기</a>
     ${c.saved_id?'<a href="answers.html?material='+encodeURIComponent(c.saved_id)+'#materials">저장한 소재 보기</a>':button('material','새 소재로 저장',n,'text')}</div>`;
    else if(c.answer)html+='<p class="dk-wrap">'+esc(c.answer)+'</p>';
   }
   open(title,html);
   const update=()=>{const m=d.materials?.find(x=>x.id===val('dkSource'));$('dkScene').textContent=m?.scene||'';return m};
   if($('dkSource')){
    update();
    $('dkSource').onchange=()=>{const m=update();if(m){const free=[0,1,2].find(i=>!val('dkChoice'+i));if(free!==undefined)$('dkChoice'+free).value=m.title;}};
   }
 }
 function prompts(){
   return week===4?d.prompts:d.prompts.filter((_,i)=>weeks[week].includes(i+1));
 }
 function prep(){
   const t=task(),readonly=d.teacher||d.ended;
   open('수업 전 준비',`${week===1?`<p>20분 동안 A4 가운데 ‘나’를 쓰고 성격·성장·일·인간관계·가치관·회복 습관을 뻗어 보세요. 단어 옆에는 내가 한 행동을 한 줄씩 적어요.</p>
   ${readonly?'<p class="dk-wrap">'+esc(t.map_note||'메모 없음')+'</p>':area('dkMap','마인드맵 메모 (선택)',t.map_note,1400)+button('timer','20분 시작',1200)}<div id="dkClock"></div>`:''}
   <p>이번 주 기출 질문 3개를 골라 종이 쪽지로 가져오세요.</p>
   ${readonly?(t.slips||[]).map(x=>'<p>'+esc(x)+'</p>').join('')||'준비 전':
   `<div class="dk-examples">${prompts().flatMap(row=>row.slice(1)).map(x=>button('slip',esc(x),x)).join('')}</div>
    ${[0,1,2].map(i=>text('dkSlip'+i,'쪽지 '+(i+1),t.slips?.[i],180)).join('')}
    ${button('savePrep','준비 내용 저장','','primary dk-wide')}`}`);
 }
 function clock(seconds,onEnd){
   clearInterval(timer);
   const stop=Date.now()+seconds*1000;
   function update(){
    const t=Math.max(0,Math.ceil((stop-Date.now())/1000));
    if(!$('dkClock')){clearInterval(timer);return}
    $('dkClock').textContent=num(Math.floor(t/60))+':'+num(t%60);
    if(!t){clearInterval(timer);onEnd?.()}
   }
   timer=setInterval(update,180);update();
 }
 let bag=[];
 function drill(){
   const final=week===4;
   if(!bag.length)bag=prompts().flatMap(row=>row.slice(1));
   const question=bag.splice(Math.floor(Math.random()*bag.length),1)[0];
   open(final?'파이널 · 랜덤 질문':'조별 카드 뽑기',`<p class="meta">${final?'카드를 덮고 3초 안에 시작하세요.':'대본 없이 경험단어 카드만 보고 말해 보세요.'}</p>
    <h3>${esc(question)}</h3><div id="dkClock"></div>
    <div class="dk-actions">${button('speak','40초 시작','','primary')+button('drill','다음 질문')}</div>
    <details class="dk-info"><summary>꼬리질문</summary>그때 본인이 직접 한 행동은 무엇인가요? 그 경험을 기내에서 어떻게 활용할 수 있을까요?</details>
    <p class="meta">발표 후 조원 반응을 카드 뒷면에 한 줄로 남기세요.</p>`);
   if(final)clock(3,()=>clock(40));else $('dkClock').textContent='00:40';
 }
 function upload(kind){
   const voice=kind==='voice';
   open(voice?'40초 원테이크 녹음':'카드 앞면 사진',`<p>제출 기한 · ${date(due(kind))}</p>
     ${voice?`<div id="dkClock">00:40</div>${button('record','녹음 시작','','dk-wide')}<audio id="dkAudio" controls hidden></audio>`:''}
     <label>${voice?'또는 녹음 파일':'모든 카드를 한 장에 담은 사진'}<input type="file" id="dkFile" accept="${voice?'audio/mp4,audio/webm,audio/ogg,audio/mpeg,audio/wav,audio/x-m4a':'image/jpeg,image/png,image/webp'}"></label>
     <p class="meta">10MB 이하 · 본인과 선생님만 확인합니다. 기한 이후 제출은 지각으로 기록됩니다.</p>
     ${button('sendFile','과제 제출',kind,'primary dk-wide')}`);
   $('dkFile').onchange=()=>{recorded=null;if($('dkAudio'))$('dkAudio').hidden=true;};
 }
 async function record(){
   if(recorder?.state==='recording'){recorder.stop();return}
   if(!window.MediaRecorder||!navigator.mediaDevices?.getUserMedia)tell('직접 녹음을 지원하지 않아요. 파일을 선택해 주세요.');
   const token=seq;
   const media=await navigator.mediaDevices.getUserMedia({audio:true});
   if(locked||seq!==token){media.getTracks().forEach(t=>t.stop());return}
   stream=media;
   const pieces=[];
   try{
    recorder=new MediaRecorder(stream);
    recorder.ondataavailable=e=>{if(e.data.size)pieces.push(e.data)};
    recorder.onstop=()=>{
     if(locked||token!==seq)return;
     clearInterval(timer);media.getTracks().forEach(t=>t.stop());
     recorded=new Blob(pieces,{type:recorder.mimeType.split(';')[0]});
     if(preview)URL.revokeObjectURL(preview);
     preview=URL.createObjectURL(recorded);
     $('dkAudio').src=preview;$('dkAudio').hidden=false;
     $('dkFile').disabled=false;$('dkFile').value='';
     $('dkRecord').textContent='다시 녹음';dirty=true;
    };
    recorder.start();dirty=true;
    $('dkFile').disabled=true;$('dkAudio').hidden=true;
    const btn=dlg.querySelector('[data-deck=record]');btn.id='dkRecord';btn.textContent='녹음 마치기';
    clock(40,()=>{if(recorder.state==='recording')recorder.stop()});
   }catch(e){media.getTracks().forEach(t=>t.stop());throw e}
 }
 async function submitFile(kind){
   if(recorder?.state==='recording')tell('녹음을 마쳐 주세요.');
   const f=recorded||$('dkFile').files[0];
   if(!f?.size||f.size>10485760)tell('10MB 이하의 파일 하나를 선택하세요.');
   if(!f.type.startsWith(kind==='voice'?'audio/':'image/'))tell('제출할 파일 형식을 확인하세요.');
   const path=[room,d.uid,week,kind,crypto.randomUUID()].join('/');
   const {error}=await storage().upload(path,f,{contentType:f.type.split(';')[0],upsert:false});
   if(error)tell('첨부에 실패했습니다. 사진은 JPG·PNG·WebP, 음성은 M4A·MP3·WebM 등으로 제출해 주세요.');
   await save(kind,{week,path},'과제를 제출했어요.');
 }
 async function save(action,data,msg){
   await api(action,data);close();
   const opened=root.querySelector('.dk-staff details')?.open;
   await load();if(opened&&root.querySelector('.dk-staff details'))root.querySelector('.dk-staff details').open=true;
   tip(msg||'저장했어요.');
 }
 async function refresh(){
   const initial=!d;
   await load();
   const n=Number(qs.get('slot'));
   if(initial&&!d.teacher&&weeks[week].includes(n)&&card(n))detail(n);
 }
 async function run(act,v){
   // 첫 조회 실패 뒤에는 카드가 없다. 재시도도 처음 열 때처럼 주차와 카드 위치를 복원한다.
   if(act==='refresh')return refresh();
   const n=Number(v),base={slot:n,rev:card(n)?.rev||0};
   switch(act){
    case 'week':week=n;bag=[];render();return;
    case 'close':if(!dirty||confirm('저장하지 않은 내용을 닫을까요?'))close();return;
    case 'prep':return prep();
    case 'card':return detail(n);
    case 'timer':
     if(!dlg.open)open('조별 진행 타이머','<div id="dkClock"></div>'+button('timer','다시 시작',n,'dk-wide'));
     return clock(n);
    case 'speak':return clock(40);
    case 'drill':return drill();
    case 'questions':return open('이번 주 질문',prompts().map(row=>`<h3>${esc(row[0])}</h3><ul>${row.slice(1).map(q=>'<li>'+esc(q)+'</li>').join('')}</ul>`).join(''));
    case 'leader':return save('leader',{student:val('dkLead')});
    case 'start':return save('start',{day:val('dkStart')});
    case 'slip':{
     const ids=[0,1,2].map(i=>'dkSlip'+i),id=ids.find(x=>!val(x));
     if(ids.some(x=>val(x)===v))tell('이미 선택한 질문입니다.');
     if(!id)tell('교체하려면 먼저 쪽지 한 칸을 비워 주세요.');
     $(id).value=v;dirty=true;return;
    }
    case 'savePrep':{
     const slips=[0,1,2].map(i=>val('dkSlip'+i));
     if(slips.includes('')||new Set(slips).size!==3)tell('서로 다른 질문 3개를 준비하세요.');
     return save('prep',{week,slips,map:val('dkMap')});
    }
    case 'saveCard':{
     const choices=[0,1,2].map(i=>val('dkChoice'+i));
     if(!choices[0])tell('대표 경험 A를 입력하세요.');
     return save('card',{...base,choices,worry:val('dkWorry'),peer:val('dkPeer'),source:val('dkSource')},'선생님께 카드를 제출했어요.');
    }
    case 'judge':{
     const lines=[0,1,2].map(i=>val('dkLine'+i));
     if(lines.includes(''))tell('살릴 한 컷, 뺄 한 컷, 복창을 모두 입력하세요.');
     return save('judge',{...base,student:who,winner:Number(val('dkWinner')),light:val('dkLight'),lines},'학생의 아카이브에 판정을 남겼어요.');
    }
    case 'answer':
     if(!val('dkAnswer'))tell('답변을 입력하세요.');
     return save('answer',{...base,answer:val('dkAnswer')},'내 아카이브에 저장했어요.');
    case 'material':
     if(dirty)tell('수정한 답변을 먼저 저장하세요.');
     return save('material',base,'내 소재에 저장했어요.');
    case 'final':return open('파이널 회고',area('dkReview','다음 면접에서 바꿀 점',task().review,2000)+button('review','내 아카이브에 저장','','primary dk-wide'));
    case 'review':
     if(!val('dkReview'))tell('회고를 입력하세요.');
     return save('final',{week,review:val('dkReview')});
    case 'upload':return upload(v);
    case 'record':return record();
    case 'sendFile':return submitFile(v);
    case 'view':{
     const {data,error}=await storage().download(task()[v]);
     if(error||locked)throw error||Error();
     open('제출한 과제',v==='voice'?'<audio controls></audio>':'<img alt="카드 앞면">');
     preview=URL.createObjectURL(data);dlg.querySelector('audio,img').src=preview;return;
    }
   }
 }
 async function guard(fn){
   if(locked||busy)return;
   busy=true;panel.setAttribute('aria-busy','true');
   for(const id of ['dkError','dkWarn'])if($(id))$(id).textContent='';
   try{await fn()}catch(e){
    if(locked)return;
    const msg=e.userMessage||(/conflict/.test(e.message)?'다른 화면에서 변경됐어요. 내용을 복사하고 새로고침해 주세요.':e.name==='NotAllowedError'?'마이크 사용 권한을 확인하거나 파일을 첨부하세요.':'처리하지 못했어요. 연결과 참여 상태를 확인해 주세요.');
    if(!d)root.innerHTML='<p role="alert">'+esc(msg)+'</p>'+button('refresh','다시 시도');
    else if(dlg.open&&$('dkWarn')){$('dkWarn').textContent=msg;$('dkWarn').scrollIntoView({block:'nearest'});}
    else {tip(msg);if($('dkError'))$('dkError').textContent=msg;}
   }finally{busy=false;panel.removeAttribute('aria-busy')}
 }
 const scope=new AbortController(),opts={signal:scope.signal};
 panel.addEventListener('click',e=>{const b=e.target.closest('[data-deck]');if(b)guard(()=>run(b.dataset.deck,b.dataset.val));},opts);
 panel.addEventListener('change',e=>{
   const el=e.target;if(busy){if(el.dataset.person||el.id==='dkStudent')render();return}
   if(el.id==='dkStudent')guard(async()=>{try{await load(el.value)}catch(err){render();throw err}});
   if(el.dataset.person)guard(async()=>{try{await save('attendance',{student:el.dataset.person,week,present:el.value||null})}catch(err){render();throw err}});
 },opts);
 dlg.addEventListener('input',()=>dirty=true,opts);
 dlg.addEventListener('cancel',e=>{e.preventDefault();guard(()=>run('close'))},opts);
 window.addEventListener('beforeunload',e=>{if(dirty){e.preventDefault();e.returnValue=''}},opts);
 window.addEventListener('pagehide',()=>{if(recorder?.state==='recording')recorder.stop();stream?.getTracks().forEach(t=>t.stop())},opts);
 panel.classList.add('deck-panel');
 return {
   show(){panel.hidden=false;guard(refresh)},
   hide(){close();panel.hidden=true},
   lock(){locked=true;scope.abort();clearTimeout(toast);close();d=null;root.replaceChildren();panel.classList.remove('deck-panel');panel.hidden=true;$('toast').hidden=true}
 };
};
