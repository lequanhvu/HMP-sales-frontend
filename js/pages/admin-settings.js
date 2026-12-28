/**
 * admin-settings.js — Controller Trang Cài đặt Hệ thống (Admin)
 * Quản lý Danh mục bảng màu, Danh mục thương hiệu và Thông số kỹ thuật.
 */

import { initCommonLayout } from '../components/component-loader.js';
import { requireAdminAuth } from '../auth/auth.guard.js';
import { adminSettingApi } from '../api/admin-setting.api.js';
import { infoApi } from '../api/info.api.js';
import { toast } from '../components/toast.js';
import { uploadSingleImageDirectToR2 } from '../utils/image-uploader.js';
import { showConfirmModal } from '../components/confirm-modal.js';
import { renderPagination } from '../components/pagination.js';
import { debounce } from '../utils/debounce.js';
import { formatDateTime } from '../utils/format.js';
import {
  translateEnum,
  translateSettingKey,
  translateSettingDataType
} from '../utils/i18n.js';
import { initPermissionsTab, loadPermissionsTab } from './admin-permissions.js';

const PAGE_SIZE = 10;
const FALLBACK_IMAGE = '../../assets/images/empty-picture.png';

const state = {
  activeTab: 'colors',
  colors: { page: 0, keyword: '', status: '', loaded: false },
  brands: { page: 0, keyword: '', status: '', loaded: false },
  units: { page: 0, keyword: '', status: '', loaded: false },
  settings: { keyword: '', items: [], loaded: false },
  permissions: { loaded: false },
  notifications: { items: [], loaded: false },
  companyInfo: { items: [], loaded: false }
};

let editingColor = null;
let editingBrand = null;
let editingUnit = null;
let editingSetting = null;
let editingCompanyInfo = null;

document.addEventListener('DOMContentLoaded', async () => {
  await initCommonLayout();
  const isAuthorized = await requireAdminAuth();
  if (!isAuthorized) return;

  initTabs();
  initColorEvents();
  initBrandEvents();
  initUnitEvents();
  initSettingEvents();
  initPermissionsTab();
  initNotificationPlatformEvents();
  initCompanyInfoEvents();

  const urlTab = new URLSearchParams(window.location.search).get('tab');
  const initialTab = ['colors', 'brands', 'units', 'settings', 'permissions', 'notifications', 'company-info'].includes(urlTab) ? urlTab : 'colors';
  await switchTab(initialTab);
});

/* ==========================================================================
   QUẢN LÝ TABS
   ========================================================================== */

function initTabs() {
  const toggleBtn = document.getElementById('btn-mobile-settings-tabs');
  const navEl = document.getElementById('settings-sidebar-nav');

  toggleBtn?.addEventListener('click', () => {
    const isOpen = navEl?.classList.toggle('settings-sidebar__nav--open');
    toggleBtn.setAttribute('aria-expanded', String(Boolean(isOpen)));
  });

  document.querySelectorAll('.settings-tab-btn[data-tab]').forEach(btn => {
    btn.addEventListener('click', () => {
      switchTab(btn.dataset.tab);
    });
  });
}

async function switchTab(tabName) {
  state.activeTab = tabName;

  let activeLabel = '';
  document.querySelectorAll('.settings-tab-btn[data-tab]').forEach(btn => {
    const isActive = btn.dataset.tab === tabName;
    btn.classList.toggle('settings-tab-btn--active', isActive);
    if (isActive) {
      activeLabel = btn.querySelector('span')?.textContent?.trim() || btn.textContent.trim();
    }
  });

  const mobileLabelEl = document.getElementById('mobile-settings-tab-label');
  if (mobileLabelEl && activeLabel) {
    mobileLabelEl.textContent = activeLabel;
  }
  document.getElementById('settings-sidebar-nav')?.classList.remove('settings-sidebar__nav--open');
  document.getElementById('btn-mobile-settings-tabs')?.setAttribute('aria-expanded', 'false');

  ['colors', 'brands', 'units', 'settings', 'permissions', 'notifications', 'company-info'].forEach(name => {
    document.getElementById(`panel-${name}`)?.classList.toggle('hidden', name !== tabName);
  });

  const url = new URL(window.location.href);
  url.searchParams.set('tab', tabName);
  window.history.replaceState({}, '', url.toString());

  if (tabName === 'colors' && !state.colors.loaded) {
    await loadColors();
  } else if (tabName === 'brands' && !state.brands.loaded) {
    await loadBrands();
  } else if (tabName === 'units' && !state.units.loaded) {
    await loadUnits();
  } else if (tabName === 'settings' && !state.settings.loaded) {
    await loadSettings();
  } else if (tabName === 'permissions' && !state.permissions.loaded) {
    state.permissions.loaded = true;
    await loadPermissionsTab();
  } else if (tabName === 'notifications' && !state.notifications.loaded) {
    await loadNotificationPlatforms();
  } else if (tabName === 'company-info' && !state.companyInfo.loaded) {
    await loadCompanyInfo();
  }
}

/* ==========================================================================
   TIỆN ÍCH CHUNG (MODAL, TRẠNG THÁI BẢNG)
   ========================================================================== */

function openModal(modalId) {
  const modal = document.getElementById(modalId);
  if (!modal) return;
  modal.classList.add('settings-modal-overlay--open');
  modal.setAttribute('aria-hidden', 'false');
}

function closeModal(modalId) {
  const modal = document.getElementById(modalId);
  if (!modal) return;
  modal.classList.remove('settings-modal-overlay--open');
  modal.setAttribute('aria-hidden', 'true');
}

