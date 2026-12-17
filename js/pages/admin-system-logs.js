/**
 * admin-system-logs.js — Điều khiển trang Danh sách Nhật ký Hệ thống (Admin Summary)
 */
import { requireAdminAuth } from '../auth/auth.guard.js';
import { initCommonLayout } from '../components/component-loader.js';
import { searchSystemLogs } from '../api/admin-system-log.api.js';
import { adminUserApi } from '../api/admin-user.api.js';
import { renderPagination } from '../components/pagination.js';
import { showToast } from '../components/toast.js';
import { debounce } from '../utils/debounce.js';
import { formatDatePartsWithSeconds, formatRelativeTime } from '../utils/format.js';
import {
  getAuditActionMeta,
  translateAuditEntityType,
  translateAuditStatus,
  translateMessage
} from '../utils/i18n.js';

const state = {
  page: 0,
  size: 10,
  fromDate: '',
  toDate: '',
  actionGroup: 'ALL',
  actorId: '',
  entityType: '',
  keyword: ''
};

const els = {
  form: document.getElementById('audit-filter-form'),
  fromDate: document.getElementById('filter-from-date'),
  toDate: document.getElementById('filter-to-date'),
  actionGroup: document.getElementById('filter-action-group'),
  actor: document.getElementById('filter-actor'),
  entityType: document.getElementById('filter-entity-type'),
  keyword: document.getElementById('filter-keyword'),
  resetBtn: document.getElementById('btn-reset-logs'),
  tbody: document.getElementById('audit-logs-tbody'),
  stateBox: document.getElementById('audit-logs-state'),
  summary: document.getElementById('audit-logs-summary'),
  pagination: document.getElementById('audit-logs-pagination'),
  pageSize: document.getElementById('audit-page-size'),
  rowTemplate: document.getElementById('audit-log-row-template')
};

/**
 * Xây dựng đường dẫn chi tiết đối tượng tương ứng để Admin click điều hướng nhanh.
 */
function resolveEntityHref(entityType, entityId) {
  if (!entityType) return null;
  const type = String(entityType).toUpperCase();
  if (type === 'ORDER' && entityId) return `./order-detail.html?id=${encodeURIComponent(entityId)}`;
  if (type === 'PRODUCT' && entityId) return `./product-detail.html?id=${encodeURIComponent(entityId)}`;
  if (type === 'USER' && entityId) return `./user-detail.html?id=${encodeURIComponent(entityId)}`;
  if (type === 'DEBT' && entityId) return `./debt-detail.html?id=${encodeURIComponent(entityId)}`;
  if (type === 'DEBT') return './debts.html';
  if (type === 'SYSTEM_SETTING' || type === 'ROLE' || type === 'BRAND' || type === 'COLOR' || type === 'UNIT') {
    return './settings.html';
  }
  if (type === 'CATEGORY' || type === 'FEATURED_PRODUCT' || type === 'PRODUCT_VARIANT') {
    return './products.html';
  }
  return null;
}

/**
 * Tạo nội dung cột Đối tượng an toàn (link điều hướng hoặc text thuần).
 */
function populateEntityCell(cell, item) {
  if (!cell) return;
  cell.replaceChildren();

  const labelText = item.entityType ? translateAuditEntityType(item.entityType) : '-';
  const codeText = item.entityCode || (item.entityId ? `#${item.entityId}` : '');
  const href = resolveEntityHref(item.entityType, item.entityId);

  const container = document.createElement(href ? 'a' : 'span');
  container.className = href ? 'audit-entity-link' : 'audit-entity-text';
  if (href) {
    container.href = href;
  }

  const labelEl = document.createElement('span');
  labelEl.textContent = labelText;
  container.appendChild(labelEl);

  if (codeText) {
    const codeEl = document.createElement('span');
    codeEl.className = 'audit-entity-code';
    codeEl.textContent = codeText;
    container.appendChild(codeEl);
  }

  cell.appendChild(container);
}

