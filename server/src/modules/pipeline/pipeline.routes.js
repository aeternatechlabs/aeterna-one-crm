const express = require('express');
const {
  getPipeline,
  updateStage,
  toggleDocumentsVerified,
  createStudent,
  getDashboardSummary,
  globalSearch,
} = require('./pipeline.controller');
const { protect } = require('../../middleware/authMiddleware');
const { requireRole } = require('../../middleware/roleMiddleware');
const { requireBranchAccess } = require('../../middleware/branchMiddleware');
const { ROLES } = require('../../config/constants');
const { pipelineLimiter } = require('../../shield');

const router = express.Router();

router.use(pipelineLimiter);
router.use(protect);
router.use(requireBranchAccess());

// 1. Dashboard Summary: All authenticated staff roles + Developer (read-only)
router.get(
  '/dashboard-summary',
  requireRole(
    ROLES.SUPER_ADMIN,
    ROLES.BRANCH_MANAGER,
    ROLES.COUNSELLOR,
    ROLES.APPLICATION_OFFICER,
    ROLES.MARKETING,
    ROLES.DEVELOPER
  ),
  getDashboardSummary
);

// 2. Global Search: All authenticated staff roles + Developer (read-only)
router.get(
  '/global-search',
  requireRole(
    ROLES.SUPER_ADMIN,
    ROLES.BRANCH_MANAGER,
    ROLES.COUNSELLOR,
    ROLES.APPLICATION_OFFICER,
    ROLES.MARKETING,
    ROLES.DEVELOPER
  ),
  globalSearch
);

// 3. View Pipeline: super_admin, branch_manager, counsellor, application_officer, developer (marketing excluded)
router.get(
  '/',
  requireRole(ROLES.SUPER_ADMIN, ROLES.BRANCH_MANAGER, ROLES.COUNSELLOR, ROLES.APPLICATION_OFFICER, ROLES.DEVELOPER),
  getPipeline
);

// 2. Create Candidate: super_admin, branch_manager, counsellor
router.post(
  '/',
  requireRole(ROLES.SUPER_ADMIN, ROLES.BRANCH_MANAGER, ROLES.COUNSELLOR),
  createStudent
);

// 3. Move Pipeline Stage: super_admin, branch_manager, counsellor
router.patch(
  '/:id/stage',
  requireRole(ROLES.SUPER_ADMIN, ROLES.BRANCH_MANAGER, ROLES.COUNSELLOR),
  updateStage
);

// 4. Verify Documents: super_admin, branch_manager, application_officer
router.patch(
  '/:id/documents',
  requireRole(ROLES.SUPER_ADMIN, ROLES.BRANCH_MANAGER, ROLES.APPLICATION_OFFICER),
  toggleDocumentsVerified
);

module.exports = router;
