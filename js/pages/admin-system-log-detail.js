/**
 * admin-system-log-detail.js — Điều khiển trang Chi tiết Nhật ký Hệ thống & Đối chiếu Data Diff
 */
import { requireAdminAuth } from '../auth/auth.guard.js';
import { initCommonLayout } from '../components/component-loader.js';
import { getSystemLogById } from '../api/admin-system-log.api.js';
import { showToast } from '../components/toast.js';
import { formatDatePartsWithSeconds, formatRelativeTime, formatVnd } from '../utils/format.js';
import {
  getAuditActionMeta,
  translateAuditEntityType,
  translateAuditRole,
  translateAuditStatus,
  translateEnum,
  translateField,
  translateMessage
} from '../utils/i18n.js';

const MONEY_FIELDS = new Set(['totalAmount', 'discountAmount', 'price', 'unitPrice', 'paidAmount', 'remainingAmount']);

const els = {
  stateBox: document.getElementById('audit-detail-state'),
  content: document.getElementById('audit-detail-content'),
  logId: document.getElementById('detail-log-id'),
  createdAt: document.getElementById('detail-created-at'),
  actor: document.getElementById('detail-actor'),
  role: document.getElementById('detail-role'),
  action: document.getElementById('detail-action'),
  entity: document.getElementById('detail-entity'),
  status: document.getElementById('detail-status'),
  errorBox: document.getElementById('detail-error-box'),
  description: document.getElementById('detail-description'),
  endpoint: document.getElementById('detail-endpoint'),
  ip: document.getElementById('detail-ip'),
  device: document.getElementById('detail-device'),
  userAgent: document.getElementById('detail-user-agent'),
  toggleUaBtn: document.getElementById('btn-toggle-ua'),
  diffTableWrap: document.getElementById('audit-diff-table-wrap'),
  diffTbody: document.getElementById('audit-diff-tbody'),
  diffEmpty: document.getElementById('audit-diff-empty'),
  diffRowTemplate: document.getElementById('audit-diff-row-template'),
  toggleRawJsonBtn: document.getElementById('btn-toggle-raw-json'),
  rawJsonPanel: document.getElementById('audit-raw-json-panel'),
  oldJson: document.getElementById('detail-old-json'),
  newJson: document.getElementById('detail-new-json')
};

