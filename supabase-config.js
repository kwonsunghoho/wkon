/* =============================================================================
 * MONC 회원 시스템 — Supabase 공용 설정 + 헬퍼
 * 이 파일보다 먼저 supabase-js CDN 스크립트가 로드돼 있어야 한다.
 *   <script src="https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2"></script>
 *   <script src="supabase-config.js"></script>
 * ⚠️ 여기 anon key 는 공개용(브라우저 노출 OK). service_role key 는 절대 넣지 말 것.
 * ⚠️ 변수명 주의: 라이브러리 전역명이 window.supabase 이므로 클라이언트는 sb 로 둔다.
 * ============================================================================= */
(function () {
  const SUPABASE_URL = 'https://apzwauiumhmsvrgffjis.supabase.co';
  const SUPABASE_ANON_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImFwendhdWl1bWhtc3ZyZ2ZmamlzIiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODI5NzQ1ODYsImV4cCI6MjA5ODU1MDU4Nn0.RzqVWeNhGe3bWzEIwU1HZ7hjE1bhQxIxJcvSFTjrN_Y';

  if (!window.supabase || !window.supabase.createClient) {
    console.error('supabase-js 라이브러리가 로드되지 않았습니다. CDN <script> 순서를 확인하세요.');
    return;
  }

  const sb = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

  // 총 미션 일수 (2주)
  const TOTAL_DAYS = 14;

  // 로그인 페이지 경로(상대). 다른 페이지에서 미로그인 시 이리로 보냄.
  const LOGIN_PAGE = 'login.html';

  // OAuth 로그인 시작(provider: 'google' | 'kakao' | …). 끝나면 returnTo로 되돌아온다.
  async function signInWithProvider(provider, returnTo, extra) {
    const redirectTo = returnTo || window.location.href.split('#')[0].split('?')[0];
    return sb.auth.signInWithOAuth({ provider, options: Object.assign({ redirectTo }, extra || {}) });
  }
  function signInWithGoogle(returnTo) { return signInWithProvider('google', returnTo); }
  // 카카오는 닉네임만 요청. 이메일(account_email)을 요청하면 비즈앱이 아닌 경우
  // "설정하지 않은 동의항목" KOE205 에러가 나므로 scope 를 profile_nickname 으로 한정.
  function signInWithKakao(returnTo)  { return signInWithProvider('kakao', returnTo, { scopes: 'profile_nickname' }); }

  async function signOut() {
    await sb.auth.signOut();
    // 로그아웃 후에는 로그인 창이 아니라 홈으로 (미로그인 접근 시 requireSession 이 login 으로 보냄)
    window.location.href = 'index.html';
  }

  // 현재 세션(로그인 정보). 없으면 null.
  async function getSession() {
    const { data } = await sb.auth.getSession();
    return data.session;
  }

  // 지금 화면 주소(파일명+쿼리+해시) — 로그인 뒤 '가려던 화면'으로 되돌리기 위한 값.
  // ⚠️ 절대경로가 아니라 파일명만 쓴다(GitHub Pages 하위 경로 /wkon/ 에서도 성립).
  //    열린 리다이렉트 검증은 가입 화면의 safeReturn() 가 한다.
  function pageRef() {
    return (window.location.pathname.split('/').pop() || 'index.html')
      + window.location.search + window.location.hash;
  }

  // 로그인 필수. 미로그인 시 로그인 페이지로 보내고 null 반환.
  // 2026-08-02 오너 "로그인하면 마지막 페이지로 돌아가야지" — 가려던 화면을 returnTo 로 들려 보낸다.
  async function requireSession() {
    const session = await getSession();
    if (!session) {
      window.location.href = LOGIN_PAGE + '?returnTo=' + encodeURIComponent(pageRef());
      return null;
    }
    return session;
  }

  // 내 members 프로필 행. 없으면 null.
  async function getMyProfile() {
    const session = await getSession();
    if (!session) return null;
    const { data, error } = await sb
      .from('members')
      // cohorts(...) 는 cohort_id FK 로 연결된 기수 정보(없으면 null). 마이페이지 기간 표시용.
      // is_owner 는 오너 전용 관리자 임명 UI 판단용.
      // ⚠️ sojae_enabled(구 소재 발굴 권한)는 2026-07-27 제거 — 크레딧으로 통제한다.
      .select('id, name, email, role, cohort_id, phone, is_owner, cohorts(name, start_date, end_date)')
      .eq('id', session.user.id)
      .single();
    if (error) { console.error('프로필 조회 실패', error); return null; }
    return data;
  }

  // ── 약관·개인정보 동의 (가입 시 1회) ───────────────────────────────────────
  // 로그인마다 체크를 다시 받지 않는다(2026-07-15). 최초 로그인 직후 가입 화면의
  // 동의 게이트에서 명시 동의를 받아 members.agreed_at 에 남기고, 이후엔 어떤 기기에서
  // 로그인해도 서버 기록을 보고 통과시킨다. ⚠️ 사전 체크·간주 동의로 바꾸지 말 것.
  const TERMS_VERSION = '2026-10-05';   // 약관 개정 시 올리면 전원 재동의(게이트 재노출)

  // ⚠️ 동의 캐시는 반드시 '계정별' 키다. 기기 전역 키(구 monc_consent_v1)로 두면
  //    공용·가족 기기에서 A가 남긴 흔적 때문에 신규 회원 B가 동의 게이트를 건너뛰고,
  //    심지어 B 명의의 동의 기록이 서버에 위조 저장된다. 무기명 키로 되돌리지 말 것.
  const consentKey = (uid) => 'monc_consent_v1:' + uid;

  function localConsent(uid) {
    try {
      const raw = localStorage.getItem(consentKey(uid));
      return !!raw && raw.split('|')[1] === TERMS_VERSION;  // 버전 불일치 = 약관 개정 → 재동의
    } catch (e) { return false; }
  }
  function setLocalConsent(uid) {
    try { localStorage.setItem(consentKey(uid), new Date().toISOString() + '|' + TERMS_VERSION); } catch (e) {}
  }

  // 내 동의 기록. { agreed_at, terms_version } | null(미동의) | undefined(컬럼 미생성 등 조회 불가)
  // ⚠️ getMyProfile() 공용 select 에 넣지 않는다 — 마이그레이션(20260715120000) 미적용 환경에서
  //    프로필 조회 전체가 깨지므로(major 와 동일한 방어) 별도 조회한다.
  async function getConsent() {
    const session = await getSession();
    if (!session) return null;
    const { data, error } = await sb
      .from('members').select('agreed_at, terms_version').eq('id', session.user.id).single();
    if (error) return undefined;                 // 컬럼 미생성 → 호출부가 계정별 로컬 기록으로 폴백
    return data && data.agreed_at ? data : null;
  }

  // 동의 기록 저장. 서버 저장이 실패해도(컬럼 미생성 등) 이 계정의 로컬 기록은 남겨 재요구를 막는다.
  async function recordConsent() {
    const session = await getSession();
    if (!session) return false;
    setLocalConsent(session.user.id);
    const { error } = await sb.from('members')
      .update({ agreed_at: new Date().toISOString(), terms_version: TERMS_VERSION })
      .eq('id', session.user.id);
    if (error) { console.warn('동의 기록 저장 실패 — 계정별 로컬 기억으로 폴백', error.message); return false; }
    return true;
  }

  // 동의 완료 여부. 서버 기록이 진실이고, 조회 불가일 때만 '이 계정의' 기기 기억으로 폴백한다.
  async function hasConsented() {
    const session = await getSession();
    if (!session) return false;
    const uid = session.user.id;
    const c = await getConsent();
    if (c === undefined) return localConsent(uid);              // 컬럼 미생성 → 계정별 기기 기억
    if (c) {
      if (c.terms_version === TERMS_VERSION) { setLocalConsent(uid); return true; }
      return false;                                             // 구 약관에 동의 → 재동의 필요
    }
    // 서버엔 기록이 없고 '이 계정'의 로컬 기록만 있는 경우(마이그레이션 이전 동의) → 서버로 백필.
    // 계정별 키라서 남의 동의가 여기로 흘러들어올 수 없다.
    if (localConsent(uid)) { await recordConsent(); return true; }
    return false;
  }

  // 동의 거부 시 즉시 파기. OAuth 로 로그인하는 순간 트리거가 members(이름·이메일) 행을 만들기 때문에,
  // 게이트에서 '동의하지 않고 나가기'를 누르면 그 개인정보를 서버에서 지워야 한다(미동의자·만14세 미만).
  // delete_my_account() RPC 는 20260715120000_member_consent.sql 에 있다(owner 실행).
  // 반환: 'deleted'(계정까지 삭제) | 'redacted'(RPC 미적용 → 이름·이메일만 즉시 비움) | 'failed'
  async function deleteMyAccount() {
    const session = await getSession();
    if (!session) return 'failed';
    const uid = session.user.id;
    const { error } = await sb.rpc('delete_my_account');
    if (!error) {
      try { localStorage.removeItem(consentKey(uid)); } catch (e) {}
      return 'deleted';
    }
    console.warn('delete_my_account RPC 실패(마이그레이션 미적용?) — 프로필 개인정보만 비웁니다', error.message);
    const { error: e2 } = await sb.from('members').update({ name: null, email: null }).eq('id', uid);
    try { localStorage.removeItem(consentKey(uid)); } catch (e) {}
    return e2 ? 'failed' : 'redacted';
  }

  // 동의 미완료 회원을 가입 동의 화면으로 보낸다(회원 전용 페이지 가드).
  // 동의와 필수 정보 입력을 마치면 가려던 화면(returnTo)으로 되돌린다.
  // ── 가입 완성 가드(2026-08-20 오너 확정) ── 동의 다음에 전화번호를 본다:
  //   번호가 없으면 온보딩으로 보낸다("번호를 안 써도 가입이 되잖아" — 건너뛰기 폐지).
  //   전화번호는 구글·카카오 이중 가입을 잡는 유일한 공통 식별자라, 입력 없이 회원
  //   기능을 열어 두면 중복 차단(save_my_profile)이 그냥 우회된다.
  // ⚠️ 동의 게이트(법적 필수) 판정은 그대로다 — 아래 추가는 상품 규칙이며 별개.
  // ⚠️ 실패 방향은 통과(fail-open): 조회 오류로 회원 전체가 잠기면 안 된다.
  // ⚠️ 온보딩 자신은 제외 — 안 하면 온보딩→온보딩 무한 이동.
  async function requireConsent() {
    if (!(await hasConsented())) {
      window.location.replace(LOGIN_PAGE + '?consent=1&returnTo=' + encodeURIComponent(pageRef()));
      return false;
    }
    if (/(^|\/)onboarding\.html$/i.test(window.location.pathname)) return true;
    try {
      const session = await getSession();
      if (session) {
        const { data, error } = await sb.from('members').select('phone').eq('id', session.user.id).single();
        if (!error && data && !data.phone) {
          // 로그인 방법 선택을 실제 이전 방문으로 남긴 뒤 가입 화면으로 보낸다.
          window.location.replace(LOGIN_PAGE + '?finish=1&returnTo=' + encodeURIComponent(pageRef()));
          return false;
        }
      }
    } catch (e) { /* 조회 실패 = 통과 */ }
    return true;
  }

  // ── 프로필 저장(전화번호 중복 가입 차단 · 2026-08-20) ─────────────────────
  // 저장은 서버 RPC(save_my_profile · migration 20260820170000) 한 곳 — 온보딩·마이페이지가
  // 함께 쓴다. 같은 번호의 다른 계정이 있으면 서버가 막고
  // { ok:false, code:'dup_phone', provider:'google'|'kakao'|…, me_fresh:boolean } 를 준다.
  // 그 외 code: 'rate_limited'(24시간 10회 초과) · 'bad_phone' · 'no_session' · 'error'.
  // name·major 는 빈 값이면 기존 값을 유지한다(마이페이지는 번호만 보낸다).
  // ⚠️ 마이그레이션 미적용이면 RPC 부재를 감지해 구 방식(직접 update)으로 조용히
  //    폴백한다(대조 없이 저장 — 사이트를 멈추지 않는다). 그때 { ok:true, degraded:true }.
  async function saveMyProfile(fields) {
    const session = await getSession();
    if (!session) return { ok: false, code: 'no_session' };
    const f = fields || {};
    const { data, error } = await sb.rpc('save_my_profile', {
      p_name: f.name || null, p_phone: f.phone || null, p_major: f.major || null,
    });
    if (!error) return data || { ok: false, code: 'error' };
    const missing = error.code === 'PGRST202' || /save_my_profile/i.test(error.message || '');
    if (!missing) return { ok: false, code: 'error', message: error.message };
    // 폴백: 구 직접 update. major 컬럼 미생성 환경이면 major 만 빼고 재시도(온보딩 구 동작).
    const row = {};
    if (f.name)  row.name  = f.name;
    if (f.phone) row.phone = f.phone;
    if (f.major) row.major = f.major;
    let { error: e2 } = await sb.from('members').update(row).eq('id', session.user.id);
    if (e2 && row.major && /major/i.test(e2.message || '')) {
      delete row.major;
      ({ error: e2 } = await sb.from('members').update(row).eq('id', session.user.id));
    }
    return e2 ? { ok: false, code: 'error', message: e2.message } : { ok: true, degraded: true };
  }

  // ── 본인인증 게이트(2026-08-26 오너 지시) ──────────────────────────────────
  // 특강 신청·승준 도구(소재·킬러·첨삭·저장소·소재 창고·일문일답)·연구실 자료는
  // 인증(members.verified_at) 회원만 쓴다. 정책 게이트지 보안 경계가 아니다 —
  // **실패 방향은 전부 통과(fail-open)**: 게이트 때문에 회원 전체가 잠기면 안 된다.
  //   ① verified_at 조회 실패·컬럼 미생성 → 통과
  //   ② verify-identity 프로브 실패(인증 인프라 다운 — 세션당 1회 캐시) → 통과
  //   ③ 온보딩이 '지금 인증 불가'를 판정하고 끊어 준 세션 통과 티켓(monc_idv_pass) → 통과
  // 관리자(members.role='admin')는 면제 — 운영 확인 동선이 인증에 막히면 안 된다.
  // 미인증이면 onboarding.html?verify=1&returnTo=… 로 보낸다(인증 후 되돌아온다).
  // ⚠️ 마이페이지·챌린지 신청(apply)·게임·뉴스는 대상이 아니다 — 부르는 곳을 늘릴 땐 오너 확인.
  async function requireVerified() {
    const session = await requireSession();   // 미로그인은 로그인부터(returnTo 포함)
    if (!session) return false;
    try { if (sessionStorage.getItem('monc_idv_pass') === '1') return true; } catch (e) {}
    // ④ 인앱 브라우저(인스타·카톡)는 본인인증 창의 PASS·간편인증 앱 전환이 막힌다 —
    //    '지금 인증 불가' 환경으로 보고 통과(2026-08-27 인스타 유입 "화면이 안 넘어간다" 신고).
    //    판정은 inapp.js MONC_INAPP 단일 소스 — defer 라 DOM 준비를 기다린 뒤 읽는다
    //    (defer 는 DOMContentLoaded 전에 반드시 실행). 플래그가 없으면(미로드·구캐시) 평소 게이트.
    if (document.readyState === 'loading') {
      await new Promise(r => document.addEventListener('DOMContentLoaded', r, { once: true }));
    }
    if (window.MONC_INAPP) return true;
    try {
      const { data, error } = await sb.from('members').select('verified_at, role').eq('id', session.user.id).single();
      if (error || !data) return true;
      if (data.verified_at) return true;
      if (data.role === 'admin') return true;   // 관리자는 본인인증 면제(2026-08-26 오너 지시)
      let probe = null;
      try { probe = sessionStorage.getItem('monc_idv_probe'); } catch (e) {}
      if (probe !== '1' && probe !== '0') {
        try {
          const { data: p } = await sb.functions.invoke('verify-identity', { body: { probe: true } });
          probe = (p && p.ok) ? '1' : '0';
        } catch (e) { probe = '0'; }
        try { sessionStorage.setItem('monc_idv_probe', probe); } catch (e) {}
      }
      if (probe !== '1') return true;
      window.location.replace('onboarding.html?verify=1&returnTo=' + encodeURIComponent(pageRef()));
      return false;
    } catch (e) { return true; }
  }

  // ⚠️ 구 hasSojaeAccess()(members.sojae_enabled 기반 소재 발굴 권한 판정)는 2026-07-27
  //    삭제 — 소재 발굴은 크레딧으로 통제한다(다듬기 1회 = credit_costs.sojae).
  //    권한 플래그 방식으로 되돌리지 말 것.

  // 관리자 전용 페이지 가드. 관리자가 아니면 로그인/차단 처리.
  async function requireAdmin() {
    const session = await requireSession();
    if (!session) return null;
    const profile = await getMyProfile();
    if (!profile || profile.role !== 'admin') {
      alert('관리자만 접근할 수 있는 페이지입니다.');
      window.location.href = 'mypage.html';
      return null;
    }
    return profile;
  }

  // ── 중복 신청 판정 (apply.html · lecture.html 공용) ─────────────────────────
  // 최종 방어는 DB 트리거(20260725120000_duplicate_application_guard.sql)다. 여기 헬퍼는
  // ① 결제·접수 전에 미리 알려주고 ② 트리거가 막았을 때 친절한 문구로 바꿔주는 역할.
  // ⚠️ 비회원은 사전 검사가 불가능하다 — 전화번호로 남의 신청을 조회하게 열어주면
  //    번호만 넣어 '이 사람이 몬크에 신청했는지'를 캐낼 수 있다(RLS 로 막혀 있는 게 맞다).
  //    비회원 중복은 트리거가 막고, 결제까지 끝난 건은 verify-payment 가 전액 환불한다.
  const DUP_ERRCODE = 'MC002';
  function isDuplicateError(e) {
    return !!e && (e.code === DUP_ERRCODE
      || String((e && e.message) || '').includes('duplicate_application'));
  }

  // 환불·취소된 신청은 자리를 비운 것 → 다시 신청할 수 있어야 한다(트리거와 같은 기준).
  function isLiveApplication(a) {
    if (!a) return false;
    if (a.refunded) return false;
    return ['refunded', 'partial_refunded', 'cancelled', 'canceled', 'failed']
      .indexOf(a.payment_status) === -1;
  }

  // 프로그램 식별 키 — 챌린지는 '챌린지+기수'(기수가 다르면 다른 프로그램),
  // 특강은 '특강+시간대'. 다른 시간대의 추가 신청은 허용한다.
  function programKey(entry) {
    if (!entry) return null;
    if (entry.type === 'lecture' || entry.lecture_id) {
      return entry.lecture_id ? 'lecture:' + entry.lecture_id + (entry.slot_id ? '#slot:' + entry.slot_id : '') : null;
    }
    if (!entry.challenge) return null;
    const r = (entry.round == null || entry.round === '') ? '' : entry.round;
    return 'ch:' + entry.challenge + '#' + r;
  }

  // 한 결제에 여러 시간대를 담아도 각 시간대를 한 번씩만 센다. 구 단일 신청도 지원한다.
  function applicationProgramKeys(a) {
    const keys = new Set();
    if (a.lecture_id) {
      const slots = Array.isArray(a.slot_ids) && a.slot_ids.length ? a.slot_ids : (a.slot_id ? [a.slot_id] : []);
      if (slots.length) slots.forEach(id => keys.add(programKey({ lecture_id: a.lecture_id, slot_id: id })));
      else keys.add(programKey(a));
    }
    (Array.isArray(a.challenges) ? a.challenges : []).forEach(c => {
      const k = programKey(c && c.lecture_id === a.lecture_id && !c.slot_id && a.slot_id ? { ...c, slot_id: a.slot_id } : c);
      if (k) keys.add(k);
    });
    return keys;
  }

  // 로그인 회원이 이미 신청한 프로그램 키 Set. 비회원·조회 실패는 null(= 사전 검사 불가).
  // ⚠️ select('*') 인 이유: lecture_id·payment_status 는 나중에 추가된 컬럼이라
  //    컬럼을 지정하면 마이그레이션 미적용 환경에서 조회 전체가 400 이 된다(본인 행이므로 안전).
  async function myAppliedPrograms(memberId) {
    if (!memberId) return null;
    try {
      const { data, error } = await sb.from('applications').select('*').eq('member_id', memberId);
      if (error || !data) return null;
      const keys = new Set();
      data.filter(isLiveApplication).forEach(a => {
        applicationProgramKeys(a).forEach(k => keys.add(k));
      });
      return keys;
    } catch (e) { return null; }
  }

  // 챌린지 참가비 — 청구가(challenge_price)와 취소선용 정가(challenge_list_price)를 한 번에 읽는다.
  // ⚠️ 앵커(취소선) 판정은 여기 한 곳이다. apply.html·challenge-sticky.js 에 규칙을 복사하지 말 것 —
  //    한쪽만 고쳐지면 화면마다 다른 할인율이 뜬다.
  // ⚠️ 정가가 없거나 청구가 이하면 list 를 null 로 돌린다. 없는 할인을 그리는 것보다 안 그리는 편이
  //    안전하다(표시광고법 — 취소선은 '원래 그 값에 팔던 가격'이라는 주장이다).
  // ⚠️ 정가는 표시 전용이다 — 실제 청구·검증 금액은 언제나 challenge_price 다(verify-payment 무관).
  // ⚠️ select('*') 인 이유: 두 행을 in() 으로 받으려면 key 를 같이 받아야 하고, 컬럼을 나열하면
  //    site_config 스키마가 다른 환경에서 조회 전체가 400 이 된다.
  async function loadChallengePricing(fallbackPrice) {
    const num = (v) => {
      const n = typeof v === 'number' ? v : parseInt(v, 10);
      return Number.isFinite(n) ? n : null;
    };
    const fb = num(fallbackPrice);
    const out = { price: fb, list: null, off: 0 };
    try {
      const { data, error } = await sb.from('site_config').select('*')
        .in('key', ['challenge_price', 'challenge_list_price']);
      if (error || !data) return out;
      const row = (k) => data.filter(r => r && r.key === k)[0];
      const paid = num(row('challenge_price') && row('challenge_price').value);
      const list = num(row('challenge_list_price') && row('challenge_list_price').value);
      if (paid != null && paid >= 0) out.price = paid;
      if (list != null && out.price != null && list > out.price) {
        out.list = list;
        out.off = Math.round((1 - out.price / list) * 100);
      }
    } catch (e) { /* 조회 실패 시 폴백 금액 유지 · 앵커 없음 */ }
    return out;
  }

  // ── 재학생 무료(2026-09-09 오너 "재학생들은 챌린지 신청할때 무료로") ────────
  // 판정은 서버(my_student_status → academy_students + 본인인증 번호 + 기간)다. 화면은
  // 그 답으로 금액·버튼만 바꾼다. 명단 자체는 관리자만 읽는다.
  // ⚠️ **실패 방향이 requireVerified 와 반대다 — 못 물어보면 '재학생 아님'(유료).**
  //    게이트는 막히면 안 되니 fail-open 이지만, 무료는 실패로 열리면 안 된다.
  // ⚠️ 판정 규칙을 페이지에 복사하지 말 것 — apply·lecture·연구실이 이 한 곳을 부른다.
  let _studentPromise = null;
  async function studentStatus() {
    if (_studentPromise) return _studentPromise;   // 동시에 들어온 조회만 공유한다. 자정 이후나 관리자가 날짜를 수정한 뒤에는 다시 확인한다.
    _studentPromise = (async () => {
      const off = { student: false, until: null };
      try {
        const session = await getSession();
        if (!session) return off;
        const { data, error } = await sb.rpc('my_student_status');
        if (error || !data) return off;            // 함수 미배포(PGRST202)·조회 실패 = 유료
        // status(approved/pending/expired/null)·verified 는 마이페이지 신청 칸이 쓴다(2026-09-16).
        // 구판 함수(20260909120000)는 두 값을 안 주므로 없으면 null 로 둔다.
        return { student: data.student === true, until: data.until || null,
                 status: data.status || null, verified: data.verified === true };
      } catch (e) { return off; }
    })();
    const pending = _studentPromise;
    try { return await pending; }
    finally { if (_studentPromise === pending) _studentPromise = null; }
  }
  // 재학생 자가 신청(2026-09-16 오너 "따로 신청하면 내가 등업") — 마이페이지와 재학생 전용 가입·인증에서 부른다.
  // 서버가 인증 여부를 다시 보고 '승인 대기' 줄을 만든다. 승인은 admin 몫.
  async function requestStudent() {
    const r = await callFree('request_student_status', {});
    _studentPromise = null;   // 상태가 바뀌었으니 다음 물음은 새로 받는다
    return r;
  }

  // 무료 접수 세 창구. 금액·기수·대상 회원은 전부 서버가 정한다(인자는 '무엇을'만).
  // 돌려주는 모양은 { ok, code?, ... } 한 벌 — 화면이 code 로 안내를 가른다.
  //   not_student(명단에 없거나 미인증) · duplicate(program) · not_open · lecture_full ·
  //   profile_missing · not_ready(함수 미배포)
  async function callFree(fn, args) {
    try {
      const { data, error } = await sb.rpc(fn, args);
      if (error) {
        const missing = error.code === 'PGRST202' || new RegExp(fn, 'i').test(error.message || '');
        return { ok: false, code: missing ? 'not_ready' : 'error', message: error.message };
      }
      return data || { ok: false, code: 'error' };
    } catch (e) { return { ok: false, code: 'error', message: String(e) }; }
  }
  const applyFreeChallenges = (ids) => callFree('apply_free_challenges', { p_ids: ids || [] });
  const applyFreeLecture = (lectureId, slots) => Array.isArray(slots) && slots.length > 1
    ? callFree('apply_free_lecture_slots', { p_lecture: lectureId, p_slots: slots })
    : callFree('apply_free_lecture', { p_lecture: lectureId, p_slot: Array.isArray(slots) ? slots[0] || null : slots || null });
  const claimFreeResource = (resourceId) => callFree('claim_free_resource', { p_resource: resourceId });

  // 챌린지 파일 재생은 서버에서 보관기간·권한을 확인한다(최대 10분, 만료일을 넘지 않음).
  async function getSignedUrl(storagePath, expiresIn) {
    if (!storagePath) return null;
    try {
      if (!window.MONC_MEDIA) return null;
      const data = await window.MONC_MEDIA.path(storagePath);
      return data.expired ? null : data.url;
    } catch (e) { console.error('재생 링크 확인 실패', e); return null; }
  }

  // 전역 노출
  window.MONC = {
    sb, TOTAL_DAYS, LOGIN_PAGE, TERMS_VERSION,
    signInWithProvider, signInWithGoogle, signInWithKakao,
    signOut, getSession, requireSession,
    getMyProfile, saveMyProfile, requireAdmin, getSignedUrl, loadChallengePricing,
    getConsent, recordConsent, hasConsented, requireConsent, requireVerified, deleteMyAccount,
    isDuplicateError, isLiveApplication, programKey, applicationProgramKeys, myAppliedPrograms,
    studentStatus, requestStudent, applyFreeChallenges, applyFreeLecture, claimFreeResource,
  };
})();

