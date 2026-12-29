// 기존 반 시간표에서 학생 등록과 과제 배정을 마친다.
window.MONC_REGULAR=({api,box,esc,day,btn,wrap,save,load,status,change})=>{
 const $=id=>document.getElementById(id);
 const action=(text,key,primary=false)=>btn(text,key,'',primary);
 const head=(t,title)=>`<header class="ct-head"><div><small class="rs-sub">${esc(t.title)} · ${day(t.starts)} 개강</small><h2>${title}</h2></div>${action('반으로','back')}</header>`;
 function canOpen(t,s){
  return t.track==='regular'&&t.teach&&window.MONC_BOOK&&!!s.id;
 }
 // 동명이인 번호는 화면에서 구분하는 용도다. 조회는 항상 수강 번호로 한다.
 function duplicateNumber(rows,s){
  const same=rows.filter(r=>r.name===s.name);
  return same.length>1?same.indexOf(s)+1:0;
 }
 function connectBooks(t){
  const students=(t.roster||[]).filter(s=>canOpen(t,s)).map(s=>({id:s.id,number:duplicateNumber(t.roster,s)}));
  box.querySelectorAll('[data-open-book]').forEach(b=>{
   const student=t.roster[Number(b.dataset.openBook)];
   if(canOpen(t,student))b.onclick=()=>window.MONC_BOOK({api,esc,students,enrollment:student.id});
  });
 }
 function panel(t,reg){
  const closed=t.lessons.at(-1).day<new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Seoul'}).format(new Date());
  const rows=t.roster||t.roster_names?.map(name=>({name})),n=t.enrolled??rows?.length;
  const hasBooks=rows?.some(s=>canOpen(t,s));
  const individual=['one3','one6'].includes(t.track);
  const students=(individual||t.track==='regular')&&reg?action(closed||individual&&n?'명단 보기':'＋ 학생 추가','roster'):'';
  const list=rows?.length?'<ul aria-label="수강생 명단">'+rows.map((s,i)=>{
   const number=duplicateNumber(rows,s),label=esc(s.name)+(number?' '+number:'');
   if(!canOpen(t,s))return '<li><span>'+label+'</span></li>';
   const dates=s.starts&&s.ends?esc(s.starts)+' ~ '+esc(s.ends):'';
   const period=number&&dates?'<small>'+dates+'</small>':'';
   return `<li><button type="button" data-open-book="${i}" aria-haspopup="dialog" aria-label="${label} 승준로그북 열기${dates?' · '+dates:''}" title="${dates?'수강 기간 '+dates:'승준로그북 열기'}"><span>${label}${period}</span><svg aria-hidden="true" width="14" height="14" viewBox="0 0 16 16" fill="none"><path d="M6 3.5 10.5 8 6 12.5" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></svg></button></li>`;
  }).join('')+'</ul>':'';
  const hint=!n?'아직 등록된 학생이 없습니다.':!rows?'명단은 등록 담당자와 담당 강사만 볼 수 있습니다.':
   rows.length<n?'현재 열람할 수 있는 학생만 표시됩니다.':'';
  const prompt=hasBooks?'<small>학생 이름을 눌러 로그북 열기</small>':'';
  const roster=`<section class="rs-roster"><div><b>수강생 ${n}명</b>${students}</div>${prompt}${list}${hint?'<small>'+hint+'</small>':''}</section>`;
  const total=t.task_total??t.tasks??0;
  const actions=[];
  if(t.teach){
   if(!closed)actions.push(action('＋ 과제 등록','task-add',true));
   if(total)actions.push(action('피드백 보기','feedback'));
   if(t.track==='regular'&&!closed&&!t.book_linked&&!t.tasks)actions.push(action('매일 과제 설정','tasks'));
  }
  const label=total?'제출 과제 '+total+'건':t.book_linked?'로그북만 사용':'제출 과제 0건';
  const taskHint=total?(t.tasks?'자동 배정 '+t.tasks+'건':'직접 등록한 과제입니다.'):closed?'수업 종료':t.book_linked?'제출 과제 0건':'과제를 등록하면 학생에게 표시됩니다.';
  return `<div class="rs-steps">
   ${roster}
   <section class="rs-actions"><div><b>${label}</b><small>${taskHint}</small></div>
   ${actions.length?'<div class="rs-buttons">'+actions.join('')+'</div>':''}</section>
  </div>`;
 }
 async function roster(t,member){
  const {items,reserved,candidates=[],search_members:searchMembers=true}=await api('term_roster',{course_id:t.course_id});
  const picked=new Map(),blocked=new Set(items.map(x=>x.id));
  const target=member&&candidates.find(s=>s.id===member);
  if(member&&(!target||blocked.has(member)||reserved.includes(member)))throw Error('student_not_active');
  const closed=t.lessons.at(-1).day<new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Seoul'}).format(new Date());
  const enrolled=`<details class="rs-enrolled" ${closed?'open':''}><summary>등록된 학생 ${items.length}명</summary>${items.map(s=>`<div class="rs-person"><b>${esc(s.name)}</b><small>${s.direct?'기존 결제':'수강 등록'} · ${esc(s.ends)}까지</small></div>`).join('')}</details>`;
  box.innerHTML=head(t,closed?'수강생 명단':'학생 추가')+enrolled;
  if(member)box.querySelector('[data-term=back]').textContent='학생 목록';
  const individual=['one3','one6'].includes(t.track);
  if(closed||individual&&items.length){box.querySelector('details').open=true;box.querySelector('h2').textContent='수강생 명단';return;}
  if(individual&&reserved.length){box.insertAdjacentHTML('beforeend','<p class="rs-info">이미 연결된 상담이 있습니다. 상담 관리에서 결제를 확인해 주세요.</p>');return;}
  box.insertAdjacentHTML('beforeend',`
   <p class="rs-info">${individual?'학생 1명을 선택하세요. '+esc(t.valid_until)+'까지 수강하며 기초발성 훈련이 자동 연결됩니다.':'학생과 수강 기간을 선택하면 담당 선생님이 이 반의 승준로그북을 열 수 있습니다.'} 매출과 점수는 그대로입니다.</p>
   <form id="rsSearch"><label for="rsQuery">재학생 명단 · ${candidates.length}명</label><div class="ct-find">
    <input id="rsQuery" type="search" autocomplete="off" placeholder="이름 또는 휴대폰 끝 4자리"><button>검색</button></div>
    ${searchMembers?'<label class="rs-check rs-all"><input id="rsAll" type="checkbox">전체 회원에서 찾기 · 이름 또는 이메일</label>':''}</form>
   <div id="rsFound" aria-live="polite"></div>
   <form id="rsBatch" hidden><h3 id="rsCount"></h3><div id="rsList"></div>
   <label class="rs-check"><input id="rsConfirmed" type="checkbox" required>선택한 학생의 결제 완료와 수강 기간을 확인했습니다.</label>
   <button class="ac-primary rs-submit" id="rsAdd"></button></form>`);
  const results=$('rsFound'),input=$('rsQuery'),batch=$('rsBatch');
  let matches=candidates;
  const filterRoster=()=>{
   const q=input.value.trim().toLowerCase();
   matches=$('rsAll')?.checked?[]:candidates.filter(m=>m.name?.toLowerCase().includes(q)||m.tail===q);
   showResults();
   if(!matches.length&&!$('rsAll')?.checked)results.textContent='일치하는 재학생이 없습니다. 본인 인증과 재학생 승인 상태를 확인하세요.';
  };
  const label=m=>`<div><b>${esc(m.name)}</b><small>${m.tail?'끝번호 '+esc(m.tail):esc(m.email)}</small></div>`;
  function showResults(){
   results.innerHTML=matches.map((m,i)=>{
    const why=blocked.has(m.id)?'등록 완료':reserved.includes(m.id)?'상담 진행 중':picked.has(m.id)?'선택됨':'';
    return `<div class="rs-person">${label(m)}${why?'<small>'+why+'</small>':'<button type="button" data-pick-student="'+i+'">선택</button>'}</div>`;
   }).join('');
  }
  function resetCheck(){ $('rsConfirmed').checked=false; }
  function redraw(){
   resetCheck();batch.hidden=!picked.size;
   $('rsCount').textContent='추가할 학생 '+picked.size+'명';
   $('rsAdd').textContent=picked.size+'명 등록';
   $('rsList').innerHTML=Array.from(picked.values(),(m,i)=>`<div class="rs-person">${label(m)}
    ${individual?'<small>'+esc(t.valid_until)+'까지</small>':`<select data-period="${i}" aria-label="${esc(m.name)} 수강 기간" required><option value="">기간 선택</option><option value="6" ${m.months===6?'selected':''}>6개월</option><option value="12" ${m.months===12?'selected':''}>1년</option></select>`}
    <button type="button" data-drop="${i}">제외</button></div>`).join('');
   if(individual){$('rsSearch').hidden=results.hidden=!!picked.size;if(picked.size)batch.scrollIntoView({block:'nearest'});}
   showResults();
  }
  results.onclick=e=>{
   const b=e.target.closest('[data-pick-student]');if(!b||individual&&picked.size)return;
   const m=matches[+b.dataset.pickStudent];
   picked.set(m.id,{...m,months:null});input.value='';redraw();filterRoster();
  };
  if(individual)$('rsSearch').before(batch);
  if(target){
   picked.set(member,{...target,months:null});redraw();
   $('rsSearch').before(batch);$('rsSearch').hidden=true;results.hidden=true;
   batch.querySelector('[data-drop]').hidden=true;
  }else filterRoster();
  input.oninput=filterRoster;
  if($('rsAll'))$('rsAll').onchange=()=>{
   input.value='';input.placeholder=$('rsAll').checked?'이름 두 글자 이상 또는 이메일':'이름 또는 휴대폰 끝 4자리';filterRoster();
  };
  $('rsSearch').onsubmit=wrap(async()=>{
   if(!$('rsAll')?.checked){filterRoster();return;}
   const query=input.value.trim();if(query.length<2){results.textContent='두 글자 이상 입력하세요.';return;}
   const res=await api('members',{query,course_id:t.course_id});
   if(input.value.trim()!==query||!$('rsAll')?.checked||!input.isConnected)return;
   matches=res.items;showResults();
   if(!matches.length)results.textContent='일치하는 계정이 없습니다. 몬크 가입 여부와 이메일을 확인하세요.';
  });
  batch.onchange=e=>{
   if(e.target.matches('[data-period]')){
    [...picked.values()][+e.target.dataset.period].months=Number(e.target.value);resetCheck();
   }
  };
  batch.onclick=e=>{
   const b=e.target.closest('[data-drop]');if(b){picked.delete([...picked.keys()][+b.dataset.drop]);redraw();}
  };
  batch.onsubmit=wrap(async()=>{
   if(!picked.size||!$('rsConfirmed').checked)return;
   const students=Array.from(picked.values(),m=>({member_id:m.id,months:m.months}));
   await save('prepaid',{course_id:t.course_id,students,confirmed:true},picked.size+'명을 등록했습니다. 매출과 점수는 그대로입니다.');
  });
 }
 async function tasks(t){
  if(t.book_linked){await load();return;}
  const tpl=await api('term_template',{course_id:t.course_id}),linked=Object.keys(tpl.guide_tasks||{}).length;
  const weeks=Array.from({length:7},(_,i)=>tpl.guide_tasks?.[i]||tpl.weeks[i]);
  const reuse=weeks.every(w=>w?.prompt);
  const kinds=[['text','글'],['audio','음성'],['video','영상']];
  box.innerHTML=head(t,'과제 적용')+`
   <p class="rs-info">${linked?'로그북에서 '+linked+'개 과제를 불러왔습니다. '+(reuse?'확인 후 이 반에 적용하세요.':'비어 있는 회차를 채워 주세요.'):reuse?'공통 과제 7개를 불러왔습니다. 그대로 적용하거나 이 반만 수정할 수 있습니다.':'처음 한 번만 7회차 과제를 입력하세요. 다음 정규반에서 그대로 불러옵니다.'}</p>
   <form id="rsPractice">
   ${reuse?'<details class="rs-reuse"><summary>7회차 내용 확인·수정</summary>':''}
   <div class="rs-fields">
   ${t.lessons.slice(0,7).map(({seq,subject},i)=>{
    const w=weeks[i];
    return `<div class="rs-week"><label for="rsText${i}">${seq}회 · ${esc(subject)}</label>
     <select aria-label="${seq}회 제출 형식" id="rsKind${i}">${kinds.map(([key,v])=>`<option value="${key}" ${w?.kind===key?'selected':''}>${v}</option>`).join('')}</select>
     <textarea id="rsText${i}" required maxlength="12000" rows="2" placeholder="매일 연습할 내용을 적어 주세요.">${esc(w?.prompt)}</textarea></div>`;
   }).join('')}
   </div>
   <label class="rs-check"><input type="checkbox" id="rsDefault" ${reuse||linked?'':'checked'}>${linked?'다른 반의 매일 과제 기본값으로도 저장 (로그북 양식은 유지)':reuse?'수정한 내용을 다음 반에도 사용할 공통 과제로 저장':'다음 반에도 사용할 공통 과제로 저장'}</label>
   ${reuse?'</details>':''}
   <p class="ac-meta">각 수업 다음 날부터 6일 중 평일 23:59 마감입니다. 지난 날짜는 제외됩니다. 이 반에는 한 번만 배정할 수 있습니다.</p>
   <button class="ac-primary rs-submit">이 반에 과제 적용</button></form>`;
  const editor=box.querySelector('.rs-reuse');
  if(editor){
   const update=()=>{editor.querySelector('summary').textContent='7회차 내용 확인·수정'+(editor.querySelector('input:checked')?' · 공통 저장':'');};
   editor.addEventListener('input',update);
   editor.addEventListener('invalid',()=>{editor.open=true;},true);
  }
  $('rsPractice').onsubmit=wrap(async()=>{
   const weeks=t.lessons.slice(0,7).map((_,i)=>({kind:$('rsKind'+i).value,prompt:$('rsText'+i).value.trim()}));
   const missing=weeks.findIndex(w=>!w.prompt);
   if(missing!==-1){if(editor)editor.open=true;status((missing+1)+'회 과제 안내를 입력해 주세요.',true);$('rsText'+missing).focus();return;}
   const share=$('rsDefault').checked;
   if(!confirm(t.title+'에 과제를 배정합니다. 배정 후에는 다시 적용할 수 없습니다.'+(reuse&&share?' 다음 반의 공통 과제도 변경됩니다.':'')))return;
   const result=await api('learn_start',{course_id:t.course_id,weeks,save_template:share,revision:tpl.revision});
   await load();status('평일 과제 '+result.count+'건을 배정했습니다.'+(share?' 다음 반의 공통 과제도 저장했습니다.':''));
   $('ctNotice').scrollIntoView({block:'nearest'});
  });
 }
 async function open(k,t,member){
  if(k==='feedback'){
   if(!Array.from($('acCourse').options).some(x=>x.value===t.course_id))throw Error('forbidden');
   await change('',t.course_id);return;
  }
  if(k==='roster')await roster(t,member);else await tasks(t);
  box.scrollIntoView({block:'start'});
 }
 return {panel,open,connectBooks};
};
