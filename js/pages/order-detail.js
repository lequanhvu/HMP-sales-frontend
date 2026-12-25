/**
 * order-detail.js — Chi tiết đơn hàng Khách hàng (đồng bộ giao diện Admin)
 */

import { requireCustomerAuth } from '../auth/auth.guard.js';
import { initCommonLayout } from '../components/component-loader.js';
import { showConfirmModal } from '../components/confirm-modal.js';
import { toast } from '../components/toast.js';
import { orderApi } from '../api/order.api.js?v=20261225_01';
import { debtApi } from '../api/debt.api.js';
import { userApi } from '../api/user.api.js';
import { provincesApi } from '../api/provinces.api.js';
import { deliveryApi } from '../api/delivery.api.js';
import { MapPicker } from '../components/map-picker.js?v=20261222_02';
import { formatDateTime } from '../utils/format.js';
import {
  getStatusBadgeClass,
  translateDeliveryMethod,
  translateOrderStatus,
  translatePaymentMethod
} from '../utils/i18n.js';

let currentOrderId = null;
let currentOrder = null;
let editOtpRequired = true;
let editVerifiedPhone = null;
let editAddresses = [];
let editMapPicker = null;
let editNewAddressCoords = null;
let editProvincesLoaded = false;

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
  initEditDeliveryModal();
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
  const btnEditDelivery = document.getElementById('btn-edit-delivery-info');
  const undoHint = document.getElementById('od-undo-hint');

  btnCancel?.classList.add('hidden');
  btnUndo?.classList.add('hidden');
  btnEditDelivery?.classList.add('hidden');
  undoHint?.classList.add('hidden');

  const status = order.status || 'PENDING';
  if (status === 'PENDING' && btnEditDelivery) {
    btnEditDelivery.classList.remove('hidden');
    btnEditDelivery.onclick = () => openEditDeliveryModal(order);
  }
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

