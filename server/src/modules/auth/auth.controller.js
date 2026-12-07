const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const User = require('../users/user.model');
const UserAvatar = require('../users/userAvatar.model');
const SystemSetup = require('./systemSetup.model');
const DeveloperAuditLog = require('../developer/developerAuditLog.model');
const { validatePasswordComplexity } = require('../../utils/passwordPolicy');
const { parseMultipartSingleFile, validateAndConvertToWebp } = require('../../utils/imageWebp');
const { sendPasswordResetOTP, sendSuperAdminProvisioningOTP } = require('../../services/emailService');
const {
  asyncHandler,
  ApiError,
  ApiResponse,
  generateAccessToken,
  generateRefreshToken,
  setTokenCookies,
  exclude,
} = require('../../utils/devilWrapper');
const { JWT, ROLES, BRANCHES } = require('../../config/constants');
const {
  checkRotatedTokenReuse,
  recordRotatedToken,
  clearRotatedTokensForTesting,
} = require('./tokenTracker');
const {
  ROLE_LABELS,
  ROLE_DESCRIPTIONS,
  ROLE_PERMISSIONS,
  hasPermission,
  getRolePermissions,
} = require('../../config/roles');

/**
 * SEC-02: Constant-Time Developer Key Verification
 * Enforces fail-closed validation: If DEVELOPER_SETUP_KEY is not configured in the environment,
 * provisioning is strictly rejected. Comparison uses crypto.timingSafeEqual on SHA-256 digests
 * to prevent side-channel timing analysis while safely handling variable buffer lengths.
 */
const verifyDeveloperKey = (devKey) => {
  const expectedKey = process.env.DEVELOPER_SETUP_KEY;
  if (!expectedKey || typeof expectedKey !== 'string' || !expectedKey.trim()) {
    throw new ApiError(
      500,
      'Server configuration error: Super Admin provisioning is disabled because DEVELOPER_SETUP_KEY is not configured.'
    );
  }

  if (!devKey || typeof devKey !== 'string') {
    return false;
  }

  const hashProvided = crypto.createHash('sha256').update(devKey.trim()).digest();
  const hashExpected = crypto.createHash('sha256').update(expectedKey.trim()).digest();

  return crypto.timingSafeEqual(hashProvided, hashExpected);
};

/**
 * Sign JWT token for user (Fail-Closed if JWT_SECRET missing)
 * SEC-04: Embeds current tokenVersion to support instant session invalidation
 * SEC-VULN-10: Short-lived access token (15m), single-use refresh token rotation with
 * unique tokenId, explicit type separation, and absolute session tracking (sessionCreatedAt).
 */
const createTokens = (user, sessionCreatedAt = null) => {
  const jwtSecret = process.env.JWT_SECRET;
  if (!jwtSecret) {
    throw new ApiError(500, 'Server configuration error: JWT_SECRET is not configured.');
  }

  const tokenVersion = user.tokenVersion !== undefined ? user.tokenVersion : 0;
  const nowSeconds = Math.floor(Date.now() / 1000);
  const sessionStartedAt =
    sessionCreatedAt !== null && sessionCreatedAt !== undefined
      ? Number(sessionCreatedAt)
      : nowSeconds;

  const accessToken = jwt.sign(
    {
      id: user._id,
      role: user.role,
      branch: user.branch,
      tokenVersion,
      mustChangePassword: Boolean(user.mustChangePassword),
      type: 'access',
    },
    jwtSecret,
    { expiresIn: JWT.ACCESS_EXPIRES_IN }
  );

  const tokenId = crypto.randomUUID();
  const refreshToken = jwt.sign(
    {
      id: user._id,
      tokenVersion,
      sessionCreatedAt: sessionStartedAt,
      tokenId,
      type: 'refresh',
    },
    jwtSecret,
    { expiresIn: JWT.REFRESH_EXPIRES_IN }
  );

  return { accessToken, refreshToken, tokenId, sessionCreatedAt: sessionStartedAt };
};

const getOrCreateSetupState = async () => {
  let state = await SystemSetup.findOne({ key: 'singleton' });
  if (!state) {
    state = await SystemSetup.create({ key: 'singleton' });
  }
  return state;
};

