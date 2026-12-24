/**
 * manager-customers.js — Controller Trang Quản lý Khách hàng (Manager)
 */

import { initCommonLayout } from '../components/component-loader.js';
import { requireManagerAuth } from '../auth/auth.guard.js';
import { managerUserApi } from '../api/manager-user.api.js';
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
  const isAuthorized = await requireManagerAuth();
  if (!isAuthorized) return;

  initFilterForm();
  applyInitialQueryFilters();
  initUserSearchSuggestions();
  initPageSizeInput();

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
      const items = await managerUserApi.getUserSuggestions(term, 7);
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
      activeSuggestionIndex = activeSuggestionIndex <= 0 ? currentSuggestions.length - 1 : activeSuggestionIndex - 1;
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
  if (!dropdown) return;

  currentSuggestions = items;
  activeSuggestionIndex = -1;
  dropdown.replaceChildren();

  if (items.length === 0) {
    const emptyTpl = document.getElementById('user-suggestion-empty-template');
    if (emptyTpl) dropdown.appendChild(emptyTpl.content.cloneNode(true));
    dropdown.classList.remove('hidden');
    searchInput?.setAttribute('aria-expanded', 'true');
    return;
  }

  const itemTpl = document.getElementById('user-suggestion-item-template');
  const fragment = document.createDocumentFragment();

  items.forEach((u, index) => {
    const clone = itemTpl.content.cloneNode(true);
    const li = clone.querySelector('.users-search-suggestion__item');
    const nameEl = clone.querySelector('.users-search-suggestion__name');
    const roleEl = clone.querySelector('.users-search-suggestion__role');
    const metaEl = clone.querySelector('.users-search-suggestion__meta');

    nameEl.textContent = u.fullName || u.email || 'Người dùng';
    roleEl.textContent = translateRoleBadge(u.role);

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

async function loadStats() {
  try {
    const [allRes, activeRes, lockedRes] = await Promise.all([
      managerUserApi.listUsers({ page: 0, size: 1 }),
      managerUserApi.listUsers({ status: 'ACTIVE', page: 0, size: 1 }),
      managerUserApi.listUsers({ status: 'LOCKED', page: 0, size: 1 })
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
    const res = await managerUserApi.listUsers(buildSearchParams());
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
        roleCode === 'MANAGER' ? 'user-role-pill--manager' : 'user-role-pill--customer'
      );

      const dotEl = clone.querySelector('.user-status-dot');
      const statusTextEl = clone.querySelector('.user-status-text');
      dotEl.classList.add(isActive ? 'user-status-dot--active' : 'user-status-dot--locked');
      statusTextEl.classList.add(isActive ? 'user-status-text--active' : 'user-status-text--locked');
      statusTextEl.textContent = isActive ? 'Hoạt động' : 'Bị khóa';

      const viewBtn = clone.querySelector('[data-action="view"]');
      const lockBtn = clone.querySelector('[data-action="toggle-lock"]');

      lockBtn.title = isActive ? 'Khóa tài khoản' : 'Mở khóa tài khoản';
      lockBtn.classList.toggle('user-action-icon-btn--lock', isActive);
      lockBtn.classList.toggle('user-action-icon-btn--unlock', !isActive);
      lockBtn.querySelector('.icon-lock')?.classList.toggle('hidden', !isActive);
      lockBtn.querySelector('.icon-unlock')?.classList.toggle('hidden', isActive);

      viewBtn.addEventListener('click', () => {
        window.location.href = `./customer-detail.html?id=${userId}`;
      });
      lockBtn.addEventListener('click', () => handleToggleLockUser(userId, u.fullName || u.email, isActive));

      fragment.appendChild(clone);
    });

    tbody.replaceChildren(fragment);

    const total = meta.totalElements ?? users.length;
    const endIdx = Math.min(startIdx + users.length, total);
    if (summaryEl) {
      summaryEl.textContent = `Hiển thị ${startIdx + 1}-${endIdx} trong tổng số ${total} người dùng`;
    }

    renderPaginationControls(paginationEl, meta);
  } catch (err) {
    toast.error(err.message || 'Không thể tải danh sách khách hàng.');
  }
}

function renderPaginationControls(container, meta) {
  if (!container) return;
  const totalPages = meta?.totalPages ?? 1;
  if (totalPages <= 1) {
    container.replaceChildren();
    return;
  }

  renderPagination(container, { page: currentPage, totalPages }, {
    onPageChange: async (nextPage) => {
      currentPage = nextPage;
      await loadUsers();
    }
  });
}

function handleToggleLockUser(userId, displayName, isActive) {
  const actionLabel = isActive ? 'Khóa' : 'Mở khóa';
  showConfirmModal({
    title: `${actionLabel} tài khoản`,
    message: isActive
      ? `Bạn có chắc chắn muốn khóa tài khoản "${displayName}"?`
      : `Bạn có chắc chắn muốn mở khóa cho tài khoản "${displayName}"?`,
    confirmText: actionLabel,
    cancelText: 'Hủy',
    onConfirm: async () => {
      try {
        if (isActive) {
          await managerUserApi.lockUser(userId);
          toast.success('Đã khóa tài khoản thành công.');
        } else {
          await managerUserApi.unlockUser(userId);
          toast.success('Đã mở khóa tài khoản thành công.');
        }
        await Promise.all([loadStats(), loadUsers()]);
      } catch (err) {
        toast.error(err.message || `Không thể ${actionLabel.toLowerCase()} tài khoản.`);
      }
    }
  });
}

function extractRoleCode(u) {
  const raw = u.role || u.roleCode || u.roleName || 'CUSTOMER';
  return String(raw).toUpperCase().replace('ROLE_', '');
}

function translateRoleBadge(roleCode) {
  if (roleCode === 'MANAGER') return 'Quản lý';
  return 'Khách hàng';
}

function formatNumber(val) {
  return Number(val || 0).toLocaleString('vi-VN');
}