function renderTableState(tbody, colSpan, message) {
  const tpl = document.getElementById('table-state-template');
  if (!tbody || !tpl) return;
  const clone = tpl.content.cloneNode(true);
  const cell = clone.querySelector('.settings-table__state-cell');
  cell.colSpan = colSpan;
  cell.textContent = message;
  tbody.replaceChildren(clone);
}

function applyStatusPill(pillEl, status) {
  const isLocked = String(status).toUpperCase() === 'LOCKED';
  pillEl.classList.remove('status-pill--active', 'status-pill--locked');
  pillEl.classList.add(isLocked ? 'status-pill--locked' : 'status-pill--active');
  const textEl = pillEl.querySelector('.status-pill__text');
  if (textEl) {
    textEl.textContent = translateEnum(status, 'masterData');
  }
}

function applyLockButton(btn, status) {
  const isLocked = String(status).toUpperCase() === 'LOCKED';
  btn.title = isLocked ? 'Mở khóa' : 'Khóa';
  btn.setAttribute('aria-label', isLocked ? 'Mở khóa' : 'Khóa');
  btn.querySelector('.icon-lock')?.classList.toggle('hidden', isLocked);
  btn.querySelector('.icon-unlock')?.classList.toggle('hidden', !isLocked);
}

function formatSummaryText(meta, page, count, unitLabel) {
  if (!meta || meta.totalElements === 0 || count === 0) {
    return `Không có ${unitLabel} nào`;
  }
  const from = page * (meta.size || PAGE_SIZE) + 1;
  const to = from + count - 1;
  return `Hiển thị ${from} - ${to} trong tổng số ${meta.totalElements} ${unitLabel}`;
}

/* ==========================================================================
   TAB 1: DANH MỤC BẢNG MÀU
   ========================================================================== */

function initColorEvents() {
  const filterForm = document.getElementById('colors-filter-form');
  const keywordInput = document.getElementById('colors-keyword');
  const statusSelect = document.getElementById('colors-status');
  const resetBtn = document.getElementById('colors-reset-btn');

  const applyColorFilters = async () => {
    state.colors.keyword = keywordInput?.value.trim() || '';
    state.colors.status = statusSelect?.value || '';
    state.colors.page = 0;
    await loadColors();
  };

  const applyColorSearchDebounced = debounce(applyColorFilters, 300);

  filterForm?.addEventListener('submit', async (e) => {
    e.preventDefault();
    await applyColorFilters();
  });

  keywordInput?.addEventListener('input', applyColorSearchDebounced);
  statusSelect?.addEventListener('change', applyColorFilters);

  resetBtn?.addEventListener('click', async () => {
    if (keywordInput) keywordInput.value = '';
    if (statusSelect) statusSelect.value = '';
    state.colors.keyword = '';
    state.colors.status = '';
    state.colors.page = 0;
    await loadColors();
  });

  document.getElementById('btn-add-color')?.addEventListener('click', () => openColorModal(null));

  const modal = document.getElementById('color-modal');
  document.getElementById('color-modal-close')?.addEventListener('click', () => closeModal('color-modal'));
  document.getElementById('color-modal-cancel')?.addEventListener('click', () => closeModal('color-modal'));
  modal?.addEventListener('click', (e) => {
    if (e.target === modal) closeModal('color-modal');
  });

  const fileInput = document.getElementById('cm-color-image');
  const previewImg = document.getElementById('cm-image-preview');
  fileInput?.addEventListener('change', () => {
    const file = fileInput.files?.[0];
    if (!file || !previewImg) return;
    const reader = new FileReader();
    reader.onload = () => {
      previewImg.src = String(reader.result || '');
      previewImg.classList.remove('hidden');
    };
    reader.readAsDataURL(file);
  });

  document.getElementById('color-modal-form')?.addEventListener('submit', handleColorSubmit);
}

async function loadColors() {
  const tbody = document.getElementById('colors-tbody');
  const summaryEl = document.getElementById('colors-summary');
  const paginationEl = document.getElementById('colors-pagination');
  if (!tbody) return;

  renderTableState(tbody, 4, 'Đang tải danh mục bảng màu...');

  try {
    const res = await adminSettingApi.listColors({
      keyword: state.colors.keyword || undefined,
      status: state.colors.status || undefined,
      page: state.colors.page,
      size: PAGE_SIZE
    });

    state.colors.loaded = true;
    const items = res?.result || res?.content || [];
    const meta = res?.meta || null;

    if (items.length === 0) {
      renderTableState(tbody, 4, 'Không tìm thấy bảng màu nào phù hợp.');
      if (summaryEl) summaryEl.textContent = formatSummaryText(meta, state.colors.page, 0, 'bảng màu');
      if (paginationEl) paginationEl.replaceChildren();
      return;
    }

    const tpl = document.getElementById('color-row-template');
    const fragment = document.createDocumentFragment();

    items.forEach((item, idx) => {
      const clone = tpl.content.cloneNode(true);
      const stt = state.colors.page * (meta?.size || PAGE_SIZE) + idx + 1;
      clone.querySelector('.row-stt').textContent = String(stt);

      const imgEl = clone.querySelector('.color-swatch-img');
      imgEl.src = item.imageUrl || FALLBACK_IMAGE;
      imgEl.alt = item.colorName || 'Mẫu màu';
      imgEl.onerror = () => {
        imgEl.onerror = null;
        imgEl.src = FALLBACK_IMAGE;
      };

      clone.querySelector('.color-name-text').textContent = item.colorName || '-';
      applyStatusPill(clone.querySelector('.status-pill'), item.status);

      clone.querySelector('.btn-edit')?.addEventListener('click', () => openColorModal(item));

      const lockBtn = clone.querySelector('.btn-lock-toggle');
      applyLockButton(lockBtn, item.status);
      lockBtn?.addEventListener('click', () => handleToggleColorLock(item));

      clone.querySelector('.btn-delete')?.addEventListener('click', () => handleDeleteColor(item));

      fragment.appendChild(clone);
    });

    tbody.replaceChildren(fragment);
    if (summaryEl) summaryEl.textContent = formatSummaryText(meta, state.colors.page, items.length, 'bảng màu');

    renderPagination(paginationEl, meta, {
      onPageChange: async (nextPage) => {
        state.colors.page = nextPage;
        await loadColors();
      }
    });
  } catch (err) {
    renderTableState(tbody, 4, err.message || 'Không thể tải danh mục bảng màu.');
    toast.error(err.message || 'Không thể tải danh mục bảng màu.');
  }
}

