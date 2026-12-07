const mongoose = require('mongoose');
const User = require('./user.model');
const UserAvatar = require('./userAvatar.model');
const { asyncHandler, ApiError, ApiResponse, paginate } = require('../../utils/devilWrapper');
const { ROLES, BRANCHES } = require('../../config/constants');

const ROLE_SHORT_LABELS = {
  [ROLES.SUPER_ADMIN]: 'Super Admin',
  [ROLES.BRANCH_MANAGER]: 'Branch Manager',
  [ROLES.COUNSELLOR]: 'Counsellor',
  [ROLES.MARKETING]: 'Marketing',
  [ROLES.APPLICATION_OFFICER]: 'Application Officer',
};

const BRANCH_SHORT_LABELS = {
  [BRANCHES.BENGALURU]: 'Bengaluru',
  [BRANCHES.MYSURU]: 'Mysuru',
  [BRANCHES.BELAGAVI]: 'Belagavi',
  [BRANCHES.ALL]: 'All Branches',
};

/**
 * List users (Staff Directory)
 * GET /api/v1/users
 */
const getUsers = asyncHandler(async (req, res) => {
  const { page = 1, limit = 10, search = '', role, branch, fields } = req.query;

  const query = {};

  // Branch filtering (respect branchScope if present)
  if (req.branchScope && req.branchScope !== 'all') {
    query.branch = req.branchScope;
  } else if (branch && branch !== 'all') {
    query.branch = branch;
  }

  // Role filtering
  if (role) {
    query.role = role;
  }

  // Search by name or email (SEC-06 & OBS-1: length check, validate regex pattern and escape special characters)
  if (search && search.trim()) {
    const term = search.trim();
    if (term.length > 50) {
      throw new ApiError(400, 'Search query cannot exceed 50 characters.');
    }
    try {
      new RegExp(term);
    } catch {
      throw new ApiError(400, 'Invalid search query pattern');
    }
    const escaped = term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    query.$or = [
      { name: { $regex: escaped, $options: 'i' } },
      { email: { $regex: escaped, $options: 'i' } },
    ];
  }

  // Minimal response mapping & data minimization (Rule 18 & Rule 20)
  // Enforce projection allowlist: password and internal fields can NEVER be selected
  const ALLOWED_USER_FIELDS = ['name', 'email', 'role', 'branch', 'phone', 'isActive', 'lastLogin', 'createdAt', 'updatedAt'];
  let selectFields;
  if (fields) {
    const requested = fields
      .split(',')
      .map((f) => f.trim())
      .filter((f) => ALLOWED_USER_FIELDS.includes(f));
    selectFields = requested.length > 0 ? requested.join(' ') : '-password -__v';
  } else {
    selectFields = '-password -__v';
  }

  // Sanitize and cap pagination bounds (F-05)
  const parsedLimit = parseInt(limit, 10);
  const safeLimit = isNaN(parsedLimit) || parsedLimit <= 0 ? 10 : Math.min(parsedLimit, 100);

  const parsedPage = parseInt(page, 10);
  const safePage = isNaN(parsedPage) || parsedPage <= 0 ? 1 : parsedPage;

  let result;
  if (paginate && typeof paginate === 'function') {
    result = await paginate(User, query, {
      page: safePage,
      limit: safeLimit,
      sort: { createdAt: -1 },
      select: selectFields,
    });
  } else {
    const skip = (safePage - 1) * safeLimit;
    const users = await User.find(query)
      .select(selectFields)
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(safeLimit)
      .lean();
    const total = await User.countDocuments(query);
    result = {
      data: users,
      pagination: {
        total,
        page: safePage,
        limit: safeLimit,
        totalPages: Math.ceil(total / safeLimit),
      },
    };
  }

  // F-07: Ensure projection allowlist is enforced on result.data (devil paginate ignores options.select)
  if (result && Array.isArray(result.data)) {
    result.data = result.data.map((user) => {
      const raw = user && typeof user.toObject === 'function' ? user.toObject() : { ...user };
      if (fields) {
        const requested = fields
          .split(',')
          .map((f) => f.trim())
          .filter((f) => ALLOWED_USER_FIELDS.includes(f));
        if (requested.length > 0) {
          const allowedKeys = new Set(['_id', 'id', ...requested]);
          const projected = {};
          for (const key of Object.keys(raw)) {
            if (allowedKeys.has(key)) {
              projected[key] = raw[key];
            }
          }
          delete projected.password;
          delete projected.__v;
          return projected;
        }
      }
      delete raw.password;
      delete raw.__v;
      return raw;
    });
  }

  res.status(200).json(
    new ApiResponse(200, {
      message: 'Users fetched successfully',
      ...result,
    })
  );
});

