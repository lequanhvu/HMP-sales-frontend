/**
 * role-orders.js — Bộ điều khiển trang Quản lý Đơn hàng dùng chung cho Admin & Manager
 */

import { requireStaffAuth } from '../auth/auth.guard.js';
import { initCommonLayout } from '../components/component-loader.js';
import { renderPagination } from '../components/pagination.js';
import { showConfirmModal } from '../components/confirm-modal.js';
import { toast } from '../components/toast.js';
import { orderApi } from '../api/order.api.js';
import { formatDateTime } from '../utils/format.js';
import { getStatusBadgeClass, translateOrderStatus } from '../utils/i18n.js';
import { debounce } from '../utils/debounce.js';

const state = {
  page: 0,
  size: 10,
  status: '',
  keyword: '',
  dateFrom: '',
  dateTo: ''
};

document.addEventListener('DOMContentLoaded', async () => {
  await initCommonLayout();
  const user = await requireStaffAuth();
  if (!user) return;

  bindEvents();
  await Promise.all([loadOrderStats(), loadOrders()]);
});

function bindEvents() {
  const statusSelect = document.getElementById('filter-status');
  const searchInput = document.getElementById('filter-keyword');
  const dateFromInput = document.getElementById('filter-date-from');
  const dateToInput = document.getElementById('filter-date-to');
  const searchBtn = document.getElementById('btn-filter-search');
  const resetBtn = document.getElementById('btn-filter-reset');

  if (statusSelect) {
    statusSelect.addEventListener('change', () => {
      state.status = statusSelect.value || '';
      state.page = 0;
      loadOrders();
    });
  }

  if (searchInput) {
    searchInput.addEventListener('input', debounce(() => {
      state.keyword = searchInput.value.trim();
      state.page = 0;
      loadOrders();
    }, 350));
  }

  if (searchBtn) {
    searchBtn.addEventListener('click', () => {
      state.keyword = searchInput ? searchInput.value.trim() : '';
      state.status = statusSelect ? statusSelect.value : '';
      state.dateFrom = dateFromInput ? dateFromInput.value : '';
      state.dateTo = dateToInput ? dateToInput.value : '';
      state.page = 0;
      loadOrders();
    });
  }

  if (resetBtn) {
    resetBtn.addEventListener('click', () => {
      if (searchInput) searchInput.value = '';
      if (statusSelect) statusSelect.value = '';
      if (dateFromInput) dateFromInput.value = '';
      if (dateToInput) dateToInput.value = '';
      state.keyword = '';
      state.dateFrom = '';
      state.dateTo = '';
      state.status = '';
      state.page = 0;
      loadOrders();
    });
  }
}

