/* 회원 목록과 업무 보드는 같은 필터·선택·상세 화면을 쓴다. 원본 데이터는 admin.html에서 관리한다. */
const roster = (() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const root = $('layout'), drawer = $('mrDrawer');
  const labels = ['미입금', '기수 미확정', '미제출', '그 외 회원'];
  const page = 12;
  const api = {scope:'all', started:false, creditsLoaded:false, version:0};
  let board = false, limits = [], order = [], receipts = new Map(), students = new Set();
  const free = new Set(), paid = new Set();
  const today = () => new Date(Date.now() + 9*3600000).toISOString().slice(0,10);
  // 이메일이나 이름에 섞인 숫자를 전화번호로 오인하면 전체 선택에 다른 회원이 들어간다.
  const phoneQuery = text => /^[+()\d.\s-]+$/.test(text) ? stuNorm(text) : '';
  const num = n => n.toLocaleString('ko-KR');
  const all = selector => [...root.querySelectorAll(selector)];

  const filter = $('mrRound');
  const courses = new Map(), debts = new Map();
  let progress, files = new Map();
  const keyOf = (code,n) => code+':'+Number(n);
  const trackKey = (id,key) => id+'/'+key;
  function indexFiles(rows) {
    files = new Map();
    for (const r of rows) {
      const k = trackKey(r.member_id,keyOf(r.challenge,r.round));
      files.set(k,(files.get(k)||0)+1);
    }
  }
  async function loadProgress() {
    progress = null;
    const {data,error} = await sb().rpc('admin_challenge_progress');
    if (error || !Array.isArray(data?.rounds)) return;
    const totals = new Map();
    for (const r of data.answers) totals.set(r.member_id,(totals.get(r.member_id)||0)+r.n);
    progress = {
      totals,
      rounds:new Map(data.rounds.map(r => [keyOf(r.challenge,r.round),r])),
      answers:new Map(data.answers.map(r => [trackKey(r.member_id,keyOf(r.challenge,r.round)),r.n])),
      blocked:new Set(data.blocked),
      partial:new Set(data.partial),
      passes:new Map(data.passes.map(p => [p.member_id,p]))
    };
  }
  // 1명에게 여러 기수와 여러 신청서가 있어도 같은 챌린지·기수는 한 번만 센다.
  function enroll(id,a,day) {
    if (!id || a.refunded || a.payment_status==='refunded') return;
    const pending = appIsUnpaid(a);
    if (!pending && !appPaid(a) && !appFree(a)) return;
    if (pending) debts.set(id,(debts.get(id)||0)+1);
    if (a.lecture_id || !Array.isArray(a.challenges) || progress?.blocked.has(a.id)) return;
    for (const c of a.challenges) {
      const code = c?.challenge;
      if (!isChKind(code) || c.lecture_id || c.type==='lecture') continue;
      if (a.payment_status==='partial_refunded' && !progress?.partial.has(a.id+'/'+code)) continue;
      const choice = a.challenge_starts?.[code];
      if (a.wonder_included && choice?.selected?.id && !shortPrograms.enabled(id,choice.selected.id)) continue;
      const n = Number(choice && !pending ? choice.selected?.round : c.round);
      const waiting = !pending && !(Number.isInteger(n) && n>0);
      if (pending && !(Number.isInteger(n) && n>0)) continue;
      const key = waiting ? code+':wait' : keyOf(code,n);
      const schedule = progress?.rounds.get(key);
      const start = choice?.selected?.start || schedule?.start;
      const end = choice?.selected?.end || schedule?.end;
      const k = trackKey(id,key);
      const count = (files.get(k)||0) + (progress?.answers.get(k)||0);
      const pass = a.shortPeriod || (a.wonder_included && progress?.passes.get(id));
      const inPeriod = (!a.wonder_included && !a.shortPeriod) || (pass && pass.start<=day && day<=pass.end);
      const active = inPeriod && !waiting && !pending && schedule?.opened && start<=day && day<=end;
      const missing = active && _actReady && !_actMiss.includes('챌린지 제출물') && !count;
      const rank = pending ? 0 : waiting ? 1 : missing ? 2 : active ? 3 : start>day ? 4 : 5;
      const label = CH_LABEL[code]+(waiting ? ' · 시작일 확인' : ' '+n+'기');
      const status = ['미입금','미확정','미제출','진행 중','예정',end<day||pass?.end<day?'종료':pass?.start>day?'예정':'신청'][rank];
      if (!courses.has(id)) courses.set(id,new Map());
      const rows = courses.get(id);
      const prev = rows.get(key);
      if (prev && !prev.pending) {
        if (pending) prev.due++;
        if (!a.shortPeriod || prev.rank<=rank) continue;
      }
      rows.set(key,{key,label,status,rank,start,n,count,pending,due:(prev?.due||0)+Number(pending)});
    }
  }
  function choices() {
    const byRound = new Map();
    const compare = (a,b) => a.rank-b.rank || (b.start||'').localeCompare(a.start||'') || b.n-a.n;
    for (const [id,rows] of courses) {
      const sorted = [...rows.values()].sort(compare);
      courses.set(id,sorted);
      for (const row of sorted) if (row.rank!==1) byRound.set(row.key,row);
    }
    const current = filter.value;
    const options = [new Option('전체 기수',''),new Option('기수 미확정','wait'),new Option('여러 기수 참여','multi'),new Option('원더몬크 확정','wonder')];
    for (const r of [...byRound.values()].sort((a,b)=>b.label.localeCompare(a.label,'ko',{numeric:true}))) {
      options.push(new Option(r.label,r.key));
    }
    if (current && !options.some(o=>o.value===current)) options.push(new Option(filter.selectedOptions[0].text,current));
    filter.replaceChildren(...options);
    filter.value = current;
  }
  const history = id => courses.get(id)||[];
  function rowsFor(id) {
    const key = filter.value, rows = history(id);
    if (!key || key==='multi' || key==='wonder') return rows;
    return rows.filter(r => key==='wait' ? r.rank===1 : r.key===key);
  }
  function summary(rows) {
    return rows.length ? rows[0].label+(rows.length>1?' 외 '+(rows.length-1)+'건':'') : '–';
  }
  function submissionTotal(id,fileCount) { return fileCount+(progress?.totals.get(id)||0); }
  function drawHistory() {
    const host = $('mrHistory');
    if (!host) return;
    const rows = history(currentId), pass = progress?.passes.get(currentId);
    host.replaceChildren();
    shortPrograms.history(host,currentId);
    if (pass && !shortPrograms.rows(currentId).some(p=>p.offer.linked)) {
      const line = document.createElement('strong');
      line.textContent = '원더몬크 · '+(pass.start>today()?'개강 예정':pass.end<today()?'종료':'수강 중')+' · '+pass.start+' ~ '+pass.end;
      host.append(line);
    }
    for (const row of rows) {
      const line = document.createElement('span');
      line.textContent = row.label+' · '+row.status+(row.count?' · 제출 '+row.count+'건':'');
      host.append(line);
    }
  }
  filter.onchange = () => { selected.clear(); mReset(); };
  const roundClear = $('mrRoundClear');
  roundClear.onclick = () => {
    filter.value = '';
    filter.dispatchEvent(new Event('change'));
    $('mrFilters').focus({preventScroll:true});
  };
  function showFilters() {
    const count = [filter.value,_cond.cohort,_cond.unpaid,_cond.noSub,_cond.idleDays,_cond.tag].filter(Boolean).length;
    $('mSegOn').hidden = !count;
    $('mSegOn').textContent = count ? num(count) : '';
    $('mrFilters').setAttribute('aria-label',count ? '상세 조건 '+num(count)+'개 적용 중' : '상세 조건');
    roundClear.hidden = !filter.value;
    if (filter.value) {
      const label = filter.selectedOptions[0].text;
      roundClear.firstElementChild.textContent = label;
      roundClear.setAttribute('aria-label',label+' 조건 해제');
    }
  }

  async function load() {
    api.started = true;
    // 대시보드의 승인 대기와 별개로 회원 탭에서만 명단과 구매 원장을 읽는다.
    await Promise.allSettled([
      loadStudents(), loadProgress(), shortPrograms.load(),
      _appLabLoaded ? null : loadAppLab(),
      window.MONCOnlineRefunds.load()
    ]);
    api.finished = true;
    renderMemberList();
  }

  // 재학생 명부는 마지막 수강일까지 유효하다. 관리자 역할과 조기 해제는 별도다.
  const accessDialog=$('mrAccessDialog');
  let accessRows=new Map(), verifiedOwners=new Map(), editing=null, savingAccess=false;
  function accessState(m) {
    if (!m || isArchived(m) || !_students || api.studentError || _membersTruncated || _loadErr['회원'] || myProfile?.role!=='admin') return null;
    const phone=stuNorm(m.phone), record=accessRows.get(phone);
    if (!m.verified_at || !phone) return {blocked:'인증 필요'};
    if (verifiedOwners.get(phone)!==m.id || (record?.member_id && record.member_id!==m.id)) return {blocked:'계정 확인'};
    const active=record?.status==='approved' && !!record.valid_until && record.valid_until>=today();
    const label=active?'재학생 해제':record?.status==='pending'?'재학생 승인':'재학생 등록';
    return {phone,record,active,label};
  }
  function accessButton(m) {
    const state=accessState(m);
    if (!state) return '';
    if (state.blocked) return '<span class="mr-ineligible">'+state.blocked+'</span>';
    if(studentTable&&!state.active&&period(m)?.state==='ended')return periodInfo(m);
    const until=!state.active ? '' : studentTable ? periodInfo(m)
      : '<time>'+esc(state.record.valid_until)+'까지</time>';
    return until+'<button type="button" class="mr-access-btn'+(state.active?' is-active':'')+'" data-access="'+esc(m.id)+'" aria-label="'+esc(m.name||'회원')+' '+state.label+'">'+state.label+'</button>';
  }
  function sixMonths() {
    const d=new Date(today()+'T00:00:00Z'),day=d.getUTCDate();
    d.setUTCMonth(d.getUTCMonth()+7,0);
    d.setUTCDate(Math.min(day,d.getUTCDate()));
    return d.toISOString().slice(0,10);
  }
  function openAccess(id, remove=false) {
    if (savingAccess || accessDialog.open) return;
    const member=members.find(m=>m.id===id), state=accessState(member);
    if (!state || state.blocked) return;
    const {phone,active,record,label}=state;
    if (remove && !record) return;
    const reject=record?.status==='pending';
    editing={id,phone,active,remove,name:member.name||null,record:record?{...record}:null,admin:myProfile.id};
    $('mrAccessTitle').textContent=remove?(reject?'재학생 신청 거절':'재학생 명단에서 삭제'):label;
    $('mrAccessWho').textContent=(member.name||'이름 없음')+' · '+(stuFmt(phone)||phone);
    $('mrAccessDate').hidden=active||remove;
    $('mrAccessUntil').disabled=active||remove;
    $('mrAccessUntil').min=today();
    $('mrAccessUntil').value=sixMonths();
    $('mrAccessText').textContent=remove
      ? (reject?'대기 중인 신청을 삭제합니다. 학생은 다시 신청할 수 있습니다.':'재학생 명부와 명부 메모를 삭제합니다. 혜택만 종료하려면 재학생 해제를 선택하세요. 회원 계정과 기존 신청은 유지됩니다.')
      : active
      ? '수강 종료일('+record.valid_until+')을 지우고 지금 재학생 혜택을 종료합니다. 회원 계정과 반 배정, 신청·결제 기록은 그대로 남습니다.'
      : '수강 종료일까지 혜택이 적용됩니다. 연결된 과정이 있으면 마지막 수강일을 우선합니다.';
    $('mrAccessSave').textContent=remove?(reject?'거절하기':'명단에서 삭제'):active?'해제하기':reject?'승인하기':'등록하기';
    $('mrAccessSave').classList.toggle('end',active||remove);
    $('mrAccessError').textContent='';
    accessDialog.showModal();
  }
  $('mrAccessCancel').onclick=()=>accessDialog.close();
  accessDialog.oncancel=e=>{if(savingAccess)e.preventDefault()};
  $('mrAccessForm').onsubmit=async e=>{
    e.preventDefault();
    if (!editing || savingAccess) return;
    const {phone,id,active,name,record,admin,remove}=editing,until=$('mrAccessUntil').value;
    const errorBox=$('mrAccessError');
    if (!active && !remove && (!until || until<today())) {errorBox.textContent='오늘 이후의 종료일을 선택해 주세요.';return;}
    savingAccess=true;
    $('mrAccessSave').disabled=$('mrAccessCancel').disabled=true;
    $('mrAccessUntil').disabled=true;
    errorBox.textContent='';
    let saved=false;
    try {
      const session=await MONC.getSession();
      if (!session?.user?.id || session.user.id!==admin) {errorBox.textContent='로그인이 변경됐습니다. 새로고침해 주세요.';return;}
      const check=await sb().from('members').select('id,phone,verified_at,archived_at').eq('id',id);
      const member=check.data?.[0];
      if (check.error || !member?.verified_at || member.archived_at || stuNorm(member.phone)!==phone) {
        errorBox.textContent='본인인증 정보를 다시 확인해 주세요.';return;
      }
      if (!accessDialog.open) return;
      const studentsTable=sb().from('academy_students');
      let query;
      if (record) {
        // 종료일이 없으면 기존 my_student_status와 동일하게 자격이 만료된다. 신청자·메모는 남긴다.
        const patch=active?{valid_until:null}:{status:'approved',valid_until:until,member_id:id};
        query=(remove?studentsTable.delete():studentsTable.update(patch)).eq('phone_norm',phone).eq('status',record.status);
        for (const column of ['valid_until','member_id','created_at']) {
          query=record[column]==null?query.is(column,null):query.eq(column,record[column]);
        }
      } else {
        query=studentsTable.insert({phone_norm:phone,name,member_id:id,status:'approved',valid_until:until,created_by:admin});
      }
      const {data,error}=await query.select('phone_norm,status,valid_until');
      if (error || data?.length!==1 || data[0].phone_norm!==phone || (!remove && (active?data[0].valid_until!==null:!data[0].valid_until||data[0].status!=='approved'))) {
        errorBox.textContent=error?.code==='42501'?'재학생 관리 권한을 확인해 주세요.':'변경을 확인하지 못했습니다. 명단을 다시 불러온 뒤 확인해 주세요.';
        await loadStudents();
        return;
      }
      saved=true;
      accessDialog.close();
      _students=null;
      await loadStudents();
      toast(api.studentError?'저장 완료 · 명단 새로고침 필요':remove?(record.status==='pending'?'재학생 신청을 거절했습니다.':'재학생 명단에서 삭제했습니다.'):active?'재학생 권한을 해제했습니다.':data[0].valid_until<today()?'연결된 수강 기간이 이미 종료됐습니다.':'재학생 등록 완료 · '+data[0].valid_until+'까지');
    } catch {
      if (saved) toast('저장 완료 · 명단을 새로고침해 주세요.');
      else errorBox.textContent='저장 결과를 확인하지 못했습니다. 새로고침 후 다시 확인해 주세요.';
    } finally {
      savingAccess=false;
      $('mrAccessSave').disabled=$('mrAccessCancel').disabled=false;
      $('mrAccessUntil').disabled=active||remove;
    }
  };

  // 실제 수강 종료일을 우선한다. 전환 당시 수강일이 없는 회원만 입력 전까지 임시 기한을 유지한다.
  let periods=null, periodError=false, periodFilter='all', studentTable=false, otherSort='seen', studentSort='expiry';
  const periodLabels={ended:'수강 종료',unknown:'확인 필요',known:'종료 전',active:'수강 중',upcoming:'개강 전'};
  const expiryBar=$('mrExpiryBar'), sort=$('mrSort'), bulkEnd=$('mrEndSelected');
  async function loadPeriods() {
    periods=null;
    periodError=false;
    try {
      const {data,error}=await sb().rpc('admin_student_expiry',{p_action:'list'});
      if(error||!data||typeof data!=='object'||Array.isArray(data))throw Error();
      periods=data;
    } catch {periodError=true;}
  }
  function period(m) {
    const row=periods?.[m.id],state=accessState(m);
    if(!state?.record||state.record.status!=='approved'||!row||row.phone!==state.phone||row.until!==state.record.valid_until)return null;
    if(!state.active&&row.state!=='ended')return null;
    return periodLabels[row.state]?row:null;
  }
  function periodInfo(m) {
    const row=period(m);
    if(!row)return '<span class="mr-ineligible">'+(periods?'계정 확인':periodError?'조회 실패':'조회 중')+'</span>';
    const editable=canEnter(row);
    const day=editable?'<button type="button" class="mr-edit-date" data-edit-date="'+esc(m.id)+'" aria-label="'+esc(m.name||'회원')+' 수강 기간 '+(row.end?'수정':'입력')+'">'+
      (row.end?esc(row.end)+' <span>수정</span>':'+ 기간 입력')+'</button>':
      row.end?'<time>수강 '+esc(row.end)+'</time>':'<span>수업에서 확인</span>';
    return '<span class="mr-period '+row.state+'"><b>'+periodLabels[row.state]+(row.months?' · '+(row.months===6?'6개월':'1년'):row.manual_at?' · 직접 입력':'')+'</b>'+
      day+(!row.end?'<time>임시 기한 '+esc(row.until)+'</time>':'')+'</span>';
  }
  function periodList(list,on) {
    if(studentTable!==on) {
      selected.clear();
      if(on){
        otherSort=sort.value;
        sort.add(new Option('수강 종료순','expiry'),0);
        sort.value=studentSort;
        if(!sort.value)sort.value='expiry';
      }else{
        studentSort=sort.value;
        sort.querySelector('[value=expiry]').remove();
        sort.value=otherSort;
        periodFilter='all';
      }
      studentTable=on;
    }
    root.classList.toggle('mr-expiry',on);
    expiryBar.hidden=!on||schoolDesk.tab!=='all';
    if(!on)return list;
    if(!periods||api.studentError)periodFilter='all';
    const buckets={all:list.filter(m=>students.has(m.id)),ended:[],known:[],unknown:[]};
    for(const m of list){
      const state=period(m)?.state;
      buckets[state==='ended'?'ended':state==='known'||state==='active'||state==='upcoming'?'known':'unknown'].push(m);
    }
    for(const btn of expiryBar.querySelectorAll('[data-period]')){
      const key=btn.dataset.period;
      btn.disabled=key!=='all'&&(!periods||api.studentError);
      btn.setAttribute('aria-pressed',String(key===periodFilter));
      btn.querySelector('b').textContent=btn.disabled?'–':num(buckets[key].length);
    }
    const result=schoolDesk.tab==='ended'?buckets.ended:schoolDesk.assigned?list:buckets[periodFilter];
    if(sort.value==='expiry')result.sort((a,b)=>{
      const x=period(a),y=period(b);
      return (x?.end||'9999-12-31').localeCompare(y?.end||'9999-12-31') ||
        (x?.until||'').localeCompare(y?.until||'') || (a.name||'').localeCompare(b.name||'','ko');
    });
    return result;
  }
  expiryBar.onclick=e=>{
    const key=e.target.closest('[data-period]')?.dataset.period;
    if(key){periodFilter=key;selected.clear();mReset();}
  };
  function chosenPeriods(){
    const rows=members.filter(m=>selected.has(m.id)).map(m=>({m,row:period(m)}));
    return rows.length===selected.size && rows.every(x=>x.row)?rows:[];
  }
  const dateButton=$('mrDateSelected'),dateDialog=$('mrDateDialog'),dateField=$('mrDateValue');
  const dateClear=$('mrDateClear'),dateSave=$('mrDateSave'),dateCancel=$('mrDateCancel');
  let editingDates=null,savingDates=false;
  function canEnter(row){
    return row?.courses===0;
  }
  const term=$('mrTerm'),startField=$('mrStartValue');
  const termMonths=()=>Number(term.querySelector('input:checked').value);
  // 정규반 기준에 맞춰 목표 달에 없는 날짜는 말일로 맞추고 하루를 뺀다.
  function courseEnd(start,months){
    const date=new Date(start+'T00:00:00Z'), day=date.getUTCDate();
    date.setUTCMonth(date.getUTCMonth()+months+1,0);
    date.setUTCDate(Math.min(day,date.getUTCDate())-1);
    return date.toISOString().slice(0,10);
  }
  function dateInput(){
    const months=termMonths();
    const field=months?startField:dateField;
    const date=field.value;
    const valid=date&&field.validity.valid;
    return {months,start:months?date:null,end:!valid?null:months?courseEnd(date,months):date};
  }
  function datePreview(){
    const clear=dateClear.checked, calc=!!termMonths();
    term.disabled=clear||savingDates;
    $('mrStartLabel').hidden=!calc;
    $('mrDateLabel').hidden=calc;
    startField.disabled=!calc||clear||savingDates;
    dateField.disabled=calc||clear||savingDates;
    const {months,start,end}=dateInput();
    const restore=editingDates?.restore, past=end&&end<today(), preview=$('mrDatePreview');
    preview.textContent='';
    if(clear&&restore)preview.textContent='원래 임시 기한('+restore+')으로 되돌립니다.';
    else if(end){
      const message=past?'저장 즉시 재학생 혜택이 종료됩니다.':'다음 날 0시에 재학생 혜택이 종료됩니다.';
      if(calc)preview.innerHTML='<strong>수강 종료일<time>'+esc(end)+'</time></strong><small>'+message+'</small>';
      else preview.textContent=past?'이미 지난 날짜입니다. '+message:end+'까지 혜택이 적용됩니다. '+message;
    }
    preview.classList.toggle('past',!!(past&&!clear));
    dateSave.textContent=clear?'날짜 지우기':(editingDates?.size>1?num(editingDates.size)+'명 ':'')+'저장';
    const same=end===editingDates?.before&&months===editingDates?.months&&start===editingDates?.start;
    dateSave.disabled=savingDates||!editingDates||(!clear&&(!end||same));
  }
  term.onchange=startField.oninput=dateClear.onchange=dateField.oninput=datePreview;
  function openDates(items){
    const singleCard=drawer.open&&items.length===1&&items[0].m.id===currentId;
    if(!items.length||(!studentTable&&!singleCard)||savingDates||dateDialog.open||
      items.some(({row})=>!canEnter(row)||(items.length>1&&row.end)))return;
    const before=items.length===1?items[0].row.end:null;
    const rows=Object.fromEntries(items.map(({m,row})=>[m.id,row]));
    const restore=items.length===1?items[0].row.restore:null;
    const start=before?items[0].row.start||null:null, months=before?items[0].row.months||0:6;
    editingDates={rows,admin:myProfile.id,size:items.length,before,restore,months,start};
    term.querySelector('input[value="'+months+'"]').checked=true;
    startField.value=start||'';
    $('mrDateTitle').textContent=(items.length>1?num(items.length)+'명 ':'')+'수강 기간 '+(before?'수정':'입력');
    $('mrDateList').innerHTML=items.map(({m,row})=>'<li><b>'+esc(m.name||'이름 없음')+' · '+esc(row.phone.slice(-4))+'</b><span>'+(row.end?'수강 종료일 ':'임시 기한 ')+esc(row.until)+'</span></li>').join('');
    $('mrDateReset').hidden=!before||!restore;
    $('mrDateError').textContent='';
    $('mrDateNote').textContent='한국 시간 기준입니다. 수료·결제 기록은 유지됩니다.';
    dateClear.checked=false;
    dateField.value=before||'';
    datePreview();
    dateDialog.showModal();
    $('mrDateList').scrollTop=0;
  }
  dateButton.onclick=()=>openDates(chosenPeriods().sort((a,b)=>visibleIds.indexOf(a.m.id)-visibleIds.indexOf(b.m.id)));
  dateCancel.onclick=()=>dateDialog.close();
  dateDialog.oncancel=e=>{if(savingDates)e.preventDefault();};
  $('mrDateForm').onsubmit=async e=>{
    e.preventDefault();
    if(!editingDates||savingDates||dateSave.disabled)return;
    const {rows,admin,size}=editingDates, clear=dateClear.checked;
    const {months,start,end}=clear?{end:null}:dateInput();
    if(!clear&&!end)return;
    editingDates=null;
    savingDates=dateCancel.disabled=dateSave.disabled=term.disabled=startField.disabled=dateField.disabled=dateClear.disabled=true;
    let saved=false;
    try{
      const session=await MONC.getSession();
      if(!admin||session?.user?.id!==admin||!dateDialog.open)throw Error();
      const {data,error}=await sb().rpc('admin_student_expiry',{
        p_action:clear?'clear_end':months?'set_term':'set_end',p_expected:months?{rows,start,months,end}:{rows,end}
      });
      if(error||data?.changed!==size){
        $('mrDateError').textContent=['selection_changed','date_protected'].includes(error?.message)
          ?'수강 정보가 변경되어 저장하지 않았습니다. 명단에서 다시 선택해 주세요.'
          :'저장을 확인하지 못했습니다. 최신 명단과 권한을 확인해 주세요.';
      }else{
        saved=true;
        dateDialog.close();
      }
    }catch{$('mrDateError').textContent='처리 결과를 확인하지 못했습니다. 명단을 다시 확인해 주세요.';}
    finally{
      selected.clear();
      try{await loadStudents();}catch{api.studentError=true;}
      savingDates=dateCancel.disabled=dateClear.disabled=false;
      if(saved)toast(num(size)+'명 수강 종료일 '+(clear?'초기화':'저장')+
        (api.studentError||periodError?' · 새로고침 필요':' · '+(clear?'임시 기한 복원':end<today()?'혜택 종료':end+'까지 적용')));
    }
  }
  function syncEnd(){
    bulkEnd.hidden=!studentTable||!selected.size||periodFilter==='ended'&&!chosenPeriods().some(({m})=>students.has(m.id));
    const items=bulkEnd.hidden?[]:chosenPeriods();
    dateButton.hidden=!items.length||!items.every(({row})=>canEnter(row)&&!row.end);
    dateButton.disabled=$('selAll').disabled||dateButton.hidden;
    if(bulkEnd.hidden)return;
    bulkEnd.disabled=$('selAll').disabled||!items.length;
    bulkEnd.textContent=num(selected.size)+'명 재학생 해제';
  }
  const endDialog=$('mrEndDialog'),saveEnd=$('mrEndSave'),cancelEnd=$('mrEndCancel');
  let pendingEnd=null, ending=false;
  bulkEnd.onclick=()=>{
    const items=chosenPeriods();
    if(!studentTable||!items.length||ending||bulkEnd.disabled)return;
    items.sort((a,b)=>visibleIds.indexOf(a.m.id)-visibleIds.indexOf(b.m.id));
    pendingEnd={admin:myProfile.id,expected:Object.fromEntries(items.map(({m,row})=>[m.id,row]))};
    $('mrEndTitle').textContent=num(items.length)+'명 재학생 해제';
    $('mrEndList').innerHTML=items.map(({m,row})=>'<li><div><b>'+esc(m.name||'이름 없음')+
      '</b> · '+esc(row.phone.slice(-4))+'</div><span>'+periodLabels[row.state]+(row.end?' · '+esc(row.end):'')+'</span></li>').join('');
    const unconfirmed=items.filter(x=>x.row.state!=='ended').length;
    $('mrEndWarning').hidden=!unconfirmed;
    $('mrEndWarningText').textContent='수강 종료가 확인되지 않은 '+num(unconfirmed)+'명도 해제합니다.';
    $('mrEndAck').checked=false;
    $('mrEndAck').required=!!unconfirmed;
    $('mrEndError').textContent='';
    saveEnd.disabled=!!unconfirmed;
    saveEnd.textContent=num(items.length)+'명 해제하기';
    endDialog.showModal();
    $('mrEndList').scrollTop=0;
  };
  $('mrEndAck').onchange=()=>{saveEnd.disabled=ending||!pendingEnd||!$('mrEndAck').checked;};
  endDialog.oncancel=e=>{if(ending)e.preventDefault();};
  cancelEnd.onclick=()=>endDialog.close();
  $('mrEndForm').onsubmit=async event=>{
    event.preventDefault();
    if(ending||!pendingEnd||saveEnd.disabled)return;
    ending=true;
    const {admin,expected}=pendingEnd,n=Object.keys(expected).length;
    saveEnd.disabled=cancelEnd.disabled=$('mrEndAck').disabled=true;
    pendingEnd=null;
    let success=false;
    try{
      const session=await MONC.getSession();
      if(!admin||session?.user?.id!==admin||!endDialog.open)throw Error();
      const {data,error}=await sb().rpc('admin_student_expiry',{p_action:'revoke',p_expected:expected});
      if(error||data?.changed!==n){
        $('mrEndError').textContent=error?.message==='selection_changed'
          ?'수강 정보나 혜택 기한이 변경되어 아무도 해제하지 않았습니다. 명단에서 다시 선택해 주세요.'
          :'해제 결과를 확인하지 못했습니다. 최신 명단과 권한을 확인해 주세요.';
      }else{
        success=true;
        endDialog.close();
      }
    }catch{$('mrEndError').textContent='처리 결과를 확인하지 못했습니다. 최신 명단을 확인해 주세요.';}
    finally{
      selected.clear();
      try{await loadStudents();}catch{api.studentError=true;}
      ending=false;
      cancelEnd.disabled=$('mrEndAck').disabled=false;
      if(success)toast(num(n)+'명 재학생 해제 완료'+(api.studentError?' · 새로고침 필요':''));
    }
  };

  function index(credits) {
    const day = today();
    const active = new Set((_students || []).filter(s => s.status === 'approved' && s.valid_until >= day).map(s => s.phone_norm));
    students = new Set();
    accessRows=new Map((_students||[]).map(s=>[s.phone_norm,s]));
    verifiedOwners=new Map();
    const owners = new Map();
    free.clear(); paid.clear(); courses.clear(); debts.clear();
    for (const m of members) {
      const phone = stuNorm(m.phone);
      if (!phone) continue;
      if (m.verified_at && !isArchived(m)) verifiedOwners.set(phone,verifiedOwners.has(phone)?null:m.id);
      if (m.verified_at && active.has(phone)) students.add(m.id);
      // 과거 비회원 신청은 번호가 한 계정에만 일치할 때 연결한다.
      owners.set(phone, owners.has(phone) ? null : m.id);
    }
    receipts = new Map();
    function add(id, source) {
      if (!id) return;
      if (!receipts.has(id)) receipts.set(id, new Set());
      receipts.get(id).add(source);
    }
    for (const a of _apps) {
      const id = a.member_id || owners.get(stuNorm(a.phone));
      if (a.pay_method === 'test' || ['cancelled','canceled','failed'].includes(a.payment_status)) continue;
      enroll(id,a,day);
      if (appFree(a)) { if (!a.refunded) free.add(id); continue; }
      if (!(appPaid(a) || a.refunded)) continue;
      if (!(Number(a.paid_amount) > 0 || Number(a.total_price) > 0 || (a.total_price == null && a.paid_amount == null))) continue;
      if (!a.refunded && a.payment_status !== 'refunded') paid.add(id);
      add(id, a.member_id ? '신청' : '신청(번호 일치)');
    }
    shortPrograms.addRounds(enroll,day);
    choices();
    _programBuyers.forEach(id => add(id, '답변 프로그램'));
    credits?.purchase.forEach(id => add(id, '크레딧'));
    for (const p of _appLab) if (p.amount > 0) add(p.user_id, '자료');
    for (const o of window.MONCOnlineRefunds.applications()) {
      if (o.total_price > 0 && (o.paid || o.refunded || o.payment_status === 'refund_required')) add(o.member_id, '온라인 강의');
    }
  }

  function clear() {
    periodFilter='all';
    schoolDesk.reset();
    shortPrograms.clear();
    filter.value = '';
    api.scope = 'all';
    _mFilter = $('mFilter').value = 'all';
    $('search').value = '';
    _cond = {cohort:'', unpaid:false, noSub:false, idleDays:0, tag:''};
    syncCondUI();
    selected.clear();
    $('mSegFold').open = false;
  }

  // 표·보드에서 실제로 보고 있던 순서를 유지한다. 명단 검색은 원래 화면의 필터를 바꾸지 않는다.
  const people = $('mrPeople'), find = $('mrFind'), toggle = $('mrSwitch');
  const narrow = matchMedia('(max-width: 819px)');
  const batch = 80;
  let railRows = [], railEnd = 0, railMap = new Map();
  function appendPeople() {
    const rows = railRows.slice(railEnd,railEnd+batch);
    if (!rows.length) return;
    railEnd += rows.length;
    people.insertAdjacentHTML('beforeend', rows.map(m => {
      const phone = m.phone ? stuFmt(stuNorm(m.phone)) || m.phone : m.email || '연락처 없음';
      const group = summary(rowsFor(m.id));
      return '<button type="button" data-person="'+esc(m.id)+'" aria-current="'+(m.id === currentId)+'">'
        + '<strong>'+esc(m.name || '이름 없음')+'</strong>'
        + (students.has(m.id) ? '<small>재학생</small>' : '')
        + '<span>'+esc(phone)+'</span><span>'+esc(group)+'</span></button>';
    }).join(''));
  }
  function highlight(reveal) {
    const prev = people.querySelector('[aria-current=true]');
    if (prev) prev.setAttribute('aria-current','false');
    const idx = railRows.findIndex(m => m.id === currentId);
    if (idx < 0) return;
    while (idx >= railEnd) appendPeople();
    const row = people.children[idx];
    row.setAttribute('aria-current','true');
    if (!reveal || !people.clientHeight) return;
    const box = people.getBoundingClientRect(), rect = row.getBoundingClientRect();
    if (rect.top < box.top || rect.bottom > box.bottom) {
      people.scrollTop += rect.top - box.top - (box.height - rect.height)/2;
    }
  }
  function populate(keepScroll = false) {
    const y = keepScroll ? people.scrollTop : 0;
    const q = find.value.trim().toLowerCase(), digits = phoneQuery(q);
    railRows = order.map(id => railMap.get(id)).filter(m => m && (!q ||
      (m.name || '').toLowerCase().includes(q) || (m.email || '').toLowerCase().includes(q)
      || (digits && stuNorm(m.phone).includes(digits))));
    $('mrRailCount').textContent = num(railRows.length)+'명';
    people.replaceChildren();
    const end = keepScroll ? Math.min(railRows.length,railEnd) : 0;
    railEnd = 0;
    do { appendPeople(); } while (railEnd < end);
    if (!railRows.length) people.innerHTML = '<p class="mr-empty">조건에 맞는 회원이 없습니다.</p>';
    people.scrollTop = y;
    highlight(!keepScroll && !q);
  }
  function syncRail(keepScroll) {
    railMap = new Map(members.map(m => [m.id,m]));
    populate(keepScroll);
  }
  function showPeople(on) {
    drawer.classList.toggle('show-people',on);
    toggle.textContent = on ? '상세' : '명단';
    toggle.setAttribute('aria-expanded',String(on));
    if (on) highlight(true);
  }
  narrow.addEventListener('change', () => { showPeople(false); highlight(true); });
  toggle.onclick = () => showPeople(!drawer.classList.contains('show-people'));
  find.oninput = () => populate();
  people.onscroll = () => {
    if (people.scrollHeight - people.scrollTop - people.clientHeight < 480) appendPeople();
  };
  people.onclick = event => {
    const row = event.target.closest('[data-person]');
    if (!row) return;
    if (row.dataset.person !== currentId) selectMember(row.dataset.person);
    else showPeople(false);
    if (narrow.matches) toggle.focus({preventScroll:true});
  };
  function move(offset) {
    const id = order[order.indexOf(currentId)+offset];
    if (!id) return;
    if (find.value) { find.value = ''; populate(); }
    selectMember(id);
  }
  // 회원을 바꾸거나 상태를 저장해도 상세의 메모·신청 편집 내용은 그대로 둔다.
  function drawStudentCard() {
    const box=$('mrDetailAccess');
    if (!box || !drawer.open) return;
    const m=members.find(m=>m.id===currentId);
    box.replaceChildren();
    if (!m || isArchived(m) || myProfile?.role!=='admin') return;
    const state=accessState(m);
    const action=(key,label,style='')=>'<button type="button" class="'+style+'" data-card="'+key+'">'+label+'</button>';
    const line=(title,value,buttons='',good=false)=>'<div class="mr-student-line"><div><span>'+title+'</span><strong'+(good?' class="ok"':'')+'>'+esc(value)+'</strong></div>'+buttons+'</div>';
    const retry=action('retry','다시 조회');
    box.onclick=null;
    if (!state || state.blocked) {
      if (state?.blocked) box.innerHTML=line('재학생 자격',state.blocked==='인증 필요'?'본인인증 후 등록 가능':'연결 계정 확인 필요');
      else if(api.studentError) {
        box.innerHTML=line('재학생 자격','명단 조회 실패',retry);
        box.querySelector('button').onclick=loadStudents;
      }
      else if(_membersTruncated||_loadErr['회원']) box.innerHTML=line('재학생 자격','회원 명단을 다시 불러와 주세요');
      else box.innerHTML=line('재학생 자격','확인 중');
      return;
    }
    const {phone,record,active,label}=state, pending=record?.status==='pending';
    const row=period(m);
    const status=active?'재학생':pending?'승인 대기':!record?'일반 회원':record.valid_until?'기간 만료':'자격 해제';
    let html=line('회원 구분',status,action('access',label,active?'is-active':'primary'),active);
    if (pending) html+=line('재학생 신청','거절 후 재신청 가능',action('remove','신청 거절'));
    if (record?.status==='approved' && record.valid_until) {
      const end=row?.end||record.valid_until;
      const term=row?.months===12?'1년':row?.months===6?'6개월':row?.courses?'수업 연동':row&&!row.end?'임시 기한':'';
      const range=(row?.start?row.start+' ~ ':'')+end+(row?.start?'':'까지');
      html+=line('수강 기간'+(term?' · '+term:''),range,canEnter(row)
        ?action('dates',row.end?'기간 수정':'기간 입력'):!row&&active?retry:'');
    }
    if (active) {
      const info=completion.card(phone,m.id);
      html+=line('정규반 8주 수료',info.label,info.retry?retry:info.action?action('completion',info.action,info.done?'':'primary'):'',info.done);
    }
    if (record && !pending) html+='<details><summary>명부 관리</summary>'+line('명단에서 삭제','명부 메모도 함께 삭제됩니다',action('remove','명단에서 빼기','danger'))+'</details>';
    box.innerHTML=html;
    box.onclick=async e=>{
      const b=e.target.closest('[data-card]');
      if(!b||!box.contains(b)||currentId!==m.id)return;
      switch(b.dataset.card){
        case 'access':openAccess(m.id);break;
        case 'remove':openAccess(m.id,true);break;
        case 'dates':openDates([{m,row:period(m)}]);break;
        case 'completion':completion.open(phone,m.name,m.id);break;
        case 'retry':b.disabled=true;try{await loadStudents();}finally{b.disabled=false;}break;
      }
    };
  }
  function position() {
    const i = order.indexOf(currentId);
    $('mrPosition').textContent = i < 0 ? '회원 상세' : num(i+1) + ' / ' + num(order.length);
    $('mrPrev').disabled = i <= 0;
    $('mrNext').disabled = i < 0 || i === order.length - 1;
    drawHistory();
    drawStudentCard();
    schoolDesk.card(members.find(m=>m.id===currentId));
    if ($('mrFacts')) {
      const facts = [];
      if (receipts.has(currentId)) facts.push('결제 이력 · ' + [...receipts.get(currentId)].join(', '));
      $('mrFacts').textContent = facts.join('  /  ');
    }
  }
  function open(id) {
    currentId = id;
    showPeople(false);
    if (!drawer.open) {
      drawer.showModal();
      find.value = '';
      syncRail(false);
    } else highlight(true);
    $('detail').scrollTop = 0;
    position();
    return ++api.version;
  }
  function close() {
    if (!drawer.open) return;
    const id = currentId;
    ++api.version;
    currentId = null;
    drawer.close();
    people.replaceChildren();
    railRows = [];
    railMap.clear();
    railEnd = 0;
    $('detail').replaceChildren();
    const target = $('mlist').querySelector('.minfo[data-id="'+ CSS.escape(id) +'"]');
    (target || $('search')).focus({preventScroll:true});
    if (target && (target.getBoundingClientRect().top < 0 || target.getBoundingClientRect().bottom > innerHeight)) {
      target.scrollIntoView({block:'nearest'});
    }
  }
  function refreshDetail(id, version) {
    if (api.version !== version || currentId !== id) return;
    renderMemberList();
    selectMember(id);
  }
  $('mrPrev').onclick = () => move(-1);
  $('mrNext').onclick = () => move(1);
  $('mrClose').onclick = close;
  drawer.oncancel = e => {
    e.preventDefault();
    if (drawer.classList.contains('show-people')) { showPeople(false); toggle.focus(); }
    else close();
  };

  function render({list, arcN, wantArc, appIdx, credIdx, tierOf, flagOf, seenOf}) {
    index(credIdx);
    const scope = wantArc ? 'archive' : api.scope;
    const quick=!board && ['all','students'].includes(scope);
    $('layout').classList.toggle('mr-quick',quick);
    const active = members.filter(m => !isArchived(m));
    shortPrograms.render(scope==='short',active);
    showFilters();
    const missing = [];
    if (!_appsLoaded || _appsTruncated || _loadErr['신청']) missing.push('신청');
    if (!api.creditsLoaded) missing.push('크레딧');
    if (!_actReady || _actMiss.includes('이용권')) missing.push('답변 프로그램');
    if (!_appLabLoaded || _appLabTrunc) missing.push('자료');
    if (!window.MONCOnlineRefunds.ready()) missing.push('온라인 강의');
    if (filter.value==='wonder') list = list.filter(m => progress?.passes.has(m.id));
    else if (filter.value) list = list.filter(m => filter.value==='multi'
      ? history(m.id).filter(r=>!r.pending && r.rank!==1).length>1 : rowsFor(m.id).length);
    const incomplete = (scope==='short'&&!shortPrograms.ready()) || (filter.value && (!progress || missing.includes('신청'))) || scope === 'paid' && missing.length || scope === 'students' && (!_students || api.studentError);
    const errors = [];
    if (_loadErr['회원']) errors.push('회원 목록을 읽지 못했습니다.');
    if (_membersTruncated) errors.push('일부 회원만 불러왔습니다. 인원과 목록이 실제보다 적습니다.');
    if (scope==='short' && api.finished && !shortPrograms.ready()) errors.push('단기 프로그램 명단을 불러오지 못했습니다.');
    if (api.studentError) errors.push('재학생 명단을 모두 읽지 못했습니다.');
    if (api.finished && missing.length && (scope === 'paid' || api.creditError || _loadErr['신청'] || _appsTruncated)) {
      errors.push('결제 이력 일부를 확인할 수 없습니다 (' + missing.join(', ') + ').');
    }
    if (api.finished && !progress) errors.push('기수별 미션과 수강 권한을 확인하지 못해 미제출 분류를 중지했습니다.');
    if (_actMiss.length) errors.push(_actMiss.join(', ') + ' 조회가 불완전합니다.');
    $('mrStatus').hidden = !errors.length;
    $('mrStatus').textContent = errors.join(' ') + (errors.length ? ' 새로고침 후 다시 확인하세요.' : '');
    $('mCount').textContent = num(active.length);
    $('mrStudents').textContent = !_students || api.studentError ? '–' : num(active.filter(m => students.has(m.id)).length);
    $('mrPaid').textContent = missing.length ? (api.finished && _actReady && (api.creditsLoaded || api.creditError) ? '확인 필요' : '–') : num(active.filter(m => receipts.has(m.id)).length);
    $('mrArchive').textContent = num(arcN);
    schoolDesk.update(scope==='students',active,students,period,!!periods);
    $('search').placeholder=scope==='students'?'이름, 반, 전화번호 검색':'이름, 전화번호, 이메일 검색';
    all('[data-scope]').forEach(b => b.setAttribute('aria-pressed', b.dataset.scope === scope));
    all('[data-view]').forEach(b => b.setAttribute('aria-pressed', b.dataset.view === (board ? 'board' : 'table')));
    if (scope === 'short') list = list.filter(m=>shortPrograms.filtered(m.id).length);
    if (scope === 'students') {
      list=list.filter(m=>schoolDesk.assigned?schoolDesk.has(m.id):students.has(m.id)||(!board&&period(m)?.state==='ended'));
      list=schoolDesk.filter(list);
    }
    if (scope === 'paid') list = list.filter(m => receipts.has(m.id));
    if (_loadErr['회원']) list = [];
    list=periodList(list,scope==='students'&&!board);
    if ($('mrSort').value === 'name') list.sort((a,b) => (a.name || '힣').localeCompare(b.name || '힣','ko'));
    if ($('mrSort').value === 'seen') list.sort((a,b) => seenOf.get(b.id) - seenOf.get(a.id));
    schoolDesk.order(list);
    visibleIds = list.map(m => m.id);
    const visible = new Set(visibleIds);
    for (const id of selected) if (!visible.has(id)) selected.delete(id);
    const locked = !!incomplete || !!_loadErr['회원'] || !list.length || _membersTruncated;
    $('selAll').disabled = locked;
    $('mrResult').textContent = (incomplete ? '확인된 ' : '') + num(list.length) + '명';
    const hint = [];
    if (studentTable) hint.push(periodError?'수강 종료일 조회 실패 · 새로고침해 주세요.':!periods?'수강 종료일을 확인하고 있습니다.':
      periodFilter==='unknown'?'개강일과 과정이 같은 회원을 선택해 수강 기간을 한 번에 입력하세요.':
      periodFilter==='ended'?'재학생 혜택이 종료된 명단입니다. 직접 입력한 날짜는 여기서 수정할 수 있습니다.':
      '수강 종료일까지 재학생 혜택이 적용되고 다음 날 0시에 자동 종료됩니다.');
    if (scope === 'paid') hint.push('신청·온라인 강의·답변 프로그램·자료·크레딧 결제 기준입니다. 환불 포함, 무료·무상 지급 제외.');
    if (filter.value==='wonder') hint.push('원더몬크 확정 명단입니다. 별도 재학생 승인이 있는 회원에게만 재학생 표시가 붙습니다.');
    if (board) hint.push('미입금 → 기수 미확정 → 미제출 순으로 한 번씩 표시합니다. 미제출은 진행 중인 기수에 답변과 파일이 모두 없는 경우입니다.');
    $('mrHint').textContent = hint.join(' ');
    $('mrHint').hidden = !hint.length;

    const ready = tierReady();
    const subs = _actReady && !_actMiss.includes('챌린지 제출물');
    const answers = _actReady && !_actMiss.includes('저장한 답변');
    const lanes = labels.map(() => []);
    const due = m => filter.value && !['multi','wonder'].includes(filter.value) ? rowsFor(m.id).reduce((n,r)=>n+r.due,0) : debts.get(m.id)||0;

    function item(m, lane) {
      const id = esc(m.id), name = esc(m.name || '이름 없음');
      const badge = mBadges(flagOf.get(m.id), m, ready ? tierOf.get(m.id) : null);
      const role = m.is_owner ? '오너' : m.role === 'admin' ? '관리자' : '';
      const phone = esc(m.phone ? stuFmt(stuNorm(m.phone)) || m.phone : '번호 없음');
      const email = esc(m.email || '이메일 없음');
      const rows = rowsFor(m.id);
      const tasks = lane===0 ? rows.filter(r=>r.due) : lane===1 || lane===2 ? rows.filter(r=>r.rank===lane) : rows;
      const cohort = board && lane<3 ? tasks.map(r=>esc(r.label)).join(' · ') : esc(summary(rows));
      const count = filter.value ? rows.reduce((n,r)=>n+r.count,0) : submissionTotal(m.id,_subCount.get(m.id)||0);
      const status = !appIdx ? '–' : due(m) ? '<span class="mr-due">미입금 ' + due(m) + '건</span>'
        : paid.has(m.id) ? '입금 완료' : free.has(m.id) ? '무료 신청' : receipts.has(m.id) ? '결제 이력' : '–';
      const when = esc(seenLabel(seenOf.get(m.id)) || '–');
      const shortLabel = progress?.passes.has(m.id)?'원더몬크':shortPrograms.rows(m.id).length?'단기':'';
      const who = '<span class="mr-name"><b>' + name + '</b>' + (role ? '<small>'+role+'</small>' : '') + (students.has(m.id) ? '<small>재학생</small>' : '') + (shortLabel && scope!=='short' ? '<small>'+shortLabel+'</small>' : '') + '</span>';
      const badges = '<span class="mr-state">' + badge + '</span>';
      const contact = '<span class="mr-contact">' + phone + '<small title="' + email + '">' + email + '</small></span>';
      const body = board
        ? who + badges + (scope==='short'?'<span class="mr-task">'+shortPrograms.cell(m.id)+'</span>':'') + '<span class="mr-task">' + (lane === 0 ? status + (cohort?' · ':'') : '') + cohort + (lane === 2 ? ' · 제출 0건' : '') + '</span>' + contact + '<span class="mr-time">'+when+'</span>'
        : who + contact + badges + '<span class="mr-class">'+(scope==='short'?shortPrograms.cell(m.id):scope==='students'?schoolDesk.label(m):cohort)+'</span><span class="mr-pay">'+status+'</span>'
          + '<span class="mr-stat"><span class="mr-sr">제출 </span>'+(subs && (!filter.value || progress) ? num(count) : '–')+'</span>'
          + '<span class="mr-stat"><span class="mr-sr">답변 </span>'+(answers ? num(_ansCount.get(m.id)||0) : '–')+'</span>'
          + '<span class="mr-stat"><span class="mr-sr">크레딧 </span>'+(api.creditsLoaded ? num(_credBal.get(m.id)||0) : '–')+'</span>'
          + '<span class="mr-time">'+when+'</span>';
      return '<li class="mitem" data-id="'+id+'"><input type="checkbox" class="mchk" data-id="'+id+'" aria-label="'+name+' 선택" '+(selected.has(m.id)?'checked':'')+'>'
        + '<button class="minfo '+(board?'':'mr-grid')+'" data-id="'+id+'" aria-haspopup="dialog">'+body+'</button>'
        + (quick?'<span class="mr-access">'+accessButton(m)+'</span>':'')+'</li>';
    }
    const host = $('mlist'), more = $('mMore');
    more.hidden = true;
    host.classList.toggle('mr-board', board);
    $('mrColumns').hidden = board || !list.length;
    $('mrLanes').hidden = !board || !list.length;
    order = visibleIds;
    if (!list.length) {
      const wait = incomplete || (!ready && !['all','archived'].includes(_mFilter));
      const msg = wait || _loadErr['회원'] ? (errors.length ? '명단을 확인할 수 없습니다.' : '회원 정보를 확인하고 있습니다…')
        : wantArc && !arcN ? '보관한 회원이 없습니다.' : '조건에 맞는 회원이 없습니다.';
      host.innerHTML = '<li class="mr-empty">'+msg+'</li>';
    } else if (board) {
      for (const m of list) {
        const rows = rowsFor(m.id);
        const lane = due(m) ? 0 : rows.some(r=>r.rank===1) ? 1 : rows.some(r=>r.rank===2) ? 2 : 3;
        lanes[lane].push(m);
      }
      order = lanes.flat().map(m => m.id);
      $('mrLanes').innerHTML = labels.map((title,i) => '<button data-jump="'+i+'"'+(lanes[i].length?'':' disabled')+'>'+title+' <b>'+num(lanes[i].length)+'</b></button>').join('');
      host.innerHTML = lanes.map((rows,i) => {
        const n = limits[i] || page;
        const cards = rows.slice(0,n).map(m => item(m,i)).join('');
        return '<li class="mr-lane" id="mrLane'+i+'"><h3>'+labels[i]+' <span>'+num(rows.length)+'</span></h3><ul>'
          + (cards || '<li class="mr-empty">해당 회원 없음</li>') + '</ul>'
          + (n < rows.length ? '<button class="mr-more" data-more="'+i+'">더 보기 · '+num(rows.length-n)+'명 남음</button>' : '')+'</li>';
      }).join('');
    } else {
      host.innerHTML = list.slice(0,_mShown).map(m => item(m)).join('');
      if (list.length > _mShown) {
        more.hidden = false;
        more.innerHTML = '<span>'+num(_mShown)+' / '+num(list.length)+'명 표시</span><button class="btn btn-ghost btn-sm" id="mMoreBtn">더 보기</button>';
      }
    }
    syncBulkUI();
    if (drawer.open) { syncRail(true); position(); }
  }
  root.addEventListener('change', e => {
    const el = e.target;
    if (el.matches('.mchk')) {
      if (el.checked) selected.add(el.dataset.id);
      else selected.delete(el.dataset.id);
      syncBulkUI();
    }
  });
  $('mrSort').onchange = () => mReset();
  function switchSchool(key){
    periodFilter=key==='ended'?'ended':'all';
    board=false;
    schoolDesk.select(key);
    mReset();
  }
  $('schoolTabs').onclick=e=>{
    const key=e.target.closest('[data-school]')?.dataset.school;
    if(key){switchSchool(key);rememberAdminView()}
  };
  $('stuFold').addEventListener('toggle',()=>{
    if(!$('stuFold').open&&schoolDesk.pendingOnly())switchSchool('all');
  });
  $('mrReset').onclick = () => { const school=api.scope==='students'; clear(); if(school)api.scope='students';mReset(); };
  // 관리 도구는 하나씩 열고, 적용한 검색 조건은 도구를 바꿔도 유지한다.
  const panels = all('.mr-options [data-fold],#schoolHead [data-fold]').map(b => $(b.dataset.fold));
  function closePanels(except) {
    for (const panel of panels) if (panel !== except) panel.open = false;
  }
  all('[data-fold]').forEach(b => {
    const fold = $(b.dataset.fold);
    b.setAttribute('aria-controls',fold.id);
    b.setAttribute('aria-expanded',fold.open);
    fold.addEventListener('toggle', () => {
      b.setAttribute('aria-expanded',fold.open);
      if (fold.open && panels.includes(fold)) closePanels(fold);
    });
    b.onclick = () => { fold.open = !fold.open; };
  });
  all('[data-scope]').forEach(b => b.onclick = () => {
    const scope = b.dataset.scope;
    closePanels();
    if (scope === 'archive' || _mFilter === 'archived') {
      clear();
      if (scope === 'archive') _mFilter = $('mFilter').value = 'archived';
    }
    api.scope = scope === 'archive' ? 'all' : scope;
    mReset();
  });
  all('[data-view]').forEach(b => b.onclick = () => {
    board = b.dataset.view === 'board';
    if(board&&api.scope==='students'){schoolDesk.select('all');periodFilter='all'}
    renderMemberList();
  });
  root.addEventListener('click', e => {
    const b = e.target.closest('button');
    if (!b) return;
    if(b.dataset.editDate){
      const m=members.find(m=>m.id===b.dataset.editDate);
      if(m)openDates([{m,row:period(m)}]);
      return;
    }
    if (b.dataset.access) {openAccess(b.dataset.access);return;}
    if (b.matches('.minfo')) selectMember(b.dataset.id);
    if (b.id === 'mMoreBtn') { _mShown += M_PAGE; renderMemberList(); }
    if (b.dataset.more != null) {
      const i = +b.dataset.more;
      limits[i] = (limits[i] || page) + page;
      renderMemberList();
    }
    if (b.dataset.jump != null) $('mrLane'+b.dataset.jump).scrollIntoView({block:'start'});
  });
  // 메뉴에서 지정한 회원 구분과 보기 방식만 방문 기록에 남긴다.
  function snapshot(){return {scope:api.scope,board,school:schoolDesk.tab,approval:$('stuFold').open};}
  function restore(view){
    if(!['all','students','short','paid'].includes(view.scope))return;
    if(api.scope!==view.scope||board!==view.board){
      api.scope=view.scope;board=!!view.board;mReset();
    }
    if(view.scope==='students'&&!board)switchSchool(view.school||'all');
    $('stuFold').open=view.scope==='students'&&!!view.approval;
  }
  function jump(focus){
    closePanels();
    if(focus!=='board'||api.scope==='students')clear();
    if(focus==='short'||focus==='programs')api.scope='short';
    if(focus==='enrolled'||focus==='students'){
      api.scope='students';switchSchool(focus==='students'?'pending':'all');return;
    }
    if(focus==='paid')api.scope='paid';
    board=focus==='board';mReset();
    if(focus==='programs')$('spManage').click();
  }
  return Object.assign(api, {snapshot,restore,jump,today,pendingOnly:schoolDesk.pendingOnly, loadPeriods,syncEnd,phoneQuery, load, reloadProgress:async()=>{try{await loadProgress();}catch{progress=null;}}, indexFiles, submissionTotal, clear, open, close, render, position, drawStudentCard, refreshDetail, resetPages:() => {limits = [];}});
})();
