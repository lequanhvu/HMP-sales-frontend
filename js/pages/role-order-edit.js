/**
 * role-order-edit.js — Trang chỉnh sửa & tính giá đơn hàng tách biệt (Admin & Manager)
 */

import { requireStaffAuth } from '../auth/auth.guard.js';
import { initCommonLayout } from '../components/component-loader.js';
import { toast } from '../components/toast.js';
import { orderApi } from '../api/order.api.js';
import { formatDateTime } from '../utils/format.js';
import { getStatusBadgeClass, translateOrderStatus } from '../utils/i18n.js';

let currentOrderId = null;
let currentOrder = null;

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

  const backLink = document.getElementById('oe-back-detail');
  if (backLink) backLink.href = `./order-detail.html?id=${encodeURIComponent(currentOrderId)}`;

  document.getElementById('oe-order-discount')?.addEventListener('input', updateLivePreview);
  document.getElementById('btn-oe-save')?.addEventListener('click', handleCalculateSave);

  await loadOrder();
});

async function loadOrder() {
  try {
    currentOrder = await orderApi.getManagerOrderById(currentOrderId);
    renderOrderEdit(currentOrder);
  } catch (err) {
    toast.error(err.message || 'Không thể tải thông tin đơn hàng.');
  }
}

function renderOrderEdit(order) {
  setText('oe-title', `Chỉnh sửa giá đơn hàng #${order.orderId}`);
  setText('oe-meta', `Ngày đặt: ${formatDateTime(order.createdAt)}`);

  const badge = document.getElementById('oe-status-badge');
  if (badge) {
    badge.textContent = translateOrderStatus(order.status);
    badge.className = `order-badge ${getStatusBadgeClass(order.status)}`;
  }

  const lockedAlert = document.getElementById('oe-locked-alert');
  const saveBtn = document.getElementById('btn-oe-save');
  const isEditable = order.status === 'PENDING';

  lockedAlert?.classList.toggle('hidden', isEditable);
  if (saveBtn) saveBtn.disabled = !isEditable;

  const tbody = document.getElementById('oe-items-body');
  const template = document.getElementById('oe-item-row-template');
  if (!tbody || !template) return;

  const fragment = document.createDocumentFragment();
  (order.items || []).forEach((item, idx) => {
    const clone = template.content.cloneNode(true);
    const row = clone.querySelector('tr');
    row.dataset.itemId = item.orderItemId;
    row.dataset.size = item.size ?? 1;
    row.dataset.quantity = item.quantity ?? 1;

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

    const unitPriceInput = clone.querySelector('.oe-input-unit-price');
    const itemDiscInput = clone.querySelector('.oe-input-item-discount');

    unitPriceInput.value = item.unitPrice != null ? String(item.unitPrice) : '';
    unitPriceInput.disabled = !isEditable;
    unitPriceInput.addEventListener('input', updateLivePreview);

    itemDiscInput.value = item.discountAmount != null ? String(item.discountAmount) : '0';
    itemDiscInput.disabled = !isEditable;
    itemDiscInput.addEventListener('input', updateLivePreview);

    clone.querySelector('.od-item__total').textContent =
      item.totalPrice != null ? formatMoneyPlain(item.totalPrice) : 'Chưa tính';

    fragment.appendChild(clone);
  });

  tbody.replaceChildren(fragment);

  const orderDiscEl = document.getElementById('oe-order-discount');
  const noteEl = document.getElementById('oe-discount-note');
  if (orderDiscEl) {
    orderDiscEl.value = String(order.discountAmount ?? 0);
    orderDiscEl.disabled = !isEditable;
  }
  if (noteEl) {
    noteEl.value = order.noteForDiscount || '';
    noteEl.disabled = !isEditable;
  }

  setText('oe-subtotal-display', order.subtotalAmount != null ? formatMoneyPlain(order.subtotalAmount) : 'Chưa tính');
  setText('oe-discount-display', formatMoneyPlain(order.discountAmount ?? 0));
  setText('oe-total-display', order.totalAmount != null ? formatMoneyPlain(order.totalAmount) : 'Chưa tính');
}

function computeLivePreview() {
  const rows = document.querySelectorAll('#oe-items-body tr');
  const items = [];
  let subtotal = 0;
  let allHaveUnitPrice = true;

  rows.forEach(row => {
    const orderItemId = Number(row.dataset.itemId);
    const size = Number(row.dataset.size || 1);
    const quantity = Number(row.dataset.quantity || 1);

    const priceInput = row.querySelector('.oe-input-unit-price');
    const discInput = row.querySelector('.oe-input-item-discount');
    const totalCell = row.querySelector('.od-item__total');

    const rawPrice = priceInput?.value?.trim();
    const unitPrice = rawPrice !== '' && rawPrice !== undefined ? Number(rawPrice) : null;
    const discountAmount = Math.max(0, Number(discInput?.value || 0));

    if (unitPrice !== null && !Number.isNaN(unitPrice)) {
      const gross = Math.round(unitPrice * size * quantity);
      const itemTotal = Math.max(0, gross - discountAmount);
      subtotal += itemTotal;
      if (totalCell) totalCell.textContent = formatMoneyPlain(itemTotal);
      items.push({
        orderItemId,
        unitPrice,
        discountAmount,
        expectedTotalPrice: itemTotal
      });
    } else {
      allHaveUnitPrice = false;
      items.push({
        orderItemId,
        unitPrice: null,
        discountAmount
      });
    }
  });

  const orderDiscount = Math.max(0, Number(document.getElementById('oe-order-discount')?.value || 0));
  const totalAmount = Math.max(0, subtotal - orderDiscount);

  return { allHaveUnitPrice, subtotal, orderDiscount, totalAmount, items };
}

function updateLivePreview() {
  const preview = computeLivePreview();
  if (preview.allHaveUnitPrice) {
    setText('oe-subtotal-display', formatMoneyPlain(preview.subtotal));
    setText('oe-discount-display', formatMoneyPlain(preview.orderDiscount));
    setText('oe-total-display', formatMoneyPlain(preview.totalAmount));
  }
}

async function handleCalculateSave() {
  if (!currentOrder || currentOrder.status !== 'PENDING') {
    toast.error('Chỉ có thể chỉnh sửa giá khi đơn hàng ở trạng thái Chờ xác nhận.');
    return;
  }

  const preview = computeLivePreview();
  const note = document.getElementById('oe-discount-note')?.value?.trim() || null;

  const payload = {
    discountAmount: preview.orderDiscount,
    items: preview.items,
    note
  };

  if (preview.allHaveUnitPrice) {
    payload.expectedSubtotalAmount = preview.subtotal;
    payload.expectedTotalAmount = preview.totalAmount;
  }

  try {
    currentOrder = await orderApi.calculateOrderPrice(currentOrderId, payload);
    renderOrderEdit(currentOrder);
    toast.success('Đã tính và đối chiếu giá đơn hàng thành công.');
  } catch (err) {
    toast.error(err.message || 'Không thể lưu giá đơn hàng.');
  }
}

function setText(id, val) {
  const el = document.getElementById(id);
  if (el) el.textContent = String(val);
}

function formatMoneyPlain(amount) {
  return new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 0 }).format(amount || 0);
}
