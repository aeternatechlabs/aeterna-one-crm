const PipelineStudent = require('./pipeline.model');
const Student = require('../students/student.model');
const Task = require('../tasks/task.model');
const { computeTrashStats } = require('../trash/trash.controller');
const { asyncHandler, ApiError, ApiResponse } = require('../../utils/devilWrapper');
const { PIPELINE_STAGES, BRANCHES, ROLES, STUDENT_STATUS } = require('../../config/constants');
const {
  validatePipelineTransition,
  isSubmissionStage,
  isExitStage,
} = require('./pipelineStateMachine');

const ALLOWED_PIPELINE_FIELDS = new Set([
  '_id',
  'studentName',
  'email',
  'programme',
  'destination',
  'branch',
  'stage',
  'documentsVerified',
  'targetUniversity',
  'university',
  'intake',
  'phone',
  'notes',
  'sopStatus',
  'counsellorName',
  'exitReason',
  'deferredIntake',
  'createdAt',
  'updatedAt',
]);

/**
 * Get Admissions Pipeline students
 * GET /api/v1/pipeline
 */
const getPipeline = asyncHandler(async (req, res) => {
  const { branch, stage, search, fields, page = 1, limit = 100 } = req.query;
  const filter = {};

  // Branch isolation
  if (req.branchScope && req.branchScope !== 'all') {
    filter.branch = req.branchScope;
  } else if (branch && branch !== 'all') {
    filter.branch = branch;
  }

  // Stage filter
  if (stage) {
    filter.stage = stage;
  }

  // Search filter (SEC-06 & F-08: length bounds, regex syntax validation, and escaping)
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
    filter.$or = [
      { studentName: { $regex: escaped, $options: 'i' } },
      { email: { $regex: escaped, $options: 'i' } },
      { programme: { $regex: escaped, $options: 'i' } },
      { university: { $regex: escaped, $options: 'i' } },
      { destination: { $regex: escaped, $options: 'i' } },
    ];
  }

  // SEC-06: Sanitize and cap pagination bounds to prevent resource exhaustion
  const parsedLimit = parseInt(limit, 10);
  const safeLimit = isNaN(parsedLimit) || parsedLimit <= 0 ? 100 : Math.min(parsedLimit, 100);

  const parsedPage = parseInt(page, 10);
  const safePage = isNaN(parsedPage) || parsedPage <= 0 ? 1 : parsedPage;
  const skip = (safePage - 1) * safeLimit;

  let query = PipelineStudent.find(filter).sort({ updatedAt: -1 }).skip(skip).limit(safeLimit);

  // Minimal response mapping & payload minimization (Rule 18 & Rule 20, F-06 allowlist)
  if (fields) {
    const requested = fields
      .split(',')
      .map((f) => f.trim())
      .filter((f) => ALLOWED_PIPELINE_FIELDS.has(f));
    const projection =
      requested.length > 0
        ? requested.join(' ')
        : '_id';
    query = query.select(projection);
  } else {
    // Send only necessary candidate card fields for pipeline board (defer deep stageHistory audit log)
    query = query.select('-stageHistory -__v');
  }

  const students = await query.lean();

  res.status(200).json(
    new ApiResponse(200, {
      message: 'Admissions pipeline fetched successfully',
      students,
      total: students.length,
    })
  );
});

/**
 * Update student pipeline stage
 * PATCH /api/v1/pipeline/:id/stage
 * SEC-07: Concurrency-hardened with atomic conditional database updates.
 * Prevents race conditions on document verification checks and concurrent conflicting transitions.
 */
