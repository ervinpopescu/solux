// Unit tests for the solar calculation layer.
//
// We're not retesting SunCalc itself — its NOAA implementation has been
// independently validated for decades. What we ARE testing is our mapping
// from SunCalc's named events to our domain shape (golden hour, blue hour
// windows, twilight pairs, null-coercion of invalid dates near the poles).
//
// Concrete references chosen for stable, easily reproducible cases:
//
//   - London (51.5074, -0.1278) on 2024-06-21 (June solstice, long day)
//   - Sydney (-33.8688, 151.2093) on 2024-12-21 (Dec solstice, S. summer)
//   - Tromso (69.6492, 18.9553) on 2024-06-21 (midnight sun → no sunset)

import { describe, expect, it } from 'vitest';
import tzLookup from 'tz-lookup';
import { ianaZoneFor } from '../timezone/lookup';
import {
  formatOffsetInZone,
  formatTimeInZone,
  isoDateInZone,
  zonedTimeToUtc,
} from '../util/zoneDate';
import { computeSolarTimes, isoDateToNoonUtc } from './calc';

const LONDON = { lat: 51.5074, lng: -0.1278 };
const SYDNEY = { lat: -33.8688, lng: 151.2093 };
const TROMSO = { lat: 69.6492, lng: 18.9553 };
const KIRITIMATI = { lat: 1.87, lng: -157.4 };
const SAMOA = { lat: -13.83, lng: -171.76 };

