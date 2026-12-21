/**
 * dashboard-charts.js — Hàm dựng biểu đồ và render số liệu tổng quan dùng chung cho Admin & Manager
 */

import { formatDate } from './format.js';
import { translateUserStatus } from './i18n.js';

const SVG_NS = 'http://www.w3.org/2000/svg';

// Thông số hình học cân đối cho biểu đồ miền full-width:
// - Trục hoành (tháng 1..12): mỗi khoảng dài 80px
// - Trục tung (0..600, bước 100): mỗi khoảng dài 42px
const CHART_LEFT = 56;
const CHART_TOP = 24;
const CHART_BOTTOM = 276; // 24 + 6 * 42
const MONTH_STEP_PX = 80;
const Y_STEP_PX = 42;
const Y_STEP_VALUE = 100;
const Y_MAX_VALUE = 600;
const CHART_WIDTH = 960;
const CHART_HEIGHT = 315;

const DONUT_RADIUS = 54;
const DONUT_CIRCUMFERENCE = 2 * Math.PI * DONUT_RADIUS;

const TODAY_STATUS_SERIES = [
  { key: 'pending', label: 'Chờ xác nhận', color: '#f59e0b', dotClass: 'admin-legend-dot--amber' },
  { key: 'confirmed', label: 'Đã xác nhận', color: '#06b6d4', dotClass: 'admin-legend-dot--cyan' },
  { key: 'processing', label: 'Đang xử lý', color: '#3b82f6', dotClass: 'admin-legend-dot--blue' },
  { key: 'shipping', label: 'Đang giao', color: '#6366f1', dotClass: 'admin-legend-dot--indigo' },
  { key: 'completed', label: 'Hoàn thành', color: '#10b981', dotClass: 'admin-legend-dot--green' },
  { key: 'cancelled', label: 'Đã hủy', color: '#ef4444', dotClass: 'admin-legend-dot--red' }
];

/**
 * Render toàn bộ 4 thẻ chỉ số, biểu đồ miền 12 tháng và biểu đồ vành khuyên hôm nay.
 * @param {Object} overview - Dữ liệu trả về từ /dashboard/overview
 */
export function renderDashboardOverview(overview) {
  if (!overview) return;

  setText('metric-products-count', formatNumber(overview.activeProductsCount));
  setText('metric-orders-count', formatNumber(overview.currentMonthOrdersCount));
  setText('metric-users-count', formatNumber(overview.activeUsersCount));
  setText('metric-debts-count', formatNumber(overview.currentYearUncompletedDebtsCount));

  const yearBadge = document.getElementById('dashboard-chart-year');
  if (yearBadge && overview.currentYear) {
    yearBadge.textContent = `Năm ${overview.currentYear}`;
  }

  renderMonthlyOrdersAreaChart(overview.monthlyOrders || []);
  renderTodayOrdersDonut(overview.todayOrders || {});
  renderRecentCustomers(overview.recentCustomers || []);
}

/**
 * Vẽ biểu đồ miền SVG thống kê số lượng đơn hàng 12 tháng trong năm hiện tại.
 * Trục hoành: 1..12 (mỗi khoảng 37px). Trục tung: 0..600 (mỗi khoảng 100 đơn = 75px).
 * @param {Array<{month: number, orderCount: number}>} monthlyOrders
 */