/* =============================================================================
 * 방문·전환 퍼널 비콘 (2026-08-17) — page_events 에 쌓는다. 마이그레이션 불필요
 * (표·CHECK 제약은 기존 그대로 — 이벤트명 규칙은 docs/notes/home.md '계측 비콘' 절).
 *   visit     탭 세션의 첫 페이지에서 1회. meta { member, ret_days, ref?, src? }.
 *             ret_days = 직전 방문일과의 날짜 차(null=이 기기 첫 방문, 0=같은 날
 *             재세션, 1 이상=재방문) — 재방문율의 원천.
 *   page_view 세션 안에서 처음 밟는 경로마다 1회 — apply 도달률 등 페이지별 분모.
 *   pay_open  결제창을 연 순간 — 각 결제 페이지가 moncBeacon 으로 직접 쏜다.
 * 기기에 남기는 것은 마지막 방문 '날짜' 한 조각뿐(개인정보 없음 — 공용 기기의
 * 위치·글 잔존 규칙과는 다른 자리다). 실패는 전부 조용히 무시(비콘이 화면을
 * 방해하면 안 된다). 가입·결제 '완료'는 비콘이 아니라 DB 가 원장이다
 * (members.created_at·applications·credit_ledger — 퍼널은 둘을 나란히 읽는다).
 * ============================================================================= */