function openColorModal(colorObj) {
  editingColor = colorObj;
  const titleEl = document.getElementById('color-modal-title');
  const nameInput = document.getElementById('cm-color-name');
  const fileInput = document.getElementById('cm-color-image');
  const previewImg = document.getElementById('cm-image-preview');

  if (titleEl) titleEl.textContent = colorObj ? 'Cập nhật bảng màu' : 'Thêm bảng màu';
  if (nameInput) nameInput.value = colorObj?.colorName || '';
  if (fileInput) fileInput.value = '';

  if (previewImg) {
    if (colorObj?.imageUrl) {
      previewImg.src = colorObj.imageUrl;
      previewImg.classList.remove('hidden');
    } else {
      previewImg.src = '';
      previewImg.classList.add('hidden');
    }
  }

  openModal('color-modal');
  nameInput?.focus();
}

async function handleColorSubmit(e) {
  e.preventDefault();
  const nameInput = document.getElementById('cm-color-name');
  const fileInput = document.getElementById('cm-color-image');
  const submitBtn = document.getElementById('color-modal-submit');

  const colorName = nameInput?.value.trim() || '';
  if (!colorName) {
    toast.warning('Tên màu sắc không được để trống.');
    nameInput?.focus();
    return;
  }

  const file = fileInput?.files?.[0] || null;
  const originalBtnText = submitBtn?.textContent || 'Lưu';

  try {
    submitBtn.disabled = true;
    let imageUrl = editingColor?.imageUrl || null;
    if (file) {
      submitBtn.textContent = 'Đang tải ảnh...';
      imageUrl = await uploadSingleImageDirectToR2(file, 'colors');
    }

    submitBtn.textContent = 'Đang lưu...';
    const payload = imageUrl ? { colorName, imageUrl } : { colorName };

    if (editingColor) {
      await adminSettingApi.updateColor(editingColor.id, payload);
      toast.success('Cập nhật bảng màu thành công.');
    } else {
      await adminSettingApi.createColor(payload);
      toast.success('Thêm bảng màu mới thành công.');
    }
    closeModal('color-modal');
    await loadColors();
  } catch (err) {
    toast.error(err.message || 'Không thể lưu bảng màu.');
  } finally {
    submitBtn.disabled = false;
    submitBtn.textContent = originalBtnText;
  }
}

function handleToggleColorLock(item) {
  const isLocked = String(item.status).toUpperCase() === 'LOCKED';
  const actionLabel = isLocked ? 'Mở khóa' : 'Khóa';

  showConfirmModal({
    title: `${actionLabel} bảng màu`,
    message: isLocked
      ? `Bạn có chắc muốn mở khóa màu "${item.colorName}"?`
      : `Bạn có chắc muốn khóa màu "${item.colorName}"? Hệ thống sẽ không cho phép khóa nếu đang có sản phẩm sử dụng màu này.`,
    confirmText: actionLabel,
    type: isLocked ? 'success' : 'danger',
    icon: isLocked ? 'unlock' : 'lock',
    onConfirm: async () => {
      try {
        if (isLocked) {
          await adminSettingApi.unlockColor(item.id);
        } else {
          await adminSettingApi.lockColor(item.id);
        }
        toast.success(`${actionLabel} màu sắc thành công.`);
        await loadColors();
      } catch (err) {
        toast.error(err.message || `Không thể ${actionLabel.toLowerCase()} màu sắc.`);
      }
    }
  });
}

function handleDeleteColor(item) {
  showConfirmModal({
    title: 'Xóa bảng màu',
    message: `Bạn có chắc muốn xóa màu "${item.colorName}"? Hệ thống sẽ chặn nếu màu đang gắn với sản phẩm/biến thể.`,
    confirmText: 'Xóa',
    type: 'danger',
    icon: 'trash',
    onConfirm: async () => {
      try {
        await adminSettingApi.deleteColor(item.id);
        toast.success('Đã xóa màu sắc thành công.');
        await loadColors();
      } catch (err) {
        toast.error(err.message || 'Không thể xóa màu sắc.');
      }
    }
  });
}

/* ==========================================================================
   TAB 2: DANH MỤC THƯƠNG HIỆU
   ========================================================================== */

