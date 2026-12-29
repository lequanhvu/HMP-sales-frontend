/**
 * order.js — Điều khiển logic Trang Xác Nhận & Đặt Hàng (Checkout Order Page)
 * 
 * Nghiệp vụ:
 * - Hỗ trợ 2 luồng đặt hàng: "Mua ngay" (mode=buy-now) và "Giỏ hàng" (mode=cart).
 * - Phương thức nhận hàng:
 *    1. "Giao hàng tận nơi" (SHIPPING): Bắt buộc ghim vị trí công trình, kiểm tra bán kính giao hàng
 *       của xưởng. Nếu vượt bán kính (huyện khác / quá xa) sẽ lịch sự từ chối và hướng dẫn.
 *    2. "Khách tự bốc hàng tại xưởng" (PICKUP): Không giới hạn vị trí, khách tự bố trí xe đến xưởng HMP bốc tôn.
 * - Tích hợp Leaflet Map Picker ghim vị trí và hỗ trợ GPS Geolocation.
 * - QUY TẮC CỐT LÕI: Sau khi đặt hàng thành công, TUYỆT ĐỐI KHÔNG XÓA GIỎ HÀNG (để khách có thể đặt lại).
 * - 0% inline style; 0% innerHTML với dữ liệu người dùng (dùng DOM API & Template).
 */

import { initCommonLayout } from '../components/component-loader.js';
import { orderApi } from '../api/order.api.js';
import { deliveryApi } from '../api/delivery.api.js?v=20261222_01';
import { provincesApi } from '../api/provinces.api.js?v=20261127_02';
import { getProductDetail, invalidateProductCache } from '../api/product.api.js';
import { authState } from '../auth/auth.state.js';
import { formatVnd } from '../utils/format.js';
import { toast } from '../components/toast.js';
import { MapPicker } from '../components/map-picker.js?v=20261222_02';
import { orderDraft } from '../utils/order-draft.js';
import { canOnlineOrder } from '../utils/feature-flags.js';

// Trạng thái trang
let orderMode = 'cart';
let orderItems = [];
let addressList = [];
let selectedAddressId = null;
let currentDeliveryMethod = 'SHIPPING'; // 'SHIPPING' | 'PICKUP'

let storeInfoData = null;
let mapPickerInstance = null;
let newAddressCoordinates = { lat: null, lng: null };
let newAddressDistanceInfo = null;

const DEFAULT_EMPTY_IMAGE = '../../assets/images/empty-picture.png';

document.addEventListener('DOMContentLoaded', async () => {
  // 1. Nhúng đồng bộ Header & Footer
  await initCommonLayout();

  // 2. Kiểm tra quyền đặt hàng trực tuyến & bắt buộc đăng nhập
  if (!(await canOnlineOrder())) {
    toast.warning('Chức năng đặt hàng trực tuyến hiện đang tạm đóng.');
    showEmptyOrderState();
    return;
  }

  if (!authState.isAuthenticated()) {
    toast.warning('Vui lòng đăng nhập để tiến hành đặt hàng.');
    setTimeout(() => {
      window.location.href = `../auth/login.html?returnUrl=${encodeURIComponent(window.location.href)}`;
    }, 1200);
    return;
  }

  // 3. Đọc dữ liệu mặt hàng cần đặt (Mua ngay, Giỏ hàng hoặc Bản nháp)
  const isLoaded = initOrderItemsFromSession();
  if (!isLoaded || (orderMode !== 'draft' && orderItems.length === 0)) {
    showEmptyOrderState();
    return;
  }

  // 4. Khởi tạo form và sự kiện
  initUserInfo();
  initDeliveryMethodEvents();
  initAddressEvents();
  initAddMoreProductsAction();
  initSubmitOrder();
  renderBreadcrumb();
  window.addEventListener('resize', renderBreadcrumb);

  // 5. Tải thông tin xưởng và danh sách địa chỉ song song
  await Promise.all([
    loadStoreInfo(),
    loadAddresses(),
    enrichOrderItemsPricing()
  ]);

  renderSummaryItems();
});

/**
 * Tải thông tin công khai của xưởng HMP (vị trí, bán kính, hotline)
 */
async function loadStoreInfo() {
  try {
    storeInfoData = await deliveryApi.getStoreInfo();
    const nameEl = document.getElementById('pickup-store-name');
    const addressEl = document.getElementById('pickup-store-address');
    const hotlineEl = document.getElementById('pickup-store-hotline');

    if (nameEl && storeInfoData.storeName) {
      nameEl.textContent = storeInfoData.storeName;
    }
    if (addressEl && storeInfoData.storeAddress) {
      addressEl.textContent = `Địa chỉ xưởng: ${storeInfoData.storeAddress}`;
    }
    if (hotlineEl && storeInfoData.storeHotline) {
      hotlineEl.textContent = `Hotline hỗ trợ & điều phối: ${storeInfoData.storeHotline}`;
    }
  } catch (err) {
    console.warn('[Order] Không thể tải thông tin xưởng:', err);
  }
}

/**
 * Khởi tạo sự kiện chuyển đổi Phương thức nhận hàng: Giao tận nơi (SHIPPING) vs Tự bốc hàng (PICKUP)
 */
function initDeliveryMethodEvents() {
  const radioShipping = document.getElementById('radio-delivery-shipping');
  const radioPickup = document.getElementById('radio-delivery-pickup');
  const labelShipping = document.getElementById('label-delivery-shipping');
  const labelPickup = document.getElementById('label-delivery-pickup');
  const shippingAddressGroup = document.getElementById('shipping-address-group');
  const pickupStoreInfoBox = document.getElementById('pickup-store-info-box');

  const updateDeliveryMethodUI = (method) => {
    currentDeliveryMethod = method;
    if (orderMode === 'draft') {
      orderDraft.saveForm('customer', { deliveryMethod: method });
    }

    if (method === 'SHIPPING') {
      if (labelShipping) labelShipping.classList.add('active');
      if (labelPickup) labelPickup.classList.remove('active');
      if (shippingAddressGroup) shippingAddressGroup.classList.remove('hidden');
      if (pickupStoreInfoBox) pickupStoreInfoBox.classList.add('hidden');
    } else {
      if (labelPickup) labelPickup.classList.add('active');
      if (labelShipping) labelShipping.classList.remove('active');
      if (shippingAddressGroup) shippingAddressGroup.classList.add('hidden');
      if (pickupStoreInfoBox) pickupStoreInfoBox.classList.remove('hidden');

      // Ẩn khung thêm địa chỉ mới nếu đang mở
      const newAddressBox = document.getElementById('new-address-box');
      if (newAddressBox) newAddressBox.classList.add('hidden');
    }

    validateSelectedAddressDistance();
  };

  const btnSwitchPickupHint = document.getElementById('btn-switch-pickup-hint');
  if (btnSwitchPickupHint && radioPickup) {
    btnSwitchPickupHint.addEventListener('click', () => {
      radioPickup.checked = true;
      updateDeliveryMethodUI('PICKUP');
      toast.info('Đã chuyển sang hình thức Nhận hàng tại cửa hàng / xưởng.');
    });
  }

  if (radioShipping) {
    radioShipping.addEventListener('change', () => {
      if (radioShipping.checked) updateDeliveryMethodUI('SHIPPING');
    });
  }

  if (radioPickup) {
    radioPickup.addEventListener('change', () => {
      if (radioPickup.checked) updateDeliveryMethodUI('PICKUP');
    });
  }

  if (orderMode === 'draft') {
    const draftForm = orderDraft.getDraft('customer').form || {};
    if (draftForm.deliveryMethod === 'PICKUP' && radioPickup) {
      radioPickup.checked = true;
      updateDeliveryMethodUI('PICKUP');
    }
  }
}

/**
 * Render thanh điều hướng breadcrumb động chuẩn ảnh mẫu
 */
