/**
 * map-picker.js — Thành phần Bản đồ Vector Goong Map JS chọn vị trí giao hàng & kiểm soát bán kính phục vụ
 *
 * Tính năng:
 * - Sử dụng Goong Map JS SDK (@goongmaps/goong-js) hiển thị chi tiết đường xã/thôn, chợ, trường học, đình chùa tại Việt Nam.
 * - Hỗ trợ chuyển đổi mượt mà giữa 2 chế độ: "Đường phố" (mặc định) và "Vệ tinh" (nhìn rõ mái nhà/ao hồ nông thôn).
 * - Tự động fallback sang lớp bản đồ nền tiêu chuẩn nếu môi trường dev chưa điền GOONG_MAPTILES_KEY.
 * - Vẽ vòng tròn bán kính giao hàng tối đa (GeoJSON Polygon 64 cạnh) quanh tâm đại lý và tự khôi phục khi đổi lớp bản đồ.
 * - Kéo thả ghim (dragend) hoặc nhấp bản đồ CHỈ cập nhật (lat, lng) và gọi API check-distance Backend (0% Reverse Geocoding).
 * - Hỗ trợ nút "Vị trí của tôi" qua HTML5 Geolocation API.
 */

import { deliveryApi } from '../api/delivery.api.js?v=20261222_01';

const GOONG_STREET_STYLE = 'https://tiles.goong.io/assets/goong_map_web.json';
const GOONG_SATELLITE_STYLE = 'https://tiles.goong.io/assets/goong_satellite.json';

const FALLBACK_STREET_STYLE = {
  version: 8,
  sources: {
    'osm-tiles': {
      type: 'raster',
      tiles: ['https://tile.openstreetmap.org/{z}/{x}/{y}.png'],
      tileSize: 256,
      attribution: '© OpenStreetMap'
    }
  },
  layers: [
    {
      id: 'osm-tiles-layer',
      type: 'raster',
      source: 'osm-tiles',
      minzoom: 0,
      maxzoom: 19
    }
  ]
};

const FALLBACK_SATELLITE_STYLE = {
  version: 8,
  sources: {
    'esri-sat': {
      type: 'raster',
      tiles: ['https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}'],
      tileSize: 256,
      attribution: '© Esri, Maxar'
    }
  },
  layers: [
    {
      id: 'esri-sat-layer',
      type: 'raster',
      source: 'esri-sat',
      minzoom: 0,
      maxzoom: 19
    }
  ]
};

const RADIUS_SOURCE_ID = 'hmp-delivery-radius-source';
const RADIUS_FILL_LAYER_ID = 'hmp-delivery-radius-fill';
const RADIUS_LINE_LAYER_ID = 'hmp-delivery-radius-line';

export class MapPicker {
  /**
   * @param {Object} options
   * @param {string|HTMLElement} options.container - ID hoặc phần tử DOM chứa bản đồ
   * @param {Object} options.storeInfo - { storeLatitude, storeLongitude, maxRadiusKm, storeName, storeAddress, storeHotline, goongMaptilesKey }
   * @param {Function} options.onLocationChange - Callback: ({ lat, lng, distanceKm, withinRadius, maxRadiusKm, storeHotline, checkFailed }) => void
   * @param {number} [options.initialLat]
   * @param {number} [options.initialLng]
   */
  constructor(options = {}) {
    this.container = typeof options.container === 'string'
      ? document.getElementById(options.container)
      : options.container;

    this.storeInfo = options.storeInfo || {
      storeLatitude: 21.352410,
      storeLongitude: 105.541280,
      maxRadiusKm: 25.0,
      storeName: 'Đại lý Tôn Thép HMP',
      storeAddress: 'Khu vực phục vụ của đại lý',
      storeHotline: '0987654321',
      goongMaptilesKey: ''
    };

    this.onLocationChange = options.onLocationChange || (() => {});
    this.selectedLat = options.initialLat ?? null;
    this.selectedLng = options.initialLng ?? null;

    this.map = null;
    this.storeMarker = null;
    this.deliveryMarker = null;
    this.deliveryPopup = null;
    this.styleSwitcherEl = null;
    this.resizeObserver = null;
    this.currentMode = 'street';
    this.usingFallbackTiles = false;
    this.hasStyleLoaded = false;
    this.maptilesKey = '';
    this.debounceTimer = null;

    this.init();
  }

