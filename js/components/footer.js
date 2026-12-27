/**
 * footer.js — Điều khiển logic và tương tác của Footer
 */

import { authState } from '../auth/auth.state.js';
import { getRootPrefix } from '../auth/auth.guard.js';
import { storage } from '../utils/storage.js';
import { infoApi } from '../api/info.api.js';

/**
 * Trích xuất số điện thoại đầu tiên để gắn vào href="tel:..."
 *
 * @param {string} phoneValue - Chuỗi số điện thoại (ví dụ: "0989 661 461 – 0912 345 678")
 * @returns {string} Chuỗi chữ số cho liên kết tel:
 */
function extractFirstPhoneDigits(phoneValue) {
  const firstPart = String(phoneValue || '').split(/[–\-/|,]/)[0] || '';
  return firstPart.replace(/\D/g, '');
}

/**
 * Nạp thông tin doanh nghiệp động vào Footer.
 *
 * @param {HTMLElement} footerEl - Phần tử footer trong DOM
 */
async function populateFooterCompanyInfo(footerEl) {
  try {
    const items = await infoApi.getPublicInfo();
    if (!Array.isArray(items) || items.length === 0) return;

    const infoMap = new Map(items.map(item => [item.name, item.value]));

    const phone = infoMap.get('Số điện thoại');
    const phoneEl = footerEl.querySelector('#footer-phone');
    if (phoneEl && phone) {
      phoneEl.textContent = phone;
      const digits = extractFirstPhoneDigits(phone);
      if (digits) {
        phoneEl.setAttribute('href', `tel:${digits}`);
      }
    }

    const email = infoMap.get('Email');
    const emailEl = footerEl.querySelector('#footer-email');
    if (emailEl && email) {
      emailEl.textContent = email;
      emailEl.setAttribute('href', `mailto:${email}`);
    }

    const address = infoMap.get('Địa chỉ');
    const addressEl = footerEl.querySelector('#footer-address');
    if (addressEl && address) {
      addressEl.textContent = address;
    }

    const companyName = infoMap.get('Tên doanh nghiệp');
    const legalCompanyEl = footerEl.querySelector('#footer-legal-company');
    if (legalCompanyEl && companyName) {
      legalCompanyEl.textContent = companyName;
    }

    const mstEl = footerEl.querySelector('#footer-legal-mst');
    if (mstEl && infoMap.get('MST')) {
      mstEl.textContent = infoMap.get('MST');
    }

    const regNoEl = footerEl.querySelector('#footer-legal-reg-no');
    if (regNoEl && infoMap.get('Số đăng kí doanh nghiệp')) {
      regNoEl.textContent = infoMap.get('Số đăng kí doanh nghiệp');
    }

    const regDateEl = footerEl.querySelector('#footer-legal-reg-date');
    if (regDateEl && infoMap.get('Ngày cấp đăng kí doanh nghiệp')) {
      regDateEl.textContent = infoMap.get('Ngày cấp đăng kí doanh nghiệp');
    }

    const regPlaceEl = footerEl.querySelector('#footer-legal-reg-place');
    if (regPlaceEl && infoMap.get('Nơi cấp đăng kí doanh nghiệp')) {
      regPlaceEl.textContent = infoMap.get('Nơi cấp đăng kí doanh nghiệp');
    }

    const copyrightEl = footerEl.querySelector('.footer__copyright p');
    if (copyrightEl && companyName) {
      const currentYear = new Date().getFullYear();
      copyrightEl.textContent = `© ${currentYear} ${companyName} — Kiến tạo mái nhà Việt. Tất cả các quyền được bảo lưu.`;
    }

    const fbUrl = (infoMap.get('Facebook') || '').trim();
    const fbEl = footerEl.querySelector('#footer-facebook');
    if (fbEl && /^https?:\/\//i.test(fbUrl)) {
      fbEl.setAttribute('href', fbUrl);
    }

    const zaloVal = (infoMap.get('Zalo') || '').trim();
    const zaloEl = footerEl.querySelector('#footer-zalo');
    if (zaloEl && zaloVal) {
      if (/^https?:\/\//i.test(zaloVal)) {
        zaloEl.setAttribute('href', zaloVal);
      } else {
        const digits = zaloVal.replace(/\D/g, '');
        if (digits) {
          zaloEl.setAttribute('href', `https://zalo.me/${digits}`);
        }
      }
    }
  } catch {
    // Giữ nguyên dữ liệu dự phòng trên HTML nếu API chưa sẵn sàng
  }
}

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

  // 3. Nạp dữ liệu doanh nghiệp động từ backend
  populateFooterCompanyInfo(footerEl);
}
