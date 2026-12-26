// ==============================================================================
// Controls
// ==============================================================================
//
// Top-floating bar with:
//   - Brand label
//   - Date input + preset buttons (Today / Tomorrow / +7 days)
//   - The time control, as children
//   - Display-mode selector
//
// "Today" here means "today in the pinned location's timezone", not the
// browser's, so a US-based user planning a Tokyo shoot at 11 PM their time
// still gets the correct *Tokyo* date when they hit "Today". The pinned-zone
// is passed in so we can compute that.

import type { ReactNode } from 'react';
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
  /** The time control. */
  children: ReactNode;
};

export default function Controls({
  date,
  onDateChange,
  displayMode,
  onDisplayModeChange,
  pinZone,
  hideDisplayMode,
  children,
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

      {children}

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