  /**
   * Khởi tạo bản đồ Goong JS, vòng tròn bán kính, marker đại lý và thanh chuyển đổi Đường phố / Vệ tinh
   */
  async init() {
    if (!this.container) {
      console.warn('[MapPicker] Không tìm thấy phần tử container bản đồ.');
      return;
    }

    if (typeof window.goongjs === 'undefined') {
      console.error('[MapPicker] Thư viện Goong Map JS chưa được nạp.');
      return;
    }

    const storeLat = Number(this.storeInfo.storeLatitude) || 21.352410;
    const storeLng = Number(this.storeInfo.storeLongitude) || 105.541280;
    const centerLat = this.selectedLat ?? storeLat;
    const centerLng = this.selectedLng ?? storeLng;

    const configuredKey = (
      this.storeInfo.goongMaptilesKey ||
      window.localStorage?.getItem('hmp_goong_maptiles_key') ||
      ''
    ).trim();

    this.maptilesKey = configuredKey;
    this.usingFallbackTiles = !configuredKey;
    window.goongjs.accessToken = configuredKey || 'fallback_dev_mode';

    // Kiểm tra trước Style URL của Goong để tránh màn hình trắng nếu Key bị 403/hết hạn/sai loại key
    if (!this.usingFallbackTiles) {
      try {
        const probeRes = await fetch(this.resolveStyle('street'));
        if (!probeRes.ok) {
          console.warn(`[MapPicker] Goong MapTiles Key trả về HTTP ${probeRes.status}. Kiểm tra lại loại MapTiles Key hoặc mục Giới hạn Tên miền trên Goong Console. Đang dùng bản đồ dự phòng.`);
          this.usingFallbackTiles = true;
        }
      } catch (probeErr) {
        console.warn('[MapPicker] Không kết nối được tới tiles.goong.io. Đang dùng bản đồ dự phòng.');
        this.usingFallbackTiles = true;
      }
    }

    this.map = new window.goongjs.Map({
      container: this.container,
      style: this.resolveStyle('street'),
      center: [centerLng, centerLat],
      zoom: 12.5,
      attributionControl: true
    });

    this.map.addControl(new window.goongjs.NavigationControl({ showCompass: false }), 'bottom-right');
    this.mountStyleSwitcher();

    // Phòng hờ lỗi phát sinh khi đổi sang style Vệ tinh hoặc mất mạng giữa chừng
    this.map.on('error', (evt) => {
      const status = evt?.error?.status;
      if (!this.usingFallbackTiles && (!this.hasStyleLoaded || status === 400 || status === 401 || status === 403)) {
        console.warn('[MapPicker] Lỗi tải lớp bản đồ Goong (status=' + (status || 'network') + '). Chuyển sang lớp nền dự phòng.');
        this.usingFallbackTiles = true;
        setTimeout(() => {
          this.map?.setStyle(this.resolveStyle(this.currentMode));
        }, 0);
      }
    });

    this.map.on('style.load', () => {
      this.hasStyleLoaded = true;
      this.renderRadiusLayer();
    });

    if (typeof ResizeObserver !== 'undefined') {
      this.resizeObserver = new ResizeObserver(() => {
        if (this.map) {
          this.map.resize();
        }
      });
      this.resizeObserver.observe(this.container);
    }

    this.mountStoreMarker(storeLat, storeLng);

    if (this.selectedLat !== null && this.selectedLng !== null) {
      this.createOrUpdateDeliveryMarker(this.selectedLat, this.selectedLng);
      this.updateSelectedLocation(this.selectedLat, this.selectedLng);
    }

    // Click trực tiếp trên bản đồ để đặt/chuyển ghim (KHÔNG gọi Reverse Geocoding)
    this.map.on('click', (e) => {
      if (!e?.lngLat) return;
      this.setDeliveryLocation(e.lngLat.lat, e.lngLat.lng);
    });

    setTimeout(() => {
      this.invalidateSize();
    }, 200);
  }

