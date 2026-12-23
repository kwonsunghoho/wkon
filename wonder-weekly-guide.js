import { h } from './wonder-common.js?v=20261204-video-storage';

// 원더로그의 w1~w6 목차와 연결한다. 답변, 원고, 기록 원문은 불러오지 않는다.
const topics = [
  ['첫 영상에서 고칠 점과 피드백 정리하기', '다음 연습 목표 정하기', '2주차 면접 답변 준비하기'],
  ['수업에서 고친 답변 정리하기', '다음 연습 목표 한 가지 적기', '3주차 면접 답변 준비하기'],
  ['팀워크·갈등 해결·직장인의 덕목 답변 다듬기', '모의면접 피드백 정리하기', '다음 연습 목표 한 가지 적기'],
  ['면접 이미지 평가표에 피드백 정리하기', '모의면접에서 받은 조언 적기', '다음 연습 목표 한 가지 적기'],
  ['이미지와 답변 완성도 스스로 점검하기', '돌발질문에서 받은 피드백만 적기', '다음 연습 목표 한 가지 적기'],
  ['파이널 모의면접에서 내 답변 평가하기', '면접 이미지 최종 점검하기', '6주간의 변화와 다음 공채 목표 적기'],
];
const due = new Intl.DateTimeFormat('ko-KR', {
  timeZone: 'Asia/Seoul', month: 'long', day: 'numeric', weekday: 'short',
  hourCycle: 'h23', hour: '2-digit', minute: '2-digit',
});

// 수업일을 기준으로 당일 또는 직전 토요일 한국 시간 0시를 구한다. 휴강 주는 건너뛴다.
export function guideOpensAt(row) {
  const offset = 9 * 3600000;
  const day = new Date(Date.parse(row.report_opens_at) + offset);
  day.setUTCHours(0, 0, 0, 0);
  return day.getTime() - ((day.getUTCDay() + 1) % 7) * 86400000 - offset;
}

export function weeklyState(weeks, now) {
  const available = weeks.filter(row => guideOpensAt(row) <= now && now < Date.parse(row.deadline) + 1);
  const guide = available.at(-1);
  // 화요일반은 다음 안내가 먼저 열려도 월요일까지는 기존 제출란을 사용한다.
  const report = available.find(row => Date.parse(row.report_opens_at) <= now) || guide;
  return { guide, report };
}

export function createWeeklyGuide(node, logUrl) {
  node.id = 'wmWeeklyGuide';
  node.setAttribute('aria-labelledby', 'wmWeeklyTitle');
  node.innerHTML = `<div class="ww-heading">
    <h2 id="wmWeeklyTitle"><svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor"
      stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <rect x="3" y="5" width="18" height="16" rx="3"/><path d="M7 3v5M17 3v5M3 10h18m-12 5 2 2 4-4"/></svg><span></span></h2>
    <span class="ww-preview">미리 공개</span>
    </div>
    <div aria-live="polite"><p class="ww-due"></p><h3>원더로그 과제</h3><ul></ul></div>
    <div class="ww-actions"><a target="_blank" rel="noopener"></a>
      <button type="button" aria-controls="weekReport"></button></div>
    <p class="ww-note"></p>`;
  const find = selector => node.querySelector(selector);
  find('button').onclick = () => {
    const report = document.getElementById('weekReport');
    report.open = true;
    report.querySelector('summary').focus({preventScroll:true});
    report.scrollIntoView({block:'start'});
  };
  return function render(w, now, refunded) {
    node.hidden = !w;
    if (!w) return;
    const week = w.week;
    const upcoming = Date.parse(w.report_opens_at) > now;
    const submitted = !!w.report_at;
    const status = w.exception_note && submitted ? '예외 인정' :
      submitted ? (Date.parse(w.report_at)>Date.parse(w.deadline) ? '마감 후 제출' : '제출 완료') :
      '';
    find('h2 span').textContent = week+'주차 주간 미션';
    find('.ww-preview').hidden = !upcoming;
    find('.ww-due').textContent = (w.deadline ? due.format(new Date(w.deadline))+' 마감' : '마감 미정') +
      (status ? ' · '+status : '');
    find('ul').innerHTML = topics[week-1].map(title=>'<li>'+h(title)+'</li>').join('');
    const link = find('a');
    link.href = logUrl+'#w'+week;
    link.textContent = week+'주차 원더로그 열기';
    link.setAttribute('aria-label', link.textContent+' (새 창)');
    find('button').hidden = upcoming;
    find('button').textContent = submitted ? '제출 확인' : refunded ? '미션 보기' : '미션 작성';
    find('.ww-note').textContent = submitted ? '제출한 주간 미션은 제출 확인에서 볼 수 있어요.' :
      upcoming ? due.format(new Date(w.report_opens_at))+' 수업 시작 후 제출할 수 있어요.' :
      '원더로그 작성 후 주간 미션을 따로 제출해 주세요.';
  };
}
