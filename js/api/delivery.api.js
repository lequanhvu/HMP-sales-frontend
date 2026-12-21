/**
 * delivery.api.js — Dịch vụ API vị trí đại lý, kiểm tra bán kính giao hàng & định vị Goong Map (qua Backend Proxy)
 *
 * Đặc điểm tối ưu Quota:
 * - Giấu hoàn toàn GOONG_API_KEY tại Backend (/api/v1/delivery/places/* & /geocode).
 * - Tích hợp bộ nhớ đệm trong phiên trình duyệt (In-Memory Session Cache) tránh gọi trùng lặp.
 * - Hỗ trợ AbortController hủy truy vấn cũ khi khách đang gõ nhanh và sessionToken chuẩn Goong.
 * - Nhận diện trực tiếp tọa độ GPS dán từ Google Maps ngay tại trình duyệt (tốn 0 request).
 */

import { client } from './client.js';

const geocodeMemoryCache = new Map();
const placeDetailMemoryCache = new Map();

/**
 * Sinh UUID v4 dùng làm sessionToken cho một phiên gõ tìm kiếm Goong Autocomplete -> Place Detail
 * @returns {string}
 */
export function createGoongSessionToken() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

/**
 * Kiểm tra chuỗi nhập có phải cặp tọa độ GPS trực tiếp tại Việt Nam (VD: "20.53916, 106.51688" hoặc "@20.53916,106.51688")
 * @param {string} rawText
 * @returns {{address: string, lat: number, lng: number, isGps: boolean, isFallback: boolean}|null}
 */
export function parseDirectGpsCoordinates(rawText) {
  if (!rawText || typeof rawText !== 'string') return null;
  const match = rawText.trim().match(/(?:@)?([+-]?\d{1,2}\.\d+)[,\s]+([+-]?\d{1,3}\.\d+)/);
  if (!match) return null;

  const lat = parseFloat(match[1]);
  const lng = parseFloat(match[2]);
  if (!Number.isNaN(lat) && !Number.isNaN(lng) && lat >= 8.0 && lat <= 24.5 && lng >= 101.5 && lng <= 110.5) {
    return {
      address: `Tọa độ GPS: ${lat.toFixed(6)}, ${lng.toFixed(6)}`,
      lat,
      lng,
      isGps: true,
      isFallback: false,
      fallbackLevel: 'NONE'
    };
  }
  return null;
}

