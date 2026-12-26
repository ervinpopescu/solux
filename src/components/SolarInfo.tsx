// ==============================================================================
// SolarInfo
// ==============================================================================
//
// The actual content block of times. Identical content is shown in all four
// display modes (card, drawer, panel, popup) so this component is the single
// source of truth for layout, copy, and — critically — the *timezone
// disclosure* that tells the user whose clock the displayed times refer to.
//
// Why the disclosure matters: a photographer in San Francisco planning a
// shoot in Reykjavik should never have to wonder whether "06:42" is shown in
// PST or in Iceland-time. We always render in the *pinned location's*
// timezone, but the UI has to say so explicitly and prominently.
//
// Disclosure layout:
//   - Big amber "Europe/Reykjavik (UTC+00:00)" caption beneath the coords.
//   - When the pinned zone is different from the browser zone, an extra
//     italic note: "Your browser is in America/Los_Angeles — these times
//     are NOT converted to your local clock."
//   - Per-row `title` tooltips re-state the zone for hover-reassurance.

import { useMemo, useState } from 'react';
import type { LatLng, SolarTimes, TimeWindow } from '../types';
import {
  browserZone,
  formatOffsetInZone,
  formatTimeInZone,
  isoDateInZone,
  minutesInZone,
} from '../util/zoneDate';
import { isoDateToNoonUtc } from '../solar/calc';
import { PHASE_LABELS, phaseSentence, phaseStatus } from '../solar/phases';
import { UTC_FALLBACK } from '../timezone/lookup';
import { tallestObstruction } from '../buildings/tallest';
import type { HorizonState } from '../hooks/useHorizon';
import styles from './SolarInfo.module.css';

type SolarInfoProps = {
  times: SolarTimes | null;
  /**
   * Visibility-clipped times derived from `times` + the building horizon.
   * When provided, each sun-direct row renders the effective value instead
   * of the geometric one; the geometric value is preserved in a tooltip and
   * the row is marked as "adjusted" so the user can tell what changed.
   */
  effective?: SolarTimes | null;
  zone: string;
  latLng: LatLng | null;
  /** ISO `yyyy-mm-dd`. */
  date: string;
  /** The selected instant. */
  at: Date | null;
  /** True when `at` is the present time, so the panel can say "Now". */
  isNow: boolean;
  /** Called when the user taps a phase. */
  onSelectInstant: (when: Date) => void;
  /** Building-aware horizon state from `useHorizon`. */
  horizon?: HorizonState;
};

/** Compass octant label for an azimuth angle. */
function compassOctant(deg: number): string {
  const labels = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
  return labels[Math.round((deg % 360) / 45) % 8];
}

// Pretty-print a number with a fixed sign of digits. Lat/lng → 4 decimals
// (≈11 m), which is plenty for a user-readable label without taking up too
// much horizontal room.
function fmtCoord(n: number, suffixes: [string, string]): string {
  const v = Math.abs(n).toFixed(4);
  return `${v}° ${n >= 0 ? suffixes[0] : suffixes[1]}`;
}

function fmtTime(d: Date | null, zone: string): string {
  return d ? formatTimeInZone(d, zone) : '—';
}

function fmtWindow(w: TimeWindow | null, zone: string): string {
  return w ? `${formatTimeInZone(w.start, zone)} – ${formatTimeInZone(w.end, zone)}` : '—';
}

// ==============================================================================
// Helpers for choosing geometric vs effective values per row
// ==============================================================================
//
// `times` always holds the geometric values. `effective` (when present) holds
// the visibility-clipped values for sun-direct phases. We prefer the
// effective value when it differs, falling back to the geometric one
// otherwise. Twilight/blue-hour phases are sky phenomena and pass through
// unchanged in `effective`, so the "differs?" check is correctly false for
// them.

function pickInstant(
  geom: Date | null,
  eff: Date | null | undefined,
): { value: Date | null; adjusted: boolean; blocked: boolean } {
  if (eff === undefined) return { value: geom, adjusted: false, blocked: false };
  if (geom === null) return { value: null, adjusted: false, blocked: false };
  if (eff === null) return { value: null, adjusted: true, blocked: true };
  const differs = Math.abs(eff.getTime() - geom.getTime()) > 60_000;
  return { value: eff, adjusted: differs, blocked: false };
}

