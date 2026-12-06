/**
 * role-notifications.js — Controller dùng chung cho trang Thông báo Admin & Quản lý
 * Tuân thủ chuẩn <template> + textContent (0% innerHTML dữ liệu động)
 */

import { initCommonLayout } from '../components/component-loader.js';
import { notificationApi } from '../api/notification.api.js';
import { formatDateTime, formatRelativeTime, getMilestoneGroup } from '../utils/format.js';
import { toast } from '../components/toast.js';

let currentPage = 0;
const pageSize = 10;
let currentFilter = 'ALL';
let paginationMeta = null;

/**
 * Khởi tạo trang thông báo theo vai trò
 *
 * @param {object} config
 * @param {Function} config.authGuard - Hàm kiểm tra quyền (requireAdminAuth / requireManagerAuth)
 */
export async function initRoleNotificationsPage({ authGuard }) {
  await initCommonLayout();

  const isAuthorized = await authGuard();
  if (!isAuthorized) return;

  initFilterTabs();
  initHeaderActions();
  await loadNotifications();
}

function initFilterTabs() {
  const tabBtns = document.querySelectorAll('.notifications-tab-btn');
  tabBtns.forEach(btn => {
    btn.addEventListener('click', async () => {
      tabBtns.forEach(b => b.classList.remove('notifications-tab-btn--active'));
      btn.classList.add('notifications-tab-btn--active');
      currentFilter = btn.dataset.filter || 'ALL';
      currentPage = 0;
      await loadNotifications();
    });
  });
}

function initHeaderActions() {
  const btnMarkAll = document.getElementById('btn-mark-all-read');
  const btnRefresh = document.getElementById('btn-refresh-notifications');

  btnMarkAll?.addEventListener('click', async () => {
    try {
      btnMarkAll.disabled = true;
      await notificationApi.markAllAsRead();
      toast.success('Đã đánh dấu tất cả thông báo là đã đọc.');
      window.dispatchEvent(new CustomEvent('hmp:notifications-updated'));
      await loadNotifications();
    } catch (err) {
      toast.error(err.message || 'Không thể đánh dấu tất cả thông báo đã đọc.');
    } finally {
      btnMarkAll.disabled = false;
    }
  });

  btnRefresh?.addEventListener('click', async () => {
    await loadNotifications();
    toast.info('Đã cập nhật danh sách thông báo.');
  });
}

async function loadNotifications() {
  const loadingEl = document.getElementById('notifications-loading');
  const emptyEl = document.getElementById('notifications-empty');
  const listEl = document.getElementById('notifications-list');
  const paginationEl = document.getElementById('notifications-pagination');

  loadingEl?.classList.remove('hidden');
  emptyEl?.classList.add('hidden');
  listEl?.replaceChildren();
  paginationEl?.classList.add('hidden');

  try {
    const [pageRes, unreadRes] = await Promise.all([
      notificationApi.getNotifications({ page: currentPage, size: pageSize }),
      notificationApi.getUnreadCount()
    ]);

    const rawItems = pageRes?.result || pageRes?.items || [];
    paginationMeta = pageRes?.meta || null;

    const unreadCount = typeof unreadRes === 'number' ? unreadRes : (unreadRes?.unreadCount ?? 0);
    updateUnreadPill(unreadCount);

    let filtered = rawItems;
    if (currentFilter === 'UNREAD') {
      filtered = rawItems.filter(item => !(item.isRead === true || item.read === true));
    } else if (currentFilter === 'ORDER') {
      filtered = rawItems.filter(item => item.relatedEntityType === 'ORDER' || (item.type || '').startsWith('ORDER_'));
    }

    loadingEl?.classList.add('hidden');

    if (filtered.length === 0) {
      emptyEl?.classList.remove('hidden');
      return;
    }

    renderMilestoneGroupedList(filtered);
    renderPagination();
  } catch (err) {
    loadingEl?.classList.add('hidden');
    emptyEl?.classList.remove('hidden');
    toast.error(err.message || 'Không thể tải danh sách thông báo.');
  }
}

function updateUnreadPill(count) {
  const pillEl = document.getElementById('notif-unread-count-pill');
  if (!pillEl) return;
  if (count > 0) {
    pillEl.textContent = `${count} chưa đọc`;
    pillEl.classList.remove('hidden');
  } else {
    pillEl.classList.add('hidden');
  }
}

