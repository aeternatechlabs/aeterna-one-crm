const express = require('express');
const {
  getIntegrationSettings,
  testEmailDispatch,
  testStorageConnection,
} = require('./settings.controller');
const { protect } = require('../../middleware/authMiddleware');
const { requireRole } = require('../../middleware/roleMiddleware');
const { ROLES } = require('../../config/constants');

const router = express.Router();

router.use(protect);
router.use(requireRole(ROLES.SUPER_ADMIN,ROLES.DEVELOPER));

router.get('/integrations', getIntegrationSettings);
router.post('/test-email', testEmailDispatch);
router.post('/test-storage', testStorageConnection);

module.exports = router;
