/**
 * role-order-detail.js — Chi tiết đơn hàng (chỉ đọc), phê duyệt/chuyển trạng thái & công nợ
 */

import { requireStaffAuth } from '../auth/auth.guard.js';
import { initCommonLayout } from '../components/component-loader.js';
import { showConfirmModal } from '../components/confirm-modal.js';
import { toast } from '../components/toast.js';
import { orderApi } from '../api/order.api.js';
import { debtApi } from '../api/debt.api.js';
import { formatDateTime } from '../utils/format.js';
import {
  getStatusBadgeClass,
  translateDeliveryMethod,
  translateOrderStatus,
  translatePaymentMethod
} from '../utils/i18n.js';

const NEXT_STATUS_MAP = {
  CONFIRMED: { status: 'PROCESSING', label: 'Bắt đầu xử lý' },
  PROCESSING: { status: 'SHIPPING', label: 'Giao hàng' },
  SHIPPING: { status: 'COMPLETED', label: 'Hoàn thành đơn' }
};

let currentOrderId = null;
let currentOrder = null;
let currentDebt = null;
let editingPayment = null;
let pendingModalMode = null;

document.addEventListener('DOMContentLoaded', async () => {
  await initCommonLayout();
  const user = await requireStaffAuth();
  if (!user) return;

  const params = new URLSearchParams(window.location.search);
  currentOrderId = params.get('id');
  if (!currentOrderId) {
    toast.error('Không tìm thấy mã đơn hàng trên URL.');
    return;
  }

  bindEvents();
  await loadOrderAndDebt();
});

function bindEvents() {
  document.getElementById('btn-confirm-order')?.addEventListener('click', handleConfirmOrder);
  document.getElementById('btn-next-status')?.addEventListener('click', () => openReasonModal('NEXT_STATUS'));
  document.getElementById('btn-cancel-order')?.addEventListener('click', () => openReasonModal('CANCEL'));
  document.getElementById('btn-undo-cancel')?.addEventListener('click', handleUndoCancel);

  document.getElementById('reason-modal-close')?.addEventListener('click', closeReasonModal);
  document.getElementById('reason-modal-cancel')?.addEventListener('click', closeReasonModal);
  document.getElementById('reason-modal-submit')?.addEventListener('click', handleReasonModalSubmit);

  document.getElementById('btn-open-create-debt')?.addEventListener('click', openCreateDebtModal);
  document.getElementById('create-debt-close')?.addEventListener('click', () => toggleModal('create-debt-modal', false));
  document.getElementById('create-debt-cancel')?.addEventListener('click', () => toggleModal('create-debt-modal', false));
  document.getElementById('create-debt-form')?.addEventListener('submit', handleCreateDebtSubmit);

  document.getElementById('btn-open-record-payment')?.addEventListener('click', openPaymentModal);
  document.getElementById('payment-modal-close')?.addEventListener('click', () => toggleModal('record-payment-modal', false));
  document.getElementById('payment-modal-cancel')?.addEventListener('click', () => toggleModal('record-payment-modal', false));
  document.getElementById('record-payment-form')?.addEventListener('submit', handleRecordPaymentSubmit);

  document.getElementById('edit-payment-modal-close')?.addEventListener('click', () => toggleModal('edit-payment-modal', false));
  document.getElementById('edit-payment-modal-cancel')?.addEventListener('click', () => toggleModal('edit-payment-modal', false));
  document.getElementById('edit-payment-form')?.addEventListener('submit', handleEditPaymentSubmit);
}

async function loadOrderAndDebt() {
  try {
    currentOrder = await orderApi.getManagerOrderById(currentOrderId);
    renderOrderDetail(currentOrder);
    await loadOrderDebt();
  } catch (err) {
    toast.error(err.message || 'Không thể tải chi tiết đơn hàng.');
  }
}

async function loadOrderDebt() {
  try {
    currentDebt = await debtApi.getDebtByOrderId(currentOrder.orderId);
    renderDebtSection(currentDebt);
  } catch {
    currentDebt = null;
    renderDebtSection(null);
  }
}

