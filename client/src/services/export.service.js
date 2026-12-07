import api from './api';
import { handleApiCall } from './apiErrorHandler';

export const exportService = {
  getMetadata: (module) =>
    handleApiCall('get', `/exports/metadata/${module}`, null, { showSpinner: false }),

  previewExport: (payload) =>
    handleApiCall('post', '/exports/preview', payload, { showSpinner: true }),

  generateExport: async (payload) => {
    const response = await api.post('/exports/generate', payload, {
      responseType: 'blob',
      showSpinner: true,
    });

    const disposition = response.headers?.['content-disposition'] || '';
    const match = disposition.match(/filename="?([^"]+)"?/i);
    const filename = match?.[1] || `aeterna-${payload.module}-export.${payload.format}`;

    const blob = response.data instanceof Blob ? response.data : new Blob([response.data]);
    const url = window.URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', filename);
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.URL.revokeObjectURL(url);

    return { filename };
  },
};