function initBrandEvents() {
  const filterForm = document.getElementById('brands-filter-form');
  const keywordInput = document.getElementById('brands-keyword');
  const statusSelect = document.getElementById('brands-status');
  const resetBtn = document.getElementById('brands-reset-btn');

  const applyBrandFilters = async () => {
    state.brands.keyword = keywordInput?.value.trim() || '';
    state.brands.status = statusSelect?.value || '';
    state.brands.page = 0;
    await loadBrands();
  };

  const applyBrandSearchDebounced = debounce(applyBrandFilters, 300);

  filterForm?.addEventListener('submit', async (e) => {
    e.preventDefault();
    await applyBrandFilters();
  });

  keywordInput?.addEventListener('input', applyBrandSearchDebounced);
  statusSelect?.addEventListener('change', applyBrandFilters);

  resetBtn?.addEventListener('click', async () => {
    if (keywordInput) keywordInput.value = '';
    if (statusSelect) statusSelect.value = '';
    state.brands.keyword = '';
    state.brands.status = '';
    state.brands.page = 0;
    await loadBrands();
  });

  document.getElementById('btn-add-brand')?.addEventListener('click', () => openBrandModal(null));

  const modal = document.getElementById('brand-modal');
  document.getElementById('brand-modal-close')?.addEventListener('click', () => closeModal('brand-modal'));
  document.getElementById('brand-modal-cancel')?.addEventListener('click', () => closeModal('brand-modal'));
  modal?.addEventListener('click', (e) => {
    if (e.target === modal) closeModal('brand-modal');
  });

  document.getElementById('brand-modal-form')?.addEventListener('submit', handleBrandSubmit);
}

async function loadBrands() {
  const tbody = document.getElementById('brands-tbody');
  const summaryEl = document.getElementById('brands-summary');
  const paginationEl = document.getElementById('brands-pagination');
  if (!tbody) return;

  renderTableState(tbody, 4, 'Đang tải danh mục thương hiệu...');

  try {
    const res = await adminSettingApi.listBrands({
      keyword: state.brands.keyword || undefined,
      status: state.brands.status || undefined,
      page: state.brands.page,
      size: PAGE_SIZE
    });

    state.brands.loaded = true;
    const items = res?.result || res?.content || [];
    const meta = res?.meta || null;

    if (items.length === 0) {
      renderTableState(tbody, 4, 'Không tìm thấy thương hiệu nào phù hợp.');
      if (summaryEl) summaryEl.textContent = formatSummaryText(meta, state.brands.page, 0, 'thương hiệu');
      if (paginationEl) paginationEl.replaceChildren();
      return;
    }

    const tpl = document.getElementById('brand-row-template');
    const fragment = document.createDocumentFragment();

    items.forEach((item, idx) => {
      const clone = tpl.content.cloneNode(true);
      const stt = state.brands.page * (meta?.size || PAGE_SIZE) + idx + 1;
      clone.querySelector('.row-stt').textContent = String(stt);
      clone.querySelector('.brand-name-cell').textContent = item.brandName || '-';
      applyStatusPill(clone.querySelector('.status-pill'), item.status);

      clone.querySelector('.btn-edit')?.addEventListener('click', () => openBrandModal(item));

      const lockBtn = clone.querySelector('.btn-lock-toggle');
      applyLockButton(lockBtn, item.status);
      lockBtn?.addEventListener('click', () => handleToggleBrandLock(item));

      clone.querySelector('.btn-delete')?.addEventListener('click', () => handleDeleteBrand(item));

      fragment.appendChild(clone);
    });

    tbody.replaceChildren(fragment);
    if (summaryEl) summaryEl.textContent = formatSummaryText(meta, state.brands.page, items.length, 'thương hiệu');

    renderPagination(paginationEl, meta, {
      onPageChange: async (nextPage) => {
        state.brands.page = nextPage;
        await loadBrands();
      }
    });
  } catch (err) {
    renderTableState(tbody, 4, err.message || 'Không thể tải danh mục thương hiệu.');
    toast.error(err.message || 'Không thể tải danh mục thương hiệu.');
  }
}

function openBrandModal(brandObj) {
  editingBrand = brandObj;
  const titleEl = document.getElementById('brand-modal-title');
  const nameInput = document.getElementById('bm-brand-name');

  if (titleEl) titleEl.textContent = brandObj ? 'Cập nhật thương hiệu' : 'Thêm thương hiệu';
  if (nameInput) nameInput.value = brandObj?.brandName || '';

  openModal('brand-modal');
  nameInput?.focus();
}

async function handleBrandSubmit(e) {
  e.preventDefault();
  const nameInput = document.getElementById('bm-brand-name');
  const submitBtn = document.getElementById('brand-modal-submit');
  const brandName = nameInput?.value.trim() || '';

  if (!brandName) {
    toast.warning('Tên thương hiệu không được để trống.');
    nameInput?.focus();
    return;
  }

  try {
    submitBtn.disabled = true;
    if (editingBrand) {
      await adminSettingApi.updateBrand(editingBrand.id, { brandName });
      toast.success('Cập nhật thương hiệu thành công.');
    } else {
      await adminSettingApi.createBrand({ brandName });
      toast.success('Thêm thương hiệu mới thành công.');
    }
    closeModal('brand-modal');
    await loadBrands();
  } catch (err) {
    toast.error(err.message || 'Không thể lưu thương hiệu.');
  } finally {
    submitBtn.disabled = false;
  }
}

