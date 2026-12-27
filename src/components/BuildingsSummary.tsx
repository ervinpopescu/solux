import { useMemo } from 'react';
import { tallestObstruction } from '../buildings/tallest';
import type { HorizonProfile } from '../types';
import styles from './SolarInfo.module.css';

/** Compass octant label for an azimuth angle. */
function compassOctant(deg: number): string {
  const labels = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
  return labels[Math.round((deg % 360) / 45) % 8];
}

/** One line that says what the times were adjusted for. */
export default function BuildingsSummary({ profile: p }: { profile: HorizonProfile }) {
  const tallest = useMemo(() => tallestObstruction(p), [p]);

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
  const obstructionSummary =
    [p.buildingCount > 0 && bLabel, p.treeCount > 0 && tLabel].filter(Boolean).join(', ') ||
    'no nearby obstructions';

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
