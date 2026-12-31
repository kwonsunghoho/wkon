# MONC 작업 지침

## 응답과 진행

- 한국어 존댓말로 결론부터 짧게 답한다. 오너 인용은 원문을 유지한다. 결정이 필요하면 쉬운 말로 한 번에 1~2개만 묻는다.
- 계획은 오너와 합의한 뒤 구현한다. 원인과 고칠 곳이 특정된 수정은 한 세션에서 직접 처리한다. 승인된 범위는 재승인 없이 검증까지 마친다.
- UI는 구현 → 375px 실제 화면 제시 → 오너 승인 → main 배포 순서다. 승인된 운영 화면의 명백한 결함은 바로 고칠 수 있다. 브랜드 방향 변경은 따로 승인받는다.
- 로컬 완료와 운영 반영을 구분한다. 오너가 직접 할 일은 실행 순서·누를 메뉴·복사할 내용·완료 기준으로 정리한다. 긴 함수 코드는 파일 링크로 준다.

## 작업 시작과 배포

- 손으로 작성한 HTML/CSS/JS 정적 사이트다. 새 변경은 `git status`로 기존 작업을 확인하고 `git fetch origin main` 뒤 `origin/main`에서 새 브랜치를 만든다. 후속 수정은 같은 작업을 잇는다.
- GitHub Pages는 `main`을 그대로 제공한다. 승인된 범위에서 `git push origin main` 후 https://monc.ai.kr 에서 확인한다. 결제·신청·DB·로그인·큰 구조 변경은 브랜치에서 먼저 검증한다.
- 회원·결제는 Supabase를 사용한다.
- 홈페이지에 추가하거나 교체하는 모든 공개 이미지는 [이미지 최적화](docs/notes/working-rules.md#이미지-최적화)를 반드시 거친다. 새 업로드 기능에도 자동 최적화를 적용한다. 배포 전 커밋을 마친 뒤 `node scripts/site-images.cjs check origin/main HEAD`를 실행하고 실패하면 수정 후 재검사한다.
- 주석·커밋 메시지는 한국어로 쓴다. 파일명·주소·설정을 바꾸면 이 문서와 `docs/`의 참조도 갱신한다. 죽은 코드와 타임스탬프 백업은 남기지 않는다.

## 공통 안전 기준

- 개인정보, 합격 자소서 원문, 교재 기출·가이던스, 소재 노하우, 오픈챗 주소·참여코드와 이 자료를 담은 SQL은 공개 레포·공개 테이블에 올리지 않는다. 출처는 본문으로 확인하고, 합격자 문장을 AI 프롬프트 예시로 쓰지 않는다.
- 학생이 주지 않은 경험·성과·감정·결과는 추가로 묻는다.
- 회원 화면은 [동의·본인인증 기준](docs/notes/auth-consent.md)을 따르고, 전화번호로 타인의 신청·관심 여부를 조회하지 않는다. 금액·지급 대상·잔여석·중복·크레딧·참가 권한은 서버/DB가 판단한다. 답변 저장은 무료·무제한이다.

## 필요한 문서만 읽기

변경할 기능과 영향을 받는 공용 기능의 해당 절을 읽는다. 다음 작업에도 필요한 결정·예외는 담당 문서 한 곳에 남긴다. 완료된 작업 경과나 폐기한 시안을 지침에 누적하지 않는다. 운영 적용 여부는 적용 현황을 따른다. 충돌하면 현재 구현과 최근 확정 사항을 대조하고 근거가 부족하면 오너에게 묻는다. `docs/archive/plans/`와 일반 설계서는 과거 기록이며, 아래 표에 지정한 설계서는 해당 기능의 기준이다.

| 작업 영역 | 담당 문서 |
|---|---|
| UI·CSS / 새 페이지·메타·뒤로가기·인앱 배너 / 공용 메뉴 | [디자인 원칙](docs/design-principles.md) · [페이지 공통](docs/notes/page-common.md) · [내비게이션](docs/notes/nav.md) |
| 홈·메인 배너·챌린지 허브 / 후기·KE20·상담·연구진·챌린지 상세·오디오 / 게시판·스터디 | [홈](docs/notes/home.md) · [상세 페이지](docs/notes/pages.md) · [커뮤니티](docs/notes/community.md) |
| 신청·결제·환불·모집·대기 / 특강 / 온라인 강의 | [신청과 결제](docs/notes/apply-and-payment.md) · [특강](docs/notes/lectures.md) · [온라인 강의](docs/notes/online-courses.md) |
| 원더몬크 모집·영상 심사·반 피드·일별 및 주차별 미션 현황·환급·정규반 올케어 | [원더몬크 운영](docs/notes/wonder.md) |
| 승준 코스·도구 / 역량검사 / 연구실·자료 / 뉴스 | [도구 허브](docs/notes/briefing.md) · [역량검사](docs/notes/games.md) · [연구실](docs/notes/lab.md) · [뉴스](docs/notes/news.md) |
| AI킬러·항공사 프로필 / 답변 첨삭 / 소재 발굴 / 미니 다듬기 | [AI킬러](docs/superpowers/specs/2026-07-24-ai-killer-design.md) · [첨삭](docs/notes/polish.md) · [소재 발굴](docs/superpowers/specs/2026-07-30-sojae-v2-design.md) · [미니 다듬기](docs/notes/quickfix.md) |
| 답변 저장소·크레딧·충전 / 마이페이지·제출 / 로그인·동의·본인인증 | [저장소와 크레딧](docs/notes/credits.md) · [마이페이지](docs/notes/mypage.md) · [회원 정책](docs/notes/auth-consent.md) |
| 재학생 수업·피드백·미디어 / 직원 일정·업무·관리자 공통 메뉴와 바로가기(`operations-nav.js`, `operations-header.css`, `admin-ui.js`) / 강사 채용 | [재학생 수업](docs/notes/academy.md) · [직원 운영](docs/notes/operations.md) · [채용](docs/notes/careers.md) |
| 관리자·회원 표와 업무 보드(`admin-members.js`, `admin-members.css`, 재학생 통합 관리 `admin-school.js` 및 단기 프로그램 `admin-short.js`, `admin-short.css`)·메인 배너 관리·마스터 전용 오류 현황(`operation-alerts.js`) / DB·Edge Function / 운영 적용 여부·버전 | [관리자](docs/notes/admin.md)와 변경할 기능의 문서 · [Supabase](docs/notes/supabase.md) · [적용 현황](docs/notes/implementation-status.md) |
| 로컬 프리뷰·스크린샷·회원 스텁·셸·비공개 메모·이미지 작업 | [작업 절차](docs/notes/working-rules.md) |

## 검증과 완료

| 변경한 내용 | 확인할 것 |
|---|---|
| UI | 375px 실제 렌더로 줄바꿈·잘림·정렬과 클릭 후 성공·실패 상태를 본다. 순서·배치 변경은 1280·768·375px 좌표로 확인한다. |
| 회원·결제 화면 | 운영 호출을 차단한 스텁을 쓴다. 신청 복귀는 `application-return.js`와 `scripts/application-flow-browser-tests.cjs`, 수강 재생은 `scripts/online-course-playback-tests.cjs`로 검증한다. 공용 메뉴·복귀는 `scripts/login-review-browser-tests.cjs`, 강의 글꼴은 `course-font.css`와 [홈 글꼴](docs/notes/home.md)을 확인한다. [회원 화면 검증](docs/notes/working-rules.md#회원-화면-검증) |
| 문서 | 참조 경로·중복·충돌·필수 규칙 누락 확인 |
