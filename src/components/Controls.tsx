// The date: an input and shortcuts. "Today" is today at the pin, not in the
// browser, so a person in the US who plans a shoot in Tokyo at 23:00 gets the
// date in Tokyo.

import { addDays, isoDateInZone } from '../util/zoneDate';
import styles from './Controls.module.css';

type ControlsProps = {
  /** ISO `yyyy-mm-dd`. */
  date: string;
  /** An empty string means "today at the pin", also on later days. */
  onDateChange: (iso: string) => void;
  pinZone: string;
};

export default function Controls({ date, onDateChange, pinZone }: ControlsProps) {
  // Computed on every render so a tab that stays open past midnight does not
  // keep yesterday's "today".
  const today = isoDateInZone(new Date(), pinZone);
  const presets = [
    { label: 'Today', days: 0 },
    { label: 'Tomorrow', days: 1 },
    { label: '+7 days', days: 7 },
  ].map((p) => ({ ...p, value: addDays(today, p.days) }));

  return (
    <div className={styles.dates}>
      <input
        type="date"
        aria-label="Date"
        value={date}
        onChange={(e) => onDateChange(e.target.value)}
      />
      {presets.map((p) => (
        <button
          key={p.label}
          type="button"
          className={styles.preset}
          aria-pressed={date === p.value}
          onClick={() => onDateChange(p.days ? p.value : '')}
          title={`${p.value} in ${pinZone}`}
        >
          {p.label}
        </button>
      ))}
    </div>
  );
}