function renderBreadcrumb() {
  const breadcrumbEl = document.getElementById('order-breadcrumb');
  if (!breadcrumbEl) return;

  breadcrumbEl.replaceChildren();

  let prevText = 'Sản phẩm';
  let prevLink = '../product/catalog.html';

  if (orderMode === 'buy-now') {
    prevText = 'Chi tiết sản phẩm';
    if (orderItems[0] && orderItems[0].productId) {
      prevLink = `../product/detail.html?id=${orderItems[0].productId}`;
    }
  } else if (orderMode === 'draft') {
    prevText = 'Đơn hàng của tôi';
    prevLink = './my-orders.html';
  } else {
    prevText = 'Giỏ hàng';
    prevLink = './cart.html';
  }

  const fragment = document.createDocumentFragment();

  // 1. Gốc: Trang chủ
  const rootLink = document.createElement('a');
  rootLink.href = '../../index.html';
  rootLink.className = 'breadcrumb__link';
  rootLink.textContent = 'Trang chủ';
  fragment.appendChild(rootLink);

  const sep1 = document.createElement('span');
  sep1.className = 'breadcrumb__separator';
  sep1.textContent = '/';
  fragment.appendChild(sep1);

  // 2. Trung gian: Giỏ hàng hoặc Chi tiết sản phẩm
  const midLink = document.createElement('a');
  midLink.href = prevLink;
  midLink.className = 'breadcrumb__link';
  midLink.textContent = prevText;
  if (orderItems[0] && orderItems[0].productName) {
    midLink.title = orderItems[0].productName;
  }
  fragment.appendChild(midLink);

  const sep2 = document.createElement('span');
  sep2.className = 'breadcrumb__separator';
  sep2.textContent = '/';
  fragment.appendChild(sep2);

  // 3. Hiện tại: Đặt hàng
  const currentSpan = document.createElement('span');
  currentSpan.className = 'breadcrumb__current';
  currentSpan.textContent = 'Đặt hàng';
  fragment.appendChild(currentSpan);

  breadcrumbEl.appendChild(fragment);
}

/**
 * Đọc dữ liệu đặt hàng từ sessionStorage hoặc bản nháp theo chế độ (mode)
 */
function initOrderItemsFromSession() {
  const urlParams = new URLSearchParams(window.location.search);
  orderMode = urlParams.get('mode') || 'cart';

  try {
    if (orderMode === 'draft') {
      const draft = orderDraft.getDraft('customer');
      orderItems = Array.isArray(draft.items) ? draft.items : [];
      return true;
    } else if (orderMode === 'buy-now') {
      const raw = sessionStorage.getItem('hmp_buy_now_item');
      if (raw) {
        const singleItem = JSON.parse(raw);
        orderItems = singleItem ? [singleItem] : [];
      }
    } else {
      const raw = sessionStorage.getItem('hmp_cart_checkout_items');
      if (raw) {
        orderItems = JSON.parse(raw) || [];
      }
    }
  } catch (err) {
    console.error('Lỗi khi đọc session mặt hàng đặt mua:', err);
    orderItems = [];
  }

  return orderItems.length > 0;
}

/**
 * Hiển thị màn hình khi không có sản phẩm nào để đặt
 */
function showEmptyOrderState() {
  const emptyEl = document.getElementById('order-empty-state');
  const layoutEl = document.getElementById('order-form-layout');

  if (layoutEl) layoutEl.classList.add('hidden');
  if (emptyEl) emptyEl.classList.remove('hidden');
}

/**
 * Điền sẵn thông tin khách hàng từ bản nháp (nếu mode=draft) hoặc từ auth state,
 * đồng thời gắn tự động lưu khi người dùng nhập liệu.
 */
function initUserInfo() {
  const currentUser = authState.getCurrentUser();
  const inputName = document.getElementById('input-receiver-name');
  const inputPhone = document.getElementById('input-receiver-phone');
  const inputNote = document.getElementById('input-order-note');
  const draftForm = orderMode === 'draft' ? (orderDraft.getDraft('customer').form || {}) : {};

  if (inputName) {
    if (orderMode === 'draft' && typeof draftForm.receiverName === 'string' && draftForm.receiverName.trim() !== '') {
      inputName.value = draftForm.receiverName;
    } else if (currentUser?.fullName) {
      inputName.value = currentUser.fullName;
    }
  }

  if (inputPhone) {
    if (orderMode === 'draft' && typeof draftForm.receiverPhone === 'string' && draftForm.receiverPhone.trim() !== '') {
      inputPhone.value = draftForm.receiverPhone;
    } else if (currentUser?.phone) {
      inputPhone.value = currentUser.phone;
    }
  }

  if (inputNote && orderMode === 'draft' && typeof draftForm.note === 'string') {
    inputNote.value = draftForm.note;
  }

  const persistForm = () => {
    if (orderMode !== 'draft') return;
    orderDraft.saveForm('customer', {
      receiverName: inputName ? inputName.value : '',
      receiverPhone: inputPhone ? inputPhone.value : '',
      note: inputNote ? inputNote.value : '',
      selectedAddressId,
      deliveryMethod: currentDeliveryMethod
    });
  };

  inputName?.addEventListener('input', persistForm);
  inputPhone?.addEventListener('input', persistForm);
  inputNote?.addEventListener('input', persistForm);
}

/**
 * Gắn sự kiện cho nút "+ Thêm sản phẩm" để sang trang danh mục chọn thêm sản phẩm vào bản nháp
 */
function initAddMoreProductsAction() {
  const btnAddMore = document.getElementById('btn-add-more-products');
  if (!btnAddMore) return;

  btnAddMore.addEventListener('click', () => {
    const inputName = document.getElementById('input-receiver-name');
    const inputPhone = document.getElementById('input-receiver-phone');
    const inputNote = document.getElementById('input-order-note');

    if (orderMode !== 'draft') {
      orderDraft.setItems('customer', orderItems);
    }
    orderDraft.saveForm('customer', {
      receiverName: inputName ? inputName.value : '',
      receiverPhone: inputPhone ? inputPhone.value : '',
      note: inputNote ? inputNote.value : '',
      selectedAddressId,
      deliveryMethod: currentDeliveryMethod
    });

    window.location.href = '../product/catalog.html';
  });
}

/**
 * Tải danh sách địa chỉ nhận hàng từ máy chủ và tính toán khoảng cách
 */
async function loadAddresses() {
  const container = document.getElementById('address-list-container');
  if (!container) return;

  try {
    const list = await orderApi.getMyAddresses();
    addressList = Array.isArray(list) ? list : [];

    container.replaceChildren();

    if (addressList.length === 0) {
      const emptyText = document.createElement('p');
      emptyText.className = 'address-loading-text';
      emptyText.textContent = 'Bạn chưa lưu địa chỉ nhận hàng nào. Vui lòng bấm "+ Thêm địa chỉ mới".';
      container.appendChild(emptyText);

      // Tự động mở khung thêm địa chỉ mới nếu đang chọn giao hàng tận nơi
      if (currentDeliveryMethod === 'SHIPPING') {
        openNewAddressBox();
      }
      return;
    }

    const template = document.getElementById('address-radio-template');
    if (!template) return;

    const fragment = document.createDocumentFragment();
    let defaultId = null;

    const draftSelectedAddressId = orderMode === 'draft'
      ? orderDraft.getDraft('customer').form?.selectedAddressId
      : null;
    const hasMatchedDraftAddress = draftSelectedAddressId !== null && draftSelectedAddressId !== undefined &&
      addressList.some(a => String(a.addressId || a.id) === String(draftSelectedAddressId));

    for (let idx = 0; idx < addressList.length; idx++) {
      const addr = addressList[idx];
      const clone = template.content.cloneNode(true);
      const radioInput = clone.querySelector('.address-radio-input');
      const textSpan = clone.querySelector('.address-text');
      const badgeDefault = clone.querySelector('.address-badge-default');
      const distInfoBox = clone.querySelector('.address-distance-info');
      const distTag = clone.querySelector('.address-distance-tag');
      const distDetail = clone.querySelector('.address-distance-detail');

      const addrId = addr.addressId || addr.id;
      radioInput.value = String(addrId);
      textSpan.textContent = addr.address || addr.addressLine || '';

      if (addr.isDefault) {
        badgeDefault.classList.remove('hidden');
        defaultId = addrId;
      }

      // Kiểm tra khoảng cách đối với địa chỉ đã lưu
      if (addr.latitude !== null && addr.latitude !== undefined &&
          addr.longitude !== null && addr.longitude !== undefined) {
        distInfoBox.classList.remove('hidden');

        try {
          const check = await deliveryApi.checkDeliveryDistance(addr.latitude, addr.longitude);
          addr._distanceCheck = check;

          if (check.withinRadius) {
            distTag.className = 'address-distance-tag address-distance-tag--success';
            distTag.textContent = `✓ Trong phạm vi (${check.distanceKm} km)`;
            distDetail.textContent = `Cách xưởng HMP ${check.distanceKm} km (Bán kính tối đa: ${check.maxRadiusKm} km)`;
          } else {
            distTag.className = 'address-distance-tag address-distance-tag--danger';
            distTag.textContent = `⚠ Vượt bán kính (${check.distanceKm} km)`;
            distDetail.textContent = `Vượt quá bán kính phục vụ ${check.maxRadiusKm} km. Xưởng không thể giao tận nơi.`;
          }
        } catch (err) {
          distTag.className = 'address-distance-tag';
          distTag.textContent = 'Đã ghim vị trí';
          distDetail.textContent = 'Chưa kiểm tra được khoảng cách';
        }
      } else {
        // Địa chỉ cũ chưa có tọa độ
        distInfoBox.classList.remove('hidden');
        distTag.className = 'address-distance-tag';
        distTag.textContent = 'Chưa có tọa độ';
        distDetail.textContent = 'Vui lòng thêm địa chỉ mới có ghim bản đồ để nhận hàng';
      }

      // Chọn theo bản nháp nếu có, ngược lại chọn mặc định hoặc địa chỉ đầu tiên
      if (hasMatchedDraftAddress) {
        if (String(addrId) === String(draftSelectedAddressId)) {
          radioInput.checked = true;
          selectedAddressId = addrId;
        }
      } else if (addr.isDefault || (!defaultId && idx === 0)) {
        radioInput.checked = true;
        selectedAddressId = addrId;
      }

      radioInput.addEventListener('change', () => {
        if (radioInput.checked) {
          selectedAddressId = addrId;
          if (orderMode === 'draft') {
            orderDraft.saveForm('customer', { selectedAddressId: addrId });
          }
          validateSelectedAddressDistance();
        }
      });

      fragment.appendChild(clone);
    }

    container.appendChild(fragment);
    validateSelectedAddressDistance();

  } catch (err) {
    console.warn('Lỗi khi tải sổ địa chỉ:', err);
    container.replaceChildren();
    const errorText = document.createElement('p');
    errorText.className = 'address-loading-text';
    errorText.textContent = 'Không thể tải sổ địa chỉ. Bạn có thể nhập địa chỉ mới.';
    container.appendChild(errorText);

    if (currentDeliveryMethod === 'SHIPPING') {
      openNewAddressBox();
    }
  }
}

