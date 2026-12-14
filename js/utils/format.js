/**
 * format.js — Các hàm tiện ích định dạng tiền tệ, ngày tháng và xử lý chuỗi
 */

/**
 * Định dạng tiền tệ VND chuẩn Việt Nam.
 * Nếu số tiền là null hoặc undefined (thiếu quyền PRODUCT_PRICE_VIEW), trả về "Liên hệ báo giá".
 *
 * @param {number|null|undefined} amount - Số tiền dạng số nguyên
 * @returns {string} Chuỗi định dạng (ví dụ: "5.000.000 ₫" hoặc "Liên hệ báo giá")
 */
export function formatVnd(amount) {
  if (amount === null || amount === undefined) {
    return 'Liên hệ báo giá';
  }
  return new Intl.NumberFormat('vi-VN', {
    style: 'currency',
    currency: 'VND',
    maximumFractionDigits: 0
  }).format(amount);
}

/**
 * Định dạng ngày giờ chuẩn Việt Nam (HH:mm dd/MM/yyyy).
 *
 * @param {string|Date} dateInput - Chuỗi ISO-8601 hoặc đối tượng Date
 * @returns {string} Chuỗi ngày giờ thân thiện
 */
export function formatDateTime(dateInput) {
  if (!dateInput) return '-';
  const date = new Date(dateInput);
  if (isNaN(date.getTime())) return '-';

  return new Intl.DateTimeFormat('vi-VN', {
    hour: '2-digit',
    minute: '2-digit',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric'
  }).format(date);
}

/**
 * Định dạng chuỗi ngày tháng ngắn (DD/MM/YYYY)
 *
 * @param {string|Date} dateInput - Chuỗi ISO-8601 hoặc đối tượng Date
 * @returns {string} Chuỗi ngày tháng
 */
export function formatDate(dateInput) {
  if (!dateInput) return '-';
  const date = new Date(dateInput);
  if (isNaN(date.getTime())) return '-';

  return new Intl.DateTimeFormat('vi-VN', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric'
  }).format(date);
}

/**
 * Trả về chuỗi mốc thời gian tương đối thân thiện (ví dụ: "Vừa xong", "15 phút trước", "2 giờ trước", "Hôm qua lúc 14:30")
 *
 * @param {string|Date} dateInput - Chuỗi ISO-8601 hoặc đối tượng Date
 * @returns {string} Chuỗi mốc thời gian tương đối
 */
export function formatRelativeTime(dateInput) {
  if (!dateInput) return '-';
  const date = new Date(dateInput);
  if (isNaN(date.getTime())) return '-';

  const now = new Date();
  const diffMs = now.getTime() - date.getTime();
  const diffSec = Math.floor(diffMs / 1000);
  const diffMin = Math.floor(diffSec / 60);
  const diffHours = Math.floor(diffMin / 60);
  const diffDays = Math.floor(diffHours / 24);

  if (diffSec < 60) {
    return 'Vừa xong';
  }
  if (diffMin < 60) {
    return `${diffMin} phút trước`;
  }
  if (diffHours < 24) {
    return `${diffHours} giờ trước`;
  }
  if (diffDays === 1) {
    const timeStr = new Intl.DateTimeFormat('vi-VN', { hour: '2-digit', minute: '2-digit' }).format(date);
    return `Hôm qua lúc ${timeStr}`;
  }
  if (diffDays < 7) {
    return `${diffDays} ngày trước`;
  }

  return formatDateTime(date);
}

/**
 * Trả về nhãn nhóm mốc thời gian (Milestone Group) để phân loại hiển thị
 *
 * @param {string|Date} dateInput
 * @returns {'Hôm nay' | 'Hôm qua' | 'Tuần này' | 'Tháng này' | 'Trước đó'}
 */
export function getMilestoneGroup(dateInput) {
  if (!dateInput) return 'Trước đó';
  const date = new Date(dateInput);
  if (isNaN(date.getTime())) return 'Trước đó';

  const now = new Date();
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const startOfYesterday = new Date(startOfToday.getTime() - 24 * 60 * 60 * 1000);
  const startOfWeek = new Date(startOfToday.getTime() - 7 * 24 * 60 * 60 * 1000);
  const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1);

  if (date >= startOfToday) {
    return 'Hôm nay';
  }
  if (date >= startOfYesterday) {
    return 'Hôm qua';
  }
  if (date >= startOfWeek) {
    return 'Tuần này';
  }
  if (date >= startOfMonth) {
    return 'Tháng này';
  }
  return 'Trước đó';
}

