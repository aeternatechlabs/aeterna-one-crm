const express = require('express');
const {
  getSystemHealth,
  getDeveloperErrorLogs,
  getIntegrationsStatus,
  getActivityHistory,
  runDiagnostics,
  runFeatureTest,
} = require('./developer.controller');
const { protect } = require('../../middleware/authMiddleware');
const { requireRole } = require('../../middleware/roleMiddleware');
const { ROLES } = require('../../config/constants');

const router = express.Router();

router.use(protect);
router.use(requireRole(ROLES.DEVELOPER));

router.get('/health', getSystemHealth);
router.get('/error-logs', getDeveloperErrorLogs);
router.get('/integrations', getIntegrationsStatus);
router.get('/activity', getActivityHistory);
router.post('/diagnostics/run', runDiagnostics);
router.post('/feature-tests/run', runFeatureTest);

module.exports = router;
