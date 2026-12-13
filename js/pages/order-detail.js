/**
 * order-detail.js — Chi tiết đơn hàng Khách hàng (đồng bộ giao diện Admin)
 */

import { requireCustomerAuth } from '../auth/auth.guard.js';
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

let currentOrderId = null;
let currentOrder = null;

document.addEventListener('DOMContentLoaded', async () => {
  await initCommonLayout();
  const hasAuth = await requireCustomerAuth();
  if (!hasAuth) return;

  const urlParams = new URLSearchParams(window.location.search);
  currentOrderId = urlParams.get('id') || urlParams.get('orderId');

  if (!currentOrderId) {
    toast.error('Không tìm thấy mã đơn hàng cần xem.');
    setTimeout(() => {
      window.location.href = './my-orders.html';
    }, 1200);
    return;
  }

  bindEvents();
  await loadOrderAndDebt();
});

function bindEvents() {
  initCancelOrderModal();
}

/**
 * Nạp chi tiết đơn hàng và thông tin công nợ đi kèm của khách hàng.
 */
async function loadOrderAndDebt() {
  try {
    currentOrder = await orderApi.getOrderById(currentOrderId);
    if (!currentOrder) {
      toast.error('Đơn hàng không tồn tại hoặc bạn không có quyền xem.');
      setTimeout(() => {
        window.location.href = './my-orders.html';
      }, 1500);
      return;
    }

    renderOrderDetail(currentOrder);
    await loadOrderDebt();
  } catch (err) {
    toast.error(err.message || 'Không thể tải thông tin chi tiết đơn hàng.');
  }
}

async function loadOrderDebt() {
  try {
    const debt = await debtApi.getMyDebtByOrderId(currentOrder.orderId);
    renderDebtSection(debt);
  } catch {
    renderDebtSection(null);
  }
}

/**
 * Hiển thị toàn bộ thông tin chi tiết đơn hàng lên giao diện.
 *
 * @param {Object} order - Dữ liệu chi tiết đơn hàng từ API
 */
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
    printLink.href = `../common/invoice-print.html?id=${encodeURIComponent(order.orderId)}&scope=customer`;
  }

  renderStepper(order);
  renderActionButtons(order);
  renderItemsTable(order);
  renderDeliveryInfo(order);
  renderStatusHistory(order.statusHistory || []);
}

/**
 * Cập nhật trạng thái hoàn thành của thanh tiến trình 4 bước.
 *
 * @param {Object} order - Dữ liệu đơn hàng
 */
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

/**
 * Hiển thị nút Hủy đơn hoặc Hoàn tác hủy (trong cửa sổ 60 phút) theo trạng thái đơn hàng.
 *
 * @param {Object} order - Dữ liệu đơn hàng
 */
