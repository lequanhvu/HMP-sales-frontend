/**
 * support.js — Điều khiển Trang Hỗ trợ & Chính sách (7 mục)
 */

import { initCommonLayout } from '../components/component-loader.js';

const SUPPORT_TABS = {
  guide: {
    title: 'Hướng dẫn mua hàng',
    subtitle: 'Các bước đặt hàng nhanh chóng và thuận tiện trên website HMP'
  },
  payment: {
    title: 'Chính sách thanh toán',
    subtitle: 'Phương thức thanh toán linh hoạt, an toàn và minh bạch'
  },
  shipping: {
    title: 'Chính sách vận chuyển',
    subtitle: 'Giao hàng nhanh chóng, đúng hẹn và an toàn tới công trình'
  },
  inspection: {
    title: 'Chính sách kiểm hàng',
    subtitle: 'Kiểm tra số lượng, chủng loại và tình trạng hàng trước khi nhận'
  },
  return: {
    title: 'Chính sách đổi trả',
    subtitle: 'Hỗ trợ đổi trả dễ dàng, nhanh chóng khi phát sinh sai sót'
  },
  warranty: {
    title: 'Chính sách bảo hành',
    subtitle: 'Cam kết chất lượng, đồng hành lâu dài cùng mọi công trình'
  },
  privacy: {
    title: 'Chính sách bảo mật',
    subtitle: 'Bảo vệ tuyệt đối thông tin cá nhân và giao dịch của khách hàng'
  }
};

function activateTab(tabKey, updateUrl = true) {
  const validKey = SUPPORT_TABS[tabKey] ? tabKey : 'guide';
  const meta = SUPPORT_TABS[validKey];

  const titleEl = document.getElementById('support-banner-title');
  const subtitleEl = document.getElementById('support-banner-subtitle');
  const breadcrumbEl = document.getElementById('support-breadcrumb-current');

  if (titleEl) titleEl.textContent = meta.title;
  if (subtitleEl) subtitleEl.textContent = meta.subtitle;
  if (breadcrumbEl) breadcrumbEl.textContent = meta.title;
  document.title = `${meta.title} — Hỗ trợ HMP`;

  document.querySelectorAll('.support-nav-btn[data-tab]').forEach(btn => {
    btn.classList.toggle('support-nav-btn--active', btn.dataset.tab === validKey);
  });

  document.querySelectorAll('.support-card[data-panel]').forEach(panel => {
    panel.classList.toggle('hidden', panel.dataset.panel !== validKey);
  });

  if (updateUrl) {
    const url = new URL(window.location.href);
    url.searchParams.set('tab', validKey);
    window.history.replaceState({}, '', url.toString());
  }
}

document.addEventListener('DOMContentLoaded', async () => {
  await initCommonLayout();

  document.querySelectorAll('.support-nav-btn[data-tab]').forEach(btn => {
    btn.addEventListener('click', () => {
      activateTab(btn.dataset.tab, true);
    });
  });

  const urlTab = new URLSearchParams(window.location.search).get('tab');
  activateTab(urlTab || 'guide', false);
});