function handleToggleBrandLock(item) {
  const isLocked = String(item.status).toUpperCase() === 'LOCKED';
  const actionLabel = isLocked ? 'Mở khóa' : 'Khóa';

  showConfirmModal({
    title: `${actionLabel} thương hiệu`,
    message: isLocked
      ? `Bạn có chắc muốn mở khóa thương hiệu "${item.brandName}"?`
      : `Bạn có chắc muốn khóa thương hiệu "${item.brandName}"? Hệ thống sẽ không cho phép khóa nếu đang có sản phẩm liên kết.`,
    confirmText: actionLabel,
    type: isLocked ? 'success' : 'danger',
    icon: isLocked ? 'unlock' : 'lock',
    onConfirm: async () => {
      try {
        if (isLocked) {
          await adminSettingApi.unlockBrand(item.id);
        } else {
          await adminSettingApi.lockBrand(item.id);
        }
        toast.success(`${actionLabel} thương hiệu thành công.`);
        await loadBrands();
      } catch (err) {
        toast.error(err.message || `Không thể ${actionLabel.toLowerCase()} thương hiệu.`);
      }
    }
  });
}

function handleDeleteBrand(item) {
  showConfirmModal({
    title: 'Xóa thương hiệu',
    message: `Bạn có chắc muốn xóa thương hiệu "${item.brandName}"? Hệ thống sẽ chặn nếu đang có sản phẩm liên kết.`,
    confirmText: 'Xóa',
    type: 'danger',
    icon: 'trash',
    onConfirm: async () => {
      try {
        await adminSettingApi.deleteBrand(item.id);
        toast.success('Đã xóa thương hiệu thành công.');
        await loadBrands();
      } catch (err) {
        toast.error(err.message || 'Không thể xóa thương hiệu.');
      }
    }
  });
}

/* ==========================================================================
   TAB 3: DANH MỤC ĐƠN VỊ
   ========================================================================== */

function initUnitEvents() {
  const filterForm = document.getElementById('units-filter-form');
  const keywordInput = document.getElementById('units-keyword');
  const statusSelect = document.getElementById('units-status');
  const resetBtn = document.getElementById('units-reset-btn');

  const applyUnitFilters = async () => {
    state.units.keyword = keywordInput?.value.trim() || '';
    state.units.status = statusSelect?.value || '';
    state.units.page = 0;
    await loadUnits();
  };

  const applyUnitSearchDebounced = debounce(applyUnitFilters, 300);

  filterForm?.addEventListener('submit', async (e) => {
    e.preventDefault();
    await applyUnitFilters();
  });

  keywordInput?.addEventListener('input', applyUnitSearchDebounced);
  statusSelect?.addEventListener('change', applyUnitFilters);

  resetBtn?.addEventListener('click', async () => {
    if (keywordInput) keywordInput.value = '';
    if (statusSelect) statusSelect.value = '';
    state.units.keyword = '';
    state.units.status = '';
    state.units.page = 0;
    await loadUnits();
  });

  document.getElementById('btn-add-unit')?.addEventListener('click', () => openUnitModal(null));

  const modal = document.getElementById('unit-modal');
  document.getElementById('unit-modal-close')?.addEventListener('click', () => closeModal('unit-modal'));
  document.getElementById('unit-modal-cancel')?.addEventListener('click', () => closeModal('unit-modal'));
  modal?.addEventListener('click', (e) => {
    if (e.target === modal) closeModal('unit-modal');
  });

  document.getElementById('unit-modal-form')?.addEventListener('submit', handleUnitSubmit);
}

async function loadUnits() {
  const tbody = document.getElementById('units-tbody');
  const summaryEl = document.getElementById('units-summary');
  const paginationEl = document.getElementById('units-pagination');
  if (!tbody) return;

  renderTableState(tbody, 4, 'Đang tải danh mục đơn vị...');

  try {
    const res = await adminSettingApi.listUnits({
      keyword: state.units.keyword || undefined,
      status: state.units.status || undefined,
      page: state.units.page,
      size: PAGE_SIZE
    });

    state.units.loaded = true;
    const items = res?.result || res?.content || [];
    const meta = res?.meta || null;

    if (items.length === 0) {
      renderTableState(tbody, 4, 'Không tìm thấy đơn vị nào phù hợp.');
      if (summaryEl) summaryEl.textContent = formatSummaryText(meta, state.units.page, 0, 'đơn vị');
      if (paginationEl) paginationEl.replaceChildren();
      return;
    }

    const tpl = document.getElementById('unit-row-template');
    const fragment = document.createDocumentFragment();

    items.forEach((item, idx) => {
      const clone = tpl.content.cloneNode(true);
      const stt = state.units.page * (meta?.size || PAGE_SIZE) + idx + 1;
      clone.querySelector('.row-stt').textContent = String(stt);
      clone.querySelector('.unit-name-cell').textContent = item.unitName || '-';
      applyStatusPill(clone.querySelector('.status-pill'), item.status);

      clone.querySelector('.btn-edit')?.addEventListener('click', () => openUnitModal(item));

      const lockBtn = clone.querySelector('.btn-lock-toggle');
      applyLockButton(lockBtn, item.status);
      lockBtn?.addEventListener('click', () => handleToggleUnitLock(item));

      clone.querySelector('.btn-delete')?.addEventListener('click', () => handleDeleteUnit(item));

      fragment.appendChild(clone);
    });

    tbody.replaceChildren(fragment);
    if (summaryEl) summaryEl.textContent = formatSummaryText(meta, state.units.page, items.length, 'đơn vị');

    renderPagination(paginationEl, meta, {
      onPageChange: async (nextPage) => {
        state.units.page = nextPage;
        await loadUnits();
      }
    });
  } catch (err) {
    renderTableState(tbody, 4, err.message || 'Không thể tải danh mục đơn vị.');
    toast.error(err.message || 'Không thể tải danh mục đơn vị.');
  }
}

