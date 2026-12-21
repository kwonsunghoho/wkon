# 신청·결제·모집일정·오픈 알림 — 상세 기록

## 작업 전 핵심 규칙

- 새 `requestPayment`는 포트원 V2에 주문 종류·대상을 `customData` **객체**로 보낸다. `verify-payment`와 `portone-webhook`의 `paymentContext`는 포트원 재조회 결과에 한해 객체·JSON 문자열·기존 이중 JSON(최대 두 번)을 읽는다. 배열·null·잘못된 JSON은 빈 맥락이다. 웹훅 HTTP 200만으로 지급 성공 처리하지 않는다. `granted`/`already`와 지급 원장을 확인한다(`skip:no_context`는 미지급).
- 서버가 가격·회원·슬롯 소속·중복·정원을 재확인한다. 회원 지급 대상은 JWT, 잔여석은 DB 트리거와 잠금, 크레딧 잔액은 `credit_ledger` 합계다. 브라우저의 `answerId`·금액·슬롯·회원 ID를 신뢰하지 않는다.
- 유료 기출은 비공개 `interview_questions` + `ap_program_view()`만 사용한다. `program_enrollments` 자가 INSERT·체험판·무료 등록은 없다. `airline_profiles`·`ai_killer_terms`·`sojae_playbook`은 일반 회원에게 닫는다.
- 특강 여러 시간대 합산·좌석·중복 처리는 `lectures.md` ‘여러 시간대 합산 신청’ 및 `20261113120000_lecture_multi_slots.sql`을 따른다. 배포 여부·남은 운영 확인은 `implementation-status.md`가 원장이다.

## KPN 테스트 채널 — 서브몰 심사 캡처용 카드 결제 (2026-09-18 오너 승인)

- 심사 캡처용 채널 키는 `pay-methods.js`의 `KPN_TEST_CHANNEL`에 둔다. `apply.html?pg=kpn`에서만 카드 버튼(`#kpnBtn`, `payMethod:'CARD'`)을 표시한다.
- 테스트도 포트원에서 PAID이므로 `verify-payment.testGate()`는 `site_config.pg_test_open === true`일 때만 접수한다. 닫힌 경우 자동 환불 및 HTTP 200 `test_payment_closed`, 허용한 신청 행은 `pay_method='test'`다. 크레딧·이용권·자료·챌린지/특강 분기에서 모두 검사한다. 웹훅에서도 테스트 채널 지급을 제외한다. 심사 재개 전 운영 배포본에서 테스트 결제에 대한 미지급 동작을 확인한다.
- 심사 종료 시 키를 비우고 스위치를 끈 뒤 테스트 신청 행을 정리한다. 스위치 상태는 프로브의 `pgTestOpen`으로 확인한다.

## 개강 후 시작 일정 선택

- 다섯 종목 모두 수강 가능한 챕터가 열린 진행 기수와 예약된 다음 월요일 기수를 실제 일정으로 비교한다. 결제 전에는 가능한 시작 방법을 안내한다. 미정·종료 기수는 새 합류 대상으로 제시하지 않는다.
- 온라인 결제는 포트원에서 확인한 승인 시각, 이체는 입금 확인, 무료 참여는 접수를 기준으로 종목별 선택지를 저장한다. 묶음 주문도 종목별로 한 번씩 확정한다. 미확정 항목은 미션·영상·공식 과제에 참가할 수 없다. 마이페이지에서 이어서 선택한다.
- 서버는 확정할 때 신청 소유자, 환불 내역, 기수, 변경된 일정, 중복, 잔여석을 다시 확인한다. 같은 선택의 재시도는 동일한 결과를 반환한다. 과거 신청에는 소급하지 않는다. 정원이 없는 기존 기수에는 임의의 제한을 적용하지 않는다.
- 비회원은 결제에 사용한 브라우저의 영수증으로 해당 주문의 일정만 확정한다. PG에는 영수증 해시만 전달한다. 회원 계정에 연결된 주문은 회원 권한으로 확인한다. 계좌이체 접수만 한 상태에서는 일정을 확정할 수 없다.
- 신청서의 접수 상태·내역·목록 버튼은 `#startReceipt`에 유지하고 일정 조회는 `#startOptions` 안에서만 갱신한다. 다시 확인했을 때 일정이 없거나 오류가 계속돼도 접수 결과와 복귀 경로가 남는다.

## 재학생 무료 참여 (2026-09-09 오너 "재학생들은 챌린지 신청할때 무료로")

