const express = require('express');
const {
  getInstitutions,
  getInstitutionOptions,
  getInstitutionStats,
  getInstitution,
  createInstitution,
  updateInstitution,
  deleteInstitution,
} = require('./institution.controller');
const { protect } = require('../../middleware/authMiddleware');
const { requireRole } = require('../../middleware/roleMiddleware');
const { ROLES } = require('../../config/constants');
const { globalLimiter } = require('../../shield');

const router = express.Router();

// Strict Rate Limiting & Protection
router.use(globalLimiter);
router.use(protect);

const PERMITTED_ROLES = [
  ROLES.SUPER_ADMIN,
  ROLES.BRANCH_MANAGER,
  ROLES.COUNSELLOR,
  ROLES.APPLICATION_OFFICER,
];

const READ_ROLES = [...PERMITTED_ROLES, ROLES.MARKETING, ROLES.DEVELOPER];

router.get('/', requireRole(...READ_ROLES), getInstitutions);
router.get('/options', requireRole(...READ_ROLES), getInstitutionOptions);
router.get('/stats', requireRole(...READ_ROLES), getInstitutionStats);
router.get('/:id', requireRole(...READ_ROLES), getInstitution);
router.post('/', requireRole(...PERMITTED_ROLES), createInstitution);
router.put('/:id', requireRole(...PERMITTED_ROLES), updateInstitution);
router.delete('/:id', requireRole(ROLES.SUPER_ADMIN, ROLES.BRANCH_MANAGER), deleteInstitution);

module.exports = router;