function openUnitModal(unitObj) {
  editingUnit = unitObj;
  const titleEl = document.getElementById('unit-modal-title');
  const nameInput = document.getElementById('um-unit-name');

  if (titleEl) titleEl.textContent = unitObj ? 'Cập nhật đơn vị' : 'Thêm đơn vị';
  if (nameInput) nameInput.value = unitObj?.unitName || '';

  openModal('unit-modal');
  nameInput?.focus();
}

async function handleUnitSubmit(e) {
  e.preventDefault();
  const nameInput = document.getElementById('um-unit-name');
  const submitBtn = document.getElementById('unit-modal-submit');
  const unitName = nameInput?.value.trim() || '';

  if (!unitName) {
    toast.warning('Tên đơn vị không được để trống.');
    nameInput?.focus();
    return;
  }

  try {
    submitBtn.disabled = true;
    if (editingUnit) {
      await adminSettingApi.updateUnit(editingUnit.id, { unitName });
      toast.success('Cập nhật đơn vị tính thành công.');
    } else {
      await adminSettingApi.createUnit({ unitName });
      toast.success('Thêm đơn vị tính mới thành công.');
    }
    closeModal('unit-modal');
    await loadUnits();
  } catch (err) {
    toast.error(err.message || 'Không thể lưu đơn vị tính.');
  } finally {
    submitBtn.disabled = false;
  }
}

function handleToggleUnitLock(item) {
  const isLocked = String(item.status).toUpperCase() === 'LOCKED';
  const actionLabel = isLocked ? 'Mở khóa' : 'Khóa';

  showConfirmModal({
    title: `${actionLabel} đơn vị tính`,
    message: isLocked
      ? `Bạn có chắc muốn mở khóa đơn vị "${item.unitName}"?`
      : `Bạn có chắc muốn khóa đơn vị "${item.unitName}"? Hệ thống sẽ không cho phép khóa nếu đang có bảng giá sản phẩm liên kết.`,
    confirmText: actionLabel,
    type: isLocked ? 'success' : 'danger',
    icon: isLocked ? 'unlock' : 'lock',
    onConfirm: async () => {
      try {
        if (isLocked) {
          await adminSettingApi.unlockUnit(item.id);
        } else {
          await adminSettingApi.lockUnit(item.id);
        }
        toast.success(`${actionLabel} đơn vị tính thành công.`);
        await loadUnits();
      } catch (err) {
        toast.error(err.message || `Không thể ${actionLabel.toLowerCase()} đơn vị tính.`);
      }
    }
  });
}

function handleDeleteUnit(item) {
  showConfirmModal({
    title: 'Xóa đơn vị tính',
    message: `Bạn có chắc muốn xóa đơn vị "${item.unitName}"? Hệ thống sẽ chặn nếu đang có bảng giá sản phẩm liên kết.`,
    confirmText: 'Xóa',
    type: 'danger',
    icon: 'trash',
    onConfirm: async () => {
      try {
        await adminSettingApi.deleteUnit(item.id);
        toast.success('Đã xóa đơn vị tính thành công.');
        await loadUnits();
      } catch (err) {
        toast.error(err.message || 'Không thể xóa đơn vị tính.');
      }
    }
  });
}

/* ==========================================================================
   TAB 4: THÔNG SỐ KỸ THUẬT (SYSTEM SETTINGS)
   ========================================================================== */

function initSettingEvents() {
  const keywordInput = document.getElementById('settings-keyword');
  const resetBtn = document.getElementById('settings-reset-btn');
  const filterForm = document.getElementById('settings-filter-form');

  filterForm?.addEventListener('submit', (e) => {
    e.preventDefault();
    state.settings.keyword = keywordInput?.value.trim().toLowerCase() || '';
    renderSettingsTable();
  });

  keywordInput?.addEventListener('input', () => {
    state.settings.keyword = keywordInput.value.trim().toLowerCase();
    renderSettingsTable();
  });

  resetBtn?.addEventListener('click', () => {
    if (keywordInput) keywordInput.value = '';
    state.settings.keyword = '';
    renderSettingsTable();
  });

  const modal = document.getElementById('setting-modal');
  document.getElementById('setting-modal-close')?.addEventListener('click', () => closeModal('setting-modal'));
  document.getElementById('setting-modal-cancel')?.addEventListener('click', () => closeModal('setting-modal'));
  modal?.addEventListener('click', (e) => {
    if (e.target === modal) closeModal('setting-modal');
  });

  document.getElementById('setting-modal-form')?.addEventListener('submit', handleSettingSubmit);
}

async function loadSettings() {
  const tbody = document.getElementById('settings-tbody');
  if (!tbody) return;

  renderTableState(tbody, 6, 'Đang tải danh sách thông số kỹ thuật...');

  try {
    const items = await adminSettingApi.listSettings();
    state.settings.items = Array.isArray(items) ? items : [];
    state.settings.loaded = true;
    renderSettingsTable();
  } catch (err) {
    renderTableState(tbody, 6, err.message || 'Không thể tải danh sách thông số kỹ thuật.');
    toast.error(err.message || 'Không thể tải danh sách thông số kỹ thuật.');
  }
}

