import type { SolarTimes, TimeWindow } from '../types';
import type { Tone } from './dayPhases';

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
 * Where `at` is in the light of `days`. A window includes its start and not its
 * end, so two windows that touch never both contain a time.
 */
export function phaseStatus(days: Partial<SolarTimes>[], at: Date): PhaseStatus {
  let current: PhaseKey | null = null;
  let next: PhaseStatus['next'] = null;

  for (const times of days) {
    for (const key of EVENTS) {
      const event = times[key];
      if (!event) continue;
      const startsAt = isWindow(event) ? event.start : event;
      if (isWindow(event) && at >= event.start && at < event.end) current ??= key;
      if (startsAt > at && (!next || startsAt < next.startsAt)) next = { key, startsAt };
    }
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

export const LIGHT_LABELS: Record<Tone, string> = {
  night: 'Night',
  blue: 'Blue hour',
  golden: 'Golden hour',
  soft: 'Soft light',
  day: 'Daylight',
};

/**
 * One line about the light at `at`. `shown` can be the building-adjusted times
 * of the day and `geometric` never is. `nearby` has the geometric times of the
 * days before and after, because light can last past midnight. `light` comes from
 * the sun height and gives the name when no phase contains `at`.
 */
export function phaseSentence({
  shown,
  geometric,
  nearby,
  light,
  at,
  prefix,
}: {
  shown: SolarTimes;
  geometric: SolarTimes;
  nearby: SolarTimes[];
  light: Tone;
  at: Date;
  prefix: string;
}): string {
  // Only the phases of the shown day are adjusted. Buildings cannot block the
  // blue hour, so that one is true for the other days too.
  const others =
    shown === geometric
      ? nearby
      : nearby.map(({ blueHourMorning, blueHourEvening }) => ({
          blueHourMorning,
          blueHourEvening,
        }));
  const { current, next } = phaseStatus([shown, ...others], at);
  const isBlocked = !current && phaseStatus([geometric, ...nearby], at).current !== null;

  const name = current ? PHASE_LABELS[current] : LIGHT_LABELS[isBlocked ? 'day' : light];
  if (!next) return `${prefix}: ${name}.`;
  const wait = waitText(next.startsAt.getTime() - at.getTime());
  return `${prefix}: ${name}. Next: ${PHASE_LABELS[next.key]} in ${wait}.`;
}
