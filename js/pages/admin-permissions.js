/**
 * admin-permissions.js — Module Quản lý Phân quyền Vai trò (Tab Quyền hạn trong Cài đặt Admin)
 * Nạp động danh sách vai trò (GET /admin/roles) và danh mục quyền hạn (GET /admin/permissions) từ Backend,
 * hỗ trợ tìm kiếm, lọc theo phân hệ và cập nhật replace-all quyền hạn cho từng vai trò.
 */

import { adminSettingApi } from '../api/admin-setting.api.js';
import { toast } from '../components/toast.js';
import { showConfirmModal } from '../components/confirm-modal.js';
import { debounce } from '../utils/debounce.js';
import { invalidateFeatureFlagsCache } from '../utils/feature-flags.js';
import {
  translatePermission,
  translatePermissionModule,
  translateRole
} from '../utils/i18n.js';

const ADMIN_CRITICAL_PERMISSIONS = new Set([
  'ROLE_VIEW_ALL',
  'PERMISSION_VIEW_ALL',
  'ROLE_PERMISSION_VIEW',
  'ROLE_PERMISSION_UPDATE'
]);

const permState = {
  initialized: false,
  catalogLoaded: false,
  loading: false,
  saving: false,
  roles: [],
  catalogByModule: [],
  knownPermissionNames: new Set(),
  permissionMetaByName: new Map(),
  selectedRoleId: null,
  keyword: '',
  moduleFilter: '',
  originalPermissions: new Set(),
  draftPermissions: new Set(),
  extraPermissions: []
};

/**
 * Khởi tạo các sự kiện UI cho tab Quyền hạn (gọi 1 lần khi trang tải).
 */
export function initPermissionsTab() {
  if (permState.initialized) return;
  permState.initialized = true;

  const keywordInput = document.getElementById('perm-keyword');
  const moduleSelect = document.getElementById('perm-module-filter');
  const resetBtn = document.getElementById('perm-reset-filter-btn');
  const filterForm = document.getElementById('perm-filter-form');
  const quickPriceToggle = document.getElementById('perm-quick-price-toggle');
  const quickOrderingToggle = document.getElementById('perm-quick-ordering-toggle');
  const revertBtn = document.getElementById('perm-revert-btn');
  const saveBtn = document.getElementById('perm-save-btn');

  filterForm?.addEventListener('submit', event => {
    event.preventDefault();
    permState.keyword = keywordInput?.value.trim() || '';
    renderPermissionModules();
  });

  keywordInput?.addEventListener('input', debounce(() => {
    permState.keyword = keywordInput.value.trim();
    renderPermissionModules();
  }, 200));

  moduleSelect?.addEventListener('change', () => {
    permState.moduleFilter = moduleSelect.value;
    renderPermissionModules();
  });

  resetBtn?.addEventListener('click', () => {
    permState.keyword = '';
    permState.moduleFilter = '';
    if (keywordInput) keywordInput.value = '';
    if (moduleSelect) moduleSelect.value = '';
    renderPermissionModules();
  });

  quickPriceToggle?.addEventListener('change', () => {
    handleQuickPermissionAutoSave('PRODUCT_PRICE_VIEW', quickPriceToggle.checked, quickPriceToggle);
  });

  quickOrderingToggle?.addEventListener('change', () => {
    handleQuickPermissionAutoSave('ONLINE_ORDERING', quickOrderingToggle.checked, quickOrderingToggle);
  });

  revertBtn?.addEventListener('click', () => {
    permState.draftPermissions = new Set(permState.originalPermissions);
    enforceAdminCriticalPermissions(permState.draftPermissions);
    renderAll();
    toast.info('Đã hoàn tác về danh sách quyền hiện tại trên hệ thống.');
  });

  saveBtn?.addEventListener('click', handleSavePermissions);
}

/**
 * Nạp danh sách vai trò + danh mục toàn bộ quyền hạn từ Backend,
 * sau đó tải quyền đang bật của vai trò đầu tiên.
 */
