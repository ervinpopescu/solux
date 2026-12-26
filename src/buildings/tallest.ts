// Kept apart from horizon.ts so the first-paint bundle does not include the
// profile builder.

import type { HorizonProfile } from '../types';

/**
 * Find the azimuth (degrees) and altitude (degrees) of the tallest
 * obstruction recorded in the profile. Useful for the UI's "tallest
 * obstruction is to the west at 12.3°" caption.
 *
 * Returns `null` for an entirely empty horizon (no nearby buildings or
 * everything below eye level).
 */
export function tallestObstruction(
  profile: HorizonProfile,
): { azimuthDeg: number; altitudeDeg: number } | null {
  let maxAlt = 0;
  let maxAz = -1;
  for (let i = 0; i < 360; i++) {
    if (profile.bucketsRad[i] > maxAlt) {
      maxAlt = profile.bucketsRad[i];
      maxAz = i;
    }
  }
  if (maxAz < 0) return null;
  return { azimuthDeg: maxAz, altitudeDeg: (maxAlt * 180) / Math.PI };
}
