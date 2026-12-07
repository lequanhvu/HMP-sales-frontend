/**
 * role-products.js — Controller dùng chung cho Trang Quản Lý Sản Phẩm (Admin & Manager)
 * Giữ nguyên trải nghiệm danh mục Khách hàng + bổ sung Thêm / Sửa / Xóa / Khóa
 */

import { initCommonLayout } from '../components/component-loader.js';
import {
  getCategoriesTree,
  getProducts,
  getProductDetail,
  getSearchSuggestions
} from '../api/product.api.js';
import { managerProductApi } from '../api/manager-product.api.js';
import { client } from '../api/client.js';
import { formatVnd } from '../utils/format.js';
import { debounce } from '../utils/debounce.js';
import { renderPagination as renderSharedPagination } from '../components/pagination.js';
import { translateSearchType } from '../utils/i18n.js';
import { toast } from '../components/toast.js';
import { showConfirmModal } from '../components/confirm-modal.js';

const DEFAULT_EMPTY_IMG = '../../assets/images/empty-picture.png';
const VIEW_MODE_STORAGE_KEY = 'hmp_role_catalog_view_mode';
const pageSize = 6;

let selectedCategoryId = null;
let selectedCategoryObj = null;
let currentPage = 0;
let keyword = '';
let viewMode = 'grid';
let categoriesCache = [];
let flatCategories = [];
let brandsCache = [];
let editingProductId = null;
let editingCategoryId = null;

export async function initRoleProductsPage({ authGuard }) {
  await initCommonLayout();
  const isAuthorized = await authGuard();
  if (!isAuthorized) return;

  const urlParams = new URLSearchParams(window.location.search);
  const catParam = urlParams.get('categoryId');
  if (catParam) selectedCategoryId = parseInt(catParam, 10);

  restoreViewMode();
  initViewToggle();
  initSearch();
  initCategoryManageButtons();
  initProductModal();
  initCategoryModal();

  await Promise.all([
    loadBrands(),
    loadCategorySidebar(),
    loadProductStats(),
    loadProducts()
  ]);

  const editIdParam = urlParams.get('editId');
  if (editIdParam) {
    const cleanUrl = new URL(window.location.href);
    cleanUrl.searchParams.delete('editId');
    window.history.replaceState({}, '', cleanUrl.toString());
    await openEditProductModal(parseInt(editIdParam, 10));
  }
}

async function loadProductStats() {
  try {
    const [activeRes, lockedRes, featuredRes] = await Promise.all([
      getProducts({ status: 'ACTIVE', page: 0, size: 1 }),
      getProducts({ status: 'INACTIVE', page: 0, size: 1 }),
      managerProductApi.getFeaturedProducts().catch(() => [])
    ]);

    const activeCount = Number(activeRes?.meta?.totalElements ?? 0);
    const lockedCount = Number(lockedRes?.meta?.totalElements ?? 0);
    const featuredCount = Array.isArray(featuredRes) ? featuredRes.length : 0;

    const totalEl = document.getElementById('stat-total-products');
    const lockedEl = document.getElementById('stat-locked-products');
    const featuredEl = document.getElementById('stat-featured-products');
    if (totalEl) totalEl.textContent = (activeCount + lockedCount).toLocaleString('vi-VN');
    if (lockedEl) lockedEl.textContent = lockedCount.toLocaleString('vi-VN');
    if (featuredEl) featuredEl.textContent = featuredCount.toLocaleString('vi-VN');
  } catch {
    /* Giữ mặc định 0 nếu chưa lấy được thống kê */
  }
}

async function loadBrands() {
  try {
    const res = await client.get('/brands');
    brandsCache = Array.isArray(res) ? res : (res?.result || []);
  } catch {
    brandsCache = [];
  }
}

/* ==========================================================================
   GRID / LIST VIEW
   ========================================================================== */

function restoreViewMode() {
  let saved = null;
  try { saved = localStorage.getItem(VIEW_MODE_STORAGE_KEY); } catch { saved = null; }
  applyViewMode(saved === 'list' ? 'list' : 'grid');
}

