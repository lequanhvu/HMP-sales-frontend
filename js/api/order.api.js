/**
 * order.api.js — Các API liên quan đến Đơn hàng và Sổ địa chỉ khách hàng
 */

import { client } from './client.js';

export const orderApi = {
  /**
   * Tạo đơn hàng mới từ khách hàng
   * @param {Object} data - { receiverName, receiverPhone, addressId, note, items }
   * @returns {Promise<Object>}
   */
  createOrder(data) {
    return client.post('/orders', data);
  },

  /**
   * Lấy danh sách đơn hàng của khách hàng
   * @param {Object} params - { page, size, status, dateFrom, dateTo }
   * @returns {Promise<Object>}
   */
  getMyOrders(params = {}) {
    const searchParams = new URLSearchParams();
    Object.entries(params).forEach(([key, val]) => {
      if (val !== undefined && val !== null && val !== '') {
        searchParams.append(key, val);
      }
    });
    const qs = searchParams.toString();
    return client.get(qs ? `/orders?${qs}` : '/orders');
  },

  /**
   * Lấy chi tiết đơn hàng theo ID
   * @param {number|string} orderId
   * @returns {Promise<Object>}
   */
  getOrderById(orderId) {
    return client.get(`/orders/${orderId}`);
  },

  /**
   * Gửi mã OTP xác thực SĐT người nhận khi đặt / sửa đơn hàng
   * @param {string} phone
   * @returns {Promise<Object>}
   */
  requestOrderOtp(phone) {
    return client.post('/orders/otp/request', { phone });
  },

  /**
   * Xác minh mã OTP SĐT người nhận đơn hàng
   * @param {string} phone
   * @param {string} otp
   * @returns {Promise<Object>}
   */
  verifyOrderOtp(phone, otp) {
    return client.post('/orders/otp/verify', { phone, otp });
  },

  /**
   * Hủy đơn hàng
   * @param {number|string} orderId
   * @param {string} reason
   * @returns {Promise<Object>}
   */
  cancelOrder(orderId, reason) {
    return client.post(`/orders/${orderId}/cancel`, { reason });
  },

  /**
   * Hoàn tác hủy đơn hàng trong vòng 60 phút
   * @param {number|string} orderId
   * @returns {Promise<Object>}
   */
  undoCancelOrder(orderId) {
    return client.post(`/orders/${orderId}/undo-cancel`);
  },

  /**
   * Lấy danh sách sổ địa chỉ nhận hàng của khách hàng
   * @returns {Promise<Array>}
   */
  getMyAddresses() {
    return client.get('/me/addresses');
  },

  /**
   * Thêm địa chỉ mới vào sổ địa chỉ
   * @param {Object} data - { address, isDefault }
   * @returns {Promise<Object>}
   */
  createAddress(data) {
    return client.post('/me/addresses', data);
  },

  // =========================================================================
  // API QUẢN LÝ ĐƠN HÀNG (ADMIN & MANAGER)
  // =========================================================================

  /**
   * Lấy danh sách toàn bộ đơn hàng cho Admin / Manager
   * @param {Object} params - { orderId, dateFrom, dateTo, customerName, customerPhone, customerEmail, status, page, size }
   * @returns {Promise<Object>}
   */
  getManagerOrders(params = {}) {
    const searchParams = new URLSearchParams();
    Object.entries(params).forEach(([key, val]) => {
      if (val !== undefined && val !== null && val !== '') {
        searchParams.append(key, val);
      }
    });
    const qs = searchParams.toString();
    return client.get(qs ? `/manager/orders?${qs}` : '/manager/orders');
  },

  /**
   * Lấy thống kê tổng hợp đơn hàng theo bộ lọc hiện tại (không tính tiền đơn hủy)
   * @param {Object} params - { orderId, dateFrom, dateTo, customerName, customerPhone, customerEmail, status }
   * @returns {Promise<Object>}
   */
  getManagerOrderStats(params = {}) {
    const searchParams = new URLSearchParams();
    Object.entries(params).forEach(([key, val]) => {
      if (val !== undefined && val !== null && val !== '') {
        searchParams.append(key, val);
      }
    });
    const qs = searchParams.toString();
    return client.get(qs ? `/manager/orders/stats${qs}` : '/manager/orders/stats');
  },

  /**
   * Admin / Manager tạo đơn hàng hộ khách hàng
   * @param {Object} payload - { customerId, receiverName, receiverPhone, shippingAddress, deliveryMethod, note, items }
   * @returns {Promise<Object>}
   */
  createOrderForCustomer(payload) {
    return client.post('/manager/orders', payload);
  },

  /**
   * Xem chi tiết đơn hàng bất kỳ (Admin / Manager)
   * @param {number|string} orderId
   * @returns {Promise<Object>}
   */
  getManagerOrderById(orderId) {
    return client.get(`/manager/orders/${orderId}`);
  },

  /**
   * Tính giá & chiết khấu đơn hàng (chỉ áp dụng khi PENDING, có đối chiếu expected*)
   * @param {number|string} orderId
   * @param {Object} payload - { discountAmount, expectedSubtotalAmount, expectedTotalAmount, items, note }
   * @returns {Promise<Object>}
   */
  calculateOrderPrice(orderId, payload) {
    return client.post(`/manager/orders/${orderId}/calculate`, payload);
  },

  /**
   * Xác nhận chốt giá đơn hàng (PENDING -> CONFIRMED)
   * @param {number|string} orderId
   * @returns {Promise<Object>}
   */
  confirmManagerOrder(orderId) {
    return client.post(`/manager/orders/${orderId}/confirm`);
  },

  /**
   * Cập nhật trạng thái tiến trình đơn hàng (CONFIRMED -> PROCESSING -> SHIPPING -> COMPLETED)
   * @param {number|string} orderId
   * @param {string} status
   * @param {string} [reason]
   * @returns {Promise<Object>}
   */
  updateManagerOrderStatus(orderId, status, reason = '') {
    return client.patch(`/manager/orders/${orderId}/status`, {
      status,
      reason: reason || null
    });
  },

  /**
   * Gửi mã OTP xác thực SĐT người nhận khi đặt / sửa đơn hàng
   * @param {string} phone
   * @returns {Promise<Object>}
   */
  requestOrderOtp(phone) {
    return client.post('/orders/otp/request', { phone });
  },

  /**
   * Xác minh mã OTP SĐT người nhận đơn hàng
   * @param {string} phone
   * @param {string} otp
   * @returns {Promise<Object>}
   */
  verifyOrderOtp(phone, otp) {
    return client.post('/orders/otp/verify', { phone, otp });
  },

  /**
   * Hủy đơn hàng từ phía Quản lý / Admin
   * @param {number|string} orderId
   * @param {string} [reason]
   * @returns {Promise<Object>}
   */
  cancelManagerOrder(orderId, reason = '') {
    return client.post(`/manager/orders/${orderId}/cancel`, {
      reason: reason || null
    });
  },

  /**
   * Hoàn tác hủy đơn hàng (chỉ áp dụng đơn do Quản lý/Admin hủy)
   * @param {number|string} orderId
   * @returns {Promise<Object>}
   */
  undoCancelManagerOrder(orderId) {
    return client.post(`/manager/orders/${orderId}/undo-cancel`);
  },

  /**
   * Khách hàng cập nhật thông tin nhận hàng (tên, SĐT, địa chỉ) khi đơn PENDING
   * @param {number|string} orderId
   * @param {Object} payload - { receiverName, receiverPhone, addressId }
   * @returns {Promise<Object>}
   */
  updateOwnOrderDeliveryInfo(orderId, payload) {
    return client.patch(`/orders/${orderId}/delivery-info`, payload);
  },

  /**
   * Admin / Quản lý cập nhật thông tin đơn hàng (khách hàng, người nhận, SĐT, địa chỉ)
   * @param {number|string} orderId
   * @param {Object} payload - { customerId, receiverName, receiverPhone, shippingAddress }
   * @returns {Promise<Object>}
   */
  updateManagerOrderInfo(orderId, payload) {
    return client.patch(`/manager/orders/${orderId}/delivery-info`, payload);
  }
};
