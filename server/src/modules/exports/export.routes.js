const express = require('express');
const { protect } = require('../../middleware/authMiddleware');
const { requireBranchAccess } = require('../../middleware/branchMiddleware');
const {
  getExportMetadata,
  previewExport,
  generateExport,
} = require('./export.controller');

const router = express.Router();

router.use(protect);
router.use(requireBranchAccess());

router.get('/metadata/:module', getExportMetadata);
router.post('/preview', previewExport);
router.post('/generate', generateExport);

module.exports = router;