function initViewToggle() {
  document.querySelectorAll('.catalog-view-btn[data-view]').forEach(btn => {
    btn.addEventListener('click', () => {
      const mode = btn.dataset.view === 'list' ? 'list' : 'grid';
      applyViewMode(mode);
      try { localStorage.setItem(VIEW_MODE_STORAGE_KEY, mode); } catch { /* ignore */ }
    });
  });
}

function applyViewMode(mode) {
  viewMode = mode;
  const gridEl = document.getElementById('catalog-products-list');
  if (gridEl) gridEl.classList.toggle('catalog-grid--list', mode === 'list');
  document.querySelectorAll('.catalog-view-btn[data-view]').forEach(btn => {
    const isActive = btn.dataset.view === mode;
    btn.classList.toggle('catalog-view-btn--active', isActive);
    btn.setAttribute('aria-pressed', String(isActive));
  });
}

/* ==========================================================================
   TÌM KIẾM & GỢI Ý
   ========================================================================== */

function initSearch() {
  const form = document.getElementById('catalog-search-form');
  const input = document.getElementById('catalog-search-input');
  const clearBtn = document.getElementById('catalog-search-clear');
  const dropdown = document.getElementById('catalog-search-suggestions');
  if (!form || !input) return;

  const fetchSuggestionsDebounced = debounce(async (term) => {
    if (!term || term.length < 2) {
      hideSuggestions(dropdown, input);
      return;
    }
    try {
      const suggestions = await getSearchSuggestions(term, 8);
      renderSuggestions(suggestions, dropdown, input);
    } catch {
      hideSuggestions(dropdown, input);
    }
  }, 300);

  input.addEventListener('input', () => {
    const val = input.value.trim();
    clearBtn?.classList.toggle('hidden', !val);
    fetchSuggestionsDebounced(val);
  });

  clearBtn?.addEventListener('click', async () => {
    input.value = '';
    clearBtn.classList.add('hidden');
    hideSuggestions(dropdown, input);
    if (keyword) {
      keyword = '';
      currentPage = 0;
      await loadProducts();
    }
  });

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    hideSuggestions(dropdown, input);
    keyword = input.value.trim();
    selectedCategoryId = null;
    selectedCategoryObj = null;
    updateCategoryActionButtons();
    currentPage = 0;
    await loadProducts();
  });

  document.addEventListener('click', (e) => {
    if (!form.contains(e.target)) hideSuggestions(dropdown, input);
  });
}

function renderSuggestions(items, dropdown, input) {
  if (!dropdown) return;
  const tpl = document.getElementById('search-suggestion-template');
  if (!tpl || !Array.isArray(items) || items.length === 0) {
    hideSuggestions(dropdown, input);
    return;
  }

  const fragment = document.createDocumentFragment();
  items.forEach(item => {
    const clone = tpl.content.cloneNode(true);
    const li = clone.querySelector('.catalog-search__option');
    clone.querySelector('.catalog-search__option-name').textContent = item.label || item.name || '';
    clone.querySelector('.catalog-search__option-meta').textContent = item.extra || '';
    clone.querySelector('.catalog-search__option-type').textContent = translateSearchType(item.type);

    li.addEventListener('click', async () => {
      hideSuggestions(dropdown, input);
      if (item.type === 'CATEGORY' && item.id) {
        selectedCategoryId = item.id;
        keyword = '';
        input.value = '';
        currentPage = 0;
        await loadProducts();
      } else {
        input.value = item.label || item.name || '';
        keyword = input.value.trim();
        selectedCategoryId = null;
        currentPage = 0;
        await loadProducts();
      }
    });
    fragment.appendChild(clone);
  });

  dropdown.replaceChildren(fragment);
  dropdown.classList.remove('hidden');
  input?.setAttribute('aria-expanded', 'true');
}

function hideSuggestions(dropdown, input) {
  dropdown?.classList.add('hidden');
  input?.setAttribute('aria-expanded', 'false');
}

/* ==========================================================================
   CÂY DANH MỤC & QUẢN TRỊ DANH MỤC
   ========================================================================== */

