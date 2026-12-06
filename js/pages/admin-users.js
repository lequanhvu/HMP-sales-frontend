/**
 * admin-users.js — Controller Trang Quản lý Người dùng (Admin)
 */

import { initCommonLayout } from '../components/component-loader.js';
import { requireAdminAuth } from '../auth/auth.guard.js';
import { adminUserApi } from '../api/admin-user.api.js';
import { toast } from '../components/toast.js';
import { showConfirmModal } from '../components/confirm-modal.js';

let currentPage = 0;
let pageSize = 10;
let searchKeyword = '';
let selectedRole = '';
let selectedStatus = '';

document.addEventListener('DOMContentLoaded', async () => {
  await initCommonLayout();
  const isAuthorized = await requireAdminAuth();
  if (!isAuthorized) return;

  initFilterForm();
  initPageSizeInput();
  initSelectAllCheckbox();
  initModals();

  await Promise.all([
    loadStats(),
    loadUsers()
  ]);
});

function initFilterForm() {
  const form = document.getElementById('users-filter-form');
  const searchInput = document.getElementById('users-search-input');
  const roleSelect = document.getElementById('users-role-filter');
  const statusSelect = document.getElementById('users-status-filter');
  const resetBtn = document.getElementById('users-reset-btn');

  form?.addEventListener('submit', async (e) => {
    e.preventDefault();
    searchKeyword = searchInput?.value.trim() || '';
    selectedRole = roleSelect?.value || '';
    selectedStatus = statusSelect?.value || '';
    currentPage = 0;
    await loadUsers();
  });

  roleSelect?.addEventListener('change', async () => {
    selectedRole = roleSelect.value;
    currentPage = 0;
    await loadUsers();
  });

  statusSelect?.addEventListener('change', async () => {
    selectedStatus = statusSelect.value;
    currentPage = 0;
    await loadUsers();
  });

  resetBtn?.addEventListener('click', async () => {
    if (searchInput) searchInput.value = '';
    if (roleSelect) roleSelect.value = '';
    if (statusSelect) statusSelect.value = '';
    searchKeyword = '';
    selectedRole = '';
    selectedStatus = '';
    currentPage = 0;
    await loadUsers();
  });
}

function initPageSizeInput() {
  const sizeInput = document.getElementById('users-page-size-input');
  if (!sizeInput) return;

  const applyNewSize = async () => {
    let val = parseInt(sizeInput.value, 10);
    if (isNaN(val) || val < 1) val = 10;
    if (val > 100) val = 100;
    sizeInput.value = String(val);
    if (val !== pageSize) {
      pageSize = val;
      currentPage = 0;
      await loadUsers();
    }
  };

  sizeInput.addEventListener('change', applyNewSize);
  sizeInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      applyNewSize();
    }
  });
}

function initSelectAllCheckbox() {
  const selectAll = document.getElementById('users-select-all');
  selectAll?.addEventListener('change', () => {
    document.querySelectorAll('.user-row-checkbox').forEach(cb => {
      cb.checked = selectAll.checked;
    });
  });
}

async function loadStats() {
  try {
    const [allRes, activeRes, lockedRes] = await Promise.all([
      adminUserApi.listUsers({ page: 0, size: 1 }),
      adminUserApi.listUsers({ status: 'ACTIVE', page: 0, size: 1 }),
      adminUserApi.listUsers({ status: 'LOCKED', page: 0, size: 1 })
    ]);

    document.getElementById('stat-total-users').textContent = formatNumber(allRes?.meta?.totalElements ?? 0);
    document.getElementById('stat-active-users').textContent = formatNumber(activeRes?.meta?.totalElements ?? 0);
    document.getElementById('stat-locked-users').textContent = formatNumber(lockedRes?.meta?.totalElements ?? 0);
  } catch {
    /* Giữ mặc định 0 nếu chưa lấy được */
  }
}

function buildSearchParams() {
  const params = { page: currentPage, size: pageSize };
  if (selectedStatus) params.status = selectedStatus;

  if (searchKeyword) {
    if (searchKeyword.includes('@')) {
      params.email = searchKeyword;
    } else if (/^\d+$/.test(searchKeyword)) {
      params.phone = searchKeyword;
    } else {
      params.name = searchKeyword;
    }
  }
  return params;
}

