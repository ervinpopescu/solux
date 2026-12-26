import { useMemo } from 'react';
import { computeSolarTimes, isoDateToNoonUtc } from '../solar/calc';
import type { LatLng, SolarTimes } from '../types';
import { isIsoDate } from '../util/zoneDate';

/**
 * Memoized solar calculation hook.
 *
 * Returns `null` while no pin or date is selected, or if the date string is
 * invalid. Recomputes only when coordinates or date change — the calc itself
 * is cheap, but memoizing keeps referential stability for downstream `React.memo` consumers.
 */
export function useSolarData(pin: LatLng | null, isoDate: string): SolarTimes | null {
  return useMemo(() => {
    if (!pin || !isIsoDate(isoDate)) return null;
    return computeSolarTimes(pin, isoDateToNoonUtc(isoDate));
  }, [pin, isoDate]);
}
