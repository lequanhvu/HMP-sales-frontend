/**
 * order-draft.js — Quản lý bản nháp đơn hàng trong localStorage cho Khách hàng và Nhân viên (Admin/Manager)
 *
 * Quy tắc:
 * - Tách riêng khóa lưu trữ theo vai trò ('customer' | 'staff').
 * - Thêm/xóa sản phẩm không làm mất thông tin người nhận/khách hàng đã nhập trong form.
 * - Lưu/cập nhật thông tin form không làm mất danh sách sản phẩm trong bản nháp.
 */

const DRAFT_KEYS = {
  customer: 'hmp_order_draft_customer',
  staff: 'hmp_order_draft_staff'
};

function resolveKey(scope) {
  return scope === 'staff' ? DRAFT_KEYS.staff : DRAFT_KEYS.customer;
}

function createEmptyDraft() {
  return {
    items: [],
    form: {},
    updatedAt: Date.now()
  };
}

export const orderDraft = {
  /**
   * Đọc bản nháp hiện tại theo scope ('customer' | 'staff').
   * @param {'customer'|'staff'} scope
   * @returns {{ items: Array, form: Object, updatedAt: number }}
   */
  getDraft(scope) {
    try {
      const raw = localStorage.getItem(resolveKey(scope));
      if (!raw) return createEmptyDraft();
      const parsed = JSON.parse(raw);
      return {
        items: Array.isArray(parsed?.items) ? parsed.items : [],
        form: parsed?.form && typeof parsed.form === 'object' ? parsed.form : {},
        updatedAt: parsed?.updatedAt || Date.now()
      };
    } catch {
      return createEmptyDraft();
    }
  },

  /**
   * Lưu toàn bộ đối tượng bản nháp.
   */
  _write(scope, draft) {
    try {
      const payload = {
        items: Array.isArray(draft?.items) ? draft.items : [],
        form: draft?.form && typeof draft.form === 'object' ? draft.form : {},
        updatedAt: Date.now()
      };
      localStorage.setItem(resolveKey(scope), JSON.stringify(payload));
      return payload;
    } catch (err) {
      console.warn('[OrderDraft] Không thể lưu bản nháp vào localStorage:', err);
      return draft;
    }
  },

  /**
   * Cập nhật một phần thông tin form (người nhận, khách hàng, ghi chú...) mà giữ nguyên items.
   * @param {'customer'|'staff'} scope
   * @param {Object} formPartial
   */
  saveForm(scope, formPartial) {
    if (!formPartial || typeof formPartial !== 'object') return this.getDraft(scope);
    const current = this.getDraft(scope);
    return this._write(scope, {
      ...current,
      form: { ...current.form, ...formPartial }
    });
  },

  /**
   * Thêm một sản phẩm vào bản nháp (nếu chưa có bản nháp sẽ tạo mới), giữ nguyên form đã nhập.
   * @param {'customer'|'staff'} scope
   * @param {Object} item
   */
  addItem(scope, item) {
    if (!item || typeof item !== 'object') return this.getDraft(scope);
    const current = this.getDraft(scope);
    const nextItems = [...current.items, item];
    return this._write(scope, {
      ...current,
      items: nextItems
    });
  },

  /**
   * Xóa sản phẩm theo vị trí index khỏi bản nháp, giữ nguyên form đã nhập.
   * @param {'customer'|'staff'} scope
   * @param {number} index
   */
  removeItem(scope, index) {
    const current = this.getDraft(scope);
    if (index < 0 || index >= current.items.length) return current;
    const nextItems = current.items.filter((_, idx) => idx !== index);
    return this._write(scope, {
      ...current,
      items: nextItems
    });
  },

  /**
   * Ghi đè danh sách items (ví dụ sau khi làm giàu đơn giá từ API), giữ nguyên form.
   * @param {'customer'|'staff'} scope
   * @param {Array} items
   */
  setItems(scope, items) {
    const current = this.getDraft(scope);
    return this._write(scope, {
      ...current,
      items: Array.isArray(items) ? items : []
    });
  },

  /**
   * Xóa sạch bản nháp sau khi tạo đơn hàng thành công.
   * @param {'customer'|'staff'} scope
   */
  clearDraft(scope) {
    try {
      localStorage.removeItem(resolveKey(scope));
    } catch {
      // ignore
    }
  }
};