function renderActionButtons(order) {
  const btnCancel = document.getElementById('btn-cancel-order');
  const btnUndo = document.getElementById('btn-undo-cancel');
  const undoHint = document.getElementById('od-undo-hint');

  btnCancel?.classList.add('hidden');
  btnUndo?.classList.add('hidden');
  undoHint?.classList.add('hidden');

  const status = order.status || 'PENDING';
  if (status === 'CANCELLED') {
    let cancelledTime = null;
    if (Array.isArray(order.statusHistory)) {
      const cancelEntry = [...order.statusHistory].reverse().find(h => h.toStatus === 'CANCELLED');
      if (cancelEntry?.createdAt) cancelledTime = cancelEntry.createdAt;
    }
    if (!cancelledTime) cancelledTime = order.updatedAt || order.createdAt;

    const elapsedMinutes = cancelledTime
      ? Math.floor((Date.now() - new Date(cancelledTime).getTime()) / 60000)
      : 0;
    const remainingMinutes = Math.max(0, 60 - elapsedMinutes);

    if (!cancelledTime || remainingMinutes > 0) {
      btnUndo?.classList.remove('hidden');
      if (undoHint) {
        undoHint.classList.remove('hidden');
        undoHint.textContent = (cancelledTime && remainingMinutes > 0)
          ? `* Có thể hoàn tác hủy trong vòng ${remainingMinutes} phút nữa.`
          : '* Có thể hoàn tác hủy trong vòng 60 phút sau khi hủy.';
      }
      if (btnUndo) {
        btnUndo.onclick = () => handleUndoCancelOrder(order.orderId);
      }
    } else if (undoHint) {
      undoHint.classList.remove('hidden');
      undoHint.textContent = '* Đã hết thời hạn 60 phút hoàn tác hủy đơn.';
    }
  } else if (status === 'PENDING' || status === 'CONFIRMED') {
    btnCancel?.classList.remove('hidden');
    if (btnCancel) {
      btnCancel.onclick = () => openCancelModal(order);
    }
  }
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
    clone.querySelector('.od-item__unit-price').textContent = item.unitPrice != null ? formatMoneyPlain(item.unitPrice) : 'Liên hệ báo giá';
    clone.querySelector('.od-item__discount').textContent = formatMoneyPlain(item.discountAmount ?? 0);
    clone.querySelector('.od-item__total').textContent = item.totalPrice != null ? formatMoneyPlain(item.totalPrice) : 'Chờ báo giá';
    fragment.appendChild(clone);
  });

  tbody.replaceChildren(fragment);

  setText('od-subtotal-display', order.subtotalAmount != null ? formatMoneyPlain(order.subtotalAmount) : 'Đang chờ tính giá');
  const discountVal = order.discountAmount ? `-${formatMoneyPlain(order.discountAmount)}` : '0';
  setText('od-discount-display', discountVal);
  setText('od-total-display', order.totalAmount != null ? formatMoneyPlain(order.totalAmount) : 'Đang chờ tính giá');
}

function renderDeliveryInfo(order) {
  setText('od-customer-name', order.customer?.fullName || order.receiverName || '-');
  setText('od-customer-phone', order.customer?.phone || order.receiverPhone || '-');
  setText('od-receiver-name', order.receiverName || '-');
  setText('od-receiver-phone', order.receiverPhone || '-');
  const methodText = translateDeliveryMethod(order.deliveryMethod || 'SHIPPING');
  const distanceText = order.deliveryDistanceKm != null ? ` (${order.deliveryDistanceKm} km)` : '';
  setText('od-delivery-method', `${methodText}${distanceText}`);
  setText('od-shipping-address', order.shippingAddress || 'Nhận tại xưởng sản xuất HMP');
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

/**
 * Hiển thị khối thông tin thanh toán & công nợ (chỉ đọc) của đơn hàng.
 *
 * @param {Object|null} debt - Dữ liệu công nợ từ API hoặc null nếu chưa có
 */
function renderDebtSection(debt) {
  const emptyBox = document.getElementById('od-debt-empty');
  const listEl = document.getElementById('od-debt-payments-list');
  const statusEl = document.getElementById('od-debt-status');

  if (!debt) {
    setText('od-debt-original', currentOrder.totalAmount != null ? formatMoneyPlain(currentOrder.totalAmount) : '0');
    setText('od-debt-paid', '0');
    setText('od-debt-remaining', currentOrder.totalAmount != null ? formatMoneyPlain(currentOrder.totalAmount) : '0');

    emptyBox?.classList.remove('hidden');
    if (listEl) listEl.replaceChildren();
    statusEl?.classList.add('hidden');
    return;
  }

  emptyBox?.classList.add('hidden');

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
    fragment.appendChild(clone);
  });
  listEl.replaceChildren(fragment);
}

