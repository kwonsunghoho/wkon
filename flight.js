// 공고는 기존 채용 캘린더의 공개 데이터만, 개인 기록은 사용자 권한 RPC로만 받는다.
(()=>{
 'use strict';
 const $=id=>document.getElementById(id);
 const esc=s=>String(s??'').replace(/[&<>"']/g,k=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[k]));
 const airlines={kal:'대한항공',asiana:'아시아나항공',jinair:'진에어',jejuair:'제주항공',twayair:'트리니티항공',airbusan:'에어부산',airseoul:'에어서울',eastarjet:'이스타항공',airpremia:'에어프레미아',aerok:'에어로케이'};
 const air=r=>esc(airlines[r.airline]||r.airline);
 const status={waiting:'결과 대기',pending:'인증 대기',verified:'합격 인증 완료',retry:'다시 제출',failed:'불합격'};
 const labels={day:'면접 날짜',time:'시각',place:'장소',team:'면접 조'};
 const fmt=d=>d?.slice(5).replace('-','.')||'';
 const schedule=x=>Object.keys(labels).map(k=>esc(x?.[k])).filter(Boolean).join(' · ');
 const phases=r=>r.stages.filter(s=>!['result','intake'].includes(s.key));
 const api=async(action,p={})=>{
  const {data,error}=await MONC.sb.rpc('flight_api',{action,p});
  if(error)throw error;return data;
 };
 const err=e=>({stage_order:'불합격 이후 전형은 등록할 수 없어요. 이전 결과를 먼저 확인하세요.',conflict:'다른 화면에서 변경된 기록이에요. 다시 열어 주세요.',not_current:'현재 수강 기간을 확인해 주세요.',season_closed:'결과 입력 기간이 종료됐어요.',private_question:'질문에서 연락처, 번호, 주소를 제거하거나 길이를 확인해 주세요.',empty_questions:'공유할 질문을 한 줄에 하나씩 입력해 주세요.',duplicate_question:'이미 선별한 질문입니다.',forbidden:'담당 권한이 필요합니다.',need_reason:'재제출이 필요한 이유를 적어 주세요.',has_result:'이미 전형 결과가 있어 미지원으로 바꿀 수 없습니다.',bad_image:'사진을 읽지 못했어요. PNG나 JPG 파일을 선택해 주세요.'})[e.message]||'처리하지 못했어요. 내용을 확인한 뒤 다시 시도해 주세요.';
 function work(root,fn){
  return async e=>{
   e?.preventDefault();if(root.getAttribute('aria-busy')==='true')return;
   root.setAttribute('aria-busy','true');
   const msg=root.querySelector('[role=status]');if(msg)msg.textContent='';
   try{await fn(e);}catch(error){if(msg){msg.textContent=err(error);msg.scrollIntoView({block:'center'});}}
   finally{root.removeAttribute('aria-busy');}
  };
 }
 const bind=(root,q,fn)=>root.querySelectorAll(q).forEach(el=>el.onclick=work(root,()=>fn(el)));
 const title=(t,s='')=>`<div class="fl-head"><h2>${t}</h2>${s?`<span>${s}</span>`:''}</div>`;
 const entryOf=r=>mine.entries.find(e=>e.round===r.id);
 const required=e=>!e||e.applied&&(!e.outcomes.length||e.outcomes.some(x=>x.status==='retry'));
 const summary=e=>!e?'지원 여부 등록':!e.applied?'미지원':!e.outcomes.length?'결과 등록':e.outcomes.some(x=>x.status==='retry')?'다시 제출':status[e.outcomes[0].status];
 let rounds=[],mine={entries:[]},signed=false,dialog;
 const board=$('flightBoard');
 const heading=r=>`<small>${air(r)}</small><b>${esc(r.title)}</b>`;
 const site=r=>`<a target="_blank" rel="noopener noreferrer" href="${esc(r.official_url)}">공식 공고 ↗</a>`;
 function renderBoard(){
  if(!board)return;
  const home=board.dataset.page==='home';
  const focused=location.hash==='#flightBoard'&&!home;
  board.hidden=!rounds.length&&(home||(!mine.entries.length&&!focused&&!mine.eligible));if(board.hidden)return;
  if(!rounds.length&&!mine.entries.length){
   board.innerHTML=title('나의 지원 관리')+'<p>현재 진행 중인 채용 공고가 없습니다. 새 공고가 열리면 이곳에서 지원 여부와 결과를 기록할 수 있어요.</p>';
   return;
  }
  const left=mine.eligible?rounds.filter(r=>required(entryOf(r))).length:0;
  board.innerHTML=title(home?'항공사 채용':'나의 지원 관리',left?'입력 필요 '+left+'건':'')+
   (left&&!home?'<p class="fl-note">재학생은 지원 여부와 전형 결과를 남겨 주세요. 지원하지 않았다면 미지원을 선택하세요.</p>':'')+
   `<div class="fl-grid">${rounds.map((r,i)=>{
    const app=r.stages.find(x=>x.key==='apply'),entry=entryOf(r),until=app.end||app.start;
    return `<article class="fl-card"><div class="fl-head"><strong>${air(r)}</strong><span>접수 마감 ${fmt(until)} ${esc(app.time)}</span></div><h3>${esc(r.title)}</h3>
     <p class="fl-timing">${r.stages.slice(0,3).map(x=>'<span>'+esc(x.name)+' '+fmt(x.start)+'</span>').join('')}</p>
     <div class="fl-actions">${site(r)}<button class="fl-primary" data-season="${i}">${(mine.eligible||entry?.applied)?summary(entry):'일정·지원 관리'} ›</button></div></article>`;
   }).join('')}</div>`+(!home?historyView(mine.entries):'');
  bind(board,'[data-season]',b=>show(rounds[+b.dataset.season]));
 }
 function historyView(entries){
  return entries.length?`<details class="fl-fold"><summary>지원 기록 · ${entries.length}건</summary>${entries.map(e=>`<article>${heading(e)}<p>${e.applied?'지원 완료':'미지원'}</p>${e.outcomes.map(x=>`<p><b>${esc(x.stage)} · ${status[x.status]}</b><br>${schedule(x.interview)}${x.recall?'<br>'+esc(x.recall):''}</p>`).join('')}</article>`).join('')}</details>`:'';
 }
 async function refresh(){
  if(signed)mine=await api('mine');
  renderBoard();
 }
 function modal(){
  if(!dialog){
   dialog=document.createElement('dialog');dialog.className='flight fl-dialog';dialog.setAttribute('aria-label','전형 일정과 지원 기록');document.body.append(dialog);
   dialog.onclose=()=>dialog.replaceChildren();
  }
  if(!dialog.open)dialog.showModal();
  return dialog;
 }
 async function show(r,chosen){
  const box=modal(),e=entryOf(r),stages=phases(r);
  const s=stages.find(x=>x.name===chosen)||stages.find(x=>e?.outcomes.some(o=>o.stage===x.name&&o.status==='retry'))||stages.find(x=>x.name===e?.outcomes[0]?.stage)||stages[0];
  const o=e?.outcomes.find(x=>x.stage===s.name);
  const payload={round:r.id,stage:s.name,revision:o?.revision||0};
  const locked=['verified','pending'].includes(o?.status);
  box.innerHTML=`<div class="fl-head"><h2>${air(r)}</h2><button data-close>닫기 ×</button></div><h3>${esc(r.title)}</h3>
   <ol class="fl-path">${r.stages.map(x=>`<li><b>${esc(x.name)}</b><span>${fmt(x.start)}${x.end&&x.end!==x.start?' – '+fmt(x.end):''} ${esc(x.time)}</span>${x.note?'<small>'+esc(x.note)+'</small>':''}</li>`).join('')}</ol>
   ${r.note?'<p>'+esc(r.note)+'</p>':''}
   <div class="fl-actions">${site(r)}${!signed?'<a href="login.html?returnTo=mypage.html">로그인 후 기록 →</a>':!mine.eligible?(e?.applied?'수강 중 지원한 공고의 결과를 등록할 수 있어요.':'현재 재학생만 새로 지원할 수 있어요.'):`${e?.applied?'<strong>지원 완료</strong>':'<button data-entry="applied" class="fl-primary">지원 완료</button>'}${!e?.applied&&e?'미지원':!e?.outcomes.length?'<button data-entry="skip">미지원</button>':''}`}</div>
   ${e?.applied?`<hr><label>결과를 남길 전형<select id="flStage">${stages.map((x,i)=>`<option value="${i}" ${x===s?'selected':''}>${esc(x.name)} · ${status[e.outcomes.find(o=>o.stage===x.name)?.status]||'미입력'}</option>`).join('')}</select></label>
    ${o?.reason?'<p class="fl-note">'+esc(o.reason)+'</p>':''}
    ${locked?`<p class="fl-note">${status[o.status]} ${schedule(o.interview)}</p>`:`<div class="fl-actions"><button data-out="waiting">결과 대기</button><button data-out="failed">불합격</button><button data-proof class="fl-primary">합격 인증</button></div>
     <form id="flProof" hidden><p>합격 안내 화면을 올려 주세요. 이름·연락처 등 불필요한 정보는 가려 주세요. 기기에서 문자를 읽고, 제출하면 수업 운영 담당자가 확인합니다. 캡처는 인증 대기 중 최대 30일, 검토 후 30일간 비공개 보관합니다. 홍보에 사용하지 않습니다.</p>
     <label>합격 캡처 · JPG, PNG, WebP 15MB 이하<input type="file" id="flFile" accept="image/jpeg,image/png,image/webp" required></label><p id="flScan" aria-live="polite"></p><button disabled class="fl-primary">인증 요청</button></form>`}
    ${o?`<details class="fl-fold"><summary>내 면접 복기${o.recall?' · 저장됨':''}</summary><form id="flRecall"><label>나만 보는 메모<textarea maxlength="5000" name="memo">${esc(o.recall)}</textarea></label>
     <label class="fl-check"><input type="checkbox" name="agree" ${o.consent?'checked':''}>질문만 익명으로 기출 자료에 사용하는 데 동의합니다. 선택 사항입니다.</label>
     <label id="flQuestions" ${o.consent?'':'hidden'}>공유할 질문만 한 줄씩 입력하세요. 이름, 소속, 개인 사례는 빼 주세요.<textarea name="questions" maxlength="3600">${esc(o.questions)}</textarea></label>
     <p>체크를 해제하고 저장하면 공개된 질문도 내려갑니다.</p><button>복기 저장</button></form></details>`:''}`:''}
    <p role="status"></p>`;
  box.querySelector('[data-close]').onclick=()=>box.close();
  async function save(a,p){
   await api(a,p);await refresh();
   if(box.open)await show(r,s.name);
  }
  bind(box,'[data-entry]',b=>save('entry',{round:r.id,status:b.dataset.entry,revision:e?.revision||0}));
  if($('flStage'))$('flStage').onchange=ev=>show(r,stages[+ev.target.value].name);
  bind(box,'[data-out]',b=>save('result',{...payload,status:b.dataset.out}));
  bind(box,'[data-proof]',()=>{$('flProof').hidden=false;$('flFile').focus();});
  if($('flProof')){
   const file=$('flFile'),scan=$('flScan'),submit=$('flProof').querySelector('button');
   let photo=null,seq=0;
   file.onchange=async()=>{
    const key=++seq;photo=null;submit.disabled=true;scan.textContent='기기에서 이미지 확인 중…';
    try{
     const ocr=await import('./flight-ocr.mjs?v=5');
     const result=await ocr.extract(file.files[0],Object.values(airlines),r.stages.map(x=>x.name));
     if(key!==seq||!file.isConnected)return;
     photo=result;
     scan.textContent=[result.airline,result.stage,result.result,...Object.values(result.interview)].filter(Boolean).join(' · ')||'읽기 어려운 캡처입니다. 담당자가 원본을 확인합니다.';
     if((result.airline&&result.airline!==airlines[r.airline])||result.result==='불합격')scan.textContent+=' · 선택한 공고와 결과를 다시 확인해 주세요.';
     submit.disabled=false;submit.scrollIntoView({block:'nearest'});
    }catch{scan.textContent=err({message:'bad_image'});}
   };
   $('flProof').onsubmit=work(box,()=>photo&&save('result',{...payload,status:'pending',jpeg:photo.jpeg,interview:photo.interview,detected:{airline:photo.airline,stage:photo.stage,result:photo.result}}));
  }
  const form=$('flRecall');
  if(form){
   form.elements.agree.onchange=()=>{$('flQuestions').hidden=!form.elements.agree.checked;};
   form.onsubmit=work(box,()=>save('recall',{...payload,recall:form.elements.memo.value,consent:form.elements.agree.checked,questions:form.elements.questions.value}));
  }
 }
 let version=0;
 async function admin(rows){
  const root=$('flightAdmin');if(!root)return;
  const list=rows.filter(r=>r.track_results||r.official_url);
  const id=$('flSelect')?.value;
  root.innerHTML=title('지원·전형 결과')+(list.length?`<label>시즌 · 항공사<select id="flSelect">${list.map((r,i)=>`<option value="${r.id}" ${id===r.id?'selected':''}>${esc(r.started_on.slice(0,7))} · ${air(r)} · ${esc(r.title)}</option>`).join('')}</select></label>
   <div id="flStats"></div><p role="status"></p>`:'<p>아래에서 공식 공고 주소와 접수 마감을 넣고 ‘지원 관리 시작’과 ‘공개’를 선택하세요.</p>');
  if(!list.length){
   try{
    const info=await api('overview');
    if(!$('flSelect'))root.insertAdjacentHTML('afterbegin','<div class="fl-note"><b>현재 입력 대상 '+Number(info.eligible)+'명</b> · 진행 중인 공고 없음</div>');
   }catch{ /* 통계 권한이 없으면 공고 등록 안내만 유지한다. */ }
   return;
  }
  async function load(){
   const key=++version,r=list.find(x=>x.id===$('flSelect').value);
   const body=$('flStats'),stage=body.querySelector('#flFilter')?.value||'',group=body.querySelector('#flGroup')?.value||'';
   const d=await api('stats',{round:r.id,stage,group});
   if(key!==version)return;
   const options=(values,selected)=>values.map(x=>`<option ${x===selected?'selected':''}>${esc(x)}</option>`).join('');
   body.innerHTML=`<div class="fl-pair"><label>전형<select id="flFilter"><option value="">최신 결과</option>${options(phases(r).map(x=>x.name),stage)}</select></label>
   <label>과정<select id="flGroup"><option value="">전체 과정</option>${options(d.groups,group)}</select></label></div>
   <div class="fl-metrics">${[['대상',d.total+'명'],['지원',d.applied+'명'],['입력 완료',d.done==null?'—':d.done+'%'],['합격률',d.rate==null?'—':d.rate+'%']].map(([k,v])=>`<div>${k}<b>${v}</b></div>`).join('')}</div>
   <p>인증 합격 ${d.passed}　불합격 ${d.failed}　인증 대기 ${d.pending}　결과 대기 ${d.waiting}　미지원 ${d.skipped}</p>
   <small>합격률은 선택한 전형의 인증 합격과 불합격만 집계합니다. 이전 전형에서 불합격한 사람은 다음 전형에서 제외합니다. 결과 대기와 인증 대기는 입력한 것으로 봅니다.</small>
   <details class="fl-fold"><summary>미입력 ${d.missing+d.no_result}명 · 재제출 ${d.retry}명</summary>${d.people.map(x=>`<p>${esc(x.name)} · ${x.groups.map(esc).join(', ')}</p>`).join('')||'<p>미입력이 없습니다.</p>'}</details>
   <details class="fl-fold" id="flQueue"><summary>이 공고의 합격 인증 대기 · ${d.pending_rows.length}건</summary>${d.pending_rows.map((x,i)=>`<article><b>${esc(x.name)} · ${esc(x.stage)}</b><p>${esc(x.at.slice(0,10))} · ${x.detected?.airline===airlines[r.airline]&&x.detected?.stage===x.stage&&x.detected?.result==='합격'&&x.interview?.time&&x.interview?.day?'판독 일치 · 최종 확인':'원문 대조 필요'}</p><button data-check="${i}">캡처 확인</button></article>`).join('')||'<p>확인할 캡처가 없습니다.</p>'}</details>
   ${d.editor?`<details class="fl-fold"><summary>기출 검수 · ${d.questions.length}건</summary><p>이름·소속이나 특정할 수 있는 사례를 빼고 정확성, 중복을 확인하세요. 공개하면 자료실에서 회원이 볼 수 있습니다.</p>
   ${d.questions.map((q,i)=>`<article><label>${esc(q.stage)} · ${{published:'공개 중',excluded:'제외',pending:'검토 대기'}[q.decision]}<textarea id="fq${i}" maxlength="350">${esc(q.edited||q.body)}</textarea></label>
    <div class="fl-actions"><button data-q="${i}" data-to="excluded">제외</button><button data-q="${i}" data-to="published" class="fl-primary">자료실에 공개</button></div></article>`).join('')}</details>`:''}`;
   window.MoncPromo?.mount(body,r,airlines[r.airline],phases(r),stage);
   $('flFilter').onchange=$('flGroup').onchange=work(root,load);
   bind(root,'[data-q]',async b=>{
    const q=d.questions[b.dataset.q];
    if(b.dataset.to==='published'&&!confirm('개인정보와 중복을 확인했나요? 이 질문을 자료실에 공개합니다.'))return;
    await api('curate',{round:r.id,id:q.id,decision:b.dataset.to,question:$('fq'+b.dataset.q).value,prior:q.decision});await load();const reviewed=$('flStats').querySelector('[data-q]');if(reviewed)reviewed.closest('details').open=true;
   });
   bind(root,'[data-check]',async b=>{
    const x=d.pending_rows[b.dataset.check],ref={id:x.id,revision:x.revision};
    const proof=await api('proof',ref);
    if(!proof.image)throw Error('photo_required');
    const box=modal();
    box.innerHTML=`<div class="fl-head"><h2>합격 인증</h2><button data-close>닫기 ×</button></div>
     <h3>${air(r)} · ${esc(x.stage)} · ${esc(x.name)}</h3><p>인식 결과 · ${Object.values(x.detected||{}).map(esc).join(' / ')||'확인 필요'}</p>
     <img alt="비공개 합격 캡처" class="fl-image"><p>항공사와 전형, 합격 여부를 대조하세요. 확인할 수 없는 일정은 비워 두세요.</p>
     <form id="flConfirm"><div class="fl-pair">${Object.keys(labels).map(k=>`<label>${labels[k]}<input name="${k}" type="${k==='day'?'date':k==='time'?'time':'text'}" value="${esc(x.interview[k])}" maxlength="${k==='team'?20:100}"></label>`).join('')}</div>
     <label>재제출 사유<input name="reason" maxlength="200" placeholder="다시 제출을 요청할 때만 입력"></label>
     <div class="fl-actions"><button value="retry">재제출 요청</button><button value="verified" class="fl-primary">합격 인증 완료</button></div></form><p role="status"></p>`;
    box.querySelector('img').src='data:image/jpeg;base64,'+proof.image;
    box.querySelector('[data-close]').onclick=()=>box.close();
    $('flConfirm').onsubmit=work(box,async e=>{
     const result=e.submitter?.value;if(!result)return;
     const {reason,...interview}=Object.fromEntries(new FormData(e.target));
     if(result==='verified'&&!confirm('선택한 공고와 전형의 합격을 확인했고 통계에 반영합니다.'))return;
     await api('decide',{...ref,status:result,reason,interview});box.close();await load();
    });
   });
  }
  $('flSelect').onchange=work(root,()=>{$('flStats').replaceChildren();return load();});
  await work(root,load)();
 }
 function growth(rows){
  if(!rows.length)return '';
  return title('월간 성장 리포트')+rows.map((r,i)=>{
   const {tasks:t,activity:a,reviews}=r.data;
   const delta=r.previous_rate!=null&&t.rate!=null?t.rate-r.previous_rate:null;
   const notes=reviews.flatMap(x=>x.text.split(/\n|(?<=[.!?])\s+/)).map(s=>s.trim()).filter(Boolean);
   const evidence=re=>[...new Set(notes.filter(x=>re.test(x)))].slice(0,2).map(x=>esc(x.replace(/^(강점|잘한 점|개선점|보완점|다음 연습)\s*[·:：–-]\s*/,'').trim())).join(' ');
   const plus=evidence(/^(?:강점|잘한 점)/);
   const improve=evidence(/^(?:개선|보완)/);
   const next=evidence(/^(?:다음|연습)/);
   const video=reviews.filter(x=>x.kind==='video');
   const summaryVideo=video.length>=2?`<p>처음 · ${esc(video.at(-1).text)}</p><p>최근 · ${esc(video[0].text)}</p>`:'<p>비교할 영상 피드백이 두 건 미만이에요.</p>';
   return `<details class="fl-fold" ${i===0?'open':''}><summary>${esc(r.title)} · ${r.month}개월차</summary>
    <small>${r.start} – ${r.end} · 개강일 기준</small>
    <div class="fl-metrics"><div>정상 제출률<b>${t.rate==null?'—':t.rate+'%'}</b></div><div>제출<b>${a.submissions}건</b></div><div>피드백<b>${a.feedback}건</b></div><div>스터디<b>${a.study}건</b></div></div>
    ${t.total?`<p>정상 ${t.normal} · 지각 ${t.late} · 미제출 ${t.missing}${delta===null?'':' · 전월 대비 '+(delta>0?'+':'')+delta+'%p'}</p>`:''}
    <p>면접 답변 ${a.answers} · 소재 ${a.stories} · 첨삭 ${a.edits} · 스터디 피드백 ${a.study_notes}</p>
    ${r.data.summary?`<article><b>이달의 AI 종합</b><p>${esc(r.data.summary)}</p></article>`:''}<article><b>선생님이 남긴 말</b>
    ${plus?'<p>강점 · '+plus+'</p>':''}${improve?'<p>보완할 점 · '+improve+'</p>':''}
    ${!plus&&!improve?'<p>강점이나 보완점을 따로 확인할 기록이 없어요.</p>':''}
    <b>영상 변화 · 제출 ${a.videos}건</b>${summaryVideo}
    <b>다음 연습</b><p>${next||(reviews.length?'최근 피드백에서 한 문장을 골라 다음 답변에 반영해 보세요.':'이번 달 작성한 기록에서 다시 연습할 답변을 한 개 골라 보세요.')}</p></article>
    ${reviews.length?`<details><summary>공개 피드백 전체 보기</summary>${reviews.map(x=>`<article><small>${esc(x.title)}</small><p>${esc(x.text)}</p></article>`).join('')}</details>`:''}
   </details>`;
  }).join('');
 }
 async function archive(el,enrollment){
  try{
   const [reports,history]=await Promise.all([api('growth',{enrollment}),enrollment?null:api('mine')]);
   el.innerHTML=growth(reports)+(history?historyView(history.entries)+'<a href="mypage.html#flightBoard">나의 지원 관리 →</a>':'');
   el.hidden=!el.innerHTML;
  }catch{el.textContent='성장 기록을 불러오지 못했어요.';}
 }
 window.MONC_FLIGHT={admin,archive};
 async function init(){
  if(!board&&!$('flightLibrary'))return;
  const identity=MONC.getSession();
  if($('flightLibrary'))signed=!!(await identity);
  if($('flightLibrary')){
   if(!signed)return;
   const rows=await api('library');
   if(rows.length){
    $('flightLibrary').hidden=false;
    $('flightLibrary').innerHTML=`<details class="fl-fold"><summary>검수한 면접 기출 · ${rows.length}문항</summary>${rows.map(q=>`<article><small>${air(q)} · ${esc(q.title)} · ${esc(q.stage)}</small><p>${esc(q.question)}</p></article>`).join('')}</details>`;
   }
   return;
  }
  const [res,session]=await Promise.all([MONC.sb.from('recruit_rounds').select('id,airline,title,started_on,official_url,stages,note').eq('published',true).eq('track_results',true).order('started_on',{ascending:false}),identity]);
  signed=!!session;
  if(res.error)throw res.error;
  rounds=res.data||[];
  if(board.dataset.page==='home'&&!rounds.length){window.moncHomeMeasured?.('jobs',board);return;}
  renderBoard();
  if(board.dataset.page==='home')window.moncHomeMeasured?.('jobs',board);
  if(signed)await refresh();
  if(board.dataset.page==='my'){
   const focus=()=>{
    if(location.hash!=='#flightBoard')return;
    renderBoard();
    if(board.offsetWidth)board.scrollIntoView({block:'start'});
    else {
     const observer=new ResizeObserver(()=>{
      if(!board.offsetWidth)return;
      observer.disconnect();
      if(location.hash==='#flightBoard')board.scrollIntoView({block:'start'});
     });
     observer.observe(board);
    }
   };
   window.addEventListener('hashchange',focus);focus();
  }
 }
 init().catch(()=>{if(board?.dataset.page==='home')document.documentElement.classList.remove('pending-jobs');if(board?.dataset.page==='my'){board.hidden=false;board.textContent='지원 기록을 불러오지 못했어요. 잠시 후 다시 확인해 주세요.';}});
})();
