/**
 * manager-dashboard.js — Điều khiển logic hiển thị trang Tổng quan Quản lý (HMP)
 */

import { initCommonLayout } from '../components/component-loader.js';
import { requireManagerAuth } from '../auth/auth.guard.js';
import { dashboardApi } from '../api/dashboard.api.js';
import { toast } from '../components/toast.js';

async function setupDashboard() {
  // Nạp đồng bộ Header Quản lý và Footer chung
  await initCommonLayout();

  try {
    const isAuthorized = await requireManagerAuth();
    if (!isAuthorized) return;
    await loadManagerMetrics();
  } catch (err) {
    console.warn('[ManagerDashboard] Lỗi khi nạp quyền/thống kê:', err);
  }
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', setupDashboard);
} else {
  setupDashboard();
}

/**
 * Nạp các chỉ số trạng thái đơn hàng & danh sách đơn hàng mới nhất từ Backend
 */
async function loadManagerMetrics() {
  const pendingCountEl = document.getElementById('metric-pending-count');
  const processingCountEl = document.getElementById('metric-processing-count');
  const completedCountEl = document.getElementById('metric-completed-count');
  const ordersContainer = document.getElementById('latest-orders-container');

  try {
    const [pendingCount, processingCount, completedCount, latestOrders] = await Promise.all([
      dashboardApi.getOrdersCountByStatus('PENDING'),
      dashboardApi.getOrdersCountByStatus('PROCESSING'),
      dashboardApi.getOrdersCountByStatus('COMPLETED'),
      dashboardApi.getLatestOrders(4)
    ]);

    if (pendingCount !== null && pendingCountEl) {
      pendingCountEl.textContent = formatNumber(pendingCount);
    }
    if (processingCount !== null && processingCountEl) {
      processingCountEl.textContent = formatNumber(processingCount);
    }
    if (completedCount !== null && completedCountEl) {
      completedCountEl.textContent = formatNumber(completedCount);
    }

    if (ordersContainer && Array.isArray(latestOrders) && latestOrders.length > 0) {
      ordersContainer.replaceChildren();
      latestOrders.forEach(order => {
        const row = document.createElement('div');
        row.className = 'manager-order-row';

        const codeDiv = document.createElement('div');
        codeDiv.className = 'manager-order-code';
        const codeSpan = document.createElement('span');
        codeSpan.className = 'manager-order-hash';
        codeSpan.textContent = '#' + (order.orderCode || `DH${order.orderId || ''}`);
        codeDiv.appendChild(codeSpan);

        const dateDiv = document.createElement('div');
        dateDiv.className = 'manager-order-date';
        dateDiv.textContent = formatDate(order.createdAt);

        row.appendChild(codeDiv);
        row.appendChild(dateDiv);
        ordersContainer.appendChild(row);
      });
    }
  } catch (err) {
    console.warn('[ManagerDashboard] Không thể tải dữ liệu chỉ số thống kê động:', err);
    toast.info('Đang hiển thị dữ liệu chỉ số điều hành mặc định.');
  }
}

/**
 * Định dạng số theo chuẩn Việt Nam
 */
function formatNumber(num) {
  if (num === null || num === undefined || isNaN(num)) return '0';
  return Number(num).toLocaleString('vi-VN');
}

/**
 * Định dạng ngày theo định dạng DD/MM/YYYY
 */
function formatDate(dateStr) {
  if (!dateStr) return '19/11/2026';
  try {
    const d = new Date(dateStr);
    if (isNaN(d.getTime())) return dateStr;
    const day = String(d.getDate()).padStart(2, '0');
    const month = String(d.getMonth() + 1).padStart(2, '0');
    const year = d.getFullYear();
    return `${day}/${month}/${year}`;
  } catch {
    return '19/11/2026';
  }
}