function buildFilterParams() {
  const params = {
    page: state.page,
    size: state.size
  };

  if (state.status) params.status = state.status;
  if (state.dateFrom) params.dateFrom = state.dateFrom;
  if (state.dateTo) params.dateTo = state.dateTo;

  const kw = state.keyword;
  if (kw) {
    const cleanId = kw.replace(/^#/, '');
    if (/^\d{1,8}$/.test(cleanId) && !cleanId.startsWith('0')) {
      params.orderId = Number(cleanId);
    } else if (/^0\d{7,11}$/.test(cleanId) || /^\d{9,12}$/.test(cleanId)) {
      params.customerPhone = cleanId;
    } else if (kw.includes('@')) {
      params.customerEmail = kw;
    } else {
      params.customerName = kw;
    }
  }

  return params;
}

async function loadOrderStats() {
  try {
    const [allRes, pendingRes, shippingRes, completedRes] = await Promise.all([
      orderApi.getManagerOrders({ size: 1 }),
      orderApi.getManagerOrders({ status: 'PENDING', size: 1 }),
      orderApi.getManagerOrders({ status: 'SHIPPING', size: 1 }),
      orderApi.getManagerOrders({ status: 'COMPLETED', size: 1 })
    ]);

    setText('stat-total-orders', allRes?.meta?.totalElements ?? 0);
    setText('stat-pending-orders', pendingRes?.meta?.totalElements ?? 0);
    setText('stat-shipping-orders', shippingRes?.meta?.totalElements ?? 0);
    setText('stat-completed-orders', completedRes?.meta?.totalElements ?? 0);
  } catch (err) {
    console.warn('[role-orders] Không thể tải thống kê đơn hàng:', err);
  }
}

async function loadOrders() {
  const tbody = document.getElementById('orders-table-body');
  const emptyBox = document.getElementById('orders-empty');
  const tableWrap = document.getElementById('orders-table-wrap');
  const metaEl = document.getElementById('orders-meta-text');
  const paginationEl = document.getElementById('orders-pagination');

  try {
    const pageData = await orderApi.getManagerOrders(buildFilterParams());
    const items = pageData?.result || pageData?.content || [];
    const meta = pageData?.meta || { page: 0, size: state.size, totalElements: items.length, totalPages: 1 };

    if (items.length === 0) {
      if (tbody) tbody.replaceChildren();
      tableWrap?.classList.add('hidden');
      emptyBox?.classList.remove('hidden');
      if (metaEl) metaEl.textContent = 'Hiển thị 0 trong tổng số 0 đơn hàng';
      renderPagination(paginationEl, { page: 0, totalPages: 0 }, { onPageChange: () => {} });
      return;
    }

    tableWrap?.classList.remove('hidden');
    emptyBox?.classList.add('hidden');

    const template = document.getElementById('order-row-template');
    const fragment = document.createDocumentFragment();
    const startIdx = meta.page * meta.size;

    items.forEach((order, index) => {
      const clone = template.content.cloneNode(true);

      const sttEl = clone.querySelector('.orders-table__stt');
      const codeEl = clone.querySelector('.orders-table__code');
      const nameEl = clone.querySelector('.orders-table__customer-name');
      const phoneEl = clone.querySelector('.orders-table__customer-phone');
      const dateEl = clone.querySelector('.orders-table__date');
      const totalEl = clone.querySelector('.orders-table__total');
      const paidEl = clone.querySelector('.orders-table__paid');
      const badgeEl = clone.querySelector('.order-badge');
      const detailLink = clone.querySelector('.orders-icon-btn--view');
      const editLink = clone.querySelector('.orders-icon-btn--edit');
      const lockBtn = clone.querySelector('.orders-icon-btn--lock');

      if (sttEl) sttEl.textContent = String(startIdx + index + 1);
      if (codeEl) codeEl.textContent = `#${order.orderId}`;
      if (nameEl) nameEl.textContent = order.customer?.fullName || order.receiverName || 'Khách hàng';
      if (phoneEl) phoneEl.textContent = order.receiverPhone || order.customer?.phone || '-';
      if (dateEl) dateEl.textContent = formatDateTime(order.createdAt);

      if (totalEl) {
        if (order.totalAmount === null || order.totalAmount === undefined) {
          totalEl.textContent = 'Chưa tính giá';
          totalEl.classList.add('orders-table__money--muted');
        } else {
          totalEl.textContent = formatMoneyPlain(order.totalAmount);
        }
      }

      if (paidEl) {
        if (order.paidAmount === null || order.paidAmount === undefined) {
          paidEl.textContent = '0';
          paidEl.classList.add('orders-table__money--muted');
        } else {
          paidEl.textContent = formatMoneyPlain(order.paidAmount);
        }
      }

      if (badgeEl) {
        badgeEl.textContent = translateOrderStatus(order.status);
        badgeEl.className = `order-badge ${getStatusBadgeClass(order.status)}`;
      }

      const detailHref = `./order-detail.html?id=${encodeURIComponent(order.orderId)}`;
      const editHref = `./order-edit.html?id=${encodeURIComponent(order.orderId)}`;
      if (detailLink) detailLink.href = detailHref;
      if (editLink) {
        editLink.href = editHref;
        if (order.status !== 'PENDING') {
          editLink.title = 'Chỉ chỉnh sửa giá khi đơn Chờ xác nhận (xem chi tiết)';
        }
      }

      if (lockBtn) {
        const isCancelled = order.status === 'CANCELLED';
        const canCancel = ['PENDING', 'CONFIRMED', 'PROCESSING', 'SHIPPING'].includes(order.status);
        const lockSvg = lockBtn.querySelector('.orders-icon-svg--lock');
        const unlockSvg = lockBtn.querySelector('.orders-icon-svg--unlock');

        lockBtn.classList.remove('orders-icon-btn--lock-open', 'orders-icon-btn--lock-closed');
        if (isCancelled) {
          lockSvg?.classList.add('hidden');
          unlockSvg?.classList.remove('hidden');
          lockBtn.classList.add('orders-icon-btn--lock-closed');
          lockBtn.title = 'Đơn đã hủy — Bấm để mở khóa (hoàn tác hủy)';
          lockBtn.disabled = false;
          lockBtn.addEventListener('click', () => {
            showConfirmModal({
              title: `Hoàn tác hủy đơn #${order.orderId}`,
              message: `Khôi phục đơn hàng #${order.orderId} về trạng thái trước khi hủy?`,
              confirmText: 'Hoàn tác hủy',
              type: 'primary',
              icon: 'restore',
              onConfirm: async () => {
                try {
                  await orderApi.undoCancelManagerOrder(order.orderId);
                  toast.success(`Đã hoàn tác hủy đơn #${order.orderId}.`);
                  await Promise.all([loadOrderStats(), loadOrders()]);
                } catch (err) {
                  toast.error(err.message || 'Không thể hoàn tác hủy đơn hàng.');
                }
              }
            });
          });
        } else {
          lockSvg?.classList.remove('hidden');
          unlockSvg?.classList.add('hidden');
          lockBtn.classList.add('orders-icon-btn--lock-open');
          lockBtn.disabled = !canCancel;
          lockBtn.title = canCancel ? 'Khóa / Hủy đơn hàng' : 'Đơn đã hoàn thành';
          if (canCancel) {
            lockBtn.addEventListener('click', () => {
              showConfirmModal({
                title: `Hủy đơn hàng #${order.orderId}`,
                message: `Bạn có chắc muốn hủy đơn hàng #${order.orderId} không?`,
                confirmText: 'Hủy đơn',
                type: 'danger',
                onConfirm: async () => {
                  try {
                    await orderApi.cancelManagerOrder(order.orderId, '');
                    toast.success(`Đã hủy đơn hàng #${order.orderId}.`);
                    await Promise.all([loadOrderStats(), loadOrders()]);
                  } catch (err) {
                    toast.error(err.message || 'Không thể hủy đơn hàng.');
                  }
                }
              });
            });
          }
        }
      }

      fragment.appendChild(clone);
    });

    tbody.replaceChildren(fragment);

    const fromNum = startIdx + 1;
    const toNum = startIdx + items.length;
    if (metaEl) {
      metaEl.textContent = `Hiển thị ${fromNum} - ${toNum} trong tổng số ${meta.totalElements} đơn hàng`;
    }

    renderPagination(paginationEl, meta, {
      showFirstLast: true,
      onPageChange: (nextPage) => {
        state.page = nextPage;
        loadOrders();
      }
    });
  } catch (err) {
    toast.error(err.message || 'Không thể tải danh sách đơn hàng.');
  }
}

function setText(id, val) {
  const el = document.getElementById(id);
  if (el) el.textContent = String(val);
}

function formatMoneyPlain(amount) {
  return new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 0 }).format(amount || 0);
}
