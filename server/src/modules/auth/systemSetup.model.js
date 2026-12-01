const mongoose = require('mongoose');

const systemSetupSchema = new mongoose.Schema(
  {
    key: {
      type: String,
      default: 'singleton',
      unique: true,
      immutable: true,
    },
    developerProvisioned: {
      type: Boolean,
      default: false,
    },
    superAdminProvisioned: {
      type: Boolean,
      default: false,
    },
    developerKeyInvalidated: {
      type: Boolean,
      default: false,
      index: true,
    },
    superAdminOtpHash: {
      type: String,
      select: false,
      default: null,
    },
    superAdminOtpExpiresAt: {
      type: Date,
      default: null,
    },
    superAdminOtpTargetEmail: {
      type: String,
      default: null,
    },
    setupCompletedAt: {
      type: Date,
      default: null,
    },
  },
  {
    timestamps: true,
    versionKey: false,
  }
);

module.exports = mongoose.models.SystemSetup || mongoose.model('SystemSetup', systemSetupSchema);
