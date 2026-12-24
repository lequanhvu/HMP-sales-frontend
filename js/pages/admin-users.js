/**
 * admin-users.js — Controller Trang Quản lý Người dùng (Admin)
 */

import { initCommonLayout } from '../components/component-loader.js';
import { requireAdminAuth } from '../auth/auth.guard.js';
import { adminUserApi } from '../api/admin-user.api.js';
import { toast } from '../components/toast.js';
import { showConfirmModal } from '../components/confirm-modal.js';
import { debounce } from '../utils/debounce.js';
import { renderPagination } from '../components/pagination.js';

let currentPage = 0;
let pageSize = 10;
let searchKeyword = '';
let selectedRole = '';
let selectedStatus = '';
let suggestionRequestSeq = 0;
let activeSuggestionIndex = -1;
let currentSuggestions = [];

document.addEventListener('DOMContentLoaded', async () => {
  await initCommonLayout();
  const isAuthorized = await requireAdminAuth();
  if (!isAuthorized) return;

  initFilterForm();
  applyInitialQueryFilters();
  initUserSearchSuggestions();
  initPageSizeInput();
  initSelectAllCheckbox();
  initModals();

  await Promise.all([
    loadStats(),
    loadUsers()
  ]);
});

function applyInitialQueryFilters() {
  const params = new URLSearchParams(window.location.search);
  const roleParam = (params.get('role') || '').toUpperCase();
  const statusParam = (params.get('status') || '').toUpperCase();
  const roleSelect = document.getElementById('users-role-filter');
  const statusSelect = document.getElementById('users-status-filter');

  if (roleParam && roleSelect && Array.from(roleSelect.options).some(o => o.value === roleParam)) {
    selectedRole = roleParam;
    roleSelect.value = roleParam;
  }
  if (statusParam && statusSelect && Array.from(statusSelect.options).some(o => o.value === statusParam)) {
    selectedStatus = statusParam;
    statusSelect.value = statusParam;
  }
}