function safeParseJson(rawText) {
  if (!rawText || typeof rawText !== 'string') return null;
  try {
    const parsed = JSON.parse(rawText);
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch {
    return null;
  }
}

function formatJsonPretty(rawText) {
  if (!rawText) return 'null';
  const parsed = safeParseJson(rawText);
  return parsed ? JSON.stringify(parsed, null, 2) : rawText;
}

function formatDiffValue(key, value) {
  if (value === null || value === undefined || value === '') {
    return '—';
  }
  if (Array.isArray(value)) {
    return value.length > 0 ? value.join(', ') : '[]';
  }
  if (typeof value === 'object') {
    return JSON.stringify(value);
  }
  if (MONEY_FIELDS.has(key) && typeof value === 'number') {
    return formatVnd(value);
  }
  if (key === 'status' && typeof value === 'string') {
    return translateEnum(value, 'general');
  }
  return String(value);
}

/**
 * So sánh oldValue và newValue để trích xuất chỉ các trường có sự thay đổi thực sự.
 */
function computeAuditDiff(oldRaw, newRaw) {
  const oldObj = safeParseJson(oldRaw);
  const newObj = safeParseJson(newRaw);
  if (!oldObj && !newObj) return [];

  const keys = new Set([
    ...Object.keys(oldObj || {}),
    ...Object.keys(newObj || {})
  ]);

  const diffs = [];
  keys.forEach((key) => {
    const oldVal = oldObj ? oldObj[key] : undefined;
    const newVal = newObj ? newObj[key] : undefined;
    if (JSON.stringify(oldVal) !== JSON.stringify(newVal)) {
      diffs.push({
        fieldLabel: translateField(key, 'audit'),
        oldDisplay: formatDiffValue(key, oldVal),
        newDisplay: formatDiffValue(key, newVal)
      });
    }
  });
  return diffs;
}

function resolveEntityHref(entityType, entityId) {
  if (!entityType) return null;
  const type = String(entityType).toUpperCase();
  if (type === 'ORDER' && entityId) return `./order-detail.html?id=${encodeURIComponent(entityId)}`;
  if (type === 'PRODUCT' && entityId) return `./product-detail.html?id=${encodeURIComponent(entityId)}`;
  if (type === 'USER' && entityId) return `./user-detail.html?id=${encodeURIComponent(entityId)}`;
  if (type === 'DEBT' && entityId) return `./debt-detail.html?id=${encodeURIComponent(entityId)}`;
  if (type === 'DEBT') return './debts.html';
  return null;
}

function renderDetail(detail) {
  if (els.logId) els.logId.textContent = `#${detail.logId}`;

  const timeInfo = formatDatePartsWithSeconds(detail.createdAt);
  if (els.createdAt) {
    els.createdAt.textContent = timeInfo.full;
    if (detail.createdAt) {
      els.createdAt.title = formatRelativeTime(detail.createdAt);
    }
  }

  if (els.actor) {
    const name = detail.actorName || 'Hệ thống';
    els.actor.textContent = detail.actorEmail ? `${name} (${detail.actorEmail})` : name;
  }

  if (els.role) {
    els.role.textContent = translateAuditRole(detail.actorRole || 'SYSTEM');
  }

  if (els.action) {
    const meta = getAuditActionMeta(detail.activity);
    els.action.textContent = meta.label;
    els.action.className = `audit-badge audit-badge--${meta.tone}`;
    els.action.title = detail.activity || '';
  }

  if (els.entity) {
    els.entity.replaceChildren();
    const typeLabel = detail.entityType ? translateAuditEntityType(detail.entityType) : '-';
    const code = detail.entityCode || (detail.entityId ? `#${detail.entityId}` : '');
    const text = code ? `${typeLabel} ${code}` : typeLabel;
    const href = resolveEntityHref(detail.entityType, detail.entityId);

    if (href) {
      const link = document.createElement('a');
      link.href = href;
      link.className = 'audit-entity-link';
      link.textContent = text;
      els.entity.appendChild(link);
    } else {
      els.entity.textContent = text;
    }
  }

  if (els.status) {
    const isFailed = String(detail.status || '').toUpperCase() === 'FAILED';
    const statusLabel = translateAuditStatus(detail.status || 'SUCCESS');
    els.status.textContent = isFailed ? `✕ ${statusLabel}` : `✓ ${statusLabel}`;
    els.status.className = `audit-badge ${isFailed ? 'audit-badge--failed' : 'audit-badge--success'}`;

    if (isFailed && detail.errorMessage && els.errorBox) {
      els.errorBox.textContent = detail.errorMessage;
      els.errorBox.classList.remove('hidden');
    }
  }

  if (els.description) els.description.textContent = detail.description || '-';

  if (els.endpoint) {
    const endpointText = detail.httpMethod && detail.endpoint
      ? `${detail.httpMethod} ${detail.endpoint}`
      : (detail.endpoint || detail.httpMethod || 'Không xác định (Hệ thống)');
    els.endpoint.textContent = endpointText;
  }

  if (els.ip) els.ip.textContent = detail.ipAddress || '-';
  if (els.device) els.device.textContent = detail.deviceInfo || 'Không xác định';

  if (els.userAgent) {
    const rawUa = detail.userAgent || '';
    els.userAgent.textContent = rawUa || 'Không có thông tin User-Agent';
    if (rawUa.length > 60 && els.toggleUaBtn) {
      els.toggleUaBtn.classList.remove('hidden');
    }
  }

  // Bảng đối chiếu Data Diff (Mặc định hiển thị theo Đặc tả 2.2)
  const diffs = computeAuditDiff(detail.oldValue, detail.newValue);
  if (diffs.length > 0 && els.diffTbody && els.diffRowTemplate) {
    const fragment = document.createDocumentFragment();
    diffs.forEach((row) => {
      const clone = els.diffRowTemplate.content.cloneNode(true);
      const fieldEl = clone.querySelector('.audit-diff-field');
      const oldEl = clone.querySelector('.audit-diff-old');
      const newEl = clone.querySelector('.audit-diff-new');
      if (fieldEl) fieldEl.textContent = row.fieldLabel;
      if (oldEl) oldEl.textContent = row.oldDisplay;
      if (newEl) newEl.textContent = row.newDisplay;
      fragment.appendChild(clone);
    });
    els.diffTbody.replaceChildren(fragment);
    els.diffTableWrap?.classList.remove('hidden');
    els.diffEmpty?.classList.add('hidden');
  } else {
    els.diffTableWrap?.classList.add('hidden');
    els.diffEmpty?.classList.remove('hidden');
  }

  // Khối JSON gốc (Thu gọn mặc định, bấm mở nếu cần kiểm tra kỹ thuật)
  if (detail.oldValue || detail.newValue) {
    if (els.oldJson) els.oldJson.textContent = formatJsonPretty(detail.oldValue);
    if (els.newJson) els.newJson.textContent = formatJsonPretty(detail.newValue);
    els.toggleRawJsonBtn?.classList.remove('hidden');
  }
}

function bindEvents() {
  els.toggleUaBtn?.addEventListener('click', () => {
    const isCollapsed = els.userAgent?.classList.toggle('audit-ua-text--collapsed');
    els.toggleUaBtn.textContent = isCollapsed ? '▾ Xem chi tiết' : '▴ Thu gọn';
  });

  els.toggleRawJsonBtn?.addEventListener('click', () => {
    const isHidden = els.rawJsonPanel?.classList.toggle('hidden');
    els.toggleRawJsonBtn.textContent = isHidden
      ? '▸ Xem dữ liệu JSON gốc (oldValue / newValue)'
      : '▾ Ẩn dữ liệu JSON gốc';
  });
}

async function init() {
  const ok = await requireAdminAuth();
  if (!ok) return;

  await initCommonLayout();
  bindEvents();

  const params = new URLSearchParams(window.location.search);
  const logId = params.get('id');
  if (!logId) {
    if (els.stateBox) {
      els.stateBox.textContent = 'Thiếu mã nhật ký (id) trên đường dẫn.';
      els.stateBox.classList.remove('hidden');
    }
    return;
  }

  if (els.stateBox) {
    els.stateBox.textContent = 'Đang tải chi tiết nhật ký...';
    els.stateBox.classList.remove('hidden');
  }

  try {
    const detail = await getSystemLogById(logId);
    els.stateBox?.classList.add('hidden');
    renderDetail(detail);
    els.content?.classList.remove('hidden');
  } catch (err) {
    if (els.stateBox) {
      els.stateBox.textContent = 'Không thể tải chi tiết bản ghi nhật ký.';
      els.stateBox.classList.remove('hidden');
    }
    showToast(translateMessage(err?.message, 'Lỗi tải chi tiết nhật ký.'), 'error');
  }
}

init();
