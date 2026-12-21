/**
 * manager-dashboard.js — Điều khiển logic hiển thị trang Tổng quan Quản lý (HMP)
 */

import { initCommonLayout } from '../components/component-loader.js';
import { requireManagerAuth } from '../auth/auth.guard.js';
import { dashboardApi } from '../api/dashboard.api.js';
import { renderDashboardOverview } from '../utils/dashboard-charts.js';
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
 * Nạp dữ liệu tổng quan thực tế từ Backend và render các thẻ + biểu đồ
 */
async function loadDashboardMetrics() {
  try {
    const overview = await dashboardApi.getManagerOverview();
    renderDashboardOverview(overview);
  } catch (err) {
    console.warn('[ManagerDashboard] Không thể tải dữ liệu thống kê tổng quan:', err);
    toast.error('Không thể tải dữ liệu thống kê tổng quan.');
  }
}
