/**
 * role-product-detail.js — Controller Chi tiết Sản phẩm cho Admin & Quản lý
 * Giữ nguyên hiển thị gallery, biến thể, màu sắc, bảng giá, thông số kỹ thuật;
 * không có đặt hàng, giỏ hàng, liên hệ hay nhập số liệu kích thước.
 */

import { initCommonLayout } from '../components/component-loader.js';
import { getProductDetail, getActiveColors } from '../api/product.api.js';
import { managerProductApi } from '../api/manager-product.api.js';
import { cartApi } from '../api/cart.api.js';
import { formatVnd } from '../utils/format.js';
import { toast } from '../components/toast.js';
import { showConfirmModal } from '../components/confirm-modal.js';
import { orderDraft } from '../utils/order-draft.js';
import { canOnlineOrder } from '../utils/feature-flags.js';
import { renderSafeDescription, initProductTabCollapse } from '../utils/rich-text.js';

const DEFAULT_EMPTY_IMG = '../../assets/images/empty-picture.png';
let productData = null;
let selectedVariant = null;
let selectedColorId = null;
let activeColorsMap = new Map();

export async function initRoleProductDetailPage({ authGuard }) {
  await initCommonLayout();
  const isAuthorized = await authGuard();
  if (!isAuthorized) return;

  initTabs();

  const params = new URLSearchParams(window.location.search);
  const productId = params.get('id');
  if (!productId) {
    showError('Không tìm thấy mã sản phẩm trên đường dẫn.');
    return;
  }

  await loadProduct(productId);
}

function initTabs() {
  const btns = document.querySelectorAll('.product-tab-btn');
  const panes = document.querySelectorAll('.product-tab-pane');
  btns.forEach(btn => {
    btn.addEventListener('click', () => {
      btns.forEach(b => b.classList.remove('product-tab-btn--active'));
      panes.forEach(p => p.classList.remove('product-tab-pane--active'));
      btn.classList.add('product-tab-btn--active');
      document.getElementById(btn.dataset.tab)?.classList.add('product-tab-pane--active');
    });
  });
}

async function loadProduct(productId) {
  const loadingEl = document.getElementById('product-loading-state');
  const detailEl = document.getElementById('product-detail-card');

  try {
    const [detail, colors] = await Promise.all([
      managerProductApi.getProductDetail(productId).catch(() => getProductDetail(productId)),
      getActiveColors().catch(() => [])
    ]);
    productData = detail;

    if (Array.isArray(colors)) {
      colors.forEach(c => {
        const key = (c.colorName || c.name || '').trim().toLowerCase();
        if (key) activeColorsMap.set(key, c);
      });
    }

    loadingEl?.classList.add('hidden');
    detailEl?.classList.remove('hidden');

    renderProductInfo();
    renderGallery();
    renderVariants();
    renderPriceTable();
    renderColorPalette();
    initProductTabCollapse();
    initAddToCartAction();
    initManageActions();
  } catch (err) {
    showError(err.message || 'Không thể tải chi tiết sản phẩm.');
  }
}

function showError(msg) {
  document.getElementById('product-loading-state')?.classList.add('hidden');
  document.getElementById('product-detail-card')?.classList.add('hidden');
  const errBox = document.getElementById('product-error-state');
  const errMsg = document.getElementById('product-error-message');
  if (errMsg) errMsg.textContent = msg;
  errBox?.classList.remove('hidden');
}

function renderProductInfo() {
  const name = productData.productName || 'Sản phẩm';
  const brand = typeof productData.brandName === 'string' ? productData.brandName.trim() : '';
  const category = productData.categoryName || 'Tôn sóng lợp mái';
  const isActive = (productData.status || 'ACTIVE').toUpperCase() === 'ACTIVE';

  document.title = `${name} — Chi tiết sản phẩm HMP`;
  document.getElementById('breadcrumb-product-name').textContent = name;
  const breadCat = document.getElementById('breadcrumb-category');
  if (breadCat) {
    breadCat.textContent = category;
    if (productData.categoryId) breadCat.href = `./products.html?categoryId=${productData.categoryId}`;
  }

  const brandTagEl = document.getElementById('product-brand-tag');
  if (brandTagEl) {
    if (brand) {
      brandTagEl.textContent = brand;
      brandTagEl.classList.remove('hidden');
    } else {
      brandTagEl.textContent = '';
      brandTagEl.classList.add('hidden');
    }
  }
  document.getElementById('product-status-text').textContent = isActive ? 'Đang bán' : 'Đã khóa';
  document.getElementById('product-title').textContent = name;
  document.getElementById('product-category-text').textContent = category;

  setSpecRow('spec-brand', productData.brandName || null);
  setSpecRow('spec-category', productData.categoryName || null);
  refreshSpecsTableVisibility();

  const descEl = document.getElementById('product-description-content');
  renderSafeDescription(descEl, productData.description);
}

