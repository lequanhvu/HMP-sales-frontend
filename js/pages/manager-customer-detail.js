/**
 * manager-customer-detail.js — Controller Trang Chi Tiết Khách Hàng (Manager)
 */

import { initCommonLayout } from '../components/component-loader.js';
import { requireManagerAuth } from '../auth/auth.guard.js';
import { managerUserApi } from '../api/manager-user.api.js';
import { formatDate, formatDateTime, formatVnd } from '../utils/format.js';
import { translateOrderStatus, getStatusBadgeClass } from '../utils/i18n.js';
import { toast } from '../components/toast.js';
import { showConfirmModal } from '../components/confirm-modal.js';
import { renderPagination } from '../components/pagination.js';

const ORDERS_PAGE_SIZE = 4;
const ADDRESSES_PAGE_SIZE = 5;

let currentUserId = null;
let currentUserData = null;
let ordersPage = 0;
let addressesPage = 0;

document.addEventListener('DOMContentLoaded', async () => {
  await initCommonLayout();
  const isAuthorized = await requireManagerAuth();
  if (!isAuthorized) return;

  const params = new URLSearchParams(window.location.search);
  currentUserId = params.get('id');
  if (!currentUserId) {
    toast.error('Thiếu mã người dùng.');
    setTimeout(() => { window.location.href = './customers.html'; }, 500);
    return;
  }

  initTabs();
  await loadUserProfile();

  const roleCode = String(currentUserData?.role || '').toUpperCase().replace('ROLE_', '');
  if (roleCode === 'CUSTOMER') {
    await Promise.all([
      loadUserAddresses(),
      loadUserOrders()
    ]);
  }
});

function initTabs() {
  const btns = document.querySelectorAll('.user-tab-btn');
  const panes = document.querySelectorAll('.user-tab-pane');
  btns.forEach(btn => {
    btn.addEventListener('click', () => {
      btns.forEach(b => b.classList.remove('user-tab-btn--active'));
      panes.forEach(p => p.classList.remove('user-tab-pane--active'));
      btn.classList.add('user-tab-btn--active');
      document.getElementById(btn.dataset.tab)?.classList.add('user-tab-pane--active');
    });
  });
}

async function loadUserProfile() {
  try {
    const user = await managerUserApi.getUserDetail(currentUserId);
    currentUserData = user;
    renderProfile(user);
  } catch (err) {
    toast.error(err.message || 'Không thể tải thông tin người dùng.');
  }
}

function renderProfile(user) {
  const name = user.fullName || 'Chưa cập nhật';
  const roleCode = String(user.role || 'CUSTOMER').toUpperCase().replace('ROLE_', '');
  const isCustomer = roleCode === 'CUSTOMER';
  const roleLabel = roleCode === 'MANAGER' ? 'Quản lý' : 'Khách hàng';
  const isActive = (user.status || 'ACTIVE').toUpperCase() === 'ACTIVE';

  updateCustomerOnlySections(isCustomer);

  document.title = `${name} — Chi tiết người dùng HMP`;
  document.getElementById('summary-avatar').textContent = name.charAt(0).toUpperCase();
  document.getElementById('summary-name').textContent = name;

  const rolePill = document.getElementById('summary-role-pill');
  rolePill.textContent = roleLabel;
  rolePill.className = `user-role-pill ${
    roleCode === 'MANAGER' ? 'user-role-pill--manager' : 'user-role-pill--customer'
  }`;

  const dotEl = document.getElementById('summary-status-dot');
  const statusEl = document.getElementById('summary-status-text');
  dotEl.className = `user-status-dot ${isActive ? 'user-status-dot--active' : 'user-status-dot--locked'}`;
  statusEl.className = isActive ? 'user-status-text--active' : 'user-status-text--locked';
  statusEl.textContent = isActive ? 'Hoạt động' : 'Bị khóa';

  const lockBtn = document.getElementById('btn-toggle-lock-user');
  if (lockBtn) {
    lockBtn.className = `user-profile-summary__btn ${isActive ? 'user-profile-summary__btn--lock' : 'user-profile-summary__btn--unlock'}`;
    lockBtn.querySelector('span').textContent = isActive ? 'Khóa tài khoản' : 'Mở khóa tài khoản';
    lockBtn.onclick = () => handleToggleLock(isActive, name);
  }

  document.getElementById('meta-user-id').textContent = `#${user.userId}`;
  document.getElementById('meta-created-at').textContent = user.createdAt ? formatDate(user.createdAt) : '-';

  document.getElementById('info-fullname').textContent = name;
  document.getElementById('info-email').textContent = user.email || '-';
  document.getElementById('info-phone').textContent = user.phone || 'Chưa liên kết';
  document.getElementById('info-role').textContent = roleLabel;
}

function updateCustomerOnlySections(isCustomer) {
  const ordersTabBtn = document.querySelector('.user-tab-btn[data-tab="tab-orders"]');
  const addressesTabBtn = document.querySelector('.user-tab-btn[data-tab="tab-addresses"]');
  const primaryAddressRow = document.getElementById('info-primary-address-row');

  ordersTabBtn?.classList.toggle('hidden', !isCustomer);
  addressesTabBtn?.classList.toggle('hidden', !isCustomer);
  primaryAddressRow?.classList.toggle('hidden', !isCustomer);
}

