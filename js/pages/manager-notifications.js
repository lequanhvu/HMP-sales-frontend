import { requireManagerAuth } from '../auth/auth.guard.js';
import { initRoleNotificationsPage } from './role-notifications.js';

document.addEventListener('DOMContentLoaded', () => {
  initRoleNotificationsPage({ authGuard: requireManagerAuth });
});
