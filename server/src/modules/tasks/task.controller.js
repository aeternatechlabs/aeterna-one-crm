const Task = require('./task.model');
const { recordTrashAudit } = require('../trash/trashAuditLog.model');
const { dispatchRoleNotification } = require('../notifications/notification.service');
const { NOTIFICATION_TYPES, NOTIFICATION_PRIORITIES } = require('../notifications/notification.model');
const User = require('../users/user.model');
const { asyncHandler, ApiError, ApiResponse } = require('../../utils/devilWrapper');
const { ROLES, BRANCHES, TASK_STATUSES, DISPOSITION_OUTCOMES } = require('../../config/constants');
const {
  validateCreateTask,
  validateReachoutLog,
  validateCompleteTask,
} = require('./task.validator');

const ALLOWED_TASK_FIELDS = new Set([
  '_id',
  'title',
  'description',
  'taskType',
  'priority',
  'status',
  'dueDate',
  'assignedTo',
  'assignedToName',
  'assignedBy',
  'assignedByName',
  'branch',
  'leadId',
  'studentId',
  'candidateName',
  'candidatePhone',
  'candidateEmail',
  'candidateProgram',
  'smartReachout',
  'completedAt',
  'completedBy',
  'completedByName',
  'completionOutcome',
  'completionNotes',
  'isEscalated',
  'escalatedAt',
  'escalationReason',
  'createdAt',
  'updatedAt',
]);

const getTasks = asyncHandler(async (req, res) => {
  const {
    branch,
    status,
    priority,
    taskType,
    assignedTo,
    search,
    fields,
    page = 1,
    limit = 20,
    scope,
  } = req.query;

  const filter = { isDeleted: false };

  if (req.branchScope && req.branchScope !== 'all') {
    filter.branch = req.branchScope;
  } else if (branch && branch !== 'all') {
    filter.branch = branch;
  }

  // Role-based scoping & BOLA prevention:
  // Counsellors and frontline staff are strictly constrained to tasks assigned to their own user ID.
  if (req.user.role === ROLES.COUNSELLOR) {
    if (scope === 'branch') {
      throw new ApiError(403, 'Access denied: Counsellors are not authorized to view branch-wide tasks.');
    }
    if (assignedTo && String(assignedTo) !== String(req.user._id)) {
      throw new ApiError(403, 'Access denied: Counsellors can only view tasks assigned to their own user ID.');
    }
    filter.assignedTo = req.user._id;
  } else if (assignedTo) {
    // Branch Managers and Super Admins can filter by specific assignees
    filter.assignedTo = assignedTo;
  }

  if (status && Object.values(TASK_STATUSES).includes(status)) {
    filter.status = status;
  }

  if (priority) {
    filter.priority = priority;
  }

  if (taskType) {
    filter.taskType = taskType;
  }

  if (search && search.trim()) {
    const term = search.trim();
    if (term.length > 50) {
      throw new ApiError(400, 'Search query cannot exceed 50 characters.');
    }
    const escaped = term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    filter.$or = [
      { title: { $regex: escaped, $options: 'i' } },
      { candidateName: { $regex: escaped, $options: 'i' } },
      { candidatePhone: { $regex: escaped, $options: 'i' } },
      { candidateEmail: { $regex: escaped, $options: 'i' } },
    ];
  }

  const parsedLimit = parseInt(limit, 10);
  const safeLimit = isNaN(parsedLimit) || parsedLimit <= 0 ? 20 : Math.min(parsedLimit, 100);
  const parsedPage = parseInt(page, 10);
  const safePage = isNaN(parsedPage) || parsedPage <= 0 ? 1 : parsedPage;
  const skip = (safePage - 1) * safeLimit;

  let query = Task.find(filter).sort({ dueDate: 1, priority: -1 }).skip(skip).limit(safeLimit);

  if (fields) {
    const fieldList = fields
      .split(',')
      .map((f) => f.trim())
      .filter((f) => ALLOWED_TASK_FIELDS.has(f) && f !== '-__v');
    if (fieldList.length > 0) {
      query = query.select(fieldList.join(' '));
    }
  } else {
    query = query.select('-smartReachout.quickDispositionHistory');
  }

  const [tasks, total] = await Promise.all([
    query.lean(),
    Task.countDocuments(filter),
  ]);

  res.status(200).json(
    new ApiResponse(200, {
      tasks,
      pagination: {
        page: safePage,
        limit: safeLimit,
        total,
        totalPages: Math.ceil(total / safeLimit) || 1,
      },
    })
  );
});

