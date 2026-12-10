/**
 * role-profile.js — Controller Trang Thông tin cá nhân Admin & Manager
 * Giao diện đồng bộ 100% với trang Khách hàng (kế thừa profile.css), bỏ Sidebar khách hàng & Sổ địa chỉ.
 */

import { initCommonLayout } from '../components/component-loader.js';
import { requireAdminAuth, requireManagerAuth } from '../auth/auth.guard.js';
import { userApi } from '../api/user.api.js';
import { toast } from '../components/toast.js';
import { storage } from '../utils/storage.js';
import { authState } from '../auth/auth.state.js';
import { showLogoutConfirm } from '../components/confirm-modal.js';

let currentProfile = null;
let otpTargetPhone = '';
let otpCountdownTimer = null;
let otpSecondsLeft = 60;

document.addEventListener('DOMContentLoaded', async () => {
  await initCommonLayout();

  const isAdminPage = window.location.pathname.includes('/pages/admin/');
  const isAuthorized = isAdminPage ? await requireAdminAuth() : await requireManagerAuth();
  if (!isAuthorized) return;

  initSidebarEvents();
  initProfileFormEvents();
  initOtpModalEvents();
  await loadStaffProfile();
});

/* ==========================================================================
   1. NẠP & CẬP NHẬT HỒ SƠ CÁ NHÂN
   ========================================================================== */

async function loadStaffProfile() {
  try {
    const profile = await userApi.getProfile();
    currentProfile = profile;
    renderStaffProfile(profile);
  } catch (err) {
    toast.error(err.message || 'Không thể tải thông tin cá nhân.');
  }
}

function renderStaffProfile(profile) {
  if (!profile) return;

  const fullNameInput = document.getElementById('profile-fullname');
  const emailInput = document.getElementById('profile-email');
  const phoneDisplay = document.getElementById('profile-phone-display');
  const phoneBadge = document.getElementById('profile-phone-badge');
  const changePhoneBtn = document.getElementById('btn-open-phone-modal');

  const displayName = profile.fullName || profile.email || 'Nhân sự HMP';
  const phone = profile.phone ? String(profile.phone).trim() : '';
  const initial = displayName.charAt(0).toUpperCase();

  const sidebarAvatar = document.getElementById('profile-sidebar-avatar');
  const sidebarName = document.getElementById('profile-sidebar-name');
  const sidebarPhone = document.getElementById('profile-sidebar-phone');
  if (sidebarAvatar) sidebarAvatar.textContent = initial;
  if (sidebarName) sidebarName.textContent = displayName;
  if (sidebarPhone) sidebarPhone.textContent = phone || 'Chưa liên kết SĐT';

  if (fullNameInput) fullNameInput.value = profile.fullName || '';
  if (emailInput) emailInput.value = profile.email || '';
  if (phone) {
    if (phoneDisplay) phoneDisplay.textContent = phone;
    if (phoneBadge) {
      phoneBadge.textContent = '✓ Đã xác thực OTP';
      phoneBadge.className = 'badge-verified';
    }
    if (changePhoneBtn) changePhoneBtn.textContent = 'Đổi số điện thoại';
  } else {
    if (phoneDisplay) phoneDisplay.textContent = 'Chưa liên kết số điện thoại';
    if (phoneBadge) {
      phoneBadge.textContent = 'Chưa liên kết';
      phoneBadge.className = 'badge-unverified';
    }
    if (changePhoneBtn) changePhoneBtn.textContent = 'Liên kết số điện thoại';
  }
}

function syncHeaderUserName(newFullName) {
  const savedUser = storage.getUser();
  if (savedUser) {
    storage.setUser({ ...savedUser, fullName: newFullName });
  }
  const headerName = document.getElementById('header-user-name');
  const dropdownName = document.getElementById('dropdown-user-fullname');
  const mobileName = document.getElementById('mobile-user-name');
  if (headerName) headerName.textContent = newFullName;
  if (dropdownName) dropdownName.textContent = newFullName;
  if (mobileName) mobileName.textContent = newFullName;
}

function initSidebarEvents() {
  const logoutBtn = document.getElementById('sidebar-logout-btn');
  logoutBtn?.addEventListener('click', () => {
    showLogoutConfirm({
      onConfirm: async () => {
        try {
          await authState.logout();
        } catch {
          storage.clear();
        }
        window.location.href = '../auth/login.html';
      }
    });
  });
}

function initProfileFormEvents() {
  const form = document.getElementById('profile-form');
  const fullNameInput = document.getElementById('profile-fullname');
  const saveBtn = document.getElementById('btn-save-profile');

  form?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const fullName = fullNameInput?.value.trim() || '';
    if (!fullName) {
      toast.warning('Họ và tên không được để trống.');
      fullNameInput?.focus();
      return;
    }

    try {
      if (saveBtn) saveBtn.disabled = true;
      const updated = await userApi.updateProfile({ fullName });
      currentProfile = updated || { ...currentProfile, fullName };
      renderStaffProfile(currentProfile);
      syncHeaderUserName(fullName);
      toast.success('Đã cập nhật thông tin cá nhân.');
    } catch (err) {
      toast.error(err.message || 'Không thể cập nhật thông tin cá nhân.');
    } finally {
      if (saveBtn) saveBtn.disabled = false;
    }
  });
}

