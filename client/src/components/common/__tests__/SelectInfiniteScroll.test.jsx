import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import { describe, it, expect, vi } from 'vitest';
import { Select } from '../Select';

describe('Select 70% Infinite Scroll & Search', () => {
  it('triggers onLoadMore at 70% scroll threshold and fires onSearchChange', () => {
    const onLoadMore = vi.fn();
    const onSearchChange = vi.fn();

    render(
      <Select
        label="Organization"
        name="institution_id"
        options={[
          { value: '1', label: 'RV College' },
          { value: '2', label: 'MS Ramaiah' },
        ]}
        searchable
        searchValue=""
        onSearchChange={onSearchChange}
        searchPlaceholder="Search organization..."
        hasMore
        isLoadingMore={false}
        onLoadMore={onLoadMore}
      />
    );

    fireEvent.click(screen.getByRole('button', { name: /organization/i }));

    const searchInput = screen.getByPlaceholderText('Search organization...');
    fireEvent.change(searchInput, { target: { value: 'RV' } });
    expect(onSearchChange).toHaveBeenCalledWith('RV');

    const listbox = screen.getByRole('listbox');
    Object.defineProperty(listbox, 'scrollHeight', { value: 1000, configurable: true });
    Object.defineProperty(listbox, 'clientHeight', { value: 300, configurable: true });
    Object.defineProperty(listbox, 'scrollTop', { value: 400, configurable: true }); // (400+300)/1000 = 0.70

    fireEvent.scroll(listbox);
    expect(onLoadMore).toHaveBeenCalledTimes(1);
  });
});