- `monc_is_student()`는 `members.verified_at`가 있는 본인 번호, `academy_students`의 `approved` 상태, 유효한 `valid_until`을 모두 확인한다. `pending`은 승인 대기다. `MONC.studentStatus()` 조회 실패는 유료로 처리한다. 본인인증 화면의 fail-open을 무료 자격에 적용하지 않는다. 명단·승인은 `admin.md`, 설계는 `docs/superpowers/specs/2026-09-09-academy-student-free-design.md`.
- 무료 대상은 챌린지·특강·연구실 자료다. 크레딧 충전은 제외한다. 접수는 `apply_free_challenges`·`apply_free_lecture`·`claim_free_resource`가 각각 재확인한다. 챌린지 RPC(`p_ids text[]`)에는 선택 ID만 보내며 서버가 모집 중 기수와 회원 이름·전화·0원을 결정한다. 기존 정원·중복 트리거가 적용된다(`MC002` → `duplicate`).
- 챌린지·특강 재학생 접수 원장은 `applications.payment_status='free'` 하나다. `monc_app_live()`, 미입금 판정·CSV가 이를 읽는다. 자동·수동 구분 컬럼을 추가하지 않는다.
- 챌린지 무료 접수는 카드·요약·하단바에 0원을 표시하고 결제·환불 고지를 숨기며 동의 체크는 유지한다. `initFreeAccess`에서 이미 그린 카드 가격만 바꾸고 클릭 리스너가 있는 `renderCards()`를 다시 부르지 않는다. 일반 방문자에게 재학생 무료 문구를 노출하지 않는다. 관리자 무료 참여는 별도 권한으로 처리한다.

## 챌린지 환불 규정 개정 — 시작 전 100% / 시작 후 불가 (2026-08-24 오너 확정)

- 2026-08-24 이후 결제분은 시작일 전날까지 100% 환불, 시작일부터 환불 불가다. 몬크 귀책(미개설·미진행)은 전액 환불한다. 이전 결제분은 당시 비례 환불 규정과 관리자 부분취소를 적용한다.
- 안내에는 시작 시 주 단위 미션 콘텐츠 일괄 제공과 선착순 정원 미충원 사유를 명시한다. `apply.html` 상품 고지·FAQ·결제 버튼 아래 `.pay-refund`·`terms.html` 제4조를 함께 맞추며, 제공 주기는 신청 고지와 약관 제2조에도 반영한다.
- 보류한 쟁점은 아직 제공되지 않은 주차의 청약철회다. 분쟁 시 미제공분 처리 여부를 확인한다. ‘2주차 시작 전 50%’는 제안 상태이므로 오너가 선택해야 고지를 바꾼다. PG 심사 대응 시 제공 방식·개시 시점·환불 불가 사유·법 조항을 구체적으로 고지한 근거를 유지한다.

## 비로그인 신청 42501 유실 — 콘솔 트리거 vs RLS 충돌 (2026-08-22 감사 발견)

- 예전 콘솔 트리거 `trg_link_application_member`가 전화번호로 채운 최종 행은 `member_id is null or member_id=auth.uid()` 정책과 충돌한다. 제거 마이그레이션 `20260822120000_drop_link_application_trigger`의 운영 상태는 `implementation-status.md`에서 확인한다.
- 로그인 신청의 직접 회원 ID·가입 시 백필·관리자 전화매칭은 유지한다. 돈이 걸린 테이블을 변경할 때는 콘솔에 남은 `pg_trigger`와 `pg_policies`도 확인하고 변경은 마이그레이션에 기록한다.

## 신청 시 프로필 번호 백필은 saveMyProfile 경유 (2026-08-20)

- 챌린지 신청 두 경로와 특강 한 경로의 프로필 백필은 `MONC.saveMyProfile()`로만 한다. 중복 번호면 백필만 건너뛰고 신청·결제는 접수한다. 자세한 판정은 `auth-consent.md` ‘전화번호 필수 + 중복 가입 차단’.

## 카카오페이 채널 추가 — 상점·채널 키는 pay-methods.js 한 곳 (2026-08-19)