function renderGallery() {
  const mainImg = document.getElementById('gallery-main-img');
  const thumbsWrap = document.getElementById('gallery-thumbs-list');
  const tpl = document.getElementById('gallery-thumb-template');

  const images = Array.isArray(productData.images) ? productData.images : [];
  const primary = images.find(i => i.isPrimary) || images[0];
  const mainUrl = primary?.imageUrl || productData.primaryImageUrl || DEFAULT_EMPTY_IMG;

  mainImg.src = mainUrl;
  mainImg.alt = productData.productName || 'Sản phẩm';
  mainImg.onerror = () => { mainImg.src = DEFAULT_EMPTY_IMG; };

  if (!thumbsWrap || !tpl) return;
  const fragment = document.createDocumentFragment();
  images.forEach((imgObj, idx) => {
    const clone = tpl.content.cloneNode(true);
    const btn = clone.querySelector('.product-gallery__thumb-btn');
    const img = clone.querySelector('.product-gallery__thumb-img');
    img.src = imgObj.imageUrl || DEFAULT_EMPTY_IMG;
    img.onerror = () => { img.src = DEFAULT_EMPTY_IMG; };
    if (idx === 0) btn.classList.add('product-gallery__thumb-btn--active');
    btn.addEventListener('click', () => {
      mainImg.src = imgObj.imageUrl || DEFAULT_EMPTY_IMG;
      thumbsWrap.querySelectorAll('.product-gallery__thumb-btn').forEach(b => b.classList.remove('product-gallery__thumb-btn--active'));
      btn.classList.add('product-gallery__thumb-btn--active');
    });
    fragment.appendChild(clone);
  });
  thumbsWrap.replaceChildren(fragment);
}

function renderVariants() {
  const listEl = document.getElementById('product-variants-list');
  const tpl = document.getElementById('variant-pill-template');
  const variants = Array.isArray(productData.variants) ? productData.variants : [];
  if (!listEl || !tpl) return;

  if (variants.length === 0) {
    listEl.textContent = 'Chưa có biến thể';
    updatePriceDisplay(null);
    renderColorsForVariant(null);
    return;
  }

  const fragment = document.createDocumentFragment();
  variants.forEach((v, idx) => {
    const clone = tpl.content.cloneNode(true);
    const btn = clone.querySelector('.variant-btn');
    clone.querySelector('.variant-btn__title').textContent = v.variantName || (v.thickness ? `${v.thickness} mm` : (v.variantCode || `Biến thể #${idx + 1}`));
    clone.querySelector('.variant-btn__subtitle').textContent = v.typeValue || '';
    if (idx === 0) btn.classList.add('variant-btn--active');
    btn.addEventListener('click', () => {
      listEl.querySelectorAll('.variant-btn').forEach(b => b.classList.remove('variant-btn--active'));
      btn.classList.add('variant-btn--active');
      selectVariant(v);
    });
    fragment.appendChild(clone);
  });
  listEl.replaceChildren(fragment);
  selectVariant(variants[0]);
}

function setSpecRow(cellId, value) {
  const cell = document.getElementById(cellId);
  const row = cell?.closest('tr');
  const hasVal = value !== null && value !== undefined && String(value).trim() !== '' && String(value).trim() !== '-';
  if (cell) cell.textContent = hasVal ? String(value) : '';
  if (row) row.classList.toggle('hidden', !hasVal);
}

