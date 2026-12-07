import React from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { SmartExportModal } from '../SmartExportModal';
import * as AuthContext from '../../../context/AuthContext';
import { exportService } from '../../../services/export.service';
import { ROLES } from '../../../config/constants';

vi.mock('../../../services/export.service', () => ({
  exportService: {
    getMetadata: vi.fn(),
    previewExport: vi.fn(),
    generateExport: vi.fn(),
  },
}));

describe('SmartExportModal UI', () => {
  beforeEach(() => {
    vi.spyOn(AuthContext, 'useAuth').mockReturnValue({
      user: { role: ROLES.SUPER_ADMIN, branch: 'all' },
    });
    exportService.getMetadata.mockResolvedValue({
      module: 'leads',
      fields: [
        { key: 'name', label: 'Lead Name', group: 'Lead Identity' },
        { key: 'phone_number', label: 'Phone Number', group: 'Lead Identity' },
        { key: 'current_status', label: 'Lead Status', group: 'Pipeline' },
      ],
    });
  });

  it('loads fields, requires manual format selection, and runs preview without generating file', async () => {
    const user = userEvent.setup();
    exportService.previewExport.mockResolvedValue({
      preview: {
        module: 'leads',
        format: 'xlsx',
        selectedFieldsCount: 3,
        totalRecords: 40,
        totalPages: 2,
        pageSize: 25,
        estimatedExportCount: 40,
      },
    });

    render(<SmartExportModal isOpen={true} onClose={vi.fn()} module="leads" />);

    expect(await screen.findByText('Lead Identity')).toBeInTheDocument();
    const generateBtn = screen.getByRole('button', { name: /generate export/i });
    expect(generateBtn).toBeDisabled();

    await user.click(screen.getByRole('button', { name: /excel \(\.xlsx\)/i }));
    expect(generateBtn).not.toBeDisabled();

    await user.click(screen.getByRole('button', { name: /preview configuration/i }));
    await waitFor(() => {
      expect(exportService.previewExport).toHaveBeenCalledTimes(1);
    });
    expect(screen.getByText(/export preview summary/i)).toBeInTheDocument();
    expect(exportService.generateExport).not.toHaveBeenCalled();
  });
});