  resolveStyle(mode) {
    if (this.usingFallbackTiles || !this.maptilesKey) {
      return mode === 'satellite' ? FALLBACK_SATELLITE_STYLE : FALLBACK_STREET_STYLE;
    }
    const baseStyle = mode === 'satellite' ? GOONG_SATELLITE_STYLE : GOONG_STREET_STYLE;
    return `${baseStyle}?api_key=${encodeURIComponent(this.maptilesKey)}`;
  }

  /**
   * Tạo nút chuyển đổi "Đường phố" | "Vệ tinh" trực quan ở góc trên bên phải khung bản đồ
   */
  mountStyleSwitcher() {
    if (this.styleSwitcherEl) {
      this.styleSwitcherEl.remove();
    }

    const wrap = document.createElement('div');
    wrap.className = 'goong-style-switcher';
    wrap.setAttribute('role', 'group');
    wrap.setAttribute('aria-label', 'Chế độ hiển thị bản đồ');

    const btnStreet = document.createElement('button');
    btnStreet.type = 'button';
    btnStreet.className = 'goong-style-btn goong-style-btn--active';
    btnStreet.textContent = 'Đường phố';

    const btnSat = document.createElement('button');
    btnSat.type = 'button';
    btnSat.className = 'goong-style-btn';
    btnSat.textContent = 'Vệ tinh';

    // Ngăn sự kiện click xuyên xuống bản đồ làm nhảy ghim
    wrap.addEventListener('click', (e) => e.stopPropagation());

    btnStreet.addEventListener('click', () => {
      if (this.currentMode === 'street') return;
      this.currentMode = 'street';
      btnStreet.classList.add('goong-style-btn--active');
      btnSat.classList.remove('goong-style-btn--active');
      this.map?.setStyle(this.resolveStyle('street'));
    });

    btnSat.addEventListener('click', () => {
      if (this.currentMode === 'satellite') return;
      this.currentMode = 'satellite';
      btnSat.classList.add('goong-style-btn--active');
      btnStreet.classList.remove('goong-style-btn--active');
      this.map?.setStyle(this.resolveStyle('satellite'));
    });

    wrap.append(btnStreet, btnSat);
    this.container.appendChild(wrap);
    this.styleSwitcherEl = wrap;
  }

  /**
   * Vẽ vòng tròn bán kính giao hàng tối đa quanh tâm đại lý bằng GeoJSON Polygon 64 đỉnh
   */
  renderRadiusLayer() {
    if (!this.map) return;

    const storeLat = Number(this.storeInfo.storeLatitude) || 21.352410;
    const storeLng = Number(this.storeInfo.storeLongitude) || 105.541280;
    const radiusKm = Number(this.storeInfo.maxRadiusKm ?? this.storeInfo.maxDeliveryRadiusKm) || 25.0;

    const circleGeoJson = createGeodesicCircle([storeLng, storeLat], radiusKm, 64);

    try {
      if (this.map.getSource(RADIUS_SOURCE_ID)) {
        this.map.getSource(RADIUS_SOURCE_ID).setData(circleGeoJson);
        return;
      }

      this.map.addSource(RADIUS_SOURCE_ID, {
        type: 'geojson',
        data: circleGeoJson
      });

      this.map.addLayer({
        id: RADIUS_FILL_LAYER_ID,
        type: 'fill',
        source: RADIUS_SOURCE_ID,
        paint: {
          'fill-color': '#1351b4',
          'fill-opacity': this.currentMode === 'satellite' ? 0.16 : 0.08
        }
      });

      this.map.addLayer({
        id: RADIUS_LINE_LAYER_ID,
        type: 'line',
        source: RADIUS_SOURCE_ID,
        paint: {
          'line-color': this.currentMode === 'satellite' ? '#60a5fa' : '#1351b4',
          'line-width': 2.2,
          'line-dasharray': [3, 2]
        }
      });
    } catch (err) {
      console.debug('[MapPicker] Đang chờ style tải hoàn tất để vẽ vòng tròn bán kính.');
    }
  }