- 토스페이·카카오페이 상점 ID와 채널 키는 `pay-methods.js` 한 곳에서 관리한다. 변경 시 로드하는 페이지의 `?v=`도 갱신한다. 신청·특강은 토스 아래 카카오 버튼(`payEasy(provider)`), 충전·구매는 `moncPay.choose()` 시트다.
- 카카오 키가 비면 카카오 버튼을 숨기고 시트 없이 토스를 반환한다. 버튼 잠금·미결 주문 기록 전에 `choose()`를 호출한다. 닫힘·중복 호출·bfcache 복귀는 null로 처리한다. 채널이 달라도 서버 검증·복귀·미결 흐름은 동일하다.
- 카카오페이 버튼은 노랑 `#FFEB00`과 먹색 `#191919`로 구분한다. 공식 로고 파일을 받기 전까지 글자 버튼을 쓴다. 설계는 `docs/superpowers/specs/2026-08-19-kakaopay-channel-design.md`.

## 계좌이체 환불 계좌 수집 (2026-08-11 오너 지시)

- 챌린지 계좌이체 신청만 은행·예금주·계좌번호를 필수로 받는다. 예금주는 신청자 이름으로 채우되 수정 가능하다. `readRefundAccount()`가 숫자 8~16자리를 검사하고 모달 안 `#errRefund`에 오류를 표시한다. `.bt-sheet`는 작은 화면에서 스크롤된다.
- `applications.refund_account`에 ‘은행 계좌번호(숫자만) 예금주’로 저장해 admin·CSV가 함께 읽는다. 컬럼 미생성(`PGRST204`)은 해당 필드만 빼고 한 번 재접수한다. 특강·간편결제에서는 받지 않는다.
- `#appConsent`와 `privacy.html` 수집 항목·목적·보유기간·결제수단 정보 미전달 예외를 함께 반영한다. 공개 문구는 ‘환불’로 통일한다.

## 결제 버튼 아래 카카오톡 문의 한 줄 (2026-08-09 오너 확정 → 2026-08-19 모양 교체)

- `apply.html`·`lecture.html`은 토스·카카오·계좌이체를 8px 간격으로 묶는다. 아래 환불 고지 위에 `.kakao-ask` 문의 링크(`https://pf.kakao.com/_iajxnX`)를 둔다. 흐린 안내 글자(13.5px)와 노랑 원형 아이콘만 사용해 결제 CTA와 구분한다.

**신청 테이블 접근 정책**

- `20260804150000_rls_hardening.sql`의 공개 INSERT는 `member_id`가 null 또는 본인이고 `paid=false`, `refunded=false`, `refunded_amount=0`, `payment_id is null`, `paid_amount is null`, `payment_status='pending'`이어야 한다. PG 결제는 서버 service_role만 기록한다. SELECT는 본인·관리자, UPDATE/DELETE는 관리자다.
- `lecture_id`가 있는 특강은 로그인 본인만 접수한다(화면·verify-payment·RLS, `20260805140000_lecture_login_required.sql`). 챌린지는 비회원 신청 가능하다. `reviews`는 visible만 공개·관리는 관리자, `challenge_rounds`는 공개 조회·관리자 쓰기다. 권한 정책은 OR로 합쳐지므로 콘솔의 허용 정책이 제약을 무효화하지 않는지 확인한다.

## 챌린지 최종 점검 피드백 (2026-10-05 오너 확정)

- 보신각·영합각·스피닝은 챌린지 완료 후 후기 작성 시 최종 점검 피드백을 제공한다. 후기 조건은 FAQ·신청 전 안내·약관에 두고 상세 단계·카드·참가비 포함 항목·코치 소개에서는 생략한다.
- 홈페이지 전체에서 중간점검·1:1 개별 점검·횟수·처리 기한·후기 공개 승인 요건을 약속하지 않는다. 가이던스 영상·미션·채널 제출 안내와 실제 제출물 피드백 저장·열람은 유지한다. 약관 개정 시 약관 날짜와 `TERMS_VERSION`을 같이 올려 재동의를 받는다.

### Application flow — `apply.html` is the source of truth

- 챌린지 신청 CTA는 `apply.html`로 연결한다. 상세는 `?c=<recruit-id>`, 여러 종목은 콤마로 미리 선택한다. 입금 계좌·커리큘럼·제출 스키마도 이 파일에서 관리한다. 인라인 신청이 필요한 상세 화면은 `lecture.html`을 참고한다. `application-modal.js`·구 index 모달은 폐기했다.
- 공통 참가비는 admin의 `site_config.challenge_price`다. 카드·요약·FAQ·실제 청구와 서버 검증을 같은 값에서 파생한다. 특강은 `special_lectures.price`를 읽는다. 보증금·환급 문구는 공개 페이지에서 사용하지 않는다. 과거 보증금 신청 관리용 admin·mypage 표기는 별개다.

## apply.html(구 CLAUDE.md Pages 항목)