async function loadCategorySidebar() {
  const treeList = document.getElementById('cat-tree-list');
  const allBtn = document.getElementById('btn-cat-all');
  if (!treeList) return;

  allBtn?.addEventListener('click', async () => {
    selectedCategoryId = null;
    selectedCategoryObj = null;
    keyword = '';
    currentPage = 0;
    highlightSelectedCategory(null);
    updateCategoryActionButtons();
    await loadProducts();
  });

  try {
    const tree = await getCategoriesTree();
    categoriesCache = Array.isArray(tree) ? tree : [];
    flatCategories = [];
    flattenCategories(categoriesCache, 0);

    // Xóa các node cũ trừ nút Tất cả sản phẩm
    Array.from(treeList.children).forEach(child => {
      if (!child.querySelector('#btn-cat-all')) child.remove();
    });

    const fragment = document.createDocumentFragment();
    categoriesCache.forEach(cat => {
      const node = buildCategoryNode(cat);
      if (node) fragment.appendChild(node);
    });
    treeList.appendChild(fragment);
    highlightSelectedCategory(selectedCategoryId);
    updateCategoryActionButtons();
  } catch (err) {
    toast.error(err.message || 'Không thể tải cây danh mục.');
  }
}

function flattenCategories(nodes, depth) {
  nodes.forEach(cat => {
    const id = cat.id || cat.categoryId;
    const name = cat.categoryName || cat.name;
    flatCategories.push({ id, name, depth, raw: cat });
    if (Array.isArray(cat.children) && cat.children.length > 0) {
      flattenCategories(cat.children, depth + 1);
    }
  });
}

function buildCategoryNode(cat, depth = 0) {
  const id = cat.id || cat.categoryId;
  const name = cat.categoryName || cat.name;
  const hasChildren = Array.isArray(cat.children) && cat.children.length > 0;

  if (hasChildren || depth === 0) {
    const tpl = document.getElementById('cat-parent-template');
    if (!tpl) return null;
    const clone = tpl.content.cloneNode(true);
    const btn = clone.querySelector('.cat-tree__parent-btn');
    btn.dataset.catId = String(id);
    clone.querySelector('.cat-tree__parent-name').textContent = name;

    const toggleIcon = clone.querySelector('.cat-tree__toggle-icon');
    const childrenUl = clone.querySelector('.cat-tree__children');

    if (hasChildren) {
      cat.children.forEach(child => {
        const childNode = buildCategoryNode(child, depth + 1);
        if (childNode) childrenUl.appendChild(childNode);
      });
    } else {
      btn.classList.add('cat-tree__parent-btn--leaf');
      toggleIcon?.classList.add('hidden');
      childrenUl?.remove();
    }

    btn.addEventListener('click', async (e) => {
      if (hasChildren && e.target.closest('.cat-tree__toggle-icon')) {
        btn.classList.toggle('cat-tree__parent-btn--expanded');
        childrenUl.classList.toggle('cat-tree__children--open');
        return;
      }
      await selectCategory(id, cat);
    });
    return clone;
  }

  const tpl = document.getElementById('cat-child-template');
  if (!tpl) return null;
  const clone = tpl.content.cloneNode(true);
  const btn = clone.querySelector('.cat-tree__child-btn');
  btn.dataset.catId = String(id);
  clone.querySelector('.cat-tree__child-name').textContent = name;
  btn.addEventListener('click', () => selectCategory(id, cat));
  return clone;
}

async function selectCategory(id, catObj) {
  selectedCategoryId = id;
  selectedCategoryObj = catObj;
  keyword = '';
  currentPage = 0;
  highlightSelectedCategory(id);
  updateCategoryActionButtons();
  await loadProducts();
}

