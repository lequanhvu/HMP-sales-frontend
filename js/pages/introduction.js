/**
 * introduction.js — Script điều khiển Trang Giới thiệu Tôn Việt (HMP)
 */

import { initCommonLayout } from '../components/component-loader.js';
import { infoApi } from '../api/info.api.js';

function setText(id, value) {
  const el = document.getElementById(id);
  if (el && value) {
    el.textContent = value;
  }
}

async function loadCompanyLegalInfo() {
  try {
    const items = await infoApi.getPublicInfo();
    if (!Array.isArray(items) || items.length === 0) return;

    const infoMap = new Map(items.map(item => [item.name, item.value]));

    setText('intro-legal-name', infoMap.get('Tên doanh nghiệp'));
    setText('intro-legal-mst', infoMap.get('MST'));
    setText('intro-legal-reg-no', infoMap.get('Số đăng kí doanh nghiệp'));
    setText('intro-legal-reg-date', infoMap.get('Ngày cấp đăng kí doanh nghiệp'));
    setText('intro-legal-reg-place', infoMap.get('Nơi cấp đăng kí doanh nghiệp'));
  } catch {
    // Giữ nguyên giá trị mặc định nếu API chưa sẵn sàng
  }
}

document.addEventListener('DOMContentLoaded', async () => {
  await initCommonLayout();
  await loadCompanyLegalInfo();
});