/**
 * Kiểm tra xem địa chỉ hiện đang chọn có hợp lệ về bán kính không
 */
function validateSelectedAddressDistance() {
  const errorAddress = document.getElementById('error-receiver-address');
  const btnSubmit = document.getElementById('btn-submit-order');
  if (!errorAddress) return true;

  if (currentDeliveryMethod === 'PICKUP') {
    errorAddress.textContent = '';
    errorAddress.classList.add('hidden');
    if (btnSubmit) btnSubmit.disabled = false;
    return true;
  }

  const selectedAddr = addressList.find(a => String(a.addressId || a.id) === String(selectedAddressId));
  if (!selectedAddr) {
    if (btnSubmit) btnSubmit.disabled = false;
    return false;
  }

  if (selectedAddr.latitude === null || selectedAddr.latitude === undefined) {
    errorAddress.textContent = 'Địa chỉ đã chọn chưa có vị trí ghim trên bản đồ. Vui lòng bấm "+ Thêm địa chỉ mới" và ghim vị trí.';
    errorAddress.classList.remove('hidden');
    if (btnSubmit) btnSubmit.disabled = true;
    return false;
  }

  if (selectedAddr._distanceCheck && !selectedAddr._distanceCheck.withinRadius) {
    const dist = selectedAddr._distanceCheck.distanceKm;
    const maxR = selectedAddr._distanceCheck.maxRadiusKm;
    const hotline = selectedAddr._distanceCheck.storeHotline || (storeInfoData && storeInfoData.storeHotline) || '0987654321';
    errorAddress.textContent = `Rất tiếc, địa chỉ này cách đại lý ${dist} km (vượt giới hạn giao tận nơi ${maxR} km). Quý khách vui lòng chuyển sang "Khách tự bốc hàng tại xưởng" hoặc liên hệ Hotline ${hotline} để được hỗ trợ.`;
    errorAddress.classList.remove('hidden');
    if (btnSubmit) btnSubmit.disabled = true;
    return false;
  }

  errorAddress.textContent = '';
  errorAddress.classList.add('hidden');
  if (btnSubmit) btnSubmit.disabled = false;
  return true;
}

/**
 * Mở khung thêm địa chỉ mới và khởi tạo bản đồ
 */
function openNewAddressBox() {
  const boxNew = document.getElementById('new-address-box');
  const inputNewAddr = document.getElementById('input-new-address');
  if (!boxNew) return;

  boxNew.classList.remove('hidden');
  initOrRefreshMap();

  // Nạp danh sách 63 tỉnh thành Việt Nam vào dropdown
  if (typeof window._loadProvincesData === 'function') {
    window._loadProvincesData();
  }
}

/**
 * Khởi tạo hoặc cập nhật kích thước bản đồ Leaflet
 */
function initOrRefreshMap() {
  const mapContainer = document.getElementById('order-map-container');
  if (!mapContainer) return;

  if (!mapPickerInstance) {
    mapPickerInstance = new MapPicker({
      container: mapContainer,
      storeInfo: storeInfoData,
      onLocationChange: (loc) => {
        newAddressCoordinates = { lat: loc.lat, lng: loc.lng };
        newAddressDistanceInfo = loc;
        updateDistanceBadge(loc);
      }
    });
  }

  setTimeout(() => {
    if (mapPickerInstance) {
      mapPickerInstance.invalidateSize();
    }
  }, 250);
}

/**
 * Cập nhật hiển thị huy hiệu khoảng cách cho vị trí mới chọn trên bản đồ
 */
function updateDistanceBadge(info) {
  const badgeBox = document.getElementById('map-distance-badge');
  const iconEl = document.getElementById('distance-badge-icon');
  const mainEl = document.getElementById('distance-badge-main');
  const subEl = document.getElementById('distance-badge-sub');
  const btnSwitchPickup = document.getElementById('btn-switch-pickup-hint');
  const btnSaveNewAddr = document.getElementById('btn-save-new-address');

  if (!badgeBox || !iconEl || !mainEl || !subEl) return;

  badgeBox.classList.remove('hidden');

  if (info.checkFailed) {
    badgeBox.className = 'distance-badge-box distance-badge-box--danger';
    iconEl.textContent = '⚠';
    mainEl.textContent = 'Chưa kiểm tra được khoảng cách giao hàng';
    subEl.textContent = 'Kết nối mạng tạm thời gián đoạn. Quý khách vui lòng kéo nhẹ lại ghim đỏ để kiểm tra lại khoảng cách.';
    btnSwitchPickup?.classList.add('hidden');
    if (btnSaveNewAddr) btnSaveNewAddr.disabled = true;
    return;
  }

  if (info.withinRadius) {
    badgeBox.className = 'distance-badge-box distance-badge-box--success';
    iconEl.textContent = '✓';
    mainEl.textContent = `Hợp lệ — Khoảng cách thực tế: ${info.distanceKm} km (Tối đa ${info.maxRadiusKm} km)`;
    subEl.textContent = 'Vị trí công trình nằm trong phạm vi phục vụ giao hàng tận nơi của đại lý.';
    btnSwitchPickup?.classList.add('hidden');
    if (btnSaveNewAddr) btnSaveNewAddr.disabled = false;
  } else {
    const hotline = info.storeHotline || (storeInfoData && storeInfoData.storeHotline) || '0987654321';
    badgeBox.className = 'distance-badge-box distance-badge-box--danger';
    iconEl.textContent = '⚠';
    mainEl.textContent = `Ngoài phạm vi giao tận nơi (${info.distanceKm} km / Giới hạn ${info.maxRadiusKm} km)`;
    subEl.textContent = `Rất tiếc, đại lý hiện chỉ phục vụ giao hàng tận nơi trong bán kính ${info.maxRadiusKm} km. Quý khách vui lòng kiểm tra lại vị trí ghim, chuyển sang nhận hàng tại cửa hàng hoặc gọi Hotline ${hotline} để được hỗ trợ.`;
    btnSwitchPickup?.classList.remove('hidden');
    if (btnSaveNewAddr) btnSaveNewAddr.disabled = true;
  }
}

/**
 * Gắn sự kiện thêm địa chỉ nhận hàng mới
 */