export const deliveryApi = {
  createSessionToken: createGoongSessionToken,
  parseDirectGps: parseDirectGpsCoordinates,

  /**
   * Lấy thông tin đại lý / xưởng công khai (tọa độ tâm, bán kính phục vụ tối đa, hotline, goongMaptilesKey)
   */
  getStoreInfo() {
    return client.get('/delivery/store-info');
  },

  /**
   * Kiểm tra khoảng cách đường chim bay (Haversine) từ đại lý đến ghim của khách hàng
   * @param {number} lat
   * @param {number} lng
   */
  checkDeliveryDistance(lat, lng) {
    return client.get('/delivery/check-distance', {
      lat: String(lat),
      lng: String(lng)
    }).then((res) => {
      const isAllowed = res.allowed !== undefined ? Boolean(res.allowed) : Boolean(res.withinRadius);
      return {
        ...res,
        withinRadius: isAllowed,
        allowed: isAllowed
      };
    });
  },

  /**
   * Gợi ý địa điểm Goong Place Autocomplete (ưu tiên bán kính quanh đại lý)
   * @param {string} input - Chuỗi địa chỉ kết hợp
   * @param {Object} [options] - { sessionToken, signal }
   * @returns {Promise<Array<{placeId: string, description: string, mainText: string, secondaryText: string}>>}
   */
  async autocompletePlaces(input, { sessionToken = '', signal } = {}) {
    const clean = (input || '').trim();
    if (clean.length < 3 || parseDirectGpsCoordinates(clean)) {
      return [];
    }

    try {
      const list = await client.get(
        '/delivery/places/autocomplete',
        { input: clean, sessionToken },
        signal ? { signal } : {}
      );
      return Array.isArray(list) ? list : [];
    } catch (err) {
      if (err?.name === 'AbortError') {
        return [];
      }
      console.warn('[DeliveryAPI] Lỗi gợi ý địa điểm Goong:', err.message);
      return [];
    }
  },

  /**
   * Lấy tọa độ chính xác từ placeId của Goong Place Detail
   * @param {string} placeId
   * @param {string} [sessionToken='']
   * @returns {Promise<{placeId: string, address: string, lat: number, lng: number, isFallback: boolean, fallbackLevel: string}|null>}
   */
  async getPlaceDetail(placeId, sessionToken = '') {
    const cleanId = (placeId || '').trim();
    if (!cleanId) return null;

    if (placeDetailMemoryCache.has(cleanId)) {
      return placeDetailMemoryCache.get(cleanId);
    }

    try {
      const data = await client.get('/delivery/places/detail', {
        placeId: cleanId,
        sessionToken
      });
      if (!data || typeof data.lat !== 'number' || typeof data.lng !== 'number') {
        return null;
      }
      const normalized = normalizeLocationResult(data);
      placeDetailMemoryCache.set(cleanId, normalized);
      return normalized;
    } catch (err) {
      console.warn('[DeliveryAPI] Lỗi lấy chi tiết địa điểm Goong:', err.message);
      return null;
    }
  },

  /**
   * Định vị địa chỉ nông thôn kết hợp 3 cấp hành chính kèm Fallback đa tầng (Chi tiết -> Tâm Xã -> Tâm Huyện)
   * @param {Object|string} queryOrParams - { detail, ward, district, province } hoặc chuỗi địa chỉ
   * @returns {Promise<Array<{address: string, lat: number, lng: number, isGps?: boolean, isFallback?: boolean, fallbackLevel?: string, landmarkHint?: string}>>}
   */
  async geocodeAddress(queryOrParams) {
    let detail = '';
    let ward = '';
    let district = '';
    let province = '';

    if (typeof queryOrParams === 'string') {
      detail = queryOrParams.trim();
    } else if (queryOrParams && typeof queryOrParams === 'object') {
      detail = (queryOrParams.detail || queryOrParams.address || '').trim();
      ward = (queryOrParams.ward || '').trim();
      district = (queryOrParams.district || '').trim();
      province = (queryOrParams.province || '').trim();
    }

    // 1. Nhận diện tọa độ GPS trực tiếp tại trình duyệt (0 request)
    const directGps = parseDirectGpsCoordinates(detail);
    if (directGps) {
      return [directGps];
    }

    const cacheKey = [detail, ward, district, province]
      .map((s) => s.toLowerCase().replace(/\s+/g, ' ').trim())
      .join('|');

    if (!cacheKey.replace(/\|/g, '') || cacheKey.replace(/\|/g, '').length < 2) {
      return [];
    }

    if (geocodeMemoryCache.has(cacheKey)) {
      return [geocodeMemoryCache.get(cacheKey)];
    }

    try {
      const data = await client.get('/delivery/geocode', {
        address: detail,
        ward,
        district,
        province
      });

      if (!data || typeof data.lat !== 'number' || typeof data.lng !== 'number') {
        return [];
      }

      const normalized = normalizeLocationResult(data);
      geocodeMemoryCache.set(cacheKey, normalized);
      return [normalized];
    } catch (err) {
      console.warn('[DeliveryAPI] Lỗi định vị địa chỉ Goong:', err.message);
      return [];
    }
  }
};

function normalizeLocationResult(raw) {
  const level = raw.fallbackLevel || 'NONE';
  const isFallback = Boolean(raw.fallback) || (level !== 'NONE');
  return {
    placeId: raw.placeId || '',
    address: raw.address || '',
    lat: Number(raw.lat),
    lng: Number(raw.lng),
    fallbackLevel: level,
    isFallback,
    landmarkHint: raw.landmarkHint || undefined
  };
}
