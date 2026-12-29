/**
 * feature-flags.js — Kiểm tra tập trung trạng thái bật/tắt các tính năng theo quyền hạn (ONLINE_ORDERING)
 */

import { authState } from '../auth/auth.state.js';
import { authApi } from '../api/auth.api.js';
import { infoApi } from '../api/info.api.js';
import { storage } from './storage.js';

let pendingMePromise = null;

/**
 * Xóa cache trạng thái tính năng công khai.
 */
export function invalidateFeatureFlagsCache() {
  infoApi.invalidateCache();
}

/**
 * Kiểm tra người dùng hiện tại (hoặc khách vãng lai) có được phép sử dụng
 * chức năng đặt hàng trực tuyến & giỏ hàng (ONLINE_ORDERING) hay không.
 *
 * @returns {Promise<boolean>} true nếu được phép đặt hàng trực tuyến
 */
export async function canOnlineOrder() {
  const user = authState.getCurrentUser() || storage.getUser();
  const isAuthenticated = authState.isAuthenticated() || (authState.hasSessionIndicator() && Boolean(user));

  if (isAuthenticated) {
    if (user && Array.isArray(user.permissions)) {
      return user.permissions.includes('ONLINE_ORDERING');
    }

    // Nếu user lưu trong storage chưa có danh sách permissions, đồng bộ lại từ /me
    if (authState.isAuthenticated()) {
      try {
        if (!pendingMePromise) {
          pendingMePromise = authApi.getMe().finally(() => {
            pendingMePromise = null;
          });
        }
        const profile = await pendingMePromise;
        if (profile) {
          storage.setUser(profile);
          if (Array.isArray(profile.permissions)) {
            return profile.permissions.includes('ONLINE_ORDERING');
          }
        }
      } catch {
        // Fallback xuống kiểm tra cấu hình công khai nếu gọi /me thất bại
      }
    }
  }

  try {
    const features = await infoApi.getPublicFeatures();
    return features?.onlineOrderingEnabled !== false;
  } catch {
    return true;
  }
}
