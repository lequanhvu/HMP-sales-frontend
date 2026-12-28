/**
 * role-product-form.js — Controller dùng chung cho Trang Thêm / Cập nhật Sản phẩm (Admin & Manager)
 */

import { initCommonLayout } from '../components/component-loader.js';
import { requireStaffAuth } from '../auth/auth.guard.js';
import { getCategoriesTree, getActiveColors } from '../api/product.api.js';
import { managerProductApi } from '../api/manager-product.api.js';
import { client } from '../api/client.js';
import { toast } from '../components/toast.js';
import { showConfirmModal } from '../components/confirm-modal.js';
import { renderPagination } from '../components/pagination.js';
import { uploadImagesDirectToR2, uploadSingleImageDirectToR2 } from '../utils/image-uploader.js';

const MAX_SECONDARY_IMAGES = 10;
const VARIANTS_PER_PAGE = 2;
const DRAFT_DB_NAME = 'hmp_product_form_drafts_db';
const DRAFT_STORE_NAME = 'image_drafts';

let roleSlug = 'manager';
let backUrl = '../manager/products.html';
let editingProductId = null;
let productTypesCache = [];
let brandsCache = [];
let unitsCache = [];
let colorsCache = [];
let flatCategories = [];
let currentFeaturedRecord = null;
let currentVariantPage = 0;
let isRestoringDraft = false;
let draftSaveTimer = null;
let pendingDeletedVariantIds = [];

// Combobox controllers
let categoryCombobox = null;
let productTypeCombobox = null;
let modalUnitCombobox = null;
let activePriceTargetCard = null;
let descriptionEditor = null;

// Trạng thái ảnh cho Create mode (file chọn cục bộ)
let pendingPrimaryFile = null;
let pendingSecondaryFiles = [];

// Trạng thái ảnh cho Edit mode (từ Backend)
let existingImages = [];

document.addEventListener('DOMContentLoaded', async () => {
  const user = await requireStaffAuth();
  if (!user) return;

  roleSlug = user.role?.toUpperCase() === 'ADMIN' ? 'admin' : 'manager';
  configureRoleNavigation();

  await initCommonLayout();
  initDescriptionEditor();
  await initPage();
});

function initDescriptionEditor() {
  const editorEl = document.getElementById('pf-description-editor');
  const fallbackTextarea = document.getElementById('pf-description');
  if (!editorEl) return;

  if (typeof window.Quill !== 'function') {
    editorEl.classList.add('hidden');
    fallbackTextarea?.classList.remove('hidden');
    return;
  }

  descriptionEditor = new window.Quill(editorEl, {
    theme: 'snow',
    placeholder: 'Nhập mô tả chi tiết về quy cách, ưu điểm, tiêu chuẩn kỹ thuật của sản phẩm...',
    modules: {
      toolbar: [
        [{ size: ['small', false, 'large', 'huge'] }],
        [{ header: [2, 3, false] }],
        ['bold', 'italic', 'underline', 'strike'],
        [{ list: 'ordered' }, { list: 'bullet' }],
        [{ align: [] }],
        ['clean']
      ]
    }
  });

  descriptionEditor.on('text-change', () => {
    if (fallbackTextarea) {
      fallbackTextarea.value = getDescriptionHtml();
    }
    if (!isRestoringDraft && !editingProductId) {
      scheduleDraftSave();
    }
  });
}

function getDescriptionHtml() {
  if (!descriptionEditor) {
    return document.getElementById('pf-description')?.value.trim() || '';
  }
  const plainText = descriptionEditor.getText().trim();
  if (!plainText) {
    return '';
  }
  if (typeof descriptionEditor.getSemanticHTML === 'function') {
    return descriptionEditor.getSemanticHTML();
  }
  return descriptionEditor.root.innerHTML;
}

function setDescriptionHtml(value) {
  const raw = typeof value === 'string' ? value : '';
  const fallbackTextarea = document.getElementById('pf-description');
  if (fallbackTextarea) {
    fallbackTextarea.value = raw;
  }
  if (!descriptionEditor) return;

  if (!raw.trim()) {
    descriptionEditor.setText('');
    return;
  }
  if (/<[a-z][\s\S]*>/i.test(raw)) {
    descriptionEditor.clipboard.dangerouslyPasteHTML(raw);
  } else {
    descriptionEditor.setText(raw);
  }
}

