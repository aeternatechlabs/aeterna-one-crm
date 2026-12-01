import { handleApiCall } from './apiErrorHandler';

export const developerService = {
  getHealth: () => handleApiCall('get', '/developer/health'),
  getErrorLogs: () => handleApiCall('get', '/developer/error-logs'),
  getIntegrations: () => handleApiCall('get', '/developer/integrations'),
  getActivity: (limit = 50) => handleApiCall('get', '/developer/activity', { limit }),
  runDiagnostics: () => handleApiCall('post', '/developer/diagnostics/run', {}, { showSpinner: true }),
  runFeatureTest: (testKey) =>
    handleApiCall('post', '/developer/feature-tests/run', { testKey }, { showSpinner: true }),
  requestSuperAdminOtp: (data) =>
    handleApiCall('post', '/auth/request-super-admin-otp', data, { showSpinner: true }),
  setupSuperAdminWithOtp: (data) =>
    handleApiCall('post', '/auth/setup-super-admin-otp', data, { showSpinner: true }),
};
