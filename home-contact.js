/* 본문 상담 바로가기와 하단 안내가 같은 두 채널을 사용한다. */
(function () {
  'use strict';
  // 네이버 예약 주소는 기존 상담 페이지 한 곳에서 관리한다.
  // 읽기에 실패하면 상담 안내 페이지로 이동하는 기본 링크를 유지한다.
  var bookingLinks = document.querySelectorAll('[data-consult-booking]');
  if (bookingLinks.length) {
    var controller = new AbortController();
    var timeout = setTimeout(function () { controller.abort(); }, 5000);
    fetch(bookingLinks[0].href, { credentials: 'omit', signal: controller.signal })
      .then(function (response) { if (!response.ok) throw new Error('상담 안내 조회 실패'); return response.text(); })
      .then(function (html) {
        var source = new DOMParser().parseFromString(html, 'text/html').getElementById('csBookBtn');
        if (!source) return;
        var url = new URL(source.getAttribute('href'), document.baseURI);
        if (url.protocol === 'https:' && url.hostname === 'm.booking.naver.com') {
          bookingLinks.forEach(function (link) { link.href = url.href; });
        }
      })
      .catch(function () {})
      .finally(function () { clearTimeout(timeout); });
  }
  var button = document.querySelector('.home-contact-float');
  var contentSections = Array.from(document.querySelectorAll('#heroIntro, #wonderOpenEntry, #researchFeatures, #doors, #homeYoutube'));
  var ending = document.getElementById('homeContact');
  if (!button || !ending) return;
  var scheduled = false;
  function update() {
    scheduled = false;
    var visibleTop = (parseFloat(getComputedStyle(document.documentElement).scrollPaddingTop) || 0) + 1;
    button.hidden = ending.getBoundingClientRect().top < window.innerHeight ||
      contentSections.some(function (section) {
        if (section.hidden) return false;
        var box = section.getBoundingClientRect();
        return box.bottom > visibleTop && box.top < window.innerHeight;
      });
  }
  function schedule() {
    if (scheduled) return;
    scheduled = true;
    window.requestAnimationFrame(update);
  }
  window.addEventListener('scroll', schedule, { passive: true });
  window.addEventListener('resize', schedule);
  window.addEventListener('pageshow', schedule);
  if ('ResizeObserver' in window) new ResizeObserver(schedule).observe(document.body);
  update();
})();