const updateStage = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const { stage, reason, simulateError, expectedStage } = req.body;

  // Header or body simulation flag for testing validation rollback
  const simulateFail =
    req.headers['x-simulate-validation-error'] === 'true' ||
    simulateError === true;

  if (simulateFail) {
    throw new ApiError(
      400,
      'Stage transition rejected: Simulated validation error (backend constraint failed). Changes have been rolled back.'
    );
  }

  // Verify valid target stage
  if (!stage || !Object.values(PIPELINE_STAGES).includes(stage)) {
    throw new ApiError(400, `Invalid target stage: ${stage}`);
  }

  const student = await PipelineStudent.findById(id);
  if (!student) {
    throw new ApiError(404, 'Student pipeline record not found');
  }

  // Branch access authorization check
  if (
    req.user?.role !== ROLES.SUPER_ADMIN &&
    req.branchScope !== 'all' &&
    student.branch !== req.user?.branch
  ) {
    throw new ApiError(403, 'Unauthorized to modify student from another branch');
  }

  // SEC-07: Optimistic concurrency check - if client expected stage differs from DB stage, return 409 Conflict
  if (expectedStage && student.stage !== expectedStage) {
    throw new ApiError(
      409,
      `Pipeline stage transition conflict: The student stage was concurrently modified to '${student.stage}'. Please refresh and retry.`
    );
  }

  // Validate state machine transition & document verification gate & mandatory reason
  const transitionCheck = validatePipelineTransition({
    currentStage: student.stage,
    targetStage: stage,
    userRole: req.user?.role,
    documentsVerified: student.documentsVerified,
    reason,
  });

  if (!transitionCheck.valid) {
    throw new ApiError(transitionCheck.statusCode || 400, transitionCheck.error);
  }

  const previousStage = student.stage;
  const targetExpectedStage = expectedStage || previousStage;
  const targetIsSubmission = isSubmissionStage(stage);

  // SEC-07: Atomic conditional update filter
  // 1. Matches student _id
  // 2. Optimistic concurrency: matches expected/read current stage to prevent concurrent conflicting overwrites
  // 3. If transitioning to SUBMITTED / APPLICATION_SUBMITTED, atomically guarantees documentsVerified is true in DB at commit time
  const atomicFilter = {
    _id: id,
    stage: targetExpectedStage,
    ...(targetIsSubmission ? { documentsVerified: true } : {}),
  };

  const historyEntry = {
    fromStage: previousStage,
    toStage: stage,
    changedAt: new Date(),
    changedBy: req.user?._id,
    reason: reason || `Stage moved from ${previousStage} to ${stage}`,
  };

  const updateFields = {
    stage,
    ...(isExitStage(stage) ? { exitReason: reason } : {}),
    ...(stage === PIPELINE_STAGES.DEFERRED && req.body.deferredIntake ? { deferredIntake: req.body.deferredIntake } : {}),
  };

  const updatedStudent = await PipelineStudent.findOneAndUpdate(
    atomicFilter,
    {
      $set: updateFields,
      $push: { stageHistory: historyEntry },
    },
    { new: true, runValidators: true }
  );

  // If update matched nothing, detect root cause: stage conflict vs unverified documents vs deleted
  if (!updatedStudent) {
    const freshRecord = await PipelineStudent.findById(id);
    if (!freshRecord) {
      throw new ApiError(404, 'Student pipeline record not found');
    }

    if (targetIsSubmission && !freshRecord.documentsVerified) {
      throw new ApiError(
        400,
        `Cannot move ${freshRecord.studentName} to 'Application Submitted': Academic transcripts & passport verification are pending.`
      );
    }

    if (freshRecord.stage !== targetExpectedStage) {
      throw new ApiError(
        409,
        `Pipeline stage transition conflict: The student stage was concurrently modified to '${freshRecord.stage}'. Please refresh and retry.`
      );
    }

    throw new ApiError(409, 'Pipeline stage transition conflict: Could not apply atomic stage update. Please refresh.');
  }

  res.status(200).json(
    new ApiResponse(200, {
      message: `Student successfully moved to ${stage}`,
      student: updatedStudent,
    })
  );
});

/**
 * Toggle document verification status (for testing and counsellor workflow)
 * PATCH /api/v1/pipeline/:id/documents
 * SEC-07: Atomic update prevents overwriting concurrent stage updates or stageHistory audit logs.
 */
