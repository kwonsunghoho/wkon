(() => {
  'use strict';

  const section = document.querySelector('#homeTeam');
  if (!section) return;
  const carousel = section.querySelector('.faculty-carousel');
  const viewport = carousel.querySelector('.faculty-viewport');
  const track = carousel.querySelector('.faculty-profiles');
  const profiles = (window.MONC_RESEARCHERS || []).map(person => {
    const profile = document.createElement('figure');
    const photo = document.createElement('div');
    const image = document.createElement('img');
    photo.className = 'faculty-photo';
    image.src = person.photo;
    image.alt = '';
    image.loading = 'lazy';
    image.decoding = 'async';
    if (person.photoPos) image.style.objectPosition = person.photoPos;
    image.addEventListener('error', () => { image.removeAttribute('src'); }, {once: true});
    photo.append(image);
    const caption = document.createElement('figcaption');
    const name = document.createElement('h3');
    const role = document.createElement('small');
    const specialty = document.createElement('p');
    name.textContent = person.name;
    role.textContent = person.role;
    specialty.textContent = person.homeSpecialty || person.position;
    caption.append(name, role, specialty);
    profile.append(photo, caption);
    track.append(profile);
    return profile;
  });
  if (!profiles.length) section.hidden = true;
  if (profiles.length < 3) return;

  const controls = carousel.querySelector('.faculty-controls');
  const toggle = controls.querySelector('.faculty-play');
  const toggleLabel = toggle.querySelector('.faculty-play-label');
  const count = controls.querySelector('.faculty-count');
  const announcement = carousel.querySelector('.faculty-announcement');
  const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
  let autoplay = !motion.matches;
  let inView = false;
  let hovered = false;
  let focused = false;
  let pointer = null;
  let timer;
  let animation;

  // 첫 카드 왼쪽에도 프로필 한 장을 두어 양쪽 경계에서 같은 동작으로 이어진다.
  track.prepend(track.lastElementChild);
  carousel.classList.add('is-ready');
  controls.hidden = false;

  function schedule() {
    window.clearTimeout(timer);
    if (!autoplay || !inView || hovered || focused || pointer || document.hidden) return;
    timer = window.setTimeout(() => move(1, false), 5000);
  }

  function updateProfiles(announce) {
    const visibleCount = Number(getComputedStyle(track).getPropertyValue('--visible-profiles'));
    const visibleProfiles = Array.from(track.children).slice(1, visibleCount + 1);
    profiles.forEach(profile => {
      profile.setAttribute('aria-hidden', String(!visibleProfiles.includes(profile)));
    });
    count.textContent = (profiles.indexOf(visibleProfiles[0]) + 1) + ' / ' + profiles.length;
    if (announce) {
      announcement.textContent = visibleProfiles.map(profile => profile.querySelector('h3').textContent).join(', ');
    }
  }

  function move(direction, announce) {
    animation?.cancel();
    const step = track.children[1].getBoundingClientRect().left - track.children[0].getBoundingClientRect().left;
    if (direction > 0) track.append(track.firstElementChild);
    else track.prepend(track.lastElementChild);
    if (!motion.matches) {
      animation = track.animate([
        { transform: 'translateX(' + (direction > 0 ? 0 : -2 * step) + 'px)' },
        { transform: 'translateX(' + (-step) + 'px)' }
      ], { duration: 380, easing: 'cubic-bezier(.22,.68,.18,1)' });
    }
    updateProfiles(announce);
    schedule();
  }

  function updatePlayback() {
    toggle.classList.toggle('is-paused', !autoplay);
    toggleLabel.textContent = autoplay ? '일시정지' : '재생';
    toggle.setAttribute('aria-label', autoplay ? '연구진 자동 넘김 일시정지' : '연구진 자동 넘김 재생');
    schedule();
  }

  controls.querySelector('.faculty-prev').addEventListener('click', () => move(-1, true));
  controls.querySelector('.faculty-next').addEventListener('click', () => move(1, true));
  toggle.addEventListener('click', () => {
    autoplay = !autoplay;
    if (autoplay) {
      focused = false;
      hovered = false;
    }
    updatePlayback();
  });
  section.addEventListener('focusin', () => { focused = true; schedule(); });
  section.addEventListener('focusout', event => { focused = section.contains(event.relatedTarget); schedule(); });
  section.addEventListener('pointerenter', event => {
    if (event.pointerType === 'mouse') { hovered = true; schedule(); }
  });
  section.addEventListener('pointerleave', () => { hovered = false; schedule(); });

  viewport.addEventListener('pointerdown', event => {
    if (!event.isPrimary || event.button !== 0) return;
    pointer = { id: event.pointerId, x: event.clientX, y: event.clientY };
    viewport.setPointerCapture(event.pointerId);
    schedule();
  });
  viewport.addEventListener('pointerup', event => {
    if (event.pointerId !== pointer?.id) return;
    const dx = event.clientX - pointer.x;
    const dy = event.clientY - pointer.y;
    pointer = null;
    if (Math.abs(dx) >= 36 && Math.abs(dx) > Math.abs(dy) * 1.25) move(dx < 0 ? 1 : -1, true);
    else schedule();
  });
  viewport.addEventListener('lostpointercapture', () => { pointer = null; schedule(); });
  viewport.addEventListener('dragstart', event => event.preventDefault());
  document.addEventListener('visibilitychange', schedule);
  motion.addEventListener('change', event => {
    if (event.matches) {
      animation?.cancel();
      autoplay = false;
      updatePlayback();
    }
  });
  if ('IntersectionObserver' in window) {
    new IntersectionObserver(([entry]) => {
      inView = entry.isIntersecting && entry.intersectionRatio >= .55;
      schedule();
    }, { threshold: [0, .55], rootMargin: '-96px 0px 0px 0px' }).observe(carousel);
  } else autoplay = false;
  window.addEventListener('resize', () => updateProfiles(false));

  updateProfiles(false);
  updatePlayback();
})();