function renderOrderDetail(order) {
  setText('od-title', `Chi tiết đơn hàng #${order.orderId}`);
  setText('od-created-meta', `Ngày đặt: ${formatDateTime(order.createdAt)}`);
  setText('od-step-created', formatDateTime(order.createdAt));

  const badge = document.getElementById('od-status-badge');
  if (badge) {
    badge.textContent = translateOrderStatus(order.status);
    badge.className = `order-badge ${getStatusBadgeClass(order.status)}`;
  }

  const printLink = document.getElementById('btn-print-order');
  if (printLink) {
    printLink.href = `../common/invoice-print.html?id=${encodeURIComponent(order.orderId)}&scope=staff`;
  }

  renderStepper(order);
  renderActionButtons(order);
  renderItemsTable(order);
  renderDeliveryInfo(order);
  renderStatusHistory(order.statusHistory || []);
}

function renderStepper(order) {
  const steps = ['PENDING', 'CONFIRMED', 'PROCESSING', 'COMPLETED'];
  const statusOrder = {
    PENDING: 0,
    CONFIRMED: 1,
    PROCESSING: 2,
    SHIPPING: 2,
    COMPLETED: 3,
    CANCELLED: -1
  };
  const currentRank = statusOrder[order.status] ?? -1;

  steps.forEach((stepKey, idx) => {
    const el = document.querySelector(`.od-step[data-step="${stepKey}"]`);
    if (!el) return;
    el.classList.remove('od-step--done', 'od-step--current');
    if (currentRank > idx) {
      el.classList.add('od-step--done');
    } else if (currentRank === idx) {
      el.classList.add('od-step--current');
    }
  });
}

function renderActionButtons(order) {
  const editLink = document.getElementById('btn-go-edit');
  const confirmBtn = document.getElementById('btn-confirm-order');
  const nextBtn = document.getElementById('btn-next-status');
  const cancelBtn = document.getElementById('btn-cancel-order');
  const undoBtn = document.getElementById('btn-undo-cancel');

  const isPending = order.status === 'PENDING';
  const canCancel = ['PENDING', 'CONFIRMED', 'PROCESSING', 'SHIPPING'].includes(order.status);
  const nextInfo = NEXT_STATUS_MAP[order.status];

  if (editLink) {
    editLink.classList.toggle('hidden', !isPending);
    editLink.href = `./order-edit.html?id=${encodeURIComponent(order.orderId)}`;
  }

  if (confirmBtn) {
    confirmBtn.classList.toggle('hidden', !isPending);
    confirmBtn.disabled = order.totalAmount === null || order.totalAmount === undefined;
  }

  if (nextBtn) {
    nextBtn.classList.toggle('hidden', !nextInfo);
    if (nextInfo) nextBtn.textContent = nextInfo.label;
  }

  cancelBtn?.classList.toggle('hidden', !canCancel);
  undoBtn?.classList.toggle('hidden', order.status !== 'CANCELLED');
}

function renderItemsTable(order) {
  const tbody = document.getElementById('od-items-body');
  const template = document.getElementById('od-item-row-template');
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

  setText('od-subtotal-display', order.subtotalAmount != null ? formatMoneyPlain(order.subtotalAmount) : 'Chưa tính');
  const discountVal = order.discountAmount ? `-${formatMoneyPlain(order.discountAmount)}` : '0';
  setText('od-discount-display', discountVal);
  setText('od-total-display', order.totalAmount != null ? formatMoneyPlain(order.totalAmount) : 'Chưa tính');
}

function handleConfirmOrder() {
  showConfirmModal({
    title: 'Phê duyệt đơn hàng',
    message: `Xác nhận chốt tổng tiền ${formatMoneyPlain(currentOrder.totalAmount)} cho đơn #${currentOrder.orderId}?`,
    confirmText: 'Phê duyệt',
    type: 'primary',
    onConfirm: async () => {
      try {
        currentOrder = await orderApi.confirmManagerOrder(currentOrderId);
        renderOrderDetail(currentOrder);
        toast.success('Phê duyệt đơn hàng thành công.');
      } catch (err) {
        toast.error(err.message || 'Không thể phê duyệt đơn hàng.');
      }
    }
  });
}