  /**
   * Khởi tạo Marker vị trí Đại lý / Xưởng sản xuất HMP
   */
  mountStoreMarker(storeLat, storeLng) {
    const root = document.createElement('div');
    root.className = 'goong-marker-root';

    const badge = document.createElement('div');
    badge.className = 'map-marker-badge map-marker-badge--store';
    badge.title = this.storeInfo.storeName || 'Đại lý HMP';
    badge.appendChild(createStoreSvgIcon());
    root.appendChild(badge);

    const maxR = Number(this.storeInfo.maxRadiusKm ?? this.storeInfo.maxDeliveryRadiusKm) || 25.0;
    const popupDom = buildPopupDom({
      title: this.storeInfo.storeName || 'Đại lý HMP',
      subtitle: this.storeInfo.storeAddress || '',
      statusText: `Bán kính giao hàng tối đa: ${maxR} km`,
      statusModifier: 'brand'
    });

    const popup = new window.goongjs.Popup({ offset: 28, closeButton: false })
      .setDOMContent(popupDom);

    this.storeMarker = new window.goongjs.Marker({ element: root, anchor: 'center' })
      .setLngLat([storeLng, storeLat])
      .setPopup(popup)
      .addTo(this.map);
  }

  /**
   * Tạo hoặc cập nhật vị trí ghim đỏ nhận hàng của khách
   */
  createOrUpdateDeliveryMarker(lat, lng) {
    if (!this.map) return;

    if (!this.deliveryMarker) {
      const root = document.createElement('div');
      root.className = 'goong-marker-root';

      const badge = document.createElement('div');
      badge.className = 'map-marker-badge map-marker-badge--customer';
      badge.title = 'Vị trí nhận hàng (Kéo để điều chỉnh)';
      badge.appendChild(createPinSvgIcon());
      root.appendChild(badge);

      this.deliveryPopup = new window.goongjs.Popup({
        offset: 36,
        closeButton: false,
        closeOnClick: false
      });

      this.deliveryMarker = new window.goongjs.Marker({
        element: root,
        draggable: true,
        anchor: 'bottom'
      })
        .setLngLat([lng, lat])
        .setPopup(this.deliveryPopup)
        .addTo(this.map);

      // Kéo thả ghim: CHỈ cập nhật tọa độ & gọi check-distance Backend, KHÔNG gọi Reverse Geocoding
      this.deliveryMarker.on('dragend', () => {
        const pos = this.deliveryMarker.getLngLat();
        this.updateSelectedLocation(pos.lat, pos.lng);
      });
    } else {
      this.deliveryMarker.setLngLat([lng, lat]);
    }
  }

  /**
   * Đặt vị trí giao hàng và kiểm tra khoảng cách
   */
  setDeliveryLocation(lat, lng) {
    this.selectedLat = lat;
    this.selectedLng = lng;
    this.createOrUpdateDeliveryMarker(lat, lng);
    this.updateSelectedLocation(lat, lng);
  }

  /**
   * Đưa camera bản đồ bay tới tọa độ chỉ định và đặt ghim
   * @param {number} lat
   * @param {number} lng
   * @param {number} [zoom=16]
   * @param {Object} [options] - { placePin: true }
   */
  panToLocation(lat, lng, zoom = 16, options = { placePin: true }) {
    if (this.map) {
      try {
        this.map.resize();
        this.map.flyTo({
          center: [lng, lat],
          zoom,
          speed: 1.4,
          essential: true
        });
      } catch (err) {
        this.map.jumpTo({ center: [lng, lat], zoom });
      }
    }

    if (options?.placePin !== false) {
      this.selectedLat = lat;
      this.selectedLng = lng;
      this.createOrUpdateDeliveryMarker(lat, lng);
      this.updateSelectedLocation(lat, lng);
    }
  }