- `CHALLENGES`·`FAQ`, 다중선택·추천·고정 요약바, 로그인 후 이름·전화 자동 채움과 본인 `member_id` 연결을 관리한다. `loadChallengeStatuses()`로 카드 상태를 읽고 만 14세·개인정보 수집 동의(`#appConsent`) 미체크 시 접수를 막는다.

### 챌린지가 다섯이 됐다 — 댄.특.완(2026-09-04)

- `culture`(댄.특.완)는 공통 참가비를 적용하고 카드 맨 앞에 둔다. 승.자.각과 같이 코치 가이던스 영상과 매일 직접 쓰는 방식을 신청 안내·FAQ에 반영한다.
- `COMBO_PAIRS`에서 `['answer','culture']`는 기존 네 조합 뒤에 둔다. `loadLessons()`의 `challenge_lessons`가 커리큘럼 원장이고 배열의 10줄은 폴백이다. 375px 카드 불릿은 약 10글자로 잡는다.

### recruit.js (challenges + 상세 5종 + index 공유)

- `loadRecruitData()`의 기수 원장은 Supabase `challenge_rounds`다. 챌린지 ID는 voice·expression·spinning·answer·culture다. 보신각은 한국시간 `voiceMonday()`와 `weekly_voice/program_start`가 일치하는 기수를 선택한다. 댄특완은 날짜 지정 기수의 모집 기간을 기준으로 선택하며, 현재 편성 주의 `weekly_culture` 기수에는 월요일 시작을 표시한다. 신청서로 돌아올 때 서울 날짜가 바뀌면 기수와 모집 상태를 다시 읽는다. 모집이 열린 카드의 잠금을 풀되 동일 기수에 신청한 카드는 잠근다. 상세와 하단 버튼은 `challengeStatus()`로 미등록·만석·기간 마감·조회 실패를 구분한다.
- `applyIndexRecruit()`는 허브 카드와 `monc:recruitready`, `applyDetailRecruit()`는 상세, `loadChallengeStatuses()`는 공통 상태, `applyGlobalRecruitCta()`는 홈 하단 CTA를 갱신한다. 상세 칩은 로딩 중 ‘모집기간 확인 중…’을 먼저 보이고 응답 후 모든 상태에서 내용을 다시 구성한다.

### 오픈 알림 대기 명단 (`waitlist.js` + `challenge_waitlist`) — 2026-07-30 신설

- `waitlist.js`를 로드하고 `MONC.openWaitlist(challengeId,status)`를 호출한다. 모집예정·마감·미등록일 때 상세 신청 버튼과 apply 카드의 `.wl-cta`가 입구다. 허브에는 별도 입구를 두지 않는다. 스크립트 로드 실패 시 상세의 상태 안내 alert를 유지한다.
- 배경막은 처음부터 보이게 하고 `.wl-box` 위치만 움직인다. `.wl-cta`는 `stopPropagation`과 `.wl-cta[hidden]{display:none}`로 카드 토글·초기 노출을 방지한다.
- `#wlAgree`에서 만 14세·수집이용을 직접 체크해야 제출 가능하다. 12px 이상 고지, `agreed_at`·`terms_version` 저장. 실제 신청·정원·매출과 분리해 `challenge_waitlist`에 적재한다. `challenge_waitlist_uq`(종목·정규화 전화) 위반 `23505`는 기존 신청 완료로 처리한다.
- 공개 INSERT의 `member_id`는 null 또는 본인. SELECT/UPDATE/DELETE는 관리자만 가능하며 본인 전화번호 조회도 열지 않는다. admin은 `select('*')`, 종목 필터·연락 완료 숨김·전화 링크·연락 완료/되돌리기·삭제·CSV를 제공한다. 수동 연락 후 목적이 끝난 개인정보는 삭제한다.
- `20260730120000_challenge_waitlist.sql` 적용 상태를 확인한다. 미생성(`PGRST205`)이면 제출은 준비 중, admin은 SQL 안내를 표시한다. 챌린지 결제는 계속 가능하다.

### Google Apps Script — 중복 신청

- 레거시 `APPLICATION_API_URL`의 POST `action:"application"`은 중복 전화에도 ‘학생현황’에 append한다(앞 0 보존용 작은따옴표). GET `action=reviews`는 ‘후기’를 읽는다. 수정은 Google 콘솔에서 새 버전으로 배포한다. 현행 Supabase 신청의 중복 가드는 별도로 작동한다.

