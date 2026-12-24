// 업무 화면과 동일한 권한·재시도·모달을 공유한다.
globalThis.MONC_CENTER=function({S,U,$,E,name,stamp,api,write,show,run,refresh,button,select,empty}){

 let tab='mine',span='month',day=U.today(),lib,report;
 const days='일월화수목금토',roles={none:'업무용',all:'전 직원',teach:'수업',plan_class:'편성',register:'학생 등록',consult:'상담',card:'카드',transfer:'이체',refund:'환불',personnel:'인사',finance:'재무',mvp:'성과 관리',assign_all:'팀 배정',assign_one:'지정 배정'};
 const guide=id=>lib.guides.find(g=>g.id===id);
 const staff=()=>S.staff.filter(s=>s.active&&s.member_id&&s.work);
 const names=rows=>rows.map(s=>[s.id,s.name]);
 const action=(text,k,id='',primary=false)=>button(text,`data-center="${k}" data-key="${E(id)}" class="${primary?'primary':''}"`);
 const row=(title,meta,end='')=>`<div class="oc-line"><div><strong>${E(title)}</strong><small>${E(meta)}</small></div>${end}</div>`;
 const tabs=(items,v,k)=>`<div class="oc-switch">${items.map(([id,t])=>button(t,`data-center="${k}" data-key="${id}" aria-pressed="${id===v}"`)).join('')}</div>`;
 const card=(title,html,extra='')=>`<section class="oc-block"><header><h3>${E(title)}</h3>${extra}</header>${html}</section>`;
 const meta=(t)=>`<p class="ops-caption">${E(t)}</p>`;
 function load(){
  const jobs=[];
  if(['work','learn','report','today','calendar'].includes(S.tab))jobs.push(api('work_library').then(x=>lib=x));
  if(S.tab==='report')jobs.push(api('work_report',{span,day}).then(x=>report=x));
  return jobs;
 }
 const types=()=>lib.guides.map(g=>[g.id,`${g.title} · ${g.weight}점`]);
 function fields(){
  return `<div class="ops-fields">${select('업무 유형 · 매뉴얼 자동 연결','wfGuide',[['','일반 업무 · 1점'],...types()])}<label hidden>세부 업무로 연결<select id="wfRoot"></select></label></div>`;
 }
 function filterRoot(chosen,scope){
  const el=$('#wfRoot'),prev=el.value;
  const roots=S.items.filter(i=>chosen.length===1&&i.assignee_id===chosen[0]&&i.type==='task'&&!i.credit_root&&i.visibility===scope&&!i.archived_at);
  el.parentElement.hidden=!roots.length;
  el.replaceChildren(new Option('독립 업무', ''),...roots.map(i=>new Option(i.title+' · 추가 점수 없음',i.id,false,i.id===prev)));
 }
 const values=()=>({guide_id:$('#wfGuide').value,credit_root:$('#wfRoot').value});
 function attachment(w){
  return `<div class="oc-attach">${w.guide_id?action('배정 매뉴얼 v'+w.guide_version,'snapshot',w.guide_id+':'+w.guide_version):''}${meta(w.credit_root?'원업무에 포함 · 별도 점수 없음':(w.weight||1)+'점'+(w.voluntary?' · 자발 업무는 승인 후 반영':''))}</div>`;
 }
 function info(g){
  return `<div class="oc-text">${meta('버전 '+g.version+' · '+roles[g.audience]+' · '+g.weight+'점')}<p>${E(g.instructions)}</p>${g.caution?`<aside>${E(g.caution)}</aside>`:''}
   ${['resource','video'].map((key,i)=>g[key]?.startsWith('https://')?`<a target="_blank" rel="noopener noreferrer" href="${E(g[key])}">${i?'교육 영상':'참고 자료'} ↗</a>`:'').join('')}</div>`;
 }
 function openGuide(id){
  const g=guide(id);
  show(g.title,info(g)+`<ol>${g.steps.map(t=>`<li>${E(t)}</li>`).join('')}</ol><div class="ops-actions">${action('버전 이력','versions',id)}${lib.personnel||g.author_id===S.me?action('수정','edit',id,true):''}</div>`);
 }
 async function versions(key){
  const [id,v]=key.split(':'),{items}=await api('work_versions',{id});
  const html=items.filter(i=>!v||i.version===+v).map(i=>`<details open><summary>v${i.version} · ${i.editor?E(name(i.editor)):'기본 매뉴얼'} · ${stamp(i.created_at)}</summary>${info(i.snapshot)}<ol>${i.snapshot.steps.map(t=>`<li>${E(t)}</li>`).join('')}</ol></details>`).join('');
  show(v?'배정 당시 매뉴얼':'버전 이력',html||empty('이력을 찾지 못했습니다.'));
 }
 function form(title,body,cta,rpc,data){
  show(title,`<form class="ops-form" id="ocForm">${body}<button class="primary">${E(cta)}</button></form>`);
  $('#ocForm').onsubmit=e=>{e.preventDefault();const fd=new FormData(e.target);run(()=>write('work_'+rpc,data(Object.fromEntries(fd),fd)));};
 }
 function edit(g={}){
  const skip=['consult','card','transfer','refund'];
  form(g.id?'매뉴얼 수정':'매뉴얼 등록',`${meta('전 직원이 열람합니다. 개인·급여·거래 정보는 제외해 주세요.')}
   <label>제목<input name="title" required maxlength="100" value="${E(g.title)}"></label>
   <label>업무 방법<textarea name="instructions" required maxlength="10000">${E(g.instructions)}</textarea></label>
   <label>주의 사항<textarea name="caution" maxlength="4000">${E(g.caution)}</textarea></label>
   <label>확인 항목 · 한 줄에 하나씩<textarea name="steps" required>${E(g.steps?.join('\n'))}</textarea></label>
   <label>자료 링크<input type="url" placeholder="https://" name="resource" value="${E(g.resource)}"></label>
   <label>영상 링크<input type="url" placeholder="https://" name="video" value="${E(g.video)}"></label>
   ${lib.personnel?`<div class="ops-fields">${skip.includes(g.audience)?meta('직무 교육 · '+roles[g.audience]):select('자동 배정 대상','ocRole',Object.entries(roles).filter(([k])=>!skip.includes(k)),g.audience)}${select('기본 점수','ocWeight',['1','3','5'].map(v=>[v,v+'점']),String(g.weight))}</div>`:''}`,'매뉴얼 저장','guide',d=>({...d,guide_id:g.id,version:g.version,steps:d.steps.split('\n').map(t=>t.trim()).filter(Boolean),audience:$('#ocRole')?.value,weight:$('#ocWeight')?.value}));
 }
 const waiting=l=>!l.completed&&l.submitted_at&&l.version===guide(l.guide_id).version;
 function learn(idx){
  const l=lib.learning[idx],g=guide(l.guide_id),own=l.staff_id===S.me,sign=!own&&l.can_sign&&waiting(l)&&l.critical;
  const html=info(g)+meta(name(l.staff_id)+' · '+(l.completed?'이수 완료':l.critical?'첫 이수 후 선임자 승인 1회':'본인 확인으로 완료'));
  const payload=()=>({target:l.staff_id,guide_id:g.id,grant_key:l.grant_key,version:g.version,checked:g.steps});
  if(!own||l.completed||waiting(l)){
   const summary=html+`<ul>${g.steps.map(t=>`<li>${E(t)}</li>`).join('')}</ul>`+meta(l.completed?'이수 '+stamp(l.completed):waiting(l)?'제출 '+stamp(l.submitted_at):'미이수');
   if(sign)form(g.title,summary,'교육 승인 및 직무 권한 열기','sign',payload);
   else show(g.title,summary);
  }else form(g.title,html+g.steps.map(t=>`<label class="ops-checkrow"><input type="checkbox" required>${E(t)}</label>`).join(''),l.critical?'선임자에게 승인 요청':'이수 완료','learn',payload);
 }
 function progress(rows){
  const count=rows.filter(l=>l.completed).length;
  return `<div class="oc-progress"><progress max="${rows.length||1}" value="${count}"></progress><b>${count} / ${rows.length} 이수</b></div>`+rows.sort((a,b)=>!!a.completed-!!b.completed).map(l=>{
   const g=guide(l.guide_id);
   return row(g.title,l.completed?'이수 완료 · '+stamp(l.completed):waiting(l)?'승인 대기':l.critical?'선임자 승인 1회':'본인 확인',action(l.completed?'보기':waiting(l)&&l.can_sign?'검토':l.staff_id===S.me&&!waiting(l)?'시작':'보기','learn',lib.learning.indexOf(l),!!(waiting(l)&&l.can_sign)));
  }).join('');
 }
 function library(){
  const mine=lib.learning.filter(l=>l.staff_id===S.me),others=staff().filter(s=>s.id!==S.me&&lib.learning.some(l=>l.staff_id===s.id));
  $('#opsTools').innerHTML=tabs([['mine','교육 현황'],['guide','매뉴얼'],['repeat','반복 배정']],tab,'tab');
  if(tab==='mine')return `<div class="oc-grid">${card('내 교육 자료',progress(mine))}${others.length?card('직원별 이수 현황',others.map(s=>{
   const list=lib.learning.filter(l=>l.staff_id===s.id),pending=list.filter(waiting).length;
   return `<details ${pending?'open':''}><summary>${E(s.name)}<span>${pending?'승인 대기 '+pending+'건':list.filter(l=>l.completed).length+' / '+list.length+' 이수'}</span></summary>${progress(list)}</details>`;
  }).join('')):''}</div>`;
  if(tab==='guide')return card('업무 매뉴얼',`<div class="oc-catalog">${lib.guides.map(g=>row(g.title,roles[g.audience]+' · '+g.weight+'점 · v'+g.version,action('열기','guide',g.id))).join('')}</div>`,action('새 매뉴얼','edit','',true));
  queueMicrotask(()=>window.MoncHub?.posts());
  return '<section id="hubPosts" hidden></section>'+card('정기 배정',meta('이전 업무가 끝나지 않아도 지정한 날에 새로 배정합니다. 일시 정지해도 기존 업무는 유지됩니다.')+(lib.routines.map(r=>row(r.title,`${name(r.assignee_id)} · ${r.month_day?'매월 '+r.month_day+'일':r.weekdays.map(i=>days[i]).join('·')} ${r.due_time.slice(0,5)} · ${r.starts} ~ ${r.ends||''} · ${!r.active?'정지':r.ends&&r.ends<U.today()?'종료':'활성'}`,lib.personnel||r.author_id===S.me?action(r.active?'정지':'재개','toggle',r.id):'')).join('')||empty('정기 배정된 업무가 없습니다.')),action('새 반복 업무','routine','',true));
 }
 function routine(){
  const team=staff();
  form('반복 업무 등록',`${meta('전 직원 공개 · 지정한 날에 자동 생성합니다.')}
   ${select('업무 유형','ocGuide',types())}
   <label>게시 확인<select name="channel" id="ocChannel"><option value="">일반 업무</option><option value="youtube">유튜브 · @monc_lab</option><option value="instagram">인스타그램 · monc.point</option></select></label>
   <label id="ocMatch" hidden>게시물 식별 문구<input name="keyword" minlength="2" maxlength="60" placeholder="예시 · 오늘의 면접 질문"><small>해당 요일에 올라온 영상 제목 또는 게시글에서 확인합니다. 계정 연결이 안 된 경우 별도로 표시합니다.</small></label>
   <label>업무명<input name="title" required maxlength="160"></label><label>상세 내용<textarea name="body" maxlength="4000"></textarea></label>
   <div class="ops-fields">${select('담당자','ocTarget',names(team.filter(s=>s.assignable!==false)),S.me)}${select('검수자','ocReview',[['','없음'],...names(team)])}</div>
   <div class="job-dates"><label>시작일<input name="starts" type="date" min="${U.today()}" value="${U.shift(U.today(),1)}" required></label><label>종료일 · 선택<input name="ends" type="date"></label></div>
   <div class="job-dates">${select('반복 주기','ocEvery',[['week','매주'],['month','매월']])}<label>마감 시각<input name="due_time" type="time" value="21:00" required></label></div>
   <fieldset id="ocDays"><legend>반복 요일</legend><div class="ops-checks">${Array.from(days,(d,i)=>`<label class="ops-checkrow"><input type="checkbox" value="${i}" name="days">${d}</label>`).join('')}</div></fieldset>
   <label hidden id="ocMonthly">매월 날짜 · 없는 날짜는 말일로 적용<input type="number" min="1" max="31" name="md" value="1" disabled></label>`,
   '반복 업무 저장','routine',({title,body,starts,ends,due_time,md,channel,keyword},f)=>({title,body,starts,ends,due_time,channel,keyword,guide_id:$('#ocGuide').value,target:$('#ocTarget').value,reviewer:$('#ocReview').value,month_day:md,weekdays:md?[]:f.getAll('days').map(Number)}));
  $('#ocEvery').onchange=()=>{const m=$('#ocEvery').value==='month';$('#ocMonthly').hidden=!m;$('#ocDays').hidden=m;$('#ocMonthly input').disabled=!m;$('#ocMonthly input').required=m;};
  $('#ocChannel').onchange=()=>{
   const enabled=!!$('#ocChannel').value;
   $('#ocMatch').hidden=!enabled;$('#ocMatch input').required=enabled;
   if(enabled){
    const guide=lib.guides.find(g=>g.title==='콘텐츠 업로드');
    if(guide)$('#ocGuide').value=guide.id;
    $('#ocEvery').value='week';$('#ocEvery').onchange();}
   $('#ocEvery').disabled=enabled;
  };
  $('#ocTarget').onchange=()=>{for(const o of $('#ocReview').options)o.disabled=o.value===$('#ocTarget').value;if($('#ocReview').selectedOptions[0]?.disabled)$('#ocReview').value='';};
  $('#ocTarget').onchange();
 }
 const money=n=>Number(n).toLocaleString('ko-KR')+'원';
 function sale(){
  form('등록 실적 연결',`${meta('실제 결제와 별도로 기록합니다. 단기 과정은 제외하고 회원 정보 대신 거래번호만 입력해 주세요.')}
   <label>원거래 번호<input required name="receipt" maxlength="80" pattern="[A-Za-z0-9_\\-]{3,80}" placeholder="영문, 숫자, _ 또는 -"></label>
   ${select('최종 상담자','ocCounselor',[['','직원 선택'],...names(staff())])}
   ${select('등록 과정','ocCourse',[['6','6개월 · 7점'],['12','1년 · 9점']])}
   <label>등록일<input name="sold_on" type="date" required value="${U.today()}" max="${U.today()}"></label>
   <label>등록 금액 · 원<input type="number" name="amount" required min="1" max="1000000000"></label>`,'실적 연결','sale',d=>({...d,months:$('#ocCourse').value,counselor:$('#ocCounselor').value}));
  $('#ocCounselor').required=true;
 }
 function stats(r){
  const rate=r.rate==null?'집계 전':r.rate+'%';
  const head=`<strong>${E(name(r.staff_id))}${r.staff_id===S.me?' · 나':''}</strong><span>달성률 ${rate}</span>`;
  if(r.score==null)return `<div class="oc-stat">${head}</div>`;
  const cells=[['완료',r.completed],['진행',r.ongoing],['미처리',r.waiting],['검수 대기',r.checking]];
  return `<details class="oc-person" ${r.staff_id===S.me?'open':''}><summary>${head}<b>${r.score}점</b></summary>
   <dl>${cells.map(([k,v])=>`<div><dt>${k}</dt><dd>${v}</dd></div>`).join('')}</dl>
   ${meta(`업무 ${r.task_points}점 · 등록 ${r.sale_points}점 · 감점 ${r.deduct}점`)}
   ${meta(`지연 ${r.late}건 (${r.late_rate==null?'집계 전':r.late_rate+'%'}) · 등록 ${r.registrations}건`+(r.revenue!=null?' · '+money(r.revenue):''))}
   ${r.repeat_late?.length?meta('반복 지연 · '+r.repeat_late.join(', ')):''}</details>`;
 }
 function performance(){
  const r=report;
  $('#opsTools').innerHTML=`<div class="oc-controls">${tabs([['day','일간'],['week','주간'],['month','월간']],span,'span')}<input id="ocDay" type="date" aria-label="기준일" value="${day}"></div>`;
  $('#ocDay').onchange=e=>{if(e.target.value){day=e.target.value;refresh();}};
  const period=r.lo+(r.hi!==r.lo?' ~ '+r.hi:'');
  const heading=span==='month'?'월간 MVP':span==='day'?'일간 보고':'주간 보고';
  const title=span==='month'?r.mvp.map(name).join(' · ')||'아직 선정 전입니다':period;
  const intro=`<section class="oc-banner"><span>${heading}</span><strong>${E(title)}</strong><small>${span==='month'?period+' · 해당 월 실적 기준':r.captured?stamp(r.captured)+' 자동 저장':span==='day'?'실시간 집계 · 매일 22시 저장':'화요일부터 월요일까지'}</small></section>`;
  const approvals=lib.mvp?card('자발 업무 승인',r.pending.map(w=>row(w.title,name(w.staff_id)+' · '+stamp(w.completed_at),action('검토','accept',w.id))).join('')||meta('승인 대기 중인 업무가 없습니다.')):'';
  const sales=lib.finance?card('등록 실적',r.sales.map(s=>row(s.receipt+' · '+name(s.counselor),`${s.sold_on} · ${s.months?s.months+'개월':'등록 점수 제외'} · ${money(s.amount-s.refunded)}${s.refunded?' 남음':''}`,s.refunded===s.amount?meta('전액 환불'):action('환불 기록','refund',s.id))).join('')||meta('연결된 거래가 없습니다.'),action('실적 연결','sale','',true)):'';
  return intro+`<div class="oc-grid"><div>${card('업무 달성률',r.rows.slice().sort((a,b)=>Number(b.staff_id===S.me)-Number(a.staff_id===S.me)||name(a.staff_id).localeCompare(name(b.staff_id),'ko')).map(stats).join(''))}</div><div>${approvals}${sales}
   ${card('집계 기준',`<details><summary>달성률과 점수 계산 방법</summary>${meta('완료 ÷ (완료 + 진행 + 미처리)로 계산합니다. 검수 대기는 따로 표시하며 지연율은 기한이 속한 기간 기준입니다.') }${meta('일반 업무는 1·3·5점입니다. 자발 업무는 관리자 한 명이 승인하면 반영됩니다. 지연 업무에는 기본 점수가 없고 지연에 따라 1·2·3·5점을 차감합니다.') }${meta('최종 상담자에게 6개월은 7점, 1년은 9점을 부여합니다. 전액 환불만 해당 실적을 회수합니다. 일간 저장본은 당시 수치를 유지합니다.')}</details>`)}</div></div>`;
 }
 function render(){
  $('#opsContent').innerHTML=`<div class="oc">${S.tab==='learn'?library():performance()}</div>`;
 }
 function click(b,safe){
  const {center:k,key:id}=b.dataset;if(!k)return false;
  if(k==='tab'){tab=id;render();}
  if(k==='span'){span=id;refresh();}
  if(k==='guide')openGuide(id);
  if(k==='learn')learn(+id);
  if(k==='edit')edit(guide(id));
  if(k==='versions'||k==='snapshot')safe(()=>versions(id));
  if(k==='routine')routine();
  if(k==='sale')sale();
  if(k==='toggle'){
   const r=lib.routines.find(q=>q.id===id);
   form('반복 배정 변경',meta(r.title),r.active?'배정 일시 정지':'배정 재개','routine_toggle',()=>({id,revision:r.revision}));
  }
  if(k==='accept'){
   const w=report.pending.find(x=>x.id===id);
   form('자발 업무 검토',meta(w.title)+meta(name(w.staff_id)+' · 기본 '+w.weight+'점 · 지연 또는 중복된 실적은 제외됩니다.'),'실적 인정','recognize',()=>({id,revision:w.revision}));
  }
  if(k==='refund'){
   const s=report.sales.find(x=>x.id===id);
   form('환불 실적 반영',meta(s.receipt+' · 잔액 '+money(s.amount-s.refunded))+meta('결제 취소는 별도로 처리해 주세요. 전액 환불 시 등록 점수가 회수됩니다.')+`<label>이번 환불액 · 원<input name="amount" type="number" required min="1" max="${s.amount-s.refunded}"></label>`,'실적에 반영','refund',d=>({...d,id,revision:s.revision}));
  }
  return true;
 }
 return {render,click,load,fields,values,filterRoot,attachment};
};
