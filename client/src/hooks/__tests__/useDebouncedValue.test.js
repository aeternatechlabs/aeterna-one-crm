import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { useDebouncedValue } from '../useDebouncedValue';

describe('useDebouncedValue', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('delays value updates until typing pauses for the specified delay', () => {
    const { result, rerender } = renderHook(
      ({ value, delay }) => useDebouncedValue(value, delay),
      { initialProps: { value: '', delay: 350 } }
    );

    expect(result.current).toBe('');

    rerender({ value: 'v', delay: 350 });
    act(() => { vi.advanceTimersByTime(100); });
    expect(result.current).toBe('');

    rerender({ value: 'vev', delay: 350 });
    act(() => { vi.advanceTimersByTime(200); });
    expect(result.current).toBe('');

    act(() => { vi.advanceTimersByTime(150); });
    expect(result.current).toBe('vev');
  });
});
