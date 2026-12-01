const { describe, it, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const jwt = require('jsonwebtoken');
const bcrypt = require('bcryptjs');

process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'test-developer-diagnostics-jwt-secret-32chars!';
process.env.DEVELOPER_SETUP_KEY = 'dev-setup-key-for-isolated-tests-only';

const app = require('../src/app');
const { mockReqRes } = require('./helpers/testApp');
const { ROLES, BRANCHES } = require('../src/config/constants');
const { hasPermission } = require('../src/config/roles');
const { requireBranchAccess } = require('../src/middleware/branchMiddleware');
const User = require('../src/modules/users/user.model');
const SystemSetup = require('../src/modules/auth/systemSetup.model');
const DeveloperAuditLog = require('../src/modules/developer/developerAuditLog.model');
const {
  redactValue,
  recordErrorLog,
  getErrorLogs,
  clearErrorLogsForTesting,
} = require('../src/modules/developer/errorLogBuffer');

function invokeApp(options = {}) {
  return new Promise((resolve) => {
    const { req, res } = mockReqRes({
      method: options.method || 'GET',
      url: options.url || '/health',
      headers: options.headers || {},
      body: options.body || {},
    });

    let finished = false;
    const finish = () => {
      if (!finished) {
        finished = true;
        resolve({ req, res });
      }
    };

    const origJson = res.json.bind(res);
    res.json = function (data) {
      origJson(data);
      finish();
      return this;
    };

    const origSend = res.send.bind(res);
    res.send = function (data) {
      origSend(data);
      finish();
      return this;
    };

    res.end = function () {
      finish();
      return this;
    };

    app.handle(req, res, (err) => {
      if (err) {
        res.error = err;
        res.statusCode = err.statusCode || err.status || 500;
        res.body = {
          success: false,
          statusCode: res.statusCode,
          message: err.message,
        };
      }
      finish();
    });
  });
}

describe('Developer Access & System Diagnostics Suite', () => {
  const origUserFindById = User.findById;
  const origUserFindOne = User.findOne;
  const origUserExists = User.exists;
  const origUserCreate = User.create;
  const origSetupFindOne = SystemSetup.findOne;
  const origSetupFindOneAndUpdate = SystemSetup.findOneAndUpdate;
  const origSetupCreate = SystemSetup.create;
  const origAuditCreate = DeveloperAuditLog.create;

  const devUser = {
    _id: '673a00000000000000000001',
    name: 'Dev Inspector',
    email: 'dev@aeterna.com',
    role: ROLES.DEVELOPER,
    branch: BRANCHES.ALL,
    isActive: true,
    tokenVersion: 0,
    mustChangePassword: false,
  };

  const superAdminUser = {
    _id: '673a00000000000000000002',
    name: 'Super Admin',
    email: 'admin@aeterna.com',
    role: ROLES.SUPER_ADMIN,
    branch: BRANCHES.ALL,
    isActive: true,
    tokenVersion: 0,
    mustChangePassword: false,
  };

  const signTokenFor = (u) =>
    jwt.sign({ id: u._id, role: u.role, branch: u.branch, tokenVersion: 0, type: 'access' }, process.env.JWT_SECRET, {
      expiresIn: '5m',
    });

  beforeEach(() => {
    clearErrorLogsForTesting();
    DeveloperAuditLog.create = async () => ({ _id: 'audit_1' });
  });

  afterEach(() => {
    User.findById = origUserFindById;
    User.findOne = origUserFindOne;
    User.exists = origUserExists;
    User.create = origUserCreate;
    SystemSetup.findOne = origSetupFindOne;
    SystemSetup.findOneAndUpdate = origSetupFindOneAndUpdate;
    SystemSetup.create = origSetupCreate;
    DeveloperAuditLog.create = origAuditCreate;
  });

  it('1. RBAC matrix separates Developer read-only permissions from production writes', () => {
    assert.equal(hasPermission(ROLES.DEVELOPER, 'developer', 'console'), true);
    assert.equal(hasPermission(ROLES.DEVELOPER, 'developer', 'diagnostics'), true);
    assert.equal(hasPermission(ROLES.DEVELOPER, 'leads', 'view'), true);
    assert.equal(hasPermission(ROLES.DEVELOPER, 'leads', 'delete'), false);
    assert.equal(hasPermission(ROLES.DEVELOPER, 'leads', 'create'), false);
    assert.equal(hasPermission(ROLES.DEVELOPER, 'settings', 'manageStaff'), false);
    assert.equal(hasPermission(ROLES.SUPER_ADMIN, 'settings', 'manageStaff'), true);
    assert.equal(hasPermission(ROLES.SUPER_ADMIN, 'developer', 'console'), false);
  });

  it('2. Blocks Developer from mutating production business data or escalating privileges (403)', async () => {
    User.findById = () => ({ select: async () => devUser });
    const token = signTokenFor(devUser);

    const writeLead = await invokeApp({
      method: 'POST',
      url: '/api/v1/leads',
      headers: { authorization: `Bearer ${token}` },
      body: { name: 'Blocked Test', phone_number: '+919999999999' },
    });
    assert.equal(writeLead.res.statusCode, 403);

    const registerStaff = await invokeApp({
      method: 'POST',
      url: '/api/v1/auth/register',
      headers: { authorization: `Bearer ${token}` },
      body: { email: 'hack@aeterna.com' },
    });
    assert.equal(registerStaff.res.statusCode, 403);
  });

  it('3. Blocks non-developer (Super Admin) from Developer Console APIs (403)', async () => {
    User.findById = () => ({ select: async () => superAdminUser });
    const token = signTokenFor(superAdminUser);

    const healthRes = await invokeApp({
      method: 'GET',
      url: '/api/v1/developer/health',
      headers: { authorization: `Bearer ${token}` },
    });
    assert.equal(healthRes.res.statusCode, 403);

    const diagRes = await invokeApp({
      method: 'POST',
      url: '/api/v1/developer/diagnostics/run',
      headers: { authorization: `Bearer ${token}` },
    });
    assert.equal(diagRes.res.statusCode, 403);
  });

  it('4. Grants Developer cross-branch inspection access via requireBranchAccess', () => {
    const mw = requireBranchAccess();
    const req = { user: devUser, query: { branch: 'mysuru' }, params: {}, body: {}, headers: {} };
    let nextErr = null;
    mw(req, {}, (err) => {
      nextErr = err || null;
    });
    assert.equal(nextErr, null);
    assert.equal(req.branchScope, 'mysuru');
  });

  it('5. Runs one-click diagnostics across all 10 required modules and isolated feature tests', async () => {
    User.findById = () => ({ select: async () => devUser });
    const token = signTokenFor(devUser);

    const diagRes = await invokeApp({
      method: 'POST',
      url: '/api/v1/developer/diagnostics/run',
      headers: { authorization: `Bearer ${token}` },
    });
    assert.equal(diagRes.res.statusCode, 200);
    assert.equal(diagRes.res.body.summary.total, 10);
    assert.equal(diagRes.res.body.results.length, 10);

    const featureRes = await invokeApp({
      method: 'POST',
      url: '/api/v1/developer/feature-tests/run',
      headers: { authorization: `Bearer ${token}` },
      body: { testKey: 'rbac_isolation' },
    });
    assert.equal(featureRes.res.statusCode, 200);
    assert.equal(featureRes.res.body.result.passed, true);
  });

  it('6. Redacts secrets, tokens, and connection strings from diagnostic error logs', () => {
    const redacted = redactValue({
      password: 'SecretPassword@123',
      authorization: 'Bearer eyJhbGciOiJIUzI1NiJ9.payload.sig',
      note: 'Failed connecting mongodb+srv://user:pass@cluster.mongodb.net/db with re_secret123',
    });
    assert.equal(redacted.password, '[REDACTED]');
    assert.equal(redacted.authorization, '[REDACTED]');
    assert.ok(!redacted.note.includes('pass@cluster'));
    assert.ok(!redacted.note.includes('re_secret123'));

    recordErrorLog({
      statusCode: 500,
      method: 'GET',
      path: '/api/v1/test',
      message: 'Error with Bearer abc.def.ghi',
    });
    const logs = getErrorLogs();
    assert.equal(logs.length, 1);
    assert.ok(!logs[0].message.includes('abc.def.ghi'));
  });

  it('7. Enforces one-time Developer Key invalidation and Developer-OTP Super Admin creation with funny 403 when already exists', async () => {
    SystemSetup.findOne = async () => ({
      key: 'singleton',
      developerProvisioned: true,
      developerKeyInvalidated: true,
    });

    const lockedSetup = await invokeApp({
      method: 'POST',
      url: '/api/v1/auth/setup-developer',
      headers: { 'x-developer-key': process.env.DEVELOPER_SETUP_KEY },
      body: { name: 'Dev', email: 'dev@aeterna.com', password: 'Password@123' },
    });
    assert.equal(lockedSetup.res.statusCode, 403);

    // Developer authenticated OTP check: invalid OTP rejected
    User.findById = () => ({ select: async () => devUser });
    const devToken = signTokenFor(devUser);

    const validOtpHash = await bcrypt.hash('654321', 6);
    SystemSetup.findOne = () => ({
      select: async () => ({
        key: 'singleton',
        superAdminOtpHash: validOtpHash,
        superAdminOtpExpiresAt: new Date(Date.now() + 60000),
      }),
    });
    User.exists = async () => false;

    const badOtp = await invokeApp({
      method: 'POST',
      url: '/api/v1/auth/setup-super-admin-otp',
      headers: { authorization: `Bearer ${devToken}` },
      body: { name: 'Admin', email: 'admin@aeterna.com', password: 'Password@123', otp: '000000' },
    });
    assert.equal(badOtp.res.statusCode, 401);

    // When Super Admin already exists, return 403 with funny English message
    User.exists = async () => true;
    const alreadyExistsRes = await invokeApp({
      method: 'POST',
      url: '/api/v1/auth/request-super-admin-otp',
      headers: { authorization: `Bearer ${devToken}` },
    });
    assert.equal(alreadyExistsRes.res.statusCode, 403);
    assert.match(alreadyExistsRes.res.body.message, /Supreme Commander throne is already claimed/i);
  });

  it('8. Unified /auth/login returns DB role for both Developer and Super Admin and logs Developer login', async () => {
    let auditRecorded = false;
    DeveloperAuditLog.create = async (doc) => {
      if (doc.action === 'DEVELOPER_LOGIN') auditRecorded = true;
      return { _id: 'audit_login' };
    };

    User.findOne = () => ({
      select: async () => ({
        ...devUser,
        toObject: () => ({ ...devUser }),
        isLocked: () => false,
        matchPassword: async () => true,
        resetFailedLogin: async () => {},
      }),
    });

    const devLoginRes = await invokeApp({
      method: 'POST',
      url: '/api/v1/auth/login',
      body: { email: 'dev@aeterna.com', password: 'Password@123' },
    });
    assert.equal(devLoginRes.res.statusCode, 200);
    assert.equal(devLoginRes.res.body.user.role, ROLES.DEVELOPER);
    assert.equal(auditRecorded, true);

    User.findOne = () => ({
      select: async () => ({
        ...superAdminUser,
        toObject: () => ({ ...superAdminUser }),
        isLocked: () => false,
        matchPassword: async () => true,
        resetFailedLogin: async () => {},
      }),
    });

    const adminLoginRes = await invokeApp({
      method: 'POST',
      url: '/api/v1/auth/login',
      body: { email: 'admin@aeterna.com', password: 'Password@123' },
    });
    assert.equal(adminLoginRes.res.statusCode, 200);
    assert.equal(adminLoginRes.res.body.user.role, ROLES.SUPER_ADMIN);
  });
});