function pickWindow(
  geom: TimeWindow | null,
  eff: TimeWindow | null | undefined,
): { value: TimeWindow | null; adjusted: boolean; blocked: boolean } {
  if (eff === undefined) return { value: geom, adjusted: false, blocked: false };
  if (geom === null) return { value: null, adjusted: false, blocked: false };
  if (eff === null) return { value: null, adjusted: true, blocked: true };
  const startDiff = Math.abs(eff.start.getTime() - geom.start.getTime());
  const endDiff = Math.abs(eff.end.getTime() - geom.end.getTime());
  const differs = startDiff > 60_000 || endDiff > 60_000;
  return { value: eff, adjusted: differs, blocked: false };
}

type WindowKey = {
  [K in keyof SolarTimes]: SolarTimes[K] extends TimeWindow | null ? K : never;
}[keyof SolarTimes];
type InstantKey = Exclude<keyof SolarTimes, WindowKey>;

type RowMeta = {
  key: keyof SolarTimes;
  label: string;
  state?: 'current' | 'next';
  value: string;
  dot?: 'gold' | 'blue' | 'dark' | 'bright';
  missing?: boolean;
  adjusted?: boolean;
  blocked?: boolean;
  deltaLabel?: string;
  geomDisplay?: string; // for tooltip
  /** Where a tap on the row goes. Absent when it is not on the shown day. */
  goTo?: Date;
};