function highlightSelectedCategory(catId) {
  document.querySelectorAll('.cat-tree__parent-btn, .cat-tree__child-btn').forEach(btn => {
    btn.classList.remove('cat-tree__parent-btn--active', 'cat-tree__child-btn--active');
    const btnId = btn.dataset.catId ? parseInt(btn.dataset.catId, 10) : null;
    if (btnId === catId) {
      if (btn.classList.contains('cat-tree__parent-btn')) {
        btn.classList.add('cat-tree__parent-btn--active');
      } else {
        btn.classList.add('cat-tree__child-btn--active');
      }
    }
  });

  const infoEl = document.getElementById('role-products-context-info');
  const bannerCat = document.getElementById('banner-current-cat');
  const label = selectedCategoryObj ? (selectedCategoryObj.categoryName || selectedCategoryObj.name) : 'Tất cả sản phẩm';
  if (infoEl) infoEl.textContent = `Đang hiển thị: ${label}`;
  if (bannerCat) bannerCat.textContent = catId ? label : 'Sản phẩm';
}

function updateCategoryActionButtons() {
  const hasSelected = Boolean(selectedCategoryId);
  const editBtn = document.getElementById('btn-edit-category');
  const lockBtn = document.getElementById('btn-lock-category');
  const delBtn = document.getElementById('btn-delete-category');

  if (editBtn) editBtn.disabled = !hasSelected;
  if (lockBtn) {
    lockBtn.disabled = !hasSelected;
    const isLocked = selectedCategoryObj?.status === 'LOCKED';
    const labelEl = lockBtn.querySelector('.btn-label');
    if (labelEl) labelEl.textContent = isLocked ? 'Mở khóa' : 'Khóa';
    lockBtn.classList.toggle('cat-sidebar-manage__btn--lock', !isLocked);
    lockBtn.classList.toggle('cat-sidebar-manage__btn--unlock', isLocked);
    lockBtn.querySelector('.icon-lock')?.classList.toggle('hidden', isLocked);
    lockBtn.querySelector('.icon-unlock')?.classList.toggle('hidden', !isLocked);
  }
  if (delBtn) delBtn.disabled = !hasSelected;
}

function initCategoryManageButtons() {
  document.getElementById('btn-add-category')?.addEventListener('click', () => openCategoryModal(null));
  document.getElementById('btn-edit-category')?.addEventListener('click', () => {
    if (selectedCategoryObj) openCategoryModal(selectedCategoryObj);
  });
  document.getElementById('btn-lock-category')?.addEventListener('click', handleToggleLockCategory);
  document.getElementById('btn-delete-category')?.addEventListener('click', handleDeleteCategory);
}

async function handleToggleLockCategory() {
  if (!selectedCategoryId) return;
  const isLocked = selectedCategoryObj?.status === 'LOCKED';
  const name = selectedCategoryObj?.categoryName || selectedCategoryObj?.name || `#${selectedCategoryId}`;

  showConfirmModal({
    title: isLocked ? 'Mở khóa danh mục' : 'Khóa danh mục',
    message: isLocked
      ? `Mở khóa danh mục "${name}"?`
      : `Bạn có chắc muốn khóa danh mục "${name}"?`,
    confirmText: isLocked ? 'Mở khóa' : 'Khóa',
    cancelText: 'Hủy',
    type: isLocked ? 'success' : 'danger',
    icon: isLocked ? 'unlock' : 'lock',
    onConfirm: async () => {
      try {
        if (isLocked) {
          await managerProductApi.unlockCategory(selectedCategoryId);
          toast.success('Đã mở khóa danh mục.');
        } else {
          await managerProductApi.lockCategory(selectedCategoryId, false);
          toast.success('Đã khóa danh mục.');
        }
        await Promise.all([loadCategorySidebar(), loadProducts()]);
      } catch (err) {
        if (err.statusCode === 409 && !isLocked) {
          showConfirmModal({
            title: 'Xác nhận khóa toàn bộ cây danh mục',
            message: `${err.message} Bạn có muốn khóa bắt buộc (bao gồm danh mục con và sản phẩm bên trong) không?`,
            confirmText: 'Khóa tất cả',
            cancelText: 'Hủy',
            type: 'danger',
            icon: 'lock',
            onConfirm: async () => {
              await managerProductApi.lockCategory(selectedCategoryId, true);
              toast.success('Đã khóa danh mục và toàn bộ cây con.');
              await Promise.all([loadCategorySidebar(), loadProducts()]);
            }
          });
        } else {
          toast.error(err.message || 'Thao tác khóa danh mục thất bại.');
        }
      }
    }
  });
}

