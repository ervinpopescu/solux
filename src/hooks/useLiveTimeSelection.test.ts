import { act, renderHook } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { useLiveTimeSelection } from './useLiveTimeSelection';
import type { TimeOfDayReading } from './useTimeOfDay';

const LIVE_TIME: TimeOfDayReading = { minutes: 600, minuteKey: 1000, now: 1000 * 60_000 };

describe('useLiveTimeSelection', () => {
  it('starts live and allows a manual selection', () => {
    const { result } = renderHook(() => useLiveTimeSelection(LIVE_TIME));

    expect(result.current.minutes).toBe(600);
    expect(result.current.isLive).toBe(true);
    act(() => result.current.select(720));
    expect(result.current.minutes).toBe(720);
    expect(result.current.isLive).toBe(false);
  });

  it('follows the clock while live', () => {
    const { result, rerender } = renderHook(({ t }) => useLiveTimeSelection(t), {
      initialProps: { t: LIVE_TIME },
    });
    rerender({ t: { minutes: 601, minuteKey: 1001, now: 1001 * 60_000 } });
    expect(result.current.minutes).toBe(601);
  });

  it('holds a manual selection when the clock ticks, until goLive', () => {
    const { result, rerender } = renderHook(({ t }) => useLiveTimeSelection(t), {
      initialProps: { t: LIVE_TIME },
    });
    act(() => result.current.select(720));
    rerender({ t: { minutes: 601, minuteKey: 1001, now: 1001 * 60_000 } });
    expect(result.current.minutes).toBe(720);
    expect(result.current.isLive).toBe(false);

    act(() => result.current.goLive());
    expect(result.current.minutes).toBe(601);
    expect(result.current.isLive).toBe(true);
  });

  it('holds a manual selection when the zone changes', () => {
    const { result, rerender } = renderHook(({ t }) => useLiveTimeSelection(t), {
      initialProps: { t: LIVE_TIME },
    });
    act(() => result.current.select(720));
    rerender({ t: { minutes: 300, minuteKey: 1000, now: 1000 * 60_000 } });
    expect(result.current.minutes).toBe(720);
  });
});
