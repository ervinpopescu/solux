// The time of day at the pin: a typed time, a strip with the whole day, and a
// ruler for exact moves. The strip is a native range input, so keyboards and
// screen readers use that one; the ruler is a pointer-only extra.

import { lazy, Suspense, useRef, useState } from 'react';
import type { DayBand, Tone } from '../solar/dayPhases';
import { minutesToText, parseTimeText } from '../util/timeText';
import styles from './TimeControl.module.css';

// An extra to the strip, so it does not delay the first sun times. Without a
// catch, a failed chunk unmounts the app.
const TimeRuler = lazy(() => import('./TimeRuler').catch(() => ({ default: () => <></> })));

const TONE_LABELS: Record<Tone, string> = {
  night: 'night',
  blue: 'blue hour',
  golden: 'golden hour',
  soft: 'soft light',
  day: 'daylight',
};

type TimeControlProps = {
  /** Shown time in minutes since midnight at the pin. */
  minutes: number;
  /** True while the shown time is the present time. */
  isLive: boolean;
  /** The present minute, or `null` when the shown date is not today. */
  nowMinute: number | null;
  bands: DayBand[];
  showRuler: boolean;
  /** `step` is -1 or 1 for a move of one minute, and 0 for a selected time. */
  onSelect: (minutes: number, step?: number) => void;
  onNow: () => void;
};

function stripBackground(bands: DayBand[]): string {
  const stops = bands.map(
    ({ fromMin, toMin, tone }) =>
      `var(--phase-${tone}) ${(fromMin / 14.4).toFixed(2)}% ${(toMin / 14.4).toFixed(2)}%`,
  );
  return `linear-gradient(90deg, ${stops.join(', ')})`;
}

export default function TimeControl({
  minutes,
  isLive,
  nowMinute,
  bands,
  showRuler,
  onSelect,
  onNow,
}: TimeControlProps) {
  const text = minutesToText(minutes);
  const tone = bands.find((b) => minutes >= b.fromMin && minutes < b.toMin)?.tone;

  return (
    <div className={styles.root} role="group" aria-label="Time of day at the pin">
      <div className={styles.row}>
        <button
          type="button"
          className={styles.step}
          aria-label="1 minute earlier"
          disabled={minutes === 0}
          onClick={() => onSelect(minutes - 1, -1)}
        >
          −
        </button>
        <TimeField text={text} onSelect={onSelect} />
        <button
          type="button"
          className={styles.step}
          aria-label="1 minute later"
          disabled={minutes === 1439}
          onClick={() => onSelect(minutes + 1, 1)}
        >
          +
        </button>
        {!isLive && (
          <button type="button" className={styles.now} onClick={onNow}>
            Now
          </button>
        )}
      </div>

      <div className={styles.strip}>
        <div className={styles.track} style={{ background: stripBackground(bands) }}>
          {nowMinute !== null && (
            <span className={styles.nowMark} style={{ left: `${nowMinute / 14.4}%` }} />
          )}
        </div>
        <input
          type="range"
          min={0}
          max={1439}
          step={1}
          value={minutes}
          onChange={(e) => {
            const next = Number(e.target.value);
            onSelect(next, Math.abs(next - minutes) === 1 ? next - minutes : 0);
          }}
          aria-label="Time of day"
          aria-valuetext={tone ? `${text}, ${TONE_LABELS[tone]}` : text}
        />
      </div>

      {showRuler && (
        <Suspense fallback={<div className={styles.ruler} />}>
          <TimeRuler minutes={minutes} bands={bands} onSelect={onSelect} />
        </Suspense>
      )}
    </div>
  );
}

function TimeField({ text, onSelect }: { text: string; onSelect: (minutes: number) => void }) {
  // `null` while the field is not being edited, so it shows the present time.
  const [draft, setDraft] = useState<string | null>(null);
  const cancelled = useRef(false);

  const finish = () => {
    const minutes = draft === null || cancelled.current ? null : parseTimeText(draft);
    cancelled.current = false;
    setDraft(null);
    if (minutes !== null && draft !== text) onSelect(minutes);
  };

  return (
    <input
      type="text"
      inputMode="numeric"
      autoComplete="off"
      maxLength={5}
      className={styles.field}
      aria-label="Time, 24-hour"
      value={draft ?? text}
      onFocus={(e) => e.currentTarget.select()}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={finish}
      onKeyDown={(e) => {
        if (e.key !== 'Enter' && e.key !== 'Escape') return;
        cancelled.current = e.key === 'Escape';
        e.currentTarget.blur();
      }}
    />
  );
}
