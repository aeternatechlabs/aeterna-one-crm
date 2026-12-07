import { handleApiCall } from './apiErrorHandler';

export const trashService = {
  getStats: () => handleApiCall('get', '/trash/stats', null, { showSpinner: false }),
  getItems: (section, params = {}) => handleApiCall('get', `/trash/${section}`, params),
  restoreItem: (section, id) =>
    handleApiCall('post', `/trash/${section}/${id}/restore`, {}, { showSpinner: true }),
  permanentDeleteItem: (section, id) =>
    handleApiCall('delete', `/trash/${section}/${id}/permanent`, null, { showSpinner: true }),
  bulkDeleteItems: (section, ids) =>
    handleApiCall('post', `/trash/${section}/bulk-delete`, { ids }, { showSpinner: true }),
  emptySection: (section) =>
    handleApiCall('delete', `/trash/${section}/empty`, null, { showSpinner: true }),
  emptyAll: () => handleApiCall('delete', '/trash/empty-all', null, { showSpinner: true }),
  getAuditLogs: (limit = 40) =>
    handleApiCall('get', '/trash/audit-logs', { limit }, { showSpinner: false }),
};