function handleToggleLock(isActive, name) {
  const label = isActive ? 'Khóa' : 'Mở khóa';
  showConfirmModal({
    title: `${label} tài khoản`,
    message: isActive
      ? `Bạn có chắc chắn muốn khóa tài khoản "${name}"?`
      : `Bạn có chắc chắn muốn mở khóa tài khoản "${name}"?`,
    confirmText: label,
    cancelText: 'Hủy',
    onConfirm: async () => {
      try {
        if (isActive) {
          await managerUserApi.lockUser(currentUserId);
          toast.success('Đã khóa tài khoản.');
        } else {
          await managerUserApi.unlockUser(currentUserId);
          toast.success('Đã mở khóa tài khoản.');
        }
        await loadUserProfile();
      } catch (err) {
        toast.error(err.message || 'Không thể cập nhật trạng thái tài khoản.');
      }
    }
  });
}

async function loadUserOrders() {
  const tbody = document.getElementById('user-orders-tbody');
  const emptyEl = document.getElementById('user-orders-empty');
  const pagEl = document.getElementById('user-orders-pagination');
  if (!tbody) return;

  try {
    const res = await managerUserApi.getUserOrders(currentUserId, {
      page: ordersPage,
      size: ORDERS_PAGE_SIZE
    });
    const items = res?.result || res?.content || [];
    const meta = res?.meta || null;

    if (items.length === 0) {
      tbody.replaceChildren();
      emptyEl?.classList.remove('hidden');
      pagEl?.classList.add('hidden');
      return;
    }

    emptyEl?.classList.add('hidden');
    const tpl = document.getElementById('user-order-row-template');
    const fragment = document.createDocumentFragment();

    items.forEach(order => {
      const clone = tpl.content.cloneNode(true);
      clone.querySelector('.user-order-id').textContent = `#${order.orderId}`;
      clone.querySelector('.user-order-date').textContent = order.createdAt ? formatDateTime(order.createdAt) : '-';
      clone.querySelector('.user-order-receiver').textContent = order.receiverName || '-';
      clone.querySelector('.user-order-amount').textContent =
        order.totalAmount !== null && order.totalAmount !== undefined
          ? formatVnd(order.totalAmount)
          : 'Chờ tính giá';

      const statusBadge = clone.querySelector('.user-order-status');
      statusBadge.textContent = translateOrderStatus(order.status);
      statusBadge.classList.add(getStatusBadgeClass(order.status));

      fragment.appendChild(clone);
    });

    tbody.replaceChildren(fragment);
    renderPaginationBar(pagEl, meta, ordersPage, async (nextPage) => {
      ordersPage = nextPage;
      await loadUserOrders();
    });
  } catch (err) {
    toast.error(err.message || 'Không thể tải lịch sử đặt hàng.');
  }
}

async function loadUserAddresses() {
  const listEl = document.getElementById('user-addresses-list');
  const emptyEl = document.getElementById('user-addresses-empty');
  const pagEl = document.getElementById('user-addresses-pagination');
  if (!listEl) return;

  try {
    const res = await managerUserApi.getUserAddresses(currentUserId, {
      page: addressesPage,
      size: ADDRESSES_PAGE_SIZE
    });
    const items = res?.result || res?.content || [];
    const meta = res?.meta || null;

    if (addressesPage === 0 && items.length > 0) {
      const primary = items.find(a => a.isDefault) || items[0];
      const fullAddr = [primary.address, primary.ward, primary.district, primary.province].filter(Boolean).join(', ');
      const infoAddrEl = document.getElementById('info-primary-address');
      if (infoAddrEl && fullAddr) infoAddrEl.textContent = fullAddr;
    }

    if (items.length === 0) {
      listEl.replaceChildren();
      emptyEl?.classList.remove('hidden');
      pagEl?.classList.add('hidden');
      return;
    }

    emptyEl?.classList.add('hidden');
    const tpl = document.getElementById('user-address-item-template');
    const fragment = document.createDocumentFragment();

    items.forEach(addr => {
      const clone = tpl.content.cloneNode(true);
      clone.querySelector('.user-address-item__title').textContent = addr.address || 'Địa chỉ giao hàng';
      const sub = [addr.ward, addr.district, addr.province].filter(Boolean).join(', ');
      clone.querySelector('.user-address-item__sub').textContent = sub || 'Chưa cập nhật tỉnh/huyện/xã';
      if (addr.isDefault) {
        clone.querySelector('.user-address-item__default-badge').classList.remove('hidden');
      }
      fragment.appendChild(clone);
    });

    listEl.replaceChildren(fragment);
    renderPaginationBar(pagEl, meta, addressesPage, async (nextPage) => {
      addressesPage = nextPage;
      await loadUserAddresses();
    });
  } catch (err) {
    toast.error(err.message || 'Không thể tải danh sách địa chỉ.');
  }
}

function renderPaginationBar(container, meta, currentPage, onPageChange) {
  if (!container) return;
  const totalPages = meta?.totalPages ?? 1;
  if (totalPages <= 1) {
    container.replaceChildren();
    container.classList.add('hidden');
    return;
  }

  container.classList.remove('hidden');
  renderPagination(container, { page: currentPage, totalPages }, onPageChange, { maxVisible: 4 });
}