function refreshSpecsTableVisibility() {
  const table = document.querySelector('#tab-specs .specs-table');
  const msgEl = document.getElementById('specs-table-message');
  if (!table) return;
  const visibleRows = table.querySelectorAll('tbody tr:not(.hidden)');
  const isEmpty = visibleRows.length === 0;
  table.classList.toggle('hidden', isEmpty);
  if (msgEl) msgEl.classList.toggle('hidden', !isEmpty);
}

function selectVariant(v) {
  selectedVariant = v;
  setSpecRow('spec-thickness', v?.thickness ? `${v.thickness} mm` : null);
  setSpecRow('spec-width', v?.width ? `${v.width} m` : null);
  setSpecRow('spec-type-value', v?.typeValue || null);
  setSpecRow('spec-variant-code', v?.variantCode || null);
  refreshSpecsTableVisibility();
  updatePriceDisplay(v);
  renderColorsForVariant(v);
}

function getPriceEntries(prices) {
  if (!prices) return [];
  if (Array.isArray(prices)) {
    return prices.map(p => [p.unitName || `Đơn vị #${p.unitId}`, p.price]);
  }
  if (typeof prices === 'object') {
    return Object.entries(prices);
  }
  return [];
}

function updatePriceDisplay(v) {
  const amountEl = document.getElementById('product-price-amount');
  const unitEl = document.getElementById('product-price-unit');
  const entries = getPriceEntries(v?.prices || productData?.prices)
    .filter(([, price]) => price !== null && price !== undefined);
  const preferred = entries.find(([unit]) => /^m(é|e)t$|^m$/i.test(String(unit).trim())) || entries[0];

  if (productData?.priceVisible === false) {
    amountEl.textContent = 'Liên hệ báo giá';
    unitEl.textContent = '';
  } else if (!preferred) {
    amountEl.textContent = 'Chưa bổ sung giá';
    unitEl.textContent = '';
  } else {
    amountEl.textContent = formatVnd(preferred[1]);
    unitEl.textContent = preferred[0] ? `/ ${preferred[0]}` : '';
  }
}

function renderColorsForVariant(v) {
  const listEl = document.getElementById('product-colors-list');
  const tpl = document.getElementById('color-swatch-template');
  const colors = v?.colors || productData?.colors || [];
  if (!listEl || !tpl) return;

  if (!Array.isArray(colors) || colors.length === 0) {
    selectedColorId = null;
    listEl.textContent = 'Không có thông tin màu sắc';
    return;
  }

  const fragment = document.createDocumentFragment();
  colors.forEach((c, idx) => {
    const clone = tpl.content.cloneNode(true);
    const btn = clone.querySelector('.color-swatch-btn');
    const thumb = clone.querySelector('.color-swatch-btn__thumb');
    const dot = clone.querySelector('.color-swatch-btn__dot');
    const nameEl = clone.querySelector('.color-swatch-btn__name');

    const colorName = typeof c === 'string' ? c : (c.colorName || c.name || 'Màu chuẩn');
    const matched = activeColorsMap.get(colorName.trim().toLowerCase());
    const resolvedColorId = (typeof c === 'object' && (c?.colorId || c?.id)) || matched?.colorId || matched?.id || null;
    const imgUrl = (typeof c === 'object' && c?.imageUrl) || matched?.imageUrl;

    nameEl.textContent = colorName;
    if (imgUrl) {
      thumb.src = imgUrl;
      thumb.classList.remove('hidden');
    } else {
      dot.classList.remove('hidden');
    }
    if (idx === 0) {
      btn.classList.add('color-swatch-btn--active');
      selectedColorId = resolvedColorId;
    }
    btn.addEventListener('click', () => {
      listEl.querySelectorAll('.color-swatch-btn').forEach(b => b.classList.remove('color-swatch-btn--active'));
      btn.classList.add('color-swatch-btn--active');
      selectedColorId = resolvedColorId;
      document.getElementById('selected-color-name').textContent = `(${colorName})`;
    });
    fragment.appendChild(clone);
  });
  listEl.replaceChildren(fragment);
}

