/**
 * info.api.js — API Thông tin doanh nghiệp (Footer, Liên hệ & Quản trị Admin)
 */

import { client } from './client.js';

const PUBLIC_INFO_CACHE_KEY = 'hmp_cache_company_info';
const PUBLIC_INFO_CACHE_TTL_MS = 5 * 60 * 1000;
const PUBLIC_FEATURES_CACHE_KEY = 'hmp_cache_public_features';
const PUBLIC_FEATURES_CACHE_TTL_MS = 60 * 1000;

export const infoApi = {
  /**
   * Xóa cache thông tin doanh nghiệp trên sessionStorage.
   */
  invalidateCache() {
    try {
      sessionStorage.removeItem(PUBLIC_INFO_CACHE_KEY);
      sessionStorage.removeItem(PUBLIC_FEATURES_CACHE_KEY);
    } catch {
      // Bỏ qua nếu sessionStorage bị vô hiệu hóa
    }
  },

  /**
   * Lấy danh sách thông tin doanh nghiệp công khai (có cache 5 phút).
   *
   * @returns {Promise<Array>} Danh sách các mục thông tin doanh nghiệp
   */
  async getPublicInfo() {
    try {
      const raw = sessionStorage.getItem(PUBLIC_INFO_CACHE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && Array.isArray(parsed.data) && Date.now() - parsed.ts < PUBLIC_INFO_CACHE_TTL_MS) {
          return parsed.data;
        }
      }
    } catch {
      // Bỏ qua lỗi đọc cache
    }

    const data = await client.get('/info');
    try {
      sessionStorage.setItem(PUBLIC_INFO_CACHE_KEY, JSON.stringify({ ts: Date.now(), data }));
    } catch {
      // Bỏ qua lỗi ghi cache
    }
    return Array.isArray(data) ? data : [];
  },

  /**
   * Lấy trạng thái bật/tắt tính năng công khai (đặt hàng trực tuyến) cho khách vãng lai.
   *
   * @returns {Promise<{onlineOrderingEnabled: boolean}>}
   */
  async getPublicFeatures() {
    try {
      const raw = sessionStorage.getItem(PUBLIC_FEATURES_CACHE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && parsed.data && Date.now() - parsed.ts < PUBLIC_FEATURES_CACHE_TTL_MS) {
          return parsed.data;
        }
      }
    } catch {
      // Bỏ qua lỗi đọc cache
    }

    const data = await client.get('/info/features');
    const normalized = {
      onlineOrderingEnabled: data?.onlineOrderingEnabled !== false
    };
    try {
      sessionStorage.setItem(PUBLIC_FEATURES_CACHE_KEY, JSON.stringify({ ts: Date.now(), data: normalized }));
    } catch {
      // Bỏ qua lỗi ghi cache
    }
    return normalized;
  },

  /**
   * Lấy danh sách thông tin doanh nghiệp cho Admin.
   *
   * @returns {Promise<Array>} Danh sách thông tin doanh nghiệp
   */
  getAdminInfo() {
    return client.get('/admin/info');
  },

  /**
   * Cập nhật một mục thông tin doanh nghiệp (Admin).
   *
   * @param {number|string} id - Mã mục thông tin
   * @param {Object} payload - { value, description }
   * @returns {Promise<Object>} Mục thông tin sau khi cập nhật
   */
  async updateAdminInfo(id, payload) {
    const updated = await client.put(`/admin/info/${encodeURIComponent(id)}`, payload);
    this.invalidateCache();
    return updated;
  }
};
