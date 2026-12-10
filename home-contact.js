/* 하단 예약 링크는 상담 안내 페이지의 예약 주소를 사용한다. */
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
})();
