import React from 'react';
import { render, screen } from '@testing-library/react';
import { describe, it, expect, vi } from 'vitest';
import { MemoryRouter } from 'react-router-dom';
import { Sidebar } from '../Sidebar';
import * as AuthContext from '../../../context/AuthContext';
import { ROLES } from '../../../config/constants';

describe('Sidebar Component Navigation Suite', () => {
  it('renders "Trash Management" for Super Admin user', () => {
    vi.spyOn(AuthContext, 'useAuth').mockReturnValue({
      user: { role: ROLES.SUPER_ADMIN, name: 'Admin User' },
    });

    render(
      <MemoryRouter>
        <Sidebar isOpen={true} />
      </MemoryRouter>
    );

    expect(screen.getByText('Trash Management')).toBeInTheDocument();
    expect(screen.queryByText('Archived Staff Vault')).not.toBeInTheDocument();
    expect(screen.getByText('Employee Management')).toBeInTheDocument();
    expect(screen.getByText('Lead Management')).toBeInTheDocument();
  });

  it('strictly conceals "Employee Management" from Counsellor role while showing "Trash Management"', () => {
    vi.spyOn(AuthContext, 'useAuth').mockReturnValue({
      user: { role: ROLES.COUNSELLOR, name: 'Counsellor User' },
    });

    render(
      <MemoryRouter>
        <Sidebar isOpen={true} />
      </MemoryRouter>
    );

    expect(screen.getByText('Trash Management')).toBeInTheDocument();
    expect(screen.queryByText('Employee Management')).not.toBeInTheDocument();
    expect(screen.getByText('Lead Management')).toBeInTheDocument();
  });

  it('only highlights "Trash Management" when on /trash, not "Employee Management"', () => {
    vi.spyOn(AuthContext, 'useAuth').mockReturnValue({
      user: { role: ROLES.SUPER_ADMIN, name: 'Admin User' },
    });

    render(
      <MemoryRouter initialEntries={['/trash']}>
        <Sidebar isOpen={true} />
      </MemoryRouter>
    );

    const trashLink = screen.getByText('Trash Management').closest('a');
    const employeeLink = screen.getByText('Employee Management').closest('a');

    expect(trashLink).toHaveClass('nav-link-active');
    expect(employeeLink).not.toHaveClass('nav-link-active');
  });

  it('only highlights "Employee Management" when on /employees, not "Trash Management"', () => {
    vi.spyOn(AuthContext, 'useAuth').mockReturnValue({
      user: { role: ROLES.SUPER_ADMIN, name: 'Admin User' },
    });

    render(
      <MemoryRouter initialEntries={['/employees']}>
        <Sidebar isOpen={true} />
      </MemoryRouter>
    );

    const employeeLink = screen.getByText('Employee Management').closest('a');
    const trashLink = screen.getByText('Trash Management').closest('a');

    expect(employeeLink).toHaveClass('nav-link-active');
    expect(trashLink).not.toHaveClass('nav-link-active');
  });
});
