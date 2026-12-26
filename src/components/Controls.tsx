// ==============================================================================
// Controls
// ==============================================================================
//
// Top-floating bar with:
//   - Brand label
//   - Date input + preset buttons (Today / Tomorrow / +7 days)
//   - Time-of-day slider (0–1439 minutes) with live indicator dot
//   - Display-mode selector
//
// "Today" here means "today in the pinned location's timezone", not the
// browser's, so a US-based user planning a Tokyo shoot at 11 PM their time
// still gets the correct *Tokyo* date when they hit "Today". The pinned-zone
// is passed in so we can compute that.

import { DISPLAY_MODES, type DisplayMode } from '../types';
import styles from './Controls.module.css';
import { isoDateInZone } from '../util/zoneDate';

type ControlsProps = {
  date: string; // ISO yyyy-mm-dd
  onDateChange: (iso: string) => void;
  displayMode: DisplayMode;
  onDisplayModeChange: (mode: DisplayMode) => void;
  /** Timezone to interpret "today"/"tomorrow"/"+7 days" in. */
  pinZone: string;
  /**
   * Hide the display-mode <select>. Mobile pins the layout to the bottom
   * drawer; offering the picker would be misleading because the choice
   * is overridden.
   */
  hideDisplayMode?: boolean;
  // ── Time slider ──────────────────────────────────────────────────────────
  /** Current time of day in minutes (0–1439). */
  timeMinutes: number;
  /** Called when the user drags the slider. */
  onTimeMinutesChange: (minutes: number) => void;
  /** True while the shown time follows the clock. */
  isLive: boolean;
  /** Return to the current time. */
  onNow: () => void;
};

function minutesToLabel(minutes: number): string {
  const h = Math.floor(minutes / 60)
    .toString()
    .padStart(2, '0');
  const m = (minutes % 60).toString().padStart(2, '0');
  return `${h}:${m}`;
}

export default function Controls({
  date,
  onDateChange,
  displayMode,
  onDisplayModeChange,
  pinZone,
  hideDisplayMode,
  timeMinutes,
  onTimeMinutesChange,
  isLive,
  onNow,
}: ControlsProps) {
  // Computed on every render so a tab that stays open past midnight does not
  // keep yesterday's "today".
  const inDays = (days: number) => {
    const when = new Date();
    when.setUTCDate(when.getUTCDate() + days);
    return isoDateInZone(when, pinZone);
  };

  // Short labels are for narrow screens; CSS shows one of the two. "+7 days"
  // is hidden on very small phones, where the date input covers it. "Today"
  // stores no date, so it is still today on the next visit.
  const presets = [
    { label: 'Today', short: 'Today', value: inDays(0), stored: '', dropOnNarrow: false },
    { label: 'Tomorrow', short: 'Tmrw', value: inDays(1), stored: inDays(1), dropOnNarrow: false },
    { label: '+7 days', short: '+7d', value: inDays(7), stored: inDays(7), dropOnNarrow: true },
  ];

  return (
    <div className={styles.bar} role="toolbar" aria-label="Solux controls">
      <span className={styles.brand} aria-label="Solux">
        SOLUX
      </span>

      <div className={styles.group}>
        <label className={styles.label} htmlFor="solux-date">
          Date
        </label>
        <input
          id="solux-date"
          type="date"
          value={date}
          onChange={(e) => onDateChange(e.target.value)}
        />
        {presets.map((p) => (
          <button
            key={p.label}
            type="button"
            className={`${styles.preset} ${p.dropOnNarrow ? styles.presetWide : ''}`}
            aria-pressed={date === p.value}
            onClick={() => onDateChange(p.stored)}
            title={`${p.label} (${p.value}) in ${pinZone}`}
          >
            <span className={styles.presetLabel}>{p.label}</span>
            <span className={styles.presetLabelShort}>{p.short}</span>
          </button>
        ))}
      </div>

      <div className={styles.group}>
        <label className={styles.label} htmlFor="solux-time">
          Time
        </label>
        <span className={styles.liveDot} title={isLive ? 'Live' : 'Manual'} data-live={isLive} />
        <input
          id="solux-time"
          type="range"
          min={0}
          max={1439}
          step={1}
          value={timeMinutes}
          onChange={(e) => onTimeMinutesChange(Number(e.target.value))}
          className={styles.timeSlider}
          aria-valuetext={minutesToLabel(timeMinutes)}
        />
        <span className={styles.timeLabel} data-testid="time-label">
          {minutesToLabel(timeMinutes)}
        </span>
        {!isLive && (
          <button type="button" className={styles.preset} onClick={onNow}>
            Now
          </button>
        )}
      </div>

      {!hideDisplayMode && (
        <div className={styles.group}>
          <label className={styles.label} htmlFor="solux-display">
            View
          </label>
          <select
            id="solux-display"
            value={displayMode}
            onChange={(e) => onDisplayModeChange(e.target.value as DisplayMode)}
          >
            {DISPLAY_MODES.map((m) => (
              <option key={m.value} value={m.value}>
                {m.label}
              </option>
            ))}
          </select>
        </div>
      )}
    </div>
  );
}
