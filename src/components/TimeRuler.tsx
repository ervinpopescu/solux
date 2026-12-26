import { useEffect, useRef, type PointerEvent } from 'react';
import { snapMinute, type DayBand } from '../solar/dayPhases';
import { minutesToText } from '../util/timeText';
import styles from './TimeControl.module.css';

const PX_PER_MIN = 1;
const BAND_HEIGHT = 22;
/** Smaller moves are a tap or a shaky finger. */
const DRAG_START_PX = 3;

type Props = { minutes: number; bands: DayBand[]; onSelect: (minutes: number) => void };

function draw(canvas: HTMLCanvasElement, minutes: number, bands: DayBand[]) {
  const { width, height } = canvas.getBoundingClientRect();
  const g = canvas.getContext('2d');
  if (!g || width === 0) return;
  const ratio = window.devicePixelRatio || 1;
  canvas.width = Math.round(width * ratio);
  canvas.height = Math.round(height * ratio);
  g.scale(ratio, ratio);

  const css = getComputedStyle(canvas);
  const color = (name: string) => css.getPropertyValue(name).trim();
  const x = (minute: number) => width / 2 + (minute - minutes) * PX_PER_MIN;

  for (const { fromMin, toMin, tone } of bands) {
    g.fillStyle = color(`--phase-${tone}`);
    g.fillRect(x(fromMin), 0, (toMin - fromMin) * PX_PER_MIN + 0.5, BAND_HEIGHT);
  }

  const strong = color('--fg');
  const faint = color('--fg-faint');
  g.font = `12px ${css.fontFamily}`;
  g.textAlign = 'center';
  for (let m = 0; m <= 1440; m += 10) {
    const at = x(m);
    if (at < -20 || at > width + 20) continue;
    const isHour = m % 60 === 0;
    g.fillStyle = isHour ? strong : faint;
    g.fillRect(Math.round(at), BAND_HEIGHT, 1, isHour ? 14 : m % 30 === 0 ? 10 : 6);
    if (isHour) g.fillText(minutesToText(m % 1440), at, height - 8);
  }
}

/** The day under a fixed marker, one pixel for each minute. Drag to move it. */
export default function TimeRuler({ minutes, bands, onSelect }: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const drag = useRef<{ x: number; from: number; to: number; moved: boolean } | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const redraw = () => draw(canvas, minutes, bands);
    redraw();
    const observer = new ResizeObserver(redraw);
    observer.observe(canvas);
    return () => observer.disconnect();
  }, [minutes, bands]);

  const onPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    drag.current = { x: e.clientX, from: minutes, to: minutes, moved: false };
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const onPointerMove = (e: PointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    if (!d) return;
    const dx = e.clientX - d.x;
    if (!d.moved && Math.abs(dx) < DRAG_START_PX) return;
    d.moved = true;
    d.to = Math.max(0, Math.min(1439, Math.round(d.from - dx / PX_PER_MIN)));
    onSelect(d.to);
  };

  const onPointerEnd = () => {
    const d = drag.current;
    drag.current = null;
    if (d?.moved) onSelect(snapMinute(d.to, bands));
  };

  return (
    <div
      className={styles.ruler}
      data-testid="time-ruler"
      aria-hidden="true"
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerEnd}
      onPointerCancel={onPointerEnd}
    >
      <canvas ref={canvasRef} />
    </div>
  );
}
