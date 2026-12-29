// 공통 교재만 편집한다. 이 화면과 미리보기에서는 수강생을 조회하지 않는다.
window.MONC_GUIDE=({api,box,esc,status})=>{
 const $=id=>document.getElementById(id);
 let units,plates=[],voiceImages=[],revision=0,current=0,baseline='',saving=false;
 const title=i=>i?i+'주차':'개강 전 준비';
 const dirty=()=>!!units&&JSON.stringify(units)!==baseline;
 const trim=v=>typeof v==='string'?v.trim():v;
 const unload=e=>{if(dirty()){e.preventDefault();e.returnValue='';}};
 const info=(text,error=false)=>{
  const node=$('gdInfo');if(!node)return;
  node.textContent=text;node.classList.toggle('gd-error',error);
 };
 function update(){
  const edited=dirty();
  $('gdSave').disabled=!edited||saving;
  $('gdBottomSave').hidden=!edited;
  info(edited?'저장 전':'공통 양식');
  for(const b of box.querySelectorAll('[data-week]')){
   const i=Number(b.dataset.week);
   const subject=units[i].title||'제목 입력';
   b.lastElementChild.textContent=subject;
   b.setAttribute('aria-label',title(i)+' · '+subject);
   b.title=title(i)+' · '+subject;
   b.setAttribute('aria-current',i===current?'page':'false');
  }
 }
 function grow(node){node.style.height='auto';node.style.height=(node.scrollHeight+3)+'px';}
 function rows(key){
  const arr=units[current][key],what=key==='questions'?'질문':'평가 항목';
  if(!arr.length)return '';
  if(units[current].voice)return '<section class="gd-group"><h3>'+what+'</h3>'+arr.map((s,i)=>`<textarea aria-label="${what} ${i+1}" data-col="${key}" data-index="${i}" rows="1" maxlength="400">${esc(s)}</textarea>`).join('')+'</section>';
  return `<section class="gd-group"><div class="gd-row"><h3>${key==='questions'?'학생 질문':'선생님 기록란'}</h3>
   <button type="button" data-add="${key}" ${arr.length>=16?'disabled':''}>＋ ${what} 추가</button></div>
   ${arr.map((s,i)=>`<div class="gd-item"><b>${String(i+1).padStart(2,'0')}</b>
    <textarea rows="1" maxlength="400" aria-label="${what} ${i+1}" data-col="${key}" data-index="${i}" placeholder="${what}을 입력하세요">${esc(s)}</textarea>
    <button type="button" class="gd-more" aria-label="${what} ${i+1} 순서와 삭제" aria-expanded="false" data-more="${key}-${i}">•••</button>
    <div class="gd-actions" id="gd-${key}-${i}" hidden>
     <button type="button" data-move="-1" ${i===0?'disabled':''}>↑ 위로</button>
     <button type="button" data-move="1" ${i===arr.length-1?'disabled':''}>↓ 아래로</button>
     <button type="button" data-move="0" ${arr.length===1?'disabled':''}>삭제</button></div></div>`).join('')}</section>`;
 }
 function worksheet(w){
  const input=(key,i,tag)=>{
   const t=i==null?w[key]:w[key][i];
   return `<${tag}><textarea rows="1" aria-label="${esc(t)}" data-col="${key}" ${i==null?'id="'+(key==='title'?'gdTitle':'gdTip')+'"':'data-index="'+i+'"'} maxlength="${key==='title'?40:key==='questions'?400:1000}">${esc(t)}</textarea></${tag}>`;
  };
  return window.MONC_SHEET(w,(i,cell)=>cell?'<div></div>':input('questions',i,'div'),input);
 }
 function printed(w){
  const input=(key,i,tag)=>{
   const v=i==null?w[key]:w[key][i];
   return `<${tag}><textarea rows="1" aria-label="${esc(v)}" data-col="${key}" ${i==null?'id="gdTip"':'data-index="'+i+'"'} maxlength="${key==='teacher'||key==='questions'?400:1000}">${esc(v)}</textarea></${tag}>`;
  };
  const image=(i,label)=>plates[i]?`<img src="data:image/png;base64,${esc(plates[i])}" alt="${label}">`:'';
  return window.MONC_PRINT(current,w,(key,i,n)=>'<div class="bk-print-row">'+input(key,i,'strong')+n+'</div>',input,image);
 }
 function render(){
  const w=units[current];
  $('gdEdit').innerHTML=(!current&&w.sheet?worksheet(w):`<div class="gd-week"><span>${title(current)} <small>· 제목과 안내를 눌러 수정하세요</small></span>
    <input id="gdTitle" aria-label="주차 제목" data-col="title" value="${esc(w.title)}" maxlength="40" placeholder="주차 제목">
    ${w.print?'':`<textarea id="gdTip" aria-label="${w.voice?'피드백 제목':'수업 안내'}" data-col="tip" rows="1" maxlength="1000" placeholder="수업 안내를 입력하세요">${esc(w.tip)}</textarea>`}</div>
    <div class="gd-task"><label for="gdTask">${current?'이번 주 과제':'준비 과제'}</label>
    <textarea id="gdTask" data-col="task" rows="2" maxlength="4000" placeholder="학생에게 보여 줄 과제를 적으세요. 비워 두면 표시되지 않습니다.">${esc(w.task)}</textarea>
    ${current>0&&current<8?`<label class="gd-kind">제출 방식<select data-col="kind" id="gdKind">
    ${[['','로그북에만 표시'],['text','매일 제출 · 글'],['audio','매일 제출 · 음성'],['video','매일 제출 · 영상']].map(([id,label])=>`<option value="${id}" ${w.kind===id?'selected':''}>${label}</option>`).join('')}</select></label>
    <p class="gd-help" id="gdNote" ${w.kind?'':'hidden'}>반을 개설하면 자동 배정됩니다. 수업 다음 날부터 6일 중 평일에만 제출합니다.</p>`:''}</div>
    ${w.print?printed(w):rows('questions')}
    ${current===8?(w.print?'':rows('teacher')):current?`<details id="gdTeacher"><summary>선생님 기록란 편집</summary>${rows('teacher')}</details>`:''}
    `)+`<div class="gd-bottom"><button type="button" data-week-step="-1" ${!current?'disabled':''}>‹ 이전</button><button id="gdBottomSave" type="button" hidden>변경 저장</button><button type="button" data-week-step="1" ${current===8?'disabled':''}>다음 주차 ›</button></div>`;
  if($('gdTeacher'))$('gdTeacher').ontoggle=()=>{if($('gdTeacher').open)$('gdTeacher').querySelectorAll('textarea').forEach(grow);};
  box.querySelectorAll('textarea').forEach(grow);
  update();
 }
 function focus(key,i){
  if(key==='teacher'&&$('gdTeacher'))$('gdTeacher').open=true;
  const field=$('gdEdit').querySelector('[data-col="'+key+'"]'+(i==null?'':'[data-index="'+i+'"]'));
  if(field){field.focus();field.scrollIntoView({block:'center'});}
 }
 function change(i){
  current=i;render();
  $('gdRoot').scrollIntoView({block:'start'});
 }
 function validate(){
  for(const [i,w] of units.entries()){
   let key=!w.title.trim()?'title':w.kind&&!w.task.trim()?'task':null,idx;
   for(const col of (w.sheet?['questions','teacher','sheet']:w.print?['questions','teacher','print']:['questions','teacher']))if(!key){
    const j=w[col].findIndex(s=>!s.trim());
    if(j!==-1){key=col;idx=j;}
   }
   if(key){
    change(i);focus(key,idx);
    info(title(i)+' · '+(key==='task'?'과제를 적어 주세요':key==='title'?'제목을 적어 주세요':'빈 항목을 채워 주세요'),true);
    return false;
   }
  }
  return true;
 }
 async function publish(){
  if(saving||!dirty()||!validate())return;
  const daily=units.flatMap((w,i)=>w.kind?[i]:[]);
  const summary=daily.length?daily.join('·')+'주차 과제가 반 개설과 동시에 배정됩니다.':'로그북에서 별도로 배정할 제출 과제가 없습니다.';
  if(!confirm('앞으로 개설할 정규반에 이 양식을 적용할까요?\n'+summary+'\n기존 반과 학생 기록은 그대로 유지됩니다.'))return;
  saving=true;$('gdBody').inert=true;$('gdSave').disabled=true;info('저장 중');
  try{
   const clean=units.map(w=>({...w,title:trim(w.title),tip:trim(w.tip),task:trim(w.task),questions:w.questions.map(trim),teacher:w.teacher.map(trim)}));
   const r=await api('book_publish',{units:clean,revision});
   revision=r.revision;units=r.units;baseline=JSON.stringify(units);render();
   info('저장 완료 · 다음 반부터 적용');
  }catch(e){
   $('gdSave').disabled=false;
   info(e.message==='guide_changed'?'다른 창에서 저장했습니다. 수정한 내용을 복사한 후 다시 여세요.':'저장하지 못했습니다. 입력 내용과 연결을 확인하고 다시 시도하세요.',true);
  }finally{saving=false;$('gdBody').inert=false;$('gdRoot').scrollIntoView({block:'start'});}
 }
 function click(e){
  const b=e.target.closest('button');if(!b||saving)return;
  const d=b.dataset;
  if(b.id==='gdSave'||b.id==='gdBottomSave')return publish();
  if(b.id==='gdPreview'){
   if(validate())window.MONC_BOOK({esc,preview:structuredClone(units),start:current,voiceImages,plates});
   return;
  }
  if(d.week!=null)return change(+d.week);
  if(d.weekStep)return change(current+Number(d.weekStep));
  if(d.more){
   const menu=$('gd-'+d.more);menu.hidden=!menu.hidden;
   b.setAttribute('aria-expanded',String(!menu.hidden));return;
  }
  if(d.add){
   const arr=units[current][d.add];if(arr.length>=16)return;
   arr.push('');render();focus(d.add,arr.length-1);return;
  }
  if(d.move!=null){
   const item=b.closest('.gd-item').querySelector('textarea').dataset;
   const key=item.col,arr=units[current][key],i=+item.index,j=i+Number(d.move);
   if(j<0||j>=arr.length)return;
   if(j===i){
    if(arr.length<=1||arr[i].trim()&&!confirm('이 항목을 공통 양식에서 뺄까요? 저장 전까지 기존 양식은 유지됩니다.'))return;
    arr.splice(i,1);
   }else [arr[i],arr[j]]=[arr[j],arr[i]];
   render();focus(key,Math.min(j,arr.length-1));
  }
 }
 async function open(){
  const r=await api('book_guide');
  plates=r.plates||[];voiceImages=r.voiceImages||[];revision=r.revision;units=r.units||window.MONC_BOOK_DEFAULT();baseline=JSON.stringify(units);
  box.innerHTML=`<div id="gdRoot"><div class="gd-toolbar"><div class="gd-row"><h2>승준로그북 관리</h2><button type="button" id="gdPreview">미리보기</button></div>
    <p>기초발성 훈련은 정규반과 1:1 수업에 자동 배정됩니다. 여기에서 ‘매일 제출’을 선택하면 새 반에 해당 주차 과제가 추가됩니다.</p>
    <div class="gd-row"><span role="status" id="gdInfo"></span><button class="ac-primary" id="gdSave" type="button">다음 정규반에 적용</button></div></div>
    <div id="gdBody"><nav aria-label="편집할 주차">${units.map((w,i)=>`<button type="button" data-week="${i}" aria-label="${title(i)}"><b>${title(i)}</b><span></span></button>`).join('')}</nav>
    <div id="gdEdit"></div></div></div>`;
  $('gdRoot').oninput=e=>{
   const node=e.target,{col,index}=node.dataset;if(!col||saving)return;
   if(index==null)units[current][col]=node.value;else units[current][col][+index]=node.value;
   if(current===0&&units[0].sheet&&col==='questions'&&+index>=27&&+index<30){
    units[0].questions[+index+3]=units[0].questions[+index+6]=node.value;
   }
   if(col==='kind')$('gdNote').hidden=!node.value;
   if(node.tagName==='TEXTAREA')grow(node);
   update();
  };
  $('gdRoot').onclick=click;
  window.addEventListener('beforeunload',unload);
  render();
 }
 function leave(){
  if(saving||dirty()&&!confirm('저장하지 않은 변경을 버리고 이동할까요?'))return false;
  window.removeEventListener('beforeunload',unload);units=null;return true;
 }
 return {open,leave};
};
