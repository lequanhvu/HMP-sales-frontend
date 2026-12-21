/**
 * role-order-create.js — Controller Trang Tạo Đơn Hàng Hộ Khách (Admin & Manager)
 */

import { initCommonLayout } from '../components/component-loader.js';
import { requireStaffAuth } from '../auth/auth.guard.js';
import { adminUserApi } from '../api/admin-user.api.js';
import { managerUserApi } from '../api/manager-user.api.js';
import { orderApi } from '../api/order.api.js';
import { formatVnd } from '../utils/format.js';
import { debounce } from '../utils/debounce.js';
import { toast } from '../components/toast.js';

const STORAGE_KEY = 'hmp_staff_cart_checkout_items';

let currentStaff = null;
let staffRole = 'MANAGER';
let selectedCustomer = null;
let checkoutItems = [];
let suggestionSeq = 0;
let activeSuggestionIdx = -1;
let currentSuggestions = [];

document.addEventListener('DOMContentLoaded', async () => {
  await initCommonLayout();
  currentStaff = await requireStaffAuth();
  if (!currentStaff) return;

  staffRole = String(currentStaff.role || 'MANAGER').toUpperCase();
  renderCreatorInfo();
  loadCheckoutItems();
  initCustomerAutocomplete();
  initFormSubmit();
});

function getUserApi() {
  return staffRole === 'ADMIN' ? adminUserApi : managerUserApi;
}

function renderCreatorInfo() {
  const nameEl = document.getElementById('oc-creator-name');
  const emailEl = document.getElementById('oc-creator-email');
  const roleEl = document.getElementById('oc-creator-role');

  if (nameEl) nameEl.textContent = currentStaff.fullName || currentStaff.email || 'Nhân viên';
  if (emailEl) emailEl.textContent = currentStaff.email || '';
  if (roleEl) roleEl.textContent = staffRole === 'ADMIN' ? 'Quản trị viên' : 'Quản lý';
}

function loadCheckoutItems() {
  const emptyEl = document.getElementById('oc-empty-state');
  const formEl = document.getElementById('oc-create-form');
  const listEl = document.getElementById('oc-items-list');
  const countEl = document.getElementById('oc-items-count');
  const subtotalEl = document.getElementById('oc-subtotal-display');

  try {
    const raw = sessionStorage.getItem(STORAGE_KEY);
    checkoutItems = raw ? JSON.parse(raw) : [];
  } catch {
    checkoutItems = [];
  }

  if (!Array.isArray(checkoutItems) || checkoutItems.length === 0) {
    emptyEl?.classList.remove('hidden');
    formEl?.classList.add('hidden');
    return;
  }

  emptyEl?.classList.add('hidden');
  formEl?.classList.remove('hidden');
  if (countEl) countEl.textContent = String(checkoutItems.length);

  const tpl = document.getElementById('oc-order-item-tpl');
  const fragment = document.createDocumentFragment();
  let subtotal = 0;
  let allPriced = true;

  checkoutItems.forEach(item => {
    const clone = tpl.content.cloneNode(true);
    clone.querySelector('.oc-item-row__name').textContent = item.productName || 'Sản phẩm';

    const specs = [];
    if (item.variantName || item.variantCode) specs.push(item.variantName || item.variantCode);
    if (item.colorName) specs.push(`Màu: ${item.colorName}`);
    if (item.size) specs.push(`Dài: ${item.size}m`);
    if (item.dimensions) specs.push(`Quy cách: ${item.dimensions}`);
    specs.push(`SL: ${item.quantity || 1}`);
    clone.querySelector('.oc-item-row__specs').textContent = specs.join(' • ');

    const unitEl = clone.querySelector('.oc-item-row__unit');
    const totalEl = clone.querySelector('.oc-item-row__total');
    if (item.unitPrice != null && item.totalPrice != null) {
      unitEl.textContent = `${formatVnd(item.unitPrice)}${item.unitName ? ` / ${item.unitName}` : ''}`;
      totalEl.textContent = formatVnd(item.totalPrice);
      subtotal += Number(item.totalPrice) || 0;
    } else {
      allPriced = false;
      unitEl.textContent = 'Chưa có đơn giá';
      totalEl.textContent = 'Chờ tính giá';
    }

    fragment.appendChild(clone);
  });

  listEl?.replaceChildren(fragment);
  if (subtotalEl) {
    subtotalEl.textContent = allPriced ? formatVnd(subtotal) : `${formatVnd(subtotal)} (tạm tính)`;
  }
}

