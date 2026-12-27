const DEG = 180 / Math.PI;
const RAD = Math.PI / 180;

/**
 * Meeus 16.4 atmospheric refraction formula used by SunCalc v2, in radians.
 * Valid for non-negative altitudes; clamped to 0 for negative altitudes.
 */
function astroRefractionRad(hRad: number): number {
  const h = hRad < 0 ? 0 : hRad;
  return 0.0002967 / Math.tan(h + 0.00312536 / (h + 0.08901179));
}

/**
 * Convert SunCalc v2 apparent (refraction-corrected) altitude in degrees back to
 * true geometric altitude in degrees.
 *
 * For geometric altitudes <= 0, SunCalc adds refraction at the horizon (R0) to the
 * geometric altitude. For positive altitudes, it adds Meeus 16.4 refraction.
 * Inverting this ensures that comparisons against the true horizon and geometric
 * building obstruction profiles are physically consistent and never classify
 * pre-dawn/post-dusk sun as "lit".
 */
export function apparentToGeometricAltitude(altitudeApparentDeg: number): number {
  const hAppRad = altitudeApparentDeg * RAD;
  const r0 = astroRefractionRad(0);
  if (hAppRad <= r0) {
    return (hAppRad - r0) * DEG;
  }
  let h = hAppRad - r0;
  for (let i = 0; i < 6; i++) {
    h = hAppRad - astroRefractionRad(h);
  }
  return h * DEG;
}
