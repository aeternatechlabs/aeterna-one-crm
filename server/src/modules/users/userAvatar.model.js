const mongoose = require('mongoose');

const userAvatarSchema = new mongoose.Schema(
  {
    user: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      unique: true,
      index: true,
    },
    data: {
      type: Buffer,
      required: true,
    },
    mimeType: {
      type: String,
      default: 'image/webp',
      enum: ['image/webp'],
    },
    sizeBytes: {
      type: Number,
      required: true,
    },
    width: {
      type: Number,
      default: 0,
    },
    height: {
      type: Number,
      default: 0,
    },
    originalName: {
      type: String,
      default: '',
      trim: true,
      maxlength: 180,
    },
  },
  {
    timestamps: true,
    versionKey: false,
  }
);

const UserAvatar = mongoose.model('UserAvatar', userAvatarSchema, 'user_avatars');

module.exports = UserAvatar;
