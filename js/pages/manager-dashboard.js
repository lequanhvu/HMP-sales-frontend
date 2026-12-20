/**
 * manager-dashboard.js — Điều khiển logic hiển thị trang Tổng quan Quản lý (HMP)
 * Đồng bộ bố cục và chỉ số tổng quan với trang Admin Dashboard.
 */

import { initCommonLayout } from '../components/component-loader.js';
import { requireManagerAuth } from '../auth/auth.guard.js';
import { dashboardApi } from '../api/dashboard.api.js';
import { toast } from '../components/toast.js';

async function setupDashboard() {
  await initCommonLayout();

  try {
    const isAuthorized = await requireManagerAuth();
    if (!isAuthorized) return;
    await loadDashboardMetrics();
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
 * Nạp các chỉ số thống kê từ Backend và cập nhật giao diện
 */
async function loadDashboardMetrics() {
  const productsCountEl = document.getElementById('metric-products-count');
  const ordersCountEl = document.getElementById('metric-orders-count');
  const usersCountEl = document.getElementById('metric-users-count');
  const donutTotalEl = document.getElementById('donut-total-number');

  try {
    const [productsCount, ordersCount, usersCount] = await Promise.all([
      dashboardApi.getProductsTotal(),
      dashboardApi.getOrdersTotal(),
      dashboardApi.getManagerUsersTotal()
    ]);

    if (productsCountEl) productsCountEl.textContent = formatNumber(productsCount);
    if (ordersCountEl) {
      ordersCountEl.textContent = formatNumber(ordersCount);
      if (donutTotalEl) donutTotalEl.textContent = formatNumber(ordersCount);
    }
    if (usersCountEl) usersCountEl.textContent = formatNumber(usersCount);
  } catch (err) {
    console.warn('[ManagerDashboard] Không thể tải dữ liệu chỉ số thống kê động:', err);
    toast.info('Đang hiển thị dữ liệu chỉ số tổng quan mặc định.');
  }
}

/**
 * Định dạng số theo chuẩn Việt Nam
 */
function formatNumber(num) {
  if (num === null || num === undefined || isNaN(num)) return '0';
  return Number(num).toLocaleString('vi-VN');
}
