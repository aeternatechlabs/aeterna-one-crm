const { Institution } = require('../institutions/institution.model');
const Employee = require('../employees/employee.model');
const Task = require('../tasks/task.model');
const { Lead } = require('../leads/lead.model');
const User = require('../users/user.model');
const { TrashAuditLog, recordTrashAudit } = require('./trashAuditLog.model');
const { asyncHandler, ApiError, ApiResponse } = require('../../utils/devilWrapper');
const { ROLES, BRANCHES, TRASH_WARNING_THRESHOLD } = require('../../config/constants');

const SECTION_CONFIG = {
  organizations: {
    model: Institution,
    trashFilter: { deletionStage: 'TRASH' },
    activeFilter: { deletionStage: 'ACTIVE' },
    restoreRoles: [ROLES.SUPER_ADMIN, ROLES.BRANCH_MANAGER],
    searchFields: ['name', 'city', 'institution_type'],
    selectFields: 'name institution_type city branch address partnership_status deletedAt updatedAt',
  },
  staff: {
    model: Employee,
    trashFilter: { deletionStage: 'TRASH' },
    activeFilter: { deletionStage: 'ACTIVE' },
    restoreRoles: [ROLES.SUPER_ADMIN],
    searchFields: ['first_name', 'last_name', 'email', 'employee_code'],
    selectFields: 'first_name last_name email employee_code role branch department deletionReason deletedAt updatedAt user_id',
  },
  tasks: {
    model: Task,
    trashFilter: { isDeleted: true },
    activeFilter: { isDeleted: false },
    restoreRoles: [ROLES.SUPER_ADMIN, ROLES.BRANCH_MANAGER, ROLES.COUNSELLOR],
    searchFields: ['title', 'candidateName', 'description'],
    selectFields: 'title taskType priority status branch candidateName dueDate deletedAt updatedAt',
  },
  leads: {
    model: Lead,
    trashFilter: { deletionStage: 'TRASH' },
    activeFilter: { deletionStage: 'ACTIVE' },
    restoreRoles: [ROLES.SUPER_ADMIN, ROLES.BRANCH_MANAGER, ROLES.COUNSELLOR],
    searchFields: ['name', 'phone_number', 'email', 'institution_name'],
    selectFields: 'name phone_number email branch current_status institution_id institution_name deletedAt updatedAt',
  },
};

function assertValidSection(section) {
  const cfg = SECTION_CONFIG[section];
  if (!cfg) {
    throw new ApiError(400, `Invalid trash section "${section}". Permitted: organizations, staff, tasks, leads.`);
  }
  return cfg;
}

function buildBranchScopeFilter(req, section, requestedBranch) {
  const isGlobal =
    !req.user ||
    req.user.role === ROLES.SUPER_ADMIN ||
    req.user.role === ROLES.DEVELOPER ||
    req.user.branch === BRANCHES.ALL;

  if (!isGlobal && req.user.branch) {
    if (section === 'organizations') {
      return { branch: { $in: [req.user.branch, BRANCHES.ALL] } };
    }
    return { branch: req.user.branch };
  }

  if (requestedBranch && requestedBranch !== 'all') {
    return { branch: requestedBranch };
  }
  return {};
}

async function computeTrashStats(branchFilter = {}) {
  const [organizations, staff, tasks, leads] = await Promise.all([
    Institution.countDocuments({ ...SECTION_CONFIG.organizations.trashFilter, ...branchFilter }),
    Employee.countDocuments({ ...SECTION_CONFIG.staff.trashFilter, ...branchFilter }),
    Task.countDocuments({ ...SECTION_CONFIG.tasks.trashFilter, ...branchFilter }),
    Lead.countDocuments({ ...SECTION_CONFIG.leads.trashFilter, ...branchFilter }),
  ]);

  const total = organizations + staff + tasks + leads;
  return {
    total,
    organizations,
    staff,
    tasks,
    leads,
    warningThreshold: TRASH_WARNING_THRESHOLD,
    warningActive: total >= TRASH_WARNING_THRESHOLD,
  };
}

