// 기존 수업의 제출·피드백 편집기와 같은 권한 / 같은 원문을 사용한다.
(()=>{
 'use strict';
 const $=id=>document.getElementById(id);
 const when=d=>d?.slice(5,10).replace('-','/')||'';
 const study=async name=>{try{const {data,error}=await MONC.sb.rpc(name);return error?null:data||[];}catch{return null;}};
 const link=(row,log)=>'study-room.html?'+new URLSearchParams({id:row.room_id,...(log?{tab:'log'}:{task:row.task_id})});
 let selected='',lastId='';
 window.MONC_LEARN=async({api,boot,desk,id,open,esc,date,guarded,labels,valid,record})=>{
  const hub=record?.host||$('learnHub');
  if(!hub)return;
  hub.hidden=true;hub.classList.remove('lr-regular');
  if(!record&&desk&&boot.usage_admin)usage();
  if(!record&&desk&&!boot.regular_courses.includes(id))return;
  let pending=false;
  const action=async fn=>{
   if(pending||!valid())return;
   pending=true;
   try{await fn();}catch(e){
    const msg={conflict:'다른 직원이 먼저 처리했습니다. 새로고침 후 확인해 주세요.',not_owner:'현재 연락 담당자만 기록할 수 있습니다.',follow_closed:'학생의 제출 여부 또는 담당자가 바뀌었습니다.',already_started:'이미 과제가 배정된 반입니다.',no_days:'배정 가능한 수업일이 없습니다.',incomplete_weeks:'1~7회차 안내와 제출 형식을 모두 확인해 주세요.'};
    if(valid()){
     const notice=hub.querySelector('[role=status]')||$('acMessage');
     notice.textContent=msg[e.message]||'저장하거나 불러오지 못했습니다. 권한과 연결을 확인해 주세요.';
     notice.scrollIntoView({block:'center'});
    }
   }finally{pending=false;}
  };
  const progress=p=>`<div class="lr-rate"><b>정상 제출률 ${p.rate==null?'집계 전':p.rate+'%'}</b><span>정상 ${p.normal} · 지각 ${p.late} · 미제출 ${p.missing}</span></div><progress value="${p.normal}" max="${p.total||1}" aria-label="정상 제출률"></progress>`;
  const bind=(q,fn)=>hub.querySelectorAll(q).forEach(b=>b.onclick=()=>action(()=>fn(b)));
  const openWork=b=>guarded(()=>open(b.dataset.taskId,b.dataset.enr));
  const panel=(body)=>{
   hub.hidden=false;
   hub.innerHTML=body+'<p role="status" class="ac-error"></p>';
   bind('[data-task-id]',openWork);
  };
  const bookButton=(id,text='승준로그북')=>window.MONC_BOOK?`<button class="bk-launch" data-book="${esc(id)}">${esc(text)}</button>`:'';
  const studentBooks=courses=>[
   ...(boot.adminBook?[{id:'admin-practice',title:'학생 화면으로 직접 써보기'}]:[]),
   ...(boot.preBook||boot.prePast?[{id:'waiting',title:boot.preBook?'정규반 과제북 열기':'반 배정 전 작성한 기록'}]:[]),
   ...(boot.logEligible?courses.filter(c=>c.track==='regular'):[])
  ];
  const gate=(rows,teacher=false)=>{
   if(!rows.length||!window.MONC_BOOK)return '';
   const entries=rows.map(x=>`<button type="button" data-book="${esc(x.id)}">${esc(teacher?x.name:x.title)} <span aria-hidden="true">›</span></button>`).join('');
   const title=!teacher&&rows[0].id==='admin-practice'?'관리자 연습용 기록은 내 계정에만 저장됩니다.':
    !teacher&&rows[0].id==='waiting'?(boot.preBook?'반 배정 전에 작성한 내용은 배정 후에도 이어집니다.':'이전에 작성한 내용을 확인하세요.'):teacher?'학생을 선택해 수업 기록을 여세요.':'수업 기록과 선생님 피드백을 확인하세요.';
   return `<section class="bk-gate"><h2>${!teacher&&boot.legacy?'수업 기록·피드백':'승준로그북'}</h2><p>${title}</p><div>${entries}</div></section>`;
  };
  const connectBook=(students=[])=>bind('[data-book]',b=>window.MONC_BOOK({api,esc,enrollment:b.dataset.book,students}));
  const archive=async(eid,name)=>{
   const [a,rooms,weekly]=await Promise.all([api('learn_archive',eid?{enrollment:eid}:{}),eid?[]:study('my_study_feedback'),
    eid?[]:Promise.resolve(MONC.sb.rpc('monstudy_weekly',{p_room:null,p_action:'archive',p_data:{}})).then(r=>r.error?null:r.data).catch(()=>null)]);
   if(!valid())return;
   const types={deck:'만능답변 10개 설계반',self:'자기이해 답변반',mock:'실전모의면접반',past:'기출문제풀이반'};
   const from=new URLSearchParams(location.search);
   const targeted=!eid&&(from.has('room')||from.has('week')||from.has('slot'));
   const selectedWeek=targeted
    ? weekly?.find(n=>n.room_id===from.get('room')&&n.week===Number(from.get('week'))&&(!from.get('slot')||n.slot===Number(from.get('slot'))))
    : weekly?.[0];
   const missing=targeted&&weekly&&!selectedWeek
    ? '<p class="lr-slab" role="status">'+(from.has('slot')?'선택한 카드에 저장된 기록이 없어요.':'이 스터디의 해당 주차에 저장된 기록이 없어요.')+'</p>' : '';
   const materialLink=(id,title)=>id?'<a href="answers.html?material='+encodeURIComponent(id)+'#materials">'+title+' ↗</a>':'';
   const mine=weekly?.length?`<details class="lr-fold" open><summary>몬스터디 · ${weekly.length}개 기록</summary>${weekly.map(n=>`<details name="weekly-records" class="lr-weekly-record" ${n===selectedWeek?'open':''}>
    <summary>${types[n.kind]} · ${n.week}주차${n.kind==='deck'?'<br>'+ (n.slot?String(n.slot).padStart(2,'0')+' ':'')+esc(n.topic):''}<small>${esc(date(n.updated_at))} · 나만 보기</small></summary>
    <p style="white-space:pre-wrap">${esc(n.content)}</p>${n.reflection?'<blockquote style="white-space:pre-wrap">'+(n.kind==='deck'?'선생님 피드백':'다음에 바꿀 점')+'<br>'+esc(n.reflection)+'</blockquote>':''}
    <div class="lr-links">${n.linked?'<a href="study-room.html?tab=weekly&amp;id='+encodeURIComponent(n.room_id)+'&amp;week='+n.week+(n.slot?'&amp;slot='+Number(n.slot):'')+'">주차 기록 열기 →</a>':''}
    ${materialLink(n.source_id,'참고한 소재')}${materialLink(n.saved_id,'저장한 소재')}</div></details>`).join('')}</details>`:weekly===null?'<p>몬스터디 기록을 불러오지 못했어요.</p>':'';
   const group=(title,rows)=>`<details class="lr-fold"><summary>${title} · ${rows.length}</summary>${rows.map(r=>`<article><small>${esc(r.course)} ${esc(date(r.at||r.submitted))}</small><h3>${esc(r.title)}</h3><p>${esc(r.body||r.draft||'파일 제출')}</p>${r.body&&r.draft&&r.draft!==r.body?'<p>작성 중 · '+esc(r.draft)+'</p>':''}${(r.feedback||[]).map(s=>'<blockquote>강사 피드백<br>'+esc(s)+'</blockquote>').join('')}</article>`).join('')||'<p>아직 기록이 없습니다.</p>'}</details>`;
   if(record)record.restore();
   panel(`<div class="lr-head"><h2>${eid?esc(name)+' · ':''}승준 아카이브</h2><button id="lrBack">돌아가기</button></div><div class="flight" id="flightArchive"></div>
    ${(a.books||[]).map(x=>bookButton(x.id,'승준로그북 · '+x.title)).join('')}
    ${missing}${mine}${group('수업 답변과 첨삭',a.classwork)}${group('개인 면접 답변',a.answers)}${group('경험 소재',a.stories)}
    ${eid?`<div class="lr-slab"><h3>강사 메모 · 학생 비공개</h3><form id="lrNotes"><label for="lrNote">강점, 보완점, 다음 지도 방향</label><textarea required maxlength="3000" id="lrNote"></textarea><button class="ac-primary">메모 저장</button></form>
    ${a.notes.map((n,i)=>`<article><small>${esc(n.author)} · ${date(n.at)} ${n.previous?' · 이전 기록':n.parent?' · 수정됨':''}</small><p>${esc(n.body)}</p>${n.mine&&!n.previous?`<button data-edit="${i}">수정</button>`:''}</article>`).join('')}</div>`:
    `<div class="lr-links"><a href="answers.html">승준노트 ↗</a><a href="sojae.html">소재 발굴 ↗</a></div><h3>스터디 피드백</h3>${rooms?.map(r=>`<a class="lr-item" href="${esc(link(r,true))}">${esc(r.room_title||r.title||'스터디 기록')} · ${Number(r.note_count)}건 →</a>`).join('')||(rooms?'받은 피드백이 없습니다.':'스터디 기록을 로드하지 못했습니다.') }<p>내가 쓴 글은 만료 후에도 남아요. 강사 피드백은 수강 기간에만 보이고 스터디 기록은 방별 열람 권한을 따라요.</p>`}`);
   connectBook();
   hub.scrollIntoView({block:'start'});
   window.MONC_FLIGHT?.archive($('flightArchive'),eid);
   if(desk)window.MONC_DESK_HISTORY?.open('archive',record?.restore||(()=>hub.openArchive?.(eid)));
   bind('#lrBack',()=>{if(desk&&window.MONC_DESK_HISTORY?.back('archive'))return;if(location.hash==='#archive')history.replaceState(null,'',location.pathname+location.search);return desk?teacher():student();});
   if(!eid)return;
   let parent=null;
   const note=$('lrNote');
   bind('[data-edit]',b=>{const n=a.notes[b.dataset.edit];parent=n.id;note.setCustomValidity('');note.value=n.body;$('lrNotes').querySelector('button').textContent='수정 이력 남기기';$('lrNote').focus();});
   note.oninput=()=>note.setCustomValidity('');
   $('lrNotes').onsubmit=e=>{
    e.preventDefault();
    const body=note.value.trim();
    if(!body){
     note.setCustomValidity('메모 내용을 입력해 주세요.');
     note.reportValidity();
     return;
    }
    action(async()=>{await api('learn_note',{enrollment:eid,parent,body});await archive(eid,name);});
   };
  };
  async function student(){
   if(lastId&&lastId!==id)selected=id;
   lastId=id;
   const [h,rooms]=await Promise.all([api('learn_home'),study('my_study_today')]);
   if(!valid())return;
   const hasPersonalBook=boot.adminBook||boot.legacy||boot.preBook||boot.prePast;
   if(!h.courses.length&&!boot.enrollments.length&&!hasPersonalBook)return;
   const legacy=boot.legacy?'<section class="bk-gate"><h2>승준로그북</h2><p>'+(boot.legacy===true?'기존 과제북과 선생님 피드백을 확인하고 이어 쓰세요.':'수강 중 이어 쓴 글을 확인하세요.')+'</p><div><button type="button" id="lrLegacy">'+(boot.legacy===true?'과제북 열기 · 이어쓰기':'내 기록 보기')+' <span>›</span></button></div></section>':'';
   if(hasPersonalBook&&!boot.enrollments.length)document.querySelectorAll('#acList > :is(label,select,#acTasks,.ac-actions)').forEach(n=>n.hidden=true);
   if(!h.courses.some(c=>c.id===selected))selected='';
   const draw=()=>{
    const shown=h.courses.filter(c=>!selected||selected===c.id);
    hub.classList.toggle('lr-regular',shown.some(c=>c.id===id));
    const tasks=shown.flatMap(c=>c.tasks.map(t=>({...t,eid:c.id,course:c.title})));
    const train=window.MONC_TRAINING;
    const voiceToday=new Set(train?shown.flatMap(c=>(c.training||[]).map(x=>x.task).filter(Boolean)):[]);
    const today=tasks.filter(t=>t.day===h.today&&!voiceToday.has(t.task_id));
    const feedback=tasks.filter(t=>t.published_at).sort((a,b)=>b.published_at.localeCompare(a.published_at)).slice(0,3);
    const item=(t,meta)=>`<button class="lr-item" data-task-id="${t.task_id}" data-enr="${t.eid}"><span><small>${esc(t.course)}</small>${esc(t.title)}</span><strong>${esc(meta)} ›</strong></button>`;
    panel(`${train?.student(shown)||''}${legacy}${gate(studentBooks(shown))}${h.courses.length?`<div class="lr-tabs"><button data-course="" aria-pressed="${!selected}">전체</button>${h.courses.map(c=>`<button data-course="${c.id}" aria-pressed="${selected===c.id}">${esc(c.title)}</button>`).join('')}</div>
    <div class="lr-day" ${voiceToday.size&&!today.length&&(selected||!rooms?.length)?'hidden':''}><div class="lr-head"><h2>${voiceToday.size?'다른 할 일':'오늘 할 일'}</h2><span>${when(h.today)} · 한국 시간</span></div>
    ${today.map(t=>item(t,t.submitted_at?labels[t.state]:t.deadline+' · '+labels[t.kind])).join('')||'<p>오늘 마감인 과제가 없어요.</p>'}
    ${!selected?(rooms?.map(r=>`<a class="lr-item" href="${esc(link(r,false))}"><span><small>스터디 · ${esc(r.room_title)}</small>${esc(r.task_title)}</span><strong>참여 ›</strong></a>`).join('')??'<p>스터디를 불러오지 못했어요.</p>'):''}</div>
    ${shown.map(c=>`<section class="lr-slab"><div class="lr-head"><h3>${esc(c.title)}</h3><span>${c.starts>h.today?'개강 전':'만료까지 '+Math.round((Date.parse(c.ends)-Date.parse(h.today))/86400000)+'일'}</span></div>
     <p>${c.next?`다음 수업 · ${when(c.next.day)} ${esc(c.time.slice(0,5))} · ${esc(c.next.subject)}<br>${c.next.seq}회차 / ${c.sessions||8}회 · ${c.next.teacher==='미배정'?'담당 미정':esc(c.next.teacher)+' 선생님'}`:(c.sessions||8)+'회 수업 종료 · 기록 열람 가능'}</p>
     ${c.track&&c.track!=='regular'?`<p>수강 만료일 · ${esc(c.ends)}</p>`:`${progress(c.progress)}
     <details><summary>회차별 제출 현황</summary>${Array.from({length:7},(_,i)=>{const rows=c.tasks.filter(t=>t.seq===i+1);return rows.length?`<div class="lr-head"><b>${i+1}회</b><span>정상 ${rows.filter(t=>t.submitted_at&&!t.late).length} · 지각 ${rows.filter(t=>t.late).length} · 미제출 ${rows.filter(t=>!t.submitted_at&&t.day<h.today).length}</span></div>`:'';}).join('')||'<p>배정된 연습이 없어요.</p>'}<small>정상 제출률은 마감이 지난 자동 과제로 계산해요.</small></details>`}</section>`).join('')}
     ${feedback.length?'<h3>최근 피드백</h3>'+feedback.map(t=>item(t,(Date.parse(h.today)-Date.parse(t.published_at)<604800000?'NEW · ':'')+when(t.day))).join(''):''}`:''}
     <div class="lr-links"><button id="lrArchive">승준 아카이브 →</button><a href="lab-shelf.html?shelf=airline">자료실 ↗</a></div>`);
    connectBook();
    bind('#lrLegacy',()=>window.MONC_LEGACY({api}));
    bind('#lrArchive',()=>archive());
    bind('[data-course]',b=>{selected=b.dataset.course;if(selected&&$('acEnrollment').value!==selected){$('acEnrollment').value=selected;$('acEnrollment').dispatchEvent(new Event('change'));}else draw();});
   };
   draw();
   if(location.hash==='#logbook'&&window.MONC_BOOK){
    const choices=studentBooks(h.courses);
    history.replaceState(null,'',location.pathname+location.search);
    if(legacy)await window.MONC_LEGACY({api});
    else if(!legacy&&choices.length===1)await window.MONC_BOOK({api,esc,enrollment:choices[0].id});
    else hub.querySelector('.bk-gate')?.scrollIntoView({block:'center'});
   }
  }
  function contact(row,i){
   const teachers=row.teachers||[],last=row.last_contact;
   return `<article class="lr-contact"><h3>${esc(row.student)} · ${row.tasks.length}건</h3>
    <small>${row.tasks.map(esc).join(' / ')}</small>
    ${last?`<p>최근 연락 · ${date(last.at)} ${esc(last.author)}<br>${esc(last.body)}</p>`:'<p>아직 연락 기록이 없습니다.</p>'}
    <label for="owner${i}">연락 담당</label><div class="lr-choose"><select id="owner${i}"><option value="">미배정</option>
     ${teachers.map(t=>`<option value="${t.id}" ${t.id===row.owner_id?'selected':''}>${esc(t.name)}</option>`).join('')}</select>
     <button data-assign="${i}">배정</button></div>
     ${row.mine?`<form data-log="${i}"><label for="call${i}">실제로 연락한 내용</label><textarea id="call${i}" maxlength="1000" required></textarea><button>연락 기록 남기기</button></form>`:''}</article>`;
  }
  async function teacher(){
   const d=await api('learn_class',{course_id:id});
   if(!valid())return;
   const own=d.queue.filter(q=>q.mine);
   const readers=d.term.track==='regular'?(d.book_students||d.students):[];
   panel(`${window.MONC_TRAINING?.teacher(d)||''}${gate(readers,true)}${d.term.track&&d.term.track!=='regular'&&!d.training_count?'<p>이 과정은 필요한 과제만 직접 등록합니다.</p>':`<div class="lr-day" ${d.training_count&&(d.book_linked||d.term.track!=='regular')&&!d.count&&!d.queue.length?'hidden':''}><div class="lr-head"><h2>${d.training_count?'과제 피드백':'매일 과제'}</h2><span>${d.training_count?'대기 '+d.queue.length+'건':d.count?(d.book_linked?'자동 배정 ':'총 ')+d.count+'건':d.book_linked?'제출 과제 없음':'배정 전'}</span></div>
    ${d.count||d.training_count&&d.queue.length?`<p>내 과목 피드백 대기 <b>${own.length}건</b> · 담당 반 전체 ${d.queue.length}건</p>
    ${own.slice(0,4).map(q=>`<button class="lr-item" data-task-id="${q.task}" data-enr="${q.id}">${esc(q.name)} · ${esc(q.subject)}<strong>${when(q.day)} ${q.late?'지각':''} ›</strong></button>`).join('')}`:
    d.book_linked?'<p>이 반은 로그북에만 과제를 표시합니다.</p>':d.simple&&window.MONC_REGULAR?`<a class="rs-open" href="academy-desk.html?course=${encodeURIComponent(id)}&amp;setup=tasks#term">과제 직접 설정 →</a>`:
    `<details><summary>1~7회차 자동 과제 설정</summary><form id="lrStart"><p>수업 다음 날부터 다음 수업 전날까지 평일마다 같은 과제를 냅니다. 휴강 주와 지난 날짜는 제외하고 8회 수업 종료 시 제출을 닫습니다.</p>
    ${d.term.lessons.slice(0,7).map(l=>`<div class="lr-week"><label for="kind${l.seq}">${l.seq}회 · ${esc(l.subject)}<small>${l.teacher==='미배정'?'담당 미정':esc(l.teacher)+' 선생님'}</small></label>
     <select id="kind${l.seq}"><option value="text">글</option><option value="audio">음성</option><option value="video">영상</option></select>
     <textarea id="prompt${l.seq}" required maxlength="12000" aria-label="${l.seq}회 과제 안내" placeholder="매일 연습할 내용을 적어 주세요."></textarea></div>`).join('')}
     <button class="ac-primary">이 반에 과제 배정</button></form></details>`}</div>`}
    <div class="lr-columns"><section><div class="lr-head"><h3>학생별 제출 현황</h3><span>${d.students.length}명</span></div>
    ${d.students.map((s,i)=>`<div class="lr-slab"><button class="lr-item" data-student="${i}">${esc(s.name)}<strong>아카이브 ›</strong></button>${d.term.track&&d.term.track!=='regular'?'':progress(s.progress)}</div>`).join('')||'<p>개강 후 수강생이 표시됩니다.</p>'}</section>
    <section id="follow"><div class="lr-head"><h3>어제 미제출</h3><span>모든 담당 반 · ${d.missing.length}명</span></div>
    <small>학생별로 한 명만 연락해 주세요. 자동 발송은 없습니다.</small>
    ${d.missing.map(contact).join('')||'<p>연락할 학생이 없습니다.</p>'}</section></div><h3>피드백 목록</h3>`);
   if(location.hash==='#follow')$('follow').scrollIntoView({block:'start'});
   connectBook(readers);
   window.MONC_TRAINING?.bind(hub,d,id,api,teacher,valid);
   hub.openArchive=eid=>{
    const s=d.students.find(row=>row.id===eid);
    if(s&&valid())return archive(s.id,s.name);
   };
   bind('[data-student]',b=>hub.openArchive(d.students[b.dataset.student].id));
   if($('lrStart'))$('lrStart').onsubmit=e=>{e.preventDefault();action(async()=>{
    const weeks=Array.from({length:7},(_,i)=>({prompt:$('prompt'+(i+1)).value.trim(),kind:$('kind'+(i+1)).value}));
    if(!confirm(d.term.title+'에 평일 과제를 일괄 배정합니다. 시작 후에는 다시 배정할 수 없습니다.'))return;
    await api('learn_start',{course_id:id,weeks});await teacher();
   });};
   const follow=async(i,body)=>{
    const row=d.missing[i],owner=body?d.me:$('owner'+i).value;
    if(!owner||(!body&&owner===row.owner_id))return;
    await api('learn_follow',{owner,member:row.member_id,body,revision:row.revision});
    await teacher();
   };
   bind('[data-assign]',b=>follow(b.dataset.assign));
   hub.querySelectorAll('[data-log]').forEach(form=>form.onsubmit=e=>{
    e.preventDefault();const i=form.dataset.log,body=$('call'+i).value.trim();
    if(body)action(()=>follow(i,body));
   });
  }
  function usage(){
   const box=$('learnUsage');
   box.hidden=!$('ctPanel').hidden;
   box.innerHTML='<details class="lr-fold"><summary>정규반 자료 이용 현황 · 최근 30일</summary><div></div></details>';
   const body=box.querySelector('div');
   box.querySelector('details').ontoggle=async e=>{
    if(!e.target.open)return;
    body.textContent='집계 중…';
    await guarded(async()=>{
     const u=await api('learn_usage');
     body.innerHTML=`<p>기간 내 수강생 ${u.total}명 기준 · 이용자 수 순</p>`+u.items.map(r=>`<details><summary>${esc(r.title)} · ${r.readers}명 (${r.rate??0}%) · ${r.hits}회</summary><div></div></details>`).join('');
     body.querySelectorAll('details').forEach((el,i)=>el.ontoggle=()=>{if(el.open)guarded(async()=>{
      const r=await api('learn_usage',{resource:u.items[i].id});
      el.querySelector('div').innerHTML=r.detail.map(x=>`<p>${date(x.at)} · ${esc(x.name)} · ${x.kind==='view'?'열람':'다운로드'}</p>`).join('')||'이용 기록이 없습니다.';
     });});
    });
   };
  }
  if(record)return archive(record.eid,record.name);
  await action(()=>desk?teacher():location.hash==='#archive'?archive():student());
 };
})();
