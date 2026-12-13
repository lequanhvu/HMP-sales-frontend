/**
 * invoice-print.js — Trang xem trước và in Hóa đơn bán hàng & giao nhận (A4)
 */

import { requireCustomerAuth, requireStaffAuth } from '../auth/auth.guard.js';
import { orderApi } from '../api/order.api.js';
import { debtApi } from '../api/debt.api.js';
import { deliveryApi } from '../api/delivery.api.js';
import { formatDate, formatDateTime, numberToVietnameseWords } from '../utils/format.js';
import {
  translateDeliveryMethod,
  translateOrderStatus,
  translatePaymentMethod
} from '../utils/i18n.js';

/**
 * Khởi tạo trang xem trước hóa đơn, kiểm tra quyền truy cập và tải dữ liệu.
 */
document.addEventListener('DOMContentLoaded', async () => {
  document.getElementById('btn-inv-print')?.addEventListener('click', () => window.print());
  document.getElementById('btn-inv-close')?.addEventListener('click', () => {
    window.close();
    if (!window.closed && window.history.length > 1) {
      window.history.back();
    }
  });

  const params = new URLSearchParams(window.location.search);
  const orderId = params.get('id') || params.get('orderId');
  const scope = params.get('scope') === 'staff' ? 'staff' : 'customer';

  if (!orderId) {
    showError('Không tìm thấy mã đơn hàng cần in.');
    return;
  }

  const ok = scope === 'staff'
    ? await requireStaffAuth()
    : await requireCustomerAuth();
  if (!ok) return;

  await loadAndRenderInvoice(orderId, scope);
});

/**
 * Nạp song song thông tin đơn hàng, công nợ và thông tin xưởng sản xuất để dựng hóa đơn.
 *
 * @param {string} orderId - Mã đơn hàng cần in
 * @param {'staff'|'customer'} scope - Phạm vi quyền truy cập API
 */
async function loadAndRenderInvoice(orderId, scope) {
  const loadingEl = document.getElementById('inv-loading');
  const sheetEl = document.getElementById('inv-sheet');

  try {
    const orderPromise = scope === 'staff'
      ? orderApi.getManagerOrderById(orderId)
      : orderApi.getOrderById(orderId);

    const debtPromise = (scope === 'staff'
      ? debtApi.getDebtByOrderId(orderId)
      : debtApi.getMyDebtByOrderId(orderId)
    ).catch(() => null);

    const storePromise = deliveryApi.getStoreInfo().catch(() => null);

    const [order, debt, storeInfo] = await Promise.all([orderPromise, debtPromise, storePromise]);
    if (!order) {
      showError('Đơn hàng không tồn tại hoặc bạn không có quyền xem.');
      return;
    }

    renderStoreInfo(storeInfo);
    renderInvoiceHeader(order, debt);
    renderCustomerInfo(order);
    renderInvoiceItems(order);
    renderPaymentsAndTotals(order, debt);

    document.title = `Hóa đơn #${order.orderId} — HMP`;
    loadingEl?.classList.add('hidden');
    sheetEl?.classList.remove('hidden');
  } catch (err) {
    showError(err?.message || 'Không thể tải dữ liệu hóa đơn.');
  }
}

/**
 * Cập nhật tên, địa chỉ và hotline công ty từ cấu hình hệ thống (nếu có).
 *
 * @param {Object|null} storeInfo - Dữ liệu thông tin xưởng từ API delivery
 */
function renderStoreInfo(storeInfo) {
  if (!storeInfo) return;
  if (storeInfo.storeName) {
    setText('inv-company-name', storeInfo.storeName.toUpperCase());
  }
  if (storeInfo.storeAddress) {
    setText('inv-company-address', storeInfo.storeAddress);
  }
  if (storeInfo.storeHotline) {
    setText('inv-company-phone', storeInfo.storeHotline);
  }
}

/**
 * Hiển thị số đơn, ngày đặt, ngày xuất và trạng thái công nợ/đơn hàng.
 *
 * @param {Object} order - Chi tiết đơn hàng
 * @param {Object|null} debt - Chi tiết công nợ (nếu có)
 */
function renderInvoiceHeader(order, debt) {
  setText('inv-order-id', `#${order.orderId}`);
  setText('inv-order-date', formatDate(order.createdAt));
  setText('inv-export-date', formatDate(new Date()));

  const statusText = debt
    ? (debt.isCompleted ? 'Đã tất toán' : 'Chưa tất toán')
    : translateOrderStatus(order.status);
  setText('inv-status-pill', statusText);
}

/**
 * Hiển thị thông tin khách hàng, người nhận, hình thức và địa chỉ giao hàng.
 *
 * @param {Object} order - Chi tiết đơn hàng
 */
function renderCustomerInfo(order) {
  const customerName = order.customer?.fullName || order.receiverName || '-';
  const customerPhone = order.customer?.phone || order.receiverPhone || '-';
  setText('inv-customer', `${customerName} - ${customerPhone}`);

  const receiverName = order.receiverName || '-';
  const receiverPhone = order.receiverPhone || '-';
  setText('inv-receiver', `${receiverName} - ${receiverPhone}`);

  const methodText = translateDeliveryMethod(order.deliveryMethod || 'SHIPPING');
  const distText = order.deliveryDistanceKm != null ? ` (${order.deliveryDistanceKm} km)` : '';
  setText('inv-delivery-method', `${methodText}${distText}`);

  setText('inv-shipping-address', order.shippingAddress || 'Nhận tại xưởng sản xuất HMP');
  setText('inv-note', order.note || 'Không có');
}

