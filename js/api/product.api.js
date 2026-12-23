/**
 * product.api.js — Dịch vụ gọi API dữ liệu Sản phẩm & Danh mục Tôn sóng
 * Hỗ trợ cache ngắn hạn trong sessionStorage (45s cho danh sách sản phẩm, 2 phút cho cây danh mục).
 */

import { client } from './client.js';

const CATEGORIES_CACHE_KEY = 'hmp_cache_categories_tree';
const CATEGORIES_CACHE_TTL_MS = 2 * 60 * 1000; // 2 phút

const PRODUCTS_CACHE_PREFIX = 'hmp_cache_products:';
const PRODUCTS_CACHE_TTL_MS = 45 * 1000; // 45 giây

/**
 * Đọc giá trị từ sessionStorage nếu chưa hết hạn TTL.
 *
 * @param {string} key
 * @param {number} ttlMs
 * @returns {*|null}
 */
function readSessionCache(key, ttlMs) {
  try {
    const raw = sessionStorage.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed.ts !== 'number') return null;
    if (Date.now() - parsed.ts > ttlMs) {
      sessionStorage.removeItem(key);
      return null;
    }
    return parsed.data;
  } catch {
    return null;
  }
}

/**
 * Ghi giá trị vào sessionStorage kèm timestamp.
 *
 * @param {string} key
 * @param {*} data
 */
function writeSessionCache(key, data) {
  try {
    sessionStorage.setItem(key, JSON.stringify({ ts: Date.now(), data }));
  } catch {
    // Bỏ qua nếu trình duyệt chặn hoặc đầy sessionStorage
  }
}

/**
 * Xóa toàn bộ cache danh sách sản phẩm trong sessionStorage.
 * Được gọi khi tìm kiếm mới, đặt hàng thành công, hoặc đăng nhập/đăng xuất.
 */
export function invalidateProductCache() {
  try {
    const keysToRemove = [];
    for (let i = 0; i < sessionStorage.length; i += 1) {
      const key = sessionStorage.key(i);
      if (key && key.startsWith(PRODUCTS_CACHE_PREFIX)) {
        keysToRemove.push(key);
      }
    }
    keysToRemove.forEach((k) => sessionStorage.removeItem(k));
  } catch {
    // Bỏ qua lỗi storage
  }
}

// Tự động xóa cache sản phẩm khi trạng thái đăng nhập thay đổi
if (typeof window !== 'undefined') {
  window.addEventListener('hmp:auth-changed', invalidateProductCache);
  window.addEventListener('hmp:auth-expired', invalidateProductCache);
}

/**
 * Lấy chi tiết sản phẩm theo ID (kèm ảnh, biến thể, màu sắc và bảng giá).
 *
 * @param {number|string} productId - ID sản phẩm cần xem
 * @returns {Promise<Object>} Chi tiết sản phẩm trả về từ backend
 */
export async function getProductDetail(productId) {
  return await client.get(`/products/${productId}`);
}

/**
 * Lấy danh sách sản phẩm phân trang và hỗ trợ lọc theo tên sản phẩm, tên danh mục, thương hiệu, trạng thái, sắp xếp.
 * Áp dụng cache ngắn 45 giây trên sessionStorage cho danh sách công khai.
 *
 * @param {Object} [params] - Tham số lọc { page, size, productName, categoryName, brandId, status, sortBy, sortDirection }
 * @returns {Promise<Object>} Danh sách sản phẩm { result, meta }
 */
export async function getProducts(params = {}) {
  const isLoggedIn = (() => {
    try {
      return localStorage.getItem('hmp_has_session') === '1';
    } catch {
      return false;
    }
  })();

  const normalizedKey = JSON.stringify({
    auth: isLoggedIn ? 1 : 0,
    page: params.page ?? 0,
    size: params.size ?? 20,
    productName: params.productName || '',
    categoryName: params.categoryName || '',
    brandId: params.brandId ?? null,
    status: params.status || '',
    sortBy: params.sortBy || 'recommended',
    sortDirection: params.sortDirection || 'asc'
  });

  const cacheKey = `${PRODUCTS_CACHE_PREFIX}${normalizedKey}`;
  const cached = readSessionCache(cacheKey, PRODUCTS_CACHE_TTL_MS);
  if (cached) {
    return cached;
  }

  const data = await client.get('/products', params);
  writeSessionCache(cacheKey, data);
  return data;
}

