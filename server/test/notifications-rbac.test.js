const { describe, it, afterEach } = require('node:test');
const assert = require('node:assert/strict');

const { ROLES, BRANCHES } = require('../src/config/constants');
const { Notification, NOTIFICATION_TYPES, NOTIFICATION_PRIORITIES } = require('../src/modules/notifications/notification.model');
const User = require('../src/modules/users/user.model');
const {
  dispatchRoleNotification,
  getUserNotifications,
} = require('../src/modules/notifications/notification.service');
const {
  getNotifications,
  getUnreadCount,
  markAsRead,
  markAllRead,
} = require('../src/modules/notifications/notification.controller');

const invoke = (handler, req) =>
  new Promise((resolve) => {
    const res = {
      statusCode: 200,
      body: null,
      status(code) {
        this.statusCode = code;
        return this;
      },
      json(payload) {
        this.body = payload;
        resolve({ res: this, err: null });
        return this;
      },
    };
    handler(req, res, (err) => resolve({ res, err }));
  });

describe('Intelligent Role-Based Notification System', () => {
  const orig = {
    userFind: User.find,
    notifFindOneAndUpdate: Notification.findOneAndUpdate,
    notifFind: Notification.find,
    notifCount: Notification.countDocuments,
    notifUpdateMany: Notification.updateMany,
  };

  afterEach(() => {
    User.find = orig.userFind;
    Notification.findOneAndUpdate = orig.notifFindOneAndUpdate;
    Notification.find = orig.notifFind;
    Notification.countDocuments = orig.notifCount;
    Notification.updateMany = orig.notifUpdateMany;
  });

  it('1. dispatchRoleNotification targets only authorized branch/role recipients and deduplicates via dedupKey', async () => {
    let capturedRoleFilter = null;
    const upserts = [];

    User.find = (filter) => {
      capturedRoleFilter = filter;
      return {
        select: () => ({
          lean: async () => [
            { _id: 'mgr_blr', role: ROLES.BRANCH_MANAGER, branch: BRANCHES.BENGALURU },
            { _id: 'sa_1', role: ROLES.SUPER_ADMIN, branch: BRANCHES.ALL },
          ],
        }),
      };
    };

    Notification.findOneAndUpdate = async (query, update) => {
      upserts.push({ dedupKey: query.dedupKey, doc: update.$setOnInsert });
      return update.$setOnInsert;
    };

    const created = await dispatchRoleNotification({
      roles: [ROLES.BRANCH_MANAGER, ROLES.SUPER_ADMIN],
      branch: BRANCHES.BENGALURU,
      type: NOTIFICATION_TYPES.LEAD_CREATED,
      priority: NOTIFICATION_PRIORITIES.NORMAL,
      title: 'New Lead Inquiry',
      message: 'Aarav added in Bengaluru',
      entityType: 'lead',
      entityId: 'lead_101',
      actionLink: '/leads',
      eventKey: 'lead-create-lead_101',
      excludeUserId: 'sa_1',
    });

    assert.equal(capturedRoleFilter.isActive, true);
    assert.ok(Array.isArray(capturedRoleFilter.$or));
    assert.equal(created.length, 1, 'Excludes actor sa_1');
    assert.equal(upserts[0].dedupKey, 'lead-create-lead_101:mgr_blr');
  });

  it('2. getNotifications & getUnreadCount scope strictly to req.user._id and support pagination', async () => {
    let queriedRecipient = null;
    Notification.find = (filter) => {
      queriedRecipient = filter.recipient;
      return {
        sort: () => ({
          skip: () => ({
            limit: () => ({
              lean: async () => [{ _id: 'n1', title: 'Task Assigned', isRead: false }],
            }),
          }),
        }),
      };
    };
    Notification.countDocuments = async (filter) => (filter.isRead === false ? 3 : 15);

    const listRes = await invoke(getNotifications, {
      user: { _id: 'user_abc' },
      query: { page: '1', limit: '10' },
    });
    assert.equal(listRes.err, null);
    assert.equal(queriedRecipient, 'user_abc');
    assert.equal(listRes.res.body.unreadCount, 3);
    assert.equal(listRes.res.body.pagination.hasMore, true);

    const countRes = await invoke(getUnreadCount, { user: { _id: 'user_abc' } });
    assert.equal(countRes.res.body.unreadCount, 3);
  });

  it('3. markAsRead rejects (404) when notification belongs to another user and succeeds for owner', async () => {
    Notification.findOneAndUpdate = () => ({
      lean: async () => null,
    });

    const forbiddenRes = await invoke(markAsRead, {
      user: { _id: 'user_other' },
      params: { id: 'notif_1' },
    });
    assert.ok(forbiddenRes.err);
    assert.equal(forbiddenRes.err.statusCode, 404);

    Notification.findOneAndUpdate = () => ({
      lean: async () => ({ _id: 'notif_1', recipient: 'user_owner', isRead: true }),
    });
    const okRes = await invoke(markAsRead, {
      user: { _id: 'user_owner' },
      params: { id: 'notif_1' },
    });
    assert.equal(okRes.err, null);
    assert.equal(okRes.res.body.notification.isRead, true);
  });

  it('4. markAllRead updates only authenticated user unread notifications', async () => {
    let updateFilter = null;
    Notification.updateMany = async (filter) => {
      updateFilter = filter;
      return { modifiedCount: 4 };
    };

    const res = await invoke(markAllRead, { user: { _id: 'user_xyz' } });
    assert.equal(res.err, null);
    assert.equal(updateFilter.recipient, 'user_xyz');
    assert.equal(updateFilter.isRead, false);
  });
});
