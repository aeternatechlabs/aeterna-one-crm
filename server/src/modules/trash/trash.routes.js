const express = require('express');
const { protect } = require('../../middleware/authMiddleware');
const { requireRole } = require('../../middleware/roleMiddleware');
const { requireBranchAccess } = require('../../middleware/branchMiddleware');
const { ROLES } = require('../../config/constants');
const {
  getTrashStats,
  getTrashItems,
  restoreTrashItem,
  permanentDeleteTrashItem,
  bulkDeleteTrashItems,
  emptyTrashSection,
  emptyAllTrash,
  getTrashAuditLogs,
} = require('./trash.controller');

const router = express.Router();

const TRASH_VIEW_ROLES = [
  ROLES.SUPER_ADMIN,
  ROLES.BRANCH_MANAGER,
  ROLES.COUNSELLOR,
  ROLES.APPLICATION_OFFICER,
  ROLES.DEVELOPER,
];

router.use(protect);
router.use(requireBranchAccess());

router.get('/stats', requireRole(...TRASH_VIEW_ROLES), getTrashStats);
router.get('/audit-logs', requireRole(ROLES.SUPER_ADMIN, ROLES.DEVELOPER), getTrashAuditLogs);
router.delete('/empty-all', requireRole(ROLES.SUPER_ADMIN), emptyAllTrash);

router.get('/:section', requireRole(...TRASH_VIEW_ROLES), getTrashItems);
router.post(
  '/:section/:id/restore',
  requireRole(ROLES.SUPER_ADMIN, ROLES.BRANCH_MANAGER, ROLES.COUNSELLOR, ROLES.APPLICATION_OFFICER),
  restoreTrashItem
);

// Super Admin ONLY permanent deletions
router.delete('/:section/:id/permanent', requireRole(ROLES.SUPER_ADMIN), permanentDeleteTrashItem);
router.post('/:section/bulk-delete', requireRole(ROLES.SUPER_ADMIN), bulkDeleteTrashItems);
router.delete('/:section/empty', requireRole(ROLES.SUPER_ADMIN), emptyTrashSection);

module.exports = router;