export async function loadPermissionsTab() {
  if (!permState.catalogLoaded) {
    permState.loading = true;
    showStateBox('Đang tải danh sách vai trò và danh mục quyền hạn từ máy chủ...');

    try {
      const [rolesRes, permissionsRes] = await Promise.all([
        adminSettingApi.listRoles(),
        adminSettingApi.listPermissions()
      ]);

      permState.roles = Array.isArray(rolesRes) ? rolesRes : [];
      buildPermissionCatalog(Array.isArray(permissionsRes) ? permissionsRes : []);
      renderRoleSelector();
      populateModuleFilterOptions();

      permState.catalogLoaded = true;
      permState.selectedRoleId = permState.roles[0]?.id ?? null;
    } catch (err) {
      permState.loading = false;
      showStateBox(err.message || 'Không thể tải danh sách vai trò và quyền hạn từ máy chủ.');
      toast.error(err.message || 'Không thể tải dữ liệu phân quyền.');
      return;
    }
  }

  if (permState.selectedRoleId != null) {
    await loadRolePermissions(permState.selectedRoleId);
  } else {
    permState.loading = false;
    showStateBox('Hệ thống chưa có vai trò nào được cấu hình.');
  }
}

function buildPermissionCatalog(permissionsList) {
  const moduleMap = new Map();
  permState.knownPermissionNames.clear();
  permState.permissionMetaByName.clear();

  for (const item of permissionsList) {
    if (!item?.permissionName) continue;
    const moduleKey = item.module || 'OTHER';
    permState.knownPermissionNames.add(item.permissionName);
    permState.permissionMetaByName.set(item.permissionName, item);

    if (!moduleMap.has(moduleKey)) {
      moduleMap.set(moduleKey, []);
    }
    moduleMap.get(moduleKey).push(item.permissionName);
  }

  permState.catalogByModule = Array.from(moduleMap.entries()).map(([module, permissions]) => ({
    module,
    permissions
  }));
}

function renderRoleSelector() {
  const container = document.getElementById('perm-role-selector');
  const tpl = document.getElementById('perm-role-btn-template');
  if (!container || !tpl) return;

  const fragment = document.createDocumentFragment();
  for (const role of permState.roles) {
    const clone = tpl.content.cloneNode(true);
    const btn = clone.querySelector('.perm-role-btn');
    const nameEl = clone.querySelector('.perm-role-btn__name');
    const codeEl = clone.querySelector('.perm-role-btn__code');
    const descEl = clone.querySelector('.perm-role-btn__desc');

    btn.dataset.roleId = String(role.id);
    btn.dataset.roleCode = String(role.roleCode || '');
    nameEl.textContent = role.roleName || translateRole(role.roleCode);
    codeEl.textContent = role.roleCode || '';
    descEl.textContent = role.description || '';

    btn.addEventListener('click', () => handleRoleSwitch(role.id));
    fragment.appendChild(clone);
  }

  container.replaceChildren(fragment);
}

async function handleRoleSwitch(nextRoleId) {
  if (!nextRoleId || nextRoleId === permState.selectedRoleId || permState.loading || permState.saving) {
    return;
  }

  if (hasUnsavedChanges()) {
    showConfirmModal({
      title: 'Chưa lưu thay đổi phân quyền',
      message: 'Bạn có thay đổi quyền hạn chưa được lưu. Chuyển vai trò sẽ hủy các thay đổi hiện tại. Bạn có muốn tiếp tục?',
      confirmText: 'Chuyển vai trò',
      cancelText: 'Ở lại',
      type: 'danger',
      icon: 'restore',
      onConfirm: async () => {
        await loadRolePermissions(nextRoleId);
      }
    });
    return;
  }

  await loadRolePermissions(nextRoleId);
}

function populateModuleFilterOptions() {
  const select = document.getElementById('perm-module-filter');
  if (!select) return;

  const defaultOption = document.createElement('option');
  defaultOption.value = '';
  defaultOption.textContent = 'Tất cả phân hệ';

  const fragment = document.createDocumentFragment();
  fragment.appendChild(defaultOption);

  for (const group of permState.catalogByModule) {
    const opt = document.createElement('option');
    opt.value = group.module;
    opt.textContent = translatePermissionModule(group.module);
    fragment.appendChild(opt);
  }
  select.replaceChildren(fragment);
}

async function loadRolePermissions(roleId) {
  permState.selectedRoleId = roleId;
  permState.loading = true;
  updateRoleSelectorActiveState();
  updateRoleBanners();
  showStateBox('Đang tải danh sách quyền hạn...');

  try {
    const data = await adminSettingApi.getRolePermissions(roleId);
    const serverPermissions = Array.isArray(data?.permissions) ? data.permissions : [];

    permState.extraPermissions = serverPermissions.filter(p => !permState.knownPermissionNames.has(p));
    permState.originalPermissions = new Set(serverPermissions);
    permState.draftPermissions = new Set(serverPermissions);
    enforceAdminCriticalPermissions(permState.draftPermissions);

    hideStateBox();
    renderAll();
  } catch (err) {
    showStateBox(err.message || 'Không thể tải danh sách quyền hạn của vai trò.');
    toast.error(err.message || 'Không thể tải danh sách quyền hạn.');
  } finally {
    permState.loading = false;
  }
}

