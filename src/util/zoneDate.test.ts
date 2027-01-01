import { describe, expect, it } from 'vitest';
import {
  addDays,
  browserZone,
  isIsoDate,
  shownMinute,
  formatOffsetInZone,
  formatTimeInZone,
  isoDateInZone,
  minutesInZone,
  zonedTimeToUtc,
  instantAtMinute,
} from './zoneDate';

// Fixed reference instant: 2024-06-21 12:00:00 UTC
// In Europe/London  (BST, UTC+01) → 13:00  local, date 2024-06-21
// In America/New_York (EDT, UTC-04) → 08:00 local, date 2024-06-21
// In Asia/Tokyo   (JST, UTC+09) → 21:00 local, date 2024-06-21
// In Pacific/Auckland (NZST, UTC+12) → 00:00 next day 2024-06-22
const UTC_NOON = new Date('2024-06-21T12:00:00Z');

describe('isoDateInZone', () => {
  it('returns yyyy-MM-dd for Europe/London (BST, same calendar day)', () => {
    expect(isoDateInZone(UTC_NOON, 'Europe/London')).toBe('2024-06-21');
  });

  it('returns yyyy-MM-dd for America/New_York (EDT, same calendar day)', () => {
    expect(isoDateInZone(UTC_NOON, 'America/New_York')).toBe('2024-06-21');
  });

  it('rolls to the NEXT calendar day for UTC+12 (Pacific/Auckland)', () => {
    // 2024-06-21 12:00 UTC = 2024-06-22 00:00 NZST
    expect(isoDateInZone(UTC_NOON, 'Pacific/Auckland')).toBe('2024-06-22');
  });

  it('produces a valid ISO date string pattern', () => {
    const result = isoDateInZone(UTC_NOON, 'UTC');
    expect(result).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });
});

describe('formatTimeInZone', () => {
  it('formats 12:00 UTC as 13:00 in Europe/London (BST)', () => {
    expect(formatTimeInZone(UTC_NOON, 'Europe/London')).toBe('13:00');
  });

  it('formats 12:00 UTC as 08:00 in America/New_York (EDT)', () => {
    expect(formatTimeInZone(UTC_NOON, 'America/New_York')).toBe('08:00');
  });

  it('formats 12:00 UTC as 21:00 in Asia/Tokyo (JST)', () => {
    expect(formatTimeInZone(UTC_NOON, 'Asia/Tokyo')).toBe('21:00');
  });

  it('formats 12:00 UTC as 12:00 in UTC', () => {
    expect(formatTimeInZone(UTC_NOON, 'UTC')).toBe('12:00');
  });

  it('returns HH:MM format (zero-padded)', () => {
    // 2024-06-21 01:05:00 UTC
    const earlyMorning = new Date('2024-06-21T01:05:00Z');
    expect(formatTimeInZone(earlyMorning, 'UTC')).toBe('01:05');
  });
});

describe('formatOffsetInZone', () => {
  it('returns UTC+01:00 for Europe/London in summer (BST)', () => {
    expect(formatOffsetInZone(UTC_NOON, 'Europe/London')).toBe('UTC+01:00');
  });

  it('returns UTC-04:00 for America/New_York in summer (EDT)', () => {
    expect(formatOffsetInZone(UTC_NOON, 'America/New_York')).toBe('UTC-04:00');
  });

  it('returns UTC+09:00 for Asia/Tokyo (no DST)', () => {
    expect(formatOffsetInZone(UTC_NOON, 'Asia/Tokyo')).toBe('UTC+09:00');
  });

  it('returns UTC+00:00 for UTC', () => {
    expect(formatOffsetInZone(UTC_NOON, 'UTC')).toBe('UTC+00:00');
  });

  it('correctly switches offset at a DST boundary', () => {
    // Europe/London: 2024-03-31 01:00:00 UTC is the moment clocks go forward.
    // Just before: UTC+00:00 (GMT). Just after: UTC+01:00 (BST).
    const beforeDst = new Date('2024-03-31T00:59:00Z');
    const afterDst = new Date('2024-03-31T01:01:00Z');
    expect(formatOffsetInZone(beforeDst, 'Europe/London')).toBe('UTC+00:00');
    expect(formatOffsetInZone(afterDst, 'Europe/London')).toBe('UTC+01:00');
  });
});

describe('browserZone', () => {
  it('returns a non-empty IANA timezone string', () => {
    const zone = browserZone();
    expect(typeof zone).toBe('string');
    expect(zone.length).toBeGreaterThan(0);
  });

  it('contains a slash (canonical IANA form) or is "UTC"', () => {
    const zone = browserZone();
    // All canonical IANA zones (except UTC) contain a slash.
    expect(zone === 'UTC' || zone.includes('/')).toBe(true);
  });
});

