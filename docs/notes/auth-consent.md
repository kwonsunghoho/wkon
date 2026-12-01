# 로그인·동의·개인정보 — 상세 기록

## 작업 전 핵심 규칙

- 모든 회원 페이지에 `MONC.requireConsent()`를 적용한다. 미동의자는 명시적으로 체크해야 하며, 거부·재동의 연기·탈퇴는 아래 각 절의 절차를 따른다.
- 신청·명단 폼(`apply.html #appConsent`, `lecture.html`, `waitlist.js #wlAgree`)은 필수 동의 미체크 시 제출을 막는다. 법적 고지는 12px 이상이다.
- 개인정보, 합격 자소서 원문, 교재 기출·가이던스, 소재 노하우는 공개 레포·표에 넣지 않는다. 합격자 문장을 AI 프롬프트 예시로 쓰지 않고 자료 출처는 본문에서 확인한다. 비공개 데이터 입력 SQL은 대화창으로 전달한다. 오픈챗 주소·참여코드는 회원 전용 `community_config`(RLS `authenticated`)에만 둔다.
- 타인의 신청·관심 여부를 전화번호로 조회할 수 없게 한다. 가입 중복 대조에서만 제한적으로 기존 로그인 수단을 안내한다.

## 인앱 브라우저에서 구글 버튼 — 누르면 브라우저로 여는 우회 (2026-08-08 오너 지시, 같은 날 2차 개정)

- 인앱 웹뷰에서는 구글 OAuth가 차단된다(`disallowed_useragent`). 카카오 버튼을 첫째로 올리고 안내를 ‘카카오 계정으로’로 바꾼다. 구글 버튼도 활성 상태로 두고 `inappGoogleDetour()`에서 안드로이드는 크롬, 아이폰은 카톡·기타 앱별 여는 방법을 안내한다.
- 인앱 판정은 `window.MONC_INAPP` 한 곳이다. `inapp.js`가 defer로 실행되므로 DOM 준비 후 읽는다. `MONC_INAPP_OPEN(url)`·`MONC_INAPP_HOWTO`는 배너 닫힘(`HIDE_KEY`) 처리 전에 내보낸다. 플래그가 없으면 평소 OAuth 경로를 따른다.
- 카카오 인앱 로그인은 실기기에서 확인했다. 구글 버튼 탭 후 안드로이드·아이폰 동작은 실기기 확인이 남아 있다.

## 전화번호 필수 + 중복 가입 차단 — 2026-08-20 오너 확정

- 구글·카카오 중복 가입은 서버가 정규화한 전화번호로 대조한다. 온보딩에서 번호는 필수다. 건너뛰기와 기기 단위 완료 기억은 쓰지 않는다. 동의를 마친 회원의 번호가 없으면 `requireConsent()`가 `onboarding.html?returnTo=…`로 보낸다. 온보딩 자체는 제외하고, 번호 조회 실패만 통과시킨다.
- 온보딩·마이페이지와 신청 시 프로필 번호 백필(apply 두 곳·lecture 한 곳)은 `MONC.saveMyProfile()` → `save_my_profile`로 저장한다(`20260820170000_phone_dedup`). 관리자 회원 편집은 관리자 권한으로 직접 수정한다. 백필 중복은 프로필 저장만 건너뛰고 신청·결제는 계속한다. RPC 미적용(`PGRST202`) 시 헬퍼 내부의 기존 저장 폴백이 동작한다. 화면에 직접 update 경로를 추가하지 않는다.
- `monc_norm_phone`로 대조하고 `MONC_PHONE.format`으로 하이픈 표준형을 저장한다(+82 포함). 중복이면 `{code:'dup_phone', provider, me_fresh}`와 기존 계정/번호 정정 선택지(`#dupView`)를 보인다. 기존 계정 선택 시 생성 60분 이내(`me_fresh`)에만 방금 만든 계정을 삭제하고 세션을 끝낸다. 오래된 계정은 로그아웃만 한다. 신청·결제 기록은 `applications.member_id`의 `on delete set null`로 보존한다. 번호 이전은 메일 문의 후 관리자가 처리한다.
- 로그인 수단 외 다른 회원 정보는 돌려주지 않는다. 계정당 24시간 10회 제한(`phone_save_attempts`, RLS 잠금·RPC만 접근). 서버 번호 대조의 승인된 예외는 `save_my_profile` 하나다. 안내·횟수·예외 범위 변경은 오너 확인을 받는다. 직접 입력으로는 번호 소유를 증명할 수 없다. 카카오 비즈앱의 인증 번호·이메일 제공 여부는 후속 검토 대상이다.

