const { Notification, NOTIFICATION_PRIORITIES } = require('./notification.model');
const User = require('../users/user.model');
const { ROLES, BRANCHES } = require('../../config/constants');

const NOTIFICATION_PREF_MAP = {
  lead_created: 'leads',
  lead_assigned: 'leads',
  lead_status_changed: 'leads',
  callback_due: 'followUps',
  reachout_logged: 'followUps',
  task_assigned: 'tasks',
  task_updated: 'tasks',
  task_overdue: 'tasks',
  sla_escalation: 'tasks',
  staff_updated: 'staffUpdates',
  organization_updated: 'announcements',
  trash_warning: 'announcements',
  system_announcement: 'announcements',
};

const shouldDeliverByPreference = (user, type, priority) => {
  if (priority === NOTIFICATION_PRIORITIES.CRITICAL) return true;
  const prefKey = NOTIFICATION_PREF_MAP[type];
  if (!prefKey) return true;
  const prefs = user?.preferences?.notifications;
  if (!prefs || prefs[prefKey] === undefined) return true;
  return prefs[prefKey] !== false;
};

const createIdempotentNotification = async (payload) => {
  const { dedupKey, ...docData } = payload;

  if (dedupKey) {
    return Notification.findOneAndUpdate(
      { dedupKey },
      { $setOnInsert: { ...docData, dedupKey } },
      { upsert: true, new: true }
    );
  }

  return Notification.create(docData);
};

/**
 * Centralized Role & Branch-Aware Notification Dispatcher
 * Resolves active recipients on the backend without trusting frontend IDs/roles.
 */
const dispatchRoleNotification = async ({
  roles = [],
  userIds = [],
  branch = BRANCHES.ALL,
  type,
  priority = NOTIFICATION_PRIORITIES.NORMAL,
  title,
  message,
  entityType = '',
  entityId = '',
  taskId = null,
  leadId = null,
  studentId = null,
  actionLink = '',
  eventKey = '',
  excludeUserId = null,
}) => {
  if (!type || !title || !message) return [];

  const recipientMap = new Map();

  if (Array.isArray(userIds) && userIds.length > 0 && typeof User.find === 'function') {
    const explicitUsers = await User.find({
      _id: { $in: userIds },
      isActive: true,
    })
      .select('_id role branch preferences')
      .lean();
    for (const u of explicitUsers) {
      recipientMap.set(String(u._id), u);
    }
  }

  if (Array.isArray(roles) && roles.length > 0 && typeof User.find === 'function') {
    const roleFilter = {
      role: { $in: roles },
      isActive: true,
    };
    if (branch && branch !== BRANCHES.ALL) {
      roleFilter.$or = [
        { branch },
        { branch: BRANCHES.ALL },
        { role: ROLES.SUPER_ADMIN },
      ];
    }
    const roleUsers = await User.find(roleFilter).select('_id role branch preferences').lean();
    for (const u of roleUsers) {
      recipientMap.set(String(u._id), u);
    }
  }

  if (excludeUserId) {
    recipientMap.delete(String(excludeUserId));
  }

  const recipients = Array.from(recipientMap.values()).filter((rec) =>
    shouldDeliverByPreference(rec, type, priority)
  );
  if (recipients.length === 0) return [];

  const created = await Promise.all(
    recipients.map((rec) =>
      createIdempotentNotification({
        recipient: rec._id,
        recipientRole: rec.role,
        branch: branch || rec.branch || BRANCHES.ALL,
        type,
        priority,
        title: String(title).slice(0, 150),
        message: String(message).slice(0, 500),
        entityType,
        entityId: entityId ? String(entityId) : '',
        taskId,
        leadId,
        studentId,
        actionLink,
        dedupKey: eventKey ? `${eventKey}:${rec._id}` : undefined,
      }).catch(() => null)
    )
  );

  return created.filter(Boolean);
};

const getUserNotifications = async (userId, options = {}) => {
  const { isRead, page = 1, limit = 20 } = options;
  const filter = { recipient: userId };

  if (isRead !== undefined) {
    filter.isRead = isRead === 'true' || isRead === true;
  }

  const safeLimit = Math.min(Math.max(parseInt(limit, 10) || 20, 1), 50);
  const safePage = Math.max(parseInt(page, 10) || 1, 1);
  const skip = (safePage - 1) * safeLimit;

  const [notifications, total, unreadCount] = await Promise.all([
    Notification.find(filter)
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(safeLimit)
      .lean(),
    Notification.countDocuments(filter),
    Notification.countDocuments({ recipient: userId, isRead: false }),
  ]);

  const totalPages = Math.ceil(total / safeLimit) || 1;
  return {
    notifications,
    pagination: {
      total,
      page: safePage,
      limit: safeLimit,
      totalPages,
      hasMore: safePage < totalPages,
    },
    unreadCount,
  };
};

const getUnreadNotificationCount = async (userId) => {
  return Notification.countDocuments({ recipient: userId, isRead: false });
};

const markNotificationAsRead = async (notificationId, userId) => {
  return Notification.findOneAndUpdate(
    { _id: notificationId, recipient: userId },
    { $set: { isRead: true, readAt: new Date() } },
    { new: true }
  ).lean();
};

const markAllAsRead = async (userId) => {
  await Notification.updateMany(
    { recipient: userId, isRead: false },
    { $set: { isRead: true, readAt: new Date() } }
  );
  return { success: true };
};

module.exports = {
  createIdempotentNotification,
  dispatchRoleNotification,
  getUserNotifications,
  getUnreadNotificationCount,
  markNotificationAsRead,
  markAllAsRead,
};