/* ==========================================================================
   2. MODAL XÁC THỰC SỐ ĐIỆN THOẠI (OTP)
   ========================================================================== */

function initOtpModalEvents() {
  const modal = document.getElementById('otp-modal-overlay');
  const step1Form = document.getElementById('otp-step-phone-form');
  const step2Form = document.getElementById('otp-step-verify-form');
  const phoneInput = document.getElementById('otp-input-phone');
  const codeInput = document.getElementById('otp-code-input');
  const resendBtn = document.getElementById('btn-resend-otp');

  const closeModal = () => {
    clearOtpCountdown();
    modal?.classList.remove('modal-overlay--open');
  };

  document.getElementById('btn-open-phone-modal')?.addEventListener('click', () => {
    otpTargetPhone = '';
    if (phoneInput) phoneInput.value = currentProfile?.phone || '';
    if (codeInput) codeInput.value = '';
    step1Form?.classList.remove('hidden');
    step2Form?.classList.add('hidden');
    modal?.classList.add('modal-overlay--open');
    phoneInput?.focus();
  });

  document.getElementById('btn-close-otp-modal')?.addEventListener('click', closeModal);
  modal?.addEventListener('click', (e) => {
    if (e.target === modal) closeModal();
  });

  step1Form?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const phone = phoneInput?.value.trim() || '';
    if (!/^(0|\+84)[0-9]{8,11}$/.test(phone)) {
      toast.warning('Vui lòng nhập số điện thoại Việt Nam hợp lệ.');
      phoneInput?.focus();
      return;
    }

    const sendBtn = document.getElementById('btn-send-otp');
    try {
      if (sendBtn) sendBtn.disabled = true;
      await userApi.requestPhoneOtp(phone);
      otpTargetPhone = phone;
      const targetEl = document.getElementById('otp-target-phone');
      if (targetEl) targetEl.textContent = phone;
      if (codeInput) codeInput.value = '';
      step1Form.classList.add('hidden');
      step2Form?.classList.remove('hidden');
      startOtpCountdown();
      codeInput?.focus();
      toast.success('Đã gửi mã OTP đến số điện thoại của bạn.');
    } catch (err) {
      toast.error(err.message || 'Không thể gửi mã OTP.');
    } finally {
      if (sendBtn) sendBtn.disabled = false;
    }
  });

  resendBtn?.addEventListener('click', async () => {
    if (!otpTargetPhone) return;
    try {
      resendBtn.disabled = true;
      await userApi.requestPhoneOtp(otpTargetPhone);
      startOtpCountdown();
      toast.success('Đã gửi lại mã OTP mới.');
    } catch (err) {
      toast.error(err.message || 'Không thể gửi lại mã OTP.');
    }
  });

  step2Form?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const otp = codeInput?.value.trim() || '';
    if (!/^\d{6}$/.test(otp)) {
      toast.warning('Vui lòng nhập đúng mã OTP gồm 6 chữ số.');
      codeInput?.focus();
      return;
    }

    const verifyBtn = document.getElementById('btn-verify-otp');
    try {
      if (verifyBtn) verifyBtn.disabled = true;
      await userApi.verifyPhoneOtp(otpTargetPhone, otp);
      currentProfile = { ...currentProfile, phone: otpTargetPhone };
      renderStaffProfile(currentProfile);
      closeModal();
      toast.success('Đã xác thực và cập nhật số điện thoại.');
    } catch (err) {
      toast.error(err.message || 'Mã OTP không chính xác hoặc đã hết hạn.');
    } finally {
      if (verifyBtn) verifyBtn.disabled = false;
    }
  });
}

function startOtpCountdown() {
  clearOtpCountdown();
  otpSecondsLeft = 60;
  const countdownEl = document.getElementById('otp-countdown');
  const resendBtn = document.getElementById('btn-resend-otp');

  if (resendBtn) resendBtn.disabled = true;
  if (countdownEl) countdownEl.textContent = `${otpSecondsLeft}s`;

  otpCountdownTimer = setInterval(() => {
    otpSecondsLeft -= 1;
    if (otpSecondsLeft <= 0) {
      clearOtpCountdown();
      if (countdownEl) countdownEl.textContent = '0s';
      if (resendBtn) resendBtn.disabled = false;
    } else if (countdownEl) {
      countdownEl.textContent = `${otpSecondsLeft}s`;
    }
  }, 1000);
}

function clearOtpCountdown() {
  if (otpCountdownTimer) {
    clearInterval(otpCountdownTimer);
    otpCountdownTimer = null;
  }
}