function renderMilestoneGroupedList(items) {
  const container = document.getElementById('notifications-list');
  const groupTpl = document.getElementById('role-milestone-group-template');
  if (!container || !groupTpl) return;

  const milestoneOrder = ['Hôm nay', 'Hôm qua', 'Tuần này', 'Tháng này', 'Trước đó'];
  const groups = new Map();

  items.forEach(item => {
    const groupName = getMilestoneGroup(item.createdAt);
    if (!groups.has(groupName)) groups.set(groupName, []);
    groups.get(groupName).push(item);
  });

  const fragment = document.createDocumentFragment();
  milestoneOrder.forEach(groupName => {
    const groupItems = groups.get(groupName);
    if (!groupItems || groupItems.length === 0) return;

    const groupClone = groupTpl.content.cloneNode(true);
    groupClone.querySelector('.milestone-badge').textContent = groupName;
    const itemsWrap = groupClone.querySelector('.milestone-items');

    groupItems.forEach(item => {
      const cardNode = createNotificationCard(item);
      if (cardNode) itemsWrap.appendChild(cardNode);
    });

    fragment.appendChild(groupClone);
  });

  container.replaceChildren(fragment);
}

function createNotificationCard(item) {
  const cardTpl = document.getElementById('role-notif-card-template');
  if (!cardTpl) return null;

  const clone = cardTpl.content.cloneNode(true);
  const card = clone.querySelector('.notification-card');
  const isUnread = !(item.isRead === true || item.read === true);

  if (isUnread) card.classList.add('notification-card--unread');
  card.dataset.notifId = String(item.notificationId || '');

  const titleEl = clone.querySelector('.notif-title');
  const newBadgeEl = clone.querySelector('.notif-badge-new');
  const timeEl = clone.querySelector('.notif-time');
  const msgEl = clone.querySelector('.notif-message');
  const orderTagEl = clone.querySelector('.notif-order-tag');
  const btnRead = clone.querySelector('.notif-btn-read');

  titleEl.textContent = item.title || 'Thông báo hệ thống';
  if (isUnread) newBadgeEl.classList.remove('hidden');

  timeEl.textContent = formatRelativeTime(item.createdAt);
  timeEl.setAttribute('datetime', item.createdAt || '');
  timeEl.title = formatDateTime(item.createdAt);

  msgEl.textContent = item.message || '';

  if (item.relatedEntityType === 'ORDER' && item.relatedEntityId) {
    orderTagEl.textContent = `Đơn hàng #${item.relatedEntityId}`;
    orderTagEl.classList.remove('hidden');
  }

  if (isUnread) {
    btnRead.classList.remove('hidden');
    btnRead.addEventListener('click', async (e) => {
      e.stopPropagation();
      try {
        await notificationApi.markAsRead(item.notificationId);
        card.classList.remove('notification-card--unread');
        newBadgeEl.classList.add('hidden');
        btnRead.classList.add('hidden');
        window.dispatchEvent(new CustomEvent('hmp:notifications-updated'));
      } catch (err) {
        toast.error(err.message || 'Không thể đánh dấu đã đọc.');
      }
    });
  }

  return clone;
}

function renderPagination() {
  const paginationEl = document.getElementById('notifications-pagination');
  if (!paginationEl || !paginationMeta || (paginationMeta.totalPages || 0) <= 1) {
    paginationEl?.classList.add('hidden');
    return;
  }

  const totalPages = paginationMeta.totalPages;
  const fragment = document.createDocumentFragment();

  const createBtn = (label, page, disabled, active) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `pagination-btn ${active ? 'pagination-btn--active' : ''}`;
    btn.textContent = label;
    btn.disabled = disabled;
    if (!disabled && !active) {
      btn.addEventListener('click', async () => {
        currentPage = page;
        await loadNotifications();
        window.scrollTo({ top: 0, behavior: 'smooth' });
      });
    }
    return btn;
  };

  fragment.appendChild(createBtn('‹', currentPage - 1, currentPage === 0, false));
  for (let i = 0; i < totalPages; i++) {
    fragment.appendChild(createBtn(String(i + 1), i, false, i === currentPage));
  }
  fragment.appendChild(createBtn('›', currentPage + 1, currentPage >= totalPages - 1, false));

  paginationEl.replaceChildren(fragment);
  paginationEl.classList.remove('hidden');
}