async function handleDeleteCategory() {
  if (!selectedCategoryId) return;
  const name = selectedCategoryObj?.categoryName || selectedCategoryObj?.name || `#${selectedCategoryId}`;

  showConfirmModal({
    title: 'Xóa danh mục',
    message: `Bạn có chắc muốn xóa danh mục "${name}" không?`,
    confirmText: 'Xóa',
    cancelText: 'Hủy',
    onConfirm: async () => {
      try {
        await managerProductApi.deleteCategory(selectedCategoryId, false);
        toast.success('Đã xóa danh mục.');
        selectedCategoryId = null;
        selectedCategoryObj = null;
        await Promise.all([loadCategorySidebar(), loadProducts()]);
      } catch (err) {
        if (err.statusCode === 409) {
          showConfirmModal({
            title: 'Xác nhận xóa cây danh mục',
            message: `${err.message} Bạn có muốn xóa bắt buộc toàn bộ danh mục con và sản phẩm bên trong không?`,
            confirmText: 'Xóa tất cả',
            cancelText: 'Hủy',
            onConfirm: async () => {
              await managerProductApi.deleteCategory(selectedCategoryId, true);
              toast.success('Đã xóa danh mục và dữ liệu con.');
              selectedCategoryId = null;
              selectedCategoryObj = null;
              await Promise.all([loadCategorySidebar(), loadProducts()]);
            }
          });
        } else {
          toast.error(err.message || 'Không thể xóa danh mục.');
        }
      }
    }
  });
}

/* ==========================================================================
   DANH SÁCH & THAO TÁC SẢN PHẨM (THÊM / SỬA / KHÓA / XÓA)
   ========================================================================== */

async function loadProducts() {
  const listEl = document.getElementById('catalog-products-list');
  const paginationEl = document.getElementById('catalog-pagination-wrap');
  if (!listEl) return;

  renderStateTemplate('catalog-loading-template', listEl);
  paginationEl?.replaceChildren();

  try {
    let pageRes;
    if (selectedCategoryId) {
      const catRes = await managerProductApi.getCategoryProducts(selectedCategoryId, {
        page: currentPage,
        size: pageSize
      });
      pageRes = catRes?.products || catRes;
    } else {
      pageRes = await getProducts({
        page: currentPage,
        size: pageSize,
        productName: keyword || undefined
      });
    }

    const items = pageRes?.result || pageRes?.content || [];
    const meta = pageRes?.meta || null;

    if (items.length === 0) {
      renderStateTemplate('catalog-empty-template', listEl);
      return;
    }

    const cardTpl = document.getElementById('catalog-card-template');
    const fragment = document.createDocumentFragment();

    items.forEach(item => {
      const productId = item.id || item.productId;
      const clone = cardTpl.content.cloneNode(true);
      const detailUrl = `./product-detail.html?id=${productId}`;

      const imgWrap = clone.querySelector('.catalog-card__image-wrap');
      const img = clone.querySelector('.catalog-card__img');
      const badge = clone.querySelector('.catalog-card__status-badge');
      const titleLink = clone.querySelector('.catalog-card__link');
      const specEl = clone.querySelector('.catalog-card__spec');
      const actionBtn = clone.querySelector('.catalog-card__action-btn');

      imgWrap.href = detailUrl;
      img.src = item.primaryImageUrl || DEFAULT_EMPTY_IMG;
      img.alt = item.productName || 'Sản phẩm tôn thép';
      img.addEventListener('error', () => { img.src = DEFAULT_EMPTY_IMG; }, { once: true });

      const isActive = (item.status || 'ACTIVE').toUpperCase() === 'ACTIVE';
      badge.textContent = isActive ? 'Đang bán' : 'Đã khóa';
      badge.classList.add(isActive ? 'catalog-card__status-badge--active' : 'catalog-card__status-badge--inactive');

      titleLink.href = detailUrl;
      titleLink.textContent = item.productName || 'Sản phẩm';

      const brandName = item.brandName || '';
      const priceText = (item.price !== null && item.price !== undefined)
        ? formatVnd(item.price)
        : (item.priceVisible === false ? 'Liên hệ báo giá' : '');
      specEl.textContent = [brandName, priceText].filter(Boolean).join(' • ') || 'Tôn thép HMP';

      actionBtn.href = detailUrl;
      actionBtn.textContent = 'Xem chi tiết';

      // Gắn sự kiện Sửa / Khóa-Mở khóa / Xóa
      const editBtn = clone.querySelector('[data-action="edit"]');
      const lockBtn = clone.querySelector('[data-action="toggle-lock"]');
      const deleteBtn = clone.querySelector('[data-action="delete"]');

      const lockLabel = lockBtn.querySelector('.btn-label');
      if (lockLabel) lockLabel.textContent = isActive ? 'Khóa' : 'Mở khóa';
      lockBtn.classList.toggle('role-card-btn--lock', isActive);
      lockBtn.classList.toggle('role-card-btn--unlock', !isActive);
      lockBtn.querySelector('.icon-lock')?.classList.toggle('hidden', !isActive);
      lockBtn.querySelector('.icon-unlock')?.classList.toggle('hidden', isActive);

      editBtn.addEventListener('click', () => openEditProductModal(productId));
      lockBtn.addEventListener('click', () => handleToggleLockProduct(productId, item.productName, isActive));
      deleteBtn.addEventListener('click', () => handleDeleteProduct(productId, item.productName));

      fragment.appendChild(clone);
    });

    listEl.replaceChildren(fragment);
    renderPagination(meta, paginationEl);
  } catch (err) {
    renderStateTemplate('catalog-error-template', listEl, err.message);
  }
}