### 결제·환불 (포트원 V2 · admin 원클릭) — 2026-07-23 신설, **적용 실측 확인 2026-07-25**

- 신청 결제수단은 브라우저 확인과 웹훅 모두 결제사 재조회 결과의 `method.provider`, 없으면 `channel.pgProvider`로 기록한다. 확인 불가능한 일반 결제는 비워 두고 상품으로 추정하지 않는다. 과거 결제는 변경하지 않는다.
- 결제 행은 `verify-payment`가 DB 가격을 대조한 뒤 service_role로 기록한다(`pay_method`·`payment_id`·`payment_status`·`paid_amount`, `20260717120000_applications_payment.sql`). 정원 마감(MC001)·중복 신청(MC002)·중복 구매처럼 결제 뒤 확정 실패는 전액 자동 환불하고 HTTP 200 본문으로 이유·환불 여부를 전달한다. 크레딧 부족·실패도 HTTP 200 + code로 처리한다.
- admin [환불]은 PG `payment_id`가 있고 `paid_amount − refunded_amount > 0`인 경우에만 표시한다. `cancel-payment`를 통해 원결제수단에 전액 또는 입력한 부분 금액을 취소한다. 이체 건은 수동 토글이다. 누계는 `applications.refunded_amount`, 회차별 이력은 `refunds`(`20260723120000_payment_refunds.sql` 실행 완료). 미적용 환경을 위해 공용 select에 `refunded_amount`를 넣지 않고 mypage는 `payment_status`를 읽는다.
- **포트원 취소 성공 후 DB 기록 실패는 `ok:true + warning`이다.** 실패로 표시해 이중 환불을 유도하지 않는다. 함수 배포·버전 확인은 `supabase.md`와 상태 원장을 따른다. `cancel-payment`에 anon으로 `{applicationId:'probe',amount:1}`을 보내면 인증 거부(401)와 엔드포인트 없음(404)을 결제 생성 없이 구별할 수 있다.

### 같은 프로그램 중복 신청 차단 (2026-07-25 신설 · migration `20260725120000_duplicate_application_guard.sql`, **owner 실행 필요**)

- DB BEFORE INSERT 트리거 `applications_duplicate`가 `MC002/duplicate_application`을 낸다. 전화(숫자만) 또는 회원 ID가 같고 챌린지+기수, 또는 특강+시간대가 겹치면 중복이다. 특강은 `slot_ids` 겹침·구 단일 행 `slot_id`를 검사한다. 일정이 없거나 과거 행의 시간대를 모르면 특강 전체를 막는다. `refunded` 및 `payment_status` refunded·partial_refunded·cancelled·failed는 제외한다.
- 전화·계정 키의 `pg_advisory_xact_lock`으로 동시 신청을 직렬화한다. `applications_duplicate`가 이름 순서상 `applications_lecture_capacity`보다 먼저 실행되어 중복을 먼저 판정해야 한다. 트리거 미적용 시 회원 화면 사전 검사만 남으므로 배포 상태를 확인한다.
- `MONC.isDuplicateError/isLiveApplication/programKey/myAppliedPrograms`와 `markAppliedCards()`를 사용한다. 기수 조회·회원 조회 중 나중에 끝난 쪽에서도 카드가 잠기도록 두 경로 모두 확인한다. 마감·예정 배지는 보존한다. 특강은 신청한 시간대만 잠그고 일정 없는 단일 특강만 폼 전체를 바꾼다. 입금 계좌 안내 전에 `dupBlocked()`를 확인한다.
- 비회원 전화번호 사전 조회는 열지 않는다. 결제 후 중복이면 `verify-payment`가 `{ok:false,error:'duplicate_application',refunded,program}`을 HTTP 200으로 반환한다. 관리자 중복 배지는 원본(가장 오래된 행)을 제외한다. `appProgramKeys()`는 Set으로 묶어 행 자기 자신을 중복으로 세지 않는다.
- 오너가 한 사람 이름으로 두 자리를 넣는 예외는 service_role도 트리거를 따른다. 기존 마이그레이션의 관리자 절차를 사용하고 일시 해제한 트리거는 작업 직후 다시 켠다.

## 백엔드 구성

- 신청·결제의 데이터·권한은 Supabase(`MONC.sb`), 레거시 신청·후기만 위 Google Apps Script가 담당한다. 마이그레이션 적용·함수 배포 절차는 `supabase.md`, 실제 상태는 `implementation-status.md`에서 확인한다.

## 2026-08-02 UX 진단 반영 — 모집 상태·결제 폼·결제 복귀