function normalizeText(str) {
  return String(str || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase()
    .trim();
}

function configureRoleNavigation() {
  const headerEl = document.getElementById('site-header');
  if (headerEl) {
    headerEl.setAttribute('data-role', roleSlug);
  }

  const params = new URLSearchParams(window.location.search);
  const returnTo = params.get('returnTo');
  const idParam = params.get('id');

  const dashboardUrl = `../${roleSlug}/dashboard.html`;
  const productsUrl = `../${roleSlug}/products.html`;
  const isFromDetail = returnTo === 'detail' && Boolean(idParam);
  backUrl = isFromDetail
    ? `../${roleSlug}/product-detail.html?id=${encodeURIComponent(idParam)}`
    : productsUrl;

  const bcDashboard = document.getElementById('bc-dashboard-link');
  if (bcDashboard) {
    bcDashboard.href = dashboardUrl;
    bcDashboard.textContent = roleSlug === 'admin' ? 'Quản trị' : 'Quản lý';
  }

  const bcProducts = document.getElementById('bc-products-link');
  if (bcProducts) bcProducts.href = productsUrl;

  const bcDetailSep = document.getElementById('bc-detail-sep');
  const bcDetailLink = document.getElementById('bc-detail-link');
  if (bcDetailSep && bcDetailLink) {
    bcDetailSep.classList.toggle('hidden', !isFromDetail);
    bcDetailLink.classList.toggle('hidden', !isFromDetail);
    if (isFromDetail) bcDetailLink.href = backUrl;
  }

  const backBtn = document.getElementById('btn-back-products');
  if (backBtn) backBtn.href = backUrl;

  const cancelBtn = document.getElementById('btn-cancel-create');
  if (cancelBtn) cancelBtn.href = backUrl;
}

async function initPage() {
  const params = new URLSearchParams(window.location.search);
  const idParam = params.get('id');
  const categoryIdParam = params.get('categoryId');

  editingProductId = idParam ? parseInt(idParam, 10) : null;
  if (Number.isNaN(editingProductId)) editingProductId = null;

  bindStaticEvents();
  initPriceModal();
  setLoading(true);

  try {
    await loadMasterData();

    if (editingProductId) {
      await setupEditMode(editingProductId);
    } else {
      await setupCreateMode(categoryIdParam);
    }
  } catch (err) {
    toast.error(err.message || 'Không thể khởi tạo dữ liệu trang sản phẩm.');
  } finally {
    setLoading(false);
  }
}

function setLoading(isLoading) {
  document.getElementById('p-form-loading')?.classList.toggle('hidden', !isLoading);
  document.getElementById('product-main-form')?.classList.toggle('hidden', isLoading);
}

/* ==================== SEARCHABLE COMBOBOX ==================== */

function createSearchableCombobox({
  containerId,
  hiddenInputId,
  searchInputId,
  listId,
  items = [],
  onChange = null
}) {
  const container = document.getElementById(containerId);
  const hiddenInput = document.getElementById(hiddenInputId);
  const searchInput = document.getElementById(searchInputId);
  const listEl = document.getElementById(listId);
  const toggleBtn = container?.querySelector('.p-form-combobox__toggle');

  let allItems = items;

  function renderList(keyword = '') {
    if (!listEl) return;
    const normQuery = normalizeText(keyword);
    const filtered = normQuery
      ? allItems.filter(it => normalizeText(it.label).includes(normQuery))
      : allItems;

    listEl.replaceChildren();
    if (filtered.length === 0) {
      const emptyLi = document.createElement('li');
      emptyLi.className = 'p-form-combobox__empty';
      emptyLi.textContent = 'Không tìm thấy kết quả phù hợp';
      listEl.appendChild(emptyLi);
      return;
    }

    const currentVal = hiddenInput?.value || '';
    const fragment = document.createDocumentFragment();
    filtered.forEach(item => {
      const li = document.createElement('li');
      li.className = 'p-form-combobox__item';
      if (String(item.id) === String(currentVal)) {
        li.classList.add('p-form-combobox__item--active');
      }
      li.setAttribute('role', 'option');
      li.textContent = item.label;
      li.addEventListener('mousedown', (e) => {
        e.preventDefault();
        selectItem(item);
      });
      fragment.appendChild(li);
    });
    listEl.appendChild(fragment);
  }

  function selectItem(item) {
    if (hiddenInput) hiddenInput.value = item ? String(item.id) : '';
    if (searchInput) searchInput.value = item ? item.label : '';
    closeList();
    if (typeof onChange === 'function') onChange(item || null);
  }

  function openList(showAll = false) {
    if (!listEl) return;
    renderList(showAll ? '' : (searchInput?.value || ''));
    listEl.classList.remove('hidden');
  }

  function closeList() {
    listEl?.classList.add('hidden');
  }

  searchInput?.addEventListener('focus', () => openList(true));
  searchInput?.addEventListener('input', () => {
    if (hiddenInput) hiddenInput.value = '';
    openList(false);
    if (typeof onChange === 'function') onChange(null);
  });

  toggleBtn?.addEventListener('click', (e) => {
    e.stopPropagation();
    if (listEl?.classList.contains('hidden')) {
      openList(true);
      searchInput?.focus();
    } else {
      closeList();
    }
  });

  document.addEventListener('click', (e) => {
    if (container && !container.contains(e.target)) {
      closeList();
    }
  });

  return {
    setItems(newItems) {
      allItems = Array.isArray(newItems) ? newItems : [];
    },
    setValue(id) {
      const found = allItems.find(it => String(it.id) === String(id)) || null;
      selectItem(found);
    },
    clear() {
      selectItem(null);
    },
    getValue() {
      return hiddenInput?.value ? parseInt(hiddenInput.value, 10) : null;
    }
  };
}

/* ==================== MASTER DATA ==================== */

async function loadMasterData() {
  const [treeRes, typesRes, brandsRes, unitsRes, colorsRes] = await Promise.all([
    getCategoriesTree(),
    managerProductApi.getProductTypes(),
    client.get('/brands'),
    client.get('/units'),
    getActiveColors()
  ]);

  flatCategories = flattenCategoryTree(Array.isArray(treeRes) ? treeRes : []);
  productTypesCache = Array.isArray(typesRes) ? typesRes : [];
  brandsCache = Array.isArray(brandsRes) ? brandsRes : [];
  unitsCache = Array.isArray(unitsRes) ? unitsRes : [];
  colorsCache = Array.isArray(colorsRes) ? colorsRes : [];

  categoryCombobox = createSearchableCombobox({
    containerId: 'pf-category-combobox',
    hiddenInputId: 'pf-category-id',
    searchInputId: 'pf-category-search',
    listId: 'pf-category-list',
    items: flatCategories.map(c => ({ id: c.id, label: c.displayName })),
    onChange: () => scheduleDraftSave()
  });

  productTypeCombobox = createSearchableCombobox({
    containerId: 'pf-product-type-combobox',
    hiddenInputId: 'pf-product-type-id',
    searchInputId: 'pf-product-type-search',
    listId: 'pf-product-type-list',
    items: productTypesCache.map(t => ({ id: t.id, label: t.name })),
    onChange: (item) => {
      updateProductTypeNote(item ? item.id : null);
      scheduleDraftSave();
    }
  });

  modalUnitCombobox = createSearchableCombobox({
    containerId: 'pm-unit-combobox',
    hiddenInputId: 'pm-unit-id',
    searchInputId: 'pm-unit-search',
    listId: 'pm-unit-list',
    items: unitsCache.map(u => ({ id: u.id || u.unitId, label: u.unitName || u.name }))
  });

  populateSelect(
    document.getElementById('pf-brand-id'),
    brandsCache.map(b => ({ id: b.id || b.brandId, label: b.brandName || b.name })),
    '-- Chọn thương hiệu (không bắt buộc) --'
  );
}

function flattenCategoryTree(nodes, depth = 0) {
  const result = [];
  nodes.forEach(node => {
    const id = node.id || node.categoryId;
    const name = node.categoryName || node.name || '';
    const prefix = depth > 0 ? `${'— '.repeat(depth)}` : '';
    result.push({ id, name, displayName: `${prefix}${name}` });
    if (Array.isArray(node.children) && node.children.length > 0) {
      result.push(...flattenCategoryTree(node.children, depth + 1));
    }
  });
  return result;
}

function populateSelect(selectEl, items, placeholder) {
  if (!selectEl) return;
  const fragment = document.createDocumentFragment();
  const defOpt = document.createElement('option');
  defOpt.value = '';
  defOpt.textContent = placeholder;
  fragment.appendChild(defOpt);

  items.forEach(item => {
    const opt = document.createElement('option');
    opt.value = String(item.id);
    opt.textContent = item.label;
    fragment.appendChild(opt);
  });
  selectEl.replaceChildren(fragment);
}

async function setupCreateMode(categoryIdParam) {
  document.title = 'Thêm Sản Phẩm Mới — Tôn Việt HMP';
  document.getElementById('bc-current-title').textContent = 'Thêm sản phẩm mới';
  document.getElementById('p-form-title').textContent = 'Thêm sản phẩm mới';
  document.getElementById('p-form-subtitle').textContent =
    'Điền đầy đủ thông tin cơ bản, loại sản phẩm, hình ảnh và ít nhất 1 biến thể';

  document.getElementById('pf-edit-basic-actions')?.classList.add('hidden');
  document.getElementById('pf-edit-variants-actions')?.classList.add('hidden');
  document.getElementById('pf-create-footer')?.classList.remove('hidden');

  isRestoringDraft = true;
  try {
    if (categoryIdParam && categoryCombobox) {
      categoryCombobox.setValue(categoryIdParam);
    }

    const restored = await restoreCreateDraft(categoryIdParam);
    if (!restored) {
      renderImagePreviews();
      currentVariantPage = 0;
      addVariantCard(null);
      applyVariantPagination();
    }
  } finally {
    isRestoringDraft = false;
  }
}

async function setupEditMode(productId) {
  document.title = 'Cập Nhật Sản Phẩm — Tôn Việt HMP';
  document.getElementById('bc-current-title').textContent = 'Cập nhật sản phẩm';
  document.getElementById('p-form-title').textContent = 'Cập nhật sản phẩm';
  document.getElementById('p-form-subtitle').textContent =
    'Chỉnh sửa thông tin cơ bản, hình ảnh Cloudflare R2 và quản lý từng biến thể';

  document.getElementById('pf-edit-basic-actions')?.classList.remove('hidden');
  document.getElementById('pf-edit-variants-actions')?.classList.remove('hidden');
  document.getElementById('pf-create-footer')?.classList.add('hidden');
  pendingDeletedVariantIds = [];

  const [detail, featuredList] = await Promise.all([
    managerProductApi.getProductDetail(productId),
    managerProductApi.getFeaturedProducts().catch(() => [])
  ]);

  isRestoringDraft = true;
  try {
    if (detail.categoryId && categoryCombobox) {
      categoryCombobox.setValue(detail.categoryId);
    }
    document.getElementById('pf-product-name').value = detail.productName || '';
    setDescriptionHtml(detail.description || '');
    document.getElementById('pf-brand-id').value = detail.brandId ? String(detail.brandId) : '';

    if (detail.productType && detail.productType.id && productTypeCombobox) {
      productTypeCombobox.setValue(detail.productType.id);
      updateProductTypeNote(detail.productType.id);
    }

    const featuredArr = Array.isArray(featuredList) ? featuredList : [];
    currentFeaturedRecord = featuredArr.find(f => (f.productId || f.product?.id) === productId) || null;
    const featuredCheckbox = document.getElementById('pf-is-featured');
    if (currentFeaturedRecord) {
      featuredCheckbox.checked = currentFeaturedRecord.status === 'ACTIVE';
    } else {
      featuredCheckbox.checked = false;
    }

    existingImages = Array.isArray(detail.images) ? detail.images : [];
    renderImagePreviews();

    const variantsContainer = document.getElementById('pf-variants-list');
    variantsContainer.replaceChildren();
    const variants = Array.isArray(detail.variants) ? detail.variants : [];
    if (variants.length === 0) {
      addVariantCard(null);
    } else {
      variants.forEach(v => addVariantCard(v));
    }

    restoreEditDraft();

    const allCards = document.querySelectorAll('#pf-variants-list .p-form-variant-card');
    const totalPages = Math.max(1, Math.ceil(allCards.length / VARIANTS_PER_PAGE));
    if (currentVariantPage >= totalPages) currentVariantPage = totalPages - 1;
    refreshVariantIndices();
    applyVariantPagination();
  } finally {
    isRestoringDraft = false;
  }
}

function bindStaticEvents() {
  document.getElementById('pf-primary-image-input')?.addEventListener('change', handlePrimaryImageSelect);
  document.getElementById('pf-secondary-images-input')?.addEventListener('change', handleSecondaryImagesSelect);

  document.getElementById('btn-add-variant')?.addEventListener('click', () => {
    addVariantCard(null);
    const allCards = document.querySelectorAll('#pf-variants-list .p-form-variant-card');
    currentVariantPage = Math.max(0, Math.floor((allCards.length - 1) / VARIANTS_PER_PAGE));
    refreshVariantIndices();
    applyVariantPagination();
    scheduleDraftSave();
  });

  document.getElementById('btn-save-basic-info')?.addEventListener('click', handleSaveBasicInfo);
  document.getElementById('btn-save-all-variants')?.addEventListener('click', handleSaveAllVariants);
  document.getElementById('product-main-form')?.addEventListener('submit', handleCreateProductSubmit);

  const mainForm = document.getElementById('product-main-form');
  mainForm?.addEventListener('input', (e) => {
    if (!e.target.classList?.contains('v-color-search')) scheduleDraftSave();
  });
  mainForm?.addEventListener('change', (e) => {
    if (!e.target.classList?.contains('v-color-search') && e.target.type !== 'file') {
      scheduleDraftSave();
    }
  });

  document.getElementById('btn-cancel-create')?.addEventListener('click', () => {
    clearAllDrafts();
  });

  document.getElementById('btn-clear-draft')?.addEventListener('click', () => {
    showConfirmModal({
      title: 'Xóa bản nháp',
      message: 'Bạn có chắc chắn muốn xóa toàn bộ dữ liệu nháp chưa lưu và tải lại form không?',
      confirmText: 'Xóa nháp',
      cancelText: 'Hủy',
      onConfirm: async () => {
        await clearAllDrafts();
        window.location.reload();
      }
    });
  });
}

function updateProductTypeNote(typeId) {
  const noteEl = document.getElementById('pf-product-type-note');
  if (!noteEl) return;
  const found = typeId ? productTypesCache.find(t => String(t.id) === String(typeId)) : null;
  if (found && found.note) {
    noteEl.textContent = `Hướng dẫn quy cách: ${found.note}`;
    noteEl.classList.remove('hidden');
  } else {
    noteEl.textContent = '';
    noteEl.classList.add('hidden');
  }
}

/* ==================== QUẢN LÝ HÌNH ẢNH ==================== */

async function handlePrimaryImageSelect(e) {
  const file = e.target.files?.[0];
  e.target.value = '';
  if (!file) return;

  if (!editingProductId) {
    pendingPrimaryFile = file;
    renderImagePreviews();
    saveImageDraftToIDB(pendingPrimaryFile, pendingSecondaryFiles);
    updateClearDraftBtnVisibility(true);
    return;
  }

  try {
    toast.info('Đang nén và tải ảnh đại diện lên...');
    const imageUrl = await uploadSingleImageDirectToR2(file, 'products');
    const oldPrimary = existingImages.find(img => img.isPrimary);
    if (oldPrimary) {
      await managerProductApi.deleteProductImage(editingProductId, oldPrimary.id);
    }
    const saved = await managerProductApi.uploadProductImage(editingProductId, {
      imageUrl,
      isPrimary: true,
      displayOrder: 0
    });
    existingImages = existingImages.filter(img => !img.isPrimary);
    if (saved) existingImages.unshift(saved);
    renderImagePreviews();
    toast.success('Đã cập nhật ảnh đại diện.');
  } catch (err) {
    toast.error(err.message || 'Không thể tải ảnh đại diện.');
  }
}

async function handleSecondaryImagesSelect(e) {
  const files = Array.from(e.target.files || []);
  e.target.value = '';
  if (files.length === 0) return;

  if (!editingProductId) {
    if (pendingSecondaryFiles.length + files.length > MAX_SECONDARY_IMAGES) {
      toast.warning(`Tối đa chỉ được chọn ${MAX_SECONDARY_IMAGES} ảnh phụ.`);
      return;
    }
    pendingSecondaryFiles.push(...files);
    renderImagePreviews();
    saveImageDraftToIDB(pendingPrimaryFile, pendingSecondaryFiles);
    updateClearDraftBtnVisibility(true);
    return;
  }

  const currentSecCount = existingImages.filter(img => !img.isPrimary).length;
  if (currentSecCount + files.length > MAX_SECONDARY_IMAGES) {
    toast.warning(`Tổng số ảnh phụ không được vượt quá ${MAX_SECONDARY_IMAGES} ảnh.`);
    return;
  }

  try {
    toast.info(`Đang nén và tải lên ${files.length} ảnh phụ...`);
    const uploaded = await uploadImagesDirectToR2(files, 'products');
    const payload = uploaded.map((item, idx) => ({
      imageUrl: item.fileUrl,
      isPrimary: false,
      displayOrder: currentSecCount + 1 + idx
    }));
    const savedList = await managerProductApi.uploadProductImagesBatch(editingProductId, payload);
    if (Array.isArray(savedList)) {
      existingImages.push(...savedList);
    }
    renderImagePreviews();
    toast.success('Đã tải lên ảnh phụ.');
  } catch (err) {
    toast.error(err.message || 'Không thể tải lên ảnh phụ.');
  }
}

async function reloadImagesInEditMode() {
  const detail = await managerProductApi.getProductDetail(editingProductId);
  existingImages = Array.isArray(detail.images) ? detail.images : [];
  renderImagePreviews();
}

function renderImagePreviews() {
  const primaryContainer = document.getElementById('pf-primary-image-preview');
  const secondaryContainer = document.getElementById('pf-secondary-images-grid');
  const thumbTpl = document.getElementById('pf-image-thumb-template');
  if (!primaryContainer || !secondaryContainer || !thumbTpl) return;

  primaryContainer.replaceChildren();
  secondaryContainer.replaceChildren();

  if (!editingProductId) {
    if (pendingPrimaryFile) {
      const url = URL.createObjectURL(pendingPrimaryFile);
      primaryContainer.appendChild(createThumbNode(thumbTpl, url, () => {
        pendingPrimaryFile = null;
        renderImagePreviews();
        saveImageDraftToIDB(pendingPrimaryFile, pendingSecondaryFiles);
      }));
    } else {
      primaryContainer.appendChild(createEmptyHint('Chưa có ảnh đại diện'));
    }

    if (pendingSecondaryFiles.length > 0) {
      pendingSecondaryFiles.forEach((file, idx) => {
        const url = URL.createObjectURL(file);
        secondaryContainer.appendChild(createThumbNode(thumbTpl, url, () => {
          pendingSecondaryFiles.splice(idx, 1);
          renderImagePreviews();
          saveImageDraftToIDB(pendingPrimaryFile, pendingSecondaryFiles);
        }));
      });
    } else {
      secondaryContainer.appendChild(createEmptyHint('Chưa có ảnh phụ'));
    }
    return;
  }

  const primaryImg = existingImages.find(img => img.isPrimary);
  if (primaryImg) {
    primaryContainer.appendChild(createThumbNode(thumbTpl, primaryImg.imageUrl, () => confirmDeleteImage(primaryImg.id)));
  } else {
    primaryContainer.appendChild(createEmptyHint('Chưa có ảnh đại diện'));
  }

  const secImgs = existingImages.filter(img => !img.isPrimary);
  if (secImgs.length > 0) {
    secImgs.forEach(img => {
      secondaryContainer.appendChild(createThumbNode(thumbTpl, img.imageUrl, () => confirmDeleteImage(img.id)));
    });
  } else {
    secondaryContainer.appendChild(createEmptyHint('Chưa có ảnh phụ'));
  }
}

function createThumbNode(tpl, src, onRemove) {
  const node = tpl.content.cloneNode(true);
  const img = node.querySelector('.p-form-thumb__img');
  const btn = node.querySelector('.p-form-thumb__remove');
  img.src = src;
  btn.addEventListener('click', onRemove);
  return node;
}

function createEmptyHint(text) {
  const p = document.createElement('p');
  p.className = 'p-form-empty-hint';
  p.textContent = text;
  return p;
}

function confirmDeleteImage(imageId) {
  showConfirmModal({
    title: 'Xóa ảnh sản phẩm',
    message: 'Bạn có chắc chắn muốn xóa ảnh này khỏi sản phẩm không?',
    confirmText: 'Xóa ảnh',
    cancelText: 'Hủy',
    onConfirm: async () => {
      try {
        await managerProductApi.deleteProductImage(editingProductId, imageId);
        toast.success('Đã xóa ảnh.');
        await reloadImagesInEditMode();
      } catch (err) {
        toast.error(err.message || 'Không thể xóa ảnh.');
      }
    }
  });
}

/* ==================== MODAL THÊM ĐƠN GIÁ ==================== */

/**
 * Định dạng số nguyên thành chuỗi phân tách hàng nghìn bằng dấu chấm (VD: 165000 -> "165.000").
 *
 * @param {number|string|null|undefined} value giá trị cần định dạng
 * @returns {string} chuỗi đã định dạng hoặc chuỗi rỗng nếu không có chữ số
 */
function formatPriceInputDisplay(value) {
  if (value === null || value === undefined || value === '') return '';
  const digits = typeof value === 'number'
    ? (Number.isFinite(value) && value >= 0 ? String(Math.trunc(value)) : '')
    : String(value).replace(/\D/g, '');
  if (!digits) return '';
  const normalized = digits.replace(/^0+(?=\d)/, '');
  return normalized.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
}

/**
 * Chuyển đổi chuỗi đơn giá đã định dạng dấu chấm thành số nguyên sạch.
 *
 * @param {string} formattedValue giá trị trong ô nhập
 * @returns {number|null} số nguyên không âm hoặc null nếu rỗng
 */
function parsePriceInputValue(formattedValue) {
  const digits = String(formattedValue ?? '').replace(/\D/g, '');
  if (!digits) return null;
  const num = parseInt(digits, 10);
  return Number.isNaN(num) ? null : num;
}

/**
 * Gắn sự kiện tự động định dạng dấu chấm hàng nghìn ngay khi người dùng nhập giá.
 *
 * @param {HTMLInputElement|null} input phần tử input đơn giá
 */
function bindPriceInputFormatter(input) {
  if (!input || input.dataset.priceFormatterBound === 'true') return;
  input.dataset.priceFormatterBound = 'true';

  input.addEventListener('input', () => {
    const raw = input.value;
    const selectionStart = input.selectionStart ?? raw.length;
    const digitsBeforeCursor = raw.slice(0, selectionStart).replace(/\D/g, '').length;

    const formatted = formatPriceInputDisplay(raw);
    if (input.value !== formatted) {
      input.value = formatted;
    }

    if (typeof input.setSelectionRange === 'function') {
      let nextPos = 0;
      let counted = 0;
      while (nextPos < formatted.length && counted < digitsBeforeCursor) {
        if (/\d/.test(formatted[nextPos])) {
          counted++;
        }
        nextPos++;
      }
      input.setSelectionRange(nextPos, nextPos);
    }
  });
}

function initPriceModal() {
  const modal = document.getElementById('price-add-modal');
  const modalPriceInput = document.getElementById('pm-price-input');
  bindPriceInputFormatter(modalPriceInput);
  const closeModalFn = () => {
    modal?.classList.remove('p-form-modal-overlay--open');
    modal?.setAttribute('aria-hidden', 'true');
    activePriceTargetCard = null;
  };

  document.getElementById('pm-close-btn')?.addEventListener('click', closeModalFn);
  document.getElementById('pm-cancel-btn')?.addEventListener('click', closeModalFn);
  modal?.addEventListener('click', (e) => {
    if (e.target === modal) closeModalFn();
  });

  document.getElementById('pm-confirm-btn')?.addEventListener('click', () => {
    if (!activePriceTargetCard) return;
    const unitId = modalUnitCombobox?.getValue();
    const parsedPrice = parsePriceInputValue(modalPriceInput?.value);

    if (!unitId) {
      toast.warning('Vui lòng chọn đơn vị tính.');
      document.getElementById('pm-unit-search')?.focus();
      return;
    }
    if (parsedPrice === null || parsedPrice < 0) {
      toast.warning('Vui lòng nhập đơn giá hợp lệ (>= 0).');
      modalPriceInput?.focus();
      return;
    }

    const unitObj = unitsCache.find(u => String(u.id || u.unitId) === String(unitId));
    const unitName = unitObj ? (unitObj.unitName || unitObj.name) : `Đơn vị #${unitId}`;
    upsertPriceRow(activePriceTargetCard.querySelector('.v-prices-container'), unitId, unitName, parsedPrice);
    closeModalFn();
  });
}

function openPriceModalForCard(card) {
  activePriceTargetCard = card;
  modalUnitCombobox?.clear();
  const priceInput = document.getElementById('pm-price-input');
  if (priceInput) priceInput.value = '';

  const modal = document.getElementById('price-add-modal');
  modal?.classList.add('p-form-modal-overlay--open');
  modal?.setAttribute('aria-hidden', 'false');
  document.getElementById('pm-unit-search')?.focus();
}

/* ==================== QUẢN LÝ BIẾN THỂ & PHÂN TRANG ==================== */

function addVariantCard(variantData) {
  const list = document.getElementById('pf-variants-list');
  const tpl = document.getElementById('pf-variant-card-template');
  if (!list || !tpl) return;

  const fragment = tpl.content.cloneNode(true);
  const card = fragment.querySelector('.p-form-variant-card');
  const variantId = variantData?.id || null;
  if (variantId) {
    card.dataset.variantId = String(variantId);
  }

  const nameInput = card.querySelector('.v-input-name');
  const typeInput = card.querySelector('.v-input-type');
  const thicknessInput = card.querySelector('.v-input-thickness');
  const widthInput = card.querySelector('.v-input-width');

  if (variantData) {
    nameInput.value = variantData.variantName || '';
    typeInput.value = variantData.typeValue || '';
    thicknessInput.value = variantData.thickness ?? '';
    widthInput.value = variantData.width ?? '';
  }

  const colorsContainer = card.querySelector('.v-colors-container');
  renderVariantColors(colorsContainer, variantData?.colors || [], variantData?.colorIds || []);

  const colorSearchInput = card.querySelector('.v-color-search');
  colorSearchInput?.addEventListener('input', () => {
    const query = normalizeText(colorSearchInput.value);
    colorsContainer.querySelectorAll('.p-form-color-chip').forEach(chip => {
      const nameText = chip.querySelector('.p-form-color-chip__name')?.textContent || '';
      chip.classList.toggle('hidden', Boolean(query) && !normalizeText(nameText).includes(query));
    });
  });

  const pricesContainer = card.querySelector('.v-prices-container');
  renderInitialVariantPrices(pricesContainer, variantData?.prices || {});
  card.querySelector('.v-btn-add-price')?.addEventListener('click', () => openPriceModalForCard(card));

  const statusBadge = card.querySelector('.p-form-variant-card__status');
  const lockBtn = card.querySelector('.v-btn-lock');
  const saveBtn = card.querySelector('.v-btn-save');
  const removeBtn = card.querySelector('.v-btn-remove');

  if (editingProductId && variantId) {
    const isLocked = variantData?.status === 'LOCKED';
    statusBadge.classList.remove('hidden');
    statusBadge.textContent = isLocked ? 'Đang khóa' : 'Đang hoạt động';
    statusBadge.classList.add(isLocked ? 'p-form-variant-card__status--locked' : 'p-form-variant-card__status--active');

    lockBtn.classList.remove('hidden');
    lockBtn.textContent = isLocked ? 'Mở khóa' : 'Khóa';
    lockBtn.addEventListener('click', () => handleToggleVariantLock(card, isLocked));
  }

  removeBtn.addEventListener('click', () => handleRemoveVariantCard(card));
  list.appendChild(fragment);
}

function renderVariantColors(container, selectedColorNames = [], selectedColorIds = []) {
  const tpl = document.getElementById('pf-color-checkbox-template');
  if (!container || !tpl) return;
  container.replaceChildren();

  if (colorsCache.length === 0) {
    container.appendChild(createEmptyHint('Chưa có màu sắc nào'));
    return;
  }

  const normalizedNames = new Set((selectedColorNames || []).map(n => normalizeText(n)));
  const idSet = new Set((selectedColorIds || []).map(id => String(id)));
  colorsCache.forEach(c => {
    const colorId = c.id || c.colorId;
    const colorName = c.colorName || c.name || '';
    const node = tpl.content.cloneNode(true);
    const input = node.querySelector('.p-form-color-chip__input');
    const img = node.querySelector('.p-form-color-chip__img');
    const nameSpan = node.querySelector('.p-form-color-chip__name');

    input.value = String(colorId);
    input.checked = idSet.has(String(colorId)) || normalizedNames.has(normalizeText(colorName));
    nameSpan.textContent = colorName;
    if (c.imageUrl) {
      img.src = c.imageUrl;
      img.alt = colorName;
      img.classList.remove('hidden');
    }
    container.appendChild(node);
  });
}

function renderInitialVariantPrices(container, existingPrices) {
  if (!container) return;
  container.replaceChildren();

  if (Array.isArray(existingPrices)) {
    existingPrices.forEach(p => {
      if (!p || p.price === null || p.price === undefined) return;
      const matchedUnit = unitsCache.find(
        u => String(u.id || u.unitId) === String(p.unitId) ||
             normalizeText(u.unitName || u.name) === normalizeText(p.unitName)
      );
      const uId = p.unitId || matchedUnit?.id || matchedUnit?.unitId;
      const uName = p.unitName || matchedUnit?.unitName || matchedUnit?.name || `Đơn vị #${uId}`;
      if (uId) {
        upsertPriceRow(container, uId, uName, p.price);
      }
    });
  } else if (existingPrices && typeof existingPrices === 'object') {
    Object.entries(existingPrices).forEach(([unitKey, amount]) => {
      if (amount === null || amount === undefined) return;
      const matchedUnit = unitsCache.find(
        u => String(u.id || u.unitId) === String(unitKey) ||
             normalizeText(u.unitName || u.name) === normalizeText(unitKey)
      );
      if (matchedUnit) {
        upsertPriceRow(container, matchedUnit.id || matchedUnit.unitId, matchedUnit.unitName || matchedUnit.name, amount);
      }
    });
  }

  if (container.querySelectorAll('.p-form-price-row').length === 0) {
    container.appendChild(createEmptyHint('Chưa có đơn giá nào — bấm "+ Thêm đơn giá"'));
  }
}

function upsertPriceRow(container, unitId, unitName, priceValue) {
  const tpl = document.getElementById('pf-price-row-template');
  if (!container || !tpl) return;

  container.querySelector('.p-form-empty-hint')?.remove();

  const existingInput = container.querySelector(`.p-form-price-row__input[data-unit-id="${unitId}"]`);
  if (existingInput) {
    existingInput.value = formatPriceInputDisplay(priceValue);
    scheduleDraftSave();
    return;
  }

  const node = tpl.content.cloneNode(true);
  const row = node.querySelector('.p-form-price-row');
  const label = node.querySelector('.p-form-price-row__unit');
  const input = node.querySelector('.p-form-price-row__input');
  const removeBtn = node.querySelector('.p-form-price-row__remove');

  label.textContent = unitName;
  input.dataset.unitId = String(unitId);
  input.value = formatPriceInputDisplay(priceValue);
  bindPriceInputFormatter(input);

  removeBtn.addEventListener('click', () => {
    row.remove();
    if (container.querySelectorAll('.p-form-price-row').length === 0) {
      container.appendChild(createEmptyHint('Chưa có đơn giá nào — bấm "+ Thêm đơn giá"'));
    }
    scheduleDraftSave();
  });

  container.appendChild(node);
  scheduleDraftSave();
}

function refreshVariantIndices() {
  const cards = document.querySelectorAll('#pf-variants-list .p-form-variant-card');
  cards.forEach((card, idx) => {
    const indexEl = card.querySelector('.v-index');
    if (indexEl) indexEl.textContent = String(idx + 1);
  });
}

function applyVariantPagination() {
  const cards = Array.from(document.querySelectorAll('#pf-variants-list .p-form-variant-card'));
  const totalPages = Math.max(1, Math.ceil(cards.length / VARIANTS_PER_PAGE));
  if (currentVariantPage >= totalPages) currentVariantPage = totalPages - 1;
  if (currentVariantPage < 0) currentVariantPage = 0;

  const start = currentVariantPage * VARIANTS_PER_PAGE;
  const end = start + VARIANTS_PER_PAGE;

  cards.forEach((card, idx) => {
    card.classList.toggle('hidden', idx < start || idx >= end);
  });

  const paginationContainer = document.getElementById('pf-variants-pagination');
  renderPagination(
    paginationContainer,
    { page: currentVariantPage, totalPages },
    {
      onPageChange: (nextPage) => {
        const prevTop = paginationContainer ? paginationContainer.getBoundingClientRect().top : null;
        currentVariantPage = nextPage;
        applyVariantPagination();
        if (prevTop !== null && paginationContainer) {
          const nextTop = paginationContainer.getBoundingClientRect().top;
          const delta = nextTop - prevTop;
          if (Math.abs(delta) > 1) {
            window.scrollBy(0, delta);
          }
        }
        scheduleDraftSave();
      }
    }
  );
}

function collectVariantPayload(card) {
  const variantName = card.querySelector('.v-input-name')?.value.trim() || '';
  const typeValue = card.querySelector('.v-input-type')?.value.trim() || null;
  const thicknessRaw = card.querySelector('.v-input-thickness')?.value;
  const widthRaw = card.querySelector('.v-input-width')?.value;

  const colorIds = Array.from(card.querySelectorAll('.p-form-color-chip__input:checked'))
    .map(el => parseInt(el.value, 10))
    .filter(id => !Number.isNaN(id));

  const prices = {};
  card.querySelectorAll('.p-form-price-row__input').forEach(input => {
    const num = parsePriceInputValue(input.value);
    const unitId = input.dataset.unitId;
    if (num !== null && num >= 0 && unitId) {
      prices[unitId] = num;
    }
  });

  return {
    variantCode: null,
    variantName,
    typeValue,
    thickness: thicknessRaw !== '' ? parseFloat(thicknessRaw) : null,
    width: widthRaw !== '' ? parseFloat(widthRaw) : null,
    colorIds,
    prices
  };
}

function handleRemoveVariantCard(card) {
  const allCards = document.querySelectorAll('#pf-variants-list .p-form-variant-card');
  if (allCards.length <= 1) {
    toast.warning('Sản phẩm bắt buộc phải có ít nhất 1 biến thể.');
    return;
  }

  const variantId = card.dataset.variantId;
  if (editingProductId && variantId) {
    pendingDeletedVariantIds.push(variantId);
  }
  card.remove();
  refreshVariantIndices();
  applyVariantPagination();
  scheduleDraftSave();
}

async function handleSaveVariantInEdit(card) {
  const payload = collectVariantPayload(card);
  if (!payload.variantName) {
    toast.warning('Tên biến thể không được để trống.');
    card.querySelector('.v-input-name')?.focus();
    return;
  }

  const variantId = card.dataset.variantId;
  const btn = card.querySelector('.v-btn-save');
  try {
    btn.disabled = true;
    if (variantId) {
      await managerProductApi.updateVariant(editingProductId, variantId, payload);
      toast.success('Đã cập nhật biến thể.');
    } else {
      const created = await managerProductApi.addVariant(editingProductId, payload);
      toast.success('Đã thêm biến thể mới.');
      if (created?.id) {
        card.dataset.variantId = String(created.id);
      }
    }
  } catch (err) {
    toast.error(err.message || 'Không thể lưu biến thể.');
  } finally {
    btn.disabled = false;
  }
}

async function handleToggleVariantLock(card, isCurrentlyLocked) {
  const variantId = card.dataset.variantId;
  if (!variantId) return;

  try {
    if (isCurrentlyLocked) {
      await managerProductApi.unlockVariant(editingProductId, variantId);
      toast.success('Đã mở khóa biến thể.');
    } else {
      await managerProductApi.lockVariant(editingProductId, variantId);
      toast.success('Đã khóa biến thể.');
    }
    await setupEditMode(editingProductId);
  } catch (err) {
    toast.error(err.message || 'Không thể thay đổi trạng thái biến thể.');
  }
}

/* ==================== LƯU / TẠO SẢN PHẨM ==================== */

function readBasicFormFields() {
  const categoryId = categoryCombobox?.getValue() || null;
  const productTypeId = productTypeCombobox?.getValue() || null;
  const productName = document.getElementById('pf-product-name')?.value.trim() || '';
  const brandId = document.getElementById('pf-brand-id')?.value;
  const description = getDescriptionHtml();

  return {
    categoryId,
    productTypeId,
    productName,
    brandId: brandId ? parseInt(brandId, 10) : null,
    description
  };
}

async function handleSaveBasicInfo() {
  if (!editingProductId) return;
  const basic = readBasicFormFields();

  if (!basic.categoryId) {
    toast.warning('Vui lòng chọn danh mục.');
    return;
  }
  if (!basic.productTypeId) {
    toast.warning('Vui lòng chọn loại sản phẩm kỹ thuật.');
    return;
  }
  if (!basic.productName) {
    toast.warning('Vui lòng nhập tên sản phẩm.');
    return;
  }

  const btn = document.getElementById('btn-save-basic-info');
  try {
    btn.disabled = true;
    await managerProductApi.updateProduct(editingProductId, {
      productName: basic.productName,
      description: basic.description,
      brandId: basic.brandId,
      clearBrand: basic.brandId === null,
      categoryId: basic.categoryId,
      productTypeId: basic.productTypeId
    });

    await syncFeaturedStatus(editingProductId);
    await clearAllDrafts();
    toast.success('Đã cập nhật thông tin cơ bản sản phẩm.');
  } catch (err) {
    toast.error(err.message || 'Không thể cập nhật thông tin sản phẩm.');
  } finally {
    btn.disabled = false;
  }
}

async function handleCreateProductSubmit(e) {
  e.preventDefault();
  if (editingProductId) return;

  const basic = readBasicFormFields();
  if (!basic.categoryId) {
    toast.warning('Vui lòng chọn danh mục.');
    return;
  }
  if (!basic.productTypeId) {
    toast.warning('Vui lòng chọn loại sản phẩm kỹ thuật.');
    return;
  }
  if (!basic.productName) {
    toast.warning('Vui lòng nhập tên sản phẩm.');
    return;
  }

  const variantCards = Array.from(document.querySelectorAll('#pf-variants-list .p-form-variant-card'));
  if (variantCards.length === 0) {
    toast.warning('Sản phẩm phải có ít nhất 1 biến thể.');
    return;
  }

  const variants = variantCards.map(collectVariantPayload);
  for (let i = 0; i < variants.length; i++) {
    if (!variants[i].variantName) {
      toast.warning(`Vui lòng nhập tên cho Biến thể #${i + 1}.`);
      currentVariantPage = Math.floor(i / VARIANTS_PER_PAGE);
      applyVariantPagination();
      variantCards[i].querySelector('.v-input-name')?.focus();
      return;
    }
  }

  const submitBtn = document.getElementById('btn-submit-create');
  const originalBtnText = submitBtn?.textContent || 'Tạo sản phẩm';
  try {
    if (submitBtn) submitBtn.disabled = true;

    const images = [];
    const filesToUpload = [];
    if (pendingPrimaryFile) {
      filesToUpload.push({ file: pendingPrimaryFile, isPrimary: true, displayOrder: 0 });
    }
    pendingSecondaryFiles.forEach((file, idx) => {
      filesToUpload.push({ file, isPrimary: false, displayOrder: idx + 1 });
    });

    if (filesToUpload.length > 0) {
      const uploaded = await uploadImagesDirectToR2(
        filesToUpload.map(x => x.file),
        'products',
        {
          onProgress: ({ percent }) => {
            if (submitBtn) submitBtn.textContent = `Đang tải ảnh (${percent}%)...`;
          }
        }
      );
      uploaded.forEach((res, idx) => {
        images.push({
          imageUrl: res.fileUrl,
          isPrimary: filesToUpload[idx].isPrimary,
          displayOrder: filesToUpload[idx].displayOrder
        });
      });
    }

    if (submitBtn) submitBtn.textContent = 'Đang lưu sản phẩm...';

    const payload = {
      productName: basic.productName,
      description: basic.description,
      brandId: basic.brandId ? Number(basic.brandId) : null,
      productTypeId: Number(basic.productTypeId),
      variants,
      images
    };

    const created = await managerProductApi.createProduct(basic.categoryId, payload);

    if (created?.id && document.getElementById('pf-is-featured')?.checked) {
      await managerProductApi.addFeaturedProduct({
        productId: created.id,
        displayOrder: 0,
        status: 'ACTIVE'
      });
    }

    await clearAllDrafts();
    toast.success('Đã tạo sản phẩm mới thành công!');
    setTimeout(() => {
      window.location.href = backUrl;
    }, 600);
  } catch (err) {
    toast.error(err.message || 'Không thể tạo sản phẩm mới.');
    if (submitBtn) {
      submitBtn.disabled = false;
      submitBtn.textContent = originalBtnText;
    }
  }
}

async function handleSaveAllVariants() {
  if (!editingProductId) return;

  const variantCards = Array.from(document.querySelectorAll('#pf-variants-list .p-form-variant-card'));
  if (variantCards.length === 0) {
    toast.warning('Sản phẩm phải có ít nhất 1 biến thể.');
    return;
  }

  const variants = variantCards.map(collectVariantPayload);
  for (let i = 0; i < variants.length; i++) {
    if (!variants[i].variantName) {
      toast.warning(`Vui lòng nhập tên cho Biến thể #${i + 1}.`);
      currentVariantPage = Math.floor(i / VARIANTS_PER_PAGE);
      applyVariantPagination();
      variantCards[i].querySelector('.v-input-name')?.focus();
      return;
    }
  }

  const btn = document.getElementById('btn-save-all-variants');
  try {
    btn.disabled = true;

    for (const delId of pendingDeletedVariantIds) {
      await managerProductApi.deleteVariant(editingProductId, delId);
    }

    for (let i = 0; i < variantCards.length; i++) {
      const card = variantCards[i];
      const payload = variants[i];
      const variantId = card.dataset.variantId;
      if (variantId) {
        await managerProductApi.updateVariant(editingProductId, variantId, payload);
      } else {
        const created = await managerProductApi.addVariant(editingProductId, payload);
        if (created?.id) card.dataset.variantId = String(created.id);
      }
    }

    pendingDeletedVariantIds = [];
    await clearAllDrafts();
    toast.success('Đã lưu toàn bộ danh sách biến thể!');
    await setupEditMode(editingProductId);
  } catch (err) {
    toast.error(err.message || 'Không thể lưu danh sách biến thể.');
  } finally {
    btn.disabled = false;
  }
}

async function syncFeaturedStatus(productId) {
  const isFeatured = document.getElementById('pf-is-featured')?.checked;

  if (isFeatured) {
    if (currentFeaturedRecord) {
      await managerProductApi.updateFeaturedProduct(currentFeaturedRecord.id, {
        displayOrder: 0,
        status: 'ACTIVE'
      });
    } else {
      currentFeaturedRecord = await managerProductApi.addFeaturedProduct({
        productId,
        displayOrder: 0,
        status: 'ACTIVE'
      });
    }
  } else if (currentFeaturedRecord) {
    await managerProductApi.deleteFeaturedProduct(currentFeaturedRecord.id);
    currentFeaturedRecord = null;
  }
}

/* ==================== LƯU BẢN NHÁP TỰ ĐỘNG (LOCALSTORAGE + INDEXEDDB) ==================== */

function getDraftKey() {
  return editingProductId ? `hmp_product_draft_edit_${editingProductId}` : 'hmp_product_draft_create';
}

function getImageDraftKey() {
  return 'hmp_product_draft_images_create';
}

function updateClearDraftBtnVisibility(hasDraft) {
  document.getElementById('btn-clear-draft')?.classList.toggle('hidden', !hasDraft);
}

function scheduleDraftSave() {
  if (isRestoringDraft) return;
  clearTimeout(draftSaveTimer);
  draftSaveTimer = setTimeout(() => {
    saveDraftNow();
  }, 300);
}

function saveDraftNow() {
  if (isRestoringDraft) return;
  try {
    const basic = readBasicFormFields();
    const isFeatured = Boolean(document.getElementById('pf-is-featured')?.checked);
    const variantCards = Array.from(document.querySelectorAll('#pf-variants-list .p-form-variant-card'));
    const variants = variantCards.map(card => ({
      id: card.dataset.variantId || null,
      ...collectVariantPayload(card)
    }));

    const draft = {
      basic: { ...basic, isFeatured },
      currentVariantPage,
      variants,
      deletedVariantIds: pendingDeletedVariantIds,
      savedAt: Date.now()
    };

    localStorage.setItem(getDraftKey(), JSON.stringify(draft));
    updateClearDraftBtnVisibility(true);
  } catch {
    /* Bỏ qua nếu trình duyệt chặn localStorage hoặc đầy bộ nhớ */
  }
}

async function restoreCreateDraft(categoryIdParam) {
  let draft = null;
  try {
    const raw = localStorage.getItem(getDraftKey());
    if (raw) draft = JSON.parse(raw);
  } catch {
    draft = null;
  }

  const imageDraft = await loadImageDraftFromIDB();
  const hasFiles = Boolean(imageDraft?.primaryFile || (imageDraft?.secondaryFiles?.length > 0));

  if (!draft && !hasFiles) {
    updateClearDraftBtnVisibility(false);
    return false;
  }

  if (draft?.basic) {
    applyBasicDraft(draft.basic, categoryIdParam);
  }

  if (hasFiles) {
    pendingPrimaryFile = imageDraft.primaryFile || null;
    pendingSecondaryFiles = Array.isArray(imageDraft.secondaryFiles) ? imageDraft.secondaryFiles : [];
  }
  renderImagePreviews();

  const variantsContainer = document.getElementById('pf-variants-list');
  variantsContainer.replaceChildren();
  const draftVariants = Array.isArray(draft?.variants) && draft.variants.length > 0 ? draft.variants : [null];
  draftVariants.forEach(v => addVariantCard(v));

  currentVariantPage = Number.isInteger(draft?.currentVariantPage) ? draft.currentVariantPage : 0;
  refreshVariantIndices();
  applyVariantPagination();
  updateClearDraftBtnVisibility(true);
  toast.info('Đã khôi phục dữ liệu nháp trước đó.');
  return true;
}

function restoreEditDraft() {
  let draft = null;
  try {
    const raw = localStorage.getItem(getDraftKey());
    if (raw) draft = JSON.parse(raw);
  } catch {
    draft = null;
  }

  if (!draft) {
    updateClearDraftBtnVisibility(false);
    return false;
  }

  if (draft.basic) {
    applyBasicDraft(draft.basic, null);
  }

  if (Array.isArray(draft.deletedVariantIds) && draft.deletedVariantIds.length > 0) {
    pendingDeletedVariantIds = [...draft.deletedVariantIds];
    const delSet = new Set(pendingDeletedVariantIds.map(String));
    document.querySelectorAll('#pf-variants-list .p-form-variant-card').forEach(card => {
      if (card.dataset.variantId && delSet.has(String(card.dataset.variantId))) {
        card.remove();
      }
    });
  }

  if (Array.isArray(draft.variants) && draft.variants.length > 0) {
    const existingCards = Array.from(document.querySelectorAll('#pf-variants-list .p-form-variant-card'));
    draft.variants.forEach(vDraft => {
      if (vDraft.id) {
        const match = existingCards.find(c => String(c.dataset.variantId) === String(vDraft.id));
        if (match) {
          applyVariantDraftToCard(match, vDraft);
        }
      } else {
        addVariantCard(vDraft);
      }
    });
  }

  if (Number.isInteger(draft.currentVariantPage)) {
    currentVariantPage = draft.currentVariantPage;
  }
  updateClearDraftBtnVisibility(true);
  toast.info('Đã khôi phục các thay đổi nháp chưa lưu.');
  return true;
}

function applyBasicDraft(basic, fallbackCategoryId) {
  const catId = basic.categoryId || fallbackCategoryId;
  if (catId && categoryCombobox) categoryCombobox.setValue(catId);
  if (basic.productTypeId && productTypeCombobox) {
    productTypeCombobox.setValue(basic.productTypeId);
    updateProductTypeNote(basic.productTypeId);
  }
  if (typeof basic.productName === 'string') {
    document.getElementById('pf-product-name').value = basic.productName;
  }
  if (typeof basic.description === 'string') {
    setDescriptionHtml(basic.description);
  }
  document.getElementById('pf-brand-id').value = basic.brandId ? String(basic.brandId) : '';
  document.getElementById('pf-is-featured').checked = Boolean(basic.isFeatured);
}

function applyVariantDraftToCard(card, vDraft) {
  card.querySelector('.v-input-name').value = vDraft.variantName || '';
  card.querySelector('.v-input-type').value = vDraft.typeValue || '';
  card.querySelector('.v-input-thickness').value = vDraft.thickness ?? '';
  card.querySelector('.v-input-width').value = vDraft.width ?? '';
  renderVariantColors(card.querySelector('.v-colors-container'), [], vDraft.colorIds || []);
  renderInitialVariantPrices(card.querySelector('.v-prices-container'), vDraft.prices || {});
}

async function clearAllDrafts() {
  clearTimeout(draftSaveTimer);
  try {
    localStorage.removeItem(getDraftKey());
  } catch {
    /* ignore */
  }
  if (!editingProductId) {
    await clearImageDraftFromIDB();
  }
  updateClearDraftBtnVisibility(false);
}

function openDraftDb() {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const req = indexedDB.open(DRAFT_DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(DRAFT_STORE_NAME)) {
        db.createObjectStore(DRAFT_STORE_NAME);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function saveImageDraftToIDB(primaryFile, secondaryFiles) {
  if (isRestoringDraft || editingProductId) return;
  try {
    const db = await openDraftDb();
    await new Promise((resolve, reject) => {
      const tx = db.transaction(DRAFT_STORE_NAME, 'readwrite');
      const store = tx.objectStore(DRAFT_STORE_NAME);
      if (!primaryFile && (!secondaryFiles || secondaryFiles.length === 0)) {
        store.delete(getImageDraftKey());
      } else {
        store.put({ primaryFile: primaryFile || null, secondaryFiles: secondaryFiles || [] }, getImageDraftKey());
      }
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    /* Bỏ qua nếu IndexedDB không khả dụng */
  }
}

async function loadImageDraftFromIDB() {
  try {
    const db = await openDraftDb();
    const data = await new Promise((resolve, reject) => {
      const tx = db.transaction(DRAFT_STORE_NAME, 'readonly');
      const req = tx.objectStore(DRAFT_STORE_NAME).get(getImageDraftKey());
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => reject(req.error);
    });
    db.close();
    return data;
  } catch {
    return null;
  }
}

async function clearImageDraftFromIDB() {
  try {
    const db = await openDraftDb();
    await new Promise((resolve, reject) => {
      const tx = db.transaction(DRAFT_STORE_NAME, 'readwrite');
      tx.objectStore(DRAFT_STORE_NAME).delete(getImageDraftKey());
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    /* ignore */
  }
}
