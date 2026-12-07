const { Institution, INSTITUTION_TYPES, PARTNERSHIP_STATUSES } = require('./institution.model');
const { Lead } = require('../leads/lead.model');
const { recordTrashAudit } = require('../trash/trashAuditLog.model');
const { dispatchRoleNotification } = require('../notifications/notification.service');
const { NOTIFICATION_TYPES, NOTIFICATION_PRIORITIES } = require('../notifications/notification.model');
const { asyncHandler, ApiError, ApiResponse } = require('../../utils/devilWrapper');
const { ROLES, BRANCHES } = require('../../config/constants');

const normalizeText = (val) =>
  String(val || '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ');

/**
 * List Institutions with Filtering, Search & Scoping
 * GET /api/v1/institutions
 */
const getInstitutions = asyncHandler(async (req, res) => {
  const {
    page = 1,
    limit = 20,
    search = '',
    type,
    branch,
    city,
    partnership_status,
    sortBy = 'createdAt',
    sortOrder = 'desc',
  } = req.query;

  const query = {
    deletionStage: 'ACTIVE',
  };

  // Type filter (school, college, coaching_institute, university)
  if (type && type !== 'all') {
    query.institution_type = type;
  }

  // Branch filter (respect branch scope; Developer & Super Admin can inspect all)
  const isGlobalViewer =
    !req.user ||
    req.user.role === ROLES.SUPER_ADMIN ||
    req.user.role === ROLES.DEVELOPER ||
    req.user.branch === BRANCHES.ALL;

  if (!isGlobalViewer && req.user.branch) {
    query.branch = { $in: [req.user.branch, BRANCHES.ALL] };
  } else if (branch && branch !== 'all') {
    query.branch = branch;
  }

  // City filter
  if (city && city !== 'all') {
    query.city = city;
  }

  // Partnership status filter
  if (partnership_status && partnership_status !== 'all') {
    query.partnership_status = partnership_status;
  }

  // Search filter
  if (search && search.trim()) {
    const term = search.trim();
    const escaped = term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const regex = new RegExp(escaped, 'i');
    query.$or = [
      { name: regex },
      { city: regex },
      { 'contact_person.name': regex },
      { board_or_affiliation: regex },
      { category: regex },
    ];
  }

  // Pagination parameters
  const parsedLimit = parseInt(limit, 10);
  const safeLimit = isNaN(parsedLimit) || parsedLimit <= 0 ? 20 : Math.min(parsedLimit, 100);
  const parsedPage = parseInt(page, 10);
  const safePage = isNaN(parsedPage) || parsedPage <= 0 ? 1 : parsedPage;
  const skip = (safePage - 1) * safeLimit;

  const sort = { [sortBy]: sortOrder === 'asc' ? 1 : -1 };

  const [institutions, total] = await Promise.all([
    Institution.find(query)
      .populate('createdBy', 'name email role')
      .sort(sort)
      .skip(skip)
      .limit(safeLimit)
      .lean(),
    Institution.countDocuments(query),
  ]);

  // Live active lead counts via single aggregation (avoids N+1 queries)
  let enrichedInstitutions = institutions;
  if (institutions.length > 0 && typeof Lead.aggregate === 'function') {
    try {
      const instIds = institutions.map((i) => i._id);
      const leadMatch = {
        institution_id: { $in: instIds },
        deletionStage: 'ACTIVE',
      };
      if (!isGlobalViewer && req.user?.branch) {
        leadMatch.branch = req.user.branch;
      } else if (branch && branch !== 'all') {
        leadMatch.branch = branch;
      }
      const counts = await Lead.aggregate([
        { $match: leadMatch },
        { $group: { _id: '$institution_id', count: { $sum: 1 } } },
      ]);
      const countMap = new Map(counts.map((c) => [String(c._id), c.count]));
      enrichedInstitutions = institutions.map((inst) => ({
        ...inst,
        activeLeadCount: countMap.get(String(inst._id)) || 0,
      }));
    } catch {
      enrichedInstitutions = institutions.map((inst) => ({ ...inst, activeLeadCount: 0 }));
    }
  }

  res.status(200).json(
    new ApiResponse(200, {
      message: 'Institutions retrieved successfully',
      institutions: enrichedInstitutions,
      pagination: {
        total,
        page: safePage,
        limit: safeLimit,
        totalPages: Math.ceil(total / safeLimit) || 1,
      },
    })
  );
});