/**
 * Lightweight User Options for Select Dropdowns
 * GET /api/v1/users/options
 * Returns only { _id, label } ("Name — Role (Branch)") in batches of 20.
 */
const getUserSelectOptions = asyncHandler(async (req, res) => {
  const { page = 1, limit = 20, branch, role, search = '' } = req.query;

  const query = { isActive: true };

  if (req.branchScope && req.branchScope !== BRANCHES.ALL) {
    query.branch = req.branchScope;
  } else if (branch && branch !== BRANCHES.ALL) {
    query.branch = branch;
  }

  if (role) {
    query.role = role;
  }

  if (search && search.trim()) {
    const term = search.trim();
    if (term.length > 50) {
      throw new ApiError(400, 'Search query cannot exceed 50 characters.');
    }
    const escaped = term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    query.name = { $regex: escaped, $options: 'i' };
  }

  const parsedLimit = parseInt(limit, 10);
  const safeLimit = isNaN(parsedLimit) || parsedLimit <= 0 ? 20 : Math.min(parsedLimit, 20);

  const parsedPage = parseInt(page, 10);
  const safePage = isNaN(parsedPage) || parsedPage <= 0 ? 1 : parsedPage;
  const skip = (safePage - 1) * safeLimit;

  const [users, total] = await Promise.all([
    User.find(query)
      .select('_id name role branch')
      .sort({ name: 1, _id: 1 })
      .skip(skip)
      .limit(safeLimit)
      .lean(),
    User.countDocuments(query),
  ]);

  const totalPages = Math.ceil(total / safeLimit) || 1;
  const options = users.map((u) => {
    const roleLabel = ROLE_SHORT_LABELS[u.role] || u.role || 'Staff';
    const branchLabel = BRANCH_SHORT_LABELS[u.branch] || u.branch || '';
    return {
      _id: String(u._id),
      label: branchLabel ? `${u.name} — ${roleLabel} (${branchLabel})` : `${u.name} — ${roleLabel}`,
    };
  });

  res.status(200).json(
    new ApiResponse(200, {
      options,
      pagination: {
        page: safePage,
        limit: safeLimit,
        total,
        totalPages,
        hasMore: safePage < totalPages,
      },
    })
  );
});

const getUserAvatar = asyncHandler(async (req, res) => {
  const { id } = req.params;
  if (!mongoose.Types.ObjectId.isValid(id)) {
    throw new ApiError(400, 'Invalid user ID');
  }

  const avatar = await UserAvatar.findOne({ user: id }).lean();
  if (!avatar || !avatar.data) {
    throw new ApiError(404, 'Avatar not found');
  }

  const buffer = Buffer.isBuffer(avatar.data)
    ? avatar.data
    : Buffer.from(avatar.data.buffer || avatar.data);
  const updatedMs = avatar.updatedAt ? new Date(avatar.updatedAt).getTime() : 0;

  res.setHeader('Content-Type', avatar.mimeType || 'image/webp');
  res.setHeader('Content-Length', buffer.length);
  res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
  res.setHeader('Cache-Control', 'public, max-age=86400');
  if (updatedMs) {
    res.setHeader('ETag', `"avatar-${updatedMs}"`);
  }

  return res.status(200).send(buffer);
});

module.exports = {
  getUsers,
  getUserSelectOptions,
  getUserAvatar,
};