function setBoxState(message, isVisible) {
  if (!els.stateBox) return;
  els.stateBox.textContent = message || '';
  els.stateBox.classList.toggle('hidden', !isVisible);
}

function renderRows(items) {
  if (!els.tbody || !els.rowTemplate) return;
  els.tbody.replaceChildren();

  if (!items || items.length === 0) {
    setBoxState('Không tìm thấy bản ghi nhật ký nào phù hợp với bộ lọc hiện tại.', true);
    return;
  }

  setBoxState('', false);
  const fragment = document.createDocumentFragment();

  items.forEach((item) => {
    const clone = els.rowTemplate.content.cloneNode(true);

    // 1. Thời gian
    const timeInfo = formatDatePartsWithSeconds(item.createdAt);
    const dateEl = clone.querySelector('.audit-time__date');
    const clockEl = clone.querySelector('.audit-time__clock');
    if (dateEl) dateEl.textContent = timeInfo.datePart;
    if (clockEl) clockEl.textContent = timeInfo.timePart;
    const timeTd = dateEl?.closest('td');
    if (timeTd && item.createdAt) {
      timeTd.title = formatRelativeTime(item.createdAt);
    }

    // 2. Người thực hiện
    const actorNameEl = clone.querySelector('.audit-actor__name');
    const actorEmailEl = clone.querySelector('.audit-actor__email');
    if (actorNameEl) actorNameEl.textContent = item.actorName || 'Hệ thống';
    if (actorEmailEl) actorEmailEl.textContent = item.actorEmail ? `(${item.actorEmail})` : '';

    // 3. Hành động
    const actionBadge = clone.querySelector('.audit-action-badge');
    if (actionBadge) {
      const actionMeta = getAuditActionMeta(item.activity);
      actionBadge.textContent = actionMeta.label;
      actionBadge.classList.add(`audit-badge--${actionMeta.tone}`);
      actionBadge.title = item.activity || '';
    }

    // 4. Đối tượng
    populateEntityCell(clone.querySelector('.audit-entity-cell'), item);

    // 5. Mô tả tóm tắt
    const descEl = clone.querySelector('.audit-desc');
    if (descEl) descEl.textContent = item.description || '-';

    // 6. Thiết bị
    const deviceEl = clone.querySelector('.audit-device');
    if (deviceEl) deviceEl.textContent = item.deviceInfo || 'Không xác định';

    // 7. Địa chỉ IP
    const ipEl = clone.querySelector('.audit-ip');
    if (ipEl) ipEl.textContent = item.ipAddress || '-';

    // 8. Kết quả
    const statusBadge = clone.querySelector('.audit-status-badge');
    if (statusBadge) {
      const isFailed = String(item.status || '').toUpperCase() === 'FAILED';
      const label = translateAuditStatus(item.status || 'SUCCESS');
      statusBadge.textContent = isFailed ? `✕ ${label}` : `✓ ${label}`;
      statusBadge.classList.add(isFailed ? 'audit-badge--failed' : 'audit-badge--success');
    }

    // 9. Thao tác
    const viewBtn = clone.querySelector('.audit-view-btn');
    if (viewBtn) {
      viewBtn.href = `./system-log-detail.html?id=${encodeURIComponent(item.logId)}`;
    }

    fragment.appendChild(clone);
  });

  els.tbody.appendChild(fragment);
}

function updateSummaryText(meta, itemCount) {
  if (!els.summary) return;
  const total = Number(meta?.totalElements ?? 0);
  if (total === 0 || itemCount === 0) {
    els.summary.textContent = 'Hiển thị 0 - 0 trong tổng số 0 bản ghi';
    return;
  }
  const page = Number(meta?.page ?? 0);
  const size = Number(meta?.size ?? state.size);
  const from = page * size + 1;
  const to = from + itemCount - 1;
  els.summary.textContent = `Hiển thị ${from} - ${to} trong tổng số ${total} bản ghi`;
}

