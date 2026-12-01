# 페이지 공통 장비

## 새 페이지 체크리스트

1. 공용 `nav.js`·`nav.css`와 `inapp.js`를 싣는다. 가입·관리·검수·리다이렉트의 메뉴 예외는 [내비게이션](nav.md)을 따른다.
2. `<title>` 아래에 og·twitter 메타를 HTML로 넣고 제목·주소·설명을 바꾼다.
3. bfcache 복원 시 새로고침하는 화면에는 `scroll-keep.js`를 페이지 처리보다 먼저, `defer` 없이 싣는다. 입력·결제 등 예외는 아래를 따른다.
4. 공용 배너·스크롤 스크립트를 수정하면 그 파일을 싣는 페이지의 `?v=`도 올린다.

## bfcache — 뒤로/앞으로 방문

입력값 없는 조회 화면은 `pageshow`에서 `e.persisted`일 때 새로고침해 예전 디자인·데이터가 남지 않게 한다. 입력이 있는 후기 작성·답변 노트는 `draft-keep`이 긴 글을 보호하는 경우다.

| 예외 | 복귀 동작 |
|---|---|
| 홈·챌린지 허브 | 인트로와 블라인드 퀴즈가 리셋되지 않도록 통째 새로고침을 생략한다. |
| 입력 중인 화면 | 소재 발굴·경험·검수·온보딩 등의 입력을 보존한다. 직원 운영은 입력 창이 닫힌 뒤 목록만 갱신한다. |
| 결제 복귀 화면 | 신청·특강·프로그램·AI킬러·첨삭·서가·크레딧 충전은 전용 결제 복귀 흐름에서 버튼을 복원한다. 충전 허브는 `scroll-keep.js`를 싣지 않고 `credit-charge.js`의 `pageshow`를 쓴다. |

GitHub Pages의 HTML 캐시를 피하려면 배포 직후 강력 새로고침으로 확인한다.

## scroll-keep.js — 스크롤·관리자 탭 복원

- 페이지를 떠날 때 위치를 `sessionStorage`에 저장한다. `reload`·`back_forward` 방문에서만 목록 높이가 갖춰지면 원위치로 옮긴다. 새 방문은 맨 위에서 시작한다. 사용자가 먼저 움직이면 중단하고 복원 순간에는 부드러운 스크롤을 끈다.
- 되살아난 화면이 곧바로 reload될 때 두 번째 `pagehide`가 저장값을 0으로 덮을 수 있다. `pageshow`에서 `persisted`면 먼저 `frozen`을 걸고 저장을 막는다. 되돌릴 위치가 있을 때만(`backish && want >= MIN`) `history.scrollRestoration='manual'`로 브라우저 복원과의 경합을 막는다.
- `admin.html`은 `data-manual`이다. `monc_admin_tab_v1`을 먼저 복원하고 `revealAdmin` 뒤 `restoreDesk()`에서 스크롤을 되돌린다(데이터 로딩 최대 6초 대기). `moncScrollKeep.frozen()` 동안 관리자 탭도 덮어쓰지 않는다.
- 개발용 브라우저에서 bfcache가 비활성화된 경우 `window.dispatchEvent(new PageTransitionEvent('pageshow', {persisted:true}))`로 복원 직후 reload와 저장값 보존을 검사한다. 프리뷰의 실제 뷰포트 높이도 확인한다.

## inapp.js — 인앱 브라우저 안내 배너

로그인·온보딩도 배너를 싣고 관리자·검수 데스크는 제외한다. 인앱에서 다운로드와 Google OAuth가 막힐 수 있다. 배너는 `position:fixed`로 nav 실측 높이 바로 아래에 한 줄만 표시한다. 자동 이동은 하지 않는다. 버튼을 누르면 안드로이드는 Chrome 인텐트, 아이폰은 주소 복사를 쓴다.

화면용 문자열은 `\uXXXX` 이스케이프로 넣는다. 파일 다운로드는 비동기 응답 뒤에도 `location.href`를 사용한다. 인앱이 `window.open`을 차단할 수 있다.

## og·twitter 메타와 제목

- 링크 미리보기 크롤러가 JS를 실행하지 않으므로 메타는 정적 HTML에 둔다. 기본 제목은 `[페이지 이름] — MONC 몬크`이며 부제는 가운뎃점으로 붙인다. 홈은 `MONC 몬크 — 승무원 준비의 새로운 기준`이다.
- `<title>`, `og:title`, `twitter:title`을 맞춘다. `document.title`을 쓰는 서가·프로그램·합격 수기·후기 목록도 함께 확인한다. 챌린지 상세 4종의 og:title 별칭·이미지와 허브·신청 미리보기는 [상세 페이지](pages.md), 자료별 공유는 [연구실](lab.md)을 따른다.