function openCancelModal(order) {
  const modalOverlay = document.getElementById('cancel-detail-modal-overlay');
  const modalTitle = document.getElementById('modal-cancel-title');
  const selectReason = document.getElementById('cancel-reason-select');
  const customReasonWrap = document.getElementById('cancel-custom-reason-wrap');
  const customReasonInput = document.getElementById('cancel-custom-reason-input');

  if (modalTitle) modalTitle.textContent = `Hủy đơn hàng #${order.orderId}`;
  if (selectReason) selectReason.value = 'Tôi muốn thay đổi quy cách / kích thước tôn';
  customReasonWrap?.classList.add('hidden');
  if (customReasonInput) customReasonInput.value = '';

  modalOverlay?.classList.add('od-modal-overlay--open');
}

function closeCancelModal() {
  document.getElementById('cancel-detail-modal-overlay')?.classList.remove('od-modal-overlay--open');
}

function initCancelOrderModal() {
  const modalOverlay = document.getElementById('cancel-detail-modal-overlay');
  const btnClose = document.getElementById('btn-close-cancel-modal');
  const btnDismiss = document.getElementById('btn-cancel-modal-dismiss');
  const form = document.getElementById('cancel-detail-order-form');
  const selectReason = document.getElementById('cancel-reason-select');
  const customReasonWrap = document.getElementById('cancel-custom-reason-wrap');
  const customReasonInput = document.getElementById('cancel-custom-reason-input');
  const btnSubmit = document.getElementById('btn-confirm-cancel-order');

  btnClose?.addEventListener('click', closeCancelModal);
  btnDismiss?.addEventListener('click', closeCancelModal);
  modalOverlay?.addEventListener('click', (e) => {
    if (e.target === modalOverlay) closeCancelModal();
  });

  selectReason?.addEventListener('change', () => {
    if (selectReason.value === 'Khác') {
      customReasonWrap?.classList.remove('hidden');
      customReasonInput?.focus();
    } else {
      customReasonWrap?.classList.add('hidden');
    }
  });

  form?.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!currentOrder) return;

    let reason = selectReason ? selectReason.value : 'Lý do khác';
    if (reason === 'Khác') {
      const customText = (customReasonInput ? customReasonInput.value : '').trim();
      if (!customText) {
        toast.warning('Vui lòng nhập lý do hủy cụ thể.');
        customReasonInput?.focus();
        return;
      }
      reason = customText;
    }

    try {
      if (btnSubmit) {
        btnSubmit.disabled = true;
        btnSubmit.textContent = 'Đang xử lý...';
      }

      await orderApi.cancelOrder(currentOrder.orderId, reason);
      toast.success(`Đã hủy đơn hàng #${currentOrder.orderId} thành công.`);
      closeCancelModal();
      await loadOrderAndDebt();
    } catch (err) {
      toast.error(err.message || 'Không thể hủy đơn hàng vào lúc này.');
    } finally {
      if (btnSubmit) {
        btnSubmit.disabled = false;
        btnSubmit.textContent = 'Xác nhận hủy đơn';
      }
    }
  });
}

function handleUndoCancelOrder(orderId) {
  showConfirmModal({
    modalId: 'hmp-confirm-undo-cancel-modal',
    title: 'Khôi phục đơn hàng',
    message: `Bạn có chắc chắn muốn hoàn tác và khôi phục lại đơn hàng #${orderId} không? Đơn hàng sẽ quay trở về trạng thái trước khi hủy.`,
    confirmText: 'Xác nhận khôi phục',
    cancelText: 'Bỏ qua',
    type: 'primary',
    onConfirm: async () => {
      try {
        await orderApi.undoCancelOrder(orderId);
        toast.success(`Đã khôi phục đơn hàng #${orderId} thành công!`);
        await loadOrderAndDebt();
      } catch (err) {
        toast.error(err.message || 'Không thể hoàn tác hủy đơn hàng. Cửa sổ 60 phút có thể đã hết hạn.');
      }
    }
  });
}

function setText(id, value) {
  const el = document.getElementById(id);
  if (el) el.textContent = value;
}

function formatMoneyPlain(amount) {
  if (amount === null || amount === undefined || Number.isNaN(Number(amount))) return '0';
  return new Intl.NumberFormat('vi-VN').format(Number(amount));
}
