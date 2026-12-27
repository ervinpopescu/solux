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

function heightAt(pin: LatLng, when: Date): number {
  return apparentToGeometricAltitude(SunCalc.getPosition(when, pin.lat, pin.lng).altitude);
}

// The same sun heights as the phase list in `calc.ts`.
function toneOf(altitudeDeg: number): Tone {
  if (altitudeDeg < -6) return 'night';
  if (altitudeDeg < -0.833) return 'blue';
  if (altitudeDeg < 6) return 'golden';
  if (altitudeDeg < 12) return 'soft';
  return 'day';
}

export function toneAt(pin: LatLng, when: Date): Tone {
  return toneOf(heightAt(pin, when));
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

  const height = (minute: number): number => {
    const minuteStart = clockChanges
      ? instantAtMinute(date, minute, zone).getTime()
      : start + minute * 60_000;
    return heightAt(pin, new Date(minuteStart + MINUTE_END_MS));
  };

  const bands: DayBand[] = [{ fromMin: 0, toMin: DAY_MIN, tone: toneOf(height(0)) }];
  const enter = (minute: number, next: Tone) => {
    const last = bands[bands.length - 1];
    if (last.tone === next) return;
    last.toMin = minute;
    bands.push({ fromMin: minute, toMin: DAY_MIN, tone: next });
  };

  const ends: number[] = [];
  for (let m = 0; m < DAY_MIN; m += STEP_MIN) ends.push(m);
  ends.push(DAY_MIN - 1);
  const heights = ends.map(height);
  // The sun turns near this step, or the day ends. A phase can start and end
  // between two steps there, so equal light at both ends proves nothing.
  const turns = (i: number) => !((heights[i] - heights[i - 1]) * (heights[i + 1] - heights[i]) > 0);

  for (let i = 1; i < ends.length; i++) {
    const next = toneOf(heights[i]);
    if (next === bands[bands.length - 1].tone && !turns(i - 1) && !turns(i)) continue;
    for (let k = ends[i - 1] + 1; k <= ends[i]; k++) enter(k, toneOf(height(k)));
  }
  return bands;
}

/** Moves a minute to the nearest phase edge that is at most `withinMin` away. */
export function snapMinute(minute: number, bands: DayBand[], withinMin = 3): number {
  let best = minute;
  let bestDist = withinMin + 1;
  for (const { fromMin } of bands) {
    if (fromMin <= 0) continue;
    const dist = Math.abs(fromMin - minute);
    if (dist < bestDist) {
      best = fromMin;
      bestDist = dist;
    }
  }
  return best;
}