function handleUndoCancel() {
  showConfirmModal({
    title: 'Hoàn tác hủy đơn hàng',
    message: `Khôi phục đơn hàng #${currentOrder.orderId} về trạng thái trước khi hủy?`,
    confirmText: 'Hoàn tác',
    type: 'primary',
    icon: 'restore',
    onConfirm: async () => {
      try {
        currentOrder = await orderApi.undoCancelManagerOrder(currentOrderId);
        renderOrderDetail(currentOrder);
        toast.success('Hoàn tác hủy đơn hàng thành công.');
      } catch (err) {
        toast.error(err.message || 'Không thể hoàn tác hủy đơn hàng.');
      }
    }
  });
}

function openReasonModal(mode) {
  pendingModalMode = mode;
  const titleEl = document.getElementById('reason-modal-title');
  const inputEl = document.getElementById('reason-modal-input');
  if (inputEl) inputEl.value = '';
  if (titleEl) {
    titleEl.textContent = mode === 'CANCEL'
      ? `Hủy đơn hàng #${currentOrder.orderId}`
      : `${NEXT_STATUS_MAP[currentOrder.status]?.label || 'Cập nhật trạng thái'} #${currentOrder.orderId}`;
  }
  toggleModal('reason-modal', true);
}

function closeReasonModal() {
  pendingModalMode = null;
  toggleModal('reason-modal', false);
}

async function handleReasonModalSubmit() {
  const reason = document.getElementById('reason-modal-input')?.value?.trim() || '';
  try {
    if (pendingModalMode === 'CANCEL') {
      currentOrder = await orderApi.cancelManagerOrder(currentOrderId, reason);
      toast.success('Đã hủy đơn hàng.');
    } else if (pendingModalMode === 'NEXT_STATUS') {
      const next = NEXT_STATUS_MAP[currentOrder.status];
      if (!next) return;
      currentOrder = await orderApi.updateManagerOrderStatus(currentOrderId, next.status, reason);
      toast.success('Cập nhật trạng thái đơn hàng thành công.');
    }
    closeReasonModal();
    renderOrderDetail(currentOrder);
  } catch (err) {
    toast.error(err.message || 'Thao tác thất bại.');
  }
}

function renderDeliveryInfo(order) {
  const creator = order.createdBy || order.customer;
  const creatorText = creator
    ? [creator.fullName || creator.email, creator.phone || creator.email].filter(Boolean).join(' • ')
    : '-';
  setText('od-created-by', creatorText);
  setText('od-customer-name', order.customer?.fullName || order.receiverName || '-');
  setText('od-customer-phone', order.customer?.phone || order.receiverPhone || '-');
  setText('od-receiver-name', order.receiverName || '-');
  setText('od-receiver-phone', order.receiverPhone || '-');
  const methodText = translateDeliveryMethod(order.deliveryMethod || 'SHIPPING');
  const distanceText = order.deliveryDistanceKm != null ? ` (${order.deliveryDistanceKm} km)` : '';
  setText('od-delivery-method', `${methodText}${distanceText}`);
  setText('od-shipping-address', order.shippingAddress || '-');
  setText('od-customer-note', order.note || 'Không có');
}