export default function SolarInfo({
  times,
  effective,
  zone,
  latLng,
  date,
  at,
  isNow,
  onSelectInstant,
  horizon,
}: SolarInfoProps) {
  // The reference instant we use for "what is the UTC offset for this zone
  // today?". Using the selected date (anchored at noon UTC) means we report
  // the correct offset even when the user picks a date on the other side of
  // a DST transition.
  const anchor = useMemo(() => (date ? isoDateToNoonUtc(date) : new Date()), [date]);

  const offsetLabel = useMemo(() => formatOffsetInZone(anchor, zone), [anchor, zone]);

  const bz = useMemo(() => browserZone(), []);
  const showBrowserNote = bz !== zone && zone !== UTC_FALLBACK;

  // Empty state: invite the user to click the map. Mention timezone so the
  // disclosure expectation is set before they even start.
  if (!latLng || !times) {
    return (
      <div className={styles.root}>
        <p className={styles.empty}>
          Click anywhere on the map to compute sunrise, sunset, and the golden- and blue-hour
          windows in <strong>the local time of that location</strong>.
        </p>
      </div>
    );
  }

  const fallback = zone === UTC_FALLBACK;
  const labelMissing = (v: string) => v === '—';

  const shown = effective ?? times;
  // Times are shown in whole minutes. Read the light at the end of the selected
  // minute, so a phase that is listed at 16:41 has started at 16:41.
  const minuteEnd = at && new Date(at.getTime() + 59_999);
  const status = minuteEnd ? phaseStatus(shown, minuteEnd) : null;
  const sentence =
    at && minuteEnd
      ? phaseSentence(shown, times, minuteEnd, isNow ? 'Now' : `At ${formatTimeInZone(at, zone)}`)
      : '';

  function rowState(key: keyof SolarTimes): RowMeta['state'] {
    if (status?.current === key) return 'current';
    return status?.next?.key === key ? 'next' : undefined;
  }

  // After midnight, a clock time would go to the wrong day.
  function onShownDay(when: Date | null | undefined): Date | undefined {
    return when && isoDateInZone(when, zone) === date ? when : undefined;
  }

  // Build a row for a single-instant phase, picking the effective value when
  // present and remembering whether it differs from geometric (for tooltip).
  function instantRow(key: InstantKey, dot: RowMeta['dot']): RowMeta {
    const geom = times![key];
    const picked = pickInstant(geom, effective?.[key]);
    let deltaLabel: string | undefined;
    if (picked.adjusted && !picked.blocked && geom && picked.value) {
      const diffMin = Math.round((picked.value.getTime() - geom.getTime()) / 60_000);
      if (diffMin !== 0) deltaLabel = `${diffMin > 0 ? '+' : ''}${diffMin}m`;
    }
    return {
      key,
      label: PHASE_LABELS[key],
      state: rowState(key),
      value: picked.blocked ? 'blocked' : fmtTime(picked.value, zone),
      dot,
      adjusted: picked.adjusted,
      blocked: picked.blocked,
      deltaLabel,
      geomDisplay: picked.adjusted ? fmtTime(geom, zone) : undefined,
      goTo: onShownDay(picked.value),
    };
  }

  function windowRow(key: WindowKey, dot: RowMeta['dot']): RowMeta {
    const geom = times![key];
    const picked = pickWindow(geom, effective?.[key]);
    return {
      key,
      label: PHASE_LABELS[key],
      state: rowState(key),
      value: picked.blocked ? 'blocked' : fmtWindow(picked.value, zone),
      dot,
      adjusted: picked.adjusted,
      blocked: picked.blocked,
      geomDisplay: picked.adjusted ? fmtWindow(geom, zone) : undefined,
      goTo: onShownDay(picked.value?.start),
    };
  }

  // Order rows chronologically through a day so the eye can sweep
  // pre-dawn → morning golden hour → noon → evening golden hour → night.
  const rows: Array<{ section: string; items: RowMeta[] }> = [
    {
      section: 'Pre-dawn',
      items: [
        instantRow('astroDawn', 'dark'),
        instantRow('nauticalDawn', 'dark'),
        instantRow('civilDawn', 'blue'),
        windowRow('blueHourMorning', 'blue'),
      ],
    },
    {
      section: 'Morning',
      items: [
        instantRow('sunrise', 'gold'),
        windowRow('goldenHourMorning', 'gold'),
        windowRow('softLightMorning', 'bright'),
        windowRow('lateMorning', 'bright'),
      ],
    },
    { section: 'Midday', items: [instantRow('solarNoon', 'bright')] },
    {
      section: 'Evening',
      items: [
        windowRow('lateAfternoon', 'bright'),
        windowRow('softLightEvening', 'bright'),
        windowRow('goldenHourEvening', 'gold'),
        instantRow('sunset', 'gold'),
      ],
    },
    {
      section: 'Post-sunset',
      items: [
        windowRow('blueHourEvening', 'blue'),
        instantRow('civilDusk', 'blue'),
        instantRow('nauticalDusk', 'dark'),
        instantRow('astroDusk', 'dark'),
      ],
    },
  ];

  // Mark missing values so the UI can dim them and explain. Blocked rows
  // also render via the "missing" treatment but with their own copy.
  for (const section of rows) {
    for (const item of section.items) {
      if (labelMissing(item.value) && !item.blocked) item.missing = true;
    }
  }

  const hoverTitle = `Time in ${zone} (${offsetLabel}) — the local clock at this location.`;

  return (
    <div className={styles.root}>
      <header className={styles.header}>
        <div className={styles.title}>
          <span className={styles.coords}>
            {fmtCoord(latLng.lat, ['N', 'S'])}, {fmtCoord(latLng.lng, ['E', 'W'])}
          </span>
          <span className={styles.date}>{date}</span>
        </div>

        {/*
         * The explicit zone caption. This is the central UX
         * promise: the user always knows whose clock they're reading.
         */}
        <div className={styles.zone} title={hoverTitle}>
          <span>Times in local time at this location</span>
        </div>
        <div className={styles.zoneCaption}>
          {fallback ? (
            'Zone: UTC (no land timezone here — open ocean)'
          ) : (
            <>
              Zone: <strong>{zone}</strong> ({offsetLabel})
            </>
          )}
        </div>

        {showBrowserNote && (
          <div className={styles.browserNote}>
            Your browser is in <strong>{bz}</strong>. The times above are shown in{' '}
            <strong>{zone}</strong> — they are <strong>not</strong> converted to your local clock.
          </div>
        )}
        {horizon && <BuildingsStatus horizon={horizon} />}
      </header>

      {sentence && (
        <p className={styles.now} data-testid="phase-now">
          {sentence}
        </p>
      )}

      <div className={styles.rows}>
        {rows.map((section) => (
          <div key={section.section}>
            <div className={styles.section}>{section.section}</div>
            {section.items.map((item) => (
              <PhaseRow
                key={item.key}
                item={item}
                zone={zone}
                hoverTitle={hoverTitle}
                onSelectInstant={onSelectInstant}
              />
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}

// ==============================================================================
// PhaseRow
// ==============================================================================
//
// A single phase row. A tap goes to the start of the phase. Rows with more to
// say (adjusted, blocked, missing) have an info button, so the explanation also
// works on touch.

type PhaseRowProps = {
  item: RowMeta;
  zone: string;
  hoverTitle: string;
  onSelectInstant: (when: Date) => void;
};

function PhaseRow({ item, zone, hoverTitle, onSelectInstant }: PhaseRowProps) {
  const [open, setOpen] = useState(false);
  const { goTo } = item;

  const valueClass = [
    styles.value,
    item.missing ? styles.missing : '',
    item.blocked ? styles.blocked : '',
    item.adjusted && !item.blocked ? styles.adjusted : '',
  ]
    .filter(Boolean)
    .join(' ');

  const detail = item.blocked
    ? `Sun geometrically at ${item.geomDisplay}. Nearby buildings or trees block it.`
    : item.adjusted
      ? `Without buildings and trees: ${item.geomDisplay}`
      : item.missing
        ? 'Sun does not reach this phase here on this date'
        : null;

  const content = (
    <>
      <span className={styles.label}>
        {item.dot && <span className={`${styles.dot} ${styles[item.dot]}`} />}
        {item.label}
      </span>
      <span className={valueClass}>
        {item.value}
        {item.deltaLabel && <span className={styles.deltaBadge}>{item.deltaLabel}</span>}
      </span>
    </>
  );

  return (
    <div
      className={styles.row}
      data-state={item.state}
      aria-current={item.state === 'current' ? 'time' : undefined}
    >
      {goTo ? (
        <button
          type="button"
          className={styles.go}
          title={hoverTitle}
          aria-label={`Go to ${item.label}, ${item.value}`}
          data-minute={minutesInZone(goTo, zone)}
          onClick={() => onSelectInstant(goTo)}
        >
          {content}
        </button>
      ) : (
        <div className={styles.go} title={hoverTitle}>
          {content}
        </div>
      )}
      {detail && (
        <button
          type="button"
          className={styles.info}
          title={detail}
          aria-label={`About ${item.label}`}
          aria-expanded={open}
          onClick={() => setOpen((v) => !v)}
        >
          <span aria-hidden="true">i</span>
        </button>
      )}
      {open && detail && <span className={styles.detailLine}>{detail}</span>}
    </div>
  );
}

// ==============================================================================
// BuildingsStatus
// ==============================================================================
//
// A single thin caption that explains what's been done to the times above —
// loading, errored, or a one-liner summarizing "adjusted for N buildings,
// tallest obstruction X° to the SW". No separate panel; the times in the
// main list have already been replaced with their effective values.

function BuildingsStatus({ horizon }: { horizon: HorizonState }) {
  const tallest = useMemo(
    () => (horizon.profile ? tallestObstruction(horizon.profile) : null),
    [horizon.profile],
  );

  if (horizon.status === 'idle') return null;

  if (horizon.status === 'loading') {
    return (
      <div className={styles.buildingsStatus} title="Fetching OpenStreetMap building and tree data">
        <span className={styles.buildingsSpinner} aria-hidden /> Adjusting sun-visible times for
        nearby buildings and trees…
      </div>
    );
  }

  if (horizon.status === 'error') {
    return (
      <div className={`${styles.buildingsStatus} ${styles.buildingsStatusErr}`}>
        Could not fetch nearby obstructions — showing geometric times only.
      </div>
    );
  }

  // ready
  const p = horizon.profile!;

  // When the pin is inside a forest polygon, show a specific notice instead of
  // the generic obstruction summary to disclose that the overhead canopy
  // cover is not modeled.
  if (p.insideForest) {
    return (
      <div className={styles.buildingsStatus}>
        Pin is inside a forest — overhead canopy cover is not modeled.
      </div>
    );
  }

  // Build a human-readable obstruction summary.
  // Plural/singular handled inline to avoid a helper that's used once.
  const bLabel = p.buildingCount === 1 ? '1 building' : `${p.buildingCount} buildings`;
  const tLabel = p.treeCount === 1 ? '1 tree' : `${p.treeCount} trees`;
  let obstructionSummary: string;
  if (p.buildingCount > 0 && p.treeCount > 0) {
    obstructionSummary = `${bLabel}, ${tLabel}`;
  } else if (p.buildingCount > 0) {
    obstructionSummary = bLabel;
  } else if (p.treeCount > 0) {
    obstructionSummary = tLabel;
  } else {
    obstructionSummary = 'no nearby obstructions';
  }

  return (
    <div className={styles.buildingsStatus}>
      Adjusted for <strong>{obstructionSummary}</strong> ({(p.radiusMeters / 1000).toFixed(0)} km
      radius)
      {tallest && (
        <>
          {' '}
          · tallest obstruction <strong>{tallest.altitudeDeg.toFixed(1)}°</strong> to the{' '}
          <strong>{compassOctant(tallest.azimuthDeg)}</strong>
        </>
      )}
      .
    </div>
  );
}
