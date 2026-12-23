/**
 * rich-text.js — Tiện ích hiển thị an toàn nội dung mô tả sản phẩm (HTML từ Quill.js hoặc văn bản thuần).
 * Luôn làm sạch HTML qua DOMPurify trước khi đưa vào DOM để chống XSS.
 */

const ALLOWED_TAGS = [
  'p', 'br', 'strong', 'b', 'em', 'i', 'u', 's', 'strike',
  'sub', 'sup', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6',
  'ul', 'ol', 'li', 'blockquote', 'pre', 'code', 'span', 'a',
  'table', 'thead', 'tbody', 'tfoot', 'tr', 'th', 'td', 'colgroup', 'col', 'caption'
];

const ALLOWED_ATTR = ['class', 'href', 'target', 'rel', 'colspan', 'rowspan'];

/**
 * Render mô tả sản phẩm vào phần tử đích.
 * Hỗ trợ cả HTML định dạng (in đậm, cỡ chữ, gạch đầu dòng...) và văn bản thuần cũ.
 *
 * @param {HTMLElement|null} containerEl - Phần tử chứa mô tả
 * @param {string|null|undefined} rawDescription - Nội dung mô tả từ API
 * @param {string} [fallbackText='Chưa có mô tả chi tiết cho sản phẩm này.'] - Văn bản mặc định khi trống
 */
export function renderSafeDescription(
  containerEl,
  rawDescription,
  fallbackText = 'Chưa có mô tả chi tiết cho sản phẩm này.'
) {
  if (!containerEl) return;
  containerEl.replaceChildren();

  const raw = typeof rawDescription === 'string' ? rawDescription.trim() : '';
  if (!raw) {
    const emptyP = document.createElement('p');
    emptyP.textContent = fallbackText;
    containerEl.appendChild(emptyP);
    return;
  }

  const containsHtml = /<[a-z][\s\S]*>/i.test(raw);
  if (containsHtml && typeof window !== 'undefined' && window.DOMPurify) {
    // Thay thế non-breaking space (&nbsp; / \u00A0) bằng khoảng trắng thường để trình duyệt tự động xuống dòng
    const normalizedHtml = raw.replace(/&nbsp;|\u00A0/gi, ' ');
    const sanitized = window.DOMPurify.sanitize(normalizedHtml, {
      ALLOWED_TAGS,
      ALLOWED_ATTR,
      ALLOW_DATA_ATTR: false
    });
    containerEl.innerHTML = sanitized;
    return;
  }

  // Fallback an toàn cho văn bản thuần (hoặc khi DOMPurify chưa nạp)
  const plainText = containsHtml ? raw.replace(/<[^>]*>/g, ' ') : raw;
  const paragraphs = plainText.split('\n').filter((line) => line.trim().length > 0);
  if (paragraphs.length === 0) {
    const emptyP = document.createElement('p');
    emptyP.textContent = fallbackText;
    containerEl.appendChild(emptyP);
    return;
  }
  paragraphs.forEach((line) => {
    const p = document.createElement('p');
    p.textContent = line;
    containerEl.appendChild(p);
  });
}

const DEFAULT_TAB_COLLAPSE_HEIGHT = 320;
const expandedTabIds = new Set();
let tabCollapseInitialized = false;

/**
 * Khởi tạo xử lý thu gọn / mở rộng chiều cao cho các tab thông tin sản phẩm.
 */
export function initProductTabCollapse() {
  const toggleBtn = document.getElementById('btn-product-tab-toggle');
  if (toggleBtn && !tabCollapseInitialized) {
    tabCollapseInitialized = true;
    toggleBtn.addEventListener('click', () => {
      const activePane = document.querySelector('.product-tab-pane.product-tab-pane--active');
      if (!activePane || !activePane.id) return;

      const isExpanded = expandedTabIds.has(activePane.id);
      if (isExpanded) {
        expandedTabIds.delete(activePane.id);
        refreshProductTabCollapse();
        const tabsSection = document.querySelector('.product-tabs-section');
        if (tabsSection) {
          tabsSection.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        }
      } else {
        expandedTabIds.add(activePane.id);
        refreshProductTabCollapse();
      }
    });

    document.querySelectorAll('.product-tab-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        // Đợi DOM cập nhật class active rồi đo lại chiều cao tab mới
        requestAnimationFrame(() => refreshProductTabCollapse());
      });
    });

    window.addEventListener('resize', () => refreshProductTabCollapse());
  }
  refreshProductTabCollapse();
}

/**
 * Cập nhật trạng thái thu gọn / nút Xem thêm - Thu gọn cho tab đang hiển thị.
 */
export function refreshProductTabCollapse() {
  const toggleWrap = document.getElementById('product-tab-toggle-wrap');
  const toggleBtn = document.getElementById('btn-product-tab-toggle');
  const activePane = document.querySelector('.product-tab-pane.product-tab-pane--active');
  if (!toggleWrap || !toggleBtn || !activePane) return;

  // Tạm bỏ class thu gọn để đo chính xác chiều cao thật của nội dung
  activePane.classList.remove('product-tab-pane--collapsed');
  const fullHeight = activePane.scrollHeight;

  if (fullHeight <= DEFAULT_TAB_COLLAPSE_HEIGHT + 24) {
    toggleWrap.classList.add('hidden');
    return;
  }

  toggleWrap.classList.remove('hidden');
  const isExpanded = expandedTabIds.has(activePane.id);
  if (isExpanded) {
    activePane.classList.remove('product-tab-pane--collapsed');
    toggleBtn.textContent = 'Thu gọn';
  } else {
    activePane.classList.add('product-tab-pane--collapsed');
    toggleBtn.textContent = 'Xem thêm';
  }
}
