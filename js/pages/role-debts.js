/**
 * role-debts.js — Quản lý công nợ & lịch sử thanh toán dùng chung cho Admin & Manager
 */

import { requireStaffAuth } from '../auth/auth.guard.js';
import { initCommonLayout } from '../components/component-loader.js';
import { renderPagination } from '../components/pagination.js';
import { toast } from '../components/toast.js';
import { debtApi } from '../api/debt.api.js';
import { formatDateTime, formatVnd } from '../utils/format.js';
import { translatePaymentMethod } from '../utils/i18n.js';
import { debounce } from '../utils/debounce.js';
import { uploadSingleImageDirectToR2 } from '../utils/image-uploader.js';

const state = {
  page: 0,
  size: 10,
  isCompleted: '',
  keyword: '',
  updatedFrom: '',
  updatedTo: '',
  selectedDebt: null
};

document.addEventListener('DOMContentLoaded', async () => {
  await initCommonLayout();
  const user = await requireStaffAuth();
  if (!user) return;

  restoreFiltersFromUrl();
  bindEvents();
  await Promise.all([loadDebtStats(), loadDebts()]);
});

function restoreFiltersFromUrl() {
  const qs = new URLSearchParams(window.location.search);
  const page = Number(qs.get('page'));
  state.page = Number.isInteger(page) && page >= 0 ? page : 0;
  state.isCompleted = qs.get('isCompleted') ?? '';
  state.keyword = qs.get('keyword') ?? '';
  state.updatedFrom = qs.get('updatedFrom') ?? '';
  state.updatedTo = qs.get('updatedTo') ?? '';

  const searchInput = document.getElementById('debts-search-input');
  const updatedFromInput = document.getElementById('debts-updated-from');
  const updatedToInput = document.getElementById('debts-updated-to');
  if (searchInput) searchInput.value = state.keyword;
  if (updatedFromInput) updatedFromInput.value = state.updatedFrom;
  if (updatedToInput) updatedToInput.value = state.updatedTo;

  document.querySelectorAll('.debts-tab-btn').forEach(b => {
    b.classList.toggle('debts-tab-btn--active', (b.dataset.completed ?? '') === state.isCompleted);
  });
}

function syncFiltersToUrl() {
  const qs = new URLSearchParams();
  if (state.isCompleted !== '') qs.set('isCompleted', state.isCompleted);
  if (state.keyword) qs.set('keyword', state.keyword);
  if (state.updatedFrom) qs.set('updatedFrom', state.updatedFrom);
  if (state.updatedTo) qs.set('updatedTo', state.updatedTo);
  if (state.page > 0) qs.set('page', String(state.page));
  const query = qs.toString();
  const target = query ? `${window.location.pathname}?${query}` : window.location.pathname;
  window.history.replaceState(null, '', target);
}

function buildFilterParams() {
  const params = {};
  if (state.keyword) params.keyword = state.keyword;
  if (state.isCompleted !== '') params.isCompleted = state.isCompleted;
  if (state.updatedFrom) params.updatedFrom = state.updatedFrom;
  if (state.updatedTo) params.updatedTo = state.updatedTo;
  return params;
}

function refreshWithFilters() {
  syncFiltersToUrl();
  return Promise.all([loadDebtStats(), loadDebts()]);
}

function bindEvents() {
  const tabBtns = document.querySelectorAll('.debts-tab-btn');
  tabBtns.forEach(btn => {
    btn.addEventListener('click', () => {
      tabBtns.forEach(b => b.classList.remove('debts-tab-btn--active'));
      btn.classList.add('debts-tab-btn--active');
      state.isCompleted = btn.dataset.completed ?? '';
      state.page = 0;
      refreshWithFilters();
    });
  });

  const searchInput = document.getElementById('debts-search-input');
  const updatedFromInput = document.getElementById('debts-updated-from');
  const updatedToInput = document.getElementById('debts-updated-to');
  const searchBtn = document.getElementById('btn-debts-search');
  const resetBtn = document.getElementById('btn-debts-reset');

  if (searchInput) {
    searchInput.addEventListener('input', debounce(() => {
      state.keyword = searchInput.value.trim();
      state.page = 0;
      refreshWithFilters();
    }, 350));
    searchInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        applyDebtFilters();
      }
    });
  }

  searchBtn?.addEventListener('click', applyDebtFilters);

  resetBtn?.addEventListener('click', () => {
    if (searchInput) searchInput.value = '';
    if (updatedFromInput) updatedFromInput.value = '';
    if (updatedToInput) updatedToInput.value = '';
    state.keyword = '';
    state.updatedFrom = '';
    state.updatedTo = '';
    state.isCompleted = '';
    state.page = 0;
    tabBtns.forEach(b => {
      b.classList.toggle('debts-tab-btn--active', (b.dataset.completed ?? '') === '');
    });
    refreshWithFilters();
  });

  function applyDebtFilters() {
    state.keyword = searchInput ? searchInput.value.trim() : '';
    state.updatedFrom = updatedFromInput ? updatedFromInput.value : '';
    state.updatedTo = updatedToInput ? updatedToInput.value : '';
    state.page = 0;
    refreshWithFilters();
  }

  // Create Debt Modal
  document.getElementById('btn-open-create-debt')?.addEventListener('click', () => {
    document.getElementById('create-debt-form')?.reset();
    toggleModal('create-debt-modal', true);
  });
  document.getElementById('create-debt-close')?.addEventListener('click', () => toggleModal('create-debt-modal', false));
  document.getElementById('create-debt-cancel')?.addEventListener('click', () => toggleModal('create-debt-modal', false));
  document.getElementById('create-debt-form')?.addEventListener('submit', handleCreateDebt);

  // Detail & Payment Modal
  document.getElementById('debt-detail-close')?.addEventListener('click', () => toggleModal('debt-detail-modal', false));
  document.getElementById('debt-payment-form')?.addEventListener('submit', handleRecordPayment);
}