const getDailyQueue = asyncHandler(async (req, res) => {
  const { branch } = req.query;
  const filter = {
    isDeleted: false,
    status: { $in: [TASK_STATUSES.PENDING, TASK_STATUSES.IN_PROGRESS] },
  };

  if (req.branchScope && req.branchScope !== 'all') {
    filter.branch = req.branchScope;
  } else if (branch && branch !== 'all') {
    filter.branch = branch;
  }

  if (req.user.role === ROLES.COUNSELLOR) {
    filter.assignedTo = req.user._id;
  }

  const now = new Date();
  const startOfDay = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const endOfDay = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59, 999);

  const completedTodayFilter = {
    isDeleted: false,
    status: TASK_STATUSES.COMPLETED,
    completedAt: { $gte: startOfDay, $lte: endOfDay },
  };
  if (filter.branch) completedTodayFilter.branch = filter.branch;
  if (filter.assignedTo) completedTodayFilter.completedBy = filter.assignedTo;

  const [queueTasks, completedTodayCount, totalActiveCount] = await Promise.all([
    Task.find(filter)
      .sort({ dueDate: 1, priority: -1 })
      .limit(100)
      .select('-smartReachout.quickDispositionHistory')
      .lean(),
    Task.countDocuments(completedTodayFilter),
    Task.countDocuments(filter),
  ]);

  const overdue = [];
  const dueToday = [];
  const upcoming = [];

  for (const t of queueTasks) {
    const taskDue = new Date(t.dueDate);
    if (taskDue < startOfDay) {
      overdue.push(t);
    } else if (taskDue <= endOfDay) {
      dueToday.push(t);
    } else {
      upcoming.push(t);
    }
  }

  res.status(200).json(
    new ApiResponse(200, {
      queue: {
        overdue,
        dueToday,
        upcoming,
      },
      stats: {
        totalActive: totalActiveCount,
        overdueCount: overdue.length,
        dueTodayCount: dueToday.length,
        upcomingCount: upcoming.length,
        completedTodayCount,
        dailyTarget: 25,
      },
    })
  );
});

const getTaskById = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const task = await Task.findOne({ _id: id, isDeleted: false }).lean();

  if (!task) {
    throw new ApiError(404, 'Task not found.');
  }

  if (
    req.branchScope &&
    req.branchScope !== 'all' &&
    task.branch !== req.branchScope
  ) {
    throw new ApiError(
      403,
      `Access denied: Task belongs to branch '${task.branch}'. You are scoped to '${req.branchScope}'.`
    );
  }

  // BOLA / IDOR Protection: Counsellors can only view tasks assigned to their own user ID
  if (
    req.user.role === ROLES.COUNSELLOR &&
    String(task.assignedTo) !== String(req.user._id)
  ) {
    throw new ApiError(
      403,
      'Access denied: You are only authorized to view tasks assigned to your own user ID.'
    );
  }

  res.status(200).json(new ApiResponse(200, task));
});