/**
 * Lấy danh sách sản phẩm thuộc một danh mục cụ thể có phân trang.
 * Backend trả về sản phẩm của chính danh mục đó và toàn bộ danh mục con cháu của nó.
 *
 * @param {number|string} categoryId - ID danh mục
 * @param {Object} [params] - Tham số phân trang { page, size }
 * @returns {Promise<Object>} Object { categoryId, categoryName, products: { result, meta } }
 */
export async function getProductsByCategory(categoryId, params = {}) {
  return await client.get(`/categories/${categoryId}/products`, params);
}

/**
 * Lấy cây danh mục sản phẩm tôn lợp mái (đa cấp cha-con).
 * Cache trong sessionStorage 2 phút để giảm request lặp lại khi chuyển trang.
 *
 * @returns {Promise<Array>} Danh sách danh mục dạng cây
 */
export async function getCategoriesTree() {
  const cached = readSessionCache(CATEGORIES_CACHE_KEY, CATEGORIES_CACHE_TTL_MS);
  if (cached) {
    return cached;
  }
  const data = await client.get('/categories/tree');
  writeSessionCache(CATEGORIES_CACHE_KEY, data);
  return data;
}

/**
 * Lấy gợi ý tìm kiếm tức thời (type-ahead). Hỗ trợ tiếng Việt không dấu và tự sửa lỗi gõ sai chính tả.
 *
 * @param {string} keyword - Từ khóa đang gõ (tối đa 50 ký tự)
 * @param {Object} [options] - Tùy chọn { type: 'PRODUCT'|'CATEGORY'|'BRAND', limit }
 * @returns {Promise<Array>} Danh sách gợi ý { id, name, type, imageUrl, extraInfo }
 */
export async function getSearchSuggestions(keyword, options = {}) {
  return await client.get('/search/suggestions', {
    keyword,
    type: options.type,
    limit: options.limit || 8
  });
}

/**
 * Ghi nhận sự kiện người dùng đã đăng nhập click vào sản phẩm từ kết quả/gợi ý tìm kiếm.
 * Đồng thời xóa cache danh sách sản phẩm cục bộ để lần tải sau phản ánh thứ tự ưu tiên mới.
 *
 * @param {number|string} productId - ID sản phẩm được click
 * @param {string} [keyword] - Từ khóa tìm kiếm liên quan
 * @returns {Promise<void>}
 */
export async function trackSearchProductClick(productId, keyword = '') {
  if (!productId) return;
  let isLoggedIn = false;
  try {
    isLoggedIn = localStorage.getItem('hmp_has_session') === '1';
  } catch {
    isLoggedIn = false;
  }
  if (!isLoggedIn) return;

  try {
    await client.post('/search/track', {
      productId: Number(productId),
      keyword: keyword ? String(keyword).trim().slice(0, 250) : null
    });
    invalidateProductCache();
  } catch {
    // Bỏ qua lỗi tracking để không ảnh hưởng trải nghiệm xem sản phẩm
  }
}

/**
 * Lấy danh sách màu sắc tôn đang hoạt động (kèm ảnh mẫu màu) từ dữ liệu danh mục chung.
 *
 * @returns {Promise<Array>} Danh sách màu { id, colorName, imageUrl }
 */
export async function getActiveColors() {
  return await client.get('/colors');
}

/**
 * Lấy danh sách sản phẩm nổi bật (Featured Products) đang kích hoạt để hiển thị trang chủ.
 *
 * @returns {Promise<Array>} Danh sách sản phẩm nổi bật từ bảng featured_products
 */
export async function getFeaturedProducts() {
  return await client.get('/featured-products');
}
