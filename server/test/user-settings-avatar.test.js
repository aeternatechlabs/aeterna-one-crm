const { describe, it, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');

const User = require('../src/modules/users/user.model');
const UserAvatar = require('../src/modules/users/userAvatar.model');
const { Notification, NOTIFICATION_PRIORITIES } = require('../src/modules/notifications/notification.model');
const {
  updateMyProfile,
  updateMyPreferences,
  logoutAllDevices,
} = require('../src/modules/auth/auth.controller');
const { getUserAvatar } = require('../src/modules/users/user.controller');
const { validateAndConvertToWebp } = require('../src/utils/imageWebp');
const { dispatchRoleNotification } = require('../src/modules/notifications/notification.service');

const invoke = (handler, req) =>
  new Promise((resolve) => {
    const res = {
      statusCode: 200,
      headers: {},
      clearedCookies: [],
      body: null,
      setHeader(k, v) {
        this.headers[k.toLowerCase()] = v;
      },
      clearCookie(name) {
        this.clearedCookies.push(name);
      },
      status(code) {
        this.statusCode = code;
        return this;
      },
      json(payload) {
        this.body = payload;
        resolve({ res: this, err: null });
        return this;
      },
      send(payload) {
        this.body = payload;
        resolve({ res: this, err: null });
        return this;
      },
    };
    handler(req, res, (err) => resolve({ res, err }));
  });

describe('User Self-Service Settings & WebP Avatar System', () => {
  const orig = {
    userFindByIdAndUpdate: User.findByIdAndUpdate,
    userUpdateOne: User.updateOne,
    userFind: User.find,
    avatarFindOne: UserAvatar.findOne,
    notifCreate: Notification.create,
    notifFindOneAndUpdate: Notification.findOneAndUpdate,
  };

  afterEach(() => {
    User.findByIdAndUpdate = orig.userFindByIdAndUpdate;
    User.updateOne = orig.userUpdateOne;
    User.find = orig.userFind;
    UserAvatar.findOne = orig.avatarFindOne;
    Notification.create = orig.notifCreate;
    Notification.findOneAndUpdate = orig.notifFindOneAndUpdate;
  });

  it('1. updateMyProfile only updates name & phone and ignores privilege escalation fields', async () => {
    let capturedUpdate = null;
    User.findByIdAndUpdate = async (_id, update) => {
      capturedUpdate = update;
      return {
        _id: '507f1f77bcf86cd799439011',
        name: update.$set.name,
        phone: update.$set.phone,
        role: 'counsellor',
        branch: 'bengaluru',
      };
    };

    const { res, err } = await invoke(updateMyProfile, {
      user: { _id: '507f1f77bcf86cd799439011', role: 'counsellor' },
      body: {
        name: 'Priya Updated',
        phone: '+91 98860 11111',
        role: 'super_admin',
        branch: 'all',
        isActive: false,
      },
    });

    assert.equal(err, null);
    assert.equal(res.statusCode, 200);
    assert.deepEqual(capturedUpdate.$set, {
      name: 'Priya Updated',
      phone: '+91 98860 11111',
    });
    assert.equal(res.body.user.role, 'counsellor');
  });

  it('2. updateMyPreferences validates allowlists and rejects invalid values (400)', async () => {
    const bad = await invoke(updateMyPreferences, {
      user: { _id: '507f1f77bcf86cd799439011' },
      body: { defaultLandingPage: 'developer', defaultPageSize: 999 },
    });
    assert.ok(bad.err);
    assert.equal(bad.err.statusCode, 400);

    let capturedPrefs = null;
    User.findByIdAndUpdate = async (_id, update) => {
      capturedPrefs = update.$set;
      return { _id: '507f1f77bcf86cd799439011', preferences: { defaultPageSize: 50 } };
    };

    const ok = await invoke(updateMyPreferences, {
      user: { _id: '507f1f77bcf86cd799439011' },
      body: {
        defaultLandingPage: 'leads',
        leadsDefaultView: 'cards',
        defaultPageSize: 50,
        notifications: { leads: false },
      },
    });
    assert.equal(ok.err, null);
    assert.equal(ok.res.statusCode, 200);
    assert.equal(capturedPrefs['preferences.defaultLandingPage'], 'leads');
    assert.equal(capturedPrefs['preferences.leadsDefaultView'], 'cards');
    assert.equal(capturedPrefs['preferences.defaultPageSize'], 50);
    assert.equal(capturedPrefs['preferences.notifications.leads'], false);
  });

  it('3. logoutAllDevices increments tokenVersion and clears auth cookies', async () => {
    let incPayload = null;
    User.updateOne = async (_q, update) => {
      incPayload = update;
    };

    const { res, err } = await invoke(logoutAllDevices, {
      user: { _id: '507f1f77bcf86cd799439011' },
    });
    assert.equal(err, null);
    assert.equal(res.statusCode, 200);
    assert.deepEqual(incPayload, { $inc: { tokenVersion: 1 } });
    assert.ok(res.clearedCookies.includes('accessToken'));
    assert.ok(res.clearedCookies.includes('refreshToken'));
  });

  it('4. validateAndConvertToWebp rejects spoofed bytes and converts real PNG to WebP binary', async () => {
    await assert.rejects(
      () => validateAndConvertToWebp(Buffer.from('not-an-image'), 'image/png'),
      (e) => e.statusCode === 400
    );

    // Minimal valid 1x1 PNG
    const tinyPng = Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
      'base64'
    );
    const webp = await validateAndConvertToWebp(tinyPng, 'image/png');
    assert.ok(Buffer.isBuffer(webp.buffer));
    assert.equal(webp.buffer.slice(0, 4).toString('ascii'), 'RIFF');
    assert.equal(webp.buffer.slice(8, 12).toString('ascii'), 'WEBP');
    assert.equal(webp.width, 1);
    assert.equal(webp.height, 1);
  });

  it('5. getUserAvatar validates ObjectId and serves image/webp with cross-origin header', async () => {
    const badId = await invoke(getUserAvatar, { params: { id: 'invalid-id' } });
    assert.equal(badId.err.statusCode, 400);

    const validId = new mongoose.Types.ObjectId().toString();
    UserAvatar.findOne = () => ({
      lean: async () => ({
        data: Buffer.from('RIFF1234WEBP'),
        mimeType: 'image/webp',
        updatedAt: new Date('2026-12-02T00:00:00Z'),
      }),
    });

    const { res, err } = await invoke(getUserAvatar, { params: { id: validId } });
    assert.equal(err, null);
    assert.equal(res.statusCode, 200);
    assert.equal(res.headers['content-type'], 'image/webp');
    assert.equal(res.headers['cross-origin-resource-policy'], 'cross-origin');
    assert.ok(Buffer.isBuffer(res.body));
  });

  it('6. dispatchRoleNotification respects user notification preferences for non-critical events', async () => {
    const delivered = [];
    User.find = () => ({
      select: () => ({
        lean: async () => [
          {
            _id: 'u_muted',
            role: 'counsellor',
            branch: 'bengaluru',
            preferences: { notifications: { leads: false } },
          },
          {
            _id: 'u_active',
            role: 'counsellor',
            branch: 'bengaluru',
            preferences: { notifications: { leads: true } },
          },
        ],
      }),
    });
    Notification.create = async (doc) => {
      delivered.push(doc.recipient);
      return doc;
    };

    await dispatchRoleNotification({
      userIds: ['u_muted', 'u_active'],
      branch: 'bengaluru',
      type: 'lead_assigned',
      priority: NOTIFICATION_PRIORITIES.NORMAL,
      title: 'Lead Assigned',
      message: 'New lead assigned',
    });
    assert.deepEqual(delivered, ['u_active']);
  });
});