const setupDeveloper = asyncHandler(async (req, res) => {
  const setupState = await getOrCreateSetupState();
  if (setupState.developerKeyInvalidated || setupState.developerProvisioned) {
    throw new ApiError(403, 'Initial Developer setup has already been completed or key is invalidated.');
  }

  const devKey =
    req.headers['x-developer-key'] ||
    req.headers['x-setup-key'] ||
    (req.body && (req.body.developerKey || req.body.setupKey));

  if (!verifyDeveloperKey(devKey)) {
    throw new ApiError(403, 'Invalid Developer Key. Developer provisioning denied.');
  }

  const developerExists = await User.exists({ role: ROLES.DEVELOPER });
  if (developerExists) {
    throw new ApiError(403, 'A Developer account has already been provisioned.');
  }

  const { name, email, password, phone } = req.body || {};
  if (!name || !email || !password) {
    throw new ApiError(400, 'Name, email, and password are required to create Developer account.');
  }

  const passwordPolicyCheck = validatePasswordComplexity(password);
  if (!passwordPolicyCheck.valid) {
    throw new ApiError(400, passwordPolicyCheck.message);
  }

  const cleanEmail = email.toLowerCase().trim();
  const existingUser = await User.findOne({ email: cleanEmail });
  if (existingUser) {
    throw new ApiError(409, 'An account with this email address already exists.');
  }

  const devUser = await User.create({
    name: name.trim(),
    email: cleanEmail,
    password,
    role: ROLES.DEVELOPER,
    branch: BRANCHES.ALL,
    phone: phone ? phone.trim() : undefined,
  });

  await SystemSetup.findOneAndUpdate(
    { key: 'singleton' },
    { developerProvisioned: true, developerKeyInvalidated: true },
    { upsert: true }
  );

  await DeveloperAuditLog.create({
    actorId: devUser._id,
    actorEmail: devUser.email,
    action: 'DEVELOPER_ACCOUNT_PROVISIONED',
    target: 'SystemSetup',
    status: 'success',
    ip: req.ip || '',
  }).catch(() => null);

  const safeUser = devUser.toObject();
  delete safeUser.password;
  delete safeUser.failedLoginAttempts;
  delete safeUser.lockUntil;
  delete safeUser.__v;

  res.status(201).json(
    new ApiResponse(201, {
      message: 'Developer account provisioned successfully. Developer Key is now permanently invalidated.',
      user: safeUser,
    })
  );
});

const SUPER_ADMIN_EXISTS_MSG =
  "Hold up, Chief! 👑 The Supreme Commander throne is already claimed! Only ONE Super Admin can exist in this realm. 🦁🚫";

const requestSuperAdminOtp = asyncHandler(async (req, res) => {
  const superAdminExists = await User.exists({ role: ROLES.SUPER_ADMIN });
  if (superAdminExists) {
    throw new ApiError(403, SUPER_ADMIN_EXISTS_MSG);
  }

  const { name, email, password } = req.body || {};
  if (!name || !email || !password) {
    throw new ApiError(400, 'Super Admin name, email, and password are required before sending OTP.');
  }

  const passwordPolicyCheck = validatePasswordComplexity(password);
  if (!passwordPolicyCheck.valid) {
    throw new ApiError(400, passwordPolicyCheck.message);
  }

  const existingTarget = await User.exists({ email: email.toLowerCase().trim() });
  if (existingTarget) {
    throw new ApiError(409, 'An account with this Super Admin email already exists.');
  }

  const developerEmail = (req.user?.email || '').toLowerCase().trim();
  if (!developerEmail) {
    throw new ApiError(400, 'Authenticated Developer email is required to dispatch OTP.');
  }

  const otp = String(crypto.randomInt(100000, 999999));
  const otpHash = await bcrypt.hash(otp, 10);

  await SystemSetup.findOneAndUpdate(
    { key: 'singleton' },
    {
      superAdminOtpHash: otpHash,
      superAdminOtpExpiresAt: new Date(Date.now() + 10 * 60 * 1000),
      superAdminOtpTargetEmail: developerEmail,
    },
    { upsert: true }
  );

  try {
    await sendSuperAdminProvisioningOTP({
      toEmail: developerEmail,
      otp,
      recipientName: req.user?.name || 'Developer',
      targetName: name.trim(),
      targetEmail: email.toLowerCase().trim(),
    });
  } catch (err) {
    throw new ApiError(502, `Failed to send verification OTP email: ${err?.message || 'Email service error'}`);
  }

  await DeveloperAuditLog.create({
    actorId: req.user._id,
    actorEmail: developerEmail,
    action: 'REQUEST_SUPER_ADMIN_OTP',
    target: 'SystemSetup',
    status: 'success',
    ip: req.ip || '',
  }).catch(() => null);

  const maskedContact = developerEmail.replace(/(.{2})(.*)(@.*)/, '$1***$3');
  res.status(200).json(
    new ApiResponse(200, {
      message: `Super Admin verification OTP dispatched to your Developer email (${maskedContact}).`,
      expiresInMinutes: 10,
    })
  );
});

