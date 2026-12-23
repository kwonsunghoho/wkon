/* 가입 전에 보이는 것은 필수 동의와 입력 폼뿐이다. 인증·저장 전에 계정과 동의를 다시 확인한다. */
(() => {
  const flow = window.MONCSignup;
  const $ = id => document.getElementById(id);
  const query = new URLSearchParams(location.search);
  const verifyOnly = query.get('verify') === '1';
  const forcePhone = query.get('finish') === '1';
  const destination = new URL(flow.destination, location.href);
  const wonderSignup = !verifyOnly && destination.pathname.endsWith('/wonder.html') &&
    destination.searchParams.get('apply') === '1' && Boolean(destination.searchParams.get('program'));
  const idPattern = /^identity-verification-[0-9a-fA-F-]{36}$/;
  const returnedId = query.get('identityVerificationId');
  if (idPattern.test(returnedId || '')) {
    // 새 인증은 시작한 탭에 발급 정보가 있다. 이전 배포에서 이미 진행 중인 복귀도 받는다.
    if (query.get('idv') !== '1' || flow.read('monc_idv_user:' + returnedId)) {
      flow.write('monc_idv_back', returnedId);
      flow.write('monc_idv_verify_only', verifyOnly ? '1' : '');
    }
    const clean = new URL(location.href);
    clean.searchParams.delete('identityVerificationId');
    history.replaceState(history.state, '', clean.pathname + clean.search + clean.hash);
  }
  let uid, profile, consented, returning, termsOnly, identityMode, duplicate;
  let busy = true;
  const providerLabel = p => p === 'kakao' ? '카카오' : p === 'google' ? '구글' : '';
  function status(message = '', error = false) {
    $('status').textContent = message;
    $('status').classList.toggle('err', error);
  }
  function controls() {
    $('continueBtn').disabled = busy || (!consented && !$('agreeChk').checked);
    for (const id of ['agreeChk', 'declineBtn', 'later', 'dupGo', 'dupRetry']) $(id).disabled = busy;
    $('changeMethod').setAttribute('aria-disabled', String(busy));
  }
  async function act(fn) {
    if (busy) return;
    busy = true; controls(); status();
    try { await fn(); }
    catch (_) { status('처리하지 못했어요. 잠시 후 다시 시도해 주세요.', true); }
    finally { busy = false; controls(); }
  }
  async function sameMember() {
    const current = await MONC.getSession();
    if (current && current.user.id === uid) return true;
    location.replace(flow.picker());
    return false;
  }
  async function allowSubmission() {
    if (!await sameMember()) return false;
    if (!consented) {
      if (!$('agreeChk').checked) { $('agreeChk').focus(); return false; }
      if (!await MONC.recordConsent() && !await MONC.hasConsented()) {
        status('약관 동의를 저장하지 못했어요. 다시 시도해 주세요.', true);
        return false;
      }
      consented = true;
      $('agreement').hidden = $('consentActions').hidden = true;
    }
    return MONC.requireConsent();
  }
  function display() {
    $('title').textContent = termsOnly ? '이용약관 동의' : verifyOnly ? '휴대폰 본인인증' : '가입 마무리';
    $('manualFields').hidden = termsOnly || identityMode;
    $('agreement').hidden = $('consentActions').hidden = consented;
    $('later').hidden = !returning;
    $('idvNote').hidden = termsOnly || !identityMode;
    $('continueBtn').textContent = termsOnly ? '동의하고 계속하기' : identityMode ? '휴대폰 본인인증' : '가입 완료하기';
    if (flow.studentEntry && !termsOnly) {
      $('title').textContent = verifyOnly ? '재학생 신청' : '가입 및 재학생 신청';
      $('idvNote').hidden = false;
      $('idvNote').textContent = identityMode
        ? '인증을 마치면 신청이 접수돼요. 학원에서 확인한 뒤 재학생으로 승인해 드려요.'
        : '지금은 가입만 가능해요. 재학생 신청은 휴대폰 본인인증이 필요해요.';
      if (identityMode) $('continueBtn').textContent = '본인인증하고 재학생 신청';
    }
    $('signupForm').hidden = false;
    controls();
  }
  function complete() {
    if (verifyOnly) { flow.returnToPage(); return; }
    return flow.finish(profile);
  }
  function passVerification() {
    flow.write('monc_idv_pass', '1');
    flow.returnToPage();
  }
  function showDuplicate(result) {
    duplicate = {provider: result.provider, fresh: result.me_fresh === true};
    const label = providerLabel(duplicate.provider);
    $('dupSub').textContent = label ? '이 번호는 ' + label + ' 계정으로 가입되어 있어요.' : '이 번호로 가입한 계정으로 로그인해 주세요.';
    $('dupGo').textContent = label ? label + '로 로그인' : '기존 계정으로 로그인';
    $('dupRetry').textContent = identityMode ? '다시 인증하기' : '번호 다시 입력하기';
    $('dupNote').hidden = duplicate.fresh;
    $('title').hidden = $('method').hidden = $('signupForm').hidden = true;
    $('dupView').hidden = false;
    $('dupTitle').focus();
    status();
  }
  function clearPending() {
    flow.write('monc_idv_back', '');
    flow.write('monc_idv_verify_only', '');
  }
  // 학생 신청 버튼으로 시작한 인증에만 연결한다. 주소 방문이나 일반 로그인은 신청이 아니다.
  let studentAttempt = '';
  function clearAttempt(id) {
    flow.write('monc_idv_user:' + id, '');
    flow.write('monc_student_idv:' + id, '');
    studentAttempt = '';
  }
  async function confirmIdentity(id) {
    if (!await sameMember() || !await MONC.requireConsent()) return;
    status('인증 결과를 확인하고 있어요…');
    flow.write('monc_idv_back', id);
    const {data, error} = await MONC.sb.functions.invoke('verify-identity', {body: {identityVerificationId: id}});
    if (error) {
      let detail = error.context && error.context.status ? 'HTTP ' + error.context.status : '';
      try {
        const body = await error.context.clone().json();
        if (body.code) detail = [detail, body.code].filter(Boolean).join(' · ');
      } catch (_) {}
      status('인증 결과를 확인하지 못했어요. 다시 시도해 주세요.' + (detail ? ' (' + detail + ')' : ''), true);
      return;
    }
    clearPending();
    const apply = flow.studentEntry && (studentAttempt === id || flow.read('monc_student_idv:' + id) === uid);
    clearAttempt(id);
    if (!await sameMember()) return;
    if (data && data.ok) {
      if (apply) {
        status('재학생 신청을 접수하고 있어요…');
        // 기존 승인 대기·승인 회원은 서버가 그대로 유지한다. 실패해도 가입은 마친다.
        let result;
        try { result = await MONC.requestStudent(); } catch (_) {}
        if (!await sameMember()) return;
        flow.write('monc_student_retry', result?.ok ? '' : uid);
      }
      await complete(); return;
    }
    if (data && data.code === 'dup_phone') { showDuplicate(data); return; }
    if (data && data.code === 'not_ready') {
      if (verifyOnly) { passVerification(); return; }
      identityMode = false; display(); status('지금은 이름과 휴대폰 번호를 직접 입력해 주세요.'); return;
    }
    const messages = {
      bad_phone: '휴대폰 번호를 확인할 수 없어요. 인증창에서 휴대폰(통신사) 인증을 선택해 주세요.',
      verification_used: '이미 사용된 인증이에요. 휴대폰 인증을 다시 진행해 주세요.',
      not_verified: '인증이 완료되지 않았어요. 다시 시도해 주세요.'
    };
    status(data && messages[data.code] || '인증을 완료하지 못했어요.' + (data && data.code ? ' (' + data.code + ')' : ''), true);
  }
  async function openIdentity() {
    const pending = flow.read('monc_idv_back');
    if (idPattern.test(pending)) { await confirmIdentity(pending); return; }
    if (window.MONC_INAPP || !window.PortOne || !window.moncPay?.identityChannel) {
      if (verifyOnly) { passVerification(); return; }
      identityMode = false; display(); status('이름과 휴대폰 번호를 직접 입력해 주세요.'); return;
    }
    const id = 'identity-verification-' + (crypto.randomUUID ? crypto.randomUUID() :
      'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, c => {
        const n = Math.random() * 16 | 0;
        return (c === 'x' ? n : n & 3 | 8).toString(16);
      }));
    // 계정을 바꾼 후 뒤늦게 돌아온 이전 인증을 새 계정에 적용하지 않는다.
    flow.write('monc_idv_user:' + id, uid);
    if (flow.studentEntry) {
      studentAttempt = id;
      flow.write('monc_student_idv:' + id, uid);
    }
    const redirectUrl = new URL(flow.url('onboarding.html', verifyOnly ? {idv: '1', verify: '1'} : {idv: '1'}), location.href).href;
    status('휴대폰 인증창을 여는 중이에요…');
    let response;
    try {
      response = await PortOne.requestIdentityVerification({storeId: moncPay.storeId, channelKey: moncPay.identityChannel, identityVerificationId: id, redirectUrl});
    } catch (_) { clearAttempt(id); status('인증창을 열지 못했어요. 다시 시도해 주세요.', true); return; }
    if (!response || response.code != null) { clearAttempt(id); status(); return; }
    await confirmIdentity(response.identityVerificationId || id);
  }
  async function configureForm() {
    let pending = flow.read('monc_idv_back');
    const owner = pending && flow.read('monc_idv_user:' + pending);
    if (pending && (!idPattern.test(pending) || (owner && owner !== uid))) {
      clearAttempt(pending); clearPending(); pending = '';
    }
    if (consented && pending) {
      identityMode = true; display();
      await confirmIdentity(pending);
      return;
    }
    if (verifyOnly && consented) {
      try {
        const {data} = await MONC.sb.from('members').select('verified_at').eq('id', uid).single();
        if (data && data.verified_at) { await complete(); return; }
      } catch (_) {}
    }
    if (!verifyOnly && consented && (profile.phone || (profile.role === 'admin' && !forcePhone))) {
      await complete(); return;
    }
    identityMode = false;
    if (!termsOnly && !wonderSignup && window.moncPay?.identityChannel && window.PortOne && !window.MONC_INAPP) {
      try {
        const {data} = await MONC.sb.functions.invoke('verify-identity', {body: {probe: true}});
        identityMode = !!(data && data.ok);
      } catch (_) {}
    }
    if (!termsOnly && verifyOnly && !identityMode) { passVerification(); return; }
    display();
    status();
  }
  async function submit() {
    let name, phone;
    if (!termsOnly && !identityMode) {
      name = $('obName').value.trim();
      const number = $('obPhone').value.trim();
      if (!window.MONC_PHONE) { status('입력값을 확인할 수 없어요. 화면을 다시 불러와 주세요.', true); $('retry').hidden = false; return; }
      const nc = MONC_PHONE.checkName(name), pc = MONC_PHONE.check(number);
      if (!nc.ok) { status(nc.message, true); $('obName').focus(); return; }
      if (!pc.ok) { status(pc.message, true); $('obPhone').classList.add('is-err'); $('obPhone').focus(); return; }
      $('obPhone').classList.remove('is-err');
      phone = MONC_PHONE.format(pc.digits);
    }
    if (!await allowSubmission()) return;
    if (termsOnly) {
      termsOnly = false;
      await configureForm();
      return;
    }
    if (identityMode) { await openIdentity(); return; }
    status('가입 정보를 저장하고 있어요…');
    const result = await MONC.saveMyProfile({name, phone});
    if (!await sameMember()) return;
    if (result && result.ok) { await complete(); return; }
    if (result && result.code === 'dup_phone') { showDuplicate(result); return; }
    if (result && result.code === 'no_session') { location.replace(flow.url('login.html')); return; }
    const messages = {rate_limited: '시도가 너무 많아요. 24시간 뒤 다시 시도해 주세요.', bad_phone: '휴대폰 번호를 다시 확인해 주세요.'};
    status(result && messages[result.code] || '가입 정보를 저장하지 못했어요. 다시 시도해 주세요.', true);
  }
  $('changeMethod').href = flow.picker();
  $('changeMethod').addEventListener('click', e => {
    e.preventDefault();
    if (!busy) location.replace(flow.picker());
  });
  $('agreeChk').addEventListener('change', controls);
  $('signupForm').addEventListener('submit', e => { e.preventDefault(); act(submit); });
  $('retry').addEventListener('click', () => location.reload());
  $('dupRetry').addEventListener('click', () => {
    $('dupView').hidden = true;
    $('title').hidden = false; $('method').hidden = verifyOnly;
    display();
    (identityMode ? $('continueBtn') : $('obPhone')).focus();
  });
  $('dupGo').addEventListener('click', () => act(async () => {
    if (!duplicate || !await sameMember()) return;
    if (duplicate.fresh) {
      if (!confirm('방금 만든 계정을 삭제하고 기존 계정으로 로그인할까요? 기존 계정의 기록은 보존됩니다.')) return;
      if (await MONC.deleteMyAccount() === 'failed') { status('계정을 정리하지 못했어요. 다시 시도해 주세요.', true); return; }
      duplicate.fresh = false;
    }
    if (providerLabel(duplicate.provider)) {
      if (!await flow.signIn(duplicate.provider)) location.replace(flow.picker());
    } else {
      location.replace(flow.picker());
    }
  }));
  $('declineBtn').addEventListener('click', () => act(async () => {
    if (consented || !await sameMember()) return;
    const message = returning ? '계정을 삭제하면 저장한 답변·소재·남은 크레딧이 함께 삭제됩니다. 정말 삭제할까요?' : '동의하지 않고 방금 만든 계정 정보를 삭제할까요?';
    if (!confirm(message)) return;
    if (await MONC.deleteMyAccount() === 'failed') { status('계정 정보를 삭제하지 못했어요. 다시 시도해 주세요.', true); return; }
    flow.clearVerification();
    await MONC.signOut();
  }));
  $('later').addEventListener('click', () => act(async () => { if (returning && !consented && await sameMember()) await MONC.signOut(); }));
  async function init() {
    if (!window.MONC) throw Error('로그인 모듈');
    const session = await MONC.getSession();
    if (!session) { location.replace(flow.url('login.html')); return; }
    uid = session.user.id;
    const label = providerLabel(session.user.app_metadata?.provider);
    $('providerName').textContent = label ? label + '로 가입 중' : '가입 진행 중';
    $('method').hidden = verifyOnly;
    [profile, consented] = await Promise.all([MONC.getMyProfile(), MONC.hasConsented()]);
    if (!profile) throw Error('회원 정보');
    if (consented && !await MONC.requireConsent()) return;
    if (!consented) {
      let prior;
      try { prior = await MONC.getConsent(); } catch (_) {}
      returning = prior === undefined || !!(prior && prior.agreed_at);
      if (returning) $('declineNote').textContent = '계정을 삭제하면 저장한 답변·소재·남은 크레딧도 함께 삭제됩니다.';
    }
    termsOnly = !consented && (returning || verifyOnly || !!profile.phone || (profile.role === 'admin' && !forcePhone));
    if (termsOnly) $('providerName').textContent = label ? label + '로 로그인 중' : '로그인 중';
    $('agreeChk').checked = false;
    $('obName').value = profile.name || '';
    $('obPhone').value = profile.phone || '';
    await configureForm();
  }
  document.addEventListener('DOMContentLoaded', async () => {
    try { await init(); }
    catch (_) { status('가입 정보를 불러오지 못했어요. 다시 시도해 주세요.', true); $('retry').hidden = false; }
    finally { busy = false; controls(); }
  });
  window.addEventListener('pageshow', async e => {
    if (!e.persisted || !uid || !await sameMember()) return;
    busy = false; controls(); status();
  });
})();
