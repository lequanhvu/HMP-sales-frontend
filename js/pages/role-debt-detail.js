/**
 * role-debt-detail.js — Trang Chi tiết & Cập nhật Công nợ (Admin & Manager)
 * Cột trái: Bảng item đơn hàng + Lịch sử thanh toán & Công nợ
 * Cột phải: Thông tin khách hàng & giao nhận + Lịch sử cập nhật tiến độ đơn hàng
 */

import { requireStaffAuth } from '../auth/auth.guard.js';
import { initCommonLayout } from '../components/component-loader.js';
import { toast } from '../components/toast.js';
import { debtApi } from '../api/debt.api.js';
import { orderApi } from '../api/order.api.js';
import { formatDateTime } from '../utils/format.js';
import { uploadSingleImageDirectToR2 } from '../utils/image-uploader.js';
import {
  translateOrderStatus,
  translatePaymentMethod
} from '../utils/i18n.js';

let currentDebtId = null;
let currentDebt = null;
let editingPayment = null;

document.addEventListener('DOMContentLoaded', async () => {
  await initCommonLayout();
  const user = await requireStaffAuth();
  if (!user) return;

  const params = new URLSearchParams(window.location.search);
  currentDebtId = params.get('id');
  if (!currentDebtId) {
    toast.error('Không tìm thấy mã công nợ trên URL.');
    return;
  }

  bindEvents();
  await loadDebtAndOrder();
});

function bindEvents() {
  document.getElementById('btn-open-record-payment')?.addEventListener('click', openPaymentModal);
  document.getElementById('payment-modal-close')?.addEventListener('click', () => toggleModal('record-payment-modal', false));
  document.getElementById('payment-modal-cancel')?.addEventListener('click', () => toggleModal('record-payment-modal', false));
  document.getElementById('record-payment-form')?.addEventListener('submit', handleRecordPaymentSubmit);

  document.getElementById('edit-payment-modal-close')?.addEventListener('click', () => toggleModal('edit-payment-modal', false));
  document.getElementById('edit-payment-modal-cancel')?.addEventListener('click', () => toggleModal('edit-payment-modal', false));
  document.getElementById('edit-payment-form')?.addEventListener('submit', handleEditPaymentSubmit);
}

async function loadDebtAndOrder() {
  try {
    currentDebt = await debtApi.getManagerDebtDetail(currentDebtId);
    renderDebtInfo(currentDebt);

    const order = await orderApi.getManagerOrderById(currentDebt.orderId);
    renderOrderItems(order);
    renderCustomerAndDelivery(currentDebt, order);
    renderOrderHistory(order.statusHistory || []);
  } catch (err) {
    toast.error(err.message || 'Không thể tải chi tiết công nợ.');
  }
}

function renderDebtInfo(debt) {
  setText('dd-title', `Chi tiết công nợ #${debt.debtId}`);
  setText('dd-meta', `Đơn hàng #${debt.orderId} • Tạo lúc: ${formatDateTime(debt.createdAt)} • Cập nhật: ${formatDateTime(debt.updatedAt || debt.createdAt)}`);

  const badge = document.getElementById('dd-status-badge');
  if (badge) {
    badge.textContent = debt.isCompleted ? 'Đã tất toán' : 'Chưa tất toán';
    badge.className = `order-badge ${debt.isCompleted ? 'badge--success' : 'badge--warning'}`;
  }

  const payBtn = document.getElementById('btn-open-record-payment');
  payBtn?.classList.toggle('hidden', Boolean(debt.isCompleted));

  setText('dd-debt-original', formatMoneyPlain(debt.originalAmount));
  setText('dd-debt-paid', formatMoneyPlain(debt.paidAmount));
  setText('dd-debt-remaining', formatMoneyPlain(debt.remainingAmount));

  const listEl = document.getElementById('dd-payments-list');
  const emptyEl = document.getElementById('dd-payments-empty');
  const template = document.getElementById('dd-payment-item-template');
  if (!listEl || !template) return;

  const payments = debt.payments || [];
  if (!payments.length) {
    listEl.replaceChildren();
    emptyEl?.classList.remove('hidden');
    return;
  }

  emptyEl?.classList.add('hidden');
  const fragment = document.createDocumentFragment();
  payments.forEach(pm => {
    const clone = template.content.cloneNode(true);
    clone.querySelector('.od-payment-item__amount').textContent = `+ ${formatMoneyPlain(pm.amount)}`;
    const methodLabel = pm.paymentMethod ? translatePaymentMethod(pm.paymentMethod) : 'Chưa rõ';
    clone.querySelector('.od-payment-item__meta').textContent =
      `${formatDateTime(pm.paymentDate)} • ${methodLabel}${pm.note ? ` • ${pm.note}` : ''}`;

    const proofLink = clone.querySelector('.od-payment-item__proof');
    if (pm.imageEvidence) {
      proofLink.href = pm.imageEvidence;
      proofLink.classList.remove('hidden');
    } else {
      proofLink.classList.add('hidden');
    }
    clone.querySelector('.od-payment-item__edit')?.addEventListener('click', () => openEditPaymentModal(pm));
    fragment.appendChild(clone);
  });
  listEl.replaceChildren(fragment);
}