const getTrashStats = asyncHandler(async (req, res) => {
  const isGlobal =
    !req.user ||
    req.user.role === ROLES.SUPER_ADMIN ||
    req.user.role === ROLES.DEVELOPER ||
    req.user.branch === BRANCHES.ALL;
  const branchFilter = !isGlobal && req.user?.branch ? { branch: req.user.branch } : {};
  const stats = await computeTrashStats(branchFilter);

  res.status(200).json(new ApiResponse(200, { stats }));
});

const getTrashItems = asyncHandler(async (req, res) => {
  const { section } = req.params;
  const cfg = assertValidSection(section);
  const { page = 1, limit = 15, search = '', branch = 'all' } = req.query;

  const query = {
    ...cfg.trashFilter,
    ...buildBranchScopeFilter(req, section, branch),
  };

  if (search && typeof search === 'string' && search.trim()) {
    const escaped = search.trim().slice(0, 50).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const regex = new RegExp(escaped, 'i');
    query.$or = cfg.searchFields.map((field) => ({ [field]: regex }));
  }

  const safeLimit = Math.min(Math.max(parseInt(limit, 10) || 15, 1), 100);
  const safePage = Math.max(parseInt(page, 10) || 1, 1);
  const skip = (safePage - 1) * safeLimit;

  const [items, total] = await Promise.all([
    cfg.model
      .find(query)
      .select(cfg.selectFields)
      .sort({ deletedAt: -1, updatedAt: -1 })
      .skip(skip)
      .limit(safeLimit)
      .lean(),
    cfg.model.countDocuments(query),
  ]);

  const totalPages = Math.ceil(total / safeLimit) || 1;

  res.status(200).json(
    new ApiResponse(200, {
      section,
      items,
      pagination: {
        total,
        page: safePage,
        limit: safeLimit,
        totalPages,
        hasMore: safePage < totalPages,
      },
    })
  );
});

const restoreTrashItem = asyncHandler(async (req, res) => {
  const { section, id } = req.params;
  const cfg = assertValidSection(section);

  if (!cfg.restoreRoles.includes(req.user?.role)) {
    throw new ApiError(403, `Access denied: Role "${req.user?.role}" cannot restore ${section} records.`);
  }

  const record = await cfg.model.findOne({ _id: id, ...cfg.trashFilter });
  if (!record) {
    throw new ApiError(404, `Record not found in ${section} trash.`);
  }

  // Branch access check
  if (
    req.user.role !== ROLES.SUPER_ADMIN &&
    req.user.branch !== BRANCHES.ALL &&
    record.branch &&
    record.branch !== req.user.branch &&
    !(section === 'organizations' && record.branch === BRANCHES.ALL)
  ) {
    throw new ApiError(403, `Branch access denied: Cannot restore ${section} record from '${record.branch}' branch.`);
  }

  // Conflict detection (never auto-merge)
  if (section === 'organizations') {
    const escaped = String(record.name || '').trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const conflict = await Institution.findOne({
      _id: { $ne: record._id },
      deletionStage: 'ACTIVE',
      name: new RegExp(`^${escaped}$`, 'i'),
    }).select('_id name city');
    if (conflict) {
      throw new ApiError(
        409,
        `Restore blocked: An active organization named "${conflict.name}" (${conflict.city}) already exists.`
      );
    }
    record.deletionStage = 'ACTIVE';
    record.deletedAt = null;
    record.deletedBy = null;
  } else if (section === 'leads') {
    const conflict = await Lead.findOne({
      _id: { $ne: record._id },
      deletionStage: 'ACTIVE',
      phone_number: record.phone_number,
    }).select('_id name phone_number');
    if (conflict) {
      throw new ApiError(
        409,
        `Restore blocked: An active lead (${conflict.name}) with phone ${conflict.phone_number} already exists.`
      );
    }
    record.deletionStage = 'ACTIVE';
    record.deletedAt = null;
    record.deletedBy = null;
  } else if (section === 'staff') {
    const conflict = await Employee.findOne({
      _id: { $ne: record._id },
      deletionStage: 'ACTIVE',
      $or: [{ email: record.email }, { employee_code: record.employee_code }],
    }).select('_id email employee_code');
    if (conflict) {
      throw new ApiError(
        409,
        `Restore blocked: Active staff already uses email "${conflict.email}" or code "${conflict.employee_code}".`
      );
    }
    record.deletionStage = 'ACTIVE';
    record.deletionReason = '';
    record.deletedAt = null;
    record.deletedBy = null;
    if (record.user_id && typeof User.findByIdAndUpdate === 'function') {
      await User.findByIdAndUpdate(record.user_id, { isActive: true }).catch(() => null);
    }
  } else if (section === 'tasks') {
    record.isDeleted = false;
    record.deletedAt = null;
    record.deletedBy = null;
  }

  await record.save();

  await recordTrashAudit({
    req,
    action: 'RESTORE',
    entityType: section,
    entityId: record._id,
    branch: record.branch || 'all',
    details: { name: record.name || record.title || record.email || String(record._id) },
  });

  res.status(200).json(
    new ApiResponse(200, {
      message: `${section.slice(0, -1)} restored successfully`,
      item: record,
    })
  );
});