function getSelectedRole() {
  return permState.roles.find(r => r.id === permState.selectedRoleId) || null;
}

function isAdminRole() {
  return String(getSelectedRole()?.roleCode || '').toUpperCase() === 'ADMIN';
}

function enforceAdminCriticalPermissions(targetSet) {
  if (!isAdminRole()) return;
  for (const perm of ADMIN_CRITICAL_PERMISSIONS) {
    if (permState.knownPermissionNames.has(perm)) {
      targetSet.add(perm);
    }
  }
}

function hasUnsavedChanges() {
  if (permState.originalPermissions.size !== permState.draftPermissions.size) {
    return true;
  }
  for (const perm of permState.originalPermissions) {
    if (!permState.draftPermissions.has(perm)) {
      return true;
    }
  }
  return false;
}

function togglePermission(permName, checked) {
  if (isAdminRole() && ADMIN_CRITICAL_PERMISSIONS.has(permName) && !checked) {
    toast.warning('Không thể gỡ quyền quản trị phân quyền cốt lõi khỏi vai trò Quản trị viên.');
    renderAll();
    return;
  }

  if (checked) {
    permState.draftPermissions.add(permName);
  } else {
    permState.draftPermissions.delete(permName);
  }
  renderAll();
}

function toggleModulePermissions(modulePermissions, enableAll) {
  for (const permName of modulePermissions) {
    if (!enableAll && isAdminRole() && ADMIN_CRITICAL_PERMISSIONS.has(permName)) {
      continue;
    }
    if (enableAll) {
      permState.draftPermissions.add(permName);
    } else {
      permState.draftPermissions.delete(permName);
    }
  }
  renderAll();
}

function renderAll() {
  updateRoleSelectorActiveState();
  updateRoleBanners();
  renderPermissionModules();
  updateSummaryAndFooter();
}

function updateRoleSelectorActiveState() {
  const roleSelector = document.getElementById('perm-role-selector');
  if (!roleSelector) return;

  roleSelector.querySelectorAll('.perm-role-btn[data-role-id]').forEach(btn => {
    const isActive = Number(btn.dataset.roleId) === permState.selectedRoleId;
    btn.classList.toggle('perm-role-btn--active', isActive);
    btn.setAttribute('aria-selected', isActive ? 'true' : 'false');
  });
}

function updateRoleBanners() {
  const adminNotice = document.getElementById('perm-admin-lock-notice');
  const customerCallout = document.getElementById('perm-customer-price-callout');
  const quickToggle = document.getElementById('perm-quick-price-toggle');
  const quickLabel = document.getElementById('perm-quick-price-label');
  const orderingCallout = document.getElementById('perm-customer-ordering-callout');
  const quickOrderingToggle = document.getElementById('perm-quick-ordering-toggle');
  const quickOrderingLabel = document.getElementById('perm-quick-ordering-label');

  const roleCode = String(getSelectedRole()?.roleCode || '').toUpperCase();
  adminNotice?.classList.toggle('hidden', roleCode !== 'ADMIN');
  customerCallout?.classList.toggle('hidden', roleCode !== 'CUSTOMER');
  orderingCallout?.classList.toggle('hidden', roleCode !== 'CUSTOMER');

  if (roleCode === 'CUSTOMER' && quickToggle && quickLabel) {
    const enabled = permState.draftPermissions.has('PRODUCT_PRICE_VIEW');
    quickToggle.checked = enabled;
    quickLabel.textContent = enabled ? 'Đang bật' : 'Đang tắt';
  }

  if (roleCode === 'CUSTOMER' && quickOrderingToggle && quickOrderingLabel) {
    const orderingEnabled = permState.draftPermissions.has('ONLINE_ORDERING');
    quickOrderingToggle.checked = orderingEnabled;
    quickOrderingLabel.textContent = orderingEnabled ? 'Đang bật' : 'Đang tắt';
  }
}

function getEffectiveCatalog() {
  if (!permState.extraPermissions.length) {
    return permState.catalogByModule;
  }
  return [
    ...permState.catalogByModule,
    {
      module: 'OTHER',
      permissions: permState.extraPermissions
    }
  ];
}