const createTask = asyncHandler(async (req, res) => {
  validateCreateTask(req.body);

  let branch = req.body.branch;
  if (req.user.role !== ROLES.SUPER_ADMIN && req.user.branch !== BRANCHES.ALL) {
    branch = req.user.branch;
  }

  let assignedTo = req.body.assignedTo || req.user._id;
  let assignedToName = req.body.assignedToName || '';
  let assigneeBranch = null;

  if (req.body.assignedTo && String(req.body.assignedTo) !== String(req.user._id)) {
    if (req.user.role === ROLES.COUNSELLOR) {
      throw new ApiError(403, 'Access denied: Counsellors cannot assign tasks to other staff members.');
    }
    const assignee = await User.findById(req.body.assignedTo).select('name branch isActive').lean();
    if (!assignee) {
      throw new ApiError(404, 'Assigned staff user not found.');
    }
    if (assignee.isActive === false) {
      throw new ApiError(400, 'Cannot assign task to an inactive staff user.');
    }
    assigneeBranch = assignee.branch;
    const effectiveBranch =
      branch && branch !== BRANCHES.ALL
        ? branch
        : assignee.branch && assignee.branch !== BRANCHES.ALL
        ? assignee.branch
        : BRANCHES.BENGALURU;

    if (
      req.user.role !== ROLES.SUPER_ADMIN &&
      assignee.branch !== effectiveBranch &&
      assignee.branch !== BRANCHES.ALL
    ) {
      throw new ApiError(400, 'Cannot assign task to staff in a different branch.');
    }
    branch = effectiveBranch;
    assignedToName = assignee.name;
  } else if (!assignedToName) {
    assignedToName = req.user.name;
  }

  if (!branch || branch === BRANCHES.ALL) {
    branch =
      assigneeBranch && assigneeBranch !== BRANCHES.ALL
        ? assigneeBranch
        : req.user.branch !== BRANCHES.ALL
        ? req.user.branch
        : BRANCHES.BENGALURU;
  }

  const taskData = {
    title: req.body.title.trim(),
    description: (req.body.description || '').trim(),
    taskType: req.body.taskType,
    priority: req.body.priority,
    dueDate: new Date(req.body.dueDate),
    assignedTo,
    assignedToName,
    assignedBy: req.user._id,
    assignedByName: req.user.name,
    branch,
    leadId: req.body.leadId || null,
    studentId: req.body.studentId || null,
    candidateName: req.body.candidateName.trim(),
    candidatePhone: (req.body.candidatePhone || '').trim(),
    candidateEmail: (req.body.candidateEmail || '').trim().toLowerCase(),
    candidateProgram: (req.body.candidateProgram || '').trim(),
    smartReachout: {
      preferredChannel: req.body.preferredChannel || 'whatsapp',
      reachoutCount: 0,
      quickDispositionHistory: [],
    },
  };

  const task = await Task.create(taskData);

  await dispatchRoleNotification({
    userIds: [task.assignedTo],
    branch: task.branch,
    type: NOTIFICATION_TYPES.TASK_ASSIGNED,
    priority:
      task.priority === 'high'
        ? NOTIFICATION_PRIORITIES.IMPORTANT
        : NOTIFICATION_PRIORITIES.NORMAL,
    title: `Task Assigned: ${task.title}`,
    message: `New task for ${task.candidateName} due ${new Date(task.dueDate).toLocaleDateString('en-IN')}.`,
    entityType: 'task',
    entityId: task._id,
    taskId: task._id,
    actionLink: '/tasks',
    eventKey: `task-assign-${task._id}-${task.assignedTo}`,
    excludeUserId: req.user._id,
  }).catch(() => null);

  res.status(201).json(new ApiResponse(201, task));
});

