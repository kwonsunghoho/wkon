import { byId, h, when } from './wonder-common.js?v=20261208-review-submission-order';

const box = byId('invitation'),
  foot = byId('joinFoot');
const home = '<a class="wm-btn primary" href="index.html">몬크 홈으로</a>';
async function request(act, ticket = null) {
  const { data, error } = await MONC.sb.rpc('wonder_direct_join', { act, ticket });
  if (error || !data)
    throw Error(/^[가-힣]/.test(error?.message) ? error.message : '초대를 확인하지 못했어요. 다시 시도해 주세요.');
  return data;
}
function render(data) {
  foot.textContent = '';
  if (data.state === 'invited') {
    box.innerHTML = `<h2>${h(data.name)} 님, 환영합니다!</h2>
      <p>지원서를 쓰거나 면접 영상을 제출할 필요 없이 바로 합류할 수 있어요.</p>
      <div class="join-note"><strong>초대를 수락하면</strong>
        <p>1기 명단에 이름이 올라갑니다. 선생님이 수강료를 확인하고 반을 배정하면 수업과 원더로그가 열려요.</p></div>
      <button id="joinNow" class="primary">초대 수락하고 합류하기</button>
      <p class="join-error" role="alert" hidden></p>`;
    foot.textContent = '초대 기한 · ' + when(data.expires, true) + '까지 (한국 시간)';
    byId('joinNow').onclick = async ({ currentTarget: button }) => {
      if (button.disabled) return;
      button.disabled = true;
      button.textContent = '합류 확인 중…';
      try {
        render(await request('accept', data.ticket));
      } catch (e) {
        const error = box.querySelector('[role=alert]');
        error.hidden = false;
        error.textContent = e.message;
        button.textContent = '다시 시도하기';
        button.disabled = false;
      }
    };
    return;
  }
  if (data.state === 'joined' || data.state === 'enrolled') {
    const enrolled = data.state === 'enrolled';
    box.innerHTML = `<h2>${h(data.name)} 님, 합류 완료!</h2>
      <p>원더몬크 1기 · 선발번호 ${h(String(data.seq).padStart(2, '0'))}번</p>
      <div class="join-note"><strong>${enrolled ? h(data.class_name) + ' 배정 완료' : '반 배정 대기 중'}</strong>
        <p>${enrolled ? '몬크 홈의 ‘내 원더몬크’에서 수업에 참여할 수 있어요.' : '선생님이 수강료를 확인하고 반을 배정할 예정이에요. 몬크 홈에서 ‘내 원더몬크’를 눌러 진행 상황을 확인하세요.'}</p></div>
      ${enrolled ? '<a class="wm-btn primary" href="wonder-training.html?app=' + encodeURIComponent(data.app) + '">내 원더몬크 열기</a><a class="wm-btn" href="wonder-log.html">원더로그 열기</a>' : home}`;
    return;
  }
  box.innerHTML =
    '<h2>초대를 확인할 수 없어요</h2><p>초대받은 계정으로 로그인했는지 확인해 주세요. 초대 기간이 지났다면 선생님에게 문의하세요.</p>' +
    home;
}
async function init() {
  try {
    if (!(await MONC.requireSession()) || !(await MONC.requireConsent())) return;
    render(await request('status'));
  } catch (e) {
    box.innerHTML =
      '<h2>연결을 확인해 주세요</h2><p>' + h(e.message) + '</p><button class="primary">다시 확인하기</button>';
    box.querySelector('button').onclick = init;
  }
}
init();
