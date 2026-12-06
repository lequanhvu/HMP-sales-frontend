import { requireManagerAuth } from '../auth/auth.guard.js';
import { initRoleProductsPage } from './role-products.js';

document.addEventListener('DOMContentLoaded', () => {
  initRoleProductsPage({ authGuard: requireManagerAuth });
});