async function loadDebtStats() {
  try {
    const stats = await debtApi.getManagerDebtStats(buildFilterParams());
    setText('stat-total-debts', stats?.totalDebts ?? 0);
    setText('stat-pending-debts', stats?.pendingDebts ?? 0);
    setText('stat-completed-debts', stats?.completedDebts ?? 0);
    setText('stat-total-remaining-amount', formatVnd(stats?.totalRemainingAmount ?? 0));
  } catch (err) {
    console.warn('[role-debts] Lỗi tải thống kê công nợ:', err);
  }
}

async function loadDebts() {
  const tbody = document.getElementById('debts-table-body');
  const tableWrap = document.getElementById('debts-table-wrap');
  const emptyEl = document.getElementById('debts-empty');
  const metaEl = document.getElementById('debts-meta-text');
  const paginationEl = document.getElementById('debts-pagination');

  try {
    const params = { page: state.page, size: state.size, ...buildFilterParams() };

    const pageData = await debtApi.getManagerDebts(params);
    const items = pageData?.result || pageData?.content || [];
    const meta = pageData?.meta || { page: 0, size: state.size, totalElements: items.length, totalPages: 1 };

    if (!items.length) {
      if (tbody) tbody.replaceChildren();
      tableWrap?.classList.add('hidden');
      emptyEl?.classList.remove('hidden');
      if (metaEl) metaEl.textContent = 'Hiển thị 0 trong tổng số 0 công nợ';
      renderPagination(paginationEl, { page: 0, totalPages: 0 }, { onPageChange: () => {} });
      return;
    }

    tableWrap?.classList.remove('hidden');
    emptyEl?.classList.add('hidden');

    const template = document.getElementById('debt-row-template');
    const fragment = document.createDocumentFragment();
    const startIdx = meta.page * meta.size;

    items.forEach((debt, idx) => {
      const clone = template.content.cloneNode(true);
      clone.querySelector('.debts-row__stt').textContent = String(startIdx + idx + 1);
      clone.querySelector('.debts-row__id').textContent = `#${debt.debtId}`;

      const orderLink = clone.querySelector('.debts-table__order-link');
      orderLink.textContent = `#${debt.orderId}`;
      orderLink.href = `./order-detail.html?id=${encodeURIComponent(debt.orderId)}`;

      clone.querySelector('.debts-row__customer').textContent = debt.customerName || 'Khách hàng';
      clone.querySelector('.debts-row__phone').textContent = debt.customerPhone || '-';
      clone.querySelector('.debts-row__original').textContent = formatMoneyPlain(debt.originalAmount);
      clone.querySelector('.debts-table__paid').textContent = formatMoneyPlain(debt.paidAmount);
      clone.querySelector('.debts-table__remaining').textContent = formatMoneyPlain(debt.remainingAmount);
      clone.querySelector('.debts-row__updated').textContent = formatDateTime(debt.updatedAt || debt.createdAt);

      const badge = clone.querySelector('.debts-badge');
      badge.textContent = debt.isCompleted ? 'Đã tất toán' : 'Chưa tất toán';
      badge.className = `debts-badge ${debt.isCompleted ? 'debts-badge--completed' : 'debts-badge--pending'}`;

      const detailLink = clone.querySelector('.debts-row__detail-link');
      if (detailLink) {
        detailLink.href = `./debt-detail.html?id=${encodeURIComponent(debt.debtId)}`;
      }
      fragment.appendChild(clone);
    });

    tbody.replaceChildren(fragment);

    if (metaEl) {
      metaEl.textContent = `Hiển thị ${startIdx + 1} - ${startIdx + items.length} trong tổng số ${meta.totalElements} công nợ`;
    }

    renderPagination(paginationEl, meta, {
      showFirstLast: true,
      onPageChange: (nextPage) => {
        state.page = nextPage;
        syncFiltersToUrl();
        loadDebts();
      }
    });
  } catch (err) {
    toast.error(err.message || 'Không thể tải danh sách công nợ.');
  }
}