function initEditDeliveryModal() {
  const modal = document.getElementById('edit-delivery-modal');
  const closeBtn = document.getElementById('btn-close-edit-delivery');
  const cancelBtn = document.getElementById('btn-cancel-edit-delivery');
  const form = document.getElementById('edit-delivery-form');
  const phoneInput = document.getElementById('edit-receiver-phone');
  const btnSendOtp = document.getElementById('btn-edit-send-otp');
  const btnVerifyOtp = document.getElementById('btn-edit-verify-otp');
  const addrSelect = document.getElementById('edit-address-select');
  const btnToggleNew = document.getElementById('btn-toggle-new-address');
  const btnCancelNew = document.getElementById('btn-cancel-new-address');
  const btnSaveNew = document.getElementById('btn-save-new-address');
  const btnGeocode = document.getElementById('btn-edit-addr-geocode');
  const btnGps = document.getElementById('btn-edit-addr-gps');
  const provSelect = document.getElementById('edit-addr-province');
  const distSelect = document.getElementById('edit-addr-district');

  const closeModal = () => {
    modal?.classList.remove('od-modal-overlay--open');
    document.getElementById('edit-new-address-box')?.classList.add('hidden');
  };

  closeBtn?.addEventListener('click', closeModal);
  cancelBtn?.addEventListener('click', closeModal);
  modal?.addEventListener('click', (e) => {
    if (e.target === modal) closeModal();
  });

  phoneInput?.addEventListener('input', updateEditOtpVisibility);
  addrSelect?.addEventListener('change', updateSelectedAddressDistanceHint);

  btnSendOtp?.addEventListener('click', async () => {
    const phone = phoneInput?.value?.trim() || '';
    if (!/^(0|\+84)[0-9]{9,10}$/.test(phone)) {
      toast.warning('Số điện thoại không đúng định dạng.');
      return;
    }
    try {
      btnSendOtp.disabled = true;
      await orderApi.requestOrderOtp(phone);
      document.getElementById('edit-otp-verify-row')?.classList.remove('hidden');
      setText('edit-otp-status', `Đã gửi mã OTP tới ${phone}.`);
      toast.success('Đã gửi mã OTP.');
    } catch (err) {
      toast.error(err.message || 'Không thể gửi mã OTP.');
    } finally {
      btnSendOtp.disabled = false;
    }
  });

  btnVerifyOtp?.addEventListener('click', async () => {
    const phone = phoneInput?.value?.trim() || '';
    const otp = document.getElementById('edit-otp-code')?.value?.trim() || '';
    if (!/^\d{6}$/.test(otp)) {
      toast.warning('Vui lòng nhập đủ 6 chữ số OTP.');
      return;
    }
    try {
      btnVerifyOtp.disabled = true;
      await orderApi.verifyOrderOtp(phone, otp);
      editVerifiedPhone = phone;
      document.getElementById('edit-otp-box')?.classList.add('hidden');
      toast.success('Xác thực OTP thành công!');
    } catch (err) {
      toast.error(err.message || 'Mã OTP không đúng hoặc đã hết hạn.');
    } finally {
      btnVerifyOtp.disabled = false;
    }
  });

  btnToggleNew?.addEventListener('click', async () => {
    const box = document.getElementById('edit-new-address-box');
    const isHidden = box?.classList.contains('hidden');
    box?.classList.toggle('hidden', !isHidden);
    if (isHidden) {
      await ensureEditProvincesLoaded();
      initEditAddressMap();
    }
  });

  btnCancelNew?.addEventListener('click', () => {
    document.getElementById('edit-new-address-box')?.classList.add('hidden');
  });

  provSelect?.addEventListener('change', async () => {
    const code = provSelect.value;
    if (distSelect) {
      distSelect.replaceChildren(new Option('-- Chọn Quận/Huyện --', ''));
      distSelect.disabled = !code;
    }
    const wardSelect = document.getElementById('edit-addr-ward');
    if (wardSelect) {
      wardSelect.replaceChildren(new Option('-- Chọn Phường/Xã --', ''));
      wardSelect.disabled = true;
    }
    if (!code) return;
    const districts = await provincesApi.getDistricts(code);
    districts.forEach((d) => distSelect?.appendChild(new Option(d.name, String(d.code))));
  });

  distSelect?.addEventListener('change', async () => {
    const code = distSelect.value;
    const wardSelect = document.getElementById('edit-addr-ward');
    if (wardSelect) {
      wardSelect.replaceChildren(new Option('-- Chọn Phường/Xã --', ''));
      wardSelect.disabled = !code;
    }
    if (!code) return;
    const wards = await provincesApi.getWards(code);
    wards.forEach((w) => wardSelect?.appendChild(new Option(w.name, String(w.code))));
  });

  btnGeocode?.addEventListener('click', async () => {
    const fullQuery = buildNewAddressFullString();
    if (!fullQuery) {
      toast.warning('Vui lòng chọn Tỉnh/Huyện/Xã hoặc nhập địa chỉ cụ thể trước.');
      return;
    }
    try {
      btnGeocode.disabled = true;
      const results = await deliveryApi.geocodeAddress(fullQuery);
      if (!results || !results.length) {
        toast.warning('Không tìm thấy vị trí trên bản đồ. Bạn có thể kéo ghim thủ công.');
        return;
      }
      const first = results[0];
      editMapPicker?.panToLocation(first.lat, first.lng, 16);
    } catch (err) {
      toast.error(err.message || 'Lỗi tìm kiếm tọa độ.');
    } finally {
      btnGeocode.disabled = false;
    }
  });

  btnGps?.addEventListener('click', async () => {
    try {
      await editMapPicker?.locateCurrentPosition();
    } catch (err) {
      toast.warning(err.message || 'Không thể lấy vị trí GPS hiện tại.');
    }
  });

  btnSaveNew?.addEventListener('click', async () => {
    const province = provSelect?.selectedOptions?.[0]?.textContent?.trim() || '';
    const district = distSelect?.selectedOptions?.[0]?.textContent?.trim() || '';
    const wardSelect = document.getElementById('edit-addr-ward');
    const ward = wardSelect?.selectedOptions?.[0]?.textContent?.trim() || '';
    const detail = document.getElementById('edit-addr-detail')?.value?.trim() || '';

    if (!provSelect?.value || !distSelect?.value || !wardSelect?.value || !detail) {
      toast.warning('Vui lòng nhập đầy đủ Tỉnh/TP, Quận/Huyện, Phường/Xã và địa chỉ cụ thể.');
      return;
    }
    const fullAddress = `${detail}, ${ward}, ${district}, ${province}`;
    try {
      btnSaveNew.disabled = true;
      const created = await userApi.createAddress({
        address: fullAddress,
        province,
        district,
        ward,
        latitude: editNewAddressCoords?.lat ?? null,
        longitude: editNewAddressCoords?.lng ?? null,
        isDefault: false
      });
      await loadEditAddressOptions(created?.addressId || created?.id);
      document.getElementById('edit-new-address-box')?.classList.add('hidden');
      toast.success('Đã thêm địa chỉ mới vào sổ địa chỉ!');
    } catch (err) {
      toast.error(err.message || 'Không thể lưu địa chỉ mới.');
    } finally {
      btnSaveNew.disabled = false;
    }
  });

  form?.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!currentOrder) return;

    const receiverName = document.getElementById('edit-receiver-name')?.value?.trim() || '';
    const receiverPhone = document.getElementById('edit-receiver-phone')?.value?.trim() || '';
    const selectedAddressId = addrSelect?.value || '';

    if (!receiverName) {
      toast.warning('Vui lòng nhập tên người nhận.');
      return;
    }
    if (!/^(0|\+84)[0-9]{9,10}$/.test(receiverPhone)) {
      toast.warning('Số điện thoại người nhận không hợp lệ.');
      return;
    }

    const saveBtn = document.getElementById('btn-save-edit-delivery');
    try {
      if (saveBtn) {
        saveBtn.disabled = true;
        saveBtn.textContent = 'Đang lưu...';
      }
      await orderApi.updateOwnOrderDeliveryInfo(currentOrder.orderId, {
        receiverName,
        receiverPhone,
        addressId: selectedAddressId ? Number(selectedAddressId) : null
      });
      closeModal();
      toast.success('Cập nhật thông tin nhận hàng thành công!');
      await loadOrderAndDebt();
    } catch (err) {
      toast.error(err.message || 'Không thể cập nhật thông tin nhận hàng.');
    } finally {
      if (saveBtn) {
        saveBtn.disabled = false;
        saveBtn.textContent = 'Lưu thay đổi';
      }
    }
  });
}

