// The one layout of the app. Wide screens get a panel on the left. Phones get
// the search at the top and a sheet at the bottom that opens for the details.

import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useMediaQuery } from '../hooks/useMediaQuery';
import type { MapInset } from '../types';
import styles from './Shell.module.css';

type ShellProps = {
  search: ReactNode;
  /** Date and time. `open` is false while the phone sheet is closed. */
  controls: (open: boolean) => ReactNode;
  /** One line for the closed sheet. */
  summary: ReactNode;
  children: ReactNode;
  /** Reports how much of the map is covered, in whole pixels. Must be stable. */
  onInsetChange: (inset: MapInset) => void;
};

export default function Shell({ search, controls, summary, children, onInsetChange }: ShellProps) {
  const isPhone = useMediaQuery('(max-width: 640px)');
  const [open, setOpen] = useState(false);
  const topRef = useRef<HTMLDivElement>(null);
  const panelRef = useRef<HTMLElement>(null);

  useEffect(() => {
    const panel = panelRef.current;
    if (!panel) return;
    const report = () => {
      const p = panel.getBoundingClientRect();
      const top = topRef.current?.getBoundingClientRect().bottom ?? 0;
      onInsetChange(
        isPhone
          ? { top: Math.ceil(top), right: 0, bottom: Math.ceil(p.height), left: 0 }
          : { top: 0, right: 0, bottom: 0, left: Math.ceil(p.right) },
      );
    };
    report();
    const observer = new ResizeObserver(report);
    observer.observe(panel);
    if (topRef.current) observer.observe(topRef.current);
    return () => observer.disconnect();
  }, [isPhone, onInsetChange]);

  if (!isPhone) {
    return (
      <aside ref={panelRef} className={styles.panel} aria-label="Solar times for selected location">
        <div className={styles.brand}>SOLUX</div>
        {search}
        {controls(true)}
        {children}
      </aside>
    );
  }

  return (
    <>
      <div ref={topRef} className={styles.top}>
        {search}
      </div>
      <aside ref={panelRef} className={styles.sheet} aria-label="Solar times for selected location">
        <button
          type="button"
          className={styles.handleRow}
          onClick={() => setOpen((v) => !v)}
          aria-label={open ? 'Collapse panel' : 'Expand panel'}
          aria-expanded={open}
        >
          <span className={styles.handle} />
          <span className={styles.summary}>{summary}</span>
        </button>
        <div className={styles.scroll}>
          <div className={styles.controls}>{controls(open)}</div>
          <div className={styles.body} hidden={!open}>
            {children}
          </div>
        </div>
      </aside>
    </>
  );
}