const setupSuperAdminWithOtp = asyncHandler(async (req, res) => {
  const superAdminExists = await User.exists({ role: ROLES.SUPER_ADMIN });
  if (superAdminExists) {
    throw new ApiError(403, SUPER_ADMIN_EXISTS_MSG);
  }

  const setupState = await SystemSetup.findOne({ key: 'singleton' }).select('+superAdminOtpHash');
  if (!setupState || !setupState.superAdminOtpHash || !setupState.superAdminOtpExpiresAt) {
    throw new ApiError(400, 'No active Super Admin OTP request found. Request an OTP first.');
  }

  const { name, email, password, otp, phone } = req.body || {};
  if (!name || !email || !password || !otp) {
    throw new ApiError(400, 'Name, email, password, and verification OTP are required.');
  }

  if (Date.now() > new Date(setupState.superAdminOtpExpiresAt).getTime()) {
    throw new ApiError(400, 'Super Admin setup OTP has expired. Please request a new OTP.');
  }

  const isOtpValid = await bcrypt.compare(String(otp).trim(), setupState.superAdminOtpHash);
  if (!isOtpValid) {
    throw new ApiError(401, 'Invalid Super Admin verification OTP.');
  }

  const passwordPolicyCheck = validatePasswordComplexity(password);
  if (!passwordPolicyCheck.valid) {
    throw new ApiError(400, passwordPolicyCheck.message);
  }

  const cleanEmail = email.toLowerCase().trim();
  const existingUser = await User.findOne({ email: cleanEmail });
  if (existingUser) {
    throw new ApiError(409, 'An account with this email address already exists.');
  }

  const superAdmin = await User.create({
    name: name.trim(),
    email: cleanEmail,
    password,
    role: ROLES.SUPER_ADMIN,
    branch: BRANCHES.ALL,
    phone: phone ? phone.trim() : undefined,
  });

  setupState.superAdminProvisioned = true;
  setupState.developerKeyInvalidated = true;
  setupState.superAdminOtpHash = null;
  setupState.superAdminOtpExpiresAt = null;
  setupState.setupCompletedAt = new Date();
  await setupState.save();

  await DeveloperAuditLog.create({
    actorId: req.user._id,
    actorEmail: req.user.email,
    action: 'PROVISION_SUPER_ADMIN',
    target: superAdmin.email,
    status: 'success',
    ip: req.ip || '',
  }).catch(() => null);

  const safeUser = superAdmin.toObject();
  delete safeUser.password;
  delete safeUser.failedLoginAttempts;
  delete safeUser.lockUntil;
  delete safeUser.__v;

  res.status(201).json(
    new ApiResponse(201, {
      message: 'Super Admin provisioned successfully via Developer OTP verification.',
      user: safeUser,
    })
  );
});

/**
 * Provision a new staff user (Super Admin Only)
 * POST /api/v1/auth/register
 */
const register = asyncHandler(async (req, res) => {
  const { name, email, password, role, branch, phone } = req.body;

  // Security Check: Guard Super Admin creation
  const isSuperAdminRole = role && (
    role.toLowerCase() === ROLES.SUPER_ADMIN ||
    role.toLowerCase() === 'superadmin' ||
    role.toLowerCase() === 'super-admin'
  );

  if (isSuperAdminRole) {
    const superAdminExists = await User.exists({ role: ROLES.SUPER_ADMIN });
    if (superAdminExists) {
      throw new ApiError(
        403,
        "Hold up, Chief! 👑 There can only be ONE Super Admin in this system, and that throne is already claimed! Duplicate Super Admin creation is strictly prohibited. 🦁🛑"
      );
    }

    const devKey =
      req.headers['x-developer-key'] ||
      req.headers['x-setup-key'] ||
      (req.body && (req.body.developerKey || req.body.setupKey));

    if (!verifyDeveloperKey(devKey)) {
      throw new ApiError(
        403,
        "Nice try, Sherlock! 🕵️‍♂️ Trying to register Super Admin role without the secret Developer Key? Access Denied! 🚫🔐"
      );
    }
  }

  const cleanEmail = email ? email.toLowerCase().trim() : '';
  const existingUser = await User.findOne({ email: cleanEmail });
  if (existingUser) {
    throw new ApiError(409, 'An account with this email address already exists.');
  }

  let user;
  try {
    user = await User.create({
      name,
      email: cleanEmail,
      password,
      role: role || ROLES.COUNSELLOR,
      branch: branch || BRANCHES.BENGALURU,
      phone,
    });
  } catch (err) {
    // SEC-01: Gracefully handle concurrent duplicate Super Admin or duplicate email errors
    if (err.code === 11000) {
      if (err.keyPattern && err.keyPattern.role) {
        throw new ApiError(
          403,
          "Hold up, Chief! 👑 There can only be ONE Super Admin in this system, and that throne is already claimed! Duplicate Super Admin creation is strictly prohibited. 🦁🛑"
        );
      }
      if (err.keyPattern && err.keyPattern.email) {
        throw new ApiError(409, 'An account with this email address already exists.');
      }
    }
    throw err;
  }

  const safeUser = exclude ? exclude(user.toObject(), ['password', '__v']) : user.toObject();
  delete safeUser.password;
  delete safeUser.failedLoginAttempts;
  delete safeUser.lockUntil;
  delete safeUser.__v;

  res.status(201).json(
    new ApiResponse(201, {
      message: 'Staff user provisioned successfully',
      user: safeUser,
    })
  );
});

/**
 * Login user
 * POST /api/v1/auth/login
 */
