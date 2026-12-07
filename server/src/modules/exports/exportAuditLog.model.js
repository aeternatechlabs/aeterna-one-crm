const mongoose = require('mongoose');

const exportAuditLogSchema = new mongoose.Schema(
  {
    actorId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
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
    module: {
      type: String,
      enum: ['students', 'leads'],
      required: true,
      index: true,
    },
    format: {
      type: String,
      enum: ['xlsx', 'csv'],
      required: true,
    },
    fields: {
      type: [String],
      default: [],
    },
    filters: {
      type: mongoose.Schema.Types.Mixed,
      default: {},
    },
    pagination: {
      type: mongoose.Schema.Types.Mixed,
      default: {},
    },
    recordCount: {
      type: Number,
      default: 0,
    },
    branch: {
      type: String,
      default: 'all',
    },
  },
  {
    timestamps: { createdAt: true, updatedAt: false },
    versionKey: false,
  }
);

exportAuditLogSchema.index({ createdAt: -1 });

const ExportAuditLog =
  mongoose.models.ExportAuditLog ||
  mongoose.model('ExportAuditLog', exportAuditLogSchema);

module.exports = { ExportAuditLog };