async function loadUsers() {
  const tbody = document.getElementById('users-table-body');
  const summaryEl = document.getElementById('users-summary-text');
  const paginationEl = document.getElementById('users-pagination');
  if (!tbody) return;

  try {
    const res = await adminUserApi.listUsers(buildSearchParams());
    let users = res?.result || res?.content || [];
    const meta = res?.meta || { page: currentPage, size: pageSize, totalElements: users.length, totalPages: 1 };

    if (selectedRole) {
      users = users.filter(u => extractRoleCode(u) === selectedRole);
    }

    if (users.length === 0) {
      const emptyTpl = document.getElementById('users-empty-row-template');
      tbody.replaceChildren(emptyTpl.content.cloneNode(true));
      if (summaryEl) summaryEl.textContent = 'Hiển thị 0 trong tổng số 0 người dùng';
      paginationEl?.replaceChildren();
      return;
    }

    const rowTpl = document.getElementById('user-row-template');
    const fragment = document.createDocumentFragment();
    const startIdx = (meta.page || 0) * (meta.size || pageSize);

    users.forEach((u, index) => {
      const clone = rowTpl.content.cloneNode(true);
      const userId = u.userId || u.id;
      const roleCode = extractRoleCode(u);
      const isActive = (u.status || 'ACTIVE').toUpperCase() === 'ACTIVE';

      clone.querySelector('.user-cell-stt').textContent = String(startIdx + index + 1);
      clone.querySelector('.user-cell-name').textContent = u.fullName || 'Chưa cập nhật';
      clone.querySelector('.user-cell-email').textContent = u.email || '-';
      clone.querySelector('.user-cell-phone').textContent = u.phone || u.phoneNumber || '-';

      const rolePill = clone.querySelector('.user-role-pill');
      rolePill.textContent = translateRoleBadge(roleCode);
      rolePill.classList.add(
        roleCode === 'ADMIN' ? 'user-role-pill--admin'
          : roleCode === 'MANAGER' ? 'user-role-pill--manager'
            : 'user-role-pill--customer'
      );

      const dotEl = clone.querySelector('.user-status-dot');
      const statusTextEl = clone.querySelector('.user-status-text');
      dotEl.classList.add(isActive ? 'user-status-dot--active' : 'user-status-dot--locked');
      statusTextEl.classList.add(isActive ? 'user-status-text--active' : 'user-status-text--locked');
      statusTextEl.textContent = isActive ? 'Hoạt động' : 'Bị khóa';

      const viewBtn = clone.querySelector('[data-action="view"]');
      const lockBtn = clone.querySelector('[data-action="toggle-lock"]');
      const deleteBtn = clone.querySelector('[data-action="delete"]');

      lockBtn.title = isActive ? 'Khóa tài khoản' : 'Mở khóa tài khoản';
      lockBtn.classList.toggle('user-action-icon-btn--lock', isActive);
      lockBtn.classList.toggle('user-action-icon-btn--unlock', !isActive);
      lockBtn.querySelector('.icon-lock')?.classList.toggle('hidden', !isActive);
      lockBtn.querySelector('.icon-unlock')?.classList.toggle('hidden', isActive);

      viewBtn.addEventListener('click', () => {
        window.location.href = `./user-detail.html?id=${userId}`;
      });
      lockBtn.addEventListener('click', () => handleToggleLockUser(userId, u.fullName || u.email, isActive));
      deleteBtn.addEventListener('click', () => handleDeleteUser(userId, u.fullName || u.email));

      fragment.appendChild(clone);
    });

    tbody.replaceChildren(fragment);

    const total = meta.totalElements ?? users.length;
    const fromNum = startIdx + 1;
    const toNum = startIdx + users.length;
    if (summaryEl) {
      summaryEl.textContent = `Hiển thị ${fromNum} - ${toNum} trong tổng số ${total} người dùng`;
    }

    renderPagination(meta, paginationEl);
  } catch (err) {
    toast.error(err.message || 'Không thể tải danh sách người dùng.');
  }
}

function extractRoleCode(u) {
  if (Array.isArray(u.roles) && u.roles.length > 0) {
    return String(u.roles[0]).toUpperCase().replace('ROLE_', '');
  }
  return String(u.role || 'CUSTOMER').toUpperCase().replace('ROLE_', '');
}

function translateRoleBadge(roleCode) {
  if (roleCode === 'ADMIN') return 'Admin';
  if (roleCode === 'MANAGER') return 'Quản lý';
  return 'Khách hàng';
}

function renderPagination(meta, container) {
  if (!container) return;
  const totalPages = meta.totalPages || 1;
  const fragment = document.createDocumentFragment();

  const makeBtn = (label, page, disabled, active) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `pagination-btn ${active ? 'pagination-btn--active' : ''}`;
    btn.textContent = label;
    btn.disabled = disabled;
    if (!disabled && !active) {
      btn.addEventListener('click', async () => {
        currentPage = page;
        await loadUsers();
      });
    }
    return btn;
  };

  fragment.appendChild(makeBtn('‹', currentPage - 1, currentPage === 0, false));
  for (let i = 0; i < totalPages; i++) {
    fragment.appendChild(makeBtn(String(i + 1), i, false, i === currentPage));
  }
  fragment.appendChild(makeBtn('›', currentPage + 1, currentPage >= totalPages - 1, false));
  container.replaceChildren(fragment);
}

