import * as SunCalc from 'suncalc';
import type { LatLng } from '../types';
import { instantAtMinute } from '../util/zoneDate';
import { apparentToGeometricAltitude } from './altitude';

export type Tone = 'night' | 'blue' | 'golden' | 'soft' | 'day';

/** Minutes of the local day, `fromMin` included and `toMin` not included. */
export type DayBand = { fromMin: number; toMin: number; tone: Tone };

/**
 * A selected minute means its last instant, in all views. The phase list shows
 * whole minutes, so a phase that is listed at 16:41 has started at 16:41.
 */
export const MINUTE_END_MS = 59_999;

const DAY_MIN = 1440;
const STEP_MIN = 10;

// The same sun heights as the phase list in `calc.ts`.
export function toneAt(pin: LatLng, when: Date): Tone {
  const { altitude } = SunCalc.getPosition(when, pin.lat, pin.lng);
  const altitudeDeg = apparentToGeometricAltitude(altitude);
  if (altitudeDeg < -6) return 'night';
  if (altitudeDeg < -0.833) return 'blue';
  if (altitudeDeg < 6) return 'golden';
  if (altitudeDeg < 12) return 'soft';
  return 'day';
}

/**
 * The light of one local day, without buildings, as bands that cover all of it.
 *
 * Reads the height of the sun and not the phase list: near the poles, phases
 * are missing from the list while the sun still gives that light.
 */
export function dayBands(pin: LatLng, date: string, zone: string): DayBand[] {
  const start = instantAtMinute(date, 0, zone).getTime();
  const linear = instantAtMinute(date, DAY_MIN - 1, zone).getTime() - start;
  const clockChanges = linear !== (DAY_MIN - 1) * 60_000;

  const tone = (minute: number): Tone => {
    const minuteStart = clockChanges
      ? instantAtMinute(date, minute, zone).getTime()
      : start + minute * 60_000;
    return toneAt(pin, new Date(minuteStart + MINUTE_END_MS));
  };

  const bands: DayBand[] = [{ fromMin: 0, toMin: DAY_MIN, tone: tone(0) }];
  const enter = (minute: number, next: Tone) => {
    const last = bands[bands.length - 1];
    if (last.tone === next) return;
    last.toMin = minute;
    bands.push({ fromMin: minute, toMin: DAY_MIN, tone: next });
  };

  for (let m = STEP_MIN; m <= DAY_MIN; m += STEP_MIN) {
    const end = Math.min(m, DAY_MIN - 1);
    if (tone(end) === bands[bands.length - 1].tone) continue;
    for (let k = m - STEP_MIN + 1; k <= end; k++) enter(k, tone(k));
  }
  return bands;
}

/** Moves a minute to a phase edge that is at most `withinMin` away. */
export function snapMinute(minute: number, bands: DayBand[], withinMin = 3): number {
  for (const { fromMin } of bands) {
    if (fromMin > 0 && Math.abs(fromMin - minute) <= withinMin) return fromMin;
  }
  return minute;
}