function renderStatusHistory(histories) {
  const container = document.getElementById('od-history-list');
  const template = document.getElementById('od-history-item-template');
  if (!container || !template) return;

  if (!histories.length) {
    const empty = document.createElement('p');
    empty.className = 'od-payment-item__meta';
    empty.textContent = 'Chưa có lịch sử chuyển trạng thái.';
    container.replaceChildren(empty);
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

function renderDebtSection(debt) {
  const emptyBox = document.getElementById('od-debt-empty');
  const listEl = document.getElementById('od-debt-payments-list');
  const createBtn = document.getElementById('btn-open-create-debt');
  const payBtn = document.getElementById('btn-open-record-payment');
  const statusEl = document.getElementById('od-debt-status');

  if (!debt) {
    setText('od-debt-original', currentOrder.totalAmount != null ? formatMoneyPlain(currentOrder.totalAmount) : '0');
    setText('od-debt-paid', '0');
    setText('od-debt-remaining', currentOrder.totalAmount != null ? formatMoneyPlain(currentOrder.totalAmount) : '0');

    emptyBox?.classList.remove('hidden');
    if (listEl) listEl.replaceChildren();
    statusEl?.classList.add('hidden');
    const canCreateDebt = currentOrder.status !== 'CANCELLED' && currentOrder.totalAmount > 0;
    createBtn?.classList.toggle('hidden', !canCreateDebt);
    payBtn?.classList.add('hidden');
    return;
  }

  emptyBox?.classList.add('hidden');
  createBtn?.classList.add('hidden');
  payBtn?.classList.toggle('hidden', Boolean(debt.isCompleted));

  setText('od-debt-original', formatMoneyPlain(debt.originalAmount));
  setText('od-debt-paid', formatMoneyPlain(debt.paidAmount));
  setText('od-debt-remaining', formatMoneyPlain(debt.remainingAmount));

  if (statusEl) {
    statusEl.classList.remove('hidden');
    statusEl.textContent = debt.isCompleted ? 'Đã tất toán' : 'Chưa tất toán';
    statusEl.className = `order-badge ${debt.isCompleted ? 'badge--success' : 'badge--warning'}`;
  }

  const template = document.getElementById('od-payment-item-template');
  if (!listEl || !template) return;

  const payments = debt.payments || [];
  if (!payments.length) {
    const p = document.createElement('p');
    p.className = 'od-payment-item__meta';
    p.textContent = 'Chưa có lịch sử thanh toán nào.';
    listEl.replaceChildren(p);
    return;
  }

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

function openCreateDebtModal() {
  document.getElementById('cd-original-amount').value = currentOrder?.totalAmount || '';
  document.getElementById('cd-paid-amount').value = '0';
  document.getElementById('cd-payment-method').value = 'BANK_TRANSFER';
  document.getElementById('cd-note').value = '';
  document.getElementById('cd-image').value = '';
  toggleModal('create-debt-modal', true);
}

async function handleCreateDebtSubmit(e) {
  e.preventDefault();
  const formData = new FormData();
  formData.append('orderId', currentOrder.orderId);

  const original = document.getElementById('cd-original-amount').value;
  const paid = document.getElementById('cd-paid-amount').value || '0';
  const method = document.getElementById('cd-payment-method').value;
  const note = document.getElementById('cd-note').value.trim();
  const file = document.getElementById('cd-image').files?.[0];

  if (original) formData.append('originalAmount', original);
  formData.append('paidAmount', paid);
  if (Number(paid) > 0) {
    if (method) formData.append('paymentMethod', method);
    if (note) formData.append('note', note);
    if (file) formData.append('image', file);
  }

  try {
    currentDebt = await debtApi.createDebt(formData);
    toggleModal('create-debt-modal', false);
    renderDebtSection(currentDebt);
    toast.success('Khởi tạo công nợ thành công.');
  } catch (err) {
    toast.error(err.message || 'Không thể khởi tạo công nợ.');
  }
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

  const formData = new FormData();
  formData.append('amount', document.getElementById('rp-amount').value);
  formData.append('paymentMethod', document.getElementById('rp-payment-method').value);
  const note = document.getElementById('rp-note').value.trim();
  if (note) formData.append('note', note);
  const file = document.getElementById('rp-image').files?.[0];
  if (file) formData.append('image', file);

  try {
    currentDebt = await debtApi.recordDebtPayment(currentDebt.debtId, formData);
    toggleModal('record-payment-modal', false);
    renderDebtSection(currentDebt);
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

  const formData = new FormData();
  formData.append('amount', document.getElementById('ep-amount').value);
  formData.append('paymentMethod', document.getElementById('ep-payment-method').value);
  formData.append('note', document.getElementById('ep-note').value.trim());
  const file = document.getElementById('ep-image').files?.[0];
  if (file) formData.append('image', file);

  try {
    currentDebt = await debtApi.updateDebtPayment(currentDebt.debtId, editingPayment.paymentId, formData);
    editingPayment = null;
    toggleModal('edit-payment-modal', false);
    renderDebtSection(currentDebt);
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
