const express = require('express');
const {
  register,
  login,
  getMe,
  logout,
  refresh,
  setupDeveloper,
  requestSuperAdminOtp,
  setupSuperAdminWithOtp,
  getPermissionsMatrix,
  checkPermission,
  forgotPassword,
  verifyResetOTP,
  resetPassword,
  changePassword,
  updateMyProfile,
  updateMyPreferences,
  uploadMyAvatar,
  deleteMyAvatar,
  logoutAllDevices,
} = require('./auth.controller');
const { registerValidator, loginValidator } = require('./auth.validator');
const { validate } = require('../../middleware/validateMiddleware');
const { protect } = require('../../middleware/authMiddleware');
const { requireRole } = require('../../middleware/roleMiddleware');
const { ROLES } = require('../../config/constants');
const { authLimiter, refreshLimiter } = require('../../shield');
const router = express.Router();

// One-Time Initial Provisioning Flows
router.post('/setup-developer', authLimiter, setupDeveloper);
router.post('/request-super-admin-otp', authLimiter, protect, requireRole(ROLES.DEVELOPER), requestSuperAdminOtp);
router.post('/setup-super-admin-otp', authLimiter, protect, requireRole(ROLES.DEVELOPER), setupSuperAdminWithOtp);

// Unified Authentication (Role resolved from DB)
router.post('/login', authLimiter, loginValidator, validate, login);
router.post('/forgot-password', authLimiter, forgotPassword);
router.post('/verify-reset-otp', authLimiter, verifyResetOTP);
router.post('/reset-password', authLimiter, resetPassword);
router.post('/change-password', authLimiter, protect, changePassword);
router.post('/refresh', refreshLimiter, refresh);
router.post('/logout', logout);
router.post('/logout-all', protect, logoutAllDevices);
router.get('/me', protect, getMe);
router.patch('/me/profile', protect, updateMyProfile);
router.patch('/me/preferences', protect, updateMyPreferences);
router.post('/me/avatar', protect, uploadMyAvatar);
router.delete('/me/avatar', protect, deleteMyAvatar);

// Centralized Role Permissions & Access Control Inspection
router.get('/permissions-matrix', protect, getPermissionsMatrix);
router.post('/check-permission', protect, checkPermission);

// Privileged Staff Provisioning (Super Admin Only)
router.post('/register', protect, requireRole(ROLES.SUPER_ADMIN), registerValidator, validate, register);

module.exports = router;
