/**
 * admin-user.api.js — Dịch vụ API Quản trị Người dùng (Admin)
 */

import { client } from './client.js';

export const adminUserApi = {
  /**
   * Tìm kiếm & lọc danh sách người dùng có phân trang
   * GET /api/v1/admin/users
   */
  listUsers(params = {}) {
    return client.get('/admin/users', params);
  },

  /**
   * Gợi ý tìm kiếm người dùng tức thời từ RAM Backend
   * GET /api/v1/admin/users/suggestions
   */
  getUserSuggestions(keyword, limit = 7, role = null) {
    const params = { keyword, limit };
    if (role) params.role = role;
    return client.get('/admin/users/suggestions', params);
  },

  /**
   * Lấy thông tin chi tiết hồ sơ người dùng theo ID
   * GET /api/v1/admin/users/{userId}
   */
  getUserDetail(userId) {
    return client.get(`/admin/users/${userId}`);
  },

  /**
   * Lấy danh sách địa chỉ đặt hàng của người dùng có phân trang
   * GET /api/v1/admin/users/{userId}/addresses
   */
  getUserAddresses(userId, params = {}) {
    return client.get(`/admin/users/${userId}/addresses`, params);
  },

  /**
   * Lấy lịch sử đơn hàng của người dùng có phân trang
   * GET /api/v1/admin/users/{userId}/orders
   */
  getUserOrders(userId, params = {}) {
    return client.get(`/admin/users/${userId}/orders`, params);
  },

  /**
   * Khóa tài khoản người dùng
   * POST /api/v1/admin/users/{userId}/lock
   */
  lockUser(userId) {
    return client.post(`/admin/users/${userId}/lock`, {});
  },

  /**
   * Mở khóa tài khoản người dùng
   * POST /api/v1/admin/users/{userId}/unlock
   */
  unlockUser(userId) {
    return client.post(`/admin/users/${userId}/unlock`, {});
  },

  /**
   * Xóa tài khoản người dùng
   * DELETE /api/v1/admin/users/{userId}
   */
  deleteUser(userId) {
    return client.delete(`/admin/users/${userId}`);
  },

  /**
   * Tạo tài khoản Quản lý (Google identity)
   * POST /api/v1/admin/managers
   */
  createManager(payload) {
    return client.post('/admin/managers', payload);
  }
};