function initAddressEvents() {
  const btnToggle = document.getElementById('btn-toggle-add-address');
  const boxNew = document.getElementById('new-address-box');
  const btnCancel = document.getElementById('btn-cancel-new-address');
  const btnSave = document.getElementById('btn-save-new-address');
  const selectProvince = document.getElementById('select-address-province');
  const selectDistrict = document.getElementById('select-address-district');
  const selectWard = document.getElementById('select-address-ward');
  const inputNewAddr = document.getElementById('input-new-address');
  const errorNewAddr = document.getElementById('error-new-address');
  const chkDefault = document.getElementById('chk-address-default');
  const btnGps = document.getElementById('btn-gps-locate');
  const btnSearchMap = document.getElementById('btn-search-address-map');
  const suggestionsDropdown = document.getElementById('address-suggestions-dropdown');
  const statusGeocode = document.getElementById('address-geocode-status');

  let geocodeDebounceTimer = null;
  let autocompleteAbortController = null;
  let lastAutocompleteQuery = '';
  let goongSessionToken = deliveryApi.createSessionToken();
  let isProvincesLoaded = false;

  const clearNewAddressError = () => {
    if (inputNewAddr) inputNewAddr.classList.remove('form-control--error');
    if (selectProvince) selectProvince.classList.remove('form-control--error');
    if (selectDistrict) selectDistrict.classList.remove('form-control--error');
    if (selectWard) selectWard.classList.remove('form-control--error');
    if (errorNewAddr) {
      errorNewAddr.textContent = '';
      errorNewAddr.classList.add('hidden');
    }
  };

  const selectDefaultThaiBinh = () => {
    if (!selectProvince) return;
    const targetOpt = Array.from(selectProvince.options).find((opt) =>
      (opt.dataset.name || opt.textContent || '').toLowerCase().includes('thái bình')
    );
    if (targetOpt) {
      selectProvince.value = targetOpt.value;
      selectProvince.dispatchEvent(new Event('change'));
    }
  };

  const resetAddressForm = () => {
    clearNewAddressError();
    if (inputNewAddr) inputNewAddr.value = '';
    if (isProvincesLoaded) {
      selectDefaultThaiBinh();
    } else {
      if (selectProvince) selectProvince.value = '';
      if (selectDistrict) {
        selectDistrict.innerHTML = '<option value="">-- Chọn Quận / Huyện --</option>';
        selectDistrict.disabled = true;
      }
      if (selectWard) {
        selectWard.innerHTML = '<option value="">-- Chọn Phường / Xã --</option>';
        selectWard.disabled = true;
      }
    }
    if (suggestionsDropdown) {
      suggestionsDropdown.replaceChildren();
      suggestionsDropdown.classList.add('hidden');
    }
    if (statusGeocode) {
      statusGeocode.textContent = '';
      statusGeocode.classList.add('hidden');
    }
    if (btnSave) {
      btnSave.disabled = false;
    }
    lastAutocompleteQuery = '';
    goongSessionToken = deliveryApi.createSessionToken();
  };

  /**
   * Nạp danh sách 63 tỉnh thành Việt Nam vào dropdown Tỉnh/TP
   */
  window._loadProvincesData = async () => {
    if (isProvincesLoaded || !selectProvince) return;
    try {
      const provinces = await provincesApi.getProvinces();
      if (!provinces || provinces.length === 0) return;

      selectProvince.replaceChildren();
      const defaultOpt = document.createElement('option');
      defaultOpt.value = '';
      defaultOpt.textContent = '-- Chọn Tỉnh / TP --';
      selectProvince.appendChild(defaultOpt);

      provinces.forEach(p => {
        const opt = document.createElement('option');
        opt.value = p.code;
        opt.dataset.name = p.name;
        opt.textContent = p.name;
        selectProvince.appendChild(opt);
      });
      isProvincesLoaded = true;
      selectDefaultThaiBinh();
    } catch (err) {
      console.warn('Lỗi khi nạp danh sách tỉnh thành:', err);
    }
  };

  const getSelectedDivisionNames = () => {
    const ward = selectWard && selectWard.selectedIndex > 0
      ? (selectWard.options[selectWard.selectedIndex]?.dataset.name || selectWard.options[selectWard.selectedIndex]?.text || '')
      : '';
    const district = selectDistrict && selectDistrict.selectedIndex > 0
      ? (selectDistrict.options[selectDistrict.selectedIndex]?.dataset.name || selectDistrict.options[selectDistrict.selectedIndex]?.text || '')
      : '';
    const province = selectProvince && selectProvince.selectedIndex > 0
      ? (selectProvince.options[selectProvince.selectedIndex]?.dataset.name || selectProvince.options[selectProvince.selectedIndex]?.text || '')
      : '';
    return { ward, district, province };
  };

  const resetSearchBtnLabel = () => {
    if (!btnSearchMap) return;
    btnSearchMap.disabled = false;
    const ns = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(ns, 'svg');
    svg.setAttribute('width', '16');
    svg.setAttribute('height', '16');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('fill', 'none');
    svg.setAttribute('stroke', 'currentColor');
    svg.setAttribute('stroke-width', '2');
    const c = document.createElementNS(ns, 'circle');
    c.setAttribute('cx', '11');
    c.setAttribute('cy', '11');
    c.setAttribute('r', '8');
    const l = document.createElementNS(ns, 'line');
    l.setAttribute('x1', '21');
    l.setAttribute('y1', '21');
    l.setAttribute('x2', '16.65');
    l.setAttribute('y2', '16.65');
    svg.append(c, l);
    const span = document.createElement('span');
    span.textContent = 'Tìm vị trí';
    btnSearchMap.replaceChildren(svg, span);
  };

  /**
   * Gợi ý địa danh Goong Place Autocomplete khi người dùng gõ địa chỉ chi tiết (Debounce 700ms + sessionToken)
   */
  const fetchAutocompleteSuggestions = async () => {
    const detail = (inputNewAddr ? inputNewAddr.value : '').trim();
    if (!detail || detail.length < 3) {
      if (suggestionsDropdown) suggestionsDropdown.classList.add('hidden');
      return;
    }

    // Nếu dán trực tiếp tọa độ GPS -> ghim ngay lập tức, tốn 0 request Goong
    const directGps = deliveryApi.parseDirectGps(detail);
    if (directGps) {
      if (suggestionsDropdown) suggestionsDropdown.classList.add('hidden');
      mapPickerInstance?.panToLocation(directGps.lat, directGps.lng, 17);
      if (statusGeocode) {
        statusGeocode.textContent = `📍 Đã ghim chính xác theo Tọa độ GPS (${directGps.lat.toFixed(6)}, ${directGps.lng.toFixed(6)}).`;
        statusGeocode.classList.remove('hidden');
      }
      return;
    }

    const { ward, district, province } = getSelectedDivisionNames();
    const compositeQuery = [detail, ward, district, province].filter(Boolean).join(', ');
    if (compositeQuery === lastAutocompleteQuery) {
      return;
    }
    lastAutocompleteQuery = compositeQuery;

    if (autocompleteAbortController) {
      autocompleteAbortController.abort();
    }
    autocompleteAbortController = new AbortController();

    const predictions = await deliveryApi.autocompletePlaces(compositeQuery, {
      sessionToken: goongSessionToken,
      signal: autocompleteAbortController.signal
    });

    if (!suggestionsDropdown) return;
    suggestionsDropdown.replaceChildren();

    if (!predictions || predictions.length === 0) {
      suggestionsDropdown.classList.add('hidden');
      return;
    }

    const fragment = document.createDocumentFragment();
    predictions.forEach((pred) => {
      const item = document.createElement('div');
      item.className = 'address-suggestion-item';

      const icon = document.createElement('span');
      icon.className = 'address-suggestion-icon';
      icon.textContent = '📍';

      const txt = document.createElement('span');
      txt.className = 'address-suggestion-text';
      txt.textContent = pred.description || pred.mainText;

      item.append(icon, txt);
      item.addEventListener('click', async () => {
        suggestionsDropdown.classList.add('hidden');
        const loc = await deliveryApi.getPlaceDetail(pred.placeId, goongSessionToken);
        goongSessionToken = deliveryApi.createSessionToken();

        if (loc && mapPickerInstance) {
          mapPickerInstance.panToLocation(loc.lat, loc.lng, 17);
          if (statusGeocode) {
            statusGeocode.textContent = `📍 Đã ghim vị trí theo "${pred.description}". Bạn có thể bật chế độ Vệ tinh và kéo ghim đỏ để tinh chỉnh chính xác tới cổng nhà.`;
            statusGeocode.classList.remove('hidden');
          }
        }
      });
      fragment.appendChild(item);
    });

    suggestionsDropdown.appendChild(fragment);
    suggestionsDropdown.classList.remove('hidden');
  };

  /**
   * Tự động định vị & ghim bản đồ qua Goong Forward Geocode kèm Fallback đa tầng (Chi tiết -> Tâm Xã -> Tâm Huyện)
   */
  const triggerCompositeGeocode = async (isManual = false) => {
    const detail = (inputNewAddr ? inputNewAddr.value : '').trim();
    const { ward, district, province } = getSelectedDivisionNames();

    if (!detail && !ward && !district) {
      if (isManual) {
        toast.warning('Vui lòng chọn Phường/Xã hoặc nhập địa chỉ chi tiết trước khi tìm vị trí.');
      }
      return;
    }

    if (autocompleteAbortController) {
      autocompleteAbortController.abort();
    }
    if (suggestionsDropdown) {
      suggestionsDropdown.classList.add('hidden');
    }

    if (btnSearchMap) {
      btnSearchMap.disabled = true;
      btnSearchMap.textContent = 'Đang tìm...';
    }

    try {
      const candidates = await deliveryApi.geocodeAddress({ detail, ward, district, province });
      if (candidates && candidates.length > 0) {
        const best = candidates[0];
        const zoomLevel = best.isGps ? 17 : (best.isFallback ? 15 : 16.5);

        if (!detail && ward && mapPickerInstance) {
          // Khi mới chỉ chọn dropdown Phường/Xã (chưa gõ thôn/xóm): đưa camera về tâm Xã để khách dễ nhìn
          mapPickerInstance.flyToArea(best.lat, best.lng, 14.5);
          if (statusGeocode) {
            statusGeocode.textContent = `📍 Đã đưa bản đồ về khu vực ${ward}. Hãy nhập thêm thôn/xóm/địa danh hoặc nhấp trực tiếp lên bản đồ để đặt ghim.`;
            statusGeocode.classList.remove('hidden');
          }
        } else {
          mapPickerInstance?.panToLocation(best.lat, best.lng, zoomLevel);
          if (statusGeocode) {
            if (best.isGps) {
              statusGeocode.textContent = `📍 Đã ghim chính xác theo Tọa độ GPS (${best.lat.toFixed(6)}, ${best.lng.toFixed(6)}).`;
            } else if (best.isFallback) {
              statusGeocode.textContent = `📍 Đã đưa bản đồ về trung tâm "${best.address}". Do địa chỉ thôn/xóm chi tiết chưa có trên bản đồ số, quý khách vui lòng bật chế độ "Vệ tinh" và kéo ghim đỏ tới đúng vị trí nhà/công trình.`;
            } else {
              statusGeocode.textContent = `📍 Đã tự động ghim vị trí: "${best.address}". Bạn có thể kéo thả ghim đỏ để tinh chỉnh nếu cần.`;
            }
            statusGeocode.classList.remove('hidden');
          }
          if (isManual) {
            toast.success(best.isFallback
              ? 'Đã đưa bản đồ về trung tâm Xã. Vui lòng kéo ghim đỏ tới đúng vị trí nhà.'
              : 'Đã tìm thấy và ghim vị trí trên bản đồ Goong.');
          }
        }
      } else if (isManual) {
        toast.info('Chưa tìm thấy tọa độ tự động. Quý khách vui lòng nhấp trực tiếp trên bản đồ để đặt ghim.');
        if (statusGeocode) {
          statusGeocode.textContent = 'ℹ Không tìm thấy vị trí tự động. Quý khách vui lòng bật chế độ "Vệ tinh" và nhấp trực tiếp lên bản đồ để ghim vị trí nhà.';
          statusGeocode.classList.remove('hidden');
        }
      }
    } catch (err) {
      console.warn('Lỗi định vị địa chỉ Goong:', err);
    } finally {
      resetSearchBtnLabel();
    }
  };

  // --- SỰ KIỆN CASCADING CHO 3 DROPDOWN HÀNH CHÍNH ---

  // Khi chọn Tỉnh/Thành phố
  if (selectProvince) {
    selectProvince.addEventListener('change', async () => {
      clearNewAddressError();
      const provCode = selectProvince.value;

      // Reset Huyện & Xã
      if (selectDistrict) {
        selectDistrict.innerHTML = '<option value="">-- Chọn Quận / Huyện --</option>';
        selectDistrict.disabled = true;
      }
      if (selectWard) {
        selectWard.innerHTML = '<option value="">-- Chọn Phường / Xã --</option>';
        selectWard.disabled = true;
      }

      if (!provCode) return;

      if (selectDistrict) {
        selectDistrict.disabled = true;
        selectDistrict.innerHTML = '<option value="">-- Đang nạp Quận/Huyện... --</option>';
      }

      try {
        const districts = await provincesApi.getDistricts(provCode);
        if (selectDistrict) {
          selectDistrict.replaceChildren();
          const defaultOpt = document.createElement('option');
          defaultOpt.value = '';
          defaultOpt.textContent = '-- Chọn Quận / Huyện --';
          selectDistrict.appendChild(defaultOpt);

          districts.forEach(d => {
            const opt = document.createElement('option');
            opt.value = d.code;
            opt.dataset.name = d.name;
            opt.textContent = d.name;
            selectDistrict.appendChild(opt);
          });
          selectDistrict.disabled = false;
        }
      } catch (err) {
        console.warn('Lỗi khi nạp quận huyện:', err);
      }
      // Tiết kiệm quota Goong: không gọi geocode khi mới chọn Tỉnh
    });
  }

  // Khi chọn Quận/Huyện
  if (selectDistrict) {
    selectDistrict.addEventListener('change', async () => {
      clearNewAddressError();
      const distCode = selectDistrict.value;

      // Reset Xã
      if (selectWard) {
        selectWard.innerHTML = '<option value="">-- Chọn Phường / Xã --</option>';
        selectWard.disabled = true;
      }

      if (!distCode) {
        return;
      }

      if (selectWard) {
        selectWard.disabled = true;
        selectWard.innerHTML = '<option value="">-- Đang nạp Phường/Xã... --</option>';
      }

      try {
        const wards = await provincesApi.getWards(distCode);
        if (selectWard) {
          selectWard.replaceChildren();
          const defaultOpt = document.createElement('option');
          defaultOpt.value = '';
          defaultOpt.textContent = '-- Chọn Phường / Xã --';
          selectWard.appendChild(defaultOpt);

          wards.forEach(w => {
            const opt = document.createElement('option');
            opt.value = w.code;
            opt.dataset.name = w.name;
            opt.textContent = w.name;
            selectWard.appendChild(opt);
          });
          selectWard.disabled = false;
        }
      } catch (err) {
        console.warn('Lỗi khi nạp phường xã:', err);
      }
      // Tiết kiệm quota Goong: không gọi geocode khi mới chọn Huyện, chờ chọn tới Phường/Xã
    });
  }

  // Khi chọn Phường/Xã
  if (selectWard) {
    selectWard.addEventListener('change', () => {
      clearNewAddressError();
      lastAutocompleteQuery = '';
      // Đưa bản đồ bay về khu vực Phường/Xã (hoặc tự động ghim nếu khách đã gõ địa chỉ chi tiết trước đó)
      triggerCompositeGeocode(false);
    });
  }

  // Lắng nghe người dùng gõ địa chỉ chi tiết: Debounce 700ms gợi ý Goong Autocomplete
  if (inputNewAddr) {
    inputNewAddr.addEventListener('input', () => {
      clearNewAddressError();

      if (geocodeDebounceTimer) {
        clearTimeout(geocodeDebounceTimer);
      }

      geocodeDebounceTimer = setTimeout(() => {
        fetchAutocompleteSuggestions();
      }, 700);
    });

    // Nhấn Enter trong ô nhập địa chỉ: Tìm kiếm ngay lập tức
    inputNewAddr.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        if (geocodeDebounceTimer) clearTimeout(geocodeDebounceTimer);
        triggerCompositeGeocode(true);
      }
    });
  }

  // Nút bấm thủ công "Tìm vị trí"
  if (btnSearchMap) {
    btnSearchMap.addEventListener('click', () => {
      if (geocodeDebounceTimer) clearTimeout(geocodeDebounceTimer);
      triggerCompositeGeocode(true);
    });
  }

  // Đóng dropdown gợi ý khi click ra ngoài
  document.addEventListener('click', (e) => {
    if (suggestionsDropdown && !suggestionsDropdown.contains(e.target) && e.target !== inputNewAddr && e.target !== btnSearchMap) {
      suggestionsDropdown.classList.add('hidden');
    }
  });

  if (btnToggle && boxNew) {
    btnToggle.addEventListener('click', () => {
      const isHidden = boxNew.classList.contains('hidden');
      if (isHidden) {
        openNewAddressBox();
      } else {
        boxNew.classList.add('hidden');
        resetAddressForm();
      }
    });
  }

  // Nút GPS lấy vị trí hiện tại
  if (btnGps) {
    btnGps.addEventListener('click', async () => {
      if (!mapPickerInstance) return;
      try {
        btnGps.disabled = true;
        btnGps.textContent = 'Đang định vị...';
        await mapPickerInstance.locateCurrentPosition();
        toast.info('Đã xác định vị trí GPS hiện tại của bạn.');
        if (statusGeocode) {
          statusGeocode.textContent = '📍 Đã định vị theo GPS thiết bị của bạn. Bạn có thể kéo thả ghim đỏ để tinh chỉnh nếu cần.';
          statusGeocode.classList.remove('hidden');
        }
      } catch (err) {
        toast.warning(err?.message || 'Không thể lấy vị trí GPS từ trình duyệt. Vui lòng bấm trực tiếp trên bản đồ.');
      } finally {
        btnGps.disabled = false;
        btnGps.innerHTML = `
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
            <polygon points="3 11 22 2 13 21 11 13 3 11"></polygon>
          </svg>
          Vị trí của tôi
        `;
      }
    });
  }

  if (btnCancel && boxNew) {
    btnCancel.addEventListener('click', () => {
      boxNew.classList.add('hidden');
      resetAddressForm();
    });
  }

  if (btnSave) {
    btnSave.addEventListener('click', async () => {
      clearNewAddressError();

      const provIndex = selectProvince ? selectProvince.selectedIndex : -1;
      const distIndex = selectDistrict ? selectDistrict.selectedIndex : -1;
      const wardIndex = selectWard ? selectWard.selectedIndex : -1;

      // 1. Kiểm tra Tỉnh / TP
      if (!selectProvince || selectProvince.value === '' || provIndex <= 0) {
        if (selectProvince) selectProvince.classList.add('form-control--error');
        if (errorNewAddr) {
          errorNewAddr.textContent = 'Vui lòng chọn Tỉnh / Thành phố.';
          errorNewAddr.classList.remove('hidden');
        }
        selectProvince?.focus();
        toast.warning('Vui lòng chọn Tỉnh / Thành phố.');
        return;
      }

      // 2. Kiểm tra Quận / Huyện
      if (!selectDistrict || selectDistrict.value === '' || distIndex <= 0) {
        if (selectDistrict) selectDistrict.classList.add('form-control--error');
        if (errorNewAddr) {
          errorNewAddr.textContent = 'Vui lòng chọn Quận / Huyện.';
          errorNewAddr.classList.remove('hidden');
        }
        selectDistrict?.focus();
        toast.warning('Vui lòng chọn Quận / Huyện.');
        return;
      }

      // 3. Kiểm tra Phường / Xã
      if (!selectWard || selectWard.value === '' || wardIndex <= 0) {
        if (selectWard) selectWard.classList.add('form-control--error');
        if (errorNewAddr) {
          errorNewAddr.textContent = 'Vui lòng chọn Phường / Xã.';
          errorNewAddr.classList.remove('hidden');
        }
        selectWard?.focus();
        toast.warning('Vui lòng chọn Phường / Xã.');
        return;
      }

      // 4. Kiểm tra địa chỉ cụ thể
      const detailText = (inputNewAddr ? inputNewAddr.value : '').trim();
      if (!detailText) {
        if (inputNewAddr) inputNewAddr.classList.add('form-control--error');
        if (errorNewAddr) {
          errorNewAddr.textContent = 'Vui lòng nhập địa chỉ chi tiết (Thôn, xóm, số nhà, ngõ, công trình nhận hàng).';
          errorNewAddr.classList.remove('hidden');
        }
        inputNewAddr?.focus();
        toast.warning('Vui lòng nhập địa chỉ chi tiết.');
        return;
      }

      if (detailText.length > 200) {
        if (inputNewAddr) inputNewAddr.classList.add('form-control--error');
        if (errorNewAddr) {
          errorNewAddr.textContent = 'Địa chỉ chi tiết không được vượt quá 200 ký tự.';
          errorNewAddr.classList.remove('hidden');
        }
        inputNewAddr?.focus();
        toast.warning('Địa chỉ chi tiết quá dài (tối đa 200 ký tự).');
        return;
      }

      // 5. Bắt buộc phải ghim vị trí trên bản đồ
      if (!newAddressCoordinates.lat || !newAddressCoordinates.lng) {
        if (errorNewAddr) {
          errorNewAddr.textContent = 'Vui lòng bấm "Tìm vị trí" hoặc nhấp trên bản đồ để ghim vị trí nhận hàng.';
          errorNewAddr.classList.remove('hidden');
        }
        toast.warning('Vui lòng ghim vị trí công trình nhận hàng trên bản đồ.');
        return;
      }

      // 6. Chặn lưu địa chỉ giao tận nơi nếu vị trí ghim nằm ngoài bán kính phục vụ (limitedDistance)
      if (currentDeliveryMethod === 'SHIPPING' && newAddressDistanceInfo && !newAddressDistanceInfo.withinRadius) {
        const hotline = newAddressDistanceInfo.storeHotline || (storeInfoData && storeInfoData.storeHotline) || '0987654321';
        if (errorNewAddr) {
          errorNewAddr.textContent = `Vị trí ghim hiện vượt quá bán kính phục vụ (${newAddressDistanceInfo.distanceKm ?? '?'} km / tối đa ${newAddressDistanceInfo.maxRadiusKm} km). Quý khách vui lòng kiểm tra lại vị trí ghim, chọn "Nhận tại cửa hàng" hoặc liên hệ Hotline ${hotline}.`;
          errorNewAddr.classList.remove('hidden');
        }
        toast.warning('Vị trí ghim nằm ngoài bán kính giao hàng tận nơi của đại lý.');
        return;
      }

      const provinceName = selectProvince.options[provIndex].dataset.name || selectProvince.options[provIndex].text;
      const districtName = selectDistrict.options[distIndex].dataset.name || selectDistrict.options[distIndex].text;
      const wardName = selectWard.options[wardIndex].dataset.name || selectWard.options[wardIndex].text;
      const fullAddress = `${detailText}, ${wardName}, ${districtName}, ${provinceName}`;

      try {
        btnSave.disabled = true;
        const isDefault = chkDefault ? chkDefault.checked : false;

        const payload = {
          address: fullAddress,
          province: provinceName,
          district: districtName,
          ward: wardName,
          isDefault,
          latitude: newAddressCoordinates.lat,
          longitude: newAddressCoordinates.lng
        };

        const createdAddr = await orderApi.createAddress(payload);
        toast.success('Đã lưu địa chỉ nhận hàng mới.');

        resetAddressForm();
        if (boxNew) boxNew.classList.add('hidden');

        // Tải lại danh sách địa chỉ và tự chọn địa chỉ vừa tạo
        await loadAddresses();
        if (createdAddr && (createdAddr.addressId || createdAddr.id)) {
          selectedAddressId = createdAddr.addressId || createdAddr.id;
          validateSelectedAddressDistance();
        }

      } catch (err) {
        console.error('Lỗi khi lưu địa chỉ:', err);
        toast.error(err.message || 'Không thể lưu địa chỉ.');
      } finally {
        btnSave.disabled = false;
      }
    });
  }
}