function renderMonthlyOrdersAreaChart(monthlyOrders) {
  const svg = document.getElementById('orders-area-chart');
  if (!svg) return;

  svg.setAttribute('viewBox', `0 0 ${CHART_WIDTH} ${CHART_HEIGHT}`);
  svg.removeAttribute('width');
  svg.removeAttribute('height');
  svg.replaceChildren();

  const monthMap = new Map();
  monthlyOrders.forEach(item => {
    monthMap.set(Number(item.month), Number(item.orderCount || 0));
  });

  // Gradient định nghĩa vùng tô dưới đường biểu đồ
  const defs = createSvgEl('defs');
  const grad = createSvgEl('linearGradient', { id: 'orders-area-gradient', x1: '0', y1: '0', x2: '0', y2: '1' });
  grad.appendChild(createSvgEl('stop', { offset: '0%', 'stop-color': '#3b82f6', 'stop-opacity': '0.32' }));
  grad.appendChild(createSvgEl('stop', { offset: '100%', 'stop-color': '#3b82f6', 'stop-opacity': '0.02' }));
  defs.appendChild(grad);
  svg.appendChild(defs);

  const rightX = CHART_LEFT + 11 * MONTH_STEP_PX;

  // Vẽ các đường lưới ngang & nhãn trục tung (0, 100, ..., 600)
  for (let val = 0; val <= Y_MAX_VALUE; val += Y_STEP_VALUE) {
    const y = CHART_BOTTOM - (val / Y_STEP_VALUE) * Y_STEP_PX;
    svg.appendChild(createSvgEl('line', {
      x1: String(CHART_LEFT),
      y1: String(y),
      x2: String(rightX),
      y2: String(y),
      stroke: val === 0 ? '#cbd5e1' : '#f1f5f9',
      'stroke-width': val === 0 ? '1.5' : '1'
    }));

    const label = createSvgEl('text', {
      x: String(CHART_LEFT - 10),
      y: String(y + 4),
      'text-anchor': 'end',
      fill: '#64748b',
      'font-size': '11',
      'font-weight': '600'
    });
    label.textContent = String(val);
    svg.appendChild(label);
  }

  // Tính tọa độ 12 tháng & vẽ nhãn trục hoành 1..12
  const points = [];
  for (let m = 1; m <= 12; m++) {
    const count = Math.max(0, monthMap.get(m) ?? 0);
    const clampedCount = Math.min(count, Y_MAX_VALUE);
    const x = CHART_LEFT + (m - 1) * MONTH_STEP_PX;
    const y = CHART_BOTTOM - (clampedCount / Y_STEP_VALUE) * Y_STEP_PX;
    points.push({ month: m, count, x, y });

    const xLabel = createSvgEl('text', {
      x: String(x),
      y: String(CHART_BOTTOM + 22),
      'text-anchor': 'middle',
      fill: '#64748b',
      'font-size': '11',
      'font-weight': '600'
    });
    xLabel.textContent = String(m);
    svg.appendChild(xLabel);
  }

  // Vẽ vùng tô (polygon) và đường biểu đồ (polyline)
  const lineCoords = points.map(p => `${p.x},${p.y}`).join(' ');
  const areaCoords = `${lineCoords} ${points[points.length - 1].x},${CHART_BOTTOM} ${points[0].x},${CHART_BOTTOM}`;

  svg.appendChild(createSvgEl('polygon', {
    points: areaCoords,
    fill: 'url(#orders-area-gradient)'
  }));

  svg.appendChild(createSvgEl('polyline', {
    points: lineCoords,
    fill: 'none',
    stroke: '#2563eb',
    'stroke-width': '2.5',
    'stroke-linecap': 'round',
    'stroke-linejoin': 'round'
  }));

  // Tooltip SVG khi hover vào điểm tháng
  const tooltipGroup = createSvgEl('g', { visibility: 'hidden' });
  const tooltipRect = createSvgEl('rect', {
    x: '0',
    y: '0',
    width: '84',
    height: '32',
    rx: '6',
    fill: '#0f172a'
  });
  const tooltipText = createSvgEl('text', {
    x: '42',
    y: '20',
    'text-anchor': 'middle',
    fill: '#ffffff',
    'font-size': '11',
    'font-weight': '700'
  });
  tooltipGroup.appendChild(tooltipRect);
  tooltipGroup.appendChild(tooltipText);

  // Vẽ các điểm tròn cho 12 tháng
  points.forEach(p => {
    const circle = createSvgEl('circle', {
      cx: String(p.x),
      cy: String(p.y),
      r: '4',
      fill: '#ffffff',
      stroke: '#2563eb',
      'stroke-width': '2.5',
      style: 'cursor: pointer;'
    });
    const title = createSvgEl('title');
    title.textContent = `Tháng ${p.month}: ${formatNumber(p.count)} đơn`;
    circle.appendChild(title);

    circle.addEventListener('mouseenter', () => {
      circle.setAttribute('r', '6');
      const tx = Math.min(Math.max(p.x - 42, 8), CHART_WIDTH - 92);
      const ty = Math.max(p.y - 42, 4);
      tooltipGroup.setAttribute('transform', `translate(${tx}, ${ty})`);
      tooltipText.textContent = `T${p.month}: ${formatNumber(p.count)} đơn`;
      tooltipGroup.setAttribute('visibility', 'visible');
    });
    circle.addEventListener('mouseleave', () => {
      circle.setAttribute('r', '4');
      tooltipGroup.setAttribute('visibility', 'hidden');
    });

    svg.appendChild(circle);
  });

  svg.appendChild(tooltipGroup);
}

/**
 * Vẽ biểu đồ vành khuyên thống kê đơn hàng hôm nay theo từng trạng thái (hiển thị số lượng đơn).
 * @param {Object} todayOrders
 */
