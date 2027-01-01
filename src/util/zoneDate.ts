// Zone-aware date helpers built directly on Intl.DateTimeFormat.
//
// Caching formatters per zone avoids repeated ICU locale/zone setup on every
// render and keeps date-fns / date-fns-tz out of the critical bundle.

const partsFormatters = new Map<string, Intl.DateTimeFormat>();

function getPartsFormatter(zone: string): Intl.DateTimeFormat {
  let fmt = partsFormatters.get(zone);
  if (!fmt) {
    fmt = new Intl.DateTimeFormat('en-CA', {
      timeZone: zone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hourCycle: 'h23',
    });
    partsFormatters.set(zone, fmt);
  }
  return fmt;
}

type ZonedParts = {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
};

function getZonedParts(when: Date, zone: string): ZonedParts {
  const parts = getPartsFormatter(zone).formatToParts(when);
  let year = 0;
  let month = 0;
  let day = 0;
  let hour = 0;
  let minute = 0;
  let second = 0;
  for (const p of parts) {
    if (p.type === 'year') year = Number(p.value);
    else if (p.type === 'month') month = Number(p.value);
    else if (p.type === 'day') day = Number(p.value);
    else if (p.type === 'hour') hour = Number(p.value) % 24;
    else if (p.type === 'minute') minute = Number(p.value);
    else if (p.type === 'second') second = Number(p.value);
  }
  return { year, month, day, hour, minute, second };
}

function pad2(n: number): string {
  return n < 10 ? `0${n}` : String(n);
}

/**
 * Format an absolute instant as `yyyy-MM-dd` in a specific IANA zone.
 */
export function isoDateInZone(when: Date, zone: string): string {
  const p = getZonedParts(when, zone);
  return `${String(p.year).padStart(4, '0')}-${pad2(p.month)}-${pad2(p.day)}`;
}

/** Hours:minutes in a zone, e.g. "05:42". */
export function formatTimeInZone(when: Date, zone: string): string {
  const p = getZonedParts(when, zone);
  return `${pad2(p.hour)}:${pad2(p.minute)}`;
}

/** Minutes since midnight (0-1439) in `zone`. */
export function minutesInZone(when: Date, zone: string): number {
  const p = getZonedParts(when, zone);
  return p.hour * 60 + p.minute;
}

/** UTC offset in milliseconds at `when` in `zone` (east of UTC is positive). */
export function offsetMsInZone(when: Date, zone: string): number {
  const p = getZonedParts(when, zone);
  const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
  const truncatedUtc = Math.floor(when.getTime() / 1000) * 1000;
  return asUtc - truncatedUtc;
}

/**
 * Compute the UTC offset label (e.g. "UTC+09:00") for a given instant in a
 * zone. We don't try to display two offsets across a DST boundary — a single
 * "today" view is always within one offset, so the simple form is honest.
 */
export function formatOffsetInZone(when: Date, zone: string): string {
  const totalMin = Math.round(offsetMsInZone(when, zone) / 60_000);
  const sign = totalMin >= 0 ? '+' : '-';
  const abs = Math.abs(totalMin);
  const hh = Math.floor(abs / 60);
  const mm = abs % 60;
  return `UTC${sign}${pad2(hh)}:${pad2(mm)}`;
}

/**
 * Convert a local civil date (`yyyy-MM-dd`) and wall-clock time in `zone` to
 * its UTC `Date` instant.
 */
export function zonedTimeToUtc(isoDate: string, hour: number, minute: number, zone: string): Date {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate);
  if (!m) return new Date(NaN);
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  const targetUtcMs = Date.UTC(y, mo - 1, d, hour, minute, 0);
  return resolveWallTime(targetUtcMs, zone);
}

/**
 * Resolve local clock fields encoded as UTC. The initial offset selects one of
 * two equal clock times. A time that clocks skip moves forward by the gap, so a
 * skipped midnight stays on its own day.
 */
export function resolveWallTime(wallMs: number, zone: string, initialOffsetMs = 0): Date {
  const offset = offsetMsInZone(new Date(wallMs - initialOffsetMs), zone);
  const refined = offsetMsInZone(new Date(wallMs - offset), zone);
  const when = new Date(wallMs - refined);
  if (offset === refined || offsetMsInZone(when, zone) === refined) return when;
  return new Date(wallMs - Math.min(offset, refined));
}

/**
 * The instant at which clocks in `zone` show `minute` (0-1439) on `isoDate`.
 * Midnight plus N minutes is one hour wrong after a clock change on that day.
 */
export function instantAtMinute(isoDate: string, minute: number, zone: string): Date {
  return zonedTimeToUtc(isoDate, Math.floor(minute / 60), minute % 60, zone);
}

/**
 * `minute`, or the nearest minute that clocks in `zone` show on that day. They
 * skip an hour in spring. With `step`, looks only in that direction, so a step
 * back from the end of the gap goes to its start.
 */
export function shownMinute(isoDate: string, minute: number, zone: string, step = 0): number {
  const isShown = (m: number) => minutesInZone(instantAtMinute(isoDate, m, zone), zone) === m;
  for (let d = 0; d < 1440; d++) {
    if (step <= 0 && isShown(minute - d)) return minute - d;
    if (step >= 0 && isShown(minute + d)) return minute + d;
  }
  return minute;
}

/** Counts calendar days, which are not always 24 hours. */
export function addDays(isoDate: string, days: number): string {
  const when = new Date(`${isoDate}T12:00:00Z`);
  when.setUTCDate(when.getUTCDate() + days);
  return when.toISOString().slice(0, 10);
}

/** True for `yyyy-mm-dd` that is in the calendar, so not for `2026-02-31`. */
export function isIsoDate(text: string): boolean {
  return (
    /^\d{4}-\d{2}-\d{2}$/.test(text) &&
    !Number.isNaN(Date.parse(`${text}T12:00:00Z`)) &&
    addDays(text, 0) === text
  );
}

/**
 * The IANA zone the viewer's *browser* believes it is in. Used to decide
 * whether to show the "your browser is in X" reassurance note in SolarInfo.
 */
export function browserZone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  } catch {
    return 'UTC';
  }
}