/**
 * Làm giàu dữ liệu giá của orderItems từ Backend (GET /api/v1/products/{id}).
 */
async function enrichOrderItemsPricing() {
  if (!orderItems || orderItems.length === 0) return;

  const fetchPromises = orderItems.map(async (item) => {
    if (!item.productId) return;
    try {
      const prod = await getProductDetail(item.productId);
      if (prod) {
        item.priceVisible = Boolean(prod.priceVisible);

        if (!item.productImageUrl && !item.imageUrl) {
          item.productImageUrl = prod.primaryImageUrl || (prod.images && prod.images.length > 0 ? prod.images[0].imageUrl : null);
        }

        if (item.priceVisible && Array.isArray(prod.variants) && prod.variants.length > 0) {
          const matchedVariant = prod.variants.find(v => v.id === item.variantId) || prod.variants[0];
          if (matchedVariant && matchedVariant.prices) {
            const entries = Array.isArray(matchedVariant.prices)
              ? matchedVariant.prices.filter(p => p && p.price !== null && p.price !== undefined)
              : Object.entries(matchedVariant.prices)
                .filter(([, p]) => p !== null && p !== undefined)
                .map(([u, p]) => ({ unitId: null, unitName: u, price: p }));
            if (entries.length > 0) {
              const sizeVal = parseFloat(item.size);
              let preferred = null;
              if (!isNaN(sizeVal) && sizeVal > 0) {
                preferred = entries.find(p => /^m(é|e)t$|^m$/i.test(String(p.unitName || '').trim())) || entries[0];
              } else {
                preferred = entries.find(p => !/^m(é|e)t$|^m$/i.test(String(p.unitName || '').trim())) || entries[0];
              }

              if (preferred) {
                if (!item.unitId && preferred.unitId) item.unitId = preferred.unitId;
                item.unitName = preferred.unitName;
                item.unitPrice = preferred.price;
                const multiplier = (!isNaN(sizeVal) && sizeVal > 0 && /^m(é|e)t$|^m$/i.test(String(item.unitName || '').trim())) ? sizeVal : 1;
                const qty = parseInt(item.quantity, 10) || 1;
                item.totalPrice = Math.round(item.unitPrice * multiplier * qty);
              }
            }
          }
        } else if (!item.priceVisible) {
          item.unitPrice = null;
          item.totalPrice = null;
        }
      }
    } catch (err) {
      console.warn(`[Order] Không thể nạp thông tin giá sản phẩm ID ${item.productId}:`, err);
    }
  });

  await Promise.all(fetchPromises);

  try {
    if (orderMode === 'draft') {
      orderDraft.setItems('customer', orderItems);
    } else if (orderMode === 'buy-now' && orderItems.length > 0) {
      sessionStorage.setItem('hmp_buy_now_item', JSON.stringify(orderItems[0]));
    } else if (orderMode === 'cart') {
      sessionStorage.setItem('hmp_cart_checkout_items', JSON.stringify(orderItems));
    }
  } catch (e) {
    // ignore
  }
}

