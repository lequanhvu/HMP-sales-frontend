/**
 * role-products.js — Controller dùng chung cho Trang Quản Lý Sản Phẩm (Admin & Manager)
 * Giữ nguyên trải nghiệm danh mục Khách hàng + bổ sung Thêm / Sửa / Xóa / Khóa
 */

import { initCommonLayout } from '../components/component-loader.js';
import {
  getCategoriesTree,
  getProducts,
  getSearchSuggestions
} from '../api/product.api.js';
import { managerProductApi } from '../api/manager-product.api.js';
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
let showFeaturedOnly = false;
let currentPage = 0;
let keyword = '';
let viewMode = 'grid';
let categoriesCache = [];
let flatCategories = [];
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
  initProductNavigation();
  initCategoryModal();

  await Promise.all([
    loadCategorySidebar(),
    loadProductStats(),
    loadProducts()
  ]);

  const editIdParam = urlParams.get('editId');
  if (editIdParam) {
    window.location.href = `../product/form.html?id=${encodeURIComponent(editIdParam)}`;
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
      showFeaturedOnly = false;
      currentPage = 0;
      await loadProducts();
    }
  });

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    hideSuggestions(dropdown, input);
    keyword = input.value.trim();
    clearBtn?.classList.toggle('hidden', !keyword);
    selectedCategoryId = null;
    selectedCategoryObj = null;
    showFeaturedOnly = false;
    if (keyword) {
      clearSidebarActive();
      const infoEl = document.getElementById('role-products-context-info');
      const bannerCat = document.getElementById('banner-current-cat');
      if (infoEl) infoEl.textContent = `Kết quả tìm kiếm: "${keyword}"`;
      if (bannerCat) bannerCat.textContent = 'Kết quả tìm kiếm';
    } else {
      highlightSelectedCategory(null);
    }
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

    li.addEventListener('mousedown', async (e) => {
      e.preventDefault();
      hideSuggestions(dropdown, input);
      const chosenText = item.label || item.name || '';
      const clearBtn = document.getElementById('catalog-search-clear');

      if (item.type === 'CATEGORY' && item.id) {
        const catId = Number(item.id);
        const matched = flatCategories.find(c => Number(c.id) === catId);
        selectedCategoryId = catId;
        selectedCategoryObj = matched ? matched.raw : { id: catId, categoryName: chosenText };
        keyword = '';
        input.value = chosenText;
        clearBtn?.classList.toggle('hidden', !chosenText.trim());
        highlightSelectedCategory(catId);
        updateCategoryActionButtons();
        currentPage = 0;
        await loadProducts();
      } else {
        input.value = chosenText;
        clearBtn?.classList.toggle('hidden', !chosenText.trim());
        keyword = chosenText.trim();
        selectedCategoryId = null;
        selectedCategoryObj = null;
        showFeaturedOnly = false;
        clearSidebarActive();
        const infoEl = document.getElementById('role-products-context-info');
        const bannerCat = document.getElementById('banner-current-cat');
        if (infoEl) infoEl.textContent = keyword ? `Kết quả tìm kiếm: "${keyword}"` : 'Đang hiển thị: Tất cả sản phẩm';
        if (bannerCat) bannerCat.textContent = keyword ? 'Kết quả tìm kiếm' : 'Sản phẩm';
        updateCategoryActionButtons();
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
  const featuredBtn = document.getElementById('btn-cat-featured');
  if (!treeList) return;

  if (allBtn && !allBtn.dataset.bound) {
    allBtn.dataset.bound = 'true';
    allBtn.addEventListener('click', async () => {
      selectedCategoryId = null;
      selectedCategoryObj = null;
      showFeaturedOnly = false;
      keyword = '';
      currentPage = 0;
      highlightSelectedCategory(null);
      updateCategoryActionButtons();
      await loadProducts();
    });
  }

  if (featuredBtn && !featuredBtn.dataset.bound) {
    featuredBtn.dataset.bound = 'true';
    featuredBtn.addEventListener('click', async () => {
      selectedCategoryId = null;
      selectedCategoryObj = null;
      showFeaturedOnly = true;
      keyword = '';
      currentPage = 0;
      clearSidebarActive();
      featuredBtn.classList.add('cat-tree__parent-btn--active');
      const infoEl = document.getElementById('role-products-context-info');
      const bannerCat = document.getElementById('banner-current-cat');
      if (infoEl) infoEl.textContent = 'Đang hiển thị: Sản phẩm nổi bật';
      if (bannerCat) bannerCat.textContent = 'Sản phẩm nổi bật';
      updateCategoryActionButtons();
      await loadProducts();
    });
  }

  try {
    const tree = await getCategoriesTree();
    categoriesCache = Array.isArray(tree) ? tree : [];
    flatCategories = [];
    flattenCategories(categoriesCache, 0);

    // Xóa các node cũ trừ các mục tĩnh ("Tất cả sản phẩm", "Sản phẩm nổi bật")
    Array.from(treeList.children).forEach(child => {
      if (child.dataset.static !== 'true') child.remove();
    });

    const fragment = document.createDocumentFragment();
    categoriesCache.forEach(cat => {
      const node = buildCategoryNode(cat);
      if (node) fragment.appendChild(node);
    });
    treeList.appendChild(fragment);
    if (showFeaturedOnly && featuredBtn) {
      clearSidebarActive();
      featuredBtn.classList.add('cat-tree__parent-btn--active');
    } else {
      highlightSelectedCategory(selectedCategoryId);
    }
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
  showFeaturedOnly = false;
  keyword = '';
  currentPage = 0;
  highlightSelectedCategory(id);
  updateCategoryActionButtons();
  await loadProducts();
}

function clearSidebarActive() {
  document.querySelectorAll('.cat-tree__parent-btn, .cat-tree__child-btn').forEach(btn => {
    btn.classList.remove('cat-tree__parent-btn--active', 'cat-tree__child-btn--active');
  });
}

function openParentBranches(targetBtn) {
  let parentUl = targetBtn.closest('.cat-tree__children');
  while (parentUl) {
    parentUl.classList.add('cat-tree__children--open');
    const parentBtn = parentUl.previousElementSibling;
    if (parentBtn && parentBtn.classList.contains('cat-tree__parent-btn')) {
      parentBtn.classList.add('cat-tree__parent-btn--expanded');
    }
    parentUl = parentUl.parentElement?.closest('.cat-tree__children') || null;
  }
}

function highlightSelectedCategory(catId) {
  clearSidebarActive();
  document.querySelectorAll('.cat-tree__parent-btn, .cat-tree__child-btn').forEach(btn => {
    const btnId = btn.dataset.catId ? parseInt(btn.dataset.catId, 10) : null;
    if (btnId === catId) {
      if (btn.classList.contains('cat-tree__parent-btn')) {
        btn.classList.add('cat-tree__parent-btn--active');
        const childrenUl = btn.nextElementSibling;
        if (catId !== null && childrenUl && childrenUl.classList.contains('cat-tree__children')) {
          btn.classList.add('cat-tree__parent-btn--expanded');
          childrenUl.classList.add('cat-tree__children--open');
        }
      } else {
        btn.classList.add('cat-tree__child-btn--active');
      }
      if (catId !== null) {
        openParentBranches(btn);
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
        showFeaturedOnly = false;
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
    } else if (showFeaturedOnly) {
      const featuredList = await managerProductApi.getFeaturedProducts();
      const normalized = Array.isArray(featuredList)
        ? featuredList.map(item => ({
            ...item,
            id: item.productId,
            status: item.productStatus || 'ACTIVE'
          }))
        : [];
      const totalElements = normalized.length;
      const totalPages = Math.max(1, Math.ceil(totalElements / pageSize));
      const safePage = Math.min(currentPage, totalPages - 1);
      pageRes = {
        result: normalized.slice(safePage * pageSize, (safePage + 1) * pageSize),
        meta: {
          page: safePage,
          size: pageSize,
          totalElements,
          totalPages
        }
      };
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

      const brandName = typeof item.brandName === 'string' ? item.brandName.trim() : '';
      const priceText = (item.price !== null && item.price !== undefined)
        ? formatVnd(item.price)
        : (item.priceVisible === false ? 'Liên hệ báo giá' : '');
      const specText = [brandName, priceText].filter(Boolean).join(' • ');
      if (specText) {
        specEl.textContent = specText;
        specEl.classList.remove('hidden');
      } else {
        specEl.textContent = '';
        specEl.classList.add('hidden');
      }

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

      editBtn.addEventListener('click', () => {
        window.location.href = `../product/form.html?id=${encodeURIComponent(productId)}`;
      });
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
   ĐIỀU HƯỚNG THÊM / SỬA SẢN PHẨM & MODAL DANH MỤC
   ========================================================================== */

function initProductNavigation() {
  document.getElementById('btn-open-add-product')?.addEventListener('click', () => {
    const query = selectedCategoryId ? `?categoryId=${encodeURIComponent(selectedCategoryId)}` : '';
    window.location.href = `../product/form.html${query}`;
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
