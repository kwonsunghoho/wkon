// 재학생 자격과 정규반 수료는 별도 기록이다. 회원 연결과 변경 권한은 서버에서 확인한다.
function studentCompletions({client, redraw, notify}) {
  const list = document.getElementById('stuList');
  const filter = document.getElementById('stuCompletionFilter');
  const retry = document.getElementById('stuCompletionRetry');
  const dlg = document.getElementById('stuCompletionDialog');
  const save = dlg.querySelector('[data-save]');
  const cancel = dlg.querySelector('[data-cancel]');
  const error = dlg.querySelector('[role=alert]');
  let records = {}, writable = false, failed = false, busy = false, selected, request = 0;
  async function load() {
    const version = ++request;
    try {
      const result = await client().rpc('admin_student_completions', {p_action:'list'});
      if (version !== request) return;
      if (result.error || !result.data?.entries) throw Error();
      records = result.data.entries;
      writable = result.data.can_write === true;
      failed = false;
    } catch {
      if (version !== request) return;
      records = {};
      failed = true;
      writable = false;
      filter.value = 'all';
    }
    retry.hidden = !failed;
    filter.disabled = failed;
  }
  function matches(student) {
    const state = records[student.phone_norm]?.state;
    switch (filter.value) {
      case 'missing': return state === 'missing' || state === 'active';
      case 'complete': return state === 'manual' || state === 'course';
      default: return true;
    }
  }
  function controls(student) {
    const phone = student.phone_norm;
    if (failed || student.status !== 'approved' || !/^\d+$/.test(phone)) return '';
    const item = records[phone];
    if (!item) return '<span class="sc-note">회원 연결 확인</span>';
    const state = item.state;
    if (state === 'course') return '<span class="sc-pass">8주 수료 · 정규반</span>';
    const done = state === 'manual';
    const title = done ? '8주 수료' : state === 'active' ? '정규반 수강 중' : '수료 미등록';
    if (!writable) return '<span class="'+(done?'sc-pass':'sc-note')+'">'+title+'</span>';
    return '<button type="button" class="sc-change'+(done?' sc-done':'')+'" data-sc="'+phone+'" aria-label="'+
      (done?'8주 수료 등록 취소':title+' · 8주 수료 등록')+'">'+(done?'8주 수료 ✓':state==='active'?'수강 중 · 수료 등록':'8주 수료 등록')+'</button>';
  }
  function card(phone, id) {
    if (failed) return {label:'조회 실패',retry:true};
    const item = records[phone];
    if (!item || item.id !== id) return {label:'회원 연결 확인',retry:true};
    const labels = {course:'수료 · 정규반',manual:'수료 · 직접 등록',active:'정규반 수강 중',missing:'미등록'};
    const done = item.state === 'manual' || item.state === 'course';
    const editable = writable && ['manual','missing','active'].includes(item.state) && item.revision != null;
    return {label:labels[item.state] || '확인 필요',done,action:editable && (done?'수료 등록 취소':'8주 수료 등록')};
  }
  filter.onchange = () => redraw(true);
  retry.onclick = async () => { retry.disabled = true; await load(); retry.disabled = false; redraw(); };
  function open(phone, name, id) {
    if (busy || dlg.open || !card(phone,id).action) return;
    const item = records[phone];
    const revoke = item.state === 'manual';
    selected = {p_action:revoke?'revoke':'record',p_phone:phone,p_member:item.id,p_revision:item.revision};
    dlg.querySelector('h2').textContent = revoke ? '8주 수료 등록을 취소할까요?' : '8주 정규반 수료를 확인하셨나요?';
    dlg.querySelector('strong').textContent = (name || '이름 없음') + ' · 끝번호 ' + phone.slice(-4);
    dlg.querySelector('p').textContent = revoke ? '직접 등록한 수료 기록만 취소합니다. 기존 스터디 신청과 재학생 자격은 유지됩니다.' :
      (item.state === 'active' ? '현재 정규반 수강 중입니다. 이전에 8주 과정을 수료한 기록이 있을 때만 등록해 주세요. ' : '') +
      '만능답변 10개 설계반과 실전모의면접반의 신청 자격에 반영됩니다. 현재 수업 진도는 유지됩니다.';
    save.textContent = revoke ? '수료 등록 취소' : '수료 등록';
    save.disabled = false;
    save.hidden = false;
    cancel.textContent = '돌아가기';
    error.textContent = '';
    dlg.showModal();
  }
  list.addEventListener('click', e => {
    const button = e.target.closest('[data-sc]');
    if (!button) return;
    const phone = button.dataset.sc;
    open(phone,button.closest('.stu-row').querySelector('.stu-main b').textContent,records[phone]?.id);
  });
  cancel.onclick = () => dlg.close();
  dlg.oncancel = e => { if (busy) e.preventDefault(); };
  save.onclick = async () => {
    if (busy || !selected || !dlg.open || save.hidden) return;
    busy = save.disabled = cancel.disabled = true;
    let saved = false;
    try {
      const result = await client().rpc('admin_student_completions',selected);
      saved = !result.error && result.data?.ok === true;
    } catch { /* 응답이 끊긴 경우에도 서버의 최근 상태를 다시 읽는다. */ }
    await load();
    busy = cancel.disabled = false;
    if (saved) {
      dlg.close();
      notify(selected.p_action === 'record' ? '8주 수료를 등록했습니다.' : '수료 등록을 취소했습니다.');
    } else {
      error.textContent = '저장 여부를 확인하지 못했습니다. 돌아가서 최신 상태와 권한을 확인해 주세요.';
      save.hidden = true;
      cancel.textContent = '돌아가기';
      cancel.focus();
    }
    redraw();
  };
  return {load, matches, controls, card, open, available:()=>!failed};
}
