/**
 * footer.js — Điều khiển logic và tương tác của Footer
 */

import { authState } from '../auth/auth.state.js';
import { getRootPrefix } from '../auth/auth.guard.js';
import { storage } from '../utils/storage.js';

/**
 * Khởi tạo các tương tác cho Chân trang (Footer)
 */
export function initFooter() {
  const footerEl = document.querySelector('.footer');
  if (!footerEl) return;

  // 1. Tự động cập nhật năm hiện tại trong bản quyền
  const copyrightEl = footerEl.querySelector('.footer__copyright p');
  if (copyrightEl) {
    const currentYear = new Date().getFullYear();
    copyrightEl.textContent = `© ${currentYear} Tôn Thép HMP — Kiến tạo mái nhà Việt. Tất cả các quyền được bảo lưu.`;
  }

  // 2. Điều chỉnh link Sản phẩm & Trang chủ ở chân trang theo vai trò Admin / Manager
  const headerEl = document.getElementById('site-header');
  const headerRole = (headerEl?.dataset?.role || '').toUpperCase();
  const user = authState.getCurrentUser() || storage.getUser();
  const userRole = (user?.role || '').toUpperCase();
  const path = window.location.pathname.replace(/\\/g, '/');

  let targetRole = headerRole || userRole;
  if (!targetRole) {
    if (path.includes('/pages/admin/')) targetRole = 'ADMIN';
    else if (path.includes('/pages/manager/')) targetRole = 'MANAGER';
  }

  if (targetRole === 'ADMIN' || targetRole === 'MANAGER') {
    const prefix = getRootPrefix();
    const roleFolder = targetRole === 'ADMIN' ? 'admin' : 'manager';
    const roleProductsUrl = `${prefix}pages/${roleFolder}/products.html`;
    const roleDashboardUrl = `${prefix}pages/${roleFolder}/dashboard.html`;

    footerEl.querySelectorAll('a[data-link="catalog"]').forEach(link => {
      link.setAttribute('href', roleProductsUrl);
    });
    footerEl.querySelectorAll('a[data-link="home"]').forEach(link => {
      link.setAttribute('href', roleDashboardUrl);
    });
  }
}
