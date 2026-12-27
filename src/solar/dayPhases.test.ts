import { describe, expect, it } from 'vitest';
import { instantAtMinute, minutesInZone } from '../util/zoneDate';
import { computeSolarTimes } from './calc';
import { dayBands, MINUTE_END_MS, snapMinute, toneAt, type DayBand } from './dayPhases';

const BUCHAREST = { lat: 44.43, lng: 26.1 };
const RO = 'Europe/Bucharest';

function expectFullDay(bands: DayBand[]) {
  expect(bands[0].fromMin).toBe(0);
  expect(bands.at(-1)!.toMin).toBe(1440);
  for (let i = 1; i < bands.length; i++) {
    expect(bands[i].fromMin).toBe(bands[i - 1].toMin);
    expect(bands[i].tone).not.toBe(bands[i - 1].tone);
  }
}

describe('dayBands', () => {
  it('covers a mid-latitude day in order', () => {
    const bands = dayBands(BUCHAREST, '2026-12-26', RO);
    expectFullDay(bands);
    expect(bands.map((b) => b.tone)).toEqual([
      'night',
      'blue',
      'golden',
      'soft',
      'day',
      'soft',
      'golden',
      'blue',
      'night',
    ]);
  });

  it.each(['2026-12-26', '2026-06-21', '2026-10-25'])(
    'agrees with the listed times on %s',
    (date) => {
      const bands = dayBands(BUCHAREST, date, RO);
      const times = computeSolarTimes(BUCHAREST, instantAtMinute(date, 720, RO));
      const min = (d: Date) => minutesInZone(d, RO);
      const golden = bands.filter((b) => b.tone === 'golden');
      expect(Math.abs(golden[0].fromMin - min(times.sunrise!))).toBeLessThanOrEqual(1);
      expect(Math.abs(golden[0].toMin - min(times.goldenHourMorning!.end))).toBeLessThanOrEqual(1);
      expect(Math.abs(golden[1].fromMin - min(times.goldenHourEvening!.start))).toBeLessThanOrEqual(
        1,
      );
      expect(Math.abs(golden[1].toMin - min(times.sunset!))).toBeLessThanOrEqual(1);
    },
  );

  it('handles polar night, midnight sun and a sun that stays low', () => {
    const tromso = { lat: 69.65, lng: 18.96 };
    const winter = dayBands(tromso, '2026-12-21', 'Europe/Oslo');
    expectFullDay(winter);
    expect(winter.map((b) => b.tone)).toEqual(['night', 'blue', 'night']);

    const summer = dayBands(tromso, '2026-06-21', 'Europe/Oslo');
    expectFullDay(summer);
    expect(new Set(summer.map((b) => b.tone))).not.toContain('night');

    // The sun peaks below 6 degrees: the whole short day is golden.
    const low = dayBands({ lat: 63.43, lng: 10.4 }, '2026-12-21', 'Europe/Oslo');
    expect(low.map((b) => b.tone)).toEqual(['night', 'blue', 'golden', 'blue', 'night']);
  });

  it.each([
    ['golden light for a few minutes at noon', 67.39486, 0, '2026-12-21'],
    ['soft light for a few minutes at noon', 60.561, 0, '2026-12-21'],
    ['blue light for a few minutes at midnight', 65.73, 20, '2026-06-21'],
  ])('has the light of every minute on a day with %s', (_, lat, lng, date) => {
    const pin = { lat, lng };
    const bands = dayBands(pin, date, 'UTC');
    expectFullDay(bands);
    const start = Date.parse(`${date}T00:00:00Z`);
    for (const { fromMin, toMin, tone } of bands) {
      for (let m = fromMin; m < toMin; m++) {
        const real = toneAt(pin, new Date(start + m * 60_000 + MINUTE_END_MS));
        expect([m, tone]).toEqual([m, real]);
      }
    }
  });
});

describe('snapMinute', () => {
  const bands: DayBand[] = [
    { fromMin: 0, toMin: 400, tone: 'night' },
    { fromMin: 400, toMin: 1440, tone: 'day' },
  ];
  it('snaps to an edge that is 3 minutes away, not 4', () => {
    expect(snapMinute(397, bands)).toBe(400);
    expect(snapMinute(403, bands)).toBe(400);
    expect(snapMinute(396, bands)).toBe(396);
  });
  it('does not snap to the ends of the day', () => {
    expect(snapMinute(2, bands)).toBe(2);
    expect(snapMinute(1438, bands)).toBe(1438);
  });
  it('chooses the nearest edge so an exact match wins', () => {
    const close: DayBand[] = [
      { fromMin: 0, toMin: 41, tone: 'golden' },
      { fromMin: 41, toMin: 42, tone: 'blue' },
      { fromMin: 42, toMin: 1440, tone: 'golden' },
    ];
    expect(snapMinute(41, close)).toBe(41);
    expect(snapMinute(42, close)).toBe(42);
    expect(snapMinute(43, close)).toBe(42);
    expect(snapMinute(40, close)).toBe(41);

    // Real midsummer night near the Arctic circle: 00:41 is blue, 00:42 is golden.
    const polar = dayBands({ lat: 65.73, lng: 20 }, '2026-06-22', 'Europe/Stockholm');
    expect(snapMinute(42, polar)).toBe(42);
  });
});
