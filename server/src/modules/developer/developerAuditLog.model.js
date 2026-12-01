const mongoose = require('mongoose');

const developerAuditLogSchema = new mongoose.Schema(
  {
    actorId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    actorEmail: {
      type: String,
      required: true,
    },
    action: {
      type: String,
      required: true,
      index: true,
    },
    target: {
      type: String,
      default: '',
    },
    status: {
      type: String,
      enum: ['success', 'failed', 'blocked'],
      default: 'success',
    },
    metadata: {
      type: mongoose.Schema.Types.Mixed,
      default: {},
    },
    ip: {
      type: String,
      default: '',
    },
  },
  {
    timestamps: true,
    versionKey: false,
  }
);

developerAuditLogSchema.index({ createdAt: -1 });
// Automatically purge audit logs older than 60 days (2 months) without touching recent records
developerAuditLogSchema.index({ createdAt: 1 }, { expireAfterSeconds: 60 * 24 * 60 * 60 });

module.exports =
  mongoose.models.DeveloperAuditLog ||
  mongoose.model('DeveloperAuditLog', developerAuditLogSchema);
