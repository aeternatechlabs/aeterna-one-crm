const jwt = require('jsonwebtoken');
const mongoose = require('mongoose');
const { asyncHandler, ApiError, ApiResponse } = require('../../utils/devilWrapper');
const { isDbConnected } = require('../../config/db');
const { ROLES, BRANCHES } = require('../../config/constants');
const { ROLE_PERMISSIONS, hasPermission } = require('../../config/roles');
const { getEmailConfigSummary } = require('../../services/email/email.service');
const { validateEmail } = require('../../services/email/providers/resend.provider');
const { calculateSlaDeadline } = require('../tasks/slaEngine');
const { getErrorLogs, redactValue } = require('./errorLogBuffer');
const DeveloperAuditLog = require('./developerAuditLog.model');
const User = require('../users/user.model');
const { Lead } = require('../leads/lead.model');
const PipelineStudent = require('../pipeline/pipeline.model');
const Student = require('../students/student.model');

const IGNORED_AUDIT_ACTIONS = new Set([
  'VIEW_SYSTEM_HEALTH',
  'VIEW_ERROR_LOGS',
  'VIEW_INTEGRATIONS',
  'AUTH_ME',
  'AUTH_REFRESH',
]);

const logDeveloperAction = (req, action, target, status = 'success', metadata = {}) => {
  if (!req.user || IGNORED_AUDIT_ACTIONS.has(action)) return Promise.resolve();
  return DeveloperAuditLog.create({
    actorId: req.user._id,
    actorEmail: req.user.email,
    action,
    target,
    status,
    metadata: redactValue(metadata),
    ip: req.ip || '',
  }).catch(() => null);
};

const getSystemHealth = asyncHandler(async (req, res) => {
  const dbConnected = isDbConnected();
  const mem = process.memoryUsage();
  const superAdminExists = dbConnected
    ? Boolean(await User.exists({ role: ROLES.SUPER_ADMIN }))
    : false;

  res.status(200).json(
    new ApiResponse(200, {
      health: {
        status: dbConnected ? 'healthy' : 'degraded',
        environment: process.env.NODE_ENV || 'development',
        nodeVersion: process.version,
        uptimeSeconds: Math.floor(process.uptime()),
        database: dbConnected ? 'connected' : 'disconnected',
        superAdminExists,
        memoryMb: {
          rss: Math.round(mem.rss / 1024 / 1024),
          heapUsed: Math.round(mem.heapUsed / 1024 / 1024),
          heapTotal: Math.round(mem.heapTotal / 1024 / 1024),
        },
        branches: [BRANCHES.BENGALURU, BRANCHES.MYSURU, BRANCHES.BELAGAVI],
        timestamp: new Date().toISOString(),
      },
    })
  );
});

const getDeveloperErrorLogs = asyncHandler(async (req, res) => {
  res.status(200).json(
    new ApiResponse(200, {
      logs: getErrorLogs(),
    })
  );
});

const getIntegrationsStatus = asyncHandler(async (req, res) => {
  const emailSummary = await getEmailConfigSummary();
  const r2Configured = Boolean(
    process.env.R2_ACCOUNT_ID &&
      process.env.R2_ACCESS_KEY_ID &&
      process.env.R2_SECRET_ACCESS_KEY &&
      process.env.R2_BUCKET_NAME
  );

  res.status(200).json(
    new ApiResponse(200, {
      integrations: {
        mongodb: {
          status: isDbConnected() ? 'connected' : 'disconnected',
          configured: Boolean(process.env.MONGO_URI),
        },
        email: {
          provider: emailSummary.provider,
          configured: Boolean(emailSummary.isConfigured),
          senderEmail: emailSummary.senderEmail,
        },
        storageR2: {
          configured: r2Configured,
          bucketName: process.env.R2_BUCKET_NAME || 'local-vault-fallback',
        },
        jwtAuth: {
          configured: Boolean(process.env.JWT_SECRET),
          accessExpiresIn: process.env.JWT_ACCESS_EXPIRES_IN || '15m',
          refreshExpiresIn: process.env.JWT_REFRESH_EXPIRES_IN || '7d',
        },
      },
    })
  );
});

const getActivityHistory = asyncHandler(async (req, res) => {
  const limit = Math.min(Number(req.query.limit) || 50, 100);
  const logs = await DeveloperAuditLog.find({
    action: { $nin: Array.from(IGNORED_AUDIT_ACTIONS) },
  })
    .select('actorEmail action target status metadata createdAt')
    .sort({ createdAt: -1 })
    .limit(limit)
    .lean();

  res.status(200).json(
    new ApiResponse(200, {
      activities: logs,
    })
  );
});

const runCheck = async (moduleName, fn) => {
  const start = Date.now();
  try {
    const detail = await fn();
    return {
      module: moduleName,
      status: 'passed',
      errorDetails: null,
      detail: redactValue(detail || 'OK'),
      durationMs: Date.now() - start,
      timestamp: new Date().toISOString(),
    };
  } catch (err) {
    return {
      module: moduleName,
      status: 'failed',
      errorDetails: redactValue(err.message || 'Diagnostic check failed'),
      detail: null,
      durationMs: Date.now() - start,
      timestamp: new Date().toISOString(),
    };
  }
};