const toggleDocumentsVerified = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const { documentsVerified } = req.body;

  const student = await PipelineStudent.findById(id);
  if (!student) {
    throw new ApiError(404, 'Student not found');
  }

  // Record-level branch access authorization check
  if (
    req.user?.role !== ROLES.SUPER_ADMIN &&
    req.branchScope !== 'all' &&
    student.branch !== req.user?.branch
  ) {
    throw new ApiError(403, 'Unauthorized to modify student records outside your assigned branch.');
  }

  const targetStatus =
    typeof documentsVerified === 'boolean'
      ? documentsVerified
      : !student.documentsVerified;

  // SEC-07: Atomic update using findOneAndUpdate to prevent overwriting concurrent stage or history changes
  const updatedStudent = await PipelineStudent.findOneAndUpdate(
    { _id: id },
    { $set: { documentsVerified: targetStatus } },
    { new: true, runValidators: true }
  );

  if (!updatedStudent) {
    throw new ApiError(404, 'Student not found');
  }

  res.status(200).json(
    new ApiResponse(200, {
      message: `Document status updated to ${updatedStudent.documentsVerified ? 'Verified' : 'Unverified'}`,
      student: updatedStudent,
    })
  );
});

/**
 * Create a new student enquiry in pipeline
 * POST /api/v1/pipeline
 */
const createStudent = asyncHandler(async (req, res) => {
  const {
    studentName,
    email,
    phone,
    programme,
    university,
    destination,
    intake,
    branch,
    notes,
  } = req.body;

  if (!studentName || !email || !programme || !destination) {
    throw new ApiError(400, 'Name, email, programme, and destination are required.');
  }

  const studentBranch =
    req.user?.role === ROLES.SUPER_ADMIN && branch
      ? branch
      : req.user?.branch || BRANCHES.BENGALURU;

  const newStudent = await PipelineStudent.create({
    studentName,
    email,
    phone,
    programme,
    university,
    destination,
    intake: intake || 'Fall 2026',
    branch: studentBranch,
    stage: PIPELINE_STAGES.NEW_ENQUIRY,
    counsellor: req.user?._id,
    counsellorName: req.user?.name || 'Assigned Counsellor',
    notes,
  });

  res.status(201).json(
    new ApiResponse(201, {
      message: 'Student enquiry added to pipeline',
      student: newStudent,
    })
  );
});

/**
 * Get Branch-Scoped Admissions Pipeline & Student Dashboard Summary
 * GET /api/v1/pipeline/dashboard-summary
 */
const computePeriodTrend = (currentCount, previousCount) => {
  const curr = Number(currentCount) || 0;
  const prev = Number(previousCount) || 0;
  if (prev === 0) {
    if (curr === 0) {
      return { changePercent: 0, direction: 'neutral', currentCount: 0, previousCount: 0 };
    }
    return { changePercent: 100, direction: 'up', currentCount: curr, previousCount: 0 };
  }
  const changePercent = Math.round(((curr - prev) / prev) * 100);
  const direction = changePercent > 0 ? 'up' : changePercent < 0 ? 'down' : 'neutral';
  return { changePercent, direction, currentCount: curr, previousCount: prev };
};