function initCustomerAutocomplete() {
  const input = document.getElementById('oc-customer-search');
  const dropdown = document.getElementById('oc-customer-suggestions');
  const clearBtn = document.getElementById('oc-clear-customer-btn');
  const savedAddrSelect = document.getElementById('oc-saved-address-select');
  if (!input || !dropdown) return;

  const fetchSuggestions = debounce(async (rawVal) => {
    const term = rawVal.trim();
    const isNumeric = /^\d+$/.test(term);
    if (!term || (!isNumeric && term.length < 2)) {
      hideSuggestions();
      return;
    }

    const reqId = ++suggestionSeq;
    try {
      const items = await getUserApi().getUserSuggestions(term, 7, 'CUSTOMER');
      if (reqId !== suggestionSeq) return;
      renderSuggestions(Array.isArray(items) ? items.slice(0, 7) : []);
    } catch {
      if (reqId === suggestionSeq) hideSuggestions();
    }
  }, 250);

  input.addEventListener('input', () => {
    fetchSuggestions(input.value);
  });

  input.addEventListener('keydown', (e) => {
    if (dropdown.classList.contains('hidden') || currentSuggestions.length === 0) {
      if (e.key === 'Escape') hideSuggestions();
      return;
    }

    if (e.key === 'ArrowDown') {
      e.preventDefault();
      activeSuggestionIdx = (activeSuggestionIdx + 1) % currentSuggestions.length;
      updateActiveSuggestion();
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      activeSuggestionIdx = activeSuggestionIdx <= 0 ? currentSuggestions.length - 1 : activeSuggestionIdx - 1;
      updateActiveSuggestion();
    } else if (e.key === 'Enter' && activeSuggestionIdx >= 0) {
      e.preventDefault();
      selectCustomer(currentSuggestions[activeSuggestionIdx]);
    } else if (e.key === 'Escape') {
      hideSuggestions();
    }
  });

  document.addEventListener('click', (e) => {
    if (!e.target.closest('.oc-autocomplete')) {
      hideSuggestions();
    }
  });

  clearBtn?.addEventListener('click', () => {
    selectedCustomer = null;
    document.getElementById('oc-selected-customer-box')?.classList.add('hidden');
    document.getElementById('oc-saved-address-group')?.classList.add('hidden');
    input.classList.remove('hidden');
    input.value = '';
    input.focus();
  });

  savedAddrSelect?.addEventListener('change', () => {
    const addrInput = document.getElementById('oc-shipping-address');
    if (addrInput && savedAddrSelect.value) {
      addrInput.value = savedAddrSelect.value;
    }
  });
}

function renderSuggestions(items) {
  const input = document.getElementById('oc-customer-search');
  const dropdown = document.getElementById('oc-customer-suggestions');
  if (!dropdown) return;

  currentSuggestions = items;
  activeSuggestionIdx = -1;
  dropdown.replaceChildren();

  if (items.length === 0) {
    const emptyTpl = document.getElementById('oc-customer-empty-tpl');
    if (emptyTpl) dropdown.appendChild(emptyTpl.content.cloneNode(true));
    dropdown.classList.remove('hidden');
    input?.setAttribute('aria-expanded', 'true');
    return;
  }

  const tpl = document.getElementById('oc-customer-suggestion-tpl');
  const fragment = document.createDocumentFragment();

  items.forEach((u, idx) => {
    const clone = tpl.content.cloneNode(true);
    const li = clone.querySelector('.oc-suggestion-item');
    clone.querySelector('.oc-suggestion-item__name').textContent = u.fullName || u.email || 'Khách hàng';

    const metaParts = [];
    metaParts.push(u.phone ? `SĐT: ${u.phone}` : 'Chưa có SĐT');
    if (u.email) metaParts.push(`Email: ${u.email}`);
    clone.querySelector('.oc-suggestion-item__meta').textContent = metaParts.join(' • ');

    li.addEventListener('mouseenter', () => {
      activeSuggestionIdx = idx;
      updateActiveSuggestion();
    });
    li.addEventListener('click', () => selectCustomer(u));
    fragment.appendChild(clone);
  });

  dropdown.appendChild(fragment);
  dropdown.classList.remove('hidden');
  input?.setAttribute('aria-expanded', 'true');
}

function updateActiveSuggestion() {
  const dropdown = document.getElementById('oc-customer-suggestions');
  if (!dropdown) return;
  dropdown.querySelectorAll('.oc-suggestion-item').forEach((el, idx) => {
    const active = idx === activeSuggestionIdx;
    el.classList.toggle('oc-suggestion-item--active', active);
    el.setAttribute('aria-selected', active ? 'true' : 'false');
    if (active) el.scrollIntoView({ block: 'nearest' });
  });
}

