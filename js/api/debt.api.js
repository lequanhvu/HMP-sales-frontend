/**
 * debt.api.js — Các API quản lý công nợ khách hàng (Admin/Manager) & xem công nợ (Customer)
 */

import { client } from './client.js';

function buildQuery(params = {}) {
  const searchParams = new URLSearchParams();
  Object.entries(params).forEach(([key, val]) => {
    if (val !== undefined && val !== null && val !== '') {
      searchParams.append(key, val);
    }
  });
  const qs = searchParams.toString();
  return qs ? `?${qs}` : '';
}

export const debtApi = {
  /**
   * Lấy danh sách công nợ toàn hệ thống (Admin / Manager)
   * @param {Object} params - { keyword, orderId, isCompleted, page, size }
   * @returns {Promise<Object>}
   */
  getManagerDebts(params = {}) {
    return client.get(`/manager/debts${buildQuery(params)}`);
  },

  /**
   * Lấy thống kê tổng hợp công nợ toàn hệ thống theo bộ lọc (Admin / Manager)
   * @param {Object} params - { keyword, orderId, isCompleted, updatedFrom, updatedTo }
   * @returns {Promise<Object>}
   */
  getManagerDebtStats(params = {}) {
    return client.get(`/manager/debts/stats${buildQuery(params)}`);
  },

  /**
   * Xem chi tiết công nợ theo ID (Admin / Manager)
   * @param {number|string} debtId
   * @returns {Promise<Object>}
   */
  getManagerDebtDetail(debtId) {
    return client.get(`/manager/debts/${debtId}`);
  },

  /**
   * Tra cứu công nợ theo mã đơn hàng (Admin / Manager)
   * @param {number|string} orderId
   * @returns {Promise<Object>}
   */
  getDebtByOrderId(orderId) {
    return client.get(`/manager/orders/${orderId}/debt`);
  },

  /**
   * Khởi tạo công nợ cho đơn hàng (hỗ trợ FormData nếu đính kèm ảnh cho khoản paidAmount ban đầu)
   * @param {FormData|Object} payload
   * @returns {Promise<Object>}
   */
  createDebt(payload) {
    return client.post('/manager/debts', payload);
  },

  /**
   * Ghi nhận một lần thanh toán đã xác nhận (hỗ trợ FormData kèm ảnh chứng từ)
   * @param {number|string} debtId
   * @param {FormData|Object} payload
   * @returns {Promise<Object>}
   */
  recordDebtPayment(debtId, payload) {
    return client.post(`/manager/debts/${debtId}/payments`, payload);
  },

  /**
   * Chỉnh sửa thông tin một giao dịch thanh toán công nợ (Admin / Manager)
   * @param {number|string} debtId
   * @param {number|string} paymentId
   * @param {FormData|Object} payload - { amount, paymentMethod, note, image/imageEvidence }
   * @returns {Promise<Object>}
   */
  updateDebtPayment(debtId, paymentId, payload) {
    return client.patch(`/manager/debts/${debtId}/payments/${paymentId}`, payload);
  },

  /**
   * Khách hàng xem danh sách công nợ của chính mình (chỉ đọc)
   * @param {Object} params - { orderId, isCompleted, updatedFrom, updatedTo, page, size }
   * @returns {Promise<Object>}
   */
  getMyDebts(params = {}) {
    return client.get(`/debts${buildQuery(params)}`);
  },

  /**
   * Khách hàng lấy thống kê tổng hợp công nợ của chính mình theo bộ lọc (chỉ đọc)
   * @param {Object} params - { orderId, isCompleted, updatedFrom, updatedTo }
   * @returns {Promise<Object>}
   */
  getMyDebtStats(params = {}) {
    return client.get(`/debts/stats${buildQuery(params)}`);
  },

  /**
   * Khách hàng xem chi tiết một công nợ và lịch sử thanh toán của chính mình (chỉ đọc)
   * @param {number|string} debtId
   * @returns {Promise<Object>}
   */
  getMyDebtDetail(debtId) {
    return client.get(`/debts/${debtId}`);
  },

  /**
   * Khách hàng tra cứu công nợ theo mã đơn hàng của chính mình (chỉ đọc)
   * @param {number|string} orderId
   * @returns {Promise<Object>}
   */
  getMyDebtByOrderId(orderId) {
    return client.get(`/debts/order/${orderId}`);
  }
};
