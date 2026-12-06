/**
 * sidebar.js — Điều khiển logic và tương tác của Sidebar (Customer, Admin, Manager)
 */

import { storage } from '../utils/storage.js';
import { authState } from '../auth/auth.state.js';
import { client } from '../api/client.js';
import { toast } from './toast.js';
import { showLogoutConfirm } from './confirm-modal.js';

/**
 * Khởi tạo Sidebar Khách hàng
 */
export function initCustomerSidebar() {
  const sidebarEl = document.querySelector('.customer-sidebar');
  if (!sidebarEl) return;

  const user = storage.getUser();
  if (user) {
    const nameEl = document.getElementById('customer-sidebar-name');
    const phoneEl = document.getElementById('customer-sidebar-phone');
    const avatarEl = document.getElementById('customer-sidebar-avatar');

    if (nameEl) nameEl.textContent = user.fullName || user.email || 'Khách hàng';
    if (phoneEl) phoneEl.textContent = user.phoneNumber || 'Chưa liên kết SĐT';
    if (avatarEl) {
      const initial = (user.fullName || user.email || 'U').charAt(0).toUpperCase();
      avatarEl.textContent = initial;
    }
  }

  // Lấy số lượng thông báo chưa đọc động từ DB cho sidebar badge
  const sidebarNotifBadge = document.getElementById('sidebar-notif-badge');
  if (sidebarNotifBadge) {
    const updateSidebarBadge = async () => {
      try {
        const res = await client.get('/notifications/unread-count');
        const count = (res && typeof res.unreadCount === 'number')
          ? res.unreadCount
          : (res && res.data && typeof res.data.unreadCount === 'number')
            ? res.data.unreadCount
            : 0;

        if (count > 0) {
          sidebarNotifBadge.textContent = count > 99 ? '99+' : String(count);
          sidebarNotifBadge.classList.remove('hidden');
        } else {
          sidebarNotifBadge.textContent = '0';
          sidebarNotifBadge.classList.add('hidden');
        }
      } catch {
        sidebarNotifBadge.classList.add('hidden');
      }
    };

    updateSidebarBadge();
    window.addEventListener('hmp:notifications-updated', updateSidebarBadge);
  }

  // Đánh dấu active theo URL
  const path = window.location.pathname.toLowerCase();
  sidebarEl.querySelectorAll('.customer-sidebar__link').forEach(link => {
    link.classList.remove('customer-sidebar__link--active');
    const href = link.getAttribute('href') || '';
    if (path.includes(href.replace('./', ''))) {
      link.classList.add('customer-sidebar__link--active');
    }
  });

  // Nút đăng xuất
  const logoutBtn = document.getElementById('customer-logout-btn');
  if (logoutBtn) {
    logoutBtn.addEventListener('click', () => {
      storage.clear();
      window.location.href = '../../index.html';
    });
  }
}

/**
 * Khởi tạo Sidebar cho Admin và Quản lý (Manager)
 *
 * @param {'admin'|'manager'} role - Vai trò hiện tại
 */
export function initRoleSidebar(role = 'admin') {
  const sidebarEl = document.querySelector('.role-sidebar');
  if (!sidebarEl) return;

  const updateUserInfo = () => {
    const user = authState.getCurrentUser() || storage.getUser();
    const defaultName = role === 'admin' ? 'Admin' : 'Quản lý';
    const defaultRoleLabel = role === 'admin' ? 'Quản trị viên' : 'Quản lý kinh doanh';

    const nameEl = document.getElementById('role-sidebar-name');
    const subtitleEl = document.getElementById('role-sidebar-subtitle');
    const avatarEl = document.getElementById('role-sidebar-avatar');

    const displayName = (user && (user.fullName || user.email)) || defaultName;
    if (nameEl) nameEl.textContent = displayName;
    if (subtitleEl) subtitleEl.textContent = defaultRoleLabel;
    if (avatarEl) avatarEl.textContent = displayName.charAt(0).toUpperCase();
  };

  updateUserInfo();
  window.addEventListener('hmp:auth-changed', updateUserInfo);
  window.addEventListener('hmp:session-restored', updateUserInfo);

  // Đánh dấu active theo URL hiện tại
  const path = window.location.pathname.toLowerCase();
  sidebarEl.querySelectorAll('.role-sidebar__link').forEach(link => {
    link.classList.remove('role-sidebar__link--active');
    const href = (link.getAttribute('href') || '').toLowerCase();
    const navKey = link.getAttribute('data-sidebar-nav');
    if (
      (href.startsWith('./') && path.includes(href.replace('./', ''))) ||
      (path.includes('dashboard') && navKey === 'dashboard')
    ) {
      link.classList.add('role-sidebar__link--active');
    }
  });

  // Nút đăng xuất dùng chung Confirm Modal
  const logoutBtn = document.getElementById('role-sidebar-logout-btn');
  if (logoutBtn) {
    logoutBtn.addEventListener('click', () => {
      showLogoutConfirm({
        title: 'Xác nhận đăng xuất',
        message: 'Bạn có chắc chắn muốn đăng xuất khỏi tài khoản không?',
        confirmText: 'Đăng xuất',
        cancelText: 'Hủy',
        onConfirm: async () => {
          const res = await authState.handleLogout();
          if (res.serverRevoked) {
            toast.success('Đã đăng xuất thành công.');
          } else {
            toast.info('Đã đăng xuất trên thiết bị này.');
          }
          setTimeout(() => {
            window.location.href = '../../index.html';
          }, 300);
        }
      });
    });
  }
}