describe('zonedTimeToUtc and minutesInZone', () => {
  it('resolves local midnight accurately for UTC+14 (Pacific/Kiritimati)', () => {
    const midnight = zonedTimeToUtc('2024-06-21', 0, 0, 'Pacific/Kiritimati');
    expect(isoDateInZone(midnight, 'Pacific/Kiritimati')).toBe('2024-06-21');
    expect(formatTimeInZone(midnight, 'Pacific/Kiritimati')).toBe('00:00');
    expect(minutesInZone(midnight, 'Pacific/Kiritimati')).toBe(0);
  });

  it('handles 45-minute and 30-minute offsets', () => {
    const ktmNoon = zonedTimeToUtc('2024-06-21', 12, 0, 'Asia/Kathmandu');
    expect(formatTimeInZone(ktmNoon, 'Asia/Kathmandu')).toBe('12:00');
    expect(formatOffsetInZone(ktmNoon, 'Asia/Kathmandu')).toBe('UTC+05:45');
    expect(minutesInZone(ktmNoon, 'Asia/Kathmandu')).toBe(720);
  });

  it('handles DST transitions cleanly', () => {
    const springNoon = zonedTimeToUtc('2024-03-31', 12, 0, 'Europe/London');
    expect(formatTimeInZone(springNoon, 'Europe/London')).toBe('12:00');
    expect(formatOffsetInZone(springNoon, 'Europe/London')).toBe('UTC+01:00');
    const autumnNoon = zonedTimeToUtc('2024-10-27', 12, 0, 'Europe/London');
    expect(formatTimeInZone(autumnNoon, 'Europe/London')).toBe('12:00');
    expect(formatOffsetInZone(autumnNoon, 'Europe/London')).toBe('UTC+00:00');
  });
});

describe('zonedTimeToUtc at a DST change on midnight', () => {
  it('returns the first instant of the day when midnight is skipped or repeated', () => {
    // Cairo skips 00:00, the Azores repeat it.
    expect(zonedTimeToUtc('2025-04-25', 0, 0, 'Africa/Cairo').toISOString()).toBe(
      '2025-04-24T22:00:00.000Z',
    );
    expect(zonedTimeToUtc('2025-10-26', 0, 0, 'Atlantic/Azores').toISOString()).toBe(
      '2025-10-26T00:00:00.000Z',
    );
    // West of UTC too: Santiago skips 00:00.
    expect(zonedTimeToUtc('2024-09-08', 0, 0, 'America/Santiago').toISOString()).toBe(
      '2024-09-08T04:00:00.000Z',
    );
  });
});

describe('instantAtMinute', () => {
  it('keeps the clock time on a day when the clock changes', () => {
    // 25 October 2026: Bucharest goes from UTC+3 to UTC+2 at 04:00.
    expect(instantAtMinute('2026-10-25', 720, 'Europe/Bucharest').toISOString()).toBe(
      '2026-10-25T10:00:00.000Z',
    );
    expect(instantAtMinute('2026-10-25', 60, 'Europe/Bucharest').toISOString()).toBe(
      '2026-10-24T22:00:00.000Z',
    );
  });
});

describe('shownMinute', () => {
  const [DAY, LONDON] = ['2026-03-29', 'Europe/London']; // 01:00 goes to 02:00

  it.each([
    [59, 59],
    [60, 59],
    [89, 59],
    [90, 120],
    [119, 120],
    [120, 120],
  ])('moves minute %i to %i, the nearest one that the clocks show', (minute, shown) => {
    expect(shownMinute(DAY, minute, LONDON)).toBe(shown);
  });

  it('jumps over the skipped hour in the direction of a step', () => {
    expect(shownMinute(DAY, 119, LONDON, -1)).toBe(59);
    expect(shownMinute(DAY, 60, LONDON, 1)).toBe(120);
  });

  it('changes nothing on other days, or when an hour occurs two times', () => {
    expect(shownMinute('2026-03-28', 90, LONDON)).toBe(90);
    expect(shownMinute('2026-10-25', 90, LONDON)).toBe(90);
  });

  it('works when the skipped hour starts the day', () => {
    expect(shownMinute('2025-04-25', 10, 'Africa/Cairo')).toBe(60);
  });
});

describe('addDays and isIsoDate', () => {
  it('counts calendar days', () => {
    expect(addDays('2026-03-28', 1)).toBe('2026-03-29');
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDays('2026-03-01', -1)).toBe('2026-02-28');
  });

  it.each([
    ['2028-02-29', true],
    ['2099-02-31', false],
    ['2026-13-01', false],
    ['2026-1-1', false],
    ['soon', false],
    ['', false],
  ])('%s -> %s', (text, valid) => expect(isIsoDate(text)).toBe(valid));
});