function renderPriceTable() {
  const msgEl = document.getElementById('price-table-message');
  const wrapEl = document.getElementById('price-table-wrap');
  const headEl = document.getElementById('price-table-head');
  const bodyEl = document.getElementById('price-table-body');
  const variants = Array.isArray(productData?.variants) ? productData.variants : [];

  if (productData?.priceVisible === false) {
    msgEl.textContent = 'Bạn không có quyền xem giá sản phẩm.';
    msgEl.classList.remove('hidden');
    wrapEl.classList.add('hidden');
    return;
  }

  const unitList = [];
  variants.forEach(v => {
    getPriceEntries(v.prices).forEach(([unitName]) => {
      if (unitName && !unitList.includes(unitName)) {
        unitList.push(unitName);
      }
    });
  });

  if (variants.length === 0 || unitList.length === 0) {
    msgEl.textContent = 'Chưa có bảng giá chi tiết cho sản phẩm này.';
    msgEl.classList.remove('hidden');
    wrapEl.classList.add('hidden');
    return;
  }

  const headTpl = document.getElementById('price-head-cell-template');
  const rowTpl = document.getElementById('price-row-template');
  const cellTpl = document.getElementById('price-cell-template');

  headEl.querySelectorAll('.price-table__unit').forEach(el => el.remove());
  unitList.forEach((uName) => {
    const thClone = headTpl.content.cloneNode(true);
    thClone.querySelector('.price-table__unit').textContent = uName;
    headEl.appendChild(thClone);
  });

  const bodyFrag = document.createDocumentFragment();
  variants.forEach(v => {
    const rowClone = rowTpl.content.cloneNode(true);
    const tr = rowClone.querySelector('.price-table__row');
    rowClone.querySelector('.price-table__variant').textContent = v.variantName || [v.thickness, v.typeValue].filter(Boolean).join(' - ') || v.variantCode || 'Biến thể';

    const priceMap = new Map(getPriceEntries(v.prices));
    unitList.forEach((uName) => {
      const cellClone = cellTpl.content.cloneNode(true);
      const priceVal = priceMap.get(uName);
      cellClone.querySelector('.price-table__cell').textContent = priceVal !== null && priceVal !== undefined
        ? formatVnd(priceVal)
        : 'Chưa bổ sung giá';
      tr.appendChild(cellClone);
    });
    bodyFrag.appendChild(rowClone);
  });
  bodyEl.replaceChildren(bodyFrag);
  wrapEl.classList.remove('hidden');
}

function renderColorPalette() {
  const msgEl = document.getElementById('color-palette-message');
  const listEl = document.getElementById('color-palette-list');
  const tpl = document.getElementById('color-palette-item-template');

  const uniqueColors = new Map();
  (productData?.variants || []).forEach(v => {
    (v.colors || []).forEach(c => {
      const key = (typeof c === 'string' ? c : (c.colorName || c.name || '')).trim();
      if (key && !uniqueColors.has(key)) uniqueColors.set(key, c);
    });
  });

  if (uniqueColors.size === 0) {
    msgEl.textContent = 'Sản phẩm không có thông tin về màu sắc';
    msgEl.classList.remove('hidden');
    return;
  }

  const fragment = document.createDocumentFragment();
  uniqueColors.forEach((c, name) => {
    const clone = tpl.content.cloneNode(true);
    const img = clone.querySelector('.color-palette__swatch');
    const dot = clone.querySelector('.color-palette__dot');
    clone.querySelector('.color-palette__name').textContent = name;
    const matched = activeColorsMap.get(name.toLowerCase());
    const imgUrl = (typeof c === 'object' && c?.imageUrl) || matched?.imageUrl;
    if (imgUrl) {
      img.src = imgUrl;
      img.classList.remove('hidden');
    } else {
      dot.classList.remove('hidden');
    }
    fragment.appendChild(clone);
  });
  listEl.replaceChildren(fragment);
}

