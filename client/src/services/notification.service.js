import { handleApiCall } from './apiErrorHandler';

export const notificationService = {
  getNotifications: async (params = {}) => {
    return handleApiCall('get', '/notifications', params, { showSpinner: false });
  },

  getUnreadCount: async () => {
    return handleApiCall('get', '/notifications/unread-count', null, { showSpinner: false });
  },

  markAsRead: async (id) => {
    return handleApiCall('patch', `/notifications/${id}/read`);
  },

  markAllAsRead: async () => {
    return handleApiCall('post', '/notifications/mark-all-read');
  },
};
