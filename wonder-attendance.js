import { when } from './wonder-common.js?v=20261204-video-storage';

export async function attendance(act, ticket, sid) {
  const abort = new AbortController();
  const timeout = setTimeout(() => abort.abort(), 12000);
  try {
    const {data, error} = await MONC.sb.rpc('wonder_attendance_qr', {act, ticket, sid}).abortSignal(abort.signal);
    if (error || !data) throw Error(/^[가-힣]/.test(error?.message) ? error.message : '출석을 확인하지 못했습니다. 네트워크를 확인하고 다시 시도해 주세요.');
    return data;
  } finally { clearTimeout(timeout); }
}

// QR에 학생 정보나 계정은 담지 않는다. 화면 공유 중에는 이름 대신 인원만 표시한다.
export function mountQR(host, session, refresh, dirty, warn) {
  const start = Date.parse(session.starts_at), end = start + 7200000;
  if (session.cancelled || Date.now() >= end) return;
  host.innerHTML = '<div class="wq-strip"><div><strong>학생 QR 출석</strong><p></p></div><button type="button" data-open-qr>QR 열기</button></div>' +
    '<dialog class="wq-board" aria-labelledby="wq-name"><div><span class="wq-label">원더몬크 · 출석 체크</span>' +
    '<h2 id="wq-name"></h2><p data-time></p><canvas aria-label="수업 출석 QR 코드"></canvas>' +
    '<p class="wq-note">휴대폰 카메라로 찍고 출석하기를 눌러 주세요.</p>' +
    '<div class="wq-stats"><strong data-present></strong><span data-clock></span></div>' +
    '<p data-alert role="status"></p><button type="button" data-stop>QR 종료하고 명단 보기</button></div></dialog>';
  const find = s => host.querySelector(s);
  const open = find('[data-open-qr]'), note = find('.wq-strip p'), modal = find('dialog');
  const stop = find('[data-stop]'), message = find('[data-alert]'), canvas = find('canvas');
  let ticket, timer, poll, wake, until, stopping=false;
  function availability() {
    if (!host.isConnected) return;
    const now=Date.now();
    open.disabled=now<start || now>=end;
    note.textContent=now<start?'수업이 시작되면 열 수 있어요.':now>=end?'QR 출석이 종료됐어요.':'같은 반이 QR 하나로 출석해요. 최대 10분간 유효해요.';
    if (now<end) wake=setTimeout(availability, Math.min(2147483647,Math.max(100,(now<start?start:end)-now+30)));
  }
  availability();
  const observer=new MutationObserver(()=>{
    if (host.isConnected) return;
    observer.disconnect();
    clearTimeout(wake); clearTimeout(poll); clearInterval(timer);
  });
  observer.observe(document.body,{childList:true,subtree:true});
  function update(data) {
    find('[data-present]').textContent='출석 '+data.present+'명';
    until=Date.now()+Date.parse(data.expires)-Date.parse(data.now);
  }
  function tick() {
    const seconds=Math.ceil((until-Date.now())/1000);
    if (seconds<=0) {
      clearInterval(timer); clearTimeout(poll);
      canvas.hidden=true; find('.wq-note').hidden=true;
      find('[data-clock]').textContent='출석 종료';
      stop.textContent='명단 보기';
      return;
    }
    find('[data-clock]').textContent='남은 시간 '+Math.floor(seconds/60)+':'+String(seconds%60).padStart(2,'0');
  }
  async function check(code) {
    if (!modal.open || stopping || code!==ticket || canvas.hidden) return;
    try {
      const data=await attendance('status',code,session.id);
      if (code!==ticket || stopping || !modal.open) return;
      update(data); message.textContent='';
    } catch (error) {
      if (code!==ticket || stopping || !modal.open) return;
      message.textContent=error.message;
      if (!error.message.includes('네트워크')) until=0;
    }
    tick();
    if (!canvas.hidden) poll=setTimeout(()=>check(code),3000);
  }
  open.onclick=async()=>{
    if (dirty()) { note.textContent='먼저 수동으로 체크한 출석을 저장해 주세요.'; return; }
    clearTimeout(wake);
    open.disabled=true;
    try {
      const {matrix}=await import('./vendor/wonder-qr.mjs');
      const data=await attendance('open',null,session.id);
      if (!host.isConnected || dirty()) { note.textContent='수동 출석을 저장한 뒤 다시 열어 주세요.'; return; }
      ticket=data.code;
      const url=new URL('wonder-check.html',location.href);
      url.hash=ticket;
      const qr=matrix(url.href), scale=12;
      canvas.width=canvas.height=(qr.size+8)*scale;
      const ctx=canvas.getContext('2d');
      ctx.fillStyle='#fff'; ctx.fillRect(0,0,canvas.width,canvas.height);
      ctx.fillStyle='#091e39';
      qr.data.forEach((bit,i)=>{ if(bit) ctx.fillRect((i%qr.size+4)*scale,(Math.floor(i/qr.size)+4)*scale,scale,scale); });
      find('h2').textContent=data.group+' · '+data.title;
      find('[data-time]').textContent=when(data.start);
      canvas.hidden=false; find('.wq-note').hidden=false;
      stop.textContent='QR 종료하고 명단 보기'; message.textContent='';
      modal.showModal();
      update(data); tick();
      timer=setInterval(tick,500); poll=setTimeout(()=>check(data.code),3000);
    } catch {
      note.textContent='QR을 열지 못했습니다. 아래 명단에서 직접 체크해 주세요.';
      open.disabled=false;
    }
  };
  modal.oncancel=e=>{e.preventDefault();stop.click();};
  stop.onclick=async()=>{
    stopping=true; stop.disabled=true;
    clearTimeout(poll); clearInterval(timer);
    let warning='';
    try {
      if (!canvas.hidden) await attendance('close',ticket,session.id);
    } catch {
      warning='QR 종료를 확인하지 못했습니다. 만료 전까지 QR 출석이 추가될 수 있으니 저장 후 명단을 확인해 주세요.';
    }
    ticket=null;
    modal.close();
    try {
      await refresh(session.id);
    } catch {
      warning+=' 최신 명단을 받지 못했습니다. 연결을 확인한 뒤 출석 기록을 저장해 주세요.';
    } finally {
      stopping=false;
      stop.disabled=false;
      if (host.isConnected) availability();
      if (warning) warn(warning.trim());
    }
  };
}