function initManageActions() {
  const editBtn = document.getElementById('btn-role-edit-product');
  const lockBtn = document.getElementById('btn-role-toggle-lock');
  const deleteBtn = document.getElementById('btn-role-delete-product');
  const productId = productData.id || productData.productId;
  const isActive = (productData.status || 'ACTIVE').toUpperCase() === 'ACTIVE';

  editBtn?.addEventListener('click', () => {
    window.location.href = `../product/form.html?id=${encodeURIComponent(productId)}&returnTo=detail`;
  });

  if (lockBtn) {
    const labelEl = lockBtn.querySelector('.btn-label');
    if (labelEl) labelEl.textContent = isActive ? 'Khóa sản phẩm' : 'Mở khóa sản phẩm';
    lockBtn.classList.toggle('role-detail-btn--lock', isActive);
    lockBtn.classList.toggle('role-detail-btn--unlock', !isActive);
    lockBtn.querySelector('.icon-lock')?.classList.toggle('hidden', !isActive);
    lockBtn.querySelector('.icon-unlock')?.classList.toggle('hidden', isActive);
    lockBtn.addEventListener('click', () => {
      showConfirmModal({
        title: isActive ? 'Khóa sản phẩm' : 'Mở khóa sản phẩm',
        message: isActive ? `Khóa sản phẩm "${productData.productName}"?` : `Mở khóa sản phẩm "${productData.productName}"?`,
        confirmText: isActive ? 'Khóa' : 'Mở khóa',
        cancelText: 'Hủy',
        type: isActive ? 'danger' : 'success',
        icon: isActive ? 'lock' : 'unlock',
        onConfirm: async () => {
          if (isActive) {
            await managerProductApi.lockProduct(productId);
            toast.success('Đã khóa sản phẩm.');
          } else {
            await managerProductApi.unlockProduct(productId);
            toast.success('Đã mở khóa sản phẩm.');
          }
          window.location.reload();
        }
      });
    });
  }

  deleteBtn?.addEventListener('click', () => {
    showConfirmModal({
      title: 'Xóa sản phẩm',
      message: `Bạn có chắc chắn muốn xóa sản phẩm "${productData.productName}"?`,
      confirmText: 'Xóa',
      cancelText: 'Hủy',
      onConfirm: async () => {
        await managerProductApi.deleteProduct(productId);
        toast.success('Đã xóa sản phẩm.');
        setTimeout(() => { window.location.href = './products.html'; }, 300);
      }
    });
  });
}

