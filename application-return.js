/* 챌린지·특강 결제 복귀 전용. 잃어버린 주문을 주소의 상품 정보로 재구성하지 않는다. */
window.applicationReturn = (() => {
  'use strict';
  const params = new URLSearchParams(location.search);
  const came = params.get('payresult') === '1';
  const saved = !came && history.state?.moncPaymentCheck;
  const failure = came && params.get('code') ? params.get('message') || params.get('code') : '';
  const returning = !!saved || (came && !failure);
  const paymentId = saved ? saved.id : params.get('paymentId');
  const controls = [...document.querySelectorAll('main, #stickyBar')];
  let reviewBox, timer, confirmed = false;
  const display = new Map();
  const uuid = /[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
  async function report(kind, id, stage) {
    try {
      const user = (await window.MONC?.getSession())?.user;
      if (!user || (stage === 'open' && kind === 'payment_return' && confirmed && id === paymentId)) return;
      const scope = String(id || '').match(uuid)?.[0] || user.id;
      if (uuid.test(scope)) window.reportOperation?.(kind, scope, stage);
    } catch (_) {}
  }
  function lock() {
    for (const el of controls) el.inert = true;
  }
  function done() {
    clearTimeout(timer);
    if (!reviewBox) for (const el of controls) el.inert = false;
    window.moncPayDone?.();
  }
  function clearReviewState() {
    const state = {...history.state};
    delete state.moncPaymentCheck;
    history.replaceState(state, '');
  }
  // 주문 확인이 30초 안내보다 늦게 끝나도 같은 주문의 확답을 우선한다.
  function confirm(id) {
    if (!returning || id !== paymentId || confirmed) return;
    confirmed = true;
    clearTimeout(timer);
    clearReviewState();
    if (reviewBox) {
      reviewBox.remove();
      reviewBox = null;
      for (const [el, previous] of display) el.style.setProperty('display', previous.value, previous.priority);
      display.clear();
      void report('payment_return', id, 'ok');
    }
  }
  function review(id = paymentId) {
    if (reviewBox || (confirmed && id === paymentId)) return;
    lock();
    // 새로고침해도 결제 전 화면으로 돌아가지 않도록 이 방문 기록에 결제 식별자만 보관한다.
    history.replaceState({...history.state, moncPaymentCheck:{id}}, '');
    // 본문과 고정 신청 버튼을 함께 숨겨 내역 확인 전 다른 결제를 시작할 수 없게 한다.
    for (const el of controls) {
      display.set(el, {value:el.style.getPropertyValue('display'), priority:el.style.getPropertyPriority('display')});
      el.style.setProperty('display', 'none', 'important');
    }
    reviewBox = document.createElement('section');
    reviewBox.id = 'paymentReview';
    reviewBox.setAttribute('aria-labelledby', 'paymentReviewTitle');
    reviewBox.style.cssText = 'max-width:540px;margin:100px auto 72px;padding:24px;line-height:1.65;word-break:keep-all;color:#172e49';
    reviewBox.innerHTML =
      '<h1 id="paymentReviewTitle" tabindex="-1" style="font:inherit;font-size:22px;font-weight:800;margin:0 0 14px;outline:none">결제 결과 확인</h1>' +
      '<p role="status" style="margin:0 0 16px"></p>' +
      '<button type="button" style="min-height:46px;padding:10px 16px;border:0;border-radius:9px;background:#173c65;color:white;font:inherit;font-weight:700;cursor:pointer">다시 확인</button>' +
      '<div style="display:flex;flex-wrap:wrap;gap:0 20px;margin-top:12px">' +
      '<a href="mypage.html#sec-apps" style="padding:12px 0;color:inherit;text-decoration:underline">신청·결제 내역 보기</a>' +
      '<a href="https://pf.kakao.com/_iajxnX/chat" target="_blank" rel="noopener noreferrer" style="padding:12px 0;color:inherit;text-decoration:underline">카카오톡 문의</a></div>';
    controls[0].before(reviewBox);
    const text = reviewBox.querySelector('p'), retry = reviewBox.querySelector('button');
    async function ownOrder() {
      const user = (await window.MONC?.getSession())?.user;
      if (!id || !user) return null;
      const {data,error} = await MONC.sb.from('applications')
        .select('payment_status,refunded').eq('member_id', user.id).eq('payment_id', id).maybeSingle();
      return error ? null : data;
    }
    async function check() {
      if (retry.disabled || !retry.isConnected) return;
      retry.disabled = true;
      text.textContent = '신청 내역을 확인하고 있어요. 다시 결제하지 마세요.';
      let record = null, timeout;
      try {
        record = await Promise.race([ownOrder(), new Promise(resolve => {
          timeout = setTimeout(() => resolve(null), 12000);
        })]);
      } catch (_) {}
      finally { clearTimeout(timeout); }
      if (!retry.isConnected) return;
      const refunded = record?.refunded || record?.payment_status === 'refunded';
      if (refunded || record?.payment_status === 'paid') {
        text.textContent = refunded ? '이 결제는 환불 처리됐어요. 신청·결제 내역을 확인해 주세요.'
          : '결제와 신청 접수가 확인됐어요. 마이페이지에서 신청 내역과 일정을 확인해 주세요.';
        retry.hidden = true;
        clearReviewState();
        void report('payment_return', id, 'ok');
      } else {
        text.textContent = '결제 결과를 아직 확인하지 못했어요. 다시 결제하지 마세요. 잠시 후 다시 확인하거나 결제한 계정의 신청 내역을 확인해 주세요. 비회원이거나 내역이 보이지 않으면 카카오톡으로 문의해 주세요.';
        retry.disabled = false;
        void report('payment_return', id, 'open');
      }
    }
    retry.addEventListener('click', check);
    done();
    reviewBox.querySelector('h1').focus();
    void check();
  }
  if (came) {
    // URL과 방문 기록을 한 번에 교체한다. 검증 중 새로고침 시 같은 주문을 이어서 확인한다.
    for (const key of ['payresult','paymentId','code','message','pgCode','pgMessage','transactionType','txId']) params.delete(key);
    const state = {...history.state};
    if (returning) state.moncPaymentCheck = {id:paymentId};
    else delete state.moncPaymentCheck;
    history.replaceState(state, '', location.pathname + (params.size ? '?' + params : '') + location.hash);
  }
  if (returning) {
    lock();
    timer = setTimeout(() => review(), 30000);
  }
  return { returning, resumed:!!saved, failure, paymentId, review, report, confirm, done };
})();