const login = asyncHandler(async (req, res) => {
  const { email, password } = req.body || {};
  const cleanEmail = email ? email.toLowerCase().trim() : '';

  if (!cleanEmail || !password) {
    throw new ApiError(400, 'Email and password are required.');
  }

  const user = await User.findOne({ email: cleanEmail }).select('+password');
  if (!user) {
    throw new ApiError(401, 'Invalid email or password.');
  }

  if (user.isLocked()) {
    const remainingMinutes = Math.max(1, Math.ceil((user.lockUntil.getTime() - Date.now()) / (60 * 1000)));
    throw new ApiError(
      423,
      `Account is temporarily locked due to multiple failed login attempts. Please try again in ${remainingMinutes} minute(s).`
    );
  }

  const isPasswordMatch = await user.matchPassword(password);
  if (!isPasswordMatch) {
    await user.recordFailedLogin();
    throw new ApiError(401, 'Invalid email or password.');
  }

  if (!user.isActive) {
    throw new ApiError(403, 'Your account has been deactivated. Please contact an administrator.');
  }

  await user.resetFailedLogin();

  const { accessToken, refreshToken } = createTokens(user);

  if (setTokenCookies && typeof setTokenCookies === 'function') {
    try {
      setTokenCookies(res, accessToken, refreshToken);
    } catch (_) {}
  }

  if (user.role === ROLES.DEVELOPER) {
    await DeveloperAuditLog.create({
      actorId: user._id,
      actorEmail: user.email,
      action: 'DEVELOPER_LOGIN',
      target: 'AuthLogin',
      status: 'success',
      ip: req.ip || '',
    }).catch(() => null);
  }

  const safeUser = exclude ? exclude(user.toObject(), ['password', '__v']) : user.toObject();
  delete safeUser.password;
  delete safeUser.failedLoginAttempts;
  delete safeUser.lockUntil;
  delete safeUser.__v;
  safeUser.mustChangePassword = Boolean(user.mustChangePassword);

  res.status(200).json(
    new ApiResponse(200, {
      message: 'Authentication successful',
      user: safeUser,
      token: accessToken,
      refreshToken,
    })
  );
});

/**
 * Get current authenticated user profile
 * GET /api/v1/auth/me
 */
const getMe = asyncHandler(async (req, res) => {
  res.status(200).json(
    new ApiResponse(200, {
      message: 'Current profile retrieved successfully',
      user: req.user,
    })
  );
});

/**
 * Logout user
 * POST /api/v1/auth/logout
 * SEC-04: Increments tokenVersion on User document to immediately invalidate all existing
 * JWT access & refresh tokens across all client instances, preventing zombie sessions.
 */
const logout = asyncHandler(async (req, res) => {
  let token = null;
  if (req.cookies && req.cookies.accessToken) {
    token = req.cookies.accessToken;
  } else if (req.headers.authorization && req.headers.authorization.startsWith('Bearer ')) {
    token = req.headers.authorization.split(' ')[1];
  } else if (req.cookies && req.cookies.refreshToken) {
    token = req.cookies.refreshToken;
  } else if (req.body && req.body.refreshToken) {
    token = req.body.refreshToken;
  }

  const userId = req.user ? req.user._id : null;

  if (userId) {
    await User.updateOne({ _id: userId }, { $inc: { tokenVersion: 1 } });
  } else if (token) {
    try {
      const jwtSecret = process.env.JWT_SECRET;
      if (jwtSecret) {
        const decoded = jwt.verify(token, jwtSecret);
        if (decoded && decoded.id) {
          await User.updateOne({ _id: decoded.id }, { $inc: { tokenVersion: 1 } });
        }
      }
    } catch (_) {
      // If token is invalid or expired, proceed with cookie cleanup
    }
  }

  const isProduction = process.env.NODE_ENV === 'production';

  res.clearCookie('accessToken', {
    httpOnly: true,
    secure: isProduction,
    sameSite: isProduction ? 'strict' : 'lax',
  });

  res.clearCookie('refreshToken', {
    httpOnly: true,
    secure: isProduction,
    sameSite: isProduction ? 'strict' : 'lax',
  });

  res.status(200).json(new ApiResponse(200, 'Logged out successfully'));
});

/**
 * Refresh access token
 * POST /api/v1/auth/refresh
 * SEC-VULN-10: Enforces refresh token rotation, reuse detection with concurrent grace window,
 * absolute session expiration (30 days maximum), and token type separation.
 */
