import type { LatLng } from '../types';

const NUMBER = String.raw`([-+]?\d{1,3}(?:\.\d+)?)\s*°?\s*`;
const COORDS = new RegExp(String.raw`^\s*${NUMBER}([NS])?\s*[,\s]\s*${NUMBER}([EW])?\s*$`, 'i');

function signed(value: string, side: string | undefined, negative: string): number | null {
  const n = Number(value);
  if (!side) return n;
  // "-33.9 S" says south two times. Do not guess what it means.
  if (/^[-+]/.test(value)) return null;
  return side.toUpperCase() === negative ? -n : n;
}

/** Reads `44.4094, 26.1050` and `44.4094° N, 26.1050° E`. */
export function parseCoords(text: string): LatLng | null {
  const match = COORDS.exec(text);
  if (!match) return null;
  const lat = signed(match[1], match[2], 'S');
  const lng = signed(match[3], match[4], 'W');
  if (lat === null || lng === null || Math.abs(lat) > 90 || Math.abs(lng) > 180) return null;
  return { lat, lng };
}