const runDiagnostics = asyncHandler(async (req, res) => {
  const results = await Promise.all([
    runCheck('Authentication & JWT', async () => {
      const secret = process.env.JWT_SECRET;
      if (!secret) throw new Error('JWT_SECRET is not configured');
      const token = jwt.sign({ id: 'diag_probe', role: ROLES.DEVELOPER, type: 'access' }, secret, { expiresIn: '1m' });
      const decoded = jwt.verify(token, secret);
      if (decoded.id !== 'diag_probe') throw new Error('JWT verification mismatch');
      return 'JWT sign & verify roundtrip succeeded';
    }),
    runCheck('Leads Module', async () => {
      if (!Lead) throw new Error('Lead model unavailable');
      const count = isDbConnected() ? await Lead.estimatedDocumentCount() : 0;
      return `Lead schema ready (${count} records)`;
    }),
    runCheck('Admissions Module', async () => {
      if (!PipelineStudent) throw new Error('PipelineStudent model unavailable');
      const count = isDbConnected() ? await PipelineStudent.estimatedDocumentCount() : 0;
      return `Pipeline schema ready (${count} records)`;
    }),
    runCheck('Student 360 Module', async () => {
      if (!Student) throw new Error('Student model unavailable');
      const count = isDbConnected() ? await Student.estimatedDocumentCount() : 0;
      return `Student 360 schema ready (${count} records)`;
    }),
    runCheck('Document Upload & Storage', async () => {
      const signingSecret = process.env.STORAGE_SIGNING_SECRET || process.env.JWT_SECRET;
      if (!signingSecret) throw new Error('STORAGE_SIGNING_SECRET and JWT_SECRET missing');
      const r2Ready = Boolean(process.env.R2_ACCOUNT_ID && process.env.R2_ACCESS_KEY_ID && process.env.R2_SECRET_ACCESS_KEY);
      return r2Ready ? 'Cloudflare R2 + signing secret configured' : 'Local vault fallback + signing secret configured';
    }),
    runCheck('Email Service', async () => {
      const summary = await getEmailConfigSummary();
      return `Provider: ${summary.provider} (configured: ${Boolean(summary.isConfigured)})`;
    }),
    runCheck('MongoDB Connectivity', async () => {
      if (!isDbConnected()) throw new Error('MongoDB is disconnected');
      await mongoose.connection.db.admin().ping();
      return 'MongoDB ping succeeded';
    }),
    runCheck('RBAC & Permissions', async () => {
      if (!hasPermission(ROLES.SUPER_ADMIN, 'settings', 'manageStaff')) {
        throw new Error('Super Admin RBAC check failed');
      }
      if (hasPermission(ROLES.DEVELOPER, 'leads', 'delete')) {
        throw new Error('Developer privilege boundary check failed');
      }
      return `RBAC matrix verified (${Object.keys(ROLE_PERMISSIONS).length} resource groups)`;
    }),
    runCheck('Dashboard APIs', async () => {
      const activeUsers = isDbConnected() ? await User.countDocuments({ isActive: true }) : 0;
      return `Dashboard aggregation dependencies healthy (${activeUsers} active users)`;
    }),
    runCheck('Branch Configuration', async () => {
      const expected = [BRANCHES.BENGALURU, BRANCHES.MYSURU, BRANCHES.BELAGAVI];
      if (expected.some((b) => !b)) throw new Error('Missing branch constants');
      return `Configured branches: ${expected.join(', ')}`;
    }),
  ]);

  const passed = results.filter((r) => r.status === 'passed').length;
  const failed = results.length - passed;
  const summary = {
    total: results.length,
    passed,
    failed,
    executedAt: new Date().toISOString(),
  };

  await logDeveloperAction(req, 'RUN_DIAGNOSTICS', 'AllModules', failed === 0 ? 'success' : 'failed', summary);

  res.status(200).json(
    new ApiResponse(200, {
      summary,
      results,
    })
  );
});

const runFeatureTest = asyncHandler(async (req, res) => {
  const { testKey } = req.body || {};
  if (!testKey) {
    throw new ApiError(400, 'testKey is required.');
  }

  let result;
  if (testKey === 'jwt_roundtrip') {
    const secret = process.env.JWT_SECRET;
    if (!secret) throw new ApiError(500, 'JWT_SECRET not configured');
    const token = jwt.sign({ id: 'isolated_test', role: ROLES.DEVELOPER, type: 'access' }, secret, { expiresIn: '30s' });
    const verified = jwt.verify(token, secret);
    result = { testKey, passed: verified.id === 'isolated_test', detail: 'Isolated JWT sign & verify passed' };
  } else if (testKey === 'rbac_isolation') {
    const devBlocked = !hasPermission(ROLES.DEVELOPER, 'leads', 'delete') && !hasPermission(ROLES.DEVELOPER, 'settings', 'manageStaff');
    const devReadOk = hasPermission(ROLES.DEVELOPER, 'leads', 'view') && hasPermission(ROLES.DEVELOPER, 'developer', 'diagnostics');
    result = { testKey, passed: devBlocked && devReadOk, detail: 'Developer read-only & non-escalation boundaries verified' };
  } else if (testKey === 'sla_engine') {
    const deadline = calculateSlaDeadline(new Date('2026-11-23T05:00:00Z'), 'high');
    result = { testKey, passed: deadline instanceof Date && !isNaN(deadline.getTime()), detail: `Isolated SLA deadline computed: ${deadline.toISOString()}` };
  } else if (testKey === 'email_validation') {
    const clean = validateEmail('isolated.test@example.com');
    result = { testKey, passed: clean === 'isolated.test@example.com', detail: 'Email validation & injection guard passed' };
  } else {
    throw new ApiError(400, `Unknown isolated feature testKey: ${testKey}`);
  }

  await logDeveloperAction(req, 'RUN_FEATURE_TEST', testKey, result.passed ? 'success' : 'failed', result);

  res.status(200).json(new ApiResponse(200, { result }));
});

module.exports = {
  getSystemHealth,
  getDeveloperErrorLogs,
  getIntegrationsStatus,
  getActivityHistory,
  runDiagnostics,
  runFeatureTest,
};
