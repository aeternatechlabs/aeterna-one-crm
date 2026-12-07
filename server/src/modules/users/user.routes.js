const express = require('express');
const { getUsers, getUserSelectOptions, getUserAvatar } = require('./user.controller');
const { protect } = require('../../middleware/authMiddleware');
const { requireRole } = require('../../middleware/roleMiddleware');
const { requireBranchAccess } = require('../../middleware/branchMiddleware');
const { ROLES } = require('../../config/constants');
const { usersLimiter } = require('../../shield');

const router = express.Router();

// Publicly readable WebP avatar image endpoint (safe binary output, CORS-enabled for cross-origin frontend)
router.get('/:id/avatar', getUserAvatar);

router.use(protect);

router.get(
  '/options',
  usersLimiter,
  requireRole(ROLES.SUPER_ADMIN, ROLES.BRANCH_MANAGER),
  requireBranchAccess(),
  getUserSelectOptions
);

router.get(
  '/',
  usersLimiter,
  requireRole(ROLES.SUPER_ADMIN, ROLES.BRANCH_MANAGER),
  requireBranchAccess(),
  getUsers
);

module.exports = router;