function initFilterForm() {
  const form = document.getElementById('users-filter-form');
  const searchInput = document.getElementById('users-search-input');
  const roleSelect = document.getElementById('users-role-filter');
  const statusSelect = document.getElementById('users-status-filter');
  const resetBtn = document.getElementById('users-reset-btn');

  form?.addEventListener('submit', async (e) => {
    e.preventDefault();
    hideUserSuggestions();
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
    hideUserSuggestions();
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

function initUserSearchSuggestions() {
  const searchBox = document.querySelector('.users-search-box');
  const searchInput = document.getElementById('users-search-input');
  const dropdown = document.getElementById('users-search-suggestions');
  if (!searchBox || !searchInput || !dropdown) return;

  const fetchSuggestionsDebounced = debounce(async (rawValue) => {
    const term = rawValue.trim();
    const isNumeric = /^\d+$/.test(term);
    if (!term || (!isNumeric && term.length < 2)) {
      hideUserSuggestions();
      return;
    }

    const reqId = ++suggestionRequestSeq;
    try {
      const items = await adminUserApi.getUserSuggestions(term, 7);
      if (reqId !== suggestionRequestSeq) return;
      renderUserSuggestions(Array.isArray(items) ? items.slice(0, 7) : []);
    } catch {
      if (reqId === suggestionRequestSeq) {
        hideUserSuggestions();
      }
    }
  }, 300);

  searchInput.addEventListener('input', () => {
    fetchSuggestionsDebounced(searchInput.value);
  });

  searchInput.addEventListener('keydown', (e) => {
    if (dropdown.classList.contains('hidden') || currentSuggestions.length === 0) {
      if (e.key === 'Escape') hideUserSuggestions();
      return;
    }

    if (e.key === 'ArrowDown') {
      e.preventDefault();
      activeSuggestionIndex = (activeSuggestionIndex + 1) % currentSuggestions.length;
      updateActiveSuggestionHighlight();
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      activeSuggestionIndex = activeSuggestionIndex <= 0
        ? currentSuggestions.length - 1
        : activeSuggestionIndex - 1;
      updateActiveSuggestionHighlight();
    } else if (e.key === 'Enter' && activeSuggestionIndex >= 0) {
      e.preventDefault();
      selectUserSuggestion(currentSuggestions[activeSuggestionIndex]);
    } else if (e.key === 'Escape') {
      hideUserSuggestions();
    }
  });

  document.addEventListener('click', (e) => {
    if (!searchBox.contains(e.target)) {
      hideUserSuggestions();
    }
  });
}

function renderUserSuggestions(items) {
  const searchInput = document.getElementById('users-search-input');
  const dropdown = document.getElementById('users-search-suggestions');
  const itemTpl = document.getElementById('user-suggestion-item-template');
  const emptyTpl = document.getElementById('user-suggestion-empty-template');
  if (!dropdown || !itemTpl) return;

  currentSuggestions = items;
  activeSuggestionIndex = -1;
  dropdown.replaceChildren();

  if (items.length === 0) {
    if (emptyTpl) {
      dropdown.appendChild(emptyTpl.content.cloneNode(true));
      dropdown.classList.remove('hidden');
      searchInput?.setAttribute('aria-expanded', 'true');
    } else {
      hideUserSuggestions();
    }
    return;
  }

  const fragment = document.createDocumentFragment();
  items.forEach((u, index) => {
    const clone = itemTpl.content.cloneNode(true);
    const li = clone.querySelector('.users-search-suggestion__item');
    const nameEl = clone.querySelector('.users-search-suggestion__name');
    const roleEl = clone.querySelector('.users-search-suggestion__role');
    const metaEl = clone.querySelector('.users-search-suggestion__meta');

    const roleCode = extractRoleCode(u);
    nameEl.textContent = u.fullName || u.email || 'Chưa cập nhật';
    roleEl.textContent = translateRoleBadge(roleCode);
    roleEl.classList.add(
      roleCode === 'ADMIN' ? 'users-search-suggestion__role--admin'
        : roleCode === 'MANAGER' ? 'users-search-suggestion__role--manager'
          : 'users-search-suggestion__role--customer'
    );

    const metaParts = [];
    if (u.email) metaParts.push(u.email);
    if (u.phone) metaParts.push(u.phone);
    if ((u.status || '').toUpperCase() === 'LOCKED') metaParts.push('Bị khóa');
    metaEl.textContent = metaParts.join(' • ');

    li.addEventListener('mouseenter', () => {
      activeSuggestionIndex = index;
      updateActiveSuggestionHighlight();
    });
    li.addEventListener('click', () => {
      selectUserSuggestion(u);
    });

    fragment.appendChild(clone);
  });

  dropdown.appendChild(fragment);
  dropdown.classList.remove('hidden');
  searchInput?.setAttribute('aria-expanded', 'true');
}

function updateActiveSuggestionHighlight() {
  const dropdown = document.getElementById('users-search-suggestions');
  if (!dropdown) return;
  const rows = dropdown.querySelectorAll('.users-search-suggestion__item');
  rows.forEach((el, idx) => {
    const isActive = idx === activeSuggestionIndex;
    el.classList.toggle('users-search-suggestion__item--active', isActive);
    el.setAttribute('aria-selected', isActive ? 'true' : 'false');
    if (isActive) el.scrollIntoView({ block: 'nearest' });
  });
}

async function selectUserSuggestion(u) {
  const searchInput = document.getElementById('users-search-input');
  const chosenKeyword = u.email || u.fullName || u.phone || '';
  if (searchInput) searchInput.value = chosenKeyword;
  searchKeyword = chosenKeyword;
  hideUserSuggestions();
  currentPage = 0;
  await loadUsers();
}

function hideUserSuggestions() {
  const searchInput = document.getElementById('users-search-input');
  const dropdown = document.getElementById('users-search-suggestions');
  currentSuggestions = [];
  activeSuggestionIndex = -1;
  if (dropdown) {
    dropdown.classList.add('hidden');
    dropdown.replaceChildren();
  }
  searchInput?.setAttribute('aria-expanded', 'false');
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
  if (selectedRole) params.role = selectedRole;
  if (selectedStatus) params.status = selectedStatus;
  if (searchKeyword) params.keyword = searchKeyword;
  return params;
}

async function loadUsers() {
  const tbody = document.getElementById('users-table-body');
  const summaryEl = document.getElementById('users-summary-text');
  const paginationEl = document.getElementById('users-pagination');
  if (!tbody) return;

  try {
    const res = await adminUserApi.listUsers(buildSearchParams());
    const users = res?.result || res?.content || [];
    const meta = res?.meta || { page: currentPage, size: pageSize, totalElements: users.length, totalPages: 1 };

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

    renderPagination(paginationEl, meta, {
      currentPage,
      showFirstLast: true,
      onPageChange: async (nextPage) => {
        currentPage = nextPage;
        await loadUsers();
      }
    });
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

function handleToggleLockUser(userId, label, isCurrentlyActive) {
  showConfirmModal({
    title: isCurrentlyActive ? 'Khóa tài khoản' : 'Mở khóa tài khoản',
    message: isCurrentlyActive
      ? `Bạn có chắc muốn khóa tài khoản "${label}"? Người dùng sẽ không thể đăng nhập.`
      : `Mở khóa tài khoản "${label}"?`,
    confirmText: isCurrentlyActive ? 'Khóa' : 'Mở khóa',
    cancelText: 'Hủy',
    type: isCurrentlyActive ? 'danger' : 'success',
    icon: isCurrentlyActive ? 'lock' : 'unlock',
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
