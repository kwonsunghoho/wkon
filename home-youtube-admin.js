import { readVideos, watchUrl, posterUrl } from './home-youtube-data.js?v=20261223-sync';

const format = new Intl.DateTimeFormat('ko-KR', {
  timeZone: 'Asia/Seoul', month: 'long', day: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23'
});

export async function initVideoEditor(host) {
  if (!host || host.dataset.ready) return;
  host.dataset.ready = 'true';
  host.classList.add('video-editor');
  host.innerHTML = `
    <p class="ve-help">몬크 채널을 2분마다 확인해 최신 일반 영상 4편을 홈에 표시합니다. 쇼츠는 제외합니다.</p>
    <ol class="ve-list"></ol>
    <div class="ve-foot">
      <p class="ve-status" role="status">영상 목록을 불러오는 중입니다.</p>
      <button type="button">목록 새로고침</button>
    </div>`;
  const list = host.querySelector('ol'), button = host.querySelector('button'), status = host.querySelector('.ve-status');
  function row({id, title}, index) {
    const li = document.createElement('li');
    li.innerHTML = `<a target="_blank" rel="noopener"><span class="ve-rank" aria-hidden="true"></span>
      <span class="ve-thumb"><img alt=""></span><span class="ve-name"></span><span aria-hidden="true">↗</span></a>`;
    const link = li.querySelector('a');
    link.href = watchUrl(id);
    link.setAttribute('aria-label', title + ' · 유튜브에서 새 창으로 열기');
    li.querySelector('.ve-rank').textContent = String(index + 1);
    li.querySelector('.ve-name').textContent = title;
    const img = li.querySelector('img');
    img.onerror = () => { img.hidden = true; };
    img.src = posterUrl(id);
    return li;
  }
  let current = '';
  async function load() {
    if (button.disabled) return;
    button.disabled = true;
    try {
      const {videos, checkedAt} = await readVideos();
      if (current !== JSON.stringify(videos)) {
        list.replaceChildren(...videos.map(row));
        current = JSON.stringify(videos);
      }
      const last = new Date(checkedAt);
      const late = Date.now() - last.getTime() > 6 * 60_000;
      status.classList.toggle('ve-error', late);
      status.textContent = (late ? '갱신 지연 · 마지막 확인 ' : '마지막 확인 ') + format.format(last);
    } catch {
      status.classList.add('ve-error');
      status.textContent = '목록을 읽지 못했습니다. 다시 시도해 주세요.';
    } finally {
      button.disabled = false;
    }
  }
  button.addEventListener('click', load);
  const timer = setInterval(() => {
    if (!host.isConnected) clearInterval(timer);
    else if (!document.hidden && host.getClientRects().length) load();
  }, 120_000);
  await load();
}