### ⚠️⚠️ 모집 상태 하드코딩 폴백 금지 (A-1 실사고)

- 날짜는 관리자 기수 데이터에서 읽는다. 구글 시트 CSV(`RECRUIT_CSV`)·`RECRUIT_FALLBACKS`·HTML `data-recruit-*`에 날짜를 하드코딩하지 않는다. 조회 실패 시 상세는 새로고침 안내, apply는 `#recruitFail`을 표시하고 상태 키를 비워 둔다.

### 결제 폼 3종 (A-2)

- 입력은 16px 이상, 폼 필드 오류는 인라인(`.field-err`)으로 표시한다. 이름·전화 규칙은 `phone-check.js`만 고친다. 파일 미로드 시 호출부 폴백을 유지한다(waitlist의 숫자 길이 검사 포함).
- 상단 마이, 전체 메뉴, 본문 로그인 링크는 `moncLoginReturnTo()`에서 현재 선택을 읽는다. 모두 해제하면 `apply.html`로 돌아오며, 상품을 고르면 `?c=`에 선택 ID만 넣는다.
- 이름·전화번호는 `label`과 오류 설명을 연결한다. 형식이 맞지 않는 회원 정보는 신청서에서 바로 고치며 상품 선택을 유지한다. 신청 정보·동의·금액을 확인한 뒤 결제수단을 고르고, 계좌이체를 선택한 경우에만 입금 절차를 안내한다.

### 결제 복귀 대기 화면 (D-7 · `pay-return.js`)

- 모바일 `?payresult=1` 복귀 즉시 대기 화면을 띄운다. `pay-return.js`와 챌린지·특강 공용 `application-return.js`는 인라인 코드가 쿼리를 제거하기 전에 실행하므로 defer를 붙이지 않는다. 복귀 중에는 신청 폼을 잠근다. 일치하는 미결 주문이 없거나 결과 확인에 실패하면 재결제 금지·다시 확인·신청 내역·카카오톡 문의 경로를 제공한다. 30초 후에도 복귀 확인이 끝나지 않으면 같은 안내로 전환한다.
- 재확인은 로그인한 본인의 `member_id`와 해당 `payment_id`로 접수된 결제·환불 상태만 조회한다. 비회원이나 결과 불명 상태에서 주소만으로 주문을 만들거나 결제 완료를 추정하지 않는다. 복귀 주소 정리와 함께 `history.state.moncPaymentCheck`에 결제 식별자를 남긴다. 새로고침하면 일치하는 미결 주문의 검증을 이어가고 확답을 받으면 상태를 지운다. 30초 안내 이후 검증이 끝나면 안내를 닫고 본문을 복원하며 그 뒤에 도착하는 이전 조회 결과는 무시한다.
- 회원의 결제 복귀와 일정 재시도는 `payment_return`·`challenge_schedule`로 구분해 오류와 복구를 알린다. 범위는 결제 UUID 또는 본인 UUID로 제한한다. 브라우저 회귀 검사는 `scripts/application-flow-browser-tests.cjs`로 실행한다.

### 미결 결제 기록 — `pay-pending.js` 공용 (2026-08-10 · 결제 흐름 전수 점검)

- `pay-pending.js`는 결제창을 열기 **전** localStorage 배열에 add하고, 성공 또는 서버가 확정한 실패·환불일 때만 drop한다. 일시 오류는 유지한 채 다음 방문마다 조용히 재확인하며 7일 후 폐기한다. 크레딧 복귀 주소의 `pk`와 paymentId는 저장소 유실 시 확인용이다. 신청 주문(종목·이름·전화)은 주소에 넣지 않는다.
- 챌린지·특강 재확인은 `appsRetrySafe()` 통과 후에만 한다. 구버전 서버는 재시도를 MC002로 판단해 정상 결제까지 환불할 수 있다. `verify-payment`의 payment_id 사전 확인은 비로그인 환불보다 먼저 수행한다. `rec.n`은 completePayment invoke **직전**에 남겨 응답 유실 뒤 첫 시도로 오인하지 않게 한다.
- 특강의 조용한 복구는 로그인 중에만 한다. 브라우저 복귀·기록이 유실되면 웹훅과 관리자 확인으로 복구한다.

### 웹훅 — `portone-webhook` (2026-08-10 · 유실 0% 의 마지막 조각)

