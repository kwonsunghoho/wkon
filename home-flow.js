// 아래쪽 사진은 스크롤이나 바로가기로 해당 구역에 접근할 때 한 번만 준비한다.
window.moncHomeNear = function (element, prepare, margin = 480) {
  if (!('IntersectionObserver' in window)) return prepare();
  const observer = new IntersectionObserver(entries => {
    if (!entries.some(entry => entry.isIntersecting)) return;
    observer.disconnect();
    prepare();
  }, {rootMargin:margin + 'px 0px'});
  observer.observe(element);
};

const courseLinks = document.getElementById('quick-links');
if (courseLinks) window.moncHomeNear(courseLinks, () => courseLinks.classList.add('photos-ready'), 320);

// 같은 폭의 항목을 한 묶음만큼 이동한다. 양옆의 여분 항목이 반복 지점을 가린다.
window.moncHomeFlow = function (section, track) {
  const viewport = track.parentElement;
  const controls = section.querySelector('.flow-controls');
  const play = controls.querySelector('[data-play]');
  const items = Array.from(track.children);
  const count = items.length;
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const mod = (n, by) => ((n % by) + by) % by;
  items.forEach((item, i) => { item.dataset.flowItem = i; });
  if (count < 2) {
    track.classList.add('is-single');
    return { center() {}, hold() {} };
  }
  let cycle, duration, pitch, offset, speed, stepFrame = 0;
  let paused = reduced.matches, hover = false, focused = false, held = false;
  let visible = !('IntersectionObserver' in window), drag, moved = false;
  let previousWidth = 0;
  const phase = () => cycle ? mod((cycle.currentTime || 0) / duration, 1) * count : 0;
  function seek(item) { if (cycle) cycle.currentTime = mod(item, count) / count * duration; }
  function sync() {
    if (!cycle) return;
    const stop = paused || !visible || document.hidden || hover || focused || held || drag || stepFrame;
    if (stop && cycle.playState !== 'paused') cycle.pause();
    if (!stop && cycle.playState !== 'running') cycle.play();
    play.setAttribute('aria-label', section.querySelector('h2').textContent + (paused ? ' 자동 이동 재생' : ' 자동 이동 일시정지'));
    play.classList.toggle('stopped', paused);
  }
  function copy(i) {
    const clone = items[mod(i, count)].cloneNode(true);
    clone.tabIndex = -1;
    clone.setAttribute('aria-hidden', 'true');
    return clone;
  }
  function measure() {
    const width = viewport.clientWidth;
    if (!width || width === previousWidth) return;
    const position = phase();
    const style = getComputedStyle(track);
    const first = items[0].getBoundingClientRect();
    const cardWidth = first.width;
    pitch = items[1].getBoundingClientRect().left - first.left;
    if (!(pitch > 0)) return;
    previousWidth = width;
    speed = parseFloat(style.getPropertyValue('--flow-speed')) || 38;
    const sides = Math.ceil(width / (2 * pitch)) + 1;
    const left = Array.from({length:sides}, (_, i) => copy(i - sides));
    const right = Array.from({length:sides + 1}, (_, i) => copy(i));
    const originalFocus = items.includes(document.activeElement) ? document.activeElement : null;
    track.replaceChildren(...left, ...items, ...right);
    // 화면 폭에 따라 첫 항목의 중심과 양쪽에 보이는 이웃의 너비를 맞춘다.
    offset = (width - cardWidth) / 2 - sides * pitch;
    const span = pitch * count;
    duration = span / speed * 1000;
    cycle?.cancel();
    cycle = track.animate([
      {transform:'translate3d(' + offset + 'px,0,0)'},
      {transform:'translate3d(' + (offset - span) + 'px,0,0)'}
    ], {duration, easing:'linear', iterations:Infinity});
    cycle.pause();
    seek(position);
    originalFocus?.focus({preventScroll:true});
    sync();
  }
  controls.hidden = false;
  measure();
  if ('ResizeObserver' in window) {
    // 첫 레이아웃이 끝난 뒤 관찰해야 WebKit에서 높이가 0인 중간 상태를 읽지 않는다.
    requestAnimationFrame(() => requestAnimationFrame(() => new ResizeObserver(measure).observe(viewport)));
  } else addEventListener('resize', measure);
  if ('IntersectionObserver' in window) {
    new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
      sync();
    }).observe(viewport);
  }
  document.addEventListener('visibilitychange', sync);
  reduced.addEventListener('change', e => {
    if (e.matches) { paused = true; center(Math.round(phase())); }
  });
  // 수동 전환과 드래그만 위치를 직접 지정한다. 평소에는 브라우저가 일정한 속도로 합성한다.
  function cancelStep() {
    cancelAnimationFrame(stepFrame);
    stepFrame = 0;
  }
  function center(index) {
    cancelStep();
    seek(index);
    sync();
  }
  function glide(target, ms = 490) {
    cancelStep();
    if (reduced.matches) { center(target); return; }
    const from = phase(), distance = target - from;
    const start = performance.now();
    function tick(now) {
      const t = Math.max(0, Math.min((now - start) / ms, 1));
      seek(from + distance * (1 - (1 - t) ** 3));
      if (t < 1) stepFrame = requestAnimationFrame(tick);
      else { stepFrame = 0; sync(); }
    }
    stepFrame = requestAnimationFrame(tick);
    sync();
  }
  function step(direction) {
    paused = true;
    glide(Math.round(phase()) + direction);
  }
  controls.querySelector('[data-back]').onclick = () => step(-1);
  controls.querySelector('[data-forward]').onclick = () => step(1);
  play.onclick = () => {
    paused = !paused;
    if (!paused) { focused = false; hover = false; cancelStep(); }
    sync();
  };
  section.addEventListener('keydown', e => {
    if (e.target.closest('dialog') || !['ArrowLeft','ArrowRight'].includes(e.key)) return;
    e.preventDefault();
    const direction = e.key === 'ArrowLeft' ? -1 : 1;
    if (items.includes(e.target)) {
      items[mod(items.indexOf(e.target) + direction, count)].focus({preventScroll:true});
    } else step(direction);
  });
  viewport.addEventListener('focusin', e => {
    if (!items.includes(e.target) || !e.target.matches(':focus-visible') || drag) return;
    focused = true;
    center(items.indexOf(e.target));
  });
  viewport.addEventListener('focusout', () => { focused = false; sync(); });
  // 세로로 스크롤하는 동안 가만히 있는 커서가 자동 재생을 막지 않도록 한다.
  viewport.addEventListener('pointerleave', () => { hover = false; sync(); });
  viewport.addEventListener('dragstart', e => e.preventDefault());
  viewport.addEventListener('pointerdown', e => {
    if (!e.isPrimary || e.button !== 0) return;
    cancelStep();
    moved = false;
    drag = {x:e.clientX,y:e.clientY,id:e.pointerId,from:phase(),last:e.clientX,at:e.timeStamp,velocity:0};
    sync();
  });
  viewport.addEventListener('pointermove', e => {
    if (e.pointerType === 'mouse' && !hover) { hover = true; sync(); }
    if (drag?.id !== e.pointerId) return;
    const dx = e.clientX - drag.x;
    if (!moved && (Math.abs(dx) < 6 || Math.abs(dx) < Math.abs(e.clientY - drag.y))) return;
    if (!moved) viewport.setPointerCapture(e.pointerId);
    moved = true;
    const elapsed = e.timeStamp - drag.at;
    if (elapsed > 0) drag.velocity = (drag.last - e.clientX) / elapsed;
    drag.last = e.clientX;
    drag.at = e.timeStamp;
    seek(drag.from - dx / pitch);
  });
  function release(e) {
    if (e.pointerId !== drag?.id) return;
    const v = e.timeStamp - drag.at > 90 ? 0 : Math.max(-2, Math.min(2, drag.velocity));
    drag = null;
    if (e.type === 'pointerup' && moved) glide(phase() + v * 130 / pitch, 380);
    else sync();
  }
  window.addEventListener('pointerup', release);
  window.addEventListener('pointercancel', release);
  viewport.addEventListener('click', e => {
    if (moved && e.detail) { e.preventDefault(); e.stopImmediatePropagation(); }
    moved = false;
  }, true);
  return {
    center(index) { paused = true; center(index); },
    hold(value) { held = value; sync(); }
  };
};
