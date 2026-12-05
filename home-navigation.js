/* 연구진 소개와 홈 바로가기 계측은 공용 데이터와 연결한다. */
(function () {
  'use strict';

  function textElement(tag, className, value) {
    const element = document.createElement(tag);
    element.className = className;
    element.textContent = value || '';
    return element;
  }

  function profile(person) {
    const card = document.createElement('article');
    card.className = 'monc-person';
    card.id = 'home-person-' + person.id;
    card.setAttribute('aria-label', person.name);
    const portrait = document.createElement('div');
    portrait.className = 'monc-portrait';
    if (person.photo) {
      const image = new Image(400, 400);
      image.alt = '';
      image.loading = 'lazy';
      image.decoding = 'async';
      image.style.objectPosition = person.photoPos || 'center 18%';
      image.addEventListener('error', () => { image.hidden = true; });
      image.src = person.photo;
      portrait.append(image);
    }
    const copy = document.createElement('div');
    copy.className = 'profile-copy';
    copy.append(
      textElement('p', 'monc-person-role', person.role),
      textElement('h3', 'monc-person-name', person.name),
      textElement('p', 'monc-person-position', person.position)
    );
    if (person.tags?.length) copy.append(textElement('p', 'monc-person-tags', person.tags.slice(0, 2).join(' · ')));
    if (person.bio) {
      const details = document.createElement('details');
      details.className = 'person-details';
      const bio = document.createElement('p');
      // 연구진 공용 원본의 강조 표시를 유지한다.
      bio.innerHTML = person.bio;
      details.append(textElement('summary', 'person-summary', '이력 더 보기'), bio);
      copy.append(details);
    }
    card.append(portrait, copy);
    return card;
  }

  function researchers() {
    const host = document.getElementById('homeResearchers');
    const names = document.getElementById('homeResearcherNames');
    const people = (window.MONC_RESEARCHERS || []).filter(person => person.name);
    if (!host || !names || !people.length) return;
    const cards = people.map(profile);
    host.append(...cards);
    let active = -1;
    function select(index) {
      const at = Math.max(0, Math.min(cards.length - 1, index));
      host.scrollTo({left: cards[at].offsetLeft - cards[0].offsetLeft, behavior: 'instant'});
      mark(at);
    }
    function mark(index) {
      if (active === index) return;
      active = index;
      cards.forEach((card, i) => {
        if (i !== index && card.contains(document.activeElement)) host.focus({preventScroll: true});
        card.inert = i !== index;
        if (card.inert) card.querySelector('details[open]')?.removeAttribute('open');
        buttons[i].setAttribute('aria-pressed', String(i === index));
      });
    }
    const buttons = people.map((person, i) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.append(person.name, textElement('span', 'faculty-role', person.role));
      button.setAttribute('aria-controls', cards[i].id);
      button.addEventListener('click', () => select(i));
      return button;
    });
    names.append(...buttons);
    function onScroll() {
      if (host.clientWidth) mark(Math.min(cards.length - 1, Math.max(0, Math.round(host.scrollLeft / host.clientWidth))));
    }
    host.addEventListener('scroll', onScroll, {passive: true});
    host.addEventListener('keydown', event => {
      if (!['ArrowLeft', 'ArrowRight'].includes(event.key)) return;
      event.preventDefault();
      select(active + (event.key === 'ArrowRight' ? 1 : -1));
    });
    if ('ResizeObserver' in window) new ResizeObserver(() => select(Math.max(active, 0))).observe(host);
    mark(0);
  }

  function sectionNavigation() {
    const nav = document.getElementById('homeSectionNav');
    const header = document.getElementById('navbar');
    const account = header?.querySelector('.nav-right');
    if (!nav || !account) return;
    account.before(nav);
    const entries = Array.from(nav.querySelectorAll('a[href^="#"]'), link => ({
      link, section: document.getElementById(link.hash.slice(1))
    })).filter(entry => entry.section);
    const banner = document.querySelector('.iab');
    let active = null;
    let frame = 0;
    function update() {
      frame = 0;
      const bannerHeight = banner?.getBoundingClientRect().height || 0;
      const inset = Math.ceil(header.getBoundingClientRect().height + bannerHeight) + 12;
      const visible = entries.filter(entry => !entry.section.hidden);
      const passed = visible.filter(entry => entry.section.getBoundingClientRect().top <= inset);
      let next = null;
      if (passed.length) {
        const lastTop = passed.at(-1).section.getBoundingClientRect().top;
        const sameRow = passed.filter(entry => Math.abs(entry.section.getBoundingClientRect().top - lastTop) < 2);
        next = (sameRow.find(entry => entry.link.hash === location.hash) || sameRow[0]).link;
      }
      if (visible.length && Math.ceil(window.scrollY + window.innerHeight) >= document.documentElement.scrollHeight - 1) next = visible.at(-1).link;
      if (active === next) return;
      active?.removeAttribute('aria-current');
      active = next;
      if (!active) { nav.scrollTo({left: 0, behavior: 'instant'}); return; }
      active.setAttribute('aria-current', 'location');
      const linkBox = active.getBoundingClientRect();
      const navBox = nav.getBoundingClientRect();
      if (linkBox.left < navBox.left || linkBox.right > navBox.right) {
        nav.scrollBy({left: (linkBox.left + linkBox.right - navBox.left - navBox.right) / 2, behavior: 'instant'});
      }
    }
    function schedule() { if (!frame) frame = requestAnimationFrame(update); }
    function resize() {
      const height = Math.ceil(banner?.getBoundingClientRect().height || 0);
      document.documentElement.style.setProperty('--home-inapp-space', height + 'px');
      schedule();
    }
    if ('ResizeObserver' in window) {
      const observer = new ResizeObserver(resize);
      observer.observe(header);
      observer.observe(document.getElementById('platformHome'));
      if (banner) observer.observe(banner);
    }
    window.addEventListener('scroll', schedule, {passive: true});
    window.addEventListener('resize', resize);
    window.addEventListener('hashchange', schedule);
    window.addEventListener('pageshow', resize);
    resize();
  }

  function init() {
    sectionNavigation();
    researchers();
    document.addEventListener('click', event => {
      if (typeof window.moncBeacon !== 'function') return;
      if (event.target.closest('a[data-herocta]')) window.moncBeacon('hero_cta', {});
      const link = event.target.closest('a[data-home-action]');
      if (link) window.moncBeacon(link.dataset.homeAction, {destination: link.getAttribute('href'), placement: link.dataset.homePlacement || ''});
    });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init, {once: true});
  else init();
})();