function renderStateTemplate(tplId, container, errorMsg = null) {
  const tpl = document.getElementById(tplId);
  if (!tpl || !container) return;
  const clone = tpl.content.cloneNode(true);
  if (errorMsg) {
    const errEl = clone.querySelector('.catalog-error-msg');
    if (errEl) errEl.textContent = errorMsg;
  }
  container.replaceChildren(clone);
}

function renderPagination(meta, container) {
  renderSharedPagination(container, meta, {
    currentPage,
    onPageChange: async (nextPage) => {
      currentPage = nextPage;
      await loadProducts();
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  });
}

async function handleToggleLockProduct(productId, productName, isCurrentlyActive) {
  showConfirmModal({
    title: isCurrentlyActive ? 'Khóa sản phẩm' : 'Mở khóa sản phẩm',
    message: isCurrentlyActive
      ? `Bạn có chắc muốn khóa sản phẩm "${productName}"? Khách hàng sẽ không thể đặt mua sản phẩm đã khóa.`
      : `Mở khóa lại sản phẩm "${productName}" để hiển thị cho khách hàng?`,
    confirmText: isCurrentlyActive ? 'Khóa' : 'Mở khóa',
    cancelText: 'Hủy',
    type: isCurrentlyActive ? 'danger' : 'success',
    icon: isCurrentlyActive ? 'lock' : 'unlock',
    onConfirm: async () => {
      try {
        if (isCurrentlyActive) {
          await managerProductApi.lockProduct(productId);
          toast.success('Đã khóa sản phẩm.');
        } else {
          await managerProductApi.unlockProduct(productId);
          toast.success('Đã mở khóa sản phẩm.');
        }
        await Promise.all([loadProductStats(), loadProducts()]);
      } catch (err) {
        toast.error(err.message || 'Không thể cập nhật trạng thái sản phẩm.');
      }
    }
  });
}

async function handleDeleteProduct(productId, productName) {
  showConfirmModal({
    title: 'Xóa sản phẩm',
    message: `Bạn có chắc chắn muốn xóa sản phẩm "${productName}" không?`,
    confirmText: 'Xóa',
    cancelText: 'Hủy',
    onConfirm: async () => {
      try {
        await managerProductApi.deleteProduct(productId);
        toast.success('Đã xóa sản phẩm.');
        await Promise.all([loadProductStats(), loadProducts()]);
      } catch (err) {
        toast.error(err.message || 'Không thể xóa sản phẩm.');
      }
    }
  });
}

/* ==========================================================================
   MODAL THÊM / SỬA SẢN PHẨM & DANH MỤC
   ========================================================================== */

function initProductModal() {
  const modal = document.getElementById('product-form-modal');
  const form = document.getElementById('product-form');

  document.getElementById('btn-open-add-product')?.addEventListener('click', openAddProductModal);
  document.getElementById('product-modal-close')?.addEventListener('click', () => closeModal(modal));
  document.getElementById('product-modal-cancel')?.addEventListener('click', () => closeModal(modal));
  modal?.addEventListener('click', (e) => { if (e.target === modal) closeModal(modal); });

  form?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const submitBtn = document.getElementById('product-modal-submit');
    const categoryId = document.getElementById('prod-category-id').value;
    const productName = document.getElementById('prod-name').value.trim();
    const brandId = document.getElementById('prod-brand-id').value;
    const description = document.getElementById('prod-description').value.trim();
    const fileInput = document.getElementById('prod-primary-image');

    if (!productName || !brandId) {
      toast.warning('Vui lòng nhập đầy đủ tên sản phẩm và thương hiệu.');
      return;
    }

    try {
      submitBtn.disabled = true;
      if (editingProductId) {
        await managerProductApi.updateProduct(editingProductId, {
          productName,
          brandId: Number(brandId),
          categoryId: categoryId ? Number(categoryId) : undefined,
          description
        });
        toast.success('Đã cập nhật sản phẩm.');
      } else {
        if (!categoryId) {
          toast.warning('Vui lòng chọn danh mục cho sản phẩm.');
          return;
        }
        const file = fileInput?.files?.[0];
        if (file) {
          const fd = new FormData();
          fd.append('productName', productName);
          fd.append('brandId', brandId);
          if (description) fd.append('description', description);
          fd.append('primaryImage', file);
          await managerProductApi.createProduct(categoryId, fd);
        } else {
          await managerProductApi.createProduct(categoryId, {
            productName,
            brandId: Number(brandId),
            description
          });
        }
        toast.success('Đã thêm sản phẩm mới.');
      }
      closeModal(modal);
      await Promise.all([loadProductStats(), loadProducts()]);
    } catch (err) {
      toast.error(err.message || 'Không thể lưu sản phẩm.');
    } finally {
      submitBtn.disabled = false;
    }
  });
}

