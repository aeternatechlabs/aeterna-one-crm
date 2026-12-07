const { asyncHandler, ApiError, ApiResponse } = require('../../utils/devilWrapper');
const {
  getUserNotifications,
  getUnreadNotificationCount,
  markNotificationAsRead,
  markAllAsRead,
} = require('./notification.service');

const getNotifications = asyncHandler(async (req, res) => {
  const result = await getUserNotifications(req.user._id, req.query);
  res.status(200).json(new ApiResponse(200, result));
});

const getUnreadCount = asyncHandler(async (req, res) => {
  const unreadCount = await getUnreadNotificationCount(req.user._id);
  res.status(200).json(new ApiResponse(200, { unreadCount }));
});

const markAsRead = asyncHandler(async (req, res) => {
  const notification = await markNotificationAsRead(req.params.id, req.user._id);
  if (!notification) {
    throw new ApiError(404, 'Notification not found or does not belong to your account.');
  }
  res.status(200).json(new ApiResponse(200, { notification }));
});

const markAllRead = asyncHandler(async (req, res) => {
  await markAllAsRead(req.user._id);
  res.status(200).json(new ApiResponse(200, { message: 'All notifications marked as read.' }));
});

module.exports = {
  getNotifications,
  getUnreadCount,
  markAsRead,
  markAllRead,
};