async function openEditDeliveryModal(order) {
  document.getElementById('edit-receiver-name').value = order.receiverName || '';
  document.getElementById('edit-receiver-phone').value = order.receiverPhone || '';
  document.getElementById('edit-otp-code').value = '';
  document.getElementById('edit-otp-verify-row')?.classList.add('hidden');
  document.getElementById('edit-new-address-box')?.classList.add('hidden');
  editVerifiedPhone = null;

  try {
    const cfg = await userApi.getOtpConfig();
    editOtpRequired = cfg?.otpRequired !== false;
  } catch {
    editOtpRequired = true;
  }

  updateEditOtpVisibility();
  await loadEditAddressOptions('');
  document.getElementById('edit-delivery-modal')?.classList.add('od-modal-overlay--open');
}

function updateEditOtpVisibility() {
  const otpBox = document.getElementById('edit-otp-box');
  if (!otpBox || !currentOrder) return;
  const phone = document.getElementById('edit-receiver-phone')?.value?.trim() || '';
  const customerPhone = currentOrder.customer?.phone || '';
  const isUnchanged = phone === currentOrder.receiverPhone || phone === customerPhone || phone === editVerifiedPhone;
  const needOtp = editOtpRequired && /^(0|\+84)[0-9]{9,10}$/.test(phone) && !isUnchanged;
  otpBox.classList.toggle('hidden', !needOtp);
}