const updateTask = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const task = await Task.findOne({ _id: id, isDeleted: false });

  if (!task) {
    throw new ApiError(404, 'Task not found.');
  }

  if (
    req.branchScope &&
    req.branchScope !== 'all' &&
    task.branch !== req.branchScope
  ) {
    throw new ApiError(403, 'Access denied: Cannot update task of another branch.');
  }

  // BOLA / IDOR Protection: Counsellors can only update tasks assigned to their own user ID
  if (
    req.user.role === ROLES.COUNSELLOR &&
    String(task.assignedTo) !== String(req.user._id)
  ) {
    throw new ApiError(403, 'Access denied: You can only update tasks assigned to your own user ID.');
  }

  if (req.body.assignedTo && String(req.body.assignedTo) !== String(task.assignedTo)) {
    if (
      req.user.role !== ROLES.SUPER_ADMIN &&
      req.user.role !== ROLES.BRANCH_MANAGER
    ) {
      throw new ApiError(403, 'Only Branch Managers and Super Admins can reassign tasks.');
    }
    const assignee = await User.findById(req.body.assignedTo).select('name branch').lean();
    if (!assignee) {
      throw new ApiError(404, 'New assignee not found.');
    }
    task.assignedTo = assignee._id;
    task.assignedToName = assignee.name;
  }

  if (req.body.title && typeof req.body.title === 'string') {
    task.title = req.body.title.trim();
  }
  if (req.body.description !== undefined) {
    task.description = String(req.body.description).trim();
  }
  if (req.body.priority) {
    task.priority = req.body.priority;
  }
  if (req.body.taskType) {
    task.taskType = req.body.taskType;
  }
  if (req.body.dueDate) {
    const parsed = new Date(req.body.dueDate);
    if (!isNaN(parsed.getTime())) {
      task.dueDate = parsed;
    }
  }
  if (req.body.status && Object.values(TASK_STATUSES).includes(req.body.status)) {
    task.status = req.body.status;
  }

  await task.save();

  await dispatchRoleNotification({
    userIds: [task.assignedTo, task.assignedBy].filter(Boolean),
    branch: task.branch,
    type: NOTIFICATION_TYPES.TASK_UPDATED,
    priority: NOTIFICATION_PRIORITIES.NORMAL,
    title: `Task Updated: ${task.title}`,
    message: `${req.user.name || 'Staff'} updated task for ${task.candidateName}.`,
    entityType: 'task',
    entityId: task._id,
    taskId: task._id,
    actionLink: '/tasks',
    eventKey: `task-update-${task._id}-${Date.now()}`,
    excludeUserId: req.user._id,
  }).catch(() => null);

  res.status(200).json(new ApiResponse(200, task));
});

const logReachout = asyncHandler(async (req, res) => {
  validateReachoutLog(req.body);
  const { id } = req.params;

  const task = await Task.findOne({ _id: id, isDeleted: false });
  if (!task) {
    throw new ApiError(404, 'Task not found.');
  }

  if (
    req.branchScope &&
    req.branchScope !== 'all' &&
    task.branch !== req.branchScope
  ) {
    throw new ApiError(403, 'Access denied: Task belongs to another branch.');
  }

  // BOLA / IDOR Protection: Counsellors can only log reach-outs for tasks assigned to their own user ID
  if (
    req.user.role === ROLES.COUNSELLOR &&
    String(task.assignedTo) !== String(req.user._id)
  ) {
    throw new ApiError(403, 'Access denied: You can only log reach-outs for tasks assigned to your own user ID.');
  }

  const { channel, outcomeCode, notes, nextFollowupHours, markComplete } = req.body;

  let nextFollowup = null;
  if (nextFollowupHours) {
    nextFollowup = new Date(Date.now() + Number(nextFollowupHours) * 3600000);
  }

  const dispositionEntry = {
    timestamp: new Date(),
    actorId: req.user._id,
    actorName: req.user.name,
    channel,
    outcomeCode,
    notes: (notes || '').trim(),
    nextScheduledFollowup: nextFollowup,
  };

  task.smartReachout.reachoutCount = (task.smartReachout.reachoutCount || 0) + 1;
  task.smartReachout.lastContactedAt = new Date();
  task.smartReachout.lastChannelUsed = channel;
  task.smartReachout.latestOutcome = outcomeCode;
  task.smartReachout.quickDispositionHistory.push(dispositionEntry);

  if (markComplete || outcomeCode === DISPOSITION_OUTCOMES.CONNECTED_INTERESTED) {
    task.status = TASK_STATUSES.COMPLETED;
    task.completedAt = new Date();
    task.completedBy = req.user._id;
    task.completedByName = req.user.name;
    task.completionOutcome = outcomeCode;
    task.completionNotes = (notes || '').trim() || 'Reach-out successfully logged';
  } else if (
    (outcomeCode === DISPOSITION_OUTCOMES.NO_ANSWER ||
      outcomeCode === DISPOSITION_OUTCOMES.BUSY) &&
    nextFollowup
  ) {
    task.dueDate = nextFollowup;
  }

  await task.save();

  await dispatchRoleNotification({
    userIds: [task.assignedTo, task.assignedBy].filter(Boolean),
    branch: task.branch,
    type: NOTIFICATION_TYPES.TASK_UPDATED,
    priority: NOTIFICATION_PRIORITIES.NORMAL,
    title: `Task Completed: ${task.title}`,
    message: `${req.user.name || 'Staff'} completed task for ${task.candidateName}.`,
    entityType: 'task',
    entityId: task._id,
    taskId: task._id,
    actionLink: '/tasks',
    eventKey: `task-complete-${task._id}`,
    excludeUserId: req.user._id,
  }).catch(() => null);

  res.status(200).json(new ApiResponse(200, task));
});

