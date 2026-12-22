// 직급 기본값은 서버 응답과 공유한다. 계정을 열기만 해서는 어떤 권한도 변경하지 않는다.
window.MoncProfiles=function({S,$,E,api,write,show,close,refresh,message}){
 const grades={teacher:'일반 연구원',manager:'경영관리자'};
 const names={teach:'수업·로그북 관리',plan_class:'반 개설·편성',register:'학생 등록·반 배정',consult:'상담 접수·관리',card:'카드 결제 확인',transfer:'계좌이체 확인',refund:'환불 기록',sales_all:'전체 매출 조회',assign_all:'다른 직원에게 업무 배정',content:'홈페이지 콘텐츠 편집',delegate:'직원 권한 관리'};
 const groups=[['수업·교육',['teach','plan_class','register']],['상담·매출',['consult','card','transfer','sales_all','refund']],['업무·운영',['assign_all','content','delegate']]];
 const special=['card','transfer','refund','sales_all','assign_all','content','delegate'];
 const eq=(a,b)=>a.length===b.length&&a.every(k=>b.includes(k));
 const button=(id,title)=>'<button type="button" id="'+id+'">'+title+'</button>';
 const note=(msg,bad=false)=>{const t=$('#opsDialogMessage');t.className=bad?'ops-error':'';t.textContent=msg;};
 function open(row){
  const {defaults,owner,items}=S.profiles;
  const existing=!!row.id;
  const base=existing?{grade:row.grade,caps:row.caps,targets:row.targets,master:row.master}:null;
  let grade=row.grade||'teacher', caps=new Set(row.caps||defaults[grade]), targets=new Set(row.targets||[]);
  let live=row.active!==false, label=row.name||'', saving=false;
  const staff=id=>items.find(x=>x.id===id)?.name||'비활성 직원';
  const custom=()=>!eq([...caps].filter(k=>!row.master||k!=='delegate'),defaults[grade])||targets.size>0;
  const summary=()=>live?['일정','공지','내 업무',caps.has('sales_all')?'전체 매출':'내 실적'].join(' · '):'학원 운영에 접속할 수 없습니다.';
  const reset=g=>{
   grade=g;caps=new Set(defaults[g]);targets.clear();
   if(row.master)caps.add('delegate');
  };
  const diff=()=>{
   const changes=[];
   if(!existing)changes.push('신규 직원 등록');
   if(live!==row.active&&existing)changes.push(live?'재직으로 전환':'근무 종료 · 학원 운영 접근 중지');
   if((row.name||'')!==label.trim())changes.push('표시 이름 변경');
   if(grade!==row.grade)changes.push(grades[grade]+(grade==='manager'?' · 인사·재무·성과 관리 포함':existing?' · 경영 권한 해제':''));
   if(existing&&live&&(!row.work||!row.schedule))changes.push('일정·업무 기본 제공');
   for(const [k,v] of Object.entries(names)){
    if(caps.has(k)!==(row.caps||[]).includes(k))changes.push(v+(caps.has(k)?' 허용':' 해제'));
   }
   if(!eq([...targets],row.targets||[]))changes.push('지정 배정 대상 · '+([...targets].map(staff).join(', ')||'없음'));
   return changes;
  };
  const locked=k=>(!owner&&special.includes(k))||(k==='delegate'&&row.master)||(k==='refund'&&(grade!=='manager'||!caps.has('sales_all')));
  function setting(k){
   const hint=({teach:grade==='manager'?'일반반 전체':'담당 반만',sales_all:'다른 직원의 실적 포함',refund:'전체 매출 조회가 가능한 경영관리자만',content:'메인 배너·유튜브',delegate:row.master?'마스터 관리자 고정':'다른 연구원의 수업·상담 권한 편집'})[k];
   return `<label class="pf-option"><span>${names[k]}${hint?'<small>'+hint+'</small>':''}</span><input type="checkbox" role="switch" data-cap="${k}" aria-label="${names[k]}" ${caps.has(k)?'checked':''} ${locked(k)?'disabled':''}></label>`;
  }
  function assign(){
   const candidates=items.filter(x=>x.id!==row.id&&(x.active&&x.work||targets.has(x.id)));
   return `<fieldset class="pf-assign" ${owner?'':'disabled'}><legend>업무 배정 대상</legend>
    <select aria-label="업무 배정 대상" id="pfRange"><option value="mine">본인만</option><option value="some">지정한 직원</option><option value="all">전 직원</option></select>
    <div id="pfTargets" hidden>${candidates.map(c=>`<label><input type="checkbox" value="${c.id}" ${targets.has(c.id)?'checked':''}>${E(c.name)}${c.active?'':' (비활성)'}</label>`).join('')||'지정할 직원이 없습니다.'}</div></fieldset>`;
  }
  function build(){
   const holder=$('#opsDialogBody');
   holder.innerHTML=`<div class="pf-editor">
    <div class="pf-fields"><label>표시 이름<input id="pfName" maxlength="80" value="${E(label)}" ${owner?'':'readonly'}></label>
    <label>재직 상태<select id="pfStatus" ${!existing||row.master||!owner?'disabled':''}><option value="on">재직 중</option><option value="off">근무 종료</option></select></label></div>
    <div class="pf-sub"><strong>직급</strong>${owner?button('pfReset','직급 기본값으로'):'<small>직급 변경은 마스터만 가능</small>'}</div>
    <div class="pf-grades">${Object.keys(grades).map(g=>`<button type="button" data-grade="${g}" aria-pressed="${g===grade}" ${row.master||!owner?'disabled':''}><b>${grades[g]}</b><small>${g==='manager'?'전체 수업·팀 업무':'담당 수업·내 업무'}</small></button>`).join('')}</div>
    <div class="pf-basics" id="pfBasic"></div>
    <div class="pf-sub"><strong>세부 권한</strong><span id="pfMode"></span></div>
    <div class="pf-note" id="pfNote" hidden></div><div class="pf-groups">${groups.map(([title,keys])=>`<section><h3>${title}</h3>${keys.map(k=>k==='assign_all'?assign():setting(k)).join('')}</section>`).join('')}</div>
    <p class="pf-footnote">${owner?'직급을 바꾸면 기본값으로 다시 설정됩니다. 결제·환불 담당은 별도로 선택하세요.':'위임받은 관리자는 수업·교육과 상담 접수 권한만 편집할 수 있습니다.'}</p>
    <div class="pf-save"><span id="pfDiff" role="status"></span><button type="button" class="primary" id="pfCheck">변경 확인</button></div></div>`;
   const scope=$('#pfRange');
   scope.value=caps.has('assign_all')?'all':targets.size?'some':'mine';
   $('#pfTargets').hidden=scope.value!=='some';$('#pfStatus').value=live?'on':'off';
   function update(){
    const count=diff().length;
    const info=$('#pfNote');
    info.textContent=!live?'근무 종료 시 학원 운영에 접속할 수 없습니다. 홈페이지 계정은 별도입니다.':
     grade==='manager'&&row.grade!=='manager'?'경영관리자는 인사·재무·성과 관리 권한도 받습니다.':
     grade==='teacher'&&row.grade==='manager'?'경영관리자의 인사·재무·성과 권한이 해제됩니다.':
     grade==='teacher'&&caps.has('sales_all')?'이 연구원에게 학원 전체 매출과 동료 실적이 공개됩니다.':'';
    info.hidden=!info.textContent;
    $('#pfMode').textContent=custom()?'개별 설정':'직급 기본값';
    $('#pfBasic').textContent=(live?'기본 제공　':'')+summary();
    $('#pfDiff').textContent=count?'변경 '+count+'개':'변경 없음';
    $('#pfCheck').disabled=!count||!label.trim()||(scope.value==='some'&&!targets.size);
   }
   update();
   $('#pfName').oninput=e=>{label=e.target.value;update();};
   $('#pfStatus').onchange=e=>{live=e.target.value==='on';update();};
   for(const b of holder.querySelectorAll('[data-grade]'))b.onclick=()=>{
    if(grade!==b.dataset.grade){reset(b.dataset.grade);build();holder.querySelector('[aria-pressed=true]').focus({preventScroll:true});}
   };
   if($('#pfReset'))$('#pfReset').onclick=()=>{reset(grade);build();};
   for(const c of holder.querySelectorAll('[data-cap]'))c.onchange=()=>{
    const k=c.dataset.cap;
    if(c.checked)caps.add(k);else caps.delete(k);
    if(k==='sales_all'){
     const refund=holder.querySelector('[data-cap=refund]');
     if(!c.checked){caps.delete('refund');refund.checked=false;}
     refund.disabled=locked('refund');
    }
    update();
   };
   scope.onchange=()=>{
    $('#pfTargets').hidden=scope.value!=='some';
    if(scope.value==='all')caps.add('assign_all');else caps.delete('assign_all');
    targets.clear();for(const t of holder.querySelectorAll('#pfTargets input'))t.checked=false;
    update();
   };
   $('#pfTargets').onchange=e=>{if(e.target.checked)targets.add(e.target.value);else targets.delete(e.target.value);update();};
   $('#pfCheck').onclick=confirmSave;
  }
  function confirmSave(){
   const holder=$('#opsDialogBody');
   holder.innerHTML=`<div class="pf-editor pf-confirm"><h3>${E(label.trim())} · ${grades[grade]}</h3>
    <p>저장하면 다음 조회부터 적용됩니다.</p><ul>${diff().map(t=>'<li>'+E(t)+'</li>').join('')}</ul>
    <div class="pf-save">${button('pfBack','다시 수정')}<button type="button" id="pfSave" class="primary">권한 저장</button></div></div>`;
   $('#opsDialog').scrollTop=0;$('#pfBack').onclick=()=>{note('');build();};
   $('#pfSave').onclick=async()=>{
    if(saving)return;
    saving=true;
    const save=$('#pfSave'),back=$('#pfBack');
    save.disabled=back.disabled=true;note('저장 중…');
    try{
     await write('staff_profile_save',{member_id:row.member_id,revision:row.revision??null,expected:base,name:label.trim(),active:live,grade,caps:[...caps],targets:[...targets]});
     if(holder.isConnected&&$('#opsDialog').open&&holder.contains(save))await close();
     try{
      Object.assign(S,await api('bootstrap'));
      await refresh();if(!$('#opsMessage').classList.contains('ops-error'))message(label.trim()+' 님의 권한을 저장했습니다.');
     }catch{message('저장했습니다. 목록은 새로고침해 주세요.',true);}
    }catch(e){
     const msg=({conflict:'다른 관리자가 먼저 수정했습니다. 창을 닫고 새로고침하세요.',forbidden:'이 권한은 변경할 수 없습니다.',member_required:'회원 가입과 약관 동의를 확인하세요.',bad_profile:'권한과 배정 대상을 다시 확인하세요.'})[e.message];
     note(msg||'저장 상태를 확인하지 못했습니다. 다시 시도하세요.',true);
    }finally{saving=false;save.disabled=back.disabled=false;}
   };
  }
  show(existing?'직원 권한 수정':'새 직원 등록','<div class="pf-editor"></div>');
  build();
 }
 function render(){
  const {owner,items}=S.profiles;
  const host=$('#opsContent');
  $('#opsTools').innerHTML='';
  host.innerHTML=`<section class="pf-board">
   <div class="pf-heading"><div><h2>직원 권한</h2><p>재직 ${items.filter(x=>x.active).length}명 · ${owner?'직급 및 개인별 설정':'수업·상담 권한만 수정 가능'}</p></div>
   ${owner?'<button class="primary" id="pfAdd">＋ 직원 등록</button>':''}</div>
   <div class="pf-list">${items.map(row=>{
    const delegate=!owner&&(row.master||row.grade!=='teacher'||row.caps.includes('delegate')||row.id===S.me||!row.active||!row.work||!row.schedule);
    const extra=row.caps.filter(c=>!defaultsFor(row).includes(c)&&c!=='delegate');
    const tags={card:'카드',transfer:'계좌이체',refund:'환불',plan_class:'반 편성',register:'학생 등록',sales_all:'전체 매출',content:'홈 편집',assign_all:'업무 배정',teach:'수업',consult:'상담'};
    const list=Object.keys(tags).filter(c=>row.caps.includes(c));
    const line=list.slice(0,3).map(k=>tags[k]).join(' · ')+(list.length>3?' 외 '+(list.length-3)+'개':'');
    return `<button type="button" class="pf-person" data-person="${row.id}" ${delegate?'disabled':''}><span class="pf-initial">${E(row.name[0])}</span>
     <span class="pf-person-info"><span><b>${E(row.name)}</b><em class="${row.grade}">${grades[row.grade]}</em>${row.master?'<small>마스터</small>':''}</span>
      <small>${row.active?(line||'기본 메뉴만 사용'):'근무 종료'}</small></span>
     <span class="pf-tag">${row.active&&(extra.length||row.targets.length||!defaultsFor(row).every(c=>row.caps.includes(c))||!row.master&&row.caps.includes('delegate'))?'개별 설정':''}</span><span class="pf-next">${delegate?'읽기 전용':'수정 ›'}</span></button>`;
   }).join('')}</div></section>`;
   function defaultsFor(row){return S.profiles.defaults[row.grade];}
   for(const b of host.querySelectorAll('[data-person]'))b.onclick=()=>open(items.find(x=>x.id===b.dataset.person));
   if(owner)$('#pfAdd').onclick=()=>{
    show('새 직원 등록','<form class="pf-find pf-editor"><label>홈페이지 회원 찾기<input name="query" required minlength="2" placeholder="이름 또는 이메일"></label><button class="primary">회원 검색</button></form><div id="pfMatches"></div>');
    $('.pf-find').onsubmit=async e=>{
     e.preventDefault();
     const area=$('#pfMatches');area.textContent='검색 중…';
     try{
      const r=await api('members',{query:new FormData(e.target).get('query').trim()});
      area.innerHTML=r.items.map((m,i)=>'<button data-idx="'+i+'">'+E(m.name)+' · '+E(m.email)+(items.some(x=>x.member_id===m.id)?' (등록됨)':'')+'</button>').join('')||'일치하는 회원이 없습니다.';
      for(const b of area.querySelectorAll('button'))b.onclick=()=>{
       const m=r.items[Number(b.dataset.idx)];
       open(items.find(x=>x.member_id===m.id)||{member_id:m.id,name:m.name});
      };
     }catch{area.textContent='회원을 찾지 못했습니다. 다시 검색하세요.';}
    };
   };
 }
 return {render};
};

window.MoncHomeEditor=async function(host){
 host.innerHTML='<section class="ops-panel" id="panel-homebanners"><h3>메인 배너</h3><div id="homeBannerEditor"></div></section><section class="ops-panel"><h3>홈 유튜브</h3><div id="homeVideoEditor"></div></section>';
 const b=host.querySelector('#homeBannerEditor'),v=host.querySelector('#homeVideoEditor');
 try{
  const [{initBannerEditor},{initVideoEditor}]=await Promise.all([import('./home-banners-admin.js'),import('./home-youtube-admin.js')]);
  if(!b.isConnected)return;
  await Promise.all([initBannerEditor(b,(id,fn)=>{b.querySelector('#'+id).onsubmit=async e=>{e.preventDefault();await fn();};}),initVideoEditor(v)]);
 }catch{if(b.isConnected)host.textContent='홈 편집기를 불러올 수 없습니다. 새로고침해 주세요.';}
};
