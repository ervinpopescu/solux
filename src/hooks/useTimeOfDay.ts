import { useMemo, useSyncExternalStore } from 'react';
import { minutesInZone } from '../util/zoneDate';

export type TimeOfDayReading = {
  minutes: number;
  minuteKey: number;
};

function currentMinuteKey(): number {
  return Math.floor(Date.now() / 60_000);
}

function subscribeToClock(onChange: () => void): () => void {
  const id = setInterval(onChange, 60_000);
  return () => clearInterval(id);
}

function minutesAtKey(zone: string, minuteKey: number): number {
  return minutesInZone(new Date(minuteKey * 60_000), zone);
}

export function useTimeOfDayReading(zone: string): TimeOfDayReading {
  const minuteKey = useSyncExternalStore(subscribeToClock, currentMinuteKey, currentMinuteKey);

  return useMemo(() => ({ minutes: minutesAtKey(zone, minuteKey), minuteKey }), [zone, minuteKey]);
}

/** Returns minutes since midnight (0-1439) in `zone`, refreshing every 60 s. */
export function useTimeOfDay(zone: string): number {
  return useTimeOfDayReading(zone).minutes;
}