async function openDebtDetail(debtId) {
  try {
    const detail = await debtApi.getManagerDebtDetail(debtId);
    state.selectedDebt = detail;
    renderDebtDetailModal(detail);
    toggleModal('debt-detail-modal', true);
  } catch (err) {
    toast.error(err.message || 'Không thể tải chi tiết công nợ.');
  }
}

function renderDebtDetailModal(detail) {
  setText('dd-title', `Công nợ #${detail.debtId} (Đơn #${detail.orderId})`);
  setText('dd-original', formatVnd(detail.originalAmount));
  setText('dd-paid', formatVnd(detail.paidAmount));
  setText('dd-remaining', formatVnd(detail.remainingAmount));

  const form = document.getElementById('debt-payment-form');
  form?.classList.toggle('hidden', Boolean(detail.isCompleted));
  if (!detail.isCompleted) {
    const amountInput = document.getElementById('dd-pay-amount');
    if (amountInput) {
      amountInput.value = String(detail.remainingAmount);
      amountInput.max = String(detail.remainingAmount);
    }
    document.getElementById('dd-pay-note').value = '';
    document.getElementById('dd-pay-image').value = '';
  }

  const listEl = document.getElementById('dd-payments-list');
  const template = document.getElementById('debt-payment-item-template');
  if (!listEl || !template) return;

  const payments = detail.payments || [];
  if (!payments.length) {
    const p = document.createElement('p');
    p.className = 'debts-payment-item__meta';
    p.textContent = 'Chưa có lịch sử thanh toán.';
    listEl.replaceChildren(p);
    return;
  }

  const fragment = document.createDocumentFragment();
  payments.forEach(pm => {
    const clone = template.content.cloneNodeNode ? template.content.cloneNode(true) : template.content.cloneNode(true);
    clone.querySelector('.debts-payment-item__amount').textContent = `+ ${formatVnd(pm.amount)}`;
    const methodText = pm.paymentMethod ? translatePaymentMethod(pm.paymentMethod) : 'Chưa rõ';
    clone.querySelector('.debts-payment-item__meta').textContent =
      `${formatDateTime(pm.paymentDate)} • ${methodText}${pm.note ? ` • ${pm.note}` : ''}`;

    const proof = clone.querySelector('.debts-payment-item__proof');
    if (pm.imageEvidence) {
      proof.href = pm.imageEvidence;
      proof.classList.remove('hidden');
    } else {
      proof.classList.add('hidden');
    }
    fragment.appendChild(clone);
  });
  listEl.replaceChildren(fragment);
}

async function handleCreateDebt(e) {
  e.preventDefault();
  const orderId = Number(document.getElementById('cd-order-id').value);
  const original = document.getElementById('cd-original-amount').value;
  const paid = Number(document.getElementById('cd-paid-amount').value || 0);
  const method = document.getElementById('cd-payment-method').value;
  const note = document.getElementById('cd-note').value.trim();
  const file = document.getElementById('cd-image').files?.[0];

  const payload = {
    orderId,
    paidAmount: paid
  };
  if (original) payload.originalAmount = Number(original);

  try {
    if (paid > 0) {
      if (method) payload.paymentMethod = method;
      if (note) payload.note = note;
      if (file) {
        toast.info('Đang nén và tải ảnh chứng từ lên...');
        payload.imageEvidence = await uploadSingleImageDirectToR2(file, 'debts');
      }
    }

    await debtApi.createDebt(payload);
    toggleModal('create-debt-modal', false);
    toast.success('Khởi tạo công nợ thành công.');
    await Promise.all([loadDebtStats(), loadDebts()]);
  } catch (err) {
    toast.error(err.message || 'Không thể khởi tạo công nợ.');
  }
}

async function handleRecordPayment(e) {
  e.preventDefault();
  if (!state.selectedDebt) return;

  const payload = {
    amount: Number(document.getElementById('dd-pay-amount').value),
    paymentMethod: document.getElementById('dd-pay-method').value
  };
  const note = document.getElementById('dd-pay-note').value.trim();
  if (note) payload.note = note;
  const file = document.getElementById('dd-pay-image').files?.[0];

  try {
    if (file) {
      toast.info('Đang nén và tải ảnh chứng từ lên...');
      payload.imageEvidence = await uploadSingleImageDirectToR2(file, 'debts');
    }
    const updated = await debtApi.recordDebtPayment(state.selectedDebt.debtId, payload);
    state.selectedDebt = updated;
    renderDebtDetailModal(updated);
    toast.success('Ghi nhận thanh toán công nợ thành công.');
    await Promise.all([loadDebtStats(), loadDebts()]);
  } catch (err) {
    toast.error(err.message || 'Không thể ghi nhận thanh toán.');
  }
}

function toggleModal(id, open) {
  document.getElementById(id)?.classList.toggle('debts-modal-overlay--open', open);
}

function setText(id, val) {
  const el = document.getElementById(id);
  if (el) el.textContent = String(val);
}

function formatMoneyPlain(amount) {
  return new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 0 }).format(amount || 0);
}