/**
 * Làm sạch chuỗi HTML chống tấn công XSS khi hiển thị dữ liệu từ người dùng.
 *
 * @param {string} str - Chuỗi cần làm sạch
 * @returns {string} Chuỗi an toàn
 */
export function escapeHtml(str) {
  if (!str) return '';
  const div = document.createElement('div');
  div.textContent = str;
  return div.innerHTML;
}

/**
 * Chuyển đổi số tiền nguyên (VND) sang chữ tiếng Việt chuẩn xác.
 *
 * @param {number|null|undefined} amount - Số tiền cần đọc
 * @returns {string} Chuỗi tiền bằng chữ (ví dụ: "Bảy triệu tám trăm tám mươi lăm nghìn đồng chẵn.")
 */
export function numberToVietnameseWords(amount) {
  if (amount === null || amount === undefined || Number.isNaN(Number(amount))) {
    return 'Chưa xác định.';
  }
  const n = Math.floor(Math.abs(Number(amount)));
  if (n === 0) return 'Không đồng.';

  const digits = ['không', 'một', 'hai', 'ba', 'bốn', 'năm', 'sáu', 'bảy', 'tám', 'chín'];
  const units = ['', 'nghìn', 'triệu', 'tỷ', 'nghìn tỷ', 'triệu tỷ'];

  function readThreeDigits(num, hasHigher) {
    const hundreds = Math.floor(num / 100);
    const tens = Math.floor((num % 100) / 10);
    const ones = num % 10;
    const parts = [];

    if (hundreds > 0 || hasHigher) {
      parts.push(`${digits[hundreds]} trăm`);
    }

    if (tens > 1) {
      parts.push(`${digits[tens]} mươi`);
      if (ones === 1) parts.push('mốt');
      else if (ones === 4) parts.push('tư');
      else if (ones === 5) parts.push('lăm');
      else if (ones > 0) parts.push(digits[ones]);
    } else if (tens === 1) {
      parts.push('mười');
      if (ones === 5) parts.push('lăm');
      else if (ones > 0) parts.push(digits[ones]);
    } else if (ones > 0) {
      if (hundreds > 0 || hasHigher) parts.push('lẻ');
      parts.push(digits[ones]);
    }

    return parts.join(' ');
  }

  const groups = [];
  let temp = n;
  while (temp > 0) {
    groups.push(temp % 1000);
    temp = Math.floor(temp / 1000);
  }

  const words = [];
  for (let i = groups.length - 1; i >= 0; i--) {
    const g = groups[i];
    if (g > 0) {
      const hasHigher = i < groups.length - 1;
      const chunk = readThreeDigits(g, hasHigher);
      words.push(units[i] ? `${chunk} ${units[i]}` : chunk);
    }
  }

  const sentence = words.join(' ').trim();
  const capitalized = sentence.charAt(0).toUpperCase() + sentence.slice(1);
  return `${capitalized} đồng chẵn.`;
}

/**
 * Định dạng ngày giờ chính xác tới giây (dd/MM/yyyy và HH:mm:ss) phục vụ màn hình Audit Log.
 *
 * @param {string|Date} dateInput - Chuỗi ISO-8601 hoặc đối tượng Date
 * @returns {{ datePart: string, timePart: string, full: string }}
 */
export function formatDatePartsWithSeconds(dateInput) {
  if (!dateInput) {
    return { datePart: '-', timePart: '', full: '-' };
  }
  const date = new Date(dateInput);
  if (isNaN(date.getTime())) {
    return { datePart: '-', timePart: '', full: '-' };
  }

  const pad = (num) => String(num).padStart(2, '0');
  const day = pad(date.getDate());
  const month = pad(date.getMonth() + 1);
  const year = date.getFullYear();
  const hours = pad(date.getHours());
  const minutes = pad(date.getMinutes());
  const seconds = pad(date.getSeconds());

  const datePart = `${day}/${month}/${year}`;
  const timePart = `${hours}:${minutes}:${seconds}`;
  return { datePart, timePart, full: `${datePart} ${timePart}` };
}

