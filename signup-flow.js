/* 가입 두 화면에서 복귀 주소와 로그인 방법 선택을 함께 관리한다. */
window.MONCSignup = (() => {
  const returnKey = 'monc_return_to';
  function read(key) {
    try { return sessionStorage.getItem(key) || ''; } catch (_) { return ''; }
  }
  function write(key, value) {
    try {
      if (value) sessionStorage.setItem(key, value);
      else sessionStorage.removeItem(key);
    } catch (_) {}
  }
  function safeReturn(value) {
    return /^[a-z0-9-]+\.html([?#][^\s]*)?$/i.test(value || '') &&
      !/^(login|onboarding)\.html/i.test(value) ? value : '';
  }
  const query = new URLSearchParams(location.search);
  const requested = safeReturn(query.get('returnTo'));
  if (requested) write(returnKey, requested);
  const destination = requested || safeReturn(read(returnKey));

  const studentEntry = destination.split(/[?#]/)[0] === 'mypage.html' &&
    new URL(destination, location.href).searchParams.get('student') === '1';

  function url(page, params = {}) {
    const search = new URLSearchParams(params);
    if (destination) search.set('returnTo', destination);
    return page + (search.size ? '?' + search.toString() : '');
  }
  const picker = () => url('login.html', {choose: '1'});
  function openSignup(forcePhone = false) {
    // 실제 로그인 선택 문서를 한 칸 남겨 뒤로가기와 새로고침이 서로 다른 의도를 갖게 한다.
    history.replaceState(null, '', picker());
    // 로딩 중 assign은 브라우저가 현재 방문을 덮어쓸 수 있다. 다음 칸을 만든 후 그 칸만 교체한다.
    history.pushState(null, '', picker());
    const params = forcePhone ? {finish: '1'} : {};
    if (read('monc_idv_back') && read('monc_idv_verify_only')) params.verify = '1';
    location.replace(url('onboarding.html', params));
  }
  function clearVerification() {
    write('monc_idv_back', '');
    write('monc_idv_verify_only', '');
    write('monc_idv_pass', '');
  }
  function inappGoogle() {
    if (!window.MONC_INAPP) return false;
    const external = new URL(picker(), location.href).href;
    if (!window.MONC_INAPP_OPEN || !MONC_INAPP_OPEN(external)) {
      alert('구글로 계속하려면 ' + (window.MONC_INAPP_HOWTO || '외부 브라우저에서 열어 주세요.'));
    }
    return true;
  }
  async function signIn(provider) {
    if (provider === 'google' && inappGoogle()) return false;
    const session = await MONC.getSession();
    if (session) {
      const { error } = await MONC.sb.auth.signOut({scope: 'local'});
      if (error && await MONC.getSession()) throw error;
      clearVerification();
      write('monc_signup_bonus', '');
    }
    // 쿼리가 없는 주소로 OAuth를 받아 선택 화면과 인증 완료를 구별한다.
    const callback = new URL('login.html', location.href).href;
    const {error} = provider === 'kakao' ? await MONC.signInWithKakao(callback) : await MONC.signInWithGoogle(callback);
    if (error) throw error;
    return true;
  }
  function returnToPage(fallback = 'mypage.html') {
    write(returnKey, '');
    location.replace(destination || fallback);
  }
  async function finish(profile) {
    try {
      const {data} = await MONC.sb.rpc('grant_signup_credit');
      if (data && data.code === 'granted' && data.granted > 0) write('monc_signup_bonus', String(data.granted));
    } catch (_) {}
    returnToPage(profile && profile.role === 'admin' ? 'admin.html' : 'mypage.html');
  }
  return {destination, studentEntry, url, picker, openSignup, signIn, finish, returnToPage, read, write, clearVerification};
})();