- 모든 결제에 종류(`k`)와 지급 대상·상품을 담은 `customData`를 싣고 새 유형은 웹훅 처리도 함께 추가한다. 통보에서 paymentId를 꺼내 포트원 API로 재조회하고 DB 금액과 대조한다. payment_id 사전 확인 + DB 유니크로 `verify-payment`와 동시에 처리해도 한 번만 지급한다.
- 정원 마감·중복 신청·중복 구매 등 확정 실패는 자동 환불한다. 미결제·맥락 없음·이미 지급 등 확정 상태는 HTTP 200, 재시도가 필요한 일시 오류는 non-2xx로 답한다. 실제 지급은 처리 결과와 DB 원장을 대조한다.
- 포트원 콘솔에 웹훅 URL을 등록한다. 이 함수만 콘솔 Verify JWT를 끈다. `PORTONE_WEBHOOK_SECRET` 설정 시 서명을 검증한다.

## 2026-08-02(오후) 전화번호 양식 검증 — `phone-check.js` 공용 (오너 지시)

가입·챌린지·특강·대기 명단·마이페이지는 공용 `phone-check.js`를 쓴다. 이름은 2~20자, 번호 규칙은 아래와 같다.

| 입력 | 처리 |
|---|---|
| 010 | 숫자 11자리 |
| 011·016·017·018·019 | 10~11자리 |
| 유선(02·03x·04x·05x·06x)·070 | 거절 |
| +82·82 | 국내 형식으로 변환 후 검사 |
| 하이픈·공백·괄호 | 숫자만 추출. 입력 중 강제 포맷팅 금지 |

유선·자릿수·시작 숫자 오류를 구분해 apply·lecture는 필드 아래, onboarding은 상태 줄, waitlist는 `.wl-msg`에 표시한다.

## 정가 앵커(취소선 할인 표시) — 2026-08-07 오너 요청

- `site_config.challenge_list_price`는 admin의 표시 전용 정가(확정 당시 49,000원)다. 가격을 코드에 고정하지 않는다. 실제 청구·검증은 `challenge_price`만 쓴다.
- `MONC.loadChallengePricing()`의 `{price,list,off}`로 통일한다. 정가 미설정·조회 실패·참가비 이하이면 `list=null`, 취소선을 표시하지 않는다. 정가 폴백은 없고 admin도 정가 ≤ 참가비 입력을 막는다.
- 카드 `.card-price`, 고정바 `#stickyWas`(선택 개수 반영), 계좌 요약(정가·할인 표시 시 중복 참가비 줄 숨김), FAQ `{listNote}`, 상세 `challenge-sticky.js`가 공용 값을 쓴다. `.summary .row[hidden]{display:none}` 유지. 네이비 바의 취소선은 흰색 opacity .68, 374px 이하 할인율은 아랫줄·기호는 하이픈으로 표시한다. 카드·상세 바 모두 `.sr-only`에 정가/할인가를 붙인다.

## 2026-08-02(오후) 참가비 폴백 33,000

- DB 가격 조회 실패에만 33,000원을 사용한다. `apply.html`의 `PRICE`, `verify-payment`와 `portone-webhook`의 `PRICE_PER_CHALLENGE_FALLBACK`을 함께 맞춘다. 정상 참가비 변경은 admin의 `site_config.challenge_price`에서 한다.

## 폼 오류 인라인화 마무리 (2026-08-02 · 진단 D-6)

- `validateOrder()`로 선택·신청자 이름/전화·동의를 같은 순서로 확인한다. `#errPick`은 카드 바로 아래, `#errConsent`는 동의 아래다. 계좌 모달에서는 `validateOrder({noScroll:true})` 후 실패하면 모달을 닫고 오류 위치로 이동한다.
- 특강도 `setBlockErr()`, `#lcErrSlot`, `#lcErrConsent`로 필드 오류를 보인다. 결제 결과·모듈 로드 실패·중복 환불 안내는 결과 통보로 별도 표시한다.

## ⚠️ 모집 상태 네 갈래 — '모른다'와 '안 한다'를 가른다 (2026-08-02 실사고 2건)

| 상태 | 뜻 | 화면 | 신청 |
|---|---|---|---|
| `open` | 모집 기간 안 | 모집 M/D~M/D · D-n | 열림 |
| `upcoming` | 모집 시작 전 | 모집 예정 | 닫힘 → 오픈 알림 |
| `closed` | 모집 끝남 | 다음 기수 준비 중 | 닫힘 → 오픈 알림 |
| **`none`** | **조회 성공 + 그 챌린지 행 없음 = admin 에 기수 미등록** | 다음 기수 준비 중 | **닫힘 → 오픈 알림** |
| `null` | **조회 실패**(네트워크·권한) = 정말 모른다 | 불러오지 못했어요 · 새로고침 | **열림**(서버가 재판정) |