function populateSelectOptions(selectEl, items, valueKey, labelKey, placeholder) {
  if (!selectEl) return;
  const fragment = document.createDocumentFragment();
  if (placeholder !== null) {
    const opt = document.createElement('option');
    opt.value = '';
    opt.textContent = placeholder;
    fragment.appendChild(opt);
  }
  items.forEach(item => {
    const opt = document.createElement('option');
    opt.value = String(item[valueKey]);
    const prefix = item.depth ? `${'— '.repeat(item.depth)}` : '';
    opt.textContent = `${prefix}${item[labelKey]}`;
    fragment.appendChild(opt);
  });
  selectEl.replaceChildren(fragment);
}

function openAddProductModal() {
  editingProductId = null;
  document.getElementById('product-modal-title').textContent = 'Thêm sản phẩm mới';
  document.getElementById('prod-name').value = '';
  document.getElementById('prod-description').value = '';
  document.getElementById('prod-primary-image').value = '';
  document.getElementById('product-image-upload-group')?.classList.remove('hidden');

  const catSelect = document.getElementById('prod-category-id');
  populateSelectOptions(catSelect, flatCategories, 'id', 'name', '-- Chọn danh mục --');
  if (selectedCategoryId) catSelect.value = String(selectedCategoryId);

  const brandSelect = document.getElementById('prod-brand-id');
  populateSelectOptions(
    brandSelect,
    brandsCache.map(b => ({ id: b.id || b.brandId, name: b.brandName || b.name })),
    'id',
    'name',
    '-- Chọn thương hiệu --'
  );

  openModal(document.getElementById('product-form-modal'));
}