const getDashboardSummary = asyncHandler(async (req, res) => {
  const { branch, period = '30' } = req.query;

  // Branch Scoping check
  let branchFilter = null;
  if (req.branchScope && req.branchScope !== 'all') {
    // Non-super admin staff is strictly locked to their assigned branch
    branchFilter = req.branchScope;
  } else if (branch && branch !== 'all' && Object.values(BRANCHES).includes(branch)) {
    // Super admin can filter by a specific branch
    branchFilter = branch;
  }

  const pipelineQuery = branchFilter ? { branch: branchFilter } : {};
  const studentQuery = {
    isDeleted: false,
    ...(branchFilter ? { branch: branchFilter } : {}),
  };

  // 1. Key Performance Metrics
  const totalLeads = await PipelineStudent.countDocuments(pipelineQuery);
  const activeStudents = await Student.countDocuments({
    ...studentQuery,
    status: { $in: [STUDENT_STATUS.ACTIVE, STUDENT_STATUS.VISA_APPROVED, STUDENT_STATUS.ENROLLED] },
  });

  // Application stages count (candidates that reached application filing or beyond)
  const applicationStages = [
    PIPELINE_STAGES.APPLICATION_STARTED,
    PIPELINE_STAGES.DOCUMENTS_COMPLETE,
    PIPELINE_STAGES.SUBMITTED,
    PIPELINE_STAGES.APPLICATION_SUBMITTED,
    PIPELINE_STAGES.OFFER_RECEIVED,
    PIPELINE_STAGES.DEPOSIT_PAID,
    PIPELINE_STAGES.VISA_FILED,
    PIPELINE_STAGES.VISA_DECISION,
    PIPELINE_STAGES.PRE_DEPARTURE,
    PIPELINE_STAGES.OFFER_VISA_WON,
    PIPELINE_STAGES.ENROLLED,
  ];
  const totalApplications = await PipelineStudent.countDocuments({
    ...pipelineQuery,
    stage: { $in: applicationStages },
  });

  // Visas Approved count
  const visaApprovedStages = [
    PIPELINE_STAGES.VISA_DECISION,
    PIPELINE_STAGES.PRE_DEPARTURE,
    PIPELINE_STAGES.OFFER_VISA_WON,
    PIPELINE_STAGES.ENROLLED,
  ];
  const visasApproved = await PipelineStudent.countDocuments({
    ...pipelineQuery,
    stage: { $in: visaApprovedStages },
  });

  // Real period-over-period KPI trends (current window vs previous window)
  const parsedDays = parseInt(period, 10);
  const periodDays = Number.isFinite(parsedDays) && parsedDays > 0 ? Math.min(parsedDays, 365) : 30;
  const nowTs = Date.now();
  const currentStart = new Date(nowTs - periodDays * 86400000);
  const previousStart = new Date(currentStart.getTime() - periodDays * 86400000);

  const activeStudentStatusFilter = {
    $in: [STUDENT_STATUS.ACTIVE, STUDENT_STATUS.VISA_APPROVED, STUDENT_STATUS.ENROLLED],
  };

  const [
    currLeadsCount,
    prevLeadsCount,
    currStudentsCount,
    prevStudentsCount,
    currAppsCount,
    prevAppsCount,
    currVisasCount,
    prevVisasCount,
  ] = await Promise.all([
    PipelineStudent.countDocuments({ ...pipelineQuery, createdAt: { $gte: currentStart } }),
    PipelineStudent.countDocuments({
      ...pipelineQuery,
      createdAt: { $gte: previousStart, $lt: currentStart },
    }),
    Student.countDocuments({
      ...studentQuery,
      status: activeStudentStatusFilter,
      createdAt: { $gte: currentStart },
    }),
    Student.countDocuments({
      ...studentQuery,
      status: activeStudentStatusFilter,
      createdAt: { $gte: previousStart, $lt: currentStart },
    }),
    PipelineStudent.countDocuments({
      ...pipelineQuery,
      stage: { $in: applicationStages },
      createdAt: { $gte: currentStart },
    }),
    PipelineStudent.countDocuments({
      ...pipelineQuery,
      stage: { $in: applicationStages },
      createdAt: { $gte: previousStart, $lt: currentStart },
    }),
    PipelineStudent.countDocuments({
      ...pipelineQuery,
      stage: { $in: visaApprovedStages },
      createdAt: { $gte: currentStart },
    }),
    PipelineStudent.countDocuments({
      ...pipelineQuery,
      stage: { $in: visaApprovedStages },
      createdAt: { $gte: previousStart, $lt: currentStart },
    }),
  ]);

  const trends = {
    totalLeads: computePeriodTrend(currLeadsCount, prevLeadsCount),
    activeStudents: computePeriodTrend(currStudentsCount, prevStudentsCount),
    totalApplications: computePeriodTrend(currAppsCount, prevAppsCount),
    visasApproved: computePeriodTrend(currVisasCount, prevVisasCount),
  };

  // 2. 7-Stage Ribbon Chevrons
  const [
    newCount,
    qualifiedCount,
    counsellingCount,
    appCount,
    offerCount,
    visaCount,
    enrolledCount,
  ] = await Promise.all([
    PipelineStudent.countDocuments({
      ...pipelineQuery,
      stage: { $in: [PIPELINE_STAGES.NEW, PIPELINE_STAGES.NEW_ENQUIRY] },
    }),
    PipelineStudent.countDocuments({
      ...pipelineQuery,
      stage: PIPELINE_STAGES.QUALIFIED,
    }),
    PipelineStudent.countDocuments({
      ...pipelineQuery,
      stage: {
        $in: [
          PIPELINE_STAGES.COUNSELLING_BOOKED,
          PIPELINE_STAGES.COUNSELLING_COMPLETED,
          PIPELINE_STAGES.COUNSELLING,
        ],
      },
    }),
    PipelineStudent.countDocuments({
      ...pipelineQuery,
      stage: {
        $in: [
          PIPELINE_STAGES.APPLICATION_STARTED,
          PIPELINE_STAGES.DOCUMENTS_COMPLETE,
          PIPELINE_STAGES.SUBMITTED,
          PIPELINE_STAGES.APPLICATION_SUBMITTED,
        ],
      },
    }),
    PipelineStudent.countDocuments({
      ...pipelineQuery,
      stage: {
        $in: [PIPELINE_STAGES.OFFER_RECEIVED, PIPELINE_STAGES.DEPOSIT_PAID],
      },
    }),
    PipelineStudent.countDocuments({
      ...pipelineQuery,
      stage: {
        $in: [
          PIPELINE_STAGES.VISA_FILED,
          PIPELINE_STAGES.VISA_DECISION,
          PIPELINE_STAGES.PRE_DEPARTURE,
        ],
      },
    }),
    PipelineStudent.countDocuments({
      ...pipelineQuery,
      stage: PIPELINE_STAGES.ENROLLED,
    }),
  ]);

  // Real 6-month lead trend from PipelineStudent createdAt timestamps (0 when DB has no leads)
  const monthNames = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const now = new Date();
  const monthBuckets = [];
  for (let i = 5; i >= 0; i -= 1) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    monthBuckets.push({
      year: d.getFullYear(),
      month: d.getMonth() + 1,
      label: monthNames[d.getMonth()],
      count: 0,
    });
  }

  try {
    if (typeof PipelineStudent.aggregate === 'function') {
      const sixMonthsStart = new Date(now.getFullYear(), now.getMonth() - 5, 1);
      const agg = await PipelineStudent.aggregate([
        { $match: { ...pipelineQuery, createdAt: { $gte: sixMonthsStart } } },
        {
          $group: {
            _id: { year: { $year: '$createdAt' }, month: { $month: '$createdAt' } },
            count: { $sum: 1 },
          },
        },
      ]);
      const countMap = new Map(agg.map((row) => [`${row._id.year}-${row._id.month}`, row.count]));
      monthBuckets.forEach((bucket) => {
        bucket.count = countMap.get(`${bucket.year}-${bucket.month}`) || 0;
      });
    }
  } catch {
    // Keep zeroed buckets in unit tests without live MongoDB aggregation
  }

  const leadTrend = monthBuckets.map(({ label, count }) => ({ label, count }));

  // Real operational tasks from Task collection (empty array when DB has no tasks)
  let tasks = [];
  try {
    if (typeof Task.find === 'function') {
      const taskQuery = {
        isDeleted: { $ne: true },
        ...(branchFilter ? { branch: branchFilter } : {}),
      };
      const dbTasks = await Task.find(taskQuery)
        .sort({ status: 1, dueAt: 1, createdAt: -1 })
        .limit(6)
        .lean();

      tasks = (dbTasks || []).map((t) => ({
        id: String(t._id),
        text: t.title,
        type: t.type || 'call_followup',
        candidateName: t.candidateName || 'Candidate',
        candidateId: t.studentId ? String(t.studentId) : 'Pipeline Lead',
        program: t.description || '',
        time: t.dueAt
          ? new Date(t.dueAt).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })
          : '',
        completed: t.status === 'completed',
        completedAt: t.completedAt || null,
        completionNotes: t.completionNotes || '',
        outcome: t.dispositionOutcome || '',
        link: t.studentId ? `/students/${t.studentId}` : '/tasks',
        linkType: t.studentId ? 'student' : 'tasks',
        actionLabel: t.title,
      }));
    }
  } catch {
    tasks = [];
  }

  let trashStats = null;
  if (req.user?.role === ROLES.SUPER_ADMIN) {
    try {
      trashStats = await computeTrashStats({});
    } catch {
      trashStats = null;
    }
  }

  res.status(200).json(
    new ApiResponse(200, {
      message: 'Dashboard summary retrieved successfully',
      branch: branchFilter || 'all',
      period,
      metrics: {
        totalLeads,
        activeStudents,
        totalApplications,
        visasApproved,
      },
      trends,
      chevrons: {
        new: newCount,
        qualified: qualifiedCount,
        counselling: counsellingCount,
        application: appCount,
        offer: offerCount,
        visa: visaCount,
        enrolled: enrolledCount,
      },
      leadTrend,
      tasks,
      ...(trashStats ? { trashStats } : {}),
    })
  );
});