async function initAddToCartAction() {
  const addBtn = document.getElementById('btn-role-add-to-cart');
  const addToOrderBtn = document.getElementById('btn-role-add-to-order');
  const shortcutBox = document.getElementById('draft-order-shortcut');
  const shortcutText = document.getElementById('draft-order-shortcut-text');

  if (!(await canOnlineOrder())) {
    [
      'group-product-size',
      'group-product-dimensions',
      'group-product-quantity',
      'btn-role-add-to-cart',
      'btn-role-add-to-order',
      'draft-order-shortcut'
    ].forEach(id => {
      document.getElementById(id)?.classList.add('hidden');
    });
    return;
  }

  const groupSize = document.getElementById('group-product-size');
  const inputSize = document.getElementById('input-product-size');
  const errorSizeEl = document.getElementById('error-product-size');

  const groupDimensions = document.getElementById('group-product-dimensions');
  const inputDimensions = document.getElementById('input-product-dimensions');
  const hintDimensions = document.getElementById('hint-product-dimensions');
  const errorDimensionsEl = document.getElementById('error-product-dimensions');

  const inputQty = document.getElementById('input-product-quantity');
  const btnMinus = document.getElementById('btn-qty-minus');
  const btnPlus = document.getElementById('btn-qty-plus');
  const errorQtyEl = document.getElementById('error-product-quantity');
  const stepperEl = inputQty ? inputQty.closest('.stepper') : null;

  function refreshDraftShortcut() {
    const count = orderDraft.getDraft('staff').items.length;
    if (!shortcutBox || !shortcutText) return;
    if (count > 0) {
      shortcutText.textContent = `Đơn hàng nháp hiện có ${count} sản phẩm.`;
      shortcutBox.classList.remove('hidden');
    } else {
      shortcutBox.classList.add('hidden');
    }
  }
  refreshDraftShortcut();

  const typeCode = String(productData?.productType?.code || 'UNKNOWN').toUpperCase();
  const dbNote = productData?.productType?.note || '';
  const isRetail = typeCode === 'RETAIL';
  const showDimensions = !isRetail && typeCode !== 'ROOFING_SHEET';

  if (groupSize) groupSize.classList.toggle('hidden', isRetail);
  if (groupDimensions) groupDimensions.classList.toggle('hidden', !showDimensions);
  if (inputDimensions) {
    inputDimensions.placeholder = dbNote || 'VD: Chiều cao thành × Đáy × Mép gập';
  }
  if (hintDimensions && dbNote) {
    hintDimensions.textContent = `(Gợi ý: ${dbNote})`;
  }

  function clearErrors() {
    inputSize?.classList.remove('form-input--error');
    if (errorSizeEl) { errorSizeEl.textContent = ''; errorSizeEl.classList.add('hidden'); }
    inputDimensions?.classList.remove('form-input--error');
    if (errorDimensionsEl) { errorDimensionsEl.textContent = ''; errorDimensionsEl.classList.add('hidden'); }
    stepperEl?.classList.remove('stepper--error');
    if (errorQtyEl) { errorQtyEl.textContent = ''; errorQtyEl.classList.add('hidden'); }
  }

  function setError(inputEl, errEl, msg) {
    inputEl?.classList.add('form-input--error');
    if (errEl) {
      errEl.textContent = msg;
      errEl.classList.remove('hidden');
    }
    toast.warning(msg);
    inputEl?.focus();
  }

  inputSize?.addEventListener('input', clearErrors);
  inputDimensions?.addEventListener('input', clearErrors);
  inputQty?.addEventListener('input', clearErrors);

  btnMinus?.addEventListener('click', () => {
    clearErrors();
    const cur = parseInt(inputQty?.value || '1', 10) || 1;
    if (inputQty && cur > 1) inputQty.value = String(cur - 1);
  });

  btnPlus?.addEventListener('click', () => {
    clearErrors();
    const cur = parseInt(inputQty?.value || '1', 10) || 1;
    if (inputQty && cur < 10000) inputQty.value = String(cur + 1);
  });

  function validateAndBuildPayload() {
    clearErrors();
    if (!productData?.productId && !productData?.id) return null;
    if ((productData?.status || 'ACTIVE').toUpperCase() !== 'ACTIVE') {
      toast.warning('Sản phẩm hiện đang bị khóa, không thể thêm.');
      return null;
    }

    let sizeVal = null;
    if (!isRetail && inputSize) {
      const rawSize = inputSize.value.trim();
      if (rawSize === '') {
        setError(inputSize, errorSizeEl, 'Vui lòng nhập chiều dài (mét) theo yêu cầu công trình.');
        return null;
      }
      const numSize = parseFloat(rawSize);
      if (isNaN(numSize) || numSize <= 0) {
        setError(inputSize, errorSizeEl, 'Chiều dài phải là số dương lớn hơn 0 (ví dụ: 5.5).');
        return null;
      }
      if (numSize < 0.1) {
        setError(inputSize, errorSizeEl, 'Chiều dài tối thiểu có thể cắt theo yêu cầu là 0.1 mét (10 cm).');
        return null;
      }
      if (numSize > 50) {
        setError(inputSize, errorSizeEl, 'Chiều dài tối đa một tấm tôn là 50 mét để đảm bảo điều kiện vận chuyển.');
        return null;
      }
      sizeVal = numSize;
    } else {
      sizeVal = 1;
    }

    let dimVal = null;
    if (showDimensions && inputDimensions) {
      dimVal = inputDimensions.value.trim();
      const isDimRequired = ['GUTTER', 'GABLE_FLASHING', 'RIDGE_CAP', 'FLASHING'].includes(typeCode);
      if (isDimRequired && dimVal === '') {
        const hint = dbNote || 'quy cách bẻ chấn';
        setError(inputDimensions, errorDimensionsEl, `Vui lòng nhập quy cách chi tiết (Gợi ý: ${hint}).`);
        return null;
      }
      if (dimVal.length > 255) {
        setError(inputDimensions, errorDimensionsEl, 'Quy cách kích thước không được vượt quá 255 ký tự.');
        return null;
      }
      if (dimVal === '') dimVal = null;
    }

    const rawQty = inputQty ? inputQty.value.trim() : '1';
    const qtyVal = parseInt(rawQty, 10);
    if (rawQty === '' || isNaN(qtyVal) || qtyVal < 1 || !Number.isInteger(Number(rawQty))) {
      const msg = 'Số lượng đặt mua phải là số nguyên từ 1 trở lên.';
      stepperEl?.classList.add('stepper--error');
      if (errorQtyEl) { errorQtyEl.textContent = msg; errorQtyEl.classList.remove('hidden'); }
      toast.warning(msg);
      inputQty?.focus();
      return null;
    }
    if (qtyVal > 10000) {
      const msg = 'Số lượng đặt mua tối đa trong một lần là 10.000 sản phẩm.';
      stepperEl?.classList.add('stepper--error');
      if (errorQtyEl) { errorQtyEl.textContent = msg; errorQtyEl.classList.remove('hidden'); }
      toast.warning(msg);
      inputQty?.focus();
      return null;
    }

    const rawPrices = selectedVariant?.prices || productData?.prices;
    const priceItems = Array.isArray(rawPrices)
      ? rawPrices.filter(p => p && p.price !== null && p.price !== undefined)
      : getPriceEntries(rawPrices)
        .filter(([, p]) => p !== null && p !== undefined)
        .map(([u, p]) => ({ unitId: null, unitName: u, price: p }));

    let unitId = null;
    let unitName = '';
    let unitPrice = null;
    let totalPrice = null;

    if (priceItems.length > 0) {
      const preferred = (!isRetail && sizeVal > 0)
        ? (priceItems.find(p => /^m(é|e)t$|^m$/i.test(String(p.unitName || '').trim())) || priceItems[0])
        : (priceItems.find(p => !/^m(é|e)t$|^m$/i.test(String(p.unitName || '').trim())) || priceItems[0]);
      if (preferred) {
        unitId = preferred.unitId || null;
        unitName = preferred.unitName || '';
        unitPrice = preferred.price;
        if (unitPrice !== null && unitPrice !== undefined && productData?.priceVisible !== false) {
          const mult = (!isRetail && sizeVal > 0 && /^m(é|e)t$|^m$/i.test(String(unitName).trim())) ? sizeVal : 1;
          totalPrice = Math.round(Number(unitPrice) * mult * qtyVal);
        }
      }
    }

    const colorName = document.getElementById('selected-color-name')?.textContent?.replace(/^[(\s]+|[)\s]+$/g, '') || '';

    return {
      productId: productData.productId || productData.id,
      productName: productData.productName || 'Sản phẩm',
      variantId: selectedVariant?.variantId || selectedVariant?.id || null,
      variantName: selectedVariant?.variantName || (selectedVariant?.thickness ? `${selectedVariant.thickness} mm` : ''),
      variantCode: selectedVariant?.variantCode || '',
      colorId: selectedColorId || null,
      colorName: colorName && colorName !== 'Không có màu' ? colorName : '',
      unitId,
      unitName,
      size: sizeVal,
      dimensions: dimVal,
      quantity: qtyVal,
      unitPrice,
      totalPrice
    };
  }

  addBtn?.addEventListener('click', async () => {
    const item = validateAndBuildPayload();
    if (!item) return;

    try {
      addBtn.disabled = true;
      await cartApi.addToCart({
        productId: item.productId,
        variantId: item.variantId,
        colorId: item.colorId,
        unitId: item.unitId,
        size: item.size,
        dimensions: item.dimensions,
        quantity: item.quantity
      });
      window.dispatchEvent(new CustomEvent('hmp:cart-updated'));
      toast.success('Đã thêm sản phẩm vào giỏ hàng tạo đơn.');
    } catch (err) {
      toast.error(err.message || 'Không thể thêm sản phẩm vào giỏ hàng.');
    } finally {
      addBtn.disabled = false;
    }
  });

  addToOrderBtn?.addEventListener('click', () => {
    const item = validateAndBuildPayload();
    if (!item) return;

    orderDraft.addItem('staff', item);
    refreshDraftShortcut();
    toast.success('Đã thêm sản phẩm vào đơn hàng nháp.');
  });
}