/**
 * Lightweight Paginated & Searchable Organization Options for Dropdowns (70% Infinite Scroll)
 * GET /api/v1/institutions/options
 */
const getInstitutionOptions = asyncHandler(async (req, res) => {
  const { page = 1, limit = 15, search = '' } = req.query;

  const query = { deletionStage: 'ACTIVE' };
  const isGlobalViewer =
    !req.user ||
    req.user.role === ROLES.SUPER_ADMIN ||
    req.user.role === ROLES.DEVELOPER ||
    req.user.branch === BRANCHES.ALL;

  if (!isGlobalViewer && req.user.branch) {
    query.branch = { $in: [req.user.branch, BRANCHES.ALL] };
  }

  if (search && typeof search === 'string' && search.trim()) {
    const term = search.trim().slice(0, 60);
    const escaped = term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const regex = new RegExp(escaped, 'i');
    query.$or = [{ name: regex }, { city: regex }];
  }

  const parsedLimit = parseInt(limit, 10);
  const safeLimit = isNaN(parsedLimit) || parsedLimit <= 0 ? 15 : Math.min(parsedLimit, 50);
  const parsedPage = parseInt(page, 10);
  const safePage = isNaN(parsedPage) || parsedPage <= 0 ? 1 : parsedPage;
  const skip = (safePage - 1) * safeLimit;

  const [items, total] = await Promise.all([
    Institution.find(query)
      .select('_id name institution_type city branch')
      .sort({ name: 1 })
      .skip(skip)
      .limit(safeLimit)
      .lean(),
    Institution.countDocuments(query),
  ]);

  const totalPages = Math.ceil(total / safeLimit) || 1;
  const options = items.map((item) => ({
    _id: item._id,
    name: item.name,
    label: item.city ? `${item.name} (${item.city})` : item.name,
    institution_type: item.institution_type,
    city: item.city,
  }));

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

/**
 * Get Institution Statistics by Type and Partnerships
 * GET /api/v1/institutions/stats
 */
const getInstitutionStats = asyncHandler(async (req, res) => {
  const [
    total,
    totalSchools,
    totalColleges,
    totalCoaching,
    totalPartnerships,
  ] = await Promise.all([
    Institution.countDocuments({ deletionStage: 'ACTIVE' }),
    Institution.countDocuments({ deletionStage: 'ACTIVE', institution_type: 'school' }),
    Institution.countDocuments({ deletionStage: 'ACTIVE', institution_type: 'college' }),
    Institution.countDocuments({ deletionStage: 'ACTIVE', institution_type: 'coaching_institute' }),
    Institution.countDocuments({
      deletionStage: 'ACTIVE',
      partnership_status: { $in: ['Active MoU', 'Partner'] },
    }),
  ]);

  res.status(200).json(
    new ApiResponse(200, {
      stats: {
        total,
        totalSchools,
        totalColleges,
        totalCoaching,
        totalPartnerships,
      },
    })
  );
});

/**
 * Get Single Institution Record
 * GET /api/v1/institutions/:id
 */
const getInstitution = asyncHandler(async (req, res) => {
  const institution = await Institution.findById(req.params.id)
    .populate('createdBy', 'name email role')
    .lean();

  if (!institution || institution.deletionStage !== 'ACTIVE') {
    throw new ApiError(404, 'Institution record not found');
  }

  if (req.user && req.user.role !== ROLES.SUPER_ADMIN && req.user.branch && req.user.branch !== BRANCHES.ALL) {
    if (institution.branch !== req.user.branch && institution.branch !== BRANCHES.ALL) {
      throw new ApiError(403, `Branch access denied: You cannot access institutions in '${institution.branch}' branch.`);
    }
  }

  res.status(200).json(
    new ApiResponse(200, {
      message: 'Institution fetched successfully',
      institution,
    })
  );
});

/**
 * Create New School, College, or Coaching Institute
 * POST /api/v1/institutions
 */
const createInstitution = asyncHandler(async (req, res) => {
  const {
    name,
    institution_type,
    category,
    branch = BRANCHES.BENGALURU,
    board_or_affiliation,
    city,
    state = 'Karnataka',
    address,
    contact_person = {},
    official_email,
    official_phone,
    website,
    student_intake_capacity,
    target_destinations,
    partnership_status = 'Prospective',
    notes,
  } = req.body || {};

  if (!name || !name.trim()) {
    throw new ApiError(400, 'Institution name is required');
  }

  if (!institution_type || !INSTITUTION_TYPES.includes(institution_type)) {
    throw new ApiError(
      400,
      `Invalid institution type. Permitted: ${INSTITUTION_TYPES.join(', ')}`
    );
  }

  if (!city || !city.trim()) {
    throw new ApiError(400, 'City is required');
  }

  const cleanName = name.trim();

  // Branch isolation: Confine non-super-admins to their assigned branch
  let allocatedBranch = branch || BRANCHES.BENGALURU;
  if (req.user && req.user.role !== ROLES.SUPER_ADMIN && req.user.branch && req.user.branch !== BRANCHES.ALL) {
    if (branch && branch !== req.user.branch && branch !== BRANCHES.ALL) {
      throw new ApiError(403, `Branch access denied: You cannot create institutions in '${branch}' branch.`);
    }
    allocatedBranch = req.user.branch;
  }

  // Check exact duplicate name
  const escapedClean = cleanName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const existing = await Institution.findOne({
    name: new RegExp(`^${escapedClean}$`, 'i'),
    deletionStage: 'ACTIVE',
  });

  if (existing) {
    throw new ApiError(
      409,
      `An institution with the name "${cleanName}" already exists (${existing.city}, Type: ${existing.institution_type})`
    );
  }

  // Potential duplicate warning (normalized name + address/city match) without blocking different orgs by name alone
  let duplicateWarning = null;
  const normCity = normalizeText(city);
  const normAddr = normalizeText(address);
  if (normAddr) {
    const addrEscaped = normAddr.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const possibleDup = await Institution.findOne({
      deletionStage: 'ACTIVE',
      city: new RegExp(`^${normCity.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i'),
      address: new RegExp(addrEscaped, 'i'),
    }).select('_id name city address');
    if (possibleDup) {
      duplicateWarning = `Potential duplicate address detected with "${possibleDup.name}" (${possibleDup.city}).`;
    }
  }

  const institution = await Institution.create({
    name: cleanName,
    institution_type,
    category: category ? category.trim() : '',
    branch: allocatedBranch,
    board_or_affiliation: board_or_affiliation ? board_or_affiliation.trim() : '',
    city: city.trim(),
    state: state ? state.trim() : 'Karnataka',
    address: address ? address.trim() : '',
    contact_person: {
      name: contact_person.name ? contact_person.name.trim() : '',
      designation: contact_person.designation ? contact_person.designation.trim() : '',
      phone: contact_person.phone ? contact_person.phone.trim() : '',
      email: contact_person.email ? contact_person.email.trim().toLowerCase() : '',
    },
    official_email: official_email ? official_email.trim().toLowerCase() : '',
    official_phone: official_phone ? official_phone.trim() : '',
    website: website ? website.trim() : '',
    student_intake_capacity: student_intake_capacity ? String(student_intake_capacity).trim() : '',
    target_destinations: Array.isArray(target_destinations) && target_destinations.length > 0
      ? target_destinations
      : ['United Kingdom', 'United States', 'Canada', 'Australia', 'Germany', 'Ireland'],
    partnership_status,
    notes: notes ? notes.trim() : '',
    createdBy: req.user?._id || null,
  });

  await dispatchRoleNotification({
    roles: [ROLES.SUPER_ADMIN, ROLES.BRANCH_MANAGER],
    branch: institution.branch,
    type: NOTIFICATION_TYPES.ORGANIZATION_UPDATED,
    priority: NOTIFICATION_PRIORITIES.NORMAL,
    title: `New Organization Added: ${institution.name}`,
    message: `${institution.institution_type.replace('_', ' ')} "${institution.name}" (${institution.city}) added.`,
    entityType: 'organization',
    entityId: institution._id,
    actionLink: '/institutions',
    eventKey: `org-create-${institution._id}`,
    excludeUserId: req.user?._id,
  }).catch(() => null);

  res.status(201).json(
    new ApiResponse(201, {
      message: `${institution_type.replace('_', ' ').toUpperCase()} "${cleanName}" added successfully`,
      institution,
      ...(duplicateWarning ? { duplicateWarning } : {}),
    })
  );
});

/**
 * Update Institution Record
 * PUT /api/v1/institutions/:id
 */
const updateInstitution = asyncHandler(async (req, res) => {
  const institution = await Institution.findById(req.params.id);
  if (!institution || institution.deletionStage !== 'ACTIVE') {
    throw new ApiError(404, 'Institution record not found');
  }

  if (req.user && req.user.role !== ROLES.SUPER_ADMIN && req.user.branch && req.user.branch !== BRANCHES.ALL) {
    if (institution.branch !== req.user.branch && institution.branch !== BRANCHES.ALL) {
      throw new ApiError(403, `Branch access denied: You cannot access institutions in '${institution.branch}' branch.`);
    }
  }

  const allowedUpdates = [
    'name',
    'institution_type',
    'category',
    'branch',
    'board_or_affiliation',
    'city',
    'state',
    'address',
    'contact_person',
    'official_email',
    'official_phone',
    'website',
    'student_intake_capacity',
    'target_destinations',
    'partnership_status',
    'notes',
  ];

  const previousName = institution.name;
  const previousBranch = institution.branch;

  for (const field of allowedUpdates) {
    if (req.body[field] !== undefined) {
      institution[field] = req.body[field];
    }
  }

  await institution.save();

  await recordTrashAudit({
    req,
    action: 'ORG_UPDATED',
    entityType: 'organizations',
    entityId: institution._id,
    branch: institution.branch,
    details: {
      previousName,
      newName: institution.name,
      previousBranch,
      newBranch: institution.branch,
    },
  });

  res.status(200).json(
    new ApiResponse(200, {
      message: 'Institution updated successfully',
      institution,
    })
  );
});

/**
 * Soft Delete Institution (Blocks if linked active leads exist in ANY branch)
 * DELETE /api/v1/institutions/:id
 */
const deleteInstitution = asyncHandler(async (req, res) => {
  const institution = await Institution.findById(req.params.id);
  if (!institution || institution.deletionStage !== 'ACTIVE') {
    throw new ApiError(404, 'Institution record not found');
  }

  if (req.user && req.user.role !== ROLES.SUPER_ADMIN && req.user.branch && req.user.branch !== BRANCHES.ALL) {
    if (institution.branch !== req.user.branch && institution.branch !== BRANCHES.ALL) {
      throw new ApiError(403, `Branch access denied: You cannot delete institutions in '${institution.branch}' branch.`);
    }
  }

  // Cross-branch active lead check
  const linkedLeadCount = await Lead.countDocuments({
    institution_id: institution._id,
    deletionStage: 'ACTIVE',
  });
  if (linkedLeadCount > 0) {
    throw new ApiError(
      409,
      `Cannot move "${institution.name}" to Trash: ${linkedLeadCount} active lead(s) across branches are linked to this organization.`
    );
  }

  institution.deletionStage = 'TRASH';
  institution.deletedAt = new Date();
  institution.deletedBy = req.user?._id || null;
  await institution.save();

  await recordTrashAudit({
    req,
    action: 'TRASH_MOVE',
    entityType: 'organizations',
    entityId: institution._id,
    branch: institution.branch,
    details: { name: institution.name, institution_type: institution.institution_type },
  });

  res.status(200).json(
    new ApiResponse(200, {
      message: 'Institution moved to trash successfully',
    })
  );
});

module.exports = {
  getInstitutions,
  getInstitutionOptions,
  getInstitutionStats,
  getInstitution,
  createInstitution,
  updateInstitution,
  deleteInstitution,
};