function renderOrderItems(order) {
  const tbody = document.getElementById('dd-items-body');
  const template = document.getElementById('dd-item-row-template');
  if (!tbody || !template) return;

  const fragment = document.createDocumentFragment();
  (order.items || []).forEach((item, idx) => {
    const clone = template.content.cloneNode(true);
    clone.querySelector('.od-item__stt').textContent = String(idx + 1);
    clone.querySelector('.od-item__name').textContent = item.productName || '-';

    const specParts = [];
    if (item.variantName) specParts.push(item.variantName);
    if (item.color) specParts.push(`Màu ${item.color}`);
    if (item.size) specParts.push(`dài ${item.size}m`);
    if (item.dimensions) specParts.push(item.dimensions);
    clone.querySelector('.od-item__specs').textContent = specParts.join(', ') || '-';

    clone.querySelector('.od-item__unit').textContent = item.unit || '-';
    clone.querySelector('.od-item__qty').textContent = String(item.quantity ?? 0);
    clone.querySelector('.od-item__unit-price').textContent = item.unitPrice != null ? formatMoneyPlain(item.unitPrice) : 'Chưa tính';
    clone.querySelector('.od-item__discount').textContent = formatMoneyPlain(item.discountAmount ?? 0);
    clone.querySelector('.od-item__total').textContent = item.totalPrice != null ? formatMoneyPlain(item.totalPrice) : 'Chưa tính';
    fragment.appendChild(clone);
  });

  tbody.replaceChildren(fragment);

  setText('dd-subtotal-display', order.subtotalAmount != null ? formatMoneyPlain(order.subtotalAmount) : 'Chưa tính');
  setText('dd-discount-display', order.discountAmount ? `-${formatMoneyPlain(order.discountAmount)}` : '0');
  setText('dd-total-display', order.totalAmount != null ? formatMoneyPlain(order.totalAmount) : 'Chưa tính');
}

function renderCustomerAndDelivery(debt, order) {
  setText('dd-customer-name', debt.customerName || order.receiverName || '-');
  setText('dd-customer-phone', debt.customerPhone || order.receiverPhone || '-');
  setText('dd-receiver-name', order.receiverName || '-');
  setText('dd-receiver-phone', order.receiverPhone || '-');
  setText('dd-shipping-address', order.shippingAddress || '-');
  setText('dd-customer-note', order.note || 'Không có');
}