## 휴대폰 본인인증 — 2026-08-26 (KG이니시스 통합인증 · 포트원 경유)

- 가입 온보딩, 승준 도구(sojae·polish·answers·ai-killer·experiences·program에서 동의 후), 특강 신청 시점(`submitFree`·`confirmBankTransfer`·`payEasy`), 연구실 자료 열기·구매(`openDoc`·`buyDoc`)에 적용한다. 특강 상세·연구실 목록 열람, 챌린지 신청·게임·마이페이지 진입은 열어 둔다. 미인증 회원은 마이페이지 `#phoneVerify`로 자발 인증할 수 있다. 관리자(`members.role='admin'`)는 면제한다. 적용 범위 변경은 오너 확인을 받는다.
- `PortOne.requestIdentityVerification`을 사용한다. 이니시스 비밀값(MID·API KEY·SEED IV)은 포트원 콘솔에만 두며, 이니시스 상점관리자에는 `monc.ai.kr`을 등록한다. 공개 채널 키는 `pay-methods.js`의 `identityChannel` 한 곳이다. 채널 키·SDK 로드·`verify-identity` 프로브가 갖춰져야 가입 인증 UI를 켜며, 불가하면 전화번호 필수·서버 중복 대조 직접 입력 폼을 사용한다.
- 브라우저는 `identityVerificationId`만 보낸다. 서버가 포트원에서 `VERIFIED`를 재조회하고 service_role 전용 `apply_identity_verification`으로 CI 우선·번호 중복을 검사한다. `members`에 실명·번호·생년월일·CI·DI·`verified_at`를 저장하고 `identity_verifications.verification_id` UNIQUE로 재사용을 막는다. 중복은 `dup_phone` 흐름을 쓴다. 인증 회원의 이름·번호는 `save_my_profile`에서 잠그고 전공만 갱신한다(`phone_locked:true`). 번호 변경은 관리자 문의다. `privacy.html`에 민감한 수집 항목을 고지하며 인증 필드는 공용 `getMyProfile()` select에 넣지 않는다.
- 미인증 회원을 `onboarding.html?verify=1&returnTo=…`로 보낸다. 이미 인증된 회원에게 재인증을 요구하지 않는다. `MONC.requireVerified()`는 로그인 뒤 ① `verified_at` 조회 실패 ② 세션당 1회 `verify-identity` 프로브 실패(`monc_idv_probe`) ③ SDK 미로드·`not_ready` 등으로 온보딩에서 발급한 세션 통과 티켓(`monc_idv_pass`) ④ 인앱 웹뷰에서 통과한다(fail-open). 화면 정책이며 인증 사실을 서버에 기록하거나 재학생 무료 권한을 부여하지 않는다. 우회가 관찰되면 서버 강제를 검토한다.
- 인앱 인증은 오너 승인 유예다. 일반 브라우저에서는 다시 요구한다. 인앱 가입은 직접 입력, 인증 전용 모드는 통과 티켓, 마이페이지 자발 인증은 외부 브라우저 안내로 처리한다. defer 판정 경합은 버튼 클릭 때도 확인하고, 이미 돌아온 인증 건(`backId`)은 인앱에서도 확정한다.
- 모바일 복귀 주소에 `verify=1`(인증 전용일 때)과 `returnTo`를 유지한다. `identityVerificationId`를 세션 확인 전에 `sessionStorage.monc_idv_back`에 저장하고 URL에서 지운다. 같은 탭 재로그인 뒤 확정하며 성공·확정 실패 시 기록 삭제, 네트워크 실패 시 보관한다. 같은 계정 재확정은 `already:true`, 탭이 바뀌면 재인증한다. bfcache 복귀 시 `_idvRestore`로 버튼을 복원한다.
- invoke 예외는 HTTP 상태·본문 코드, 200 실패는 `code · message`를 표시한다. `bad_phone`은 휴대폰(통신사) 인증을 안내한다. 서버는 +82를 정규화하며 비정상 결과는 함수 Logs에서 확인한다. 설계 배경은 `docs/superpowers/specs/2026-08-26-identity-verification-design.md`에 있다.

## 카카오 중복 가입 차단 — 2026-08-08 오너 지시(선택 강제 구조)