/**
 * Global Debounced Search across Pipeline Leads and Student 360 Profiles
 * GET /api/v1/pipeline/global-search
 */
const globalSearch = asyncHandler(async (req, res) => {
  const { query, branch, limit = 10 } = req.query;

  if (!query || typeof query !== 'string' || !query.trim()) {
    return res.status(200).json(
      new ApiResponse(200, {
        results: [],
        total: 0,
      })
    );
  }

  const term = query.trim();
  if (term.length > 50) {
    throw new ApiError(400, 'Search query cannot exceed 50 characters.');
  }

  try {
    new RegExp(term);
  } catch {
    throw new ApiError(400, 'Invalid search query pattern.');
  }

  const escaped = term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const regex = { $regex: escaped, $options: 'i' };

  // Branch Scoping check
  let branchFilter = null;
  if (req.branchScope && req.branchScope !== 'all') {
    branchFilter = req.branchScope;
  } else if (branch && branch !== 'all' && Object.values(BRANCHES).includes(branch)) {
    branchFilter = branch;
  }

  const pipelineFilter = {
    ...(branchFilter ? { branch: branchFilter } : {}),
    $or: [
      { studentName: regex },
      { email: regex },
      { phone: regex },
      { programme: regex },
      { university: regex },
      { destination: regex },
    ],
  };

  const studentFilter = {
    isDeleted: false,
    ...(branchFilter ? { branch: branchFilter } : {}),
    $or: [
      { studentName: regex },
      { email: regex },
      { phone: regex },
      { studentId: regex },
      { 'preferences.targetCourse': regex },
    ],
  };

  const safeLimit = Math.min(Math.max(parseInt(limit, 10) || 10, 1), 30);

  const [pipelineMatches, studentMatches] = await Promise.all([
    PipelineStudent.find(pipelineFilter)
      .select('studentName email phone programme destination university branch stage')
      .limit(safeLimit)
      .lean(),
    Student.find(studentFilter)
      .select('studentId studentName email phone branch status preferences.targetCourse')
      .limit(safeLimit)
      .lean(),
  ]);

  const results = [
    ...studentMatches.map((s) => ({
      id: s._id,
      studentId: s.studentId,
      name: s.studentName,
      email: s.email,
      phone: s.phone,
      branch: s.branch,
      badge: s.status,
      detail: s.preferences?.targetCourse || 'Student Profile',
      type: 'student',
      link: `/students/${s._id}`,
    })),
    ...pipelineMatches.map((p) => ({
      id: p._id,
      name: p.studentName,
      email: p.email,
      phone: p.phone,
      branch: p.branch,
      badge: p.stage,
      detail: `${p.programme || ''}${p.university ? ' - ' + p.university : ''} (${p.destination || ''})`,
      type: 'lead',
      link: `/pipeline`,
    })),
  ].slice(0, safeLimit);

  res.status(200).json(
    new ApiResponse(200, {
      results,
      total: results.length,
      query: term,
    })
  );
});

module.exports = {
  getPipeline,
  updateStage,
  toggleDocumentsVerified,
  createStudent,
  getDashboardSummary,
  globalSearch,
};
