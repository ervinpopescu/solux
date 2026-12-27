import { useMemo, useSyncExternalStore } from 'react';
import { minutesInZone } from '../util/zoneDate';

export type TimeOfDayReading = {
  minutes: number;
  minuteKey: number;
  /** The clock, rounded down to 10 s. It is never early. */
  now: number;
};

const NOW_STEP_MS = 10_000;

function currentStep(): number {
  return Math.floor(Date.now() / NOW_STEP_MS) * NOW_STEP_MS;
}

// Looks each second, so a step shows at once. Only a new step renders again.
function subscribeToClock(onChange: () => void): () => void {
  const id = setInterval(onChange, 1000);
  return () => clearInterval(id);
}

export function useTimeOfDayReading(zone: string): TimeOfDayReading {
  const now = useSyncExternalStore(subscribeToClock, currentStep, currentStep);
  const minuteKey = Math.floor(now / 60_000);
  const minutes = useMemo(
    () => minutesInZone(new Date(minuteKey * 60_000), zone),
    [zone, minuteKey],
  );

  return { minutes, minuteKey, now };
}

/** Returns minutes since midnight (0-1439) in `zone`. */
export function useTimeOfDay(zone: string): number {
  return useTimeOfDayReading(zone).minutes;
}