function assertSuperAdminOnly(req) {
  if (req.user?.role !== ROLES.SUPER_ADMIN) {
    throw new ApiError(403, 'Forbidden: Permanent deletion and Trash emptying are restricted to Super Admin only.');
  }
}

const permanentDeleteTrashItem = asyncHandler(async (req, res) => {
  assertSuperAdminOnly(req);
  const { section, id } = req.params;
  const cfg = assertValidSection(section);

  const record = await cfg.model.findOne({ _id: id, ...cfg.trashFilter });
  if (!record) {
    throw new ApiError(404, `Record not found in ${section} trash.`);
  }

  if (section === 'staff' && record.role === ROLES.SUPER_ADMIN) {
    throw new ApiError(403, 'Prohibited: Cannot permanently delete Super Admin account.');
  }

  if (section === 'staff' && record.user_id && typeof User.findByIdAndDelete === 'function') {
    await User.findByIdAndDelete(record.user_id).catch(() => null);
  }

  await cfg.model.deleteOne({ _id: record._id });

  await recordTrashAudit({
    req,
    action: 'PERMANENT_DELETE',
    entityType: section,
    entityId: record._id,
    branch: record.branch || 'all',
    details: {
      affectedCount: 1,
      label: record.name || record.title || record.email || String(record._id),
    },
  });

  res.status(200).json(
    new ApiResponse(200, {
      message: `Record permanently deleted from ${section} trash.`,
      affectedCount: 1,
    })
  );
});

const bulkDeleteTrashItems = asyncHandler(async (req, res) => {
  assertSuperAdminOnly(req);
  const { section } = req.params;
  const cfg = assertValidSection(section);
  const { ids } = req.body || {};

  if (!Array.isArray(ids) || ids.length === 0) {
    throw new ApiError(400, 'Please select at least one record ID to permanently delete.');
  }

  const filter = {
    _id: { $in: ids },
    ...cfg.trashFilter,
    ...(section === 'staff' ? { role: { $ne: ROLES.SUPER_ADMIN } } : {}),
  };

  if (section === 'staff' && typeof Employee.find === 'function') {
    const targets = await Employee.find(filter).select('user_id').lean();
    const userIds = targets.map((t) => t.user_id).filter(Boolean);
    if (userIds.length > 0 && typeof User.deleteMany === 'function') {
      await User.deleteMany({ _id: { $in: userIds } }).catch(() => null);
    }
  }

  const result = await cfg.model.deleteMany(filter);
  const affectedCount = result?.deletedCount || 0;

  await recordTrashAudit({
    req,
    action: 'BULK_DELETE',
    entityType: section,
    branch: 'all',
    details: { affectedCount, requestedIdsCount: ids.length },
  });

  res.status(200).json(
    new ApiResponse(200, {
      message: `Permanently deleted ${affectedCount} ${section} record(s).`,
      affectedCount,
    })
  );
});