const refresh = asyncHandler(async (req, res) => {
  const jwtSecret = process.env.JWT_SECRET;
  if (!jwtSecret) {
    throw new ApiError(500, 'Server configuration error: JWT_SECRET is not configured.');
  }

  let token = null;
  if (req.cookies && req.cookies.refreshToken) {
    token = req.cookies.refreshToken;
  } else if (req.body && req.body.refreshToken) {
    token = req.body.refreshToken;
  }

  if (!token) {
    throw new ApiError(401, 'Authentication required. No refresh token provided.');
  }

  let decoded;
  try {
    decoded = jwt.verify(token, jwtSecret);
  } catch (err) {
    throw new ApiError(401, 'Invalid or expired refresh token.');
  }

  // SEC-VULN-10: Token type separation - ensure access tokens cannot be used to refresh
  if (decoded.type && decoded.type !== 'refresh') {
    throw new ApiError(401, 'Invalid token type: expected a refresh token.');
  }

  const user = await User.findById(decoded.id).select('-password');
  if (!user) {
    throw new ApiError(401, 'Authenticated user no longer exists.');
  }

  if (!user.isActive) {
    throw new ApiError(403, 'Your account has been deactivated. Please contact an administrator.');
  }

  // SEC-04: Validate refresh token version to reject revoked sessions
  const userTokenVersion = user.tokenVersion || 0;
  const tokenVersion = decoded.tokenVersion !== undefined ? decoded.tokenVersion : 0;
  if (tokenVersion !== userTokenVersion) {
    throw new ApiError(401, 'Refresh token has been revoked or expired. Please log in again.');
  }

  // SEC-VULN-10: Absolute Session Lifetime Enforcement (30 days maximum)
  const sessionCreatedAt = decoded.sessionCreatedAt || decoded.iat || Math.floor(Date.now() / 1000);
  const absoluteMaxSeconds = (JWT.ABSOLUTE_SESSION_EXPIRES_IN_DAYS || 30) * 24 * 60 * 60;
  const nowSeconds = Math.floor(Date.now() / 1000);
  if (nowSeconds - sessionCreatedAt > absoluteMaxSeconds) {
    throw new ApiError(401, 'Absolute session lifetime (30 days) has expired. Please log in again.');
  }

  // SEC-VULN-10: Refresh Token Rotation & Reuse Detection
  const tokenKey = decoded.tokenId || crypto.createHash('sha256').update(String(token)).digest('hex');
  const rotationCheck = checkRotatedTokenReuse(tokenKey);

  const safeUser = exclude ? exclude(user.toObject(), ['password', '__v']) : user.toObject();
  delete safeUser.password;
  delete safeUser.failedLoginAttempts;
  delete safeUser.lockUntil;
  delete safeUser.tokenVersion;
  delete safeUser.__v;

  if (rotationCheck.isConcurrentReplay) {
    // Within grace window (concurrent network requests / rapid retries):
    // Replay the already-rotated token set so in-flight requests succeed safely
    if (setTokenCookies && typeof setTokenCookies === 'function') {
      try {
        setTokenCookies(res, rotationCheck.tokens.accessToken, rotationCheck.tokens.refreshToken);
      } catch (_) { }
    }

    return res.status(200).json(
      new ApiResponse(200, {
        message: 'Token refreshed successfully',
        token: rotationCheck.tokens.accessToken,
        refreshToken: rotationCheck.tokens.refreshToken,
        user: safeUser,
      })
    );
  }

  if (rotationCheck.isReused) {
    // Reuse detected outside grace period! Invalidate user session immediately
    await User.updateOne({ _id: user._id }, { $inc: { tokenVersion: 1 } });
    throw new ApiError(401, 'Invalid or expired refresh token: token reuse detected. Please log in again.');
  }

  // Issue new rotated token pair preserving original sessionCreatedAt
  const { accessToken, refreshToken: newRefreshToken } = createTokens(user, sessionCreatedAt);

  // Record old token as rotated
  recordRotatedToken(tokenKey, {
    userId: String(user._id),
    rotatedAt: Date.now(),
    sessionCreatedAt,
    tokens: { accessToken, refreshToken: newRefreshToken },
  });

  if (setTokenCookies && typeof setTokenCookies === 'function') {
    try {
      setTokenCookies(res, accessToken, newRefreshToken);
    } catch (_) { }
  }

  res.status(200).json(
    new ApiResponse(200, {
      message: 'Token refreshed successfully',
      token: accessToken,
      refreshToken: newRefreshToken,
      user: safeUser,
    })
  );
});

/**
 * Retrieve the full system role permission matrix & metadata
 * GET /api/v1/auth/permissions-matrix
 */
const getPermissionsMatrix = asyncHandler(async (req, res) => {
  res.status(200).json(
    new ApiResponse(200, {
      roles: ROLES,
      roleLabels: ROLE_LABELS,
      roleDescriptions: ROLE_DESCRIPTIONS,
      permissions: ROLE_PERMISSIONS,
      userPermissions: req.user ? getRolePermissions(req.user.role) : null,
      currentUserRole: req.user ? req.user.role : null,
    })
  );
});

/**
 * Check or test whether a role has access to a specific resource & action
 * POST /api/v1/auth/check-permission
 * Body: { resource, action, simulatedRole, enforce }
 */
const checkPermission = asyncHandler(async (req, res) => {
  const { resource, action, simulatedRole, enforce } = req.body || {};

  if (!resource || !action) {
    throw new ApiError(400, 'Both "resource" and "action" are required in request body.');
  }

  // Target role determination:
  let targetRole = req.user?.role || ROLES.COUNSELLOR;
  if (simulatedRole) {
    if (req.user?.role === ROLES.SUPER_ADMIN) {
      targetRole = simulatedRole;
    } else {
      targetRole = req.user?.role;
    }
  }

  const allowed = hasPermission(targetRole, resource, action);

  if (enforce && !allowed) {
    throw new ApiError(
      403,
      `Access forbidden: role [${targetRole}] does not have permission for [${resource}:${action}].`
    );
  }

  res.status(200).json(
    new ApiResponse(200, {
      allowed,
      role: targetRole,
      resource,
      action,
      enforced: !!enforce,
      message: allowed
        ? `Access GRANTED: Role [${targetRole}] is authorized to perform [${action}] on [${resource}].`
        : `Access DENIED: Role [${targetRole}] is forbidden from performing [${action}] on [${resource}].`,
    })
  );
});

/**
 * Step 1: Request Password Reset OTP
 * POST /api/v1/auth/forgot-password
 */