async function loadLogs() {
  if (state.fromDate && state.toDate && state.fromDate > state.toDate) {
    showToast('Ngày bắt đầu không được lớn hơn ngày kết thúc.', 'warning');
    return;
  }

  if (els.tbody) els.tbody.replaceChildren();
  setBoxState('Đang tải dữ liệu nhật ký hệ thống...', true);

  try {
    const pageData = await searchSystemLogs({
      page: state.page,
      size: state.size,
      fromDate: state.fromDate,
      toDate: state.toDate,
      actionGroup: state.actionGroup,
      actorId: state.actorId,
      entityType: state.entityType,
      keyword: state.keyword
    });

    const items = pageData?.result || pageData?.items || [];
    const meta = pageData?.meta || { page: state.page, size: state.size, totalElements: items.length, totalPages: 1 };

    renderRows(items);
    updateSummaryText(meta, items.length);

    renderPagination(els.pagination, meta, {
      currentPage: meta.page ?? state.page,
      showFirstLast: false,
      onPageChange: (nextPage) => {
        state.page = nextPage;
        loadLogs();
      }
    });
  } catch (err) {
    setBoxState('Không thể tải nhật ký hệ thống. Vui lòng thử lại.', true);
    showToast(translateMessage(err?.message, 'Lỗi tải nhật ký hệ thống.'), 'error');
  }
}

async function loadActorDropdown() {
  if (!els.actor) return;
  try {
    const data = await adminUserApi.listUsers({ page: 0, size: 100 });
    const users = data?.result || data?.items || [];
    users.forEach((user) => {
      const opt = document.createElement('option');
      opt.value = String(user.userId);
      const name = user.fullName || 'Người dùng';
      const email = user.email ? ` (${user.email})` : '';
      opt.textContent = `${name}${email}`;
      els.actor.appendChild(opt);
    });
  } catch {
    // Giữ nguyên tùy chọn mặc định "Tất cả người dùng" nếu danh sách user chưa tải được
  }
}

function bindEvents() {
  const handleFilterChange = () => {
    state.fromDate = els.fromDate?.value || '';
    state.toDate = els.toDate?.value || '';
    state.actionGroup = els.actionGroup?.value || 'ALL';
    state.actorId = els.actor?.value || '';
    state.entityType = els.entityType?.value || '';
    state.page = 0;
    loadLogs();
  };

  els.fromDate?.addEventListener('change', handleFilterChange);
  els.toDate?.addEventListener('change', handleFilterChange);
  els.actionGroup?.addEventListener('change', handleFilterChange);
  els.actor?.addEventListener('change', handleFilterChange);
  els.entityType?.addEventListener('change', handleFilterChange);

  const debouncedSearch = debounce(() => {
    state.keyword = els.keyword?.value?.trim() || '';
    state.page = 0;
    loadLogs();
  }, 300);

  els.keyword?.addEventListener('input', debouncedSearch);
  els.form?.addEventListener('submit', (e) => {
    e.preventDefault();
    debouncedSearch.cancel();
    state.keyword = els.keyword?.value?.trim() || '';
    state.page = 0;
    loadLogs();
  });

  els.pageSize?.addEventListener('change', () => {
    state.size = Number(els.pageSize.value) || 10;
    state.page = 0;
    loadLogs();
  });

  els.resetBtn?.addEventListener('click', () => {
    if (els.fromDate) els.fromDate.value = '';
    if (els.toDate) els.toDate.value = '';
    if (els.actionGroup) els.actionGroup.value = 'ALL';
    if (els.actor) els.actor.value = '';
    if (els.entityType) els.entityType.value = '';
    if (els.keyword) els.keyword.value = '';

    state.fromDate = '';
    state.toDate = '';
    state.actionGroup = 'ALL';
    state.actorId = '';
    state.entityType = '';
    state.keyword = '';
    state.page = 0;
    loadLogs();
  });
}

async function init() {
  const ok = await requireAdminAuth();
  if (!ok) return;

  await initCommonLayout();
  bindEvents();
  await Promise.all([loadActorDropdown(), loadLogs()]);
}

init();
