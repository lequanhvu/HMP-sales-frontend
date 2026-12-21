/**
 * manager-user.api.js — Dịch vụ API Quản lý Khách hàng & Nhân sự cấp Quản lý (Manager)
 */

import { client } from './client.js';

export const managerUserApi = {
  /**
   * Tìm kiếm & lọc danh sách người dùng (CUSTOMER, MANAGER) có phân trang
   * GET /api/v1/manager/users
   */
  listUsers(params = {}) {
    return client.get('/manager/users', params);
  },

  /**
   * Gợi ý tìm kiếm người dùng tức thời từ RAM Backend (loại trừ ADMIN)
   * GET /api/v1/manager/users/suggestions
   */
  getUserSuggestions(keyword, limit = 7, role = null) {
    const params = { keyword, limit };
    if (role) params.role = role;
    return client.get('/manager/users/suggestions', params);
  },

  /**
   * Lấy thông tin chi tiết hồ sơ người dùng theo ID
   * GET /api/v1/manager/users/{userId}
   */
  getUserDetail(userId) {
    return client.get(`/manager/users/${userId}`);
  },

  /**
   * Lấy danh sách địa chỉ đặt hàng của người dùng có phân trang
   * GET /api/v1/manager/users/{userId}/addresses
   */
  getUserAddresses(userId, params = {}) {
    return client.get(`/manager/users/${userId}/addresses`, params);
  },

  /**
   * Lấy lịch sử đơn hàng của người dùng có phân trang
   * GET /api/v1/manager/users/{userId}/orders
   */
  getUserOrders(userId, params = {}) {
    return client.get(`/manager/users/${userId}/orders`, params);
  },

  /**
   * Khóa tài khoản người dùng
   * POST /api/v1/manager/users/{userId}/lock
   */
  lockUser(userId) {
    return client.post(`/manager/users/${userId}/lock`, {});
  },

  /**
   * Mở khóa tài khoản người dùng
   * POST /api/v1/manager/users/{userId}/unlock
   */
  unlockUser(userId) {
    return client.post(`/manager/users/${userId}/unlock`, {});
  }
};