const forgotPassword = asyncHandler(async (req, res) => {
  const { email } = req.body || {};
  const cleanEmail = email ? email.trim().toLowerCase() : '';

  if (!cleanEmail) {
    throw new ApiError(400, 'Please provide your registered email address.');
  }

  const user = await User.findOne({ email: cleanEmail });

  // For security against user enumeration, we still respond with a standard message
  if (!user || !user.isActive) {
    return res.status(200).json(
      new ApiResponse(200, {
        message: 'If an account exists with this email address, a 6-digit verification code has been dispatched.',
      })
    );
  }

  // Generate 6-digit numeric OTP
  const otp = crypto.randomInt(100000, 999999).toString();
  const hashedOtp = await bcrypt.hash(otp, 10);

  // Store hashed OTP valid for 15 minutes
  user.resetOTP = hashedOtp;
  user.resetOTPExpires = new Date(Date.now() + 15 * 60 * 1000);
  await user.save({ validateBeforeSave: false });

  // Dispatch luxury email
  await sendPasswordResetOTP(user.email, otp, user.name);

  // SEC-VULN-05: Completely eliminate devOtp and plaintext OTP leakage across all environments.
  // Maintain generic response structure to prevent user enumeration.
  res.status(200).json(
    new ApiResponse(200, {
      message: 'If an account exists with this email address, a 6-digit verification code has been dispatched.',
    })
  );
});

/**
 * Step 2: Verify 6-Digit Reset OTP
 * POST /api/v1/auth/verify-reset-otp
 */
const verifyResetOTP = asyncHandler(async (req, res) => {
  const { email, otp } = req.body || {};
  const cleanEmail = email ? email.trim().toLowerCase() : '';

  if (!cleanEmail || !otp) {
    throw new ApiError(400, 'Email address and 6-digit verification code are required.');
  }

  const user = await User.findOne({ email: cleanEmail }).select('+resetOTP +resetOTPExpires');

  if (!user || !user.resetOTP || !user.resetOTPExpires) {
    throw new ApiError(400, 'No active reset request found for this email. Please request a new code.');
  }

  if (user.resetOTPExpires < new Date()) {
    throw new ApiError(400, 'Verification code has expired. Please request a new one.');
  }

  const isMatch = await bcrypt.compare(String(otp).trim(), user.resetOTP);
  if (!isMatch) {
    throw new ApiError(400, 'Invalid verification code. Please check your email and try again.');
  }

  // Generate cryptographic single-use resetToken (valid for 15 minutes)
  const rawResetToken = crypto.randomBytes(32).toString('hex');
  const hashedResetToken = crypto.createHash('sha256').update(rawResetToken).digest('hex');

  user.resetToken = hashedResetToken;
  user.resetTokenExpires = new Date(Date.now() + 15 * 60 * 1000);
  user.resetOTP = undefined;
  user.resetOTPExpires = undefined;
  await user.save({ validateBeforeSave: false });

  res.status(200).json(
    new ApiResponse(200, {
      message: 'Verification code confirmed. You may now create a new password.',
      resetToken: rawResetToken,
      email: cleanEmail,
    })
  );
});

/**
 * Step 3: Complete Password Reset with New Password
 * POST /api/v1/auth/reset-password
 */
const resetPassword = asyncHandler(async (req, res) => {
  const { email, resetToken, otp, password, newPassword, confirmPassword } = req.body || {};
  const cleanEmail = email ? email.trim().toLowerCase() : '';
  const candidatePassword = newPassword || password;

  if (!cleanEmail) {
    throw new ApiError(400, 'Email address is required.');
  }

  if (!candidatePassword) {
    throw new ApiError(400, 'New password is required.');
  }

  if (confirmPassword && candidatePassword !== confirmPassword) {
    throw new ApiError(400, 'New password and confirmation password do not match.');
  }

  // Validate password policy
  const complexity = validatePasswordComplexity(candidatePassword);
  if (!complexity.valid) {
    throw new ApiError(400, complexity.message);
  }

  const user = await User.findOne({ email: cleanEmail }).select(
    '+resetToken +resetTokenExpires +resetOTP +resetOTPExpires'
  );

  if (!user) {
    throw new ApiError(404, 'User account not found.');
  }

  // Verify either via resetToken or direct valid OTP
  let authorized = false;

  if (resetToken) {
    const hashedToken = crypto.createHash('sha256').update(String(resetToken).trim()).digest('hex');
    if (
      user.resetToken &&
      user.resetToken === hashedToken &&
      user.resetTokenExpires &&
      user.resetTokenExpires > new Date()
    ) {
      authorized = true;
    }
  } else if (otp && user.resetOTP && user.resetOTPExpires && user.resetOTPExpires > new Date()) {
    const isOtpMatch = await bcrypt.compare(String(otp).trim(), user.resetOTP);
    if (isOtpMatch) {
      authorized = true;
    }
  }

  if (!authorized) {
    throw new ApiError(400, 'Invalid or expired password reset authorization. Please request a new verification code.');
  }

  // Update password and invalidate all existing sessions
  user.password = candidatePassword;
  user.mustChangePassword = false;
  user.tokenVersion = (user.tokenVersion || 0) + 1;
  user.resetOTP = undefined;
  user.resetOTPExpires = undefined;
  user.resetToken = undefined;
  user.resetTokenExpires = undefined;
  user.failedLoginAttempts = 0;
  user.lockUntil = null;
  await user.save();

  res.status(200).json(
    new ApiResponse(200, {
      message: 'Password reset successful. All active sessions have been invalidated. Please log in with your new credentials.',
    })
  );
});

/**
 * Change authenticated user password (Mandatory setup or routine change)
 * POST /api/v1/auth/change-password
 */