(function () {
  if (!window.MONC || !window.MONC.sb) return;
  const path = window.location.pathname || '/';

  // 공용 비콘 — 페이지 인라인 계측도 앞으로는 이걸 쓴다(insert 코드 복사 금지)
  window.moncBeacon = function (event, meta) {
    try {
      const sb = window.MONC.sb;
      const row = { event: event, path: path, meta: meta || {} };
      /* keepalive fetch(2026-09-07): 버튼을 누르자마자 페이지를 떠나도(상세 → 신청 이동) 요청이 살아남는다.
         supabase-js insert 는 일반 fetch 라 이동과 함께 끊길 수 있었다(ch_detail_cta 가 이 경우다).
         anon 키로 보낸다 — page_events INSERT 는 anon 정책(with check true)이라 회원이어도 같은 결과. */
      if (window.fetch && sb.supabaseUrl && sb.supabaseKey) {
        fetch(sb.supabaseUrl + '/rest/v1/page_events', {
          method: 'POST', keepalive: true,
          headers: { 'Content-Type': 'application/json', 'apikey': sb.supabaseKey,
                     'Authorization': 'Bearer ' + sb.supabaseKey, 'Prefer': 'return=minimal' },
          body: JSON.stringify(row)
        }).catch(function () {});
        return;
      }
      sb.from('page_events').insert(row).then(function () {}, function () {});
    } catch (e) {}
  };

  // 운영 화면은 계측하지 않는다 — 오너 방문이 분모를 흐린다
  if (/(?:admin|review-desk)\.html$/.test(path)) return;

  let seen = [];
  try { seen = JSON.parse(sessionStorage.getItem('monc_pv_v1') || '[]'); } catch (e) {}
  if (!Array.isArray(seen)) seen = [];
  const firstOfSession = seen.length === 0;

  // 경로별 1회 — bfcache 통째 reload 가 다시 실행돼도 가드가 남아 이중 집계 없음
  if (seen.indexOf(path) === -1) {
    seen.push(path);
    try { sessionStorage.setItem('monc_pv_v1', JSON.stringify(seen)); } catch (e) {}
    window.moncBeacon('page_view', {});
  }

  if (!firstOfSession) return;

  // 재방문 판정 — 날짜는 방문자 기기의 로컬 기준(생활 시간).
  const z = (n) => (n < 10 ? '0' : '') + n;
  const now = new Date();
  const today = now.getFullYear() + '-' + z(now.getMonth() + 1) + '-' + z(now.getDate());
  let prev = null;
  try { prev = localStorage.getItem('monc_seen_v1'); } catch (e) {}
  try { localStorage.setItem('monc_seen_v1', today); } catch (e) {}
  let retDays = null;
  if (prev && /^\d{4}-\d{2}-\d{2}$/.test(prev)) {
    retDays = Math.round((Date.parse(today) - Date.parse(prev)) / 864e5);
  }

  const meta = { ret_days: retDays };
  try {
    const ref = document.referrer ? new URL(document.referrer).hostname : '';
    if (ref && ref !== window.location.hostname) meta.ref = ref.slice(0, 80); // 외부 유입만
  } catch (e) {}
  try {
    const src = new URLSearchParams(window.location.search).get('utm_source');
    if (src) meta.src = String(src).slice(0, 40);
  } catch (e) {}

  window.MONC.sb.auth.getSession().then(
    function (r) { meta.member = !!(r && r.data && r.data.session); window.moncBeacon('visit', meta); },
    function () { meta.member = false; window.moncBeacon('visit', meta); }
  );
})();
