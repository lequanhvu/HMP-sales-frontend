import { requireAdminAuth } from '../auth/auth.guard.js';
import { initRoleProductDetailPage } from './role-product-detail.js';

document.addEventListener('DOMContentLoaded', () => {
  initRoleProductDetailPage({ authGuard: requireAdminAuth });
});
