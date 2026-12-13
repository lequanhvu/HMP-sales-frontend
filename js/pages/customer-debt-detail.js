/**
 * customer-debt-detail.js — Trang Chi tiết Công nợ Khách hàng (Chỉ đọc, đồng bộ giao diện Admin)
 */

import { requireCustomerAuth } from '../auth/auth.guard.js';
import { initCommonLayout } from '../components/component-loader.js';
import { toast } from '../components/toast.js';
import { debtApi } from '../api/debt.api.js';
import { orderApi } from '../api/order.api.js';
import { formatDateTime } from '../utils/format.js';
import {
  translateOrderStatus,
  translatePaymentMethod
} from '../utils/i18n.js';

let currentDebtId = null;

document.addEventListener('DOMContentLoaded', async () => {
  await initCommonLayout();
  const ok = await requireCustomerAuth();
  if (!ok) return;

  const params = new URLSearchParams(window.location.search);
  currentDebtId = params.get('id');
  if (!currentDebtId) {
    toast.error('Không tìm thấy mã công nợ trên URL.');
    return;
  }

  await loadDebtAndOrder();
});

/**
 * Tải chi tiết công nợ và thông tin đơn hàng liên kết của khách hàng.
 */
async function loadDebtAndOrder() {
  try {
    const debt = await debtApi.getMyDebtDetail(currentDebtId);
    renderDebtInfo(debt);

    const orderLink = document.getElementById('dd-order-link');
    if (orderLink && debt.orderId) {
      orderLink.href = `./order-detail.html?id=${encodeURIComponent(debt.orderId)}`;
    }

    const order = await orderApi.getOrderById(debt.orderId);
    renderOrderItems(order);
    renderCustomerAndDelivery(debt, order);
    renderOrderHistory(order.statusHistory || []);
  } catch (err) {
    toast.error(err.message || 'Không thể tải chi tiết công nợ.');
  }
}

/**
 * Hiển thị thông tin tổng quan công nợ và danh sách lịch sử thanh toán (kèm ảnh chứng từ).
 *
 * @param {Object} debt - Dữ liệu chi tiết công nợ
 */
function renderDebtInfo(debt) {
  setText('dd-title', `Chi tiết công nợ #${debt.debtId}`);
  setText('dd-meta', `Đơn hàng #${debt.orderId} • Tạo lúc: ${formatDateTime(debt.createdAt)} • Cập nhật: ${formatDateTime(debt.updatedAt || debt.createdAt)}`);

  const badge = document.getElementById('dd-status-badge');
  if (badge) {
    badge.textContent = debt.isCompleted ? 'Đã tất toán' : 'Chưa tất toán';
    badge.className = `order-badge ${debt.isCompleted ? 'badge--success' : 'badge--warning'}`;
  }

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
    clone.querySelector('.od-item__unit-price').textContent = item.unitPrice != null ? formatMoneyPlain(item.unitPrice) : 'Liên hệ báo giá';
    clone.querySelector('.od-item__discount').textContent = formatMoneyPlain(item.discountAmount ?? 0);
    clone.querySelector('.od-item__total').textContent = item.totalPrice != null ? formatMoneyPlain(item.totalPrice) : 'Chờ báo giá';
    fragment.appendChild(clone);
  });
  tbody.replaceChildren(fragment);

  setText('dd-subtotal-display', order.subtotalAmount != null ? formatMoneyPlain(order.subtotalAmount) : 'Đang chờ tính giá');
  const discountVal = order.discountAmount ? `-${formatMoneyPlain(order.discountAmount)}` : '0';
  setText('dd-discount-display', discountVal);
  setText('dd-total-display', order.totalAmount != null ? formatMoneyPlain(order.totalAmount) : 'Đang chờ tính giá');
}

function renderCustomerAndDelivery(debt, order) {
  setText('dd-customer-name', debt.customerName || order.receiverName || '-');
  setText('dd-customer-phone', debt.customerPhone || order.receiverPhone || '-');
  setText('dd-receiver-name', order.receiverName || '-');
  setText('dd-receiver-phone', order.receiverPhone || '-');
  setText('dd-shipping-address', order.shippingAddress || 'Nhận tại xưởng sản xuất HMP');
  setText('dd-customer-note', order.note || 'Không có');
}

function renderOrderHistory(histories) {
  const container = document.getElementById('dd-history-list');
  const template = document.getElementById('dd-history-item-template');
  if (!container || !template) return;

  if (!histories.length) {
    const p = document.createElement('p');
    p.className = 'od-payment-item__meta';
    p.textContent = 'Chưa có lịch sử cập nhật.';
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

function setText(id, value) {
  const el = document.getElementById(id);
  if (el) el.textContent = value;
}

function formatMoneyPlain(amount) {
  if (amount === null || amount === undefined || Number.isNaN(Number(amount))) return '0';
  return new Intl.NumberFormat('vi-VN').format(Number(amount));
}
