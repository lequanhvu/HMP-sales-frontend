/**
 * admin-setting.api.js — Dịch vụ API Cài đặt Hệ thống (Bảng màu, Thương hiệu, Thông số kỹ thuật)
 */

import { client } from './client.js';

export const adminSettingApi = {
  /* ==================== DANH MỤC BẢNG MÀU ==================== */

  /**
   * Tìm kiếm & phân trang danh sách màu sắc
   * GET /api/v1/admin/colors
   */
  listColors(params = {}) {
    return client.get('/admin/colors', params);
  },

  /**
   * Tạo mới màu sắc (hỗ trợ FormData kèm tệp ảnh hoặc JSON)
   * POST /api/v1/admin/colors
   */
  createColor(payload) {
    return client.post('/admin/colors', payload);
  },

  /**
   * Cập nhật màu sắc (hỗ trợ FormData kèm tệp ảnh hoặc JSON)
   * PATCH /api/v1/admin/colors/{colorId}
   */
  updateColor(colorId, payload) {
    return client.patch(`/admin/colors/${colorId}`, payload);
  },

  /**
   * Khóa màu sắc
   * POST /api/v1/admin/colors/{colorId}/lock
   */
  lockColor(colorId) {
    return client.post(`/admin/colors/${colorId}/lock`, {});
  },

  /**
   * Mở khóa màu sắc
   * POST /api/v1/admin/colors/{colorId}/unlock
   */
  unlockColor(colorId) {
    return client.post(`/admin/colors/${colorId}/unlock`, {});
  },

  /**
   * Xóa mềm màu sắc
   * DELETE /api/v1/admin/colors/{colorId}
   */
  deleteColor(colorId) {
    return client.delete(`/admin/colors/${colorId}`);
  },

  /* ==================== DANH MỤC THƯƠNG HIỆU ==================== */

  /**
   * Tìm kiếm & phân trang danh sách thương hiệu
   * GET /api/v1/admin/brands
   */
  listBrands(params = {}) {
    return client.get('/admin/brands', params);
  },

  /**
   * Tạo mới thương hiệu
   * POST /api/v1/admin/brands
   */
  createBrand(payload) {
    return client.post('/admin/brands', payload);
  },

  /**
   * Cập nhật thương hiệu
   * PATCH /api/v1/admin/brands/{brandId}
   */
  updateBrand(brandId, payload) {
    return client.patch(`/admin/brands/${brandId}`, payload);
  },

  /**
   * Khóa thương hiệu
   * POST /api/v1/admin/brands/{brandId}/lock
   */
  lockBrand(brandId) {
    return client.post(`/admin/brands/${brandId}/lock`, {});
  },

  /**
   * Mở khóa thương hiệu
   * POST /api/v1/admin/brands/{brandId}/unlock
   */
  unlockBrand(brandId) {
    return client.post(`/admin/brands/${brandId}/unlock`, {});
  },

  /**
   * Xóa mềm thương hiệu
   * DELETE /api/v1/admin/brands/{brandId}
   */
  deleteBrand(brandId) {
    return client.delete(`/admin/brands/${brandId}`);
  },

  /* ==================== DANH MỤC ĐƠN VỊ TÍNH ==================== */

  /**
   * Tìm kiếm & phân trang danh sách đơn vị tính
   * GET /api/v1/admin/units
   */
  listUnits(params = {}) {
    return client.get('/admin/units', params);
  },

  /**
   * Tạo mới đơn vị tính
   * POST /api/v1/admin/units
   */
  createUnit(payload) {
    return client.post('/admin/units', payload);
  },

  /**
   * Cập nhật đơn vị tính
   * PATCH /api/v1/admin/units/{unitId}
   */
  updateUnit(unitId, payload) {
    return client.patch(`/admin/units/${unitId}`, payload);
  },

  /**
   * Khóa đơn vị tính
   * POST /api/v1/admin/units/{unitId}/lock
   */
  lockUnit(unitId) {
    return client.post(`/admin/units/${unitId}/lock`, {});
  },

  /**
   * Mở khóa đơn vị tính
   * POST /api/v1/admin/units/{unitId}/unlock
   */
  unlockUnit(unitId) {
    return client.post(`/admin/units/${unitId}/unlock`, {});
  },

  /**
   * Xóa mềm đơn vị tính
   * DELETE /api/v1/admin/units/{unitId}
   */
  deleteUnit(unitId) {
    return client.delete(`/admin/units/${unitId}`);
  },

  /* ==================== THÔNG SỐ KỸ THUẬT (SYSTEM SETTINGS) ==================== */

  /**
   * Lấy toàn bộ danh sách thông số cấu hình hệ thống
   * GET /api/v1/admin/settings
   */
  listSettings() {
    return client.get('/admin/settings');
  },

  /**
   * Cập nhật giá trị một tham số cấu hình
   * PUT /api/v1/admin/settings/{key}
   */
  updateSetting(key, value) {
    return client.put(`/admin/settings/${encodeURIComponent(key)}`, { value });
  }
};