function handleToggleLockUser(userId, label, isCurrentlyActive) {
  showConfirmModal({
    title: isCurrentlyActive ? 'Khóa tài khoản' : 'Mở khóa tài khoản',
    message: isCurrentlyActive
      ? `Bạn có chắc muốn khóa tài khoản "${label}"? Người dùng sẽ không thể đăng nhập.`
      : `Mở khóa tài khoản "${label}"?`,
    confirmText: isCurrentlyActive ? 'Khóa' : 'Mở khóa',
    cancelText: 'Hủy',
    onConfirm: async () => {
      try {
        if (isCurrentlyActive) {
          await adminUserApi.lockUser(userId);
          toast.success('Đã khóa tài khoản.');
        } else {
          await adminUserApi.unlockUser(userId);
          toast.success('Đã mở khóa tài khoản.');
        }
        await Promise.all([loadStats(), loadUsers()]);
      } catch (err) {
        toast.error(err.message || 'Không thể cập nhật trạng thái tài khoản.');
      }
    }
  });
}

function handleDeleteUser(userId, label) {
  showConfirmModal({
    title: 'Xóa người dùng',
    message: `Bạn có chắc chắn muốn xóa tài khoản "${label}"? Thao tác này không thể hoàn tác.`,
    confirmText: 'Xóa',
    cancelText: 'Hủy',
    onConfirm: async () => {
      try {
        await adminUserApi.deleteUser(userId);
        toast.success('Đã xóa người dùng.');
        await Promise.all([loadStats(), loadUsers()]);
      } catch (err) {
        toast.error(err.message || 'Không thể xóa người dùng.');
      }
    }
  });
}

function initModals() {
  const addModal = document.getElementById('add-user-modal');
  const addForm = document.getElementById('add-user-form');
  const viewModal = document.getElementById('view-user-modal');

  document.getElementById('btn-add-user')?.addEventListener('click', () => openModal(addModal));
  document.getElementById('add-user-close')?.addEventListener('click', () => closeModal(addModal));
  document.getElementById('add-user-cancel')?.addEventListener('click', () => closeModal(addModal));
  addModal?.addEventListener('click', (e) => { if (e.target === addModal) closeModal(addModal); });

  document.getElementById('view-user-close')?.addEventListener('click', () => closeModal(viewModal));
  document.getElementById('view-user-ok')?.addEventListener('click', () => closeModal(viewModal));
  viewModal?.addEventListener('click', (e) => { if (e.target === viewModal) closeModal(viewModal); });

  addForm?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const submitBtn = document.getElementById('add-user-submit');
    const fullName = document.getElementById('new-user-fullname').value.trim();
    const email = document.getElementById('new-user-email').value.trim();

    if (!fullName || !email) {
      toast.warning('Vui lòng nhập đầy đủ họ tên và email.');
      return;
    }

    try {
      submitBtn.disabled = true;
      await adminUserApi.createManager({ fullName, email });
      toast.success('Đã tạo tài khoản Quản lý thành công.');
      addForm.reset();
      closeModal(addModal);
      await Promise.all([loadStats(), loadUsers()]);
    } catch (err) {
      toast.error(err.message || 'Không thể tạo tài khoản.');
    } finally {
      submitBtn.disabled = false;
    }
  });
}

function openViewUserModal(u) {
  const roleCode = extractRoleCode(u);
  const isActive = (u.status || 'ACTIVE').toUpperCase() === 'ACTIVE';

  document.getElementById('detail-user-id').textContent = String(u.userId || u.id || '-');
  document.getElementById('detail-user-name').textContent = u.fullName || 'Chưa cập nhật';
  document.getElementById('detail-user-email').textContent = u.email || '-';
  document.getElementById('detail-user-phone').textContent = u.phone || u.phoneNumber || 'Chưa liên kết';
  document.getElementById('detail-user-role').textContent = translateRoleBadge(roleCode);
  document.getElementById('detail-user-status').textContent = isActive ? 'Hoạt động' : 'Bị khóa';

  openModal(document.getElementById('view-user-modal'));
}

function openModal(modal) {
  if (!modal) return;
  modal.classList.add('role-modal-overlay--open');
  modal.setAttribute('aria-hidden', 'false');
}

function closeModal(modal) {
  if (!modal) return;
  modal.classList.remove('role-modal-overlay--open');
  modal.setAttribute('aria-hidden', 'true');
}

function formatNumber(num) {
  return Number(num || 0).toLocaleString('vi-VN');
}