  /**
   * Chỉ di chuyển khung nhìn bản đồ (ví dụ bay sơ bộ về trung tâm Xã khi mới chọn dropdown Xã)
   */
  flyToArea(lat, lng, zoom = 14.5) {
    this.panToLocation(lat, lng, zoom, { placePin: false });
  }

  /**
   * Debounce 250ms gọi API kiểm tra khoảng cách Haversine tại Backend
   */
  updateSelectedLocation(lat, lng) {
    this.selectedLat = lat;
    this.selectedLng = lng;

    if (this.debounceTimer) {
      clearTimeout(this.debounceTimer);
    }

    this.debounceTimer = setTimeout(async () => {
      try {
        const checkResult = await deliveryApi.checkDeliveryDistance(lat, lng);
        const isWithin = Boolean(checkResult.withinRadius ?? checkResult.allowed);

        if (this.deliveryPopup && this.deliveryMarker) {
          const popupDom = buildPopupDom({
            title: 'Vị trí nhận hàng',
            statusText: isWithin
              ? `✓ Trong phạm vi phục vụ (${checkResult.distanceKm} km)`
              : `⚠ Vượt bán kính phục vụ (${checkResult.distanceKm} km / tối đa ${checkResult.maxRadiusKm} km)`,
            statusModifier: isWithin ? 'ok' : 'danger',
            hint: 'Kéo ghim đỏ để tinh chỉnh đúng mái nhà/công trình'
          });
          this.deliveryPopup.setDOMContent(popupDom);
          if (!this.deliveryPopup.isOpen()) {
            this.deliveryMarker.togglePopup();
          }
        }

        this.onLocationChange({
          lat,
          lng,
          distanceKm: checkResult.distanceKm,
          withinRadius: isWithin,
          maxRadiusKm: checkResult.maxRadiusKm,
          storeHotline: checkResult.storeHotline || this.storeInfo.storeHotline,
          checkFailed: false
        });
      } catch (err) {
        console.error('[MapPicker] Lỗi kiểm tra khoảng cách:', err);
        this.onLocationChange({
          lat,
          lng,
          distanceKm: null,
          withinRadius: false,
          maxRadiusKm: Number(this.storeInfo.maxRadiusKm ?? this.storeInfo.maxDeliveryRadiusKm) || 25,
          storeHotline: this.storeInfo.storeHotline,
          checkFailed: true
        });
      }
    }, 250);
  }

  /**
   * Lấy vị trí hiện tại qua HTML5 Geolocation API với thông báo lỗi tiếng Việt chi tiết
   */
  locateCurrentPosition() {
    return new Promise((resolve, reject) => {
      if (!navigator.geolocation) {
        reject(new Error('Trình duyệt của bạn không hỗ trợ định vị GPS.'));
        return;
      }

      navigator.geolocation.getCurrentPosition(
        (position) => {
          const lat = position.coords.latitude;
          const lng = position.coords.longitude;
          this.panToLocation(lat, lng, 16.5);
          resolve({ lat, lng });
        },
        (geoErr) => {
          let message = 'Không thể lấy vị trí GPS. Quý khách vui lòng chọn Xã và kéo ghim trực tiếp trên bản đồ.';
          if (geoErr && geoErr.code === 1) {
            message = 'Bạn đã từ chối quyền truy cập vị trí GPS trên trình duyệt. Vui lòng bật quyền vị trí hoặc kéo ghim trên bản đồ.';
          } else if (geoErr && geoErr.code === 2) {
            message = 'Thiết bị hiện không thu được tín hiệu GPS. Vui lòng chọn Xã và kéo ghim trên bản đồ.';
          } else if (geoErr && geoErr.code === 3) {
            message = 'Quá thời gian chờ tín hiệu GPS. Vui lòng thử lại hoặc kéo ghim trực tiếp trên bản đồ.';
          }
          reject(new Error(message));
        },
        { enableHighAccuracy: true, timeout: 10000, maximumAge: 60000 }
      );
    });
  }