const emptyTrashSection = asyncHandler(async (req, res) => {
  assertSuperAdminOnly(req);
  const { section } = req.params;
  const cfg = assertValidSection(section);

  const filter = {
    ...cfg.trashFilter,
    ...(section === 'staff' ? { role: { $ne: ROLES.SUPER_ADMIN } } : {}),
  };

  if (section === 'staff' && typeof Employee.find === 'function') {
    const targets = await Employee.find(filter).select('user_id').lean();
    const userIds = targets.map((t) => t.user_id).filter(Boolean);
    if (userIds.length > 0 && typeof User.deleteMany === 'function') {
      await User.deleteMany({ _id: { $in: userIds } }).catch(() => null);
    }
  }

  const result = await cfg.model.deleteMany(filter);
  const affectedCount = result?.deletedCount || 0;

  await recordTrashAudit({
    req,
    action: 'EMPTY_SECTION',
    entityType: section,
    branch: 'all',
    details: { affectedCount },
  });

  res.status(200).json(
    new ApiResponse(200, {
      message: `Emptied ${section} trash (${affectedCount} record(s) permanently deleted).`,
      affectedCount,
    })
  );
});

const emptyAllTrash = asyncHandler(async (req, res) => {
  assertSuperAdminOnly(req);

  const staffFilter = { ...SECTION_CONFIG.staff.trashFilter, role: { $ne: ROLES.SUPER_ADMIN } };
  if (typeof Employee.find === 'function') {
    const targets = await Employee.find(staffFilter).select('user_id').lean();
    const userIds = targets.map((t) => t.user_id).filter(Boolean);
    if (userIds.length > 0 && typeof User.deleteMany === 'function') {
      await User.deleteMany({ _id: { $in: userIds } }).catch(() => null);
    }
  }

  const [orgRes, staffRes, taskRes, leadRes] = await Promise.all([
    Institution.deleteMany(SECTION_CONFIG.organizations.trashFilter),
    Employee.deleteMany(staffFilter),
    Task.deleteMany(SECTION_CONFIG.tasks.trashFilter),
    Lead.deleteMany(SECTION_CONFIG.leads.trashFilter),
  ]);

  const breakdown = {
    organizations: orgRes?.deletedCount || 0,
    staff: staffRes?.deletedCount || 0,
    tasks: taskRes?.deletedCount || 0,
    leads: leadRes?.deletedCount || 0,
  };
  const affectedCount =
    breakdown.organizations + breakdown.staff + breakdown.tasks + breakdown.leads;

  await recordTrashAudit({
    req,
    action: 'EMPTY_ALL',
    entityType: 'all',
    branch: 'all',
    details: { affectedCount, breakdown },
  });

  res.status(200).json(
    new ApiResponse(200, {
      message: `Emptied all Trash sections (${affectedCount} record(s) permanently deleted).`,
      affectedCount,
      breakdown,
    })
  );
});

const getTrashAuditLogs = asyncHandler(async (req, res) => {
  const limit = Math.min(Math.max(parseInt(req.query.limit, 10) || 40, 1), 100);
  const logs = await TrashAuditLog.find({})
    .sort({ createdAt: -1 })
    .limit(limit)
    .lean();

  res.status(200).json(new ApiResponse(200, { logs }));
});

module.exports = {
  computeTrashStats,
  getTrashStats,
  getTrashItems,
  restoreTrashItem,
  permanentDeleteTrashItem,
  bulkDeleteTrashItems,
  emptyTrashSection,
  emptyAllTrash,
  getTrashAuditLogs,
};