### 고친 자리 (한 곳만 고치면 안 된다 — 다섯 곳이 같은 상태를 읽는다)

- `loadChallengeStatuses()`는 행이 없으면 `none`, 조회 실패면 키 생략. `applyDetailRecruit()`·`applyIndexRecruit()`·상세 `handleApply()`·신청 카드 `applyStatuses()`가 같은 의미를 쓴다. `|| 'open'` 폴백은 미등록 기수를 열 수 있어 사용하지 않는다. `reorderCards`·`challenges.heroReorder`는 `none:2`로 분류한다.

### 검증(재현 가능)

- 기수 없음, 일부 종목만 모집, 조회 실패를 각각 스텁으로 확인한다. 미등록은 대기 명단만 열리고, 조회 실패는 안내와 신청 버튼이 함께 보여야 한다.

## 선착순 기수 — `challenge_rounds.start_mode` (2026-08-06 오너 요청)

- `20260806170000_challenge_rounds_fcfs.sql`로 `start_mode='scheduled'|'fcfs'`, nullable `recruit_end`를 지원한다. 선착순은 모집 시작 후 마감일 없이 open이며 관리자가 종결·전환한다. 허브에 ‘모집 중 · 선착순’, 상세에 ‘인원이 모이면 바로 시작’을 표시한다. D-day가 없고 다른 날짜형 D-day 후보도 없을 때만 전역 CTA에 ‘선착순 모집 중’을 붙인다.
- `loadChallengeStatuses`·`applyIndexRecruit`·`applyDetailRecruit`·`applyGlobalRecruitCta`·`challenge-sticky.js`에서 마감일이 없더라도 fcfs면 정상 기수로 본다. `loadRecruitDataFromSupabase`는 `select('*')`를 써서 신규 컬럼 미적용 시 기존 일정형으로 동작한다.
- 선착순에서도 `program_start`는 저장한다. 마이페이지·제출 문항 개방일은 `round-gate.js roundStartOf`와 `mypage.md` ‘시작 전 잠금’ 절을 따른다. 서버 중복·정원 판정을 일정 표시로 대체하지 않는다.

### 오픈 알림은 어디에 있나

- 마감·모집예정·미등록 챌린지의 상세 신청 버튼과 apply 카드에서 대기 시트를 연다. 독립 코너는 없다. 입력은 `challenge_waitlist`, 후속 연락은 admin ‘오픈 알림’에서 처리한다.

## 환불 뒤 무료(재학생) 전환 (2026-08-24)

- 환불 행은 그대로 두고 admin의 [무료 재등록]으로 0원·`payment_status='free'`인 **새 행**을 만든다. `is_challenge_participant`, mypage 제출 카드, 후기 RPC는 새 무료 행을 참가 근거로 사용한다. 관리자 조작은 `admin.md` ‘무료(재학생) 처리’ 참조.

## 환불 항목 기록 (2026-10-05)

- `refund-details.js`에서 챌린지·기수 또는 특강·시간대와 금액을 확인하고 실행한다. 여러 항목이면 기본 선택·금액은 비워 두며, 첫 전액 환불은 전체 항목을 선택해야 한다.
- `cancel-payment`는 `itemIndexes`를 원본과 대조해 표시용 항목만 `refunds.items`에 기록한다. 별도 금액 배분·참가 권한 변경 없이 결제 잔액으로 검증한다. 클라이언트는 프로브의 `refundItems:true`, 서버는 PG 취소 전 `items` 컬럼을 확인한다. PG 취소 성공 후 기록 실패는 `ok:true + warning`이다.
- 조회는 `application_refund_history(uuid[])`로 관리자·신청 본인(`member_id=auth.uid()`)에게 항목·금액·날짜만 제공한다. `refunds` RLS는 관리자 전용이다. 포트원 응답·관리자 사유·처리자는 공개하지 않는다. 옛 이력은 ‘항목 미기록’, 수동 이체 환불 기록이 없으면 ‘환불 항목·날짜 미기록’이다.
- 적용 순서는 `20261005120000_refund_items.sql` → 콘솔 cancel-payment → 프로브 → 화면이다. 완료 항목·미검증 권한은 `implementation-status.md`에서 확인한다. 검증은 `node scripts/refund-details-tests.cjs`와 스텁 브라우저의 선택→확인→처리→내역 갱신으로 한다.
