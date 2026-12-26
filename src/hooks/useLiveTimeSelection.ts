import { useCallback, useState } from 'react';
import type { TimeOfDayReading } from './useTimeOfDay';

export type TimeSelection = {
  /** Shown time of day in minutes since midnight at the pin. */
  minutes: number;
  /** True while the shown time follows the clock. */
  isLive: boolean;
  select: (minutes: number) => void;
  goLive: () => void;
};

/**
 * Follows the clock until the user selects a time, then holds that time until
 * `goLive`. A held time is a wall-clock time, so a zone change does not move it.
 */
export function useLiveTimeSelection(liveTime: TimeOfDayReading): TimeSelection {
  const [selected, setSelected] = useState<number | null>(null);

  const select = useCallback((minutes: number) => setSelected(minutes), []);
  const goLive = useCallback(() => setSelected(null), []);

  return { minutes: selected ?? liveTime.minutes, isLive: selected === null, select, goLive };
}
