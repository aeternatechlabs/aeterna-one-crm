const mongoose = require('mongoose');

const trashAuditLogSchema = new mongoose.Schema(
  {
    actorId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
      index: true,
    },
    actorEmail: {
      type: String,
      default: '',
    },
    actorRole: {
      type: String,
      default: '',
    },
    action: {
      type: String,
      required: true,
      enum: [
        'TRASH_MOVE',
        'RESTORE',
        'PERMANENT_DELETE',
        'BULK_DELETE',
        'EMPTY_SECTION',
        'EMPTY_ALL',
        'ORG_UPDATED',
      ],
      index: true,
    },
    entityType: {
      type: String,
      required: true,
      enum: ['organizations', 'staff', 'tasks', 'leads', 'all'],
      index: true,
    },
    entityId: {
      type: String,
      default: '',
      index: true,
    },
    branch: {
      type: String,
      default: 'all',
      index: true,
    },
    details: {
      type: mongoose.Schema.Types.Mixed,
      default: {},
    },
  },
  {
    timestamps: { createdAt: true, updatedAt: false },
    versionKey: false,
  }
);

trashAuditLogSchema.index({ createdAt: -1 });

const TrashAuditLog =
  mongoose.models.TrashAuditLog ||
  mongoose.model('TrashAuditLog', trashAuditLogSchema);

const recordTrashAudit = ({ req, action, entityType, entityId = '', branch = 'all', details = {} }) => {
  if (!req?.user) return Promise.resolve();
  return TrashAuditLog.create({
    actorId: req.user._id || null,
    actorEmail: req.user.email || '',
    actorRole: req.user.role || '',
    action,
    entityType,
    entityId: entityId ? String(entityId) : '',
    branch: branch || req.user.branch || 'all',
    details,
  }).catch(() => null);
};

module.exports = {
  TrashAuditLog,
  recordTrashAudit,
};
