/**
 * dashboard.api.js — Dịch vụ gọi API dữ liệu thống kê tổng quan (Admin & Quản lý)
 */

import { client } from './client.js';

export const dashboardApi = {
  /**
   * Lấy dữ liệu tổng quan Dashboard dành cho Admin (GET /api/v1/admin/dashboard/overview)
   */
  getAdminOverview() {
    return client.get('/admin/dashboard/overview');
  },

  /**
   * Lấy dữ liệu tổng quan Dashboard dành cho Quản lý (GET /api/v1/manager/dashboard/overview)
   */
  getManagerOverview() {
    return client.get('/manager/dashboard/overview');
  },

  /**
   * Lấy tổng số lượng sản phẩm từ backend (GET /api/v1/products?size=1)
   */
  async getProductsTotal() {
    try {
      const res = await client.get('/products', { page: 0, size: 1 });
      const total = res?.meta?.totalElements ?? res?.totalElements;
      if (typeof total === 'number') {
        return total;
      }
      return 0;
    } catch {
      return 0;
    }
  },

  /**
   * Lấy tổng số lượng đơn hàng toàn hệ thống (GET /api/v1/manager/orders?size=1)
   */
  async getOrdersTotal() {
    try {
      const res = await client.get('/manager/orders', { page: 0, size: 1 });
      const total = res?.meta?.totalElements ?? res?.totalElements;
      if (typeof total === 'number') {
        return total;
      }
      return 0;
    } catch {
      return 0;
    }
  },

  /**
   * Lấy tổng số lượng người dùng từ backend (GET /api/v1/admin/users?size=1)
   */
  async getUsersTotal() {
    try {
      const res = await client.get('/admin/users', { page: 0, size: 1 });
      const total = res?.meta?.totalElements ?? res?.totalElements;
      if (typeof total === 'number') {
        return total;
      }
      return 0;
    } catch {
      return 0;
    }
  },

  /**
   * Lấy tổng số lượng khách hàng & quản lý dành cho Manager (GET /api/v1/manager/users?size=1)
   */
  async getManagerUsersTotal() {
    try {
      const res = await client.get('/manager/users', { page: 0, size: 1 });
      const total = res?.meta?.totalElements ?? res?.totalElements;
      if (typeof total === 'number') {
        return total;
      }
      return 0;
    } catch {
      return 0;
    }
  },

  /**
   * Lấy số lượng đơn hàng theo trạng thái (PENDING, PROCESSING, COMPLETED, CANCELLED)
   * GET /api/v1/manager/orders?status={status}&size=1
   */
  async getOrdersCountByStatus(status) {
    try {
      const res = await client.get('/manager/orders', { status, page: 0, size: 1 });
      const total = res?.meta?.totalElements ?? res?.totalElements;
      if (typeof total === 'number') {
        return total;
      }
      return null;
    } catch {
      return null;
    }
  },

  /**
   * Lấy danh sách đơn hàng mới nhất (GET /api/v1/manager/orders?size=5)
   */
  async getLatestOrders(limit = 5) {
    try {
      const res = await client.get('/manager/orders', { page: 0, size: limit });
      const items = res?.result || res?.content;
      if (Array.isArray(items)) {
        return items;
      }
      return [];
    } catch {
      return [];
    }
  },

  /**
   * Lấy số lượng thông báo chưa đọc (GET /api/v1/notifications/unread-count)
   */
  async getUnreadNotificationsCount() {
    try {
      const res = await client.get('/notifications/unread-count');
      if (res && typeof res.unreadCount === 'number') {
        return res.unreadCount;
      }
      return 1;
    } catch {
      return 1;
    }
  }
};
