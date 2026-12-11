/* 홈 헤더의 인앱 안내·유튜브 바로가기와 홈 링크 계측. */
(function () {
  'use strict';

  function placeInAppBanner() {
    const header = document.getElementById('navbar');
    const banner = document.querySelector('.iab');
    const spacer = document.querySelector('.iab-space');
    if (!header || !banner || !spacer) return;
    header.after(spacer);
    const root = document.documentElement;
    function resize() {
      root.style.setProperty('--home-inapp-space', Math.ceil(banner.getBoundingClientRect().height) + 'px');
      root.style.setProperty('--home-visible-header-height', Math.ceil(header.getBoundingClientRect().height) + 'px');
    }
    if ('ResizeObserver' in window) {
      const observer = new ResizeObserver(resize);
      observer.observe(header);
      observer.observe(banner);
    }
    resize();
  }

  function syncYoutubeLinks() {
    const section = document.getElementById('homeYoutube');
    const links = document.querySelectorAll('[data-home-youtube]');
    if (!section || !links.length) return;
    const channel = links[0].getAttribute('href');
    function update() {
      for (const link of links) {
        link.setAttribute('href', section.hidden ? channel : '#homeYoutube');
        link.toggleAttribute('target', section.hidden);
        if (section.hidden) link.target = '_blank';
      }
    }
    new MutationObserver(update).observe(section, {attributes:true, attributeFilter:['hidden']});
    update();
  }

  function init() {
    placeInAppBanner();
    syncYoutubeLinks();
    document.addEventListener('click', event => {
      if (typeof window.moncBeacon !== 'function') return;
      const link = event.target.closest('a[data-home-action]');
      if (link) window.moncBeacon(link.dataset.homeAction, {destination: link.getAttribute('href'), placement: link.dataset.homePlacement || ''});
    });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init, {once: true});
  else init();
})();
