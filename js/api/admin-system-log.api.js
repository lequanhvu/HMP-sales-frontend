/**
 * admin-system-log.api.js — API client cho phân hệ Nhật ký hệ thống (Admin Audit Log)
 */
import { client } from './client.js';

/**
 * Tìm kiếm danh sách nhật ký hệ thống có phân trang và bộ lọc.
 *
 * @param {Object} [params] - Tham số lọc
 * @param {string} [params.fromDate] - Ngày bắt đầu (yyyy-MM-dd)
 * @param {string} [params.toDate] - Ngày kết thúc (yyyy-MM-dd)
 * @param {number|string} [params.actorId] - ID người thực hiện
 * @param {string} [params.entityType] - Loại đối tượng (ORDER, PRODUCT, USER...)
 * @param {string} [params.actionGroup] - Nhóm hành động (CREATE, UPDATE, DELETE, AUTH)
 * @param {string} [params.activity] - Mã hành động chính xác
 * @param {string} [params.status] - Kết quả (SUCCESS, FAILED)
 * @param {string} [params.keyword] - Từ khóa tìm kiếm tổng hợp
 * @param {number} [params.page=0] - Trang 0-indexed
 * @param {number} [params.size=10] - Số bản ghi mỗi trang
 * @returns {Promise<Object>} PageResponse chứa result[] và meta{}
 */
export function searchSystemLogs(params = {}) {
  const cleaned = {};
  Object.entries(params).forEach(([key, value]) => {
    if (value !== undefined && value !== null && String(value).trim() !== '' && value !== 'ALL') {
      cleaned[key] = String(value).trim();
    }
  });
  return client.get('/admin/system-logs', cleaned);
}

/**
 * Lấy chi tiết một bản ghi nhật ký hệ thống theo ID.
 *
 * @param {number|string} logId - Mã bản ghi nhật ký
 * @returns {Promise<Object>} SystemLogDetailResponse
 */
export function getSystemLogById(logId) {
  return client.get(`/admin/system-logs/${encodeURIComponent(logId)}`);
}
