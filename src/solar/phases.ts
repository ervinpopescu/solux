import type { SolarTimes, TimeWindow } from '../types';

export type PhaseKey = Exclude<keyof SolarTimes, 'solarNoon'>;

export type PhaseStatus = {
  /** The light window that contains the time. */
  current: PhaseKey | null;
  /** The nearest later window start, sunrise or sunset. */
  next: { key: PhaseKey; startsAt: Date } | null;
};

export const PHASE_LABELS: Record<keyof SolarTimes, string> = {
  astroDawn: 'Astronomical dawn',
  nauticalDawn: 'Nautical dawn',
  civilDawn: 'Civil dawn',
  blueHourMorning: 'Blue hour (AM)',
  sunrise: 'Sunrise',
  goldenHourMorning: 'Golden hour (AM)',
  softLightMorning: 'Soft light (AM)',
  lateMorning: 'Late morning',
  solarNoon: 'Solar noon',
  lateAfternoon: 'Late afternoon',
  softLightEvening: 'Soft light (PM)',
  goldenHourEvening: 'Golden hour (PM)',
  sunset: 'Sunset',
  blueHourEvening: 'Blue hour (PM)',
  civilDusk: 'Civil dusk',
  nauticalDusk: 'Nautical dusk',
  astroDusk: 'Astronomical dusk',
};

// In day order. Sunrise is before the golden hour that starts with it, so it
// wins when both start at the same instant.
const EVENTS = [
  'blueHourMorning',
  'sunrise',
  'goldenHourMorning',
  'softLightMorning',
  'lateMorning',
  'lateAfternoon',
  'softLightEvening',
  'goldenHourEvening',
  'sunset',
  'blueHourEvening',
] as const satisfies readonly PhaseKey[];

function isWindow(event: Date | TimeWindow): event is TimeWindow {
  return !(event instanceof Date);
}

/**
 * Where `at` is in the day. A window includes its start and not its end, so
 * two windows that touch never both contain a time.
 */
export function phaseStatus(times: SolarTimes, at: Date): PhaseStatus {
  let current: PhaseKey | null = null;
  let next: PhaseStatus['next'] = null;

  for (const key of EVENTS) {
    const event = times[key];
    if (!event) continue;
    const startsAt = isWindow(event) ? event.start : event;
    if (isWindow(event) && at >= event.start && at < event.end) current ??= key;
    if (startsAt > at && (!next || startsAt < next.startsAt)) next = { key, startsAt };
  }
  return { current, next };
}

function waitText(ms: number): string {
  const total = Math.ceil(ms / 60_000);
  const h = Math.floor(total / 60);
  const min = total % 60;
  if (h === 0) return `${min} min`;
  return min === 0 ? `${h} h` : `${h} h ${min} min`;
}

/**
 * One line about the light at `at`. `shown` can be the building-adjusted times;
 * `geometric` decides day or night between the phase windows. Empty when there
 * is nothing true to say, for example in polar night.
 */
export function phaseSentence(
  shown: SolarTimes,
  geometric: SolarTimes,
  at: Date,
  prefix: string,
): string {
  const { current, next } = phaseStatus(shown, at);
  const { sunrise, sunset } = geometric;
  let light: string | null = null;
  if (current) light = PHASE_LABELS[current];
  else if (sunrise && sunset) light = at >= sunrise && at < sunset ? 'Daylight' : 'Night';

  const parts: string[] = [];
  if (light) parts.push(`${prefix}: ${light}.`);
  if (next) {
    const wait = waitText(next.startsAt.getTime() - at.getTime());
    parts.push(`Next: ${PHASE_LABELS[next.key]} in ${wait}.`);
  }
  return parts.join(' ');
}
