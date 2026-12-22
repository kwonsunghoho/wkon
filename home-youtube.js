import { readVideos, watchUrl, posterUrl } from './home-youtube-data.js?v=20261223-sync';

const section = document.getElementById('homeYoutube');
if (section) mount(section);

function mount(root) {
  root.innerHTML = `
    <div class="shell mhv-layout">
      <header class="mhv-lead">
        <h2 id="youtubeTitle">몬크 유튜브</h2>
        <a href="https://www.youtube.com/@monc_lab" target="_blank" rel="noopener">채널 보기 <i class="arrow" aria-hidden="true"></i></a>
      </header>
      <div class="mhv-feature">
        <div class="mhv-track" role="region" aria-roledescription="캐러셀" aria-labelledby="youtubeTitle"></div>
        <nav class="mhv-controls" aria-label="영상 이동" hidden>
          <span class="mhv-count" aria-hidden="true"></span>
          <button type="button" class="mhv-arrow mhv-prev" aria-label="이전 영상"><i class="arrow" aria-hidden="true"></i></button>
          <button type="button" class="mhv-arrow" aria-label="다음 영상"><i class="arrow" aria-hidden="true"></i></button>
        </nav>
        <p class="accessible-text mhv-position" role="status" aria-atomic="true"></p>
        <div class="mhv-notice" role="status" hidden><span></span> <button type="button">다시 불러오기</button></div>
      </div>
      <nav class="mhv-queue" aria-label="다른 영상" hidden>
        <p>다른 영상</p>
        <div class="mhv-choices"></div>
      </nav>
    </div>`;

  const track = root.querySelector('.mhv-track');
  const controls = root.querySelector('.mhv-controls');
  const [previous, next] = controls.querySelectorAll('.mhv-arrow');
  const count = controls.querySelector('.mhv-count');
  const position = root.querySelector('.mhv-position');
  const notice = root.querySelector('.mhv-notice');
  const queue = root.querySelector('.mhv-queue');
  const choices = queue.querySelector('.mhv-choices');
  const player = document.createElement('div');
  player.className = 'mhv-player';
  player.innerHTML = `<div class="mhv-screen"></div>
    <div class="mhv-player-bar"><a class="mhv-original" target="_blank" rel="noopener">유튜브에서 보기 <span aria-hidden="true">↗</span></a>
      <button type="button" class="mhv-close" aria-label="플레이어 닫기">재생 닫기</button></div>`;
  const screen = player.querySelector('.mhv-screen');
  const close = player.querySelector('.mhv-close');
  let active = -1;
  let rendered, request = 0, scheduled = 0;
  let openAtVideos = location.hash === '#' + root.id;
  let drag, skipMouseClick = false;
  const lastIndex = () => Math.max(0, track.childElementCount - 1);

  function stopPlayer(restoreFocus = false) {
    const slide = player.parentElement;
    if (!slide) return;
    screen.replaceChildren();
    player.remove();
    slide.classList.remove('is-playing');
    if (restoreFocus) slide.querySelector('.mhv-card').focus({preventScroll: true});
  }

  function setActive(index) {
    if (index === active) return;
    const slides = [...track.children];
    const slide = slides[index];
    const focused = document.activeElement?.closest('.mhv-slide');
    const moveFocus = focused && track.contains(focused) && focused !== slide;
    if (player.parentElement && player.parentElement !== slide) stopPlayer();
    active = index;
    slides.forEach(item => { item.inert = item !== slide; });
    [...choices.children].forEach((choice, i) => { choice.hidden = i === index; });
    previous.disabled = index <= 0;
    next.disabled = index >= lastIndex();
    controls.hidden = lastIndex() === 0;
    count.textContent = (index + 1) + ' / ' + track.children.length;
    position.textContent = slide ? slide.getAttribute('aria-label') + ' · ' + slide.querySelector('.mhv-caption').textContent : '';
    if (moveFocus && slide) slide.querySelector('.mhv-card').focus({preventScroll: true});
  }

  function sync() {
    if (!track.children.length || !track.clientWidth) return;
    const step = track.children[1]?.offsetLeft || track.clientWidth;
    const index = Math.round(track.scrollLeft / step);
    setActive(Math.max(0, Math.min(index, lastIndex())));
  }

  function goTo(index, focusSlide = false) {
    const slide = track.children[Math.max(0, Math.min(index, lastIndex()))];
    if (!slide) return;
    if (player.parentElement && player.parentElement !== slide) stopPlayer();
    const animate = !focusSlide && !matchMedia('(prefers-reduced-motion: reduce)').matches;
    track.scrollTo({left: slide.offsetLeft, behavior: animate ? 'smooth' : 'instant'});
    if (!animate) sync();
    if (focusSlide) (player.parentElement === slide ? close : slide.querySelector('.mhv-card')).focus({preventScroll: true});
  }

  previous.addEventListener('click', () => goTo(active - 1));
  next.addEventListener('click', () => goTo(active + 1));
  choices.addEventListener('click', event => {
    const choice = event.target.closest('.mhv-choice');
    if (choice) goTo(Number(choice.value), true);
  });
  // 터치는 브라우저 스크롤에 맡기고, 마우스로 잡아 넘길 때만 직접 이동한다.
  track.addEventListener('pointerdown', event => {
    skipMouseClick = false;
    if (event.pointerType !== 'mouse' || event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    if (!lastIndex() || !event.target.closest('.mhv-card')) return;
    drag = {id: event.pointerId, x: event.clientX, y: event.clientY, left: track.scrollLeft, index: active, moved: false};
  });
  track.addEventListener('dragstart', event => { if (drag) event.preventDefault(); });
  track.addEventListener('pointermove', event => {
    if (!drag || drag.id !== event.pointerId) return;
    const dx = event.clientX - drag.x;
    if (!drag.moved) {
      if (Math.abs(dx) < 6) return;
      if (Math.abs(dx) < Math.abs(event.clientY - drag.y)) { drag = null; return; }
      drag.moved = true;
      track.classList.add('is-dragging');
      track.setPointerCapture(event.pointerId);
    }
    event.preventDefault();
    track.scrollLeft = drag.left - dx;
  });
  function finishDrag(event) {
    if (!drag || drag.id !== event.pointerId) return;
    const gesture = drag;
    drag = null;
    if (!gesture.moved) return;
    skipMouseClick = true;
    const dx = gesture.x - event.clientX;
    const step = event.type === 'pointerup' && Math.abs(dx) >= Math.min(48, track.clientWidth * .15) ? Math.sign(dx) : 0;
    track.classList.remove('is-dragging');
    goTo(Math.max(0, Math.min(gesture.index + step, track.children.length - 1)));
  }
  track.addEventListener('pointerup', finishDrag);
  track.addEventListener('pointercancel', finishDrag);
  track.addEventListener('lostpointercapture', finishDrag);
  track.addEventListener('pointerleave', () => { if (!drag?.moved) drag = null; });
  track.addEventListener('scroll', sync, {passive: true});
  if ('ResizeObserver' in window) new ResizeObserver(sync).observe(track);
  else window.addEventListener('resize', sync);
  root.addEventListener('keydown', event => {
    if (event.altKey || event.metaKey || event.ctrlKey) return;
    if (event.key === 'Escape' && player.isConnected) {
      event.preventDefault();
      stopPlayer(true);
    }
    if (!['ArrowRight', 'ArrowLeft'].includes(event.key) || !track.children.length) return;
    if (!lastIndex()) return;
    event.preventDefault();
    goTo(active + (event.key === 'ArrowRight' ? 1 : -1), track.contains(event.target));
  });

  close.addEventListener('click', () => stopPlayer(true));
  window.addEventListener('pagehide', () => stopPlayer());
  track.addEventListener('click', event => {
    if (skipMouseClick && event.detail) { event.preventDefault(); return; }
    const card = event.target.closest('a.mhv-card');
    if (!card || event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    stopPlayer();
    const slide = card.parentElement;
    const frame = document.createElement('iframe');
    frame.title = card.querySelector('.mhv-caption').textContent;
    frame.referrerPolicy = 'strict-origin-when-cross-origin';
    frame.allow = 'autoplay; encrypted-media; picture-in-picture; fullscreen';
    frame.allowFullscreen = true;
    frame.src = 'https://www.youtube-nocookie.com/embed/' + card.dataset.video + '?autoplay=1&playsinline=1&rel=0';
    player.querySelector('.mhv-original').href = card.href;
    slide.classList.add('is-playing');
    slide.append(player);
    screen.replaceChildren(frame);
    close.focus({preventScroll: true});
  });

  function makeSlide(video, index, videos) {
    const slide = document.createElement('div');
    slide.className = 'mhv-slide';
    slide.setAttribute('role', 'group');
    slide.setAttribute('aria-roledescription', '슬라이드');
    slide.setAttribute('aria-label', (index + 1) + ' / ' + videos.length);
    const card = document.createElement('a');
    card.className = 'mhv-card';
    card.href = watchUrl(video.id);
    card.target = '_blank';
    card.rel = 'noopener';
    card.dataset.video = video.id;
    card.setAttribute('aria-label', video.title + ' 재생');
    const poster = document.createElement('span');
    poster.className = 'mhv-poster';
    const image = document.createElement('img');
    const standard = posterUrl(video.id), large = posterUrl(video.id, true);
    image.alt = '';
    image.width = 480;
    image.height = 270;
    image.loading = 'lazy';
    image.decoding = 'async';
    if (large !== standard) {
      image.sizes = '(max-width: 679px) calc(100vw - 40px), (max-width: 1180px) 55vw, 640px';
      image.srcset = standard + ' 480w, ' + large + ' 1280w';
    }
    function fallback() {
      if (image.hasAttribute('srcset') && image.currentSrc !== standard) {
        image.removeAttribute('srcset');
        image.src = standard;
      } else image.hidden = true;
    }
    image.addEventListener('error', fallback);
    image.addEventListener('load', () => { if (image.naturalWidth <= 120) fallback(); });
    image.src = standard;
    const play = document.createElement('span');
    play.className = 'mhv-play';
    play.setAttribute('aria-hidden', 'true');
    const title = document.createElement('span');
    title.className = 'mhv-caption';
    title.textContent = video.title;
    poster.append(image);
    const caption = document.createElement('span');
    caption.className = 'mhv-title-row';
    caption.append(play, title);
    card.append(poster, caption);
    slide.append(card);
    return slide;
  }

  function makeChoice(video, index) {
    const choice = document.createElement('button');
    choice.className = 'mhv-choice';
    choice.type = 'button';
    choice.value = String(index);
    const title = document.createElement('span');
    title.textContent = video.title;
    const arrow = document.createElement('i');
    arrow.className = 'arrow';
    arrow.setAttribute('aria-hidden', 'true');
    const photo = new Image(160, 90);
    photo.alt = '';
    photo.loading = 'lazy';
    photo.decoding = 'async';
    photo.addEventListener('error', () => { photo.hidden = true; });
    photo.src = posterUrl(video.id);
    choice.append(photo, title, arrow);
    return choice;
  }

  async function refresh() {
    const id = ++request;
    try {
      const {videos} = await readVideos();
      if (id !== request || player.isConnected || drag) return;
      notice.hidden = true;
      root.hidden = !videos.length;
      const newContent = JSON.stringify(videos);
      if (newContent !== rendered) {
        stopPlayer();
        track.replaceChildren(...videos.map(makeSlide));
        choices.replaceChildren(...videos.map(makeChoice));
        queue.hidden = videos.length < 2;
        controls.hidden = true;
        active = -1;
        if (videos.length) {
          track.scrollTo({left: 0, behavior: 'instant'});
          setActive(0);
        } else position.textContent = '';
        rendered = newContent;
      }
    } catch {
      if (id !== request) return;
      root.hidden = false;
      notice.querySelector('span').textContent = rendered ? '영상 목록을 갱신하지 못했습니다.' : '영상 목록을 불러오지 못했습니다.';
      notice.hidden = false;
    }
    if (openAtVideos && !root.hidden && location.hash === '#' + root.id && window.scrollY <= 2) {
      root.scrollIntoView({block: 'start', behavior: 'instant'});
    }
    openAtVideos = false;
  }
  function scheduleRefresh() {
    clearTimeout(scheduled);
    scheduled = setTimeout(refresh, 40);
  }
  notice.querySelector('button').addEventListener('click', refresh);
  window.addEventListener('pageshow', event => { if (event.persisted) scheduleRefresh(); });
  document.addEventListener('visibilitychange', () => { if (!document.hidden) scheduleRefresh(); });
  // 재생 중에는 현재 영상을 유지한다. 백그라운드에서는 복귀 시에만 확인한다.
  setInterval(() => {
    if (!document.hidden && !player.isConnected && !drag) scheduleRefresh();
  }, 120_000);
  refresh();
}