async function loadEditAddressOptions(preselectId) {
  const select = document.getElementById('edit-address-select');
  if (!select) return;
  try {
    editAddresses = (await userApi.getAddresses()) || [];
  } catch {
    editAddresses = [];
  }
  select.replaceChildren(new Option('Giữ nguyên địa chỉ hiện tại của đơn hàng', ''));
  editAddresses.forEach((addr) => {
    const label = `${addr.address}${addr.isDefault ? ' (Mặc định)' : ''}`;
    select.appendChild(new Option(label, String(addr.addressId)));
  });
  if (preselectId) {
    select.value = String(preselectId);
  }
  updateSelectedAddressDistanceHint();
}

async function updateSelectedAddressDistanceHint() {
  const noteEl = document.getElementById('edit-address-distance-note');
  const select = document.getElementById('edit-address-select');
  if (!noteEl || !select || !currentOrder) return;
  const selectedId = select.value;
  if (!selectedId || currentOrder.deliveryMethod !== 'SHIPPING') {
    noteEl.classList.add('hidden');
    return;
  }
  const addr = editAddresses.find((a) => String(a.addressId) === String(selectedId));
  if (!addr || addr.latitude == null || addr.longitude == null) {
    noteEl.textContent = '⚠ Địa chỉ này chưa có tọa độ ghim bản đồ.';
    noteEl.classList.remove('hidden');
    return;
  }
  try {
    const info = await deliveryApi.checkDeliveryDistance(addr.latitude, addr.longitude);
    noteEl.textContent = info.deliverable
      ? `✓ Khoảng cách: ${info.distanceKm} km (trong phạm vi giao hàng).`
      : `⚠ Khoảng cách: ${info.distanceKm} km — vượt bán kính giao hàng (${info.maxRadiusKm} km).`;
    noteEl.classList.remove('hidden');
  } catch {
    noteEl.classList.add('hidden');
  }
}

async function ensureEditProvincesLoaded() {
  if (editProvincesLoaded) return;
  const provSelect = document.getElementById('edit-addr-province');
  if (!provSelect) return;
  try {
    const list = await provincesApi.getProvinces();
    list.forEach((p) => provSelect.appendChild(new Option(p.name, String(p.code))));
    editProvincesLoaded = true;
  } catch {
    toast.error('Không thể tải danh sách Tỉnh/Thành phố.');
  }
}

async function initEditAddressMap() {
  const container = document.getElementById('edit-addr-map');
  if (!container) return;
  if (editMapPicker) {
    setTimeout(() => editMapPicker?.invalidateSize?.(), 200);
    return;
  }
  let storeInfo = {};
  try {
    storeInfo = (await deliveryApi.getStoreInfo()) || {};
  } catch {
    storeInfo = {};
  }
  editMapPicker = new MapPicker({
    container,
    storeInfo,
    onLocationChange: (loc) => {
      editNewAddressCoords = { lat: loc.lat, lng: loc.lng };
      const badge = document.getElementById('edit-addr-dist-badge');
      if (badge && loc) {
        if (loc.distanceKm != null) {
          badge.textContent = loc.deliverable
            ? `Khoảng cách: ${loc.distanceKm} km (Hợp lệ)`
            : `Khoảng cách: ${loc.distanceKm} km (Ngoài bán kính ${loc.maxRadiusKm} km)`;
        }
      }
    }
  });
  setTimeout(() => editMapPicker?.invalidateSize?.(), 250);
}

function buildNewAddressFullString() {
  const p = document.getElementById('edit-addr-province')?.selectedOptions?.[0]?.textContent?.trim();
  const d = document.getElementById('edit-addr-district')?.selectedOptions?.[0]?.textContent?.trim();
  const w = document.getElementById('edit-addr-ward')?.selectedOptions?.[0]?.textContent?.trim();
  const detail = document.getElementById('edit-addr-detail')?.value?.trim();
  const parts = [detail, w && !w.startsWith('--') ? w : '', d && !d.startsWith('--') ? d : '', p && !p.startsWith('--') ? p : ''].filter(Boolean);
  return parts.join(', ');
}