function renderSettingsTable() {
  const tbody = document.getElementById('settings-tbody');
  const summaryEl = document.getElementById('settings-summary');
  if (!tbody) return;

  const q = state.settings.keyword;
  const filtered = state.settings.items.filter(item => {
    if (!q) return true;
    const viKey = translateSettingKey(item.key).toLowerCase();
    const rawKey = String(item.key || '').toLowerCase();
    const desc = String(item.description || '').toLowerCase();
    return viKey.includes(q) || rawKey.includes(q) || desc.includes(q);
  });

  if (filtered.length === 0) {
    renderTableState(tbody, 6, 'Không tìm thấy thông số kỹ thuật nào phù hợp.');
    if (summaryEl) summaryEl.textContent = 'Không có thông số nào';
    return;
  }

  const tpl = document.getElementById('setting-row-template');
  const fragment = document.createDocumentFragment();

  filtered.forEach((item, idx) => {
    const clone = tpl.content.cloneNode(true);
    clone.querySelector('.row-stt').textContent = String(idx + 1);
    clone.querySelector('.setting-key-cell').textContent = translateSettingKey(item.key);
    clone.querySelector('.setting-value-cell').textContent = item.value ?? '-';
    clone.querySelector('.setting-type-badge').textContent = translateSettingDataType(item.dataType);
    clone.querySelector('.setting-desc-cell').textContent = item.description || '-';

    clone.querySelector('.btn-edit')?.addEventListener('click', () => openSettingModal(item));
    fragment.appendChild(clone);
  });

  tbody.replaceChildren(fragment);
  if (summaryEl) {
    summaryEl.textContent = `Hiển thị ${filtered.length} / ${state.settings.items.length} thông số kỹ thuật`;
  }
}

function openSettingModal(settingObj) {
  editingSetting = settingObj;
  const keyDisplay = document.getElementById('sm-key-display');
  const typeDisplay = document.getElementById('sm-type-display');
  const descDisplay = document.getElementById('sm-desc-display');
  const valueInput = document.getElementById('sm-value-input');
  const boolSelect = document.getElementById('sm-value-boolean');

  if (keyDisplay) keyDisplay.textContent = translateSettingKey(settingObj.key);
  if (typeDisplay) typeDisplay.textContent = translateSettingDataType(settingObj.dataType);
  if (descDisplay) descDisplay.textContent = settingObj.description || '-';

  const isBool = String(settingObj.dataType || '').toUpperCase() === 'BOOLEAN';
  valueInput?.classList.toggle('hidden', isBool);
  boolSelect?.classList.toggle('hidden', !isBool);

  if (isBool && boolSelect) {
    boolSelect.value = String(settingObj.value).toLowerCase() === 'true' ? 'true' : 'false';
  } else if (valueInput) {
    valueInput.value = settingObj.value ?? '';
  }

  openModal('setting-modal');
  (isBool ? boolSelect : valueInput)?.focus();
}

async function handleSettingSubmit(e) {
  e.preventDefault();
  if (!editingSetting) return;

  const submitBtn = document.getElementById('setting-modal-submit');
  const isBool = String(editingSetting.dataType || '').toUpperCase() === 'BOOLEAN';
  const valueInput = document.getElementById('sm-value-input');
  const boolSelect = document.getElementById('sm-value-boolean');

  const newValue = isBool ? boolSelect?.value : (valueInput?.value.trim() || '');
  if (!newValue) {
    toast.warning('Giá trị cấu hình không được để trống.');
    valueInput?.focus();
    return;
  }

  try {
    submitBtn.disabled = true;
    await adminSettingApi.updateSetting(editingSetting.key, newValue);
    toast.success('Cập nhật thông số kỹ thuật thành công.');
    closeModal('setting-modal');
    await loadSettings();
  } catch (err) {
    toast.error(err.message || 'Không thể cập nhật thông số kỹ thuật.');
  } finally {
    submitBtn.disabled = false;
  }
}

/* ==========================================================================
   TAB 6: CẤU HÌNH KÊNH THÔNG BÁO (NOTIFICATION PLATFORMS)
   ========================================================================== */

function initNotificationPlatformEvents() {
  const refreshBtn = document.getElementById('notifications-refresh-btn');
  refreshBtn?.addEventListener('click', async () => {
    await loadNotificationPlatforms();
  });
}

async function loadNotificationPlatforms() {
  const tbody = document.getElementById('notifications-tbody');
  const summaryEl = document.getElementById('notifications-summary');
  if (!tbody) return;

  renderTableState(tbody, 6, 'Đang tải cấu hình kênh thông báo...');

  try {
    const res = await adminSettingApi.listNotificationPlatforms();
    const items = Array.isArray(res) ? res : (res?.result || []);
    state.notifications.items = items;
    state.notifications.loaded = true;
    renderNotificationPlatformsTable();
    if (summaryEl) {
      summaryEl.textContent = `Tổng cộng ${items.length} kênh thông báo`;
    }
  } catch (err) {
    renderTableState(tbody, 6, err.message || 'Không thể tải cấu hình kênh thông báo.');
    toast.error(err.message || 'Không thể tải cấu hình kênh thông báo.');
  }
}

function renderNotificationPlatformsTable() {
  const tbody = document.getElementById('notifications-tbody');
  if (!tbody) return;

  const items = state.notifications.items || [];
  if (items.length === 0) {
    renderTableState(tbody, 6, 'Chưa có cấu hình kênh thông báo nào.');
    return;
  }

  const tpl = document.getElementById('notification-platform-row-template');
  const fragment = document.createDocumentFragment();

  items.forEach((item, index) => {
    const clone = tpl.content.cloneNode(true);
    const isEnabled = Boolean(item.enabled);

    clone.querySelector('.row-stt').textContent = String(index + 1);
    clone.querySelector('.row-name').textContent = item.name || item.code || '-';
    clone.querySelector('.row-code').textContent = item.code || '-';
    clone.querySelector('.row-desc').textContent = item.description || '-';

    const badge = clone.querySelector('.status-badge');
    badge.textContent = isEnabled ? 'Đang mở' : 'Đã đóng';
    badge.classList.add(isEnabled ? 'status-badge--active' : 'status-badge--locked');

    const toggleBtn = clone.querySelector('.row-toggle-btn');
    toggleBtn.textContent = isEnabled ? 'Tắt' : 'Bật';
    toggleBtn.classList.add(isEnabled ? 'btn--outline' : 'btn--primary');
    toggleBtn.addEventListener('click', () => handleToggleNotificationPlatform(item));

    fragment.appendChild(clone);
  });

  tbody.replaceChildren(fragment);
}

