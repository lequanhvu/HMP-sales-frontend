/**
 * customer-debts.js — Khách hàng xem công nợ & lịch sử thanh toán của bản thân (Chỉ đọc)
 */

import { requireCustomerAuth } from '../auth/auth.guard.js';
import { initCommonLayout } from '../components/component-loader.js';
import { renderPagination } from '../components/pagination.js';
import { toast } from '../components/toast.js';
import { debtApi } from '../api/debt.api.js';
import { formatDateTime, formatVnd } from '../utils/format.js';
import { translatePaymentMethod } from '../utils/i18n.js';

const state = {
  page: 0,
  size: 10,
  isCompleted: ''
};

document.addEventListener('DOMContentLoaded', async () => {
  await initCommonLayout();
  const ok = await requireCustomerAuth();
  if (!ok) return;

  bindEvents();
  await loadMyDebts();
});

function bindEvents() {
  const tabs = document.querySelectorAll('.c-debts-tab');
  tabs.forEach(tab => {
    tab.addEventListener('click', () => {
      tabs.forEach(t => t.classList.remove('c-debts-tab--active'));
      tab.classList.add('c-debts-tab--active');
      state.isCompleted = tab.dataset.completed ?? '';
      state.page = 0;
      loadMyDebts();
    });
  });

  document.getElementById('c-debt-modal-close')?.addEventListener('click', () => {
    document.getElementById('c-debt-detail-modal')?.classList.remove('c-debt-modal-overlay--open');
  });
}

async function loadMyDebts() {
  const listEl = document.getElementById('c-debts-list');
  const emptyEl = document.getElementById('c-debts-empty');
  const paginationEl = document.getElementById('c-debts-pagination');

  try {
    const params = { page: state.page, size: state.size };
    if (state.isCompleted !== '') params.isCompleted = state.isCompleted;

    const pageData = await debtApi.getMyDebts(params);
    const items = pageData?.result || pageData?.content || [];
    const meta = pageData?.meta || { page: 0, size: state.size, totalElements: items.length, totalPages: 1 };

    if (!items.length) {
      if (listEl) listEl.replaceChildren();
      emptyEl?.classList.remove('hidden');
      renderPagination(paginationEl, { page: 0, totalPages: 0 }, { onPageChange: () => {} });
      return;
    }

    emptyEl?.classList.add('hidden');
    const template = document.getElementById('c-debt-card-template');
    const fragment = document.createDocumentFragment();

    items.forEach(debt => {
      const clone = template.content.cloneNode(true);
      clone.querySelector('.c-debt-card__code').textContent = `Công nợ #${debt.debtId} • Đơn hàng #${debt.orderId}`;
      clone.querySelector('.c-debt-card__date').textContent = `Ngày tạo: ${formatDateTime(debt.createdAt)}`;
      clone.querySelector('.c-debt-val-original').textContent = formatVnd(debt.originalAmount);
      clone.querySelector('.c-debt-val-paid').textContent = formatVnd(debt.paidAmount);
      clone.querySelector('.c-debt-val-remaining').textContent = formatVnd(debt.remainingAmount);

      const badge = clone.querySelector('.c-debt-badge');
      badge.textContent = debt.isCompleted
        ? `Đã tất toán (${formatDateTime(debt.completeAt)})`
        : 'Chưa tất toán';
      badge.className = `c-debt-badge ${debt.isCompleted ? 'c-debt-badge--done' : 'c-debt-badge--pending'}`;

      clone.querySelector('.c-debt-detail-btn').addEventListener('click', () => openDebtDetail(debt.debtId));
      fragment.appendChild(clone);
    });

    listEl.replaceChildren(fragment);

    renderPagination(paginationEl, meta, {
      onPageChange: (nextPage) => {
        state.page = nextPage;
        loadMyDebts();
      }
    });
  } catch (err) {
    toast.error(err.message || 'Không thể tải danh sách công nợ.');
  }
}

async function openDebtDetail(debtId) {
  try {
    const detail = await debtApi.getMyDebtDetail(debtId);
    document.getElementById('cd-modal-title').textContent = `Lịch sử thanh toán — Công nợ #${detail.debtId} (Đơn #${detail.orderId})`;
    document.getElementById('cd-modal-original').textContent = formatVnd(detail.originalAmount);
    document.getElementById('cd-modal-paid').textContent = formatVnd(detail.paidAmount);
    document.getElementById('cd-modal-remaining').textContent = formatVnd(detail.remainingAmount);

    const listEl = document.getElementById('cd-modal-payments');
    const template = document.getElementById('c-payment-item-template');
    const payments = detail.payments || [];

    if (!payments.length) {
      const p = document.createElement('p');
      p.className = 'c-payment-item__meta';
      p.textContent = 'Chưa có lịch sử thanh toán nào.';
      listEl.replaceChildren(p);
    } else {
      const fragment = document.createDocumentFragment();
      payments.forEach(pm => {
        const clone = template.content.cloneNode(true);
        clone.querySelector('.c-payment-item__amount').textContent = `+ ${formatVnd(pm.amount)}`;
        const methodText = pm.paymentMethod ? translatePaymentMethod(pm.paymentMethod) : 'Chưa rõ';
        clone.querySelector('.c-payment-item__meta').textContent =
          `${formatDateTime(pm.paymentDate)} • ${methodText}${pm.note ? ` • ${pm.note}` : ''}`;

        const proof = clone.querySelector('.c-payment-item__proof');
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

    document.getElementById('c-debt-detail-modal')?.classList.add('c-debt-modal-overlay--open');
  } catch (err) {
    toast.error(err.message || 'Không thể tải chi tiết công nợ.');
  }
}
