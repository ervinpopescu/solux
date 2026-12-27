import type { LatLng } from '../types';
import { inRange } from './range';

// Reads two angles with a side of the earth in any text: `44.4 N, 26.1 E`,
// `N44°24.6' E26°6.3'` and `44,4 north and 26,1 east`.

const DECIMALS = String.raw`(?:[.,]\d+)?`;
const ANGLE =
  String.raw`(\d{1,3}${DECIMALS})(?:\s*(°|deg(?:rees?)?))?` +
  String.raw`(?:\s*(\d{1,2}${DECIMALS})\s*(?:'|min(?:utes?)?))?` +
  String.raw`(?:\s*(\d{1,2}${DECIMALS})\s*(?:"|sec(?:onds?)?))?`;
const SIDE = String.raw`(n(?:orth)?|s(?:outh)?|e(?:ast)?|w(?:est)?)(?!\p{L})`;
const SIDE_LAST = new RegExp(String.raw`${ANGLE}\s*${SIDE}`, 'giu');
const SIDE_FIRST = new RegExp(String.raw`${SIDE}\s*${ANGLE}`, 'giu');

// The angle is a part of a longer number, or has a sign and also a side.
const CUT_BEFORE = /[\d°'"][\s,.:]*$|[-+]$/;
const CUT_AFTER = /^[\s,.:]*[\d°'"]/;
const SIDE_BEFORE = new RegExp(String.raw`(?:^|[^\p{L}])${SIDE}\s*$`, 'iu');

type Token = { side: string; value: number; exact: boolean; cut: boolean };

const toNumber = (text: string | undefined) => Number((text ?? '0').replace(',', '.'));

function degrees(deg: string, min?: string, sec?: string): number {
  const [d, m, s] = [deg, min, sec].map(toNumber);
  // Only the last part can have decimals, and 60 minutes are a degree.
  const mixed = (/\D/.test(deg) && (min || sec)) || (min && /\D/.test(min) && sec);
  return mixed || m >= 60 || s >= 60 ? NaN : Number((d + m / 60 + s / 3600).toFixed(6));
}

function token(side: string, parts: string[], cut: boolean): Token {
  const [deg, sign, min, sec] = parts;
  const s = side[0].toUpperCase();
  const value = degrees(deg, min, sec) * (s === 'S' || s === 'W' ? -1 : 1);
  return { side: s, value, exact: !!sign || !!min || /\D/.test(deg), cut };
}

function tokens(text: string): Token[] {
  const last = [...text.matchAll(SIDE_LAST)];
  if (last.length === 2 && !SIDE_BEFORE.test(text.slice(0, last[0].index))) {
    return last.map((m) => token(m[5], m.slice(1, 5), CUT_BEFORE.test(text.slice(0, m.index))));
  }
  // The end of a word, as in `Berlin 44`, is not a side.
  const first = [...text.matchAll(SIDE_FIRST)].filter(
    (m) => !/\p{L}/u.test(text.charAt(m.index - 1)),
  );
  return first.map((m) =>
    token(m[1], m.slice(2, 6), CUT_AFTER.test(text.slice(m.index + m[0].length))),
  );
}

/**
 * The position, `null` for a pair that is not valid, and `undefined` for other
 * text. Whole numbers alone are not a pair: `100 N 200 E` is a street address.
 */
export function parseCardinal(text: string): LatLng | null | undefined {
  const found = tokens(text);
  const lat = found.find((t) => t.side === 'N' || t.side === 'S');
  const lng = found.find((t) => t.side === 'E' || t.side === 'W');
  if (found.length !== 2 || !lat || !lng || !(lat.exact || lng.exact)) return undefined;
  if (lat.cut || lng.cut || Number.isNaN(lat.value + lng.value)) return null;
  return inRange(lat.value, lng.value);
}