const changePassword = asyncHandler(async (req, res) => {
  const { currentPassword, newPassword, confirmPassword } = req.body || {};

  if (!currentPassword || !newPassword) {
    throw new ApiError(400, 'Current password and new password are required.');
  }

  if (confirmPassword && newPassword !== confirmPassword) {
    throw new ApiError(400, 'New password and confirmation password do not match.');
  }

  if (currentPassword === newPassword) {
    throw new ApiError(400, 'New password must be different from current password.');
  }

  const policyCheck = validatePasswordComplexity(newPassword);
  if (!policyCheck.valid) {
    throw new ApiError(400, policyCheck.message);
  }

  // Retrieve user with password hash
  const user = await User.findById(req.user._id).select('+password');
  if (!user) {
    throw new ApiError(404, 'User account not found.');
  }

  const isCurrentMatch = await user.matchPassword(currentPassword);
  if (!isCurrentMatch) {
    throw new ApiError(401, 'Current password is incorrect.');
  }

  // Update password and clear mustChangePassword state
  user.password = newPassword;
  user.mustChangePassword = false;
  // pre-save hook automatically increments tokenVersion and hashes password
  user.failedLoginAttempts = 0;
  user.lockUntil = null;
  await user.save();

  // Issue fresh tokens for the new tokenVersion
  const { accessToken, refreshToken } = createTokens(user);

  if (setTokenCookies && typeof setTokenCookies === 'function') {
    try {
      setTokenCookies(res, accessToken, refreshToken);
    } catch (_) { }
  }

  const safeUser = exclude ? exclude(user.toObject(), ['password', '__v']) : user.toObject();
  delete safeUser.password;
  delete safeUser.failedLoginAttempts;
  delete safeUser.lockUntil;
  delete safeUser.__v;
  safeUser.mustChangePassword = false;

  res.status(200).json(
    new ApiResponse(200, {
      message: 'Password changed successfully. Your account is now fully active.',
      user: safeUser,
      token: accessToken,
      refreshToken,
    })
  );
});

const sanitizeSelfUser = (userDoc) => {
  const raw = userDoc && typeof userDoc.toObject === 'function' ? userDoc.toObject() : { ...userDoc };
  delete raw.password;
  delete raw.failedLoginAttempts;
  delete raw.lockUntil;
  delete raw.tokenVersion;
  delete raw.resetOTP;
  delete raw.resetOTPExpires;
  delete raw.resetToken;
  delete raw.resetTokenExpires;
  delete raw.__v;
  raw.mustChangePassword = Boolean(raw.mustChangePassword);
  return raw;
};

const ALLOWED_LANDING_PAGES = ['dashboard', 'leads', 'pipeline', 'tasks', 'students'];
const ALLOWED_LEADS_VIEWS = ['table', 'cards'];
const ALLOWED_PAGE_SIZES = [10, 20, 50, 100];
const ALLOWED_TABLE_DENSITIES = ['comfortable', 'compact'];
const ALLOWED_NOTIFICATION_KEYS = [
  'leads',
  'followUps',
  'tasks',
  'staffUpdates',
  'announcements',
  'emailAlerts',
];

/**
 * Update current authenticated user's safe profile fields (name, phone only)
 * PATCH /api/v1/auth/me/profile
 */
const updateMyProfile = asyncHandler(async (req, res) => {
  const updates = {};

  if (req.body.name !== undefined) {
    const trimmedName = String(req.body.name || '').trim();
    if (trimmedName.length < 2 || trimmedName.length > 60) {
      throw new ApiError(400, 'Name must be between 2 and 60 characters');
    }
    updates.name = trimmedName;
  }

  if (req.body.phone !== undefined) {
    const trimmedPhone = String(req.body.phone || '').trim();
    if (trimmedPhone.length > 25) {
      throw new ApiError(400, 'Phone number cannot exceed 25 characters');
    }
    updates.phone = trimmedPhone;
  }

  if (Object.keys(updates).length === 0) {
    throw new ApiError(400, 'No valid profile fields provided (allowed: name, phone)');
  }

  const updated = await User.findByIdAndUpdate(
    req.user._id,
    { $set: updates },
    { new: true, runValidators: true }
  );

  if (!updated) {
    throw new ApiError(404, 'User not found');
  }

  res.status(200).json(
    new ApiResponse(200, {
      message: 'Profile updated successfully',
      user: sanitizeSelfUser(updated),
    })
  );
});

/**
 * Update current authenticated user's personal workspace & notification preferences
 * PATCH /api/v1/auth/me/preferences
 */
