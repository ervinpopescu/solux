import { describe, expect, it } from 'vitest';
import type { SolarTimes } from '../types';
import type { Tone } from './dayPhases';
import { phaseSentence, phaseStatus } from './phases';

const t = (hhmm: string) => new Date(`2026-12-26T${hhmm}:00Z`);
const w = (a: string, b: string) => ({ start: t(a), end: t(b) });

const NONE: SolarTimes = {
  sunrise: null,
  sunset: null,
  solarNoon: null,
  lateMorning: null,
  lateAfternoon: null,
  softLightMorning: null,
  softLightEvening: null,
  goldenHourMorning: null,
  goldenHourEvening: null,
  blueHourMorning: null,
  blueHourEvening: null,
  civilDawn: null,
  civilDusk: null,
  nauticalDawn: null,
  nauticalDusk: null,
  astroDawn: null,
  astroDusk: null,
};

const DAY: SolarTimes = {
  ...NONE,
  astroDawn: t('05:00'),
  blueHourMorning: w('06:00', '06:30'),
  sunrise: t('06:30'),
  goldenHourMorning: w('06:30', '07:30'),
  solarNoon: t('12:00'),
  softLightEvening: w('16:00', '17:00'),
  goldenHourEvening: w('17:00', '18:00'),
  sunset: t('18:00'),
  blueHourEvening: w('18:10', '18:40'),
  civilDusk: t('18:40'),
  astroDusk: t('20:00'),
};

describe('phaseStatus', () => {
  it('names the window that contains the time and the next event', () => {
    expect(phaseStatus([DAY], t('17:30'))).toEqual({
      current: 'goldenHourEvening',
      next: { key: 'sunset', startsAt: t('18:00') },
    });
  });

  it('gives a shared boundary to the later window only', () => {
    expect(phaseStatus([DAY], t('17:00')).current).toBe('goldenHourEvening');
  });

  it('reports sunrise before the golden hour that starts with it', () => {
    expect(phaseStatus([DAY], t('06:10'))).toEqual({
      current: 'blueHourMorning',
      next: { key: 'sunrise', startsAt: t('06:30') },
    });
  });

  it('has no current phase between windows', () => {
    expect(phaseStatus([DAY], t('12:30'))).toEqual({
      current: null,
      next: { key: 'softLightEvening', startsAt: t('16:00') },
    });
  });

  it('has no next event after the last one, and ignores twilight instants', () => {
    expect(phaseStatus([DAY], t('18:45'))).toEqual({ current: null, next: null });
  });

  it('skips blocked phases', () => {
    const blocked = { ...DAY, goldenHourEvening: null };
    expect(phaseStatus([blocked], t('17:30'))).toEqual({
      current: null,
      next: { key: 'sunset', startsAt: t('18:00') },
    });
  });

  it('reads the evening window of the day before after midnight', () => {
    const before = { ...NONE, blueHourEvening: { start: t('00:00'), end: t('00:20') } };
    expect(phaseStatus([DAY, before], t('00:10')).current).toBe('blueHourEvening');
  });

  it('is empty when no phase occurs', () => {
    expect(phaseStatus([NONE], t('12:00'))).toEqual({ current: null, next: null });
  });
});

describe('phaseSentence', () => {
  // The common case: one day, no buildings, no neighbor days.
  const say = (at: Date, light: Tone, more: Partial<Parameters<typeof phaseSentence>[0]> = {}) =>
    phaseSentence({ shown: DAY, geometric: DAY, nearby: [], light, at, prefix: 'Now', ...more });

  it('names the current phase and the wait for the next one', () => {
    expect(say(t('16:00'), 'soft')).toBe('Now: Soft light (PM). Next: Golden hour (PM) in 1 h.');
    expect(say(t('14:48'), 'day', { prefix: 'At 14:48' })).toBe(
      'At 14:48: Daylight. Next: Soft light (PM) in 1 h 12 min.',
    );
  });

  it('says night, with the first phase of the next day', () => {
    expect(say(t('05:15'), 'night')).toBe('Now: Night. Next: Blue hour (AM) in 45 min.');
    expect(say(t('21:00'), 'night')).toBe('Now: Night.');
    const dawn = { start: new Date('2026-12-27T06:00:00Z'), end: new Date('2026-12-27T06:30:00Z') };
    expect(say(t('21:00'), 'night', { nearby: [{ ...NONE, blueHourMorning: dawn }] })).toBe(
      'Now: Night. Next: Blue hour (AM) in 9 h.',
    );
  });

  it('says daylight when buildings block the phase', () => {
    const shown = { ...DAY, sunrise: t('10:00'), goldenHourMorning: null };
    expect(say(t('07:00'), 'golden', { shown })).toBe('Now: Daylight. Next: Sunrise in 3 h.');
  });

  it('does not name a phase of another day that buildings can block', () => {
    const shown = { ...DAY, goldenHourMorning: null };
    const nearby = [{ ...NONE, goldenHourEvening: w('00:00', '00:30'), sunrise: t('00:40') }];
    expect(say(t('00:10'), 'golden', { shown, nearby })).toBe(
      'Now: Daylight. Next: Blue hour (AM) in 5 h 50 min.',
    );
  });

  it.each([
    ['day', 'Daylight'],
    ['soft', 'Soft light'],
    ['golden', 'Golden hour'],
    ['blue', 'Blue hour'],
    ['night', 'Night'],
  ] as const)('uses the sun height %s when the day has no phases', (light, label) => {
    expect(say(t('12:00'), light, { shown: NONE, geometric: NONE })).toBe(`Now: ${label}.`);
  });

  it('rounds up, so a next event is never 0 min away', () => {
    expect(say(new Date(t('17:00').getTime() - 20_000), 'soft')).toContain('in 1 min.');
  });
});
