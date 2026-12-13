/**
 * customer-debts.js — Khách hàng xem công nợ & lịch sử thanh toán của bản thân (đồng bộ giao diện Admin, Chỉ đọc)
 */

import { requireCustomerAuth } from '../auth/auth.guard.js';
import { initCommonLayout } from '../components/component-loader.js';
import { renderPagination } from '../components/pagination.js';
import { toast } from '../components/toast.js';
import { debtApi } from '../api/debt.api.js';
import { formatDateTime } from '../utils/format.js';
import { debounce } from '../utils/debounce.js';

const state = {
  page: 0,
  size: 10,
  isCompleted: '',
  orderId: '',
  updatedFrom: '',
  updatedTo: ''
};

document.addEventListener('DOMContentLoaded', async () => {
  await initCommonLayout();
  const ok = await requireCustomerAuth();
  if (!ok) return;

  bindEvents();
  await Promise.all([loadDebtStats(), loadMyDebts()]);
});

function bindEvents() {
  const tabBtns = document.querySelectorAll('.debts-tab-btn');
  tabBtns.forEach(btn => {
    btn.addEventListener('click', () => {
      tabBtns.forEach(b => b.classList.remove('debts-tab-btn--active'));
      btn.classList.add('debts-tab-btn--active');
      state.isCompleted = btn.dataset.completed ?? '';
      state.page = 0;
      loadMyDebts();
    });
  });

  const orderInput = document.getElementById('debts-order-search-input');
  const updatedFromInput = document.getElementById('debts-updated-from');
  const updatedToInput = document.getElementById('debts-updated-to');
  const searchBtn = document.getElementById('btn-debts-search');
  const resetBtn = document.getElementById('btn-debts-reset');

  if (orderInput) {
    orderInput.addEventListener('input', debounce(() => {
      state.orderId = normalizeOrderIdInput(orderInput.value);
      state.page = 0;
      loadMyDebts();
    }, 350));
    orderInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        applyDebtFilters();
      }
    });
  }

  searchBtn?.addEventListener('click', applyDebtFilters);

  resetBtn?.addEventListener('click', () => {
    if (orderInput) orderInput.value = '';
    if (updatedFromInput) updatedFromInput.value = '';
    if (updatedToInput) updatedToInput.value = '';
    state.orderId = '';
    state.updatedFrom = '';
    state.updatedTo = '';
    state.isCompleted = '';
    state.page = 0;
    tabBtns.forEach(b => {
      b.classList.toggle('debts-tab-btn--active', (b.dataset.completed ?? '') === '');
    });
    loadMyDebts();
  });

  function applyDebtFilters() {
    state.orderId = normalizeOrderIdInput(orderInput ? orderInput.value : '');
    state.updatedFrom = updatedFromInput ? updatedFromInput.value : '';
    state.updatedTo = updatedToInput ? updatedToInput.value : '';
    state.page = 0;
    loadMyDebts();
  }
}

/**
 * Nạp 3 chỉ số thống kê công nợ của khách hàng (Tổng, Chưa tất toán, Đã tất toán).
 */
async function loadDebtStats() {
  try {
    const [allRes, pendingRes, completedRes] = await Promise.all([
      debtApi.getMyDebts({ size: 1 }),
      debtApi.getMyDebts({ isCompleted: false, size: 1 }),
      debtApi.getMyDebts({ isCompleted: true, size: 1 })
    ]);
    setText('stat-total-debts', allRes?.meta?.totalElements ?? 0);
    setText('stat-pending-debts', pendingRes?.meta?.totalElements ?? 0);
    setText('stat-completed-debts', completedRes?.meta?.totalElements ?? 0);
  } catch (err) {
    console.warn('[customer-debts] Lỗi tải thống kê công nợ:', err);
  }
}

/**
 * Tải danh sách công nợ của chính khách hàng theo bộ lọc và phân trang hiện tại.
 */
async function loadMyDebts() {
  const tbody = document.getElementById('debts-table-body');
  const tableWrap = document.getElementById('debts-table-wrap');
  const emptyEl = document.getElementById('debts-empty');
  const metaEl = document.getElementById('debts-meta-text');
  const paginationEl = document.getElementById('debts-pagination');

  try {
    const params = { page: state.page, size: state.size };
    if (state.orderId) params.orderId = state.orderId;
    if (state.isCompleted !== '') params.isCompleted = state.isCompleted;
    if (state.updatedFrom) params.updatedFrom = state.updatedFrom;
    if (state.updatedTo) params.updatedTo = state.updatedTo;

    const pageData = await debtApi.getMyDebts(params);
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
        loadMyDebts();
      }
    });
  } catch (err) {
    toast.error(err.message || 'Không thể tải danh sách công nợ.');
  }
}

function normalizeOrderIdInput(raw) {
  const digits = String(raw || '').replace(/[^\d]/g, '').trim();
  return digits ? Number(digits) : '';
}

function setText(id, value) {
  const el = document.getElementById(id);
  if (el) el.textContent = String(value);
}

function formatMoneyPlain(amount) {
  if (amount === null || amount === undefined || Number.isNaN(Number(amount))) return '0';
  return new Intl.NumberFormat('vi-VN').format(Number(amount));
}
