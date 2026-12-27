import type { LatLng } from '../types';

/** The position, or `null` if it is not on the earth. */
export function inRange(lat: number, lng: number): LatLng | null {
  return Math.abs(lat) <= 90 && Math.abs(lng) <= 180 ? { lat, lng } : null;
}
