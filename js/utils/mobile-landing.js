/**
 * mobile-landing.js — Chuyển hướng lần đầu trên thiết bị di động sang trang Sản phẩm.
 * Vẫn cho phép người dùng bấm mục "Trang chủ" để quay lại xem index.html.
 */
(function () {
  try {
    var isMobile = window.matchMedia && window.matchMedia('(max-width: 767px)').matches;
    if (!isMobile) return;

    if (sessionStorage.getItem('hmp_mobile_landing_done')) return;

    var sameOrigin = Boolean(
      document.referrer &&
      window.location.origin &&
      document.referrer.indexOf(window.location.origin) === 0
    );

    sessionStorage.setItem('hmp_mobile_landing_done', '1');
    if (!sameOrigin) {
      window.location.replace('./pages/product/catalog.html');
    }
  } catch (e) {
    // Bỏ qua nếu trình duyệt chặn sessionStorage
  }
})();