const completeTask = asyncHandler(async (req, res) => {
  validateCompleteTask(req.body);
  const { id } = req.params;

  const task = await Task.findOne({ _id: id, isDeleted: false });
  if (!task) {
    throw new ApiError(404, 'Task not found.');
  }

  if (
    req.branchScope &&
    req.branchScope !== 'all' &&
    task.branch !== req.branchScope
  ) {
    throw new ApiError(403, 'Access denied: Task belongs to another branch.');
  }

  // BOLA / IDOR Protection: Counsellors can only complete tasks assigned to their own user ID
  if (
    req.user.role === ROLES.COUNSELLOR &&
    String(task.assignedTo) !== String(req.user._id)
  ) {
    throw new ApiError(403, 'Access denied: You can only complete tasks assigned to your own user ID.');
  }

  task.status = TASK_STATUSES.COMPLETED;
  task.completedAt = new Date();
  task.completedBy = req.user._id;
  task.completedByName = req.user.name;
  task.completionOutcome = req.body.outcome.trim();
  task.completionNotes = req.body.notes.trim();

  await task.save();

  await dispatchRoleNotification({
    userIds: [task.assignedTo, task.assignedBy].filter(Boolean),
    branch: task.branch,
    type: NOTIFICATION_TYPES.TASK_UPDATED,
    priority: NOTIFICATION_PRIORITIES.NORMAL,
    title: `Task Completed: ${task.title}`,
    message: `${req.user.name || 'Staff'} completed task for ${task.candidateName}.`,
    entityType: 'task',
    entityId: task._id,
    taskId: task._id,
    actionLink: '/tasks',
    eventKey: `task-complete-${task._id}`,
    excludeUserId: req.user._id,
  }).catch(() => null);

  res.status(200).json(new ApiResponse(200, task));
});

const deleteTask = asyncHandler(async (req, res) => {
  const { id } = req.params;

  if (
    req.user.role !== ROLES.SUPER_ADMIN &&
    req.user.role !== ROLES.BRANCH_MANAGER
  ) {
    throw new ApiError(403, 'Only Branch Managers and Super Admins can delete tasks.');
  }

  const task = await Task.findOne({ _id: id, isDeleted: false });
  if (!task) {
    throw new ApiError(404, 'Task not found.');
  }

  if (
    req.branchScope &&
    req.branchScope !== 'all' &&
    task.branch !== req.branchScope
  ) {
    throw new ApiError(403, 'Access denied: Cannot delete task of another branch.');
  }

  task.isDeleted = true;
  task.deletedAt = new Date();
  task.deletedBy = req.user._id;

  await task.save();

  await recordTrashAudit({
    req,
    action: 'TRASH_MOVE',
    entityType: 'tasks',
    entityId: task._id,
    branch: task.branch,
    details: { title: task.title, candidateName: task.candidateName },
  });

  res.status(200).json(new ApiResponse(200, { message: 'Task deleted successfully.' }));
});

module.exports = {
  getTasks,
  getDailyQueue,
  getTaskById,
  createTask,
  updateTask,
  logReachout,
  completeTask,
  deleteTask,
};