async function openEditProductModal(productId) {
  editingProductId = productId;
  document.getElementById('product-modal-title').textContent = 'Cập nhật sản phẩm';
  document.getElementById('product-image-upload-group')?.classList.add('hidden');

  const catSelect = document.getElementById('prod-category-id');
  populateSelectOptions(catSelect, flatCategories, 'id', 'name', '-- Chọn danh mục --');

  const brandSelect = document.getElementById('prod-brand-id');
  populateSelectOptions(
    brandSelect,
    brandsCache.map(b => ({ id: b.id || b.brandId, name: b.brandName || b.name })),
    'id',
    'name',
    '-- Chọn thương hiệu --'
  );

  try {
    const detail = await getProductDetail(productId);
    document.getElementById('prod-name').value = detail.productName || '';
    document.getElementById('prod-description').value = detail.description || '';
    if (detail.categoryId) catSelect.value = String(detail.categoryId);
    if (detail.brandId) brandSelect.value = String(detail.brandId);
    openModal(document.getElementById('product-form-modal'));
  } catch (err) {
    toast.error(err.message || 'Không thể tải thông tin sản phẩm.');
  }
}

function initCategoryModal() {
  const modal = document.getElementById('category-form-modal');
  const form = document.getElementById('category-form');

  document.getElementById('category-modal-close')?.addEventListener('click', () => closeModal(modal));
  document.getElementById('category-modal-cancel')?.addEventListener('click', () => closeModal(modal));
  modal?.addEventListener('click', (e) => { if (e.target === modal) closeModal(modal); });

  form?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const submitBtn = document.getElementById('category-modal-submit');
    const parentId = document.getElementById('cat-parent-id').value;
    const categoryName = document.getElementById('cat-name').value.trim();

    if (!categoryName) {
      toast.warning('Vui lòng nhập tên danh mục.');
      return;
    }

    try {
      submitBtn.disabled = true;
      if (editingCategoryId) {
        await managerProductApi.updateCategory(editingCategoryId, { categoryName });
        toast.success('Đã cập nhật danh mục.');
      } else if (parentId) {
        await managerProductApi.createChildCategory(parentId, { categoryName });
        toast.success('Đã tạo danh mục con.');
      } else {
        await managerProductApi.createRootCategory({ categoryName });
        toast.success('Đã tạo danh mục gốc.');
      }
      closeModal(modal);
      await loadCategorySidebar();
    } catch (err) {
      toast.error(err.message || 'Không thể lưu danh mục.');
    } finally {
      submitBtn.disabled = false;
    }
  });
}

function openCategoryModal(catObj) {
  editingCategoryId = catObj ? (catObj.id || catObj.categoryId) : null;
  document.getElementById('category-modal-title').textContent = editingCategoryId ? 'Sửa danh mục' : 'Thêm danh mục mới';
  const parentGroup = document.getElementById('category-parent-group');
  const parentSelect = document.getElementById('cat-parent-id');

  if (editingCategoryId) {
    parentGroup?.classList.add('hidden');
    document.getElementById('cat-name').value = catObj.categoryName || catObj.name || '';
  } else {
    parentGroup?.classList.remove('hidden');
    populateSelectOptions(parentSelect, flatCategories, 'id', 'name', '-- Danh mục gốc --');
    if (selectedCategoryId) parentSelect.value = String(selectedCategoryId);
    document.getElementById('cat-name').value = '';
  }

  openModal(document.getElementById('category-form-modal'));
}

function openModal(modal) {
  if (!modal) return;
  modal.classList.add('role-modal-overlay--open');
  modal.setAttribute('aria-hidden', 'false');
}

function closeModal(modal) {
  if (!modal) return;
  modal.classList.remove('role-modal-overlay--open');
  modal.setAttribute('aria-hidden', 'true');
}
