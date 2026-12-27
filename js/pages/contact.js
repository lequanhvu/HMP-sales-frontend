/**
 * contact.js — Script điều khiển Trang Liên hệ Tôn Việt (HMP)
 */

import { initCommonLayout } from '../components/component-loader.js';
import { infoApi } from '../api/info.api.js';

function setText(id, value) {
  const el = document.getElementById(id);
  if (el && value) {
    el.textContent = value;
  }
}

function extractFirstPhoneDigits(phoneValue) {
  const firstPart = String(phoneValue || '').split(/[–\-/|,]/)[0] || '';
  return firstPart.replace(/\D/g, '');
}

async function loadCompanyInfo() {
  try {
    const items = await infoApi.getPublicInfo();
    if (!Array.isArray(items) || items.length === 0) return;

    const infoMap = new Map(items.map(item => [item.name, item.value]));

    const phone = infoMap.get('Số điện thoại');
    const phoneEl = document.getElementById('contact-phone');
    if (phoneEl && phone) {
      phoneEl.textContent = phone;
      const digits = extractFirstPhoneDigits(phone);
      if (digits) {
        phoneEl.setAttribute('href', `tel:${digits}`);
      }
    }

    const email = infoMap.get('Email');
    const emailEl = document.getElementById('contact-email');
    if (emailEl && email) {
      emailEl.textContent = email;
      emailEl.setAttribute('href', `mailto:${email}`);
    }

    const address = infoMap.get('Địa chỉ');
    setText('contact-address', address);
    setText('contact-map-address', address);

    const companyName = infoMap.get('Tên doanh nghiệp');
    if (companyName) {
      setText('contact-map-company', companyName.toUpperCase());
    }

    const fbUrl = (infoMap.get('Facebook') || '').trim();
    const fbEl = document.getElementById('contact-facebook');
    if (fbEl && /^https?:\/\//i.test(fbUrl)) {
      fbEl.setAttribute('href', fbUrl);
    }

    const zaloVal = (infoMap.get('Zalo') || '').trim();
    const zaloEl = document.getElementById('contact-zalo');
    if (zaloEl && zaloVal) {
      if (/^https?:\/\//i.test(zaloVal)) {
        zaloEl.setAttribute('href', zaloVal);
      } else {
        const digits = zaloVal.replace(/\D/g, '');
        if (digits) {
          zaloEl.setAttribute('href', `https://zalo.me/${digits}`);
        }
      }
    }
  } catch {
    // Giữ nguyên dữ liệu dự phòng trên HTML nếu API chưa sẵn sàng
  }
}

document.addEventListener('DOMContentLoaded', async () => {
  await initCommonLayout();
  await loadCompanyInfo();
});
