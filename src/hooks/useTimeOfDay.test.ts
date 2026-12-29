import { renderHook, act } from '@testing-library/react';
import { vi, describe, it, expect, afterEach } from 'vitest';
import { useTimeOfDayReading } from './useTimeOfDay';

afterEach(() => vi.useRealTimers());

describe('useTimeOfDayReading', () => {
  it('returns the current minutes in the given zone', () => {
    vi.useFakeTimers();
    // 14:30 UTC = 15:30 in Europe/London (BST, UTC+1)
    vi.setSystemTime(new Date('2024-06-21T14:30:00Z'));
    const { result } = renderHook(() => useTimeOfDayReading('Europe/London'));
    expect(result.current.minutes).toBe(15 * 60 + 30); // 930
  });

  it('increments after 60 seconds', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2024-06-21T14:30:00Z'));
    const { result } = renderHook(() => useTimeOfDayReading('Europe/London'));
    expect(result.current.minutes).toBe(930);
    const initialMinuteKey = result.current.minuteKey;
    act(() => {
      vi.advanceTimersByTime(60_000);
    });
    expect(result.current).toMatchObject({ minutes: 931, minuteKey: initialMinuteKey + 1 });
  });

  it('follows the clock in steps of 10 seconds and is never early', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-06-20T19:26:56Z'));
    const { result } = renderHook(() => useTimeOfDayReading('Europe/London'));
    expect(new Date(result.current.now)).toEqual(new Date('2026-06-20T19:26:50Z'));
    act(() => {
      vi.advanceTimersByTime(4_000);
    });
    expect(new Date(result.current.now)).toEqual(new Date('2026-06-20T19:27:00Z'));
    expect(result.current.minutes).toBe(20 * 60 + 27);
  });

  it('recalculates immediately when zone changes', () => {
    vi.useFakeTimers();
    // 14:30 UTC = 10:30 in America/New_York (EDT, UTC-4)
    vi.setSystemTime(new Date('2024-06-21T14:30:00Z'));
    const { result, rerender } = renderHook(({ zone }) => useTimeOfDayReading(zone), {
      initialProps: { zone: 'UTC' },
    });
    expect(result.current.minutes).toBe(14 * 60 + 30); // 870

    rerender({ zone: 'America/New_York' });
    expect(result.current.minutes).toBe(10 * 60 + 30); // 630
  });
});