function handleToggleNotificationPlatform(item) {
  const nextEnabled = !Boolean(item.enabled);
  const actionLabel = nextEnabled ? 'Bật' : 'Tắt';

  showConfirmModal({
    title: `${actionLabel} kênh thông báo`,
    message: `Bạn có chắc chắn muốn ${actionLabel.toLowerCase()} kênh thông báo "${item.name}" (${item.code})?`,
    confirmText: actionLabel,
    cancelText: 'Hủy',
    type: nextEnabled ? 'success' : 'danger',
    onConfirm: async () => {
      try {
        await adminSettingApi.updateNotificationPlatform(item.code, { enabled: nextEnabled });
        toast.success(`Đã ${actionLabel.toLowerCase()} kênh thông báo ${item.name}.`);
        await loadNotificationPlatforms();
      } catch (err) {
        toast.error(err.message || `Không thể ${actionLabel.toLowerCase()} kênh thông báo.`);
      }
    }
  });
}

/* ==========================================================================
   TAB 7: THÔNG TIN DOANH NGHIỆP (COMPANY INFO)
   ========================================================================== */

function initCompanyInfoEvents() {
  document.getElementById('company-info-refresh-btn')?.addEventListener('click', () => loadCompanyInfo());
  document.getElementById('company-info-modal-close')?.addEventListener('click', () => closeModal('company-info-modal'));
  document.getElementById('company-info-modal-cancel')?.addEventListener('click', () => closeModal('company-info-modal'));
  document.getElementById('company-info-modal-form')?.addEventListener('submit', handleCompanyInfoSubmit);
}

async function loadCompanyInfo() {
  const tbody = document.getElementById('company-info-tbody');
  const summaryEl = document.getElementById('company-info-summary');
  if (!tbody) return;

  renderTableState(tbody, 6, 'Đang tải thông tin doanh nghiệp...');

  try {
    const res = await infoApi.getAdminInfo();
    const items = Array.isArray(res) ? res : (res?.result || []);
    state.companyInfo.items = items;
    state.companyInfo.loaded = true;
    renderCompanyInfoTable();
    if (summaryEl) {
      summaryEl.textContent = `Tổng cộng ${items.length} mục thông tin doanh nghiệp`;
    }
  } catch (err) {
    renderTableState(tbody, 6, err.message || 'Không thể tải thông tin doanh nghiệp.');
    toast.error(err.message || 'Không thể tải thông tin doanh nghiệp.');
  }
}

function renderCompanyInfoTable() {
  const tbody = document.getElementById('company-info-tbody');
  if (!tbody) return;

  const items = state.companyInfo.items || [];
  if (items.length === 0) {
    renderTableState(tbody, 6, 'Chưa có thông tin doanh nghiệp nào.');
    return;
  }

  const tpl = document.getElementById('company-info-row-template');
  const fragment = document.createDocumentFragment();

  items.forEach((item, index) => {
    const clone = tpl.content.cloneNode(true);
    clone.querySelector('.row-stt').textContent = String(index + 1);
    clone.querySelector('.row-name').textContent = item.name || '-';
    clone.querySelector('.row-value').textContent = item.value || '-';
    clone.querySelector('.row-desc').textContent = item.description || '-';
    clone.querySelector('.row-updated').textContent = item.updateDate ? formatDateTime(item.updateDate) : '-';

    clone.querySelector('.row-edit-btn')?.addEventListener('click', () => openCompanyInfoModal(item));
    fragment.appendChild(clone);
  });

  tbody.replaceChildren(fragment);
}

function openCompanyInfoModal(item) {
  editingCompanyInfo = item;
  const nameDisplay = document.getElementById('cim-name-display');
  const valueInput = document.getElementById('cim-value-input');
  const descInput = document.getElementById('cim-desc-input');

  if (nameDisplay) nameDisplay.textContent = item.name || '-';
  if (valueInput) valueInput.value = item.value || '';
  if (descInput) descInput.value = item.description || '';

  openModal('company-info-modal');
}

async function handleCompanyInfoSubmit(e) {
  e.preventDefault();
  if (!editingCompanyInfo) return;

  const valueInput = document.getElementById('cim-value-input');
  const descInput = document.getElementById('cim-desc-input');
  const submitBtn = document.getElementById('company-info-modal-submit');

  const newValue = valueInput?.value.trim() || '';
  const newDesc = descInput?.value.trim() || '';

  if (!newValue) {
    toast.warning('Giá trị thông tin không được để trống.');
    valueInput?.focus();
    return;
  }

  try {
    if (submitBtn) submitBtn.disabled = true;
    await infoApi.updateAdminInfo(editingCompanyInfo.id, {
      value: newValue,
      description: newDesc
    });
    toast.success('Cập nhật thông tin doanh nghiệp thành công.');
    closeModal('company-info-modal');
    await loadCompanyInfo();
  } catch (err) {
    toast.error(err.message || 'Không thể cập nhật thông tin doanh nghiệp.');
  } finally {
    if (submitBtn) submitBtn.disabled = false;
  }
}