function getPermissionDisplayLabel(permName) {
  const translated = translatePermission(permName);
  if (translated !== permName) {
    return translated;
  }
  const meta = permState.permissionMetaByName.get(permName);
  return meta?.description || permName;
}

function renderPermissionModules() {
  const container = document.getElementById('perm-modules-container');
  const moduleTpl = document.getElementById('permission-module-template');
  const itemTpl = document.getElementById('permission-item-template');
  if (!container || !moduleTpl || !itemTpl) return;

  const keywordLower = permState.keyword.toLowerCase();
  const catalog = getEffectiveCatalog();
  const fragment = document.createDocumentFragment();
  let visibleModulesCount = 0;

  for (const group of catalog) {
    if (permState.moduleFilter && group.module !== permState.moduleFilter) {
      continue;
    }

    const filteredPerms = group.permissions.filter(permName => {
      if (!keywordLower) return true;
      const label = getPermissionDisplayLabel(permName).toLowerCase();
      return permName.toLowerCase().includes(keywordLower) || label.includes(keywordLower);
    });

    if (filteredPerms.length === 0) continue;

    visibleModulesCount += 1;
    const modClone = moduleTpl.content.cloneNode(true);
    const titleEl = modClone.querySelector('.perm-module-card__title');
    const countEl = modClone.querySelector('.perm-module-card__count');
    const toggleBtn = modClone.querySelector('.perm-module-toggle-btn');
    const gridEl = modClone.querySelector('.perm-grid');

    const moduleTitle = group.module === 'OTHER'
      ? 'Quyền khác'
      : translatePermissionModule(group.module);
    const checkedInGroup = filteredPerms.filter(p => permState.draftPermissions.has(p)).length;
    const allChecked = checkedInGroup === filteredPerms.length;

    titleEl.textContent = moduleTitle;
    countEl.textContent = `${checkedInGroup} / ${filteredPerms.length}`;
    toggleBtn.textContent = allChecked ? 'Bỏ chọn nhóm' : 'Chọn cả nhóm';
    toggleBtn.addEventListener('click', () => {
      toggleModulePermissions(filteredPerms, !allChecked);
    });

    for (const permName of filteredPerms) {
      const itemClone = itemTpl.content.cloneNode(true);
      const labelWrap = itemClone.querySelector('.perm-item');
      const checkbox = itemClone.querySelector('.perm-item__checkbox');
      const labelText = itemClone.querySelector('.perm-item__label');
      const codeEl = itemClone.querySelector('.perm-item__code');
      const lockTag = itemClone.querySelector('.perm-item__lock-tag');

      const isChecked = permState.draftPermissions.has(permName);
      const isLockedCritical = isAdminRole() && ADMIN_CRITICAL_PERMISSIONS.has(permName);

      checkbox.checked = isChecked;
      checkbox.disabled = isLockedCritical;
      labelText.textContent = getPermissionDisplayLabel(permName);
      codeEl.textContent = permName;

      labelWrap.classList.toggle('perm-item--checked', isChecked);
      labelWrap.classList.toggle('perm-item--locked', isLockedCritical);
      lockTag.classList.toggle('hidden', !isLockedCritical);

      if (isLockedCritical) {
        labelWrap.title = 'Quyền cốt lõi được bảo vệ để tránh Admin tự khóa hệ thống';
      } else {
        checkbox.addEventListener('change', () => {
          togglePermission(permName, checkbox.checked);
        });
      }

      gridEl.appendChild(itemClone);
    }

    fragment.appendChild(modClone);
  }

  container.replaceChildren(fragment);

  if (!permState.loading) {
    if (visibleModulesCount === 0) {
      showStateBox('Không tìm thấy quyền hạn nào khớp với từ khóa hoặc bộ lọc.');
    } else {
      hideStateBox();
    }
  }
}

function updateSummaryAndFooter() {
  const badge = document.getElementById('perm-active-count-badge');
  const unsavedEl = document.getElementById('perm-unsaved-info');
  const revertBtn = document.getElementById('perm-revert-btn');
  const saveBtn = document.getElementById('perm-save-btn');

  const totalKnown = permState.knownPermissionNames.size + permState.extraPermissions.length;
  const activeCount = permState.draftPermissions.size;
  if (badge) {
    badge.textContent = `${activeCount} / ${totalKnown} quyền đang bật`;
  }

  const dirty = hasUnsavedChanges();
  if (unsavedEl) {
    unsavedEl.classList.toggle('perm-footer-bar__status--dirty', dirty);
    if (!dirty) {
      unsavedEl.textContent = 'Chưa có thay đổi nào';
    } else {
      const added = [...permState.draftPermissions].filter(p => !permState.originalPermissions.has(p)).length;
      const removed = [...permState.originalPermissions].filter(p => !permState.draftPermissions.has(p)).length;
      unsavedEl.textContent = `Có thay đổi chưa lưu (+${added} thêm, -${removed} gỡ)`;
    }
  }

  if (revertBtn) revertBtn.disabled = !dirty || permState.saving || permState.loading;
  if (saveBtn) saveBtn.disabled = !dirty || permState.saving || permState.loading;
}

