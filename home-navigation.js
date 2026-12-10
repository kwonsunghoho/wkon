/* 홈 섹션 메뉴와 바로가기 계측. */
(function () {
  'use strict';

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
      if (visible.length && Math.ceil(window.scrollY + window.innerHeight) >= document.documentElement.scrollHeight - 1) {
        const target = visible.find(entry => entry.link.hash === location.hash && entry.section.getBoundingClientRect().top >= inset - 12);
        next = (target || visible.at(-1)).link;
      }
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
      observer.observe(document.getElementById('main'));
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
    document.addEventListener('click', event => {
      if (typeof window.moncBeacon !== 'function') return;
      const link = event.target.closest('a[data-home-action]');
      if (link) window.moncBeacon(link.dataset.homeAction, {destination: link.getAttribute('href'), placement: link.dataset.homePlacement || ''});
    });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init, {once: true});
  else init();
})();