/**
 * Hiển thị tóm tắt danh sách sản phẩm đặt mua và tổng tiền
 */
function renderSummaryItems() {
  const listContainer = document.getElementById('order-summary-items-list');
  const emptyNotice = document.getElementById('summary-items-empty');
  const countBadge = document.getElementById('summary-items-count');
  const subtotalEl = document.getElementById('summary-subtotal');
  const totalAmountEl = document.getElementById('summary-total-amount');
  const template = document.getElementById('order-summary-item-template');

  if (!listContainer || !template) return;

  listContainer.replaceChildren();

  if (countBadge) countBadge.textContent = String(orderItems.length);
  if (emptyNotice) emptyNotice.classList.toggle('hidden', orderItems.length > 0);

  let totalAmount = 0;
  let hasAnyPrice = false;
  let hasMissingPricePermission = false;
  const fragment = document.createDocumentFragment();

  orderItems.forEach((item, idx) => {
    const clone = template.content.cloneNode(true);

    const imgEl = clone.querySelector('.order-summary-item__thumb');
    const nameEl = clone.querySelector('.order-summary-item__name');
    const variantEl = clone.querySelector('.order-summary-item__variant');
    const colorEl = clone.querySelector('.order-summary-item__color');
    const sizeEl = clone.querySelector('.order-summary-item__size');
    const dimensionsEl = clone.querySelector('.order-summary-item__dimensions');
    const qtyInput = clone.querySelector('.order-qty-stepper__input');
    const decBtn = clone.querySelector('.order-qty-stepper__btn--dec');
    const incBtn = clone.querySelector('.order-qty-stepper__btn--inc');
    const priceEl = clone.querySelector('.order-summary-item__price');

    imgEl.src = item.productImageUrl || item.imageUrl || DEFAULT_EMPTY_IMAGE;
    imgEl.alt = item.productName || 'Sản phẩm HMP';
    imgEl.onerror = () => { imgEl.src = DEFAULT_EMPTY_IMAGE; };

    nameEl.textContent = item.productName || 'Sản phẩm tôn thép HMP';

    if (item.variantName) {
      variantEl.textContent = item.variantName;
      variantEl.classList.remove('hidden');
    }
    if (item.color) {
      colorEl.textContent = `Màu: ${item.color}`;
      colorEl.classList.remove('hidden');
    }
    if (item.size !== null && item.size !== undefined) {
      sizeEl.textContent = `Dài: ${item.size}m`;
      sizeEl.classList.remove('hidden');
    }
    if (item.dimensions) {
      dimensionsEl.textContent = `Quy cách: ${item.dimensions}`;
      dimensionsEl.classList.remove('hidden');
    }

    const qty = Math.max(1, parseInt(item.quantity, 10) || 1);
    item.quantity = qty;
    if (qtyInput) qtyInput.value = String(qty);

    const computeLinePrice = (targetItem) => {
      if (targetItem.priceVisible === false) return null;
      if (targetItem.unitPrice !== null && targetItem.unitPrice !== undefined) {
        const sizeNum = parseFloat(targetItem.size);
        const mult = (!isNaN(sizeNum) && sizeNum > 0) ? sizeNum : 1;
        return Math.round(targetItem.unitPrice * mult * (parseInt(targetItem.quantity, 10) || 1));
      }
      return targetItem.totalPrice ?? null;
    };

    const linePrice = computeLinePrice(item);

    if (linePrice !== null && linePrice !== undefined) {
      item.totalPrice = linePrice;
      priceEl.textContent = formatVnd(linePrice);
      totalAmount += linePrice;
      hasAnyPrice = true;
    } else {
      priceEl.textContent = 'Liên hệ báo giá';
      hasMissingPricePermission = true;
    }

    const applyQtyChange = (newQty, syncInput = true) => {
      const normalized = Math.max(1, parseInt(newQty, 10) || 1);
      item.quantity = normalized;
      if (syncInput && qtyInput) qtyInput.value = String(normalized);
      const nextLinePrice = computeLinePrice(item);
      if (nextLinePrice !== null && nextLinePrice !== undefined) {
        item.totalPrice = nextLinePrice;
        priceEl.textContent = formatVnd(nextLinePrice);
      } else {
        priceEl.textContent = 'Liên hệ báo giá';
      }
      persistCustomerOrderItems();
      updateCustomerSummaryTotals();
    };

    decBtn?.addEventListener('click', () => {
      const current = parseInt(qtyInput?.value, 10) || 1;
      if (current > 1) applyQtyChange(current - 1);
    });

    incBtn?.addEventListener('click', () => {
      const current = parseInt(qtyInput?.value, 10) || 1;
      applyQtyChange(current + 1);
    });

    qtyInput?.addEventListener('input', () => {
      const raw = parseInt(qtyInput.value, 10);
      if (!isNaN(raw) && raw >= 1) {
        applyQtyChange(raw, false);
      }
    });

    qtyInput?.addEventListener('change', () => {
      applyQtyChange(qtyInput.value, true);
    });

    const removeBtn = clone.querySelector('.order-summary-item__remove');
    if (removeBtn) {
      removeBtn.addEventListener('click', () => {
        orderItems.splice(idx, 1);
        if (orderMode === 'draft') {
          orderDraft.removeItem('customer', idx);
        } else if (orderMode === 'cart') {
          sessionStorage.setItem('hmp_cart_checkout_items', JSON.stringify(orderItems));
        } else if (orderMode === 'buy-now') {
          sessionStorage.removeItem('hmp_buy_now_item');
        }
        renderSummaryItems();
        if (orderItems.length === 0 && orderMode !== 'draft') {
          showEmptyOrderState();
        }
      });
    }

    fragment.appendChild(clone);
  });

  listContainer.appendChild(fragment);
  updateCustomerSummaryTotals();
}