const updateMyPreferences = asyncHandler(async (req, res) => {
  const {
    defaultLandingPage,
    leadsDefaultView,
    defaultPageSize,
    tableDensity,
    notifications,
  } = req.body || {};

  const prefUpdates = {};

  if (defaultLandingPage !== undefined) {
    if (!ALLOWED_LANDING_PAGES.includes(defaultLandingPage)) {
      throw new ApiError(400, `Invalid defaultLandingPage. Allowed: ${ALLOWED_LANDING_PAGES.join(', ')}`);
    }
    prefUpdates['preferences.defaultLandingPage'] = defaultLandingPage;
  }

  if (leadsDefaultView !== undefined) {
    if (!ALLOWED_LEADS_VIEWS.includes(leadsDefaultView)) {
      throw new ApiError(400, `Invalid leadsDefaultView. Allowed: ${ALLOWED_LEADS_VIEWS.join(', ')}`);
    }
    prefUpdates['preferences.leadsDefaultView'] = leadsDefaultView;
  }

  if (defaultPageSize !== undefined) {
    const parsedSize = Number(defaultPageSize);
    if (!ALLOWED_PAGE_SIZES.includes(parsedSize)) {
      throw new ApiError(400, `Invalid defaultPageSize. Allowed: ${ALLOWED_PAGE_SIZES.join(', ')}`);
    }
    prefUpdates['preferences.defaultPageSize'] = parsedSize;
  }

  if (tableDensity !== undefined) {
    if (!ALLOWED_TABLE_DENSITIES.includes(tableDensity)) {
      throw new ApiError(400, `Invalid tableDensity. Allowed: ${ALLOWED_TABLE_DENSITIES.join(', ')}`);
    }
    prefUpdates['preferences.tableDensity'] = tableDensity;
  }

  if (notifications !== undefined) {
    if (typeof notifications !== 'object' || notifications === null || Array.isArray(notifications)) {
      throw new ApiError(400, 'notifications must be a key-value object');
    }
    for (const key of ALLOWED_NOTIFICATION_KEYS) {
      if (notifications[key] !== undefined) {
        if (typeof notifications[key] !== 'boolean') {
          throw new ApiError(400, `notifications.${key} must be a boolean`);
        }
        prefUpdates[`preferences.notifications.${key}`] = notifications[key];
      }
    }
  }

  if (Object.keys(prefUpdates).length === 0) {
    throw new ApiError(400, 'No valid preference fields provided');
  }

  const updated = await User.findByIdAndUpdate(
    req.user._id,
    { $set: prefUpdates },
    { new: true, runValidators: true }
  );

  if (!updated) {
    throw new ApiError(404, 'User not found');
  }

  res.status(200).json(
    new ApiResponse(200, {
      message: 'Preferences saved successfully',
      user: sanitizeSelfUser(updated),
    })
  );
});

/**
 * Upload & convert profile photo to WebP binary stored in UserAvatar collection
 * POST /api/v1/auth/me/avatar
 */
const uploadMyAvatar = asyncHandler(async (req, res) => {
  const file = await parseMultipartSingleFile(req);
  const webp = await validateAndConvertToWebp(file.buffer, file.mimeType);

  await UserAvatar.findOneAndUpdate(
    { user: req.user._id },
    {
      $set: {
        user: req.user._id,
        data: webp.buffer,
        mimeType: 'image/webp',
        sizeBytes: webp.sizeBytes,
        width: webp.width,
        height: webp.height,
        originalName: String(file.originalName || 'avatar').slice(0, 180),
      },
    },
    { upsert: true, new: true }
  );

  const updatedUser = await User.findByIdAndUpdate(
    req.user._id,
    { $set: { avatarUpdatedAt: new Date() } },
    { new: true }
  );

  res.status(200).json(
    new ApiResponse(200, {
      message: 'Profile photo converted to WebP and saved successfully',
      user: sanitizeSelfUser(updatedUser),
      avatar: {
        mimeType: 'image/webp',
        sizeBytes: webp.sizeBytes,
        width: webp.width,
        height: webp.height,
      },
    })
  );
});

/**
 * Remove current user's profile photo from UserAvatar collection
 * DELETE /api/v1/auth/me/avatar
 */
const deleteMyAvatar = asyncHandler(async (req, res) => {
  await UserAvatar.deleteOne({ user: req.user._id });
  const updatedUser = await User.findByIdAndUpdate(
    req.user._id,
    { $set: { avatarUpdatedAt: null } },
    { new: true }
  );

  res.status(200).json(
    new ApiResponse(200, {
      message: 'Profile photo removed successfully',
      user: sanitizeSelfUser(updatedUser),
    })
  );
});

/**
 * Invalidate all active JWT sessions across all devices for current user
 * POST /api/v1/auth/logout-all
 */
const logoutAllDevices = asyncHandler(async (req, res) => {
  await User.updateOne({ _id: req.user._id }, { $inc: { tokenVersion: 1 } });

  const isProduction = process.env.NODE_ENV === 'production';
  res.clearCookie('accessToken', {
    httpOnly: true,
    secure: isProduction,
    sameSite: isProduction ? 'strict' : 'lax',
  });
  res.clearCookie('refreshToken', {
    httpOnly: true,
    secure: isProduction,
    sameSite: isProduction ? 'strict' : 'lax',
  });

  res.status(200).json(
    new ApiResponse(200, {
      message: 'Signed out from all devices successfully. Please log in again.',
    })
  );
});

module.exports = {
  setupDeveloper,
  requestSuperAdminOtp,
  setupSuperAdminWithOtp,
  register,
  login,
  getMe,
  logout,
  logoutAllDevices,
  updateMyProfile,
  updateMyPreferences,
  uploadMyAvatar,
  deleteMyAvatar,
  refresh,
  createTokens,
  getPermissionsMatrix,
  checkPermission,
  forgotPassword,
  verifyResetOTP,
  resetPassword,
  changePassword,
  clearRotatedTokensForTesting,
};