function renderOrderHistory(histories) {
  const container = document.getElementById('dd-history-list');
  const template = document.getElementById('dd-history-item-template');
  if (!container || !template) return;

  if (!histories.length) {
    const p = document.createElement('p');
    p.className = 'od-payment-item__meta';
    p.textContent = 'Chưa có lịch sử chuyển trạng thái.';
    container.replaceChildren(p);
    return;
  }

  const fragment = document.createDocumentFragment();
  histories.forEach(item => {
    const clone = template.content.cloneNode(true);
    const fromLabel = item.fromStatus ? translateOrderStatus(item.fromStatus) : 'Khởi tạo';
    const toLabel = translateOrderStatus(item.toStatus);
    clone.querySelector('.od-timeline-item__title').textContent = `${fromLabel} → ${toLabel}`;
    clone.querySelector('.od-timeline-item__time').textContent = formatDateTime(item.createdAt);
    clone.querySelector('.od-timeline-item__reason').textContent = item.reason || '';
    fragment.appendChild(clone);
  });
  container.replaceChildren(fragment);
}

function openPaymentModal() {
  document.getElementById('rp-amount').value = currentDebt?.remainingAmount || '';
  document.getElementById('rp-amount').max = currentDebt?.remainingAmount || '';
  document.getElementById('rp-payment-method').value = 'BANK_TRANSFER';
  document.getElementById('rp-note').value = '';
  document.getElementById('rp-image').value = '';
  toggleModal('record-payment-modal', true);
}

async function handleRecordPaymentSubmit(e) {
  e.preventDefault();
  if (!currentDebt) return;

  const payload = {
    amount: Number(document.getElementById('rp-amount').value),
    paymentMethod: document.getElementById('rp-payment-method').value
  };
  const note = document.getElementById('rp-note').value.trim();
  if (note) payload.note = note;
  const file = document.getElementById('rp-image').files?.[0];

  try {
    if (file) {
      toast.info('Đang nén và tải ảnh chứng từ lên...');
      payload.imageEvidence = await uploadSingleImageDirectToR2(file, 'debts');
    }
    currentDebt = await debtApi.recordDebtPayment(currentDebt.debtId, payload);
    toggleModal('record-payment-modal', false);
    renderDebtInfo(currentDebt);
    toast.success('Ghi nhận thanh toán công nợ thành công.');
  } catch (err) {
    toast.error(err.message || 'Không thể ghi nhận thanh toán.');
  }
}

function openEditPaymentModal(payment) {
  if (!currentDebt || !payment) return;
  editingPayment = payment;

  const maxAllowed = (currentDebt.remainingAmount || 0) + (payment.amount || 0);
  const amountInput = document.getElementById('ep-amount');
  if (amountInput) {
    amountInput.value = payment.amount || '';
    amountInput.max = maxAllowed > 0 ? maxAllowed : '';
  }
  document.getElementById('ep-payment-method').value = payment.paymentMethod || 'BANK_TRANSFER';
  document.getElementById('ep-note').value = payment.note || '';
  document.getElementById('ep-image').value = '';
  toggleModal('edit-payment-modal', true);
}

async function handleEditPaymentSubmit(e) {
  e.preventDefault();
  if (!currentDebt || !editingPayment) return;

  const payload = {
    amount: Number(document.getElementById('ep-amount').value),
    paymentMethod: document.getElementById('ep-payment-method').value,
    note: document.getElementById('ep-note').value.trim()
  };
  const file = document.getElementById('ep-image').files?.[0];

  try {
    if (file) {
      toast.info('Đang nén và tải ảnh chứng từ lên...');
      payload.imageEvidence = await uploadSingleImageDirectToR2(file, 'debts');
    }
    currentDebt = await debtApi.updateDebtPayment(currentDebt.debtId, editingPayment.paymentId, payload);
    editingPayment = null;
    toggleModal('edit-payment-modal', false);
    renderDebtInfo(currentDebt);
    toast.success('Cập nhật giao dịch thanh toán thành công.');
  } catch (err) {
    toast.error(err.message || 'Không thể cập nhật giao dịch thanh toán.');
  }
}

function toggleModal(id, open) {
  document.getElementById(id)?.classList.toggle('od-modal-overlay--open', open);
}

function setText(id, val) {
  const el = document.getElementById(id);
  if (el) el.textContent = String(val);
}

function formatMoneyPlain(amount) {
  return new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 0 }).format(amount || 0);
}