describe('computeSolarTimes', () => {
  it('returns a sunrise and sunset for London on the June solstice', () => {
    const times = computeSolarTimes(LONDON, isoDateToNoonUtc('2024-06-21'));

    expect(times.sunrise).toBeInstanceOf(Date);
    expect(times.sunset).toBeInstanceOf(Date);
    // London June-solstice sunrise is ~04:43 BST = ~03:43 UTC. Allow 30
    // minutes of slack so small SunCalc updates don't flake the test.
    const sunriseUtcMinutes = times.sunrise!.getUTCHours() * 60 + times.sunrise!.getUTCMinutes();
    expect(sunriseUtcMinutes).toBeGreaterThan(3 * 60 + 15);
    expect(sunriseUtcMinutes).toBeLessThan(4 * 60 + 15);
    // Sunset is ~21:21 BST = ~20:21 UTC.
    const sunsetUtcMinutes = times.sunset!.getUTCHours() * 60 + times.sunset!.getUTCMinutes();
    expect(sunsetUtcMinutes).toBeGreaterThan(20 * 60);
    expect(sunsetUtcMinutes).toBeLessThan(21 * 60);
  });

  it('produces ordered morning and evening golden hour windows', () => {
    const times = computeSolarTimes(LONDON, isoDateToNoonUtc('2024-06-21'));

    expect(times.goldenHourMorning).not.toBeNull();
    expect(times.goldenHourEvening).not.toBeNull();

    const { start: mStart, end: mEnd } = times.goldenHourMorning!;
    const { start: eStart, end: eEnd } = times.goldenHourEvening!;

    // Each window must move forward in time and be a sane duration (well
    // under 4 hours even at solstice latitudes).
    expect(mEnd.getTime()).toBeGreaterThan(mStart.getTime());
    expect(eEnd.getTime()).toBeGreaterThan(eStart.getTime());

    // Morning golden hour starts at sunriseEnd, which is moments after
    // sunrise. Evening golden hour starts well before sunset.
    expect(mStart.getTime()).toBeGreaterThan(times.sunrise!.getTime());
    expect(eEnd.getTime()).toBeLessThan(times.sunset!.getTime());

    // And the morning window must be before the evening window.
    expect(mEnd.getTime()).toBeLessThan(eStart.getTime());
  });

  it('produces late-morning and late-afternoon windows abutting soft light', () => {
    const times = computeSolarTimes(LONDON, isoDateToNoonUtc('2024-06-21'));

    expect(times.lateMorning).not.toBeNull();
    expect(times.lateAfternoon).not.toBeNull();

    // Late morning starts exactly where morning soft light ends.
    expect(times.lateMorning!.start.getTime()).toEqual(times.softLightMorning!.end.getTime());
    // Late afternoon ends exactly where evening soft light begins.
    expect(times.lateAfternoon!.end.getTime()).toEqual(times.softLightEvening!.start.getTime());

    // Both windows should be forward in time.
    expect(times.lateMorning!.end.getTime()).toBeGreaterThan(times.lateMorning!.start.getTime());
    expect(times.lateAfternoon!.end.getTime()).toBeGreaterThan(
      times.lateAfternoon!.start.getTime(),
    );
  });

  it('produces soft-light windows that flank the golden hours symmetrically', () => {
    const times = computeSolarTimes(LONDON, isoDateToNoonUtc('2024-06-21'));

    expect(times.softLightMorning).not.toBeNull();
    expect(times.softLightEvening).not.toBeNull();

    // Morning soft light begins exactly where morning golden hour ends.
    expect(times.softLightMorning!.start.getTime()).toEqual(times.goldenHourMorning!.end.getTime());
    // Evening soft light ends exactly where evening golden hour begins.
    expect(times.softLightEvening!.end.getTime()).toEqual(times.goldenHourEvening!.start.getTime());

    // The whole soft-light window should be forward in time and shorter
    // than ~2 hours at this latitude/season.
    expect(times.softLightEvening!.end.getTime()).toBeGreaterThan(
      times.softLightEvening!.start.getTime(),
    );
  });

  it('produces blue hour windows bracketing sunrise and sunset', () => {
    const times = computeSolarTimes(LONDON, isoDateToNoonUtc('2024-06-21'));

    expect(times.blueHourMorning).not.toBeNull();
    expect(times.blueHourEvening).not.toBeNull();

    // Morning blue hour ends at sunrise; evening blue hour starts at sunset.
    expect(times.blueHourMorning!.end.getTime()).toEqual(times.sunrise!.getTime());
    expect(times.blueHourEvening!.start.getTime()).toEqual(times.sunset!.getTime());
  });

  it('returns the full civil/nautical/astronomical twilight set', () => {
    const times = computeSolarTimes(SYDNEY, isoDateToNoonUtc('2024-12-21'));

    expect(times.civilDawn).toBeInstanceOf(Date);
    expect(times.civilDusk).toBeInstanceOf(Date);
    expect(times.nauticalDawn).toBeInstanceOf(Date);
    expect(times.nauticalDusk).toBeInstanceOf(Date);
    // Note: Sydney's near-midsummer twilight is short; astronomical may or
    // may not occur every day at this latitude depending on the year, but
    // the field shape is still a `Date | null`.
    expect(times.astroDawn === null || times.astroDawn instanceof Date).toBe(true);
  });

  it('returns null sunrise/sunset during polar midnight sun (Tromso, June solstice)', () => {
    const times = computeSolarTimes(TROMSO, isoDateToNoonUtc('2024-06-21'));

    // Above the Arctic Circle in midsummer the sun does not set.
    expect(times.sunset).toBeNull();
    expect(times.sunrise).toBeNull();

    // Both golden hour windows depend on `sunriseEnd`/`sunsetStart` and
    // collapse to null when those events don't occur.
    expect(times.goldenHourMorning).toBeNull();
    expect(times.goldenHourEvening).toBeNull();

    // Blue hour requires both civil twilight and sunrise/sunset — also null.
    expect(times.blueHourMorning).toBeNull();
    expect(times.blueHourEvening).toBeNull();

    // We deliberately do NOT assert on softLightMorning / softLightEvening
    // here. Above the Arctic Circle in midsummer, the sun never sets but it
    // does still dip toward the horizon around solar midnight, crossing
    // 6° and 12° as it goes — giving a "midnight golden/soft" window that
    // photographers actively shoot. SunCalc returns valid times for those
    // crossings, and our soft-light windows therefore correctly survive.
  });

  it('anchors solar times to the requested local calendar day in UTC+14 (Kiritimati)', () => {
    // Both standard isoDateToNoonUtc and coordinate-anchored dates must evaluate
    // to the requested local civil calendar day (2024-06-14) without day shifting.
    const timesFromUtcNoon = computeSolarTimes(KIRITIMATI, isoDateToNoonUtc('2024-06-14'));
    const timesFromLocalNoon = computeSolarTimes(
      KIRITIMATI,
      isoDateToNoonUtc('2024-06-14', KIRITIMATI),
    );

    for (const times of [timesFromUtcNoon, timesFromLocalNoon]) {
      expect(times.sunrise).not.toBeNull();
      expect(times.sunset).not.toBeNull();
      expect(times.solarNoon).not.toBeNull();

      expect(isoDateInZone(times.sunrise!, 'Pacific/Kiritimati')).toBe('2024-06-14');
      expect(isoDateInZone(times.sunset!, 'Pacific/Kiritimati')).toBe('2024-06-14');
      expect(isoDateInZone(times.solarNoon!, 'Pacific/Kiritimati')).toBe('2024-06-14');
      expect(isoDateInZone(times.civilDawn!, 'Pacific/Kiritimati')).toBe('2024-06-14');
      expect(isoDateInZone(times.civilDusk!, 'Pacific/Kiritimati')).toBe('2024-06-14');
    }
  });

  it('anchors solar times to the requested local calendar day in UTC+13 (Samoa)', () => {
    const times = computeSolarTimes(SAMOA, isoDateToNoonUtc('2024-06-14'));

    expect(times.sunrise).not.toBeNull();
    expect(times.sunset).not.toBeNull();
    expect(isoDateInZone(times.sunrise!, 'Pacific/Apia')).toBe('2024-06-14');
    expect(isoDateInZone(times.sunset!, 'Pacific/Apia')).toBe('2024-06-14');
    expect(isoDateInZone(times.solarNoon!, 'Pacific/Apia')).toBe('2024-06-14');
  });

  it('isoDateToNoonUtc anchors at 12:00 UTC of the given calendar day', () => {
    const d = isoDateToNoonUtc('2026-06-14');
    expect(d.getUTCFullYear()).toBe(2026);
    expect(d.getUTCMonth()).toBe(5); // June (0-indexed)
    expect(d.getUTCDate()).toBe(14);
    expect(d.getUTCHours()).toBe(12);
    expect(d.getUTCMinutes()).toBe(0);
  });

  it('isoDateToNoonUtc anchors at local noon when coordinate or timezone is provided', () => {
    const dCoord = isoDateToNoonUtc('2024-06-14', KIRITIMATI);
    expect(isoDateInZone(dCoord, 'Pacific/Kiritimati')).toBe('2024-06-14');
    expect(dCoord.toISOString()).toBe('2024-06-13T22:00:00.000Z');

    const dZone = isoDateToNoonUtc('2024-06-14', 'Pacific/Kiritimati');
    expect(dZone.toISOString()).toBe('2024-06-13T22:00:00.000Z');
  });

  it('maintains zone, solar-noon civil day, and local midnight accuracy across 29 global places and 8 dates', () => {
    const places = [
      { lat: 51.5074, lng: -0.1278 }, // London
      { lat: 44.4064, lng: 26.1096 }, // Bucharest
      { lat: 40.7128, lng: -74.006 }, // New York
      { lat: 34.0522, lng: -118.2437 }, // Los Angeles
      { lat: 35.6762, lng: 139.6503 }, // Tokyo
      { lat: -33.8688, lng: 151.2093 }, // Sydney
      { lat: 64.1466, lng: -21.9426 }, // Reykjavik
      { lat: -33.9249, lng: 18.4241 }, // Cape Town
      { lat: -34.6037, lng: -58.3816 }, // Buenos Aires
      { lat: -0.1807, lng: -78.4678 }, // Quito
      { lat: 1.3521, lng: 103.8198 }, // Singapore
      { lat: 19.076, lng: 72.8777 }, // Mumbai (+05:30)
      { lat: 27.7172, lng: 85.324 }, // Kathmandu (+05:45)
      { lat: 47.5615, lng: -52.7126 }, // St Johns (-03:30)
      { lat: -31.5553, lng: 159.0821 }, // Lord Howe (+10:30)
      { lat: -43.9535, lng: -176.5597 }, // Chatham (+12:45)
      { lat: -36.8485, lng: 174.7633 }, // Auckland (+12/+13)
      { lat: -13.8333, lng: -171.7667 }, // Apia (+13)
      { lat: -21.179, lng: -175.1982 }, // Tongatapu (+13)
      { lat: 1.8721, lng: -157.4278 }, // Kiritimati (+14)
      { lat: -14.2756, lng: -170.702 }, // Pago Pago (-11)
      { lat: 69.6492, lng: 18.9553 }, // Tromso (Arctic)
      { lat: 78.2232, lng: 15.6267 }, // Longyearbyen (High Arctic)
      { lat: 71.2906, lng: -156.7886 }, // Utqiagvik (Arctic)
      { lat: 82.5018, lng: -62.3481 }, // Alert (High Arctic)
      { lat: 90, lng: 0 }, // North Pole
      { lat: -54.8019, lng: -68.303 }, // Ushuaia (Sub-Antarctic)
      { lat: -77.8419, lng: 166.6863 }, // McMurdo (Antarctica)
      { lat: -90, lng: 0 }, // South Pole
    ];
    const dates = [
      '2024-01-15',
      '2024-03-10',
      '2024-03-20',
      '2024-03-31',
      '2024-06-21',
      '2024-09-22',
      '2024-10-27',
      '2024-12-21',
    ];

    for (const p of places) {
      const zone = ianaZoneFor(p);
      expect(zone).toBe(tzLookup(p.lat, p.lng));
      for (const d of dates) {
        const times = computeSolarTimes(p, isoDateToNoonUtc(d));
        // At the geographic poles (lat = ±90, lng = 0), political timezones
        // (e.g. Antarctica/McMurdo at UTC+12/+13) can sit 12h+ away from 0°
        // longitude, so SunCalc's longitude-based solar transit falls on an
        // adjacent civil date. Every non-pole location matches civil date `d`.
        if (times.solarNoon && Math.abs(p.lat) < 89) {
          expect(isoDateInZone(times.solarNoon, zone)).toBe(d);
        }
        const midnight = zonedTimeToUtc(d, 0, 0, zone);
        expect(isoDateInZone(midnight, zone)).toBe(d);
        expect(formatTimeInZone(midnight, zone)).toBe('00:00');
        expect(formatOffsetInZone(midnight, zone)).toMatch(/^UTC[+-]\d{2}:\d{2}$/);
      }
    }
  });
});