function hideSuggestions() {
  const input = document.getElementById('oc-customer-search');
  const dropdown = document.getElementById('oc-customer-suggestions');
  currentSuggestions = [];
  activeSuggestionIdx = -1;
  if (dropdown) {
    dropdown.classList.add('hidden');
    dropdown.replaceChildren();
  }
  input?.setAttribute('aria-expanded', 'false');
}

async function selectCustomer(u) {
  selectedCustomer = u;
  hideSuggestions();

  const input = document.getElementById('oc-customer-search');
  const box = document.getElementById('oc-selected-customer-box');
  const nameEl = document.getElementById('oc-selected-customer-name');
  const metaEl = document.getElementById('oc-selected-customer-meta');

  input?.classList.add('hidden');
  box?.classList.remove('hidden');
  if (nameEl) nameEl.textContent = u.fullName || u.email || 'Khách hàng';
  if (metaEl) metaEl.textContent = [u.phone || 'Chưa có SĐT', u.email].filter(Boolean).join(' • ');

  const recvName = document.getElementById('oc-receiver-name');
  const recvPhone = document.getElementById('oc-receiver-phone');
  if (recvName && !recvName.value.trim()) recvName.value = u.fullName || '';
  if (recvPhone && !recvPhone.value.trim() && u.phone) recvPhone.value = u.phone;

  await loadCustomerAddresses(u.userId);
}

async function loadCustomerAddresses(userId) {
  const group = document.getElementById('oc-saved-address-group');
  const select = document.getElementById('oc-saved-address-select');
  const addrInput = document.getElementById('oc-shipping-address');
  if (!group || !select) return;

  try {
    const res = await getUserApi().getUserAddresses(userId, { page: 0, size: 10 });
    const list = res?.result || res?.content || [];
    select.replaceChildren();

    const defaultOpt = document.createElement('option');
    defaultOpt.value = '';
    defaultOpt.textContent = '-- Nhập địa chỉ thủ công --';
    select.appendChild(defaultOpt);

    if (list.length === 0) {
      group.classList.add('hidden');
      return;
    }

    list.forEach(addr => {
      const fullAddr = [addr.address, addr.ward, addr.district, addr.province].filter(Boolean).join(', ');
      const opt = document.createElement('option');
      opt.value = fullAddr;
      opt.textContent = addr.isDefault ? `${fullAddr} (Mặc định)` : fullAddr;
      select.appendChild(opt);
      if (addr.isDefault && addrInput && !addrInput.value.trim()) {
        addrInput.value = fullAddr;
        select.value = fullAddr;
      }
    });

    group.classList.remove('hidden');
  } catch {
    group.classList.add('hidden');
  }
}

function initFormSubmit() {
  const form = document.getElementById('oc-create-form');
  const submitBtn = document.getElementById('btn-submit-create-order');

  form?.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!selectedCustomer?.userId) {
      toast.warning('Vui lòng chọn khách hàng từ danh sách gợi ý.');
      document.getElementById('oc-customer-search')?.focus();
      return;
    }

    const receiverName = document.getElementById('oc-receiver-name')?.value.trim() || '';
    const receiverPhone = document.getElementById('oc-receiver-phone')?.value.trim() || '';
    const shippingAddress = document.getElementById('oc-shipping-address')?.value.trim() || '';
    const deliveryMethod = document.getElementById('oc-delivery-method')?.value || 'SHIPPING';
    const note = document.getElementById('oc-note')?.value.trim() || '';

    if (!receiverName || !receiverPhone || !shippingAddress) {
      toast.warning('Vui lòng điền đầy đủ tên, số điện thoại và địa chỉ người nhận.');
      return;
    }

    const payload = {
      customerId: selectedCustomer.userId,
      receiverName,
      receiverPhone,
      shippingAddress,
      deliveryMethod,
      note: note || null,
      items: checkoutItems.map(item => ({
        productId: item.productId,
        variantId: item.variantId || null,
        colorId: item.colorId || null,
        unitId: item.unitId || null,
        quantity: Number(item.quantity) || 1,
        size: item.size ? Number(item.size) : null,
        dimensions: item.dimensions || null
      }))
    };

    try {
      if (submitBtn) {
        submitBtn.disabled = true;
        submitBtn.textContent = 'Đang tạo đơn...';
      }
      const created = await orderApi.createOrderForCustomer(payload);
      toast.success(`Đã tạo đơn hàng #${created.orderId} thành công.`);
      setTimeout(() => {
        window.location.href = `./order-detail.html?id=${created.orderId}`;
      }, 450);
    } catch (err) {
      toast.error(err.message || 'Không thể tạo đơn hàng.');
      if (submitBtn) {
        submitBtn.disabled = false;
        submitBtn.textContent = 'Tạo đơn hàng';
      }
    }
  });
}