async function handleQuickPermissionAutoSave(permissionName, enabled, toggleEl) {
  if (permState.saving || permState.loading || permState.selectedRoleId == null) {
    if (toggleEl) toggleEl.checked = !enabled;
    return;
  }

  const nextPermissions = new Set(permState.originalPermissions);
  if (enabled) {
    nextPermissions.add(permissionName);
  } else {
    nextPermissions.delete(permissionName);
  }

  permState.saving = true;
  if (toggleEl) toggleEl.disabled = true;
  updateSummaryAndFooter();

  try {
    const finalPermissions = Array.from(nextPermissions);
    const response = await adminSettingApi.updateRolePermissions(permState.selectedRoleId, finalPermissions);
    const savedList = Array.isArray(response?.permissions) ? response.permissions : finalPermissions;

    permState.originalPermissions = new Set(savedList);
    if (enabled) {
      permState.draftPermissions.add(permissionName);
    } else {
      permState.draftPermissions.delete(permissionName);
    }
    enforceAdminCriticalPermissions(permState.draftPermissions);
    invalidateFeatureFlagsCache();

    renderAll();
    toast.success(`Đã ${enabled ? 'bật' : 'tắt'} "${translatePermission(permissionName)}" thành công.`);
  } catch (err) {
    if (toggleEl) toggleEl.checked = !enabled;
    renderAll();
    toast.error(err.message || 'Không thể tự động lưu thay đổi quyền hạn.');
  } finally {
    permState.saving = false;
    if (toggleEl) toggleEl.disabled = false;
    updateSummaryAndFooter();
  }
}

function handleSavePermissions() {
  if (permState.saving || !hasUnsavedChanges()) return;

  const roleInfo = getSelectedRole();
  const roleLabel = roleInfo?.roleName || translateRole(roleInfo?.roleCode) || `Vai trò #${permState.selectedRoleId}`;
  const finalPermissions = Array.from(permState.draftPermissions);

  showConfirmModal({
    title: `Lưu quyền hạn cho ${roleLabel}`,
    message: `Hệ thống sẽ thay thế toàn bộ quyền cũ bằng ${finalPermissions.length} quyền mới cho vai trò ${roleLabel} và cập nhật hiệu lực tức thì. Bạn có chắc chắn muốn lưu?`,
    confirmText: 'Xác nhận lưu',
    cancelText: 'Hủy',
    type: 'primary',
    icon: 'restore',
    onConfirm: async () => {
      const saveBtn = document.getElementById('perm-save-btn');
      permState.saving = true;
      updateSummaryAndFooter();
      if (saveBtn) saveBtn.textContent = 'Đang lưu...';

      try {
        const response = await adminSettingApi.updateRolePermissions(permState.selectedRoleId, finalPermissions);
        const savedList = Array.isArray(response?.permissions) ? response.permissions : finalPermissions;

        // Replace danh sách cũ bằng danh sách mới sau khi lưu thành công
        permState.originalPermissions = new Set(savedList);
        permState.draftPermissions = new Set(savedList);
        enforceAdminCriticalPermissions(permState.draftPermissions);
        invalidateFeatureFlagsCache();

        renderAll();
        toast.success(`Đã cập nhật quyền hạn cho vai trò ${roleLabel} thành công.`);
      } catch (err) {
        toast.error(err.message || 'Không thể cập nhật quyền hạn vai trò.');
      } finally {
        permState.saving = false;
        if (saveBtn) saveBtn.textContent = 'Lưu thay đổi';
        updateSummaryAndFooter();
      }
    }
  });
}

function showStateBox(message) {
  const box = document.getElementById('perm-state-box');
  if (!box) return;
  box.textContent = message;
  box.classList.remove('hidden');
}

function hideStateBox() {
  const box = document.getElementById('perm-state-box');
  if (!box) return;
  box.classList.add('hidden');
}