- 카카오 OAuth는 `profile_nickname`만 받아 이메일로 구글 계정과 자동 연결할 수 없다(KOE205 회피). 새 카카오 계정에 동의 기록이 없으면 `showConsentGate(session)`에서 동의 폼을 숨기고 `#dupChoice`를 먼저 보인다. ‘네, 처음이에요’(`#dupNew`)는 통상 동의 폼으로 간다. 제공자를 판정할 수 없어도 통상 동의 게이트로 간다.
- 구글 가입 이력이 있다고 선택(`#dupGoogle`)하면 확인 후 `MONC.deleteMyAccount()`로 방금 만든 빈 계정을 지우고 `MONC.sb.auth.signOut()`으로 세션만 끝낸 뒤 로그인 화면으로 돌아간다. 인앱은 구글 외부 브라우저 우회를 따른다. 중복 조작은 버튼 잠금으로 막는다. 자동 삭제·자동 차단은 하지 않는다.

## 로그인 뒤 '가려던 화면' 복귀 — returnTo (2026-08-02 오너 "로그인하면 마지막 페이지로 돌아가야지")

- `requireSession()`·`requireConsent()`는 `pageRef()`의 파일명·쿼리·해시를 `login.html?returnTo=…`에 넣는다. 로그인 도착 즉시 `sessionStorage.monc_return_to`에 보관하고 `routeByRole()`에서 한 번만 꺼낸다. 온보딩을 거치면 `onboarding.html?returnTo=…` → `nextPage()`로 전달한다. 관리자도 복귀 주소가 우선이고, 없으면 admin.html이다.
- `safeReturnTo()`는 내부 `파일명.html`과 선택적 쿼리·해시만 허용한다. login·onboarding 자신, 외부 URL, `//`, `javascript:`는 거절한다.

## login.html · 동의 게이트

- 로그인 버튼(`#loginView`)은 활성 상태로 둔다. OAuth 복귀 후 `hasConsented()`가 false이면 `#consentView`를 열어 사용자가 `#agreeChk`(만 14세·약관·개인정보)를 직접 체크해야 `#consentGo`를 활성화한다. 사전 체크·간주 동의는 금지한다.
- `MONC.recordConsent()`는 `members.agreed_at`·`terms_version`에 기록한다. 동일 버전은 다른 기기에서도 재요구하지 않고, 약관 개정 시 `TERMS_VERSION`을 올려 재동의를 받는다. 서버 기록이 원장이다. 컬럼 조회 실패는 계정별 `monc_consent_v1:<uid>`만 사용하고, 서버 기록이 없는 같은 계정의 기존 동의는 나중에 백필한다. 공용 프로필 select에 동의 컬럼을 추가하지 않는다(`20260715120000_member_consent.sql`).
- 거부 확정 시 `MONC.deleteMyAccount()` → `delete_my_account()`로 즉시 파기 후 로그아웃한다. RPC 미적용 등으로 실패하면 이름·이메일을 즉시 null로 비우는 폴백이 있다. 파기도 실패하면 안내하고 화면에 남긴다. 개인정보 처리방침 §2가 이 절차를 고지한다.
- 외부 OAuth·결제 뒤 bfcache 복귀 시 `pageshow`에서 입력 없는 login·mypage·answers는 새로고침, 작성한 값이 있는 apply·lecture는 `_payRestore`로 버튼만 복원한다.
- `terms.html`·`privacy.html`은 실제 수집 항목·수탁자·국외 이전·개인정보책임자·14세 미만 조항을 반영한다. 신청 데이터 접근 정책은 `apply-and-payment.md`와 `20260711120000_applications_rls.sql`을 따른다.

## onboarding.html(구 CLAUDE.md Pages 항목)

- 가입 시 이름·전화·전공을 `MONC.saveMyProfile()`로 저장한다. `members.major`(`20260708120000_member_major.sql`)는 별도 방어 조회를 사용하고 미적용 시 전공만 건너뛴다.

## 2026-08-02 동의 게이트 — 파괴적 동작에 이름과 확인 (B-1)

- ‘동의하지 않고 계정 삭제하기’에는 삭제 대상(저장 답변·소재·남은 크레딧 등)을 밝히고 confirm을 거친다. 명시적 거부는 즉시 파기한다.
- 재동의 대상(`MONC.getConsent()`에 `agreed_at` 있음)에는 ‘나중에 하기’도 제공한다. 동의 조회 결과가 `undefined`여도 기존 회원으로 취급한다. 연기는 로그아웃만 하며 다음 로그인 때 게이트가 다시 뜬다. 동의 전 회원 화면은 잠겨 있다.

## 2026-08-02 회원 탈퇴 창구 (B-2)

- 마이페이지 ‘내 정보’ 접이 맨 아래에서 확인창과 ‘탈퇴’ 입력을 거쳐 `MONC.deleteMyAccount()`를 호출한다.