function persistCustomerOrderItems() {
  try {
    if (orderMode === 'draft') {
      orderDraft.setItems('customer', orderItems);
    } else if (orderMode === 'cart') {
      sessionStorage.setItem('hmp_cart_checkout_items', JSON.stringify(orderItems));
    } else if (orderMode === 'buy-now' && orderItems.length > 0) {
      sessionStorage.setItem('hmp_buy_now_item', JSON.stringify(orderItems[0]));
    }
  } catch {
    // ignore storage errors
  }
}

function updateCustomerSummaryTotals() {
  const subtotalEl = document.getElementById('summary-subtotal');
  const totalAmountEl = document.getElementById('summary-total-amount');
  let totalAmount = 0;
  let hasAnyPrice = false;
  let hasMissingPricePermission = false;

  orderItems.forEach((item) => {
    let linePrice = null;
    if (item.priceVisible !== false) {
      if (item.unitPrice !== null && item.unitPrice !== undefined) {
        const sizeNum = parseFloat(item.size);
        const mult = (!isNaN(sizeNum) && sizeNum > 0) ? sizeNum : 1;
        linePrice = Math.round(item.unitPrice * mult * (parseInt(item.quantity, 10) || 1));
      } else if (item.totalPrice !== null && item.totalPrice !== undefined) {
        linePrice = item.totalPrice;
      }
    }
    if (linePrice !== null && linePrice !== undefined) {
      totalAmount += linePrice;
      hasAnyPrice = true;
    } else {
      hasMissingPricePermission = true;
    }
  });

  if (hasMissingPricePermission && !hasAnyPrice) {
    if (subtotalEl) subtotalEl.textContent = 'Liên hệ báo giá';
    if (totalAmountEl) totalAmountEl.textContent = 'Liên hệ báo giá';
  } else if (hasMissingPricePermission && hasAnyPrice) {
    if (subtotalEl) subtotalEl.textContent = `${formatVnd(totalAmount)} (Chưa gồm một số sản phẩm)`;
    if (totalAmountEl) totalAmountEl.textContent = formatVnd(totalAmount);
  } else {
    if (subtotalEl) subtotalEl.textContent = formatVnd(totalAmount);
    if (totalAmountEl) totalAmountEl.textContent = formatVnd(totalAmount);
  }
}

/**
 * Xử lý xác nhận tạo đơn hàng kèm kiểm tra hợp lệ dữ liệu (Form Validation & Delivery Radius)
 */