  /**
   * Cập nhật lại kích thước khung bản đồ khi mở ra từ trạng thái ẩn (.hidden)
   */
  invalidateSize() {
    if (this.map) {
      this.map.resize();
    }
  }

  getSelectedLocation() {
    return {
      lat: this.selectedLat,
      lng: this.selectedLng
    };
  }

  destroy() {
    if (this.debounceTimer) {
      clearTimeout(this.debounceTimer);
    }
    if (this.resizeObserver) {
      this.resizeObserver.disconnect();
      this.resizeObserver = null;
    }
    if (this.styleSwitcherEl) {
      this.styleSwitcherEl.remove();
      this.styleSwitcherEl = null;
    }
    if (this.map) {
      this.map.remove();
      this.map = null;
    }
  }
}

/* ==========================================================================
   TIỆN ÍCH THUẦN TÚY (GEOJSON CIRCLE & SAFE DOM BUILDERS — 0% XSS / INLINE CSS)
   ========================================================================== */

function createGeodesicCircle(centerLngLat, radiusKm, points = 64) {
  const [lng, lat] = centerLngLat;
  const earthRadiusKm = 6371.0;
  const latRad = (lat * Math.PI) / 180;
  const lngRad = (lng * Math.PI) / 180;
  const angularDist = radiusKm / earthRadiusKm;
  const coords = [];

  for (let i = 0; i <= points; i++) {
    const bearing = (2 * Math.PI * i) / points;
    const destLatRad = Math.asin(
      Math.sin(latRad) * Math.cos(angularDist) +
      Math.cos(latRad) * Math.sin(angularDist) * Math.cos(bearing)
    );
    const destLngRad = lngRad + Math.atan2(
      Math.sin(bearing) * Math.sin(angularDist) * Math.cos(latRad),
      Math.cos(angularDist) - Math.sin(latRad) * Math.sin(destLatRad)
    );
    coords.push([(destLngRad * 180) / Math.PI, (destLatRad * 180) / Math.PI]);
  }

  return {
    type: 'Feature',
    geometry: {
      type: 'Polygon',
      coordinates: [coords]
    },
    properties: {}
  };
}

function buildPopupDom({ title, subtitle, statusText, statusModifier, hint }) {
  const card = document.createElement('div');
  card.className = 'goong-popup-card';

  if (title) {
    const titleEl = document.createElement('div');
    titleEl.className = 'goong-popup-card__title';
    titleEl.textContent = title;
    card.appendChild(titleEl);
  }
  if (subtitle) {
    const subEl = document.createElement('div');
    subEl.className = 'goong-popup-card__hint';
    subEl.textContent = subtitle;
    card.appendChild(subEl);
  }
  if (statusText) {
    const statusEl = document.createElement('div');
    statusEl.className = `goong-popup-card__status--${statusModifier || 'brand'}`;
    statusEl.textContent = statusText;
    card.appendChild(statusEl);
  }
  if (hint) {
    const hintEl = document.createElement('div');
    hintEl.className = 'goong-popup-card__hint';
    hintEl.textContent = hint;
    card.appendChild(hintEl);
  }
  return card;
}

function createStoreSvgIcon() {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('width', '20');
  svg.setAttribute('height', '20');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '2');

  const path = document.createElementNS(ns, 'path');
  path.setAttribute('d', 'M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z');
  const poly = document.createElementNS(ns, 'polyline');
  poly.setAttribute('points', '9 22 9 12 15 12 15 22');

  svg.append(path, poly);
  return svg;
}

function createPinSvgIcon() {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('width', '28');
  svg.setAttribute('height', '32');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('fill', 'currentColor');

  const path = document.createElementNS(ns, 'path');
  path.setAttribute('d', 'M12 2C8.13 2 5 5.13 5 9c0 5.25 7 13 7 13s7-7.75 7-13c0-3.87-3.13-7-7-7zm0 9.5c-1.38 0-2.5-1.12-2.5-2.5s1.12-2.5 2.5-2.5 2.5 1.12 2.5 2.5-1.12 2.5-2.5 2.5z');

  svg.appendChild(path);
  return svg;
}
