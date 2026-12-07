/**
 * role-product-detail.js — Controller Chi tiết Sản phẩm cho Admin & Quản lý
 * Giữ nguyên hiển thị gallery, biến thể, màu sắc, bảng giá, thông số kỹ thuật;
 * không có đặt hàng, giỏ hàng, liên hệ hay nhập số liệu kích thước.
 */

import { initCommonLayout } from '../components/component-loader.js';
import { getProductDetail, getActiveColors } from '../api/product.api.js';
import { managerProductApi } from '../api/manager-product.api.js';
import { formatVnd } from '../utils/format.js';
import { toast } from '../components/toast.js';
import { showConfirmModal } from '../components/confirm-modal.js';

const DEFAULT_EMPTY_IMG = '../../assets/images/empty-picture.png';
let productData = null;
let selectedVariant = null;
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
      getProductDetail(productId),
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
  const brand = productData.brandName || 'Chính hãng';
  const category = productData.categoryName || 'Tôn sóng lợp mái';
  const isActive = (productData.status || 'ACTIVE').toUpperCase() === 'ACTIVE';

  document.title = `${name} — Chi tiết sản phẩm HMP`;
  document.getElementById('breadcrumb-product-name').textContent = name;
  const breadCat = document.getElementById('breadcrumb-category');
  if (breadCat) {
    breadCat.textContent = category;
    if (productData.categoryId) breadCat.href = `./products.html?categoryId=${productData.categoryId}`;
  }

  document.getElementById('product-brand-tag').textContent = brand;
  document.getElementById('product-status-text').textContent = isActive ? 'Đang bán' : 'Đã khóa';
  document.getElementById('product-title').textContent = name;
  document.getElementById('product-category-text').textContent = category;

  document.getElementById('spec-brand').textContent = brand;
  document.getElementById('spec-category').textContent = category;

  const descEl = document.getElementById('product-description-content');
  if (descEl) {
    descEl.replaceChildren();
    const p = document.createElement('p');
    p.textContent = productData.description || 'Chưa có mô tả chi tiết cho sản phẩm này.';
    descEl.appendChild(p);
  }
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
    clone.querySelector('.variant-btn__title').textContent = v.thickness ? `${v.thickness}` : (v.variantCode || `Biến thể #${idx + 1}`);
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

function selectVariant(v) {
  selectedVariant = v;
  document.getElementById('spec-thickness').textContent = v?.thickness || '-';
  document.getElementById('spec-width').textContent = v?.width ? `${v.width} mm` : '-';
  document.getElementById('spec-type-value').textContent = v?.typeValue || '-';
  document.getElementById('spec-variant-code').textContent = v?.variantCode || '-';
  updatePriceDisplay(v);
  renderColorsForVariant(v);
}

function updatePriceDisplay(v) {
  const amountEl = document.getElementById('product-price-amount');
  const unitEl = document.getElementById('product-price-unit');
  const prices = v?.prices || productData?.prices || [];
  const firstPrice = Array.isArray(prices) && prices.length > 0 ? prices[0] : null;

  if (!firstPrice || firstPrice.price === null || firstPrice.price === undefined) {
    amountEl.textContent = 'Liên hệ báo giá';
    unitEl.textContent = '';
  } else {
    amountEl.textContent = formatVnd(firstPrice.price);
    unitEl.textContent = firstPrice.unitName ? `/ ${firstPrice.unitName}` : '';
  }
}

function renderColorsForVariant(v) {
  const listEl = document.getElementById('product-colors-list');
  const tpl = document.getElementById('color-swatch-template');
  const colors = v?.colors || productData?.colors || [];
  if (!listEl || !tpl) return;

  if (!Array.isArray(colors) || colors.length === 0) {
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

    const colorName = c.colorName || c.name || 'Màu chuẩn';
    const matched = activeColorsMap.get(colorName.trim().toLowerCase());
    const imgUrl = c.imageUrl || matched?.imageUrl;

    nameEl.textContent = colorName;
    if (imgUrl) {
      thumb.src = imgUrl;
      thumb.classList.remove('hidden');
    } else {
      dot.classList.remove('hidden');
    }
    if (idx === 0) btn.classList.add('color-swatch-btn--active');
    btn.addEventListener('click', () => {
      listEl.querySelectorAll('.color-swatch-btn').forEach(b => b.classList.remove('color-swatch-btn--active'));
      btn.classList.add('color-swatch-btn--active');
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

  const unitSet = new Map();
  variants.forEach(v => {
    (v.prices || []).forEach(p => {
      if (p.unitId || p.unitName) unitSet.set(p.unitId || p.unitName, p.unitName || `Đơn vị #${p.unitId}`);
    });
  });

  if (variants.length === 0 || unitSet.size === 0) {
    msgEl.textContent = 'Chưa có bảng giá chi tiết cho sản phẩm này.';
    msgEl.classList.remove('hidden');
    wrapEl.classList.add('hidden');
    return;
  }

  const headTpl = document.getElementById('price-head-cell-template');
  const rowTpl = document.getElementById('price-row-template');
  const cellTpl = document.getElementById('price-cell-template');

  const unitEntries = Array.from(unitSet.entries());
  unitEntries.forEach(([, uName]) => {
    const thClone = headTpl.content.cloneNode(true);
    thClone.querySelector('.price-table__unit').textContent = uName;
    headEl.appendChild(thClone);
  });

  const bodyFrag = document.createDocumentFragment();
  variants.forEach(v => {
    const rowClone = rowTpl.content.cloneNode(true);
    const tr = rowClone.querySelector('.price-table__row');
    rowClone.querySelector('.price-table__variant').textContent = [v.thickness, v.typeValue].filter(Boolean).join(' - ') || v.variantCode || 'Biến thể';

    unitEntries.forEach(([uId, uName]) => {
      const cellClone = cellTpl.content.cloneNode(true);
      const pObj = (v.prices || []).find(p => (p.unitId || p.unitName) === uId || p.unitName === uName);
      cellClone.querySelector('.price-table__cell').textContent = pObj && pObj.price !== null && pObj.price !== undefined
        ? formatVnd(pObj.price)
        : 'Liên hệ báo giá';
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
      const key = (c.colorName || c.name || '').trim();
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
    const imgUrl = c.imageUrl || matched?.imageUrl;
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
  const lockBtn = document.getElementById('btn-role-toggle-lock');
  const deleteBtn = document.getElementById('btn-role-delete-product');
  const productId = productData.id || productData.productId;
  const isActive = (productData.status || 'ACTIVE').toUpperCase() === 'ACTIVE';

  if (lockBtn) {
    lockBtn.textContent = isActive ? 'Khóa sản phẩm' : 'Mở khóa sản phẩm';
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
