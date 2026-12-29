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
import { orderDraft } from '../utils/order-draft.js';
import { canOnlineOrder } from '../utils/feature-flags.js';

const STORAGE_KEY = 'hmp_staff_cart_checkout_items';

let orderMode = 'cart';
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

  if (!(await canOnlineOrder())) {
    toast.warning('Chức năng đặt hàng trực tuyến hiện đang tạm đóng.');
    document.getElementById('oc-empty-state')?.classList.remove('hidden');
    document.getElementById('oc-create-form')?.classList.add('hidden');
    return;
  }

  const params = new URLSearchParams(window.location.search);
  orderMode = params.get('mode') === 'draft' ? 'draft' : 'cart';

  staffRole = String(currentStaff.role || 'MANAGER').toUpperCase();
  renderCreatorInfo();
  loadCheckoutItems();
  initDraftFormPersistence();
  initCustomerAutocomplete();
  initAddProductAction();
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
  if (orderMode === 'draft') {
    checkoutItems = orderDraft.getDraft('staff').items;
  } else {
    try {
      const raw = sessionStorage.getItem(STORAGE_KEY);
      checkoutItems = raw ? JSON.parse(raw) : [];
    } catch {
      checkoutItems = [];
    }
  }

  renderCheckoutItems();
}

function renderCheckoutItems() {
  const emptyEl = document.getElementById('oc-empty-state');
  const formEl = document.getElementById('oc-create-form');
  const itemsEmptyEl = document.getElementById('oc-items-empty');
  const listEl = document.getElementById('oc-items-list');
  const countEl = document.getElementById('oc-items-count');
  const subtotalEl = document.getElementById('oc-subtotal-display');

  if (!Array.isArray(checkoutItems)) checkoutItems = [];

  if (orderMode !== 'draft' && checkoutItems.length === 0) {
    emptyEl?.classList.remove('hidden');
    formEl?.classList.add('hidden');
    return;
  }

  emptyEl?.classList.add('hidden');
  formEl?.classList.remove('hidden');
  itemsEmptyEl?.classList.toggle('hidden', checkoutItems.length > 0);
  if (countEl) countEl.textContent = String(checkoutItems.length);

  const tpl = document.getElementById('oc-order-item-tpl');
  const fragment = document.createDocumentFragment();
  let subtotal = 0;
  let allPriced = checkoutItems.length > 0;

  checkoutItems.forEach((item, idx) => {
    const clone = tpl.content.cloneNode(true);
    clone.querySelector('.oc-item-row__name').textContent = item.productName || 'Sản phẩm';

    const specs = [];
    if (item.variantName || item.variantCode) specs.push(item.variantName || item.variantCode);
    if (item.colorName) specs.push(`Màu: ${item.colorName}`);
    if (item.size) specs.push(`Dài: ${item.size}m`);
    if (item.dimensions) specs.push(`Quy cách: ${item.dimensions}`);
    clone.querySelector('.oc-item-row__specs').textContent = specs.join(' • ') || 'Quy cách tiêu chuẩn';

    const qtyInput = clone.querySelector('.oc-qty-stepper__input');
    const decBtn = clone.querySelector('.oc-qty-stepper__btn--dec');
    const incBtn = clone.querySelector('.oc-qty-stepper__btn--inc');
    const unitEl = clone.querySelector('.oc-item-row__unit');
    const totalEl = clone.querySelector('.oc-item-row__total');

    const qty = Math.max(1, parseInt(item.quantity, 10) || 1);
    item.quantity = qty;
    if (qtyInput) qtyInput.value = String(qty);

    const computeLineTotal = (targetItem) => {
      if (targetItem.unitPrice == null) return null;
      const sizeNum = parseFloat(targetItem.size);
      const mult = (!isNaN(sizeNum) && sizeNum > 0) ? sizeNum : 1;
      return Math.round(Number(targetItem.unitPrice) * mult * (parseInt(targetItem.quantity, 10) || 1));
    };

    const computedLineTotal = computeLineTotal(item);
    if (item.unitPrice != null && (computedLineTotal != null || item.totalPrice != null)) {
      const lineTotal = computedLineTotal ?? item.totalPrice;
      item.totalPrice = lineTotal;
      unitEl.textContent = `${formatVnd(item.unitPrice)}${item.unitName ? ` / ${item.unitName}` : ''}`;
      totalEl.textContent = formatVnd(lineTotal);
      subtotal += Number(lineTotal) || 0;
    } else {
      allPriced = false;
      unitEl.textContent = 'Chưa có đơn giá';
      totalEl.textContent = 'Chờ tính giá';
    }

    const applyQtyChange = (newQty, syncInput = true) => {
      const normalized = Math.max(1, parseInt(newQty, 10) || 1);
      item.quantity = normalized;
      if (syncInput && qtyInput) qtyInput.value = String(normalized);
      const nextLineTotal = computeLineTotal(item);
      if (nextLineTotal != null) {
        item.totalPrice = nextLineTotal;
        totalEl.textContent = formatVnd(nextLineTotal);
      }
      persistStaffCheckoutItems();
      updateStaffSubtotal();
    };

    decBtn?.addEventListener('click', () => {
      const cur = parseInt(qtyInput?.value, 10) || 1;
      if (cur > 1) applyQtyChange(cur - 1);
    });

    incBtn?.addEventListener('click', () => {
      const cur = parseInt(qtyInput?.value, 10) || 1;
      applyQtyChange(cur + 1);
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

    const removeBtn = clone.querySelector('.oc-item-row__remove');
    removeBtn?.addEventListener('click', () => {
      checkoutItems.splice(idx, 1);
      if (orderMode === 'draft') {
        orderDraft.removeItem('staff', idx);
      } else {
        try {
          sessionStorage.setItem(STORAGE_KEY, JSON.stringify(checkoutItems));
        } catch {
          // ignore
        }
      }
      renderCheckoutItems();
    });

    fragment.appendChild(clone);
  });

  listEl?.replaceChildren(fragment);
  updateStaffSubtotal();
}

function persistStaffCheckoutItems() {
  try {
    if (orderMode === 'draft') {
      orderDraft.setItems('staff', checkoutItems);
    } else {
      sessionStorage.setItem(STORAGE_KEY, JSON.stringify(checkoutItems));
    }
  } catch {
    // ignore
  }
}

function updateStaffSubtotal() {
  const subtotalEl = document.getElementById('oc-subtotal-display');
  if (!subtotalEl) return;
  if (checkoutItems.length === 0) {
    subtotalEl.textContent = '0 ₫';
    return;
  }
  let subtotal = 0;
  let allPriced = true;
  checkoutItems.forEach((item) => {
    if (item.unitPrice != null && item.totalPrice != null) {
      subtotal += Number(item.totalPrice) || 0;
    } else {
      allPriced = false;
    }
  });
  subtotalEl.textContent = allPriced ? formatVnd(subtotal) : `${formatVnd(subtotal)} (tạm tính)`;
}

function collectCurrentFormState() {
  return {
    selectedCustomer: selectedCustomer || null,
    receiverName: document.getElementById('oc-receiver-name')?.value || '',
    receiverPhone: document.getElementById('oc-receiver-phone')?.value || '',
    deliveryMethod: document.getElementById('oc-delivery-method')?.value || 'SHIPPING',
    shippingAddress: document.getElementById('oc-shipping-address')?.value || '',
    note: document.getElementById('oc-note')?.value || ''
  };
}

function initDraftFormPersistence() {
  const recvName = document.getElementById('oc-receiver-name');
  const recvPhone = document.getElementById('oc-receiver-phone');
  const deliveryMethod = document.getElementById('oc-delivery-method');
  const shippingAddr = document.getElementById('oc-shipping-address');
  const noteEl = document.getElementById('oc-note');

  if (orderMode === 'draft') {
    const form = orderDraft.getDraft('staff').form || {};
    if (form.selectedCustomer?.userId) {
      applySelectedCustomerUI(form.selectedCustomer, false);
    }
    if (recvName && typeof form.receiverName === 'string') recvName.value = form.receiverName;
    if (recvPhone && typeof form.receiverPhone === 'string') recvPhone.value = form.receiverPhone;
    if (deliveryMethod && form.deliveryMethod) deliveryMethod.value = form.deliveryMethod;
    if (shippingAddr && typeof form.shippingAddress === 'string') shippingAddr.value = form.shippingAddress;
    if (noteEl && typeof form.note === 'string') noteEl.value = form.note;
  }

  const persist = () => {
    if (orderMode !== 'draft') return;
    orderDraft.saveForm('staff', collectCurrentFormState());
  };

  recvName?.addEventListener('input', persist);
  recvPhone?.addEventListener('input', persist);
  deliveryMethod?.addEventListener('change', persist);
  shippingAddr?.addEventListener('input', persist);
  noteEl?.addEventListener('input', persist);
}

function initAddProductAction() {
  const btnAdd = document.getElementById('btn-oc-add-product');
  btnAdd?.addEventListener('click', () => {
    if (orderMode !== 'draft') {
      orderDraft.setItems('staff', checkoutItems);
    }
    orderDraft.saveForm('staff', collectCurrentFormState());
    window.location.href = './products.html';
  });
}

function normalizeForSearch(str) {
  return String(str || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase()
    .trim();
}

function initCustomerAutocomplete() {
  const input = document.getElementById('oc-customer-search');
  const dropdown = document.getElementById('oc-customer-suggestions');
  const clearBtn = document.getElementById('oc-clear-customer-btn');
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
      const items = await getUserApi().getUserSuggestions(term, 20, 'CUSTOMER');
      if (reqId !== suggestionSeq) return;
      const normalizedTerm = normalizeForSearch(term);
      const filtered = (Array.isArray(items) ? items : [])
        .filter(u => {
          if (String(u.role || '').toUpperCase() !== 'CUSTOMER') return false;
          const nameNorm = normalizeForSearch(u.fullName);
          const emailNorm = normalizeForSearch(u.email);
          const phoneNorm = String(u.phone || '').trim();
          return nameNorm.includes(normalizedTerm)
            || emailNorm.includes(normalizedTerm)
            || phoneNorm.includes(term);
        })
        .slice(0, 7);
      renderSuggestions(filtered);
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
    input.classList.remove('hidden');
    input.value = '';
    input.focus();
    if (orderMode === 'draft') {
      orderDraft.saveForm('staff', { selectedCustomer: null });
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

function applySelectedCustomerUI(u, autoFillReceiver = true) {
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

  if (autoFillReceiver) {
    const recvName = document.getElementById('oc-receiver-name');
    const recvPhone = document.getElementById('oc-receiver-phone');
    if (recvName && !recvName.value.trim()) recvName.value = u.fullName || '';
    if (recvPhone && !recvPhone.value.trim() && u.phone) recvPhone.value = u.phone;
  }
}

function selectCustomer(u) {
  applySelectedCustomerUI(u, true);
  if (orderMode === 'draft') {
    orderDraft.saveForm('staff', collectCurrentFormState());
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

    if (!Array.isArray(checkoutItems) || checkoutItems.length === 0) {
      toast.warning('Vui lòng thêm ít nhất 1 sản phẩm vào đơn hàng.');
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
      if (orderMode === 'draft') {
        orderDraft.clearDraft('staff');
      }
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
