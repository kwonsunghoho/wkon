# 미니 다듬기

회원이 AI처럼 느껴지는 구간을 붙여넣으면 자기 글로 고친 예시와 짚은 표현을 받는다. 최대 300자, 서울 자정 기준 하루 3회 무료다. 고침과 함께 수집한 실제 표현은 관리자 검토를 거쳐 검사 기준의 후보로 쓴다. 별도의 고객의 소리 위젯은 두지 않는다.

## 화면 — quickfix.js

- `answers.html`과 `ai-killer.html` 입력 화면에서 `quickfix-mount`·`data-source`와 `quickfix.js`를 사용한다. AI킬러 결과 화면·소재 발굴·승준 코스에는 싣지 않는다.
- 티저 → 바텀시트 입력 → ‘지금/이렇게’와 짚은 표현 순서다. 괄호 빈칸은 학생이 자기 사실로 채울 자리다. 퍼널 링크에서 현재 페이지를 제외한다. 수집 고지 “남긴 문장은 몬크 연구진이 검사 기준을 다듬는 데 써요”는 12px 이상으로 유지한다.
- 시트 배경막은 처음부터 보이고 상자 위치만 움직인다. 제목·리드는 `word-break:keep-all`. 계측은 `page_events`의 `/quickfix`에서 `quickfix_open`·`quickfix_done`으로 구분한다.

## 서버 — ai-killer의 quickfix 모드

- 시트를 열 때 프로브에 `quickfix` 기능이 있고 `quickfix_table`이 숫자인지 확인한다. 준비 전에는 폼을 닫고 ‘준비 중’을 표시한다. 통과만 `sessionStorage.monc_qf_ready`에 저장한다. 구버전 함수로 보내면 일반 검사로 처리되어 오차감될 수 있다.
- `mode:'quickfix'` 분기는 일반 검사의 길이 검증·답변 자동 저장보다 앞에 둔다. 크레딧 차감은 없으며 실패 시 환급 안내도 하지 않는다. 글자 상한과 일일 횟수를 함께 유지한다.
- `expression_reports`에서 사용량 조회가 실패하면 모델 호출 전에 `not_ready`로 종료한다. `too_short`·`too_long`·`daily_limit`·`not_ready`는 HTTP 200과 코드로 전달한다. 제보 저장만 실패하면 고침 결과는 보여준다.
- Haiku 4.5의 구조화 출력을 사용한다. coach 사전은 최대 80개, `output_config.effort`는 넣지 않는다. `fixed`는 학생이 준 사실만 쓰고 상투어 사전으로 재검사해 한 번 재생성할 수 있다. `spotted`는 원문에 실제 있는 표현만 남기며 종류는 cliche·structure·context다.

## 데이터·admin

- `expression_reports`에는 회원·출처·원문·수정안·짚은 표현·토큰이 저장된다. 쓰기는 서비스 역할, 읽기는 관리자에 한한다. 신규 표가 없으면 PostgREST의 `PGRST205`도 처리한다.
- 관리자 AI킬러 탭 ‘회원 제보’는 최근 500건에서 표현별 제보 수·회원 수·가장 흔한 종류를 집계하고 원문·수정안을 대조한다. ‘사전 등록’은 검수할 폼을 채우며 자동 등록하지 않는다.
- 마이그레이션 `20260731120000_expression_reports.sql`의 실행 기록과 운영 프로브에서 표를 확인한 기록은 [적용 현황](implementation-status.md)에 구분한다. 프로브로 기능과 표를 확인한 뒤에만 도구를 연다.
