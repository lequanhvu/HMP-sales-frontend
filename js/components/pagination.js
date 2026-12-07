/**
 * pagination.js — Component phân trang dùng chung toàn hệ thống HMP
 *
 * Quy chuẩn:
 * - Backend trả về page 0-indexed, UI hiển thị 1-indexed (page + 1)
 * - Giới hạn tối đa 4 nút số trang trên Desktop/Tablet và 3 nút trên Mobile (< 640px)
 * - Tùy chọn hiển thị nút "Về đầu" và "Về cuối" (chỉ bật ở các trang cần thiết)
 */

const MOBILE_MEDIA_QUERY = '(max-width: 639px)';
const containerRenderMap = new WeakMap();
let mediaListenerInitialized = false;

function ensureMediaListener() {
  if (mediaListenerInitialized || typeof window === 'undefined' || !window.matchMedia) return;
  mediaListenerInitialized = true;
  const mql = window.matchMedia(MOBILE_MEDIA_QUERY);
  const handleChange = () => {
    // Các container đang gắn trong DOM sẽ tự cập nhật khi resize vượt mốc 640px
    document.querySelectorAll('[data-hmp-pagination="true"]').forEach((el) => {
      const renderFn = containerRenderMap.get(el);
      if (typeof renderFn === 'function') renderFn();
    });
  };
  if (typeof mql.addEventListener === 'function') {
    mql.addEventListener('change', handleChange);
  }
}

function getMaxVisiblePages() {
  if (typeof window !== 'undefined' && window.matchMedia) {
    return window.matchMedia(MOBILE_MEDIA_QUERY).matches ? 3 : 4;
  }
  return 4;
}

function createPaginationButton(label, targetPage, { disabled = false, active = false, ariaLabel = '', extraClass = '', onPageChange }) {
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'pagination-btn';
  if (extraClass) btn.classList.add(extraClass);
  if (active) {
    btn.classList.add('pagination-btn--active');
    btn.setAttribute('aria-current', 'page');
  }
  if (ariaLabel) btn.setAttribute('aria-label', ariaLabel);
  btn.textContent = label;
  btn.disabled = disabled;

  if (!disabled && !active && typeof onPageChange === 'function') {
    btn.addEventListener('click', () => onPageChange(targetPage));
  }
  return btn;
}

/**
 * Render thanh phân trang chuẩn vào container.
 *
 * @param {HTMLElement|null} container - Phần tử chứa các nút phân trang
 * @param {Object} meta - Metadata phân trang từ Backend ({ page, totalPages })
 * @param {Object} [options] - Tùy chọn cấu hình
 * @param {number} [options.currentPage] - Trang hiện tại (0-indexed), mặc định lấy từ meta.page
 * @param {boolean} [options.showFirstLast=false] - Hiển thị nút "Về đầu" và "Về cuối"
 * @param {Function} options.onPageChange - Callback nhận (nextPage) 0-indexed khi chọn trang
 */
export function renderPagination(container, meta, options = {}) {
  if (!container) return;

  const {
    currentPage = Number(meta?.page ?? 0),
    showFirstLast = false,
    onPageChange
  } = options;

  const totalPages = Number(meta?.totalPages ?? 0);
  if (!Number.isFinite(totalPages) || totalPages <= 1) {
    container.replaceChildren();
    container.removeAttribute('data-hmp-pagination');
    containerRenderMap.delete(container);
    return;
  }

  ensureMediaListener();
  container.setAttribute('data-hmp-pagination', 'true');
  containerRenderMap.set(container, () => renderPagination(container, meta, options));

  const safeCurrent = Math.min(Math.max(0, Number(currentPage) || 0), totalPages - 1);
  const maxVisible = getMaxVisiblePages();
  const half = Math.floor(maxVisible / 2);

  let startPage = Math.max(0, safeCurrent - half);
  let endPage = Math.min(totalPages - 1, startPage + maxVisible - 1);
  if (endPage - startPage + 1 < maxVisible) {
    startPage = Math.max(0, endPage - maxVisible + 1);
  }

  const fragment = document.createDocumentFragment();

  if (showFirstLast) {
    fragment.appendChild(createPaginationButton('Về đầu', 0, {
      disabled: safeCurrent === 0,
      ariaLabel: 'Về đầu',
      extraClass: 'pagination-btn--edge',
      onPageChange
    }));
  }

  fragment.appendChild(createPaginationButton('‹', Math.max(0, safeCurrent - 1), {
    disabled: safeCurrent === 0,
    ariaLabel: 'Trang trước',
    onPageChange
  }));

  for (let i = startPage; i <= endPage; i += 1) {
    fragment.appendChild(createPaginationButton(String(i + 1), i, {
      active: i === safeCurrent,
      ariaLabel: `Trang ${i + 1}`,
      onPageChange
    }));
  }

  fragment.appendChild(createPaginationButton('›', Math.min(totalPages - 1, safeCurrent + 1), {
    disabled: safeCurrent >= totalPages - 1,
    ariaLabel: 'Trang sau',
    onPageChange
  }));

  if (showFirstLast) {
    fragment.appendChild(createPaginationButton('Về cuối', totalPages - 1, {
      disabled: safeCurrent >= totalPages - 1,
      ariaLabel: 'Về cuối',
      extraClass: 'pagination-btn--edge',
      onPageChange
    }));
  }

  container.replaceChildren(fragment);
}