function initSubmitOrder() {
  const btnSubmit = document.getElementById('btn-submit-order');
  const inputName = document.getElementById('input-receiver-name');
  const inputPhone = document.getElementById('input-receiver-phone');
  const inputNote = document.getElementById('input-order-note');

  const errorName = document.getElementById('error-receiver-name');
  const errorPhone = document.getElementById('error-receiver-phone');
  const errorAddress = document.getElementById('error-receiver-address');
  const errorNote = document.getElementById('error-order-note');

  const clearFormErrors = () => {
    if (inputName) inputName.classList.remove('form-control--error');
    if (errorName) {
      errorName.textContent = '';
      errorName.classList.add('hidden');
    }

    if (inputPhone) inputPhone.classList.remove('form-control--error');
    if (errorPhone) {
      errorPhone.textContent = '';
      errorPhone.classList.add('hidden');
    }

    if (errorAddress) {
      errorAddress.textContent = '';
      errorAddress.classList.add('hidden');
    }

    if (inputNote) inputNote.classList.remove('form-control--error');
    if (errorNote) {
      errorNote.textContent = '';
      errorNote.classList.add('hidden');
    }
  };

  if (inputName) {
    inputName.addEventListener('input', () => {
      inputName.classList.remove('form-control--error');
      if (errorName) {
        errorName.textContent = '';
        errorName.classList.add('hidden');
      }
    });
  }

  if (inputPhone) {
    inputPhone.addEventListener('input', () => {
      inputPhone.classList.remove('form-control--error');
      if (errorPhone) {
        errorPhone.textContent = '';
        errorPhone.classList.add('hidden');
      }
    });
  }

  if (inputNote) {
    inputNote.addEventListener('input', () => {
      inputNote.classList.remove('form-control--error');
      if (errorNote) {
        errorNote.textContent = '';
        errorNote.classList.add('hidden');
      }
    });
  }

  if (!btnSubmit) return;

  btnSubmit.addEventListener('click', async () => {
    clearFormErrors();

    const receiverName = inputName ? inputName.value.trim() : '';
    const receiverPhone = inputPhone ? inputPhone.value.trim() : '';
    const note = inputNote ? inputNote.value.trim() : '';

    // 1. Kiểm tra họ và tên người nhận
    if (!receiverName) {
      if (inputName) inputName.classList.add('form-control--error');
      if (errorName) {
        errorName.textContent = 'Vui lòng nhập họ và tên người nhận hàng.';
        errorName.classList.remove('hidden');
      }
      toast.warning('Vui lòng nhập họ và tên người nhận hàng.');
      if (inputName) inputName.focus();
      return;
    }

    if (receiverName.length < 2) {
      if (inputName) inputName.classList.add('form-control--error');
      if (errorName) {
        errorName.textContent = 'Họ và tên người nhận phải có ít nhất 2 ký tự.';
        errorName.classList.remove('hidden');
      }
      toast.warning('Họ và tên người nhận quá ngắn.');
      if (inputName) inputName.focus();
      return;
    }

    if (receiverName.length > 100) {
      if (inputName) inputName.classList.add('form-control--error');
      if (errorName) {
        errorName.textContent = 'Họ và tên không được vượt quá 100 ký tự.';
        errorName.classList.remove('hidden');
      }
      toast.warning('Họ và tên người nhận quá dài.');
      if (inputName) inputName.focus();
      return;
    }

    // 2. Kiểm tra số điện thoại người nhận
    const phoneRegex = /^(0|\+84)(3|5|7|8|9)[0-9]{8}$/;
    const generalPhoneRegex = /^(0|\+84)[0-9]{9,10}$/;
    if (!receiverPhone) {
      if (inputPhone) inputPhone.classList.add('form-control--error');
      if (errorPhone) {
        errorPhone.textContent = 'Vui lòng nhập số điện thoại nhận hàng.';
        errorPhone.classList.remove('hidden');
      }
      toast.warning('Vui lòng nhập số điện thoại nhận hàng.');
      if (inputPhone) inputPhone.focus();
      return;
    }

    if (!phoneRegex.test(receiverPhone) && !generalPhoneRegex.test(receiverPhone)) {
      if (inputPhone) inputPhone.classList.add('form-control--error');
      if (errorPhone) {
        errorPhone.textContent = 'Số điện thoại không hợp lệ (gồm 10 số, bắt đầu bằng 0 hoặc +84).';
        errorPhone.classList.remove('hidden');
      }
      toast.warning('Số điện thoại nhận hàng không hợp lệ (ví dụ: 0912345678).');
      if (inputPhone) inputPhone.focus();
      return;
    }

    // 3. Kiểm tra địa chỉ và bán kính phục vụ nếu chọn Giao hàng tận nơi (SHIPPING)
    if (currentDeliveryMethod === 'SHIPPING') {
      if (!selectedAddressId) {
        if (errorAddress) {
          errorAddress.textContent = 'Vui lòng chọn một địa chỉ nhận hàng hoặc bấm "+ Thêm địa chỉ mới".';
          errorAddress.classList.remove('hidden');
        }
        toast.warning('Vui lòng chọn hoặc thêm địa chỉ nhận hàng.');
        const addrContainer = document.getElementById('address-list-container');
        if (addrContainer) addrContainer.scrollIntoView({ behavior: 'smooth', block: 'center' });
        return;
      }

      // Xác thực khoảng cách
      const isWithinRadius = validateSelectedAddressDistance();
      if (!isWithinRadius) {
        toast.error('Địa chỉ nhận hàng vượt quá bán kính giao hàng hoặc chưa có tọa độ. Vui lòng kiểm tra lại.');
        const addrContainer = document.getElementById('address-list-container');
        if (addrContainer) addrContainer.scrollIntoView({ behavior: 'smooth', block: 'center' });
        return;
      }
    }

    // 4. Kiểm tra ghi chú
    if (note.length > 500) {
      if (inputNote) inputNote.classList.add('form-control--error');
      if (errorNote) {
        errorNote.textContent = 'Ghi chú đơn hàng không được vượt quá 500 ký tự.';
        errorNote.classList.remove('hidden');
      }
      toast.warning('Ghi chú đơn hàng quá dài (tối đa 500 ký tự).');
      if (inputNote) inputNote.focus();
      return;
    }

    // 5. Kiểm tra giỏ hàng/mặt hàng
    if (!orderItems || orderItems.length === 0) {
      toast.error('Không có sản phẩm nào trong đơn hàng.');
      return;
    }

    // Xây dựng payload OrderItemRequest
    const itemsPayload = orderItems.map(item => ({
      productId: item.productId,
      variantId: item.variantId || null,
      colorId: item.colorId || null,
      unitId: item.unitId || null,
      quantity: item.quantity,
      size: item.size !== undefined ? item.size : null,
      dimensions: item.dimensions || null
    }));

    const orderPayload = {
      deliveryMethod: currentDeliveryMethod,
      receiverName,
      receiverPhone,
      addressId: currentDeliveryMethod === 'SHIPPING' ? selectedAddressId : (selectedAddressId || null),
      note,
      items: itemsPayload
    };

    try {
      btnSubmit.disabled = true;
      btnSubmit.textContent = 'Đang xử lý đơn hàng...';

      const response = await orderApi.createOrder(orderPayload);
      invalidateProductCache();
      const createdOrder = response || {};
      const orderId = createdOrder.orderId || createdOrder.id || 'HMP-' + Date.now();

      // Dọn dẹp session / bản nháp sau khi tạo đơn thành công
      if (orderMode === 'draft') {
        orderDraft.clearDraft('customer');
      } else if (orderMode === 'buy-now') {
        sessionStorage.removeItem('hmp_buy_now_item');
      } else {
        sessionStorage.removeItem('hmp_cart_checkout_items');
      }

      // TUYỆT ĐỐI KHÔNG XÓA GIỎ HÀNG (để khách có thể đặt lại theo nghiệp vụ cốt lõi)

      // Hiển thị màn hình thành công
      const layoutEl = document.getElementById('order-form-layout');
      const successEl = document.getElementById('order-success-section');
      const codeBadge = document.getElementById('success-order-code');

      if (layoutEl) layoutEl.classList.add('hidden');
      if (successEl) successEl.classList.remove('hidden');
      if (codeBadge) codeBadge.textContent = `#${orderId}`;

      toast.success('Đặt hàng thành công!');

    } catch (err) {
      console.error('Lỗi khi tạo đơn hàng:', err);
      toast.error(err.message || 'Không thể tạo đơn hàng. Vui lòng kiểm tra lại thông tin.');
    } finally {
      btnSubmit.disabled = false;
      btnSubmit.textContent = 'Xác Nhận Đặt Hàng';
    }
  });
}