/**
 * Đổ danh sách sản phẩm và quy cách vào bảng 8 cột trên hóa đơn.
 *
 * @param {Object} order - Chi tiết đơn hàng
 */
function renderInvoiceItems(order) {
  const tbody = document.getElementById('inv-items-body');
  const template = document.getElementById('inv-item-row-template');
  if (!tbody || !template) return;

  const fragment = document.createDocumentFragment();
  (order.items || []).forEach((item, idx) => {
    const clone = template.content.cloneNode(true);
    clone.querySelector('.inv-row-stt').textContent = String(idx + 1);
    clone.querySelector('.inv-row-name').textContent = item.productName || '-';

    const specParts = [];
    if (item.variantName) specParts.push(item.variantName);
    if (item.color) specParts.push(item.color);
    if (item.dimensions) specParts.push(item.dimensions);
    clone.querySelector('.inv-row-spec').textContent = specParts.length ? `(${specParts.join(', ')})` : '';

    clone.querySelector('.inv-row-unit').textContent = item.unit || '-';
    clone.querySelector('.inv-row-qty').textContent = String(item.quantity ?? 0);
    clone.querySelector('.inv-row-size').textContent = item.size != null ? String(item.size) : '-';
    clone.querySelector('.inv-row-price').textContent = item.unitPrice != null ? formatMoneyPlain(item.unitPrice) : 'Chờ báo giá';
    clone.querySelector('.inv-row-discount').textContent = formatMoneyPlain(item.discountAmount ?? 0);
    clone.querySelector('.inv-row-total').textContent = item.totalPrice != null ? formatMoneyPlain(item.totalPrice) : 'Chờ báo giá';

    fragment.appendChild(clone);
  });
  tbody.replaceChildren(fragment);
}

/**
 * Hiển thị lịch sử các lần thanh toán, tổng tiền, số tiền đã trả/còn lại và số tiền bằng chữ.
 *
 * @param {Object} order - Chi tiết đơn hàng
 * @param {Object|null} debt - Chi tiết công nợ (nếu có)
 */
function renderPaymentsAndTotals(order, debt) {
  const listEl = document.getElementById('inv-payments-list');
  const template = document.getElementById('inv-payment-item-template');

  if (listEl && template) {
    const payments = [...(debt?.payments || [])].sort(
      (a, b) => new Date(a.paymentDate).getTime() - new Date(b.paymentDate).getTime()
    );

    if (!payments.length) {
      const clone = template.content.cloneNode(true);
      clone.querySelector('.inv-payment-item').textContent = '- Chưa có lịch sử thanh toán.';
      listEl.replaceChildren(clone);
    } else {
      const fragment = document.createDocumentFragment();
      payments.forEach(pm => {
        const clone = template.content.cloneNode(true);
        const methodLabel = pm.paymentMethod ? translatePaymentMethod(pm.paymentMethod) : 'Chưa rõ';
        const notePart = pm.note ? ` - ${pm.note}` : '';
        clone.querySelector('.inv-payment-item').textContent =
          `- ${formatDateTime(pm.paymentDate)}: ${formatMoneyPlain(pm.amount)} đ (${methodLabel}${notePart})`;
        fragment.appendChild(clone);
      });
      listEl.replaceChildren(fragment);
    }
  }

  const hasTotal = order.totalAmount !== null && order.totalAmount !== undefined;
  const subtotal = order.subtotalAmount != null ? `${formatMoneyPlain(order.subtotalAmount)} đ` : 'Chờ báo giá';
  const discount = `${formatMoneyPlain(order.discountAmount ?? 0)} đ`;
  const totalAmount = debt?.originalAmount ?? order.totalAmount;
  const paidAmount = debt?.paidAmount ?? 0;
  const remainingAmount = debt?.remainingAmount ?? (hasTotal ? Math.max(0, totalAmount - paidAmount) : null);

  setText('inv-subtotal', subtotal);
  setText('inv-discount', discount);
  setText('inv-total', totalAmount != null ? `${formatMoneyPlain(totalAmount)} đ` : 'Chờ báo giá');
  setText('inv-paid', `${formatMoneyPlain(paidAmount)} đ`);
  setText('inv-remaining', remainingAmount != null ? `${formatMoneyPlain(remainingAmount)} đ` : 'Chờ báo giá');

  setText('inv-amount-words', totalAmount != null ? numberToVietnameseWords(totalAmount) : 'Chưa xác định.');
}

function showError(message) {
  document.getElementById('inv-loading')?.classList.add('hidden');
  const errEl = document.getElementById('inv-error');
  if (errEl) {
    errEl.textContent = message;
    errEl.classList.remove('hidden');
  }
}

function setText(id, value) {
  const el = document.getElementById(id);
  if (el) el.textContent = value;
}

function formatMoneyPlain(amount) {
  if (amount === null || amount === undefined || Number.isNaN(Number(amount))) return '0';
  return new Intl.NumberFormat('vi-VN').format(Number(amount));
}