function renderTodayOrdersDonut(todayOrders) {
  const svg = document.getElementById('donut-chart-svg');
  const legendEl = document.getElementById('donut-legend-list');
  const total = Number(todayOrders?.total ?? 0);

  setText('donut-total-number', formatNumber(total));

  if (svg) {
    svg.replaceChildren();
    svg.appendChild(createSvgEl('circle', {
      cx: '80',
      cy: '80',
      r: String(DONUT_RADIUS),
      fill: 'none',
      stroke: '#f1f5f9',
      'stroke-width': '22'
    }));

    if (total > 0) {
      let offset = 0;
      TODAY_STATUS_SERIES.forEach(item => {
        const count = Number(todayOrders?.[item.key] ?? 0);
        if (count <= 0) return;
        const segment = (count / total) * DONUT_CIRCUMFERENCE;
        svg.appendChild(createSvgEl('circle', {
          cx: '80',
          cy: '80',
          r: String(DONUT_RADIUS),
          fill: 'none',
          stroke: item.color,
          'stroke-width': '22',
          'stroke-dasharray': `${segment.toFixed(2)} ${DONUT_CIRCUMFERENCE.toFixed(2)}`,
          'stroke-dashoffset': String(-offset.toFixed(2))
        }));
        offset += segment;
      });
    }
  }

  if (legendEl) {
    const fragment = document.createDocumentFragment();
    TODAY_STATUS_SERIES.forEach(item => {
      const count = Number(todayOrders?.[item.key] ?? 0);
      const row = document.createElement('div');
      row.className = 'admin-legend-item';

      const dot = document.createElement('span');
      dot.className = `admin-legend-dot ${item.dotClass}`;

      const text = document.createElement('span');
      text.className = 'admin-legend-text';
      text.textContent = item.label;

      const countEl = document.createElement('span');
      countEl.className = 'admin-legend-percent';
      countEl.textContent = `${formatNumber(count)} đơn`;

      row.appendChild(dot);
      row.appendChild(text);
      row.appendChild(countEl);
      fragment.appendChild(row);
    });
    legendEl.replaceChildren(fragment);
  }
}

function createSvgEl(tag, attrs = {}) {
  const el = document.createElementNS(SVG_NS, tag);
  Object.entries(attrs).forEach(([k, v]) => el.setAttribute(k, v));
  return el;
}

function setText(id, val) {
  const el = document.getElementById(id);
  if (el) el.textContent = String(val);
}

function formatNumber(num) {
  if (num === null || num === undefined || Number.isNaN(Number(num))) return '0';
  return Number(num).toLocaleString('vi-VN');
}

/**
 * Render bảng Top 5 khách hàng đăng ký gần nhất (3 cột: Tên, Ngày, Trạng thái).
 * @param {Array<{userId: number, fullName: string, createdAt: string, status: string}>} recentCustomers
 */
function renderRecentCustomers(recentCustomers) {
  const tbody = document.getElementById('recent-customers-tbody');
  const emptyEl = document.getElementById('recent-customers-empty');
  const tableWrap = document.getElementById('recent-customers-table-wrap');
  const footerCountEl = document.getElementById('recent-customers-footer-count');
  const template = document.getElementById('recent-customer-row-template');
  if (!tbody || !template) return;

  const list = Array.isArray(recentCustomers) ? recentCustomers : [];
  if (footerCountEl) {
    footerCountEl.textContent = `Tổng số khách hàng mới hiển thị: ${list.length}`;
  }

  if (list.length === 0) {
    tbody.replaceChildren();
    tableWrap?.classList.add('hidden');
    emptyEl?.classList.remove('hidden');
    return;
  }

  tableWrap?.classList.remove('hidden');
  emptyEl?.classList.add('hidden');

  const fragment = document.createDocumentFragment();
  list.forEach(customer => {
    const clone = template.content.cloneNode(true);
    const nameEl = clone.querySelector('.recent-customers-table__name');
    const dateEl = clone.querySelector('.recent-customers-table__date');
    const statusEl = clone.querySelector('.recent-status-badge');

    if (nameEl) nameEl.textContent = customer.fullName || 'Khách hàng';
    if (dateEl) dateEl.textContent = customer.createdAt ? formatDate(customer.createdAt) : '-';
    if (statusEl) {
      const isActive = String(customer.status || '').toUpperCase() === 'ACTIVE';
      statusEl.textContent = translateUserStatus(customer.status);
      statusEl.className = `recent-status-badge ${isActive ? 'recent-status-badge--active' : 'recent-status-badge--locked'}`;
    }

    fragment.appendChild(clone);
  });
  tbody.replaceChildren(fragment);
}
