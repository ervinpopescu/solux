import type { LatLng } from '../types';

const pair = (decimal: string, separator: string) => {
  const number = String.raw`([-+]?\d{1,3}(?:${decimal}\d+)?)\s*°?\s*`;
  return new RegExp(String.raw`^\s*${number}([NS])?\s*${separator}\s*${number}([EW])?\s*$`, 'i');
};
const DECIMAL_POINT = pair(String.raw`\.`, String.raw`[,;\s]`);
// A comma alone cannot also separate the two numbers.
const DECIMAL_COMMA = pair(',', String.raw`(?:;|,?\s)`);

const normal = (text: string) =>
  text
    .replace(/º/g, '°')
    .normalize('NFKC')
    .replace(/[\u2010-\u2015\u2212]/g, '-');

const HAS_GEO = /\bgeo:/i;
/** `geo:lat,lng`, then an altitude and parameters that we do not use. */
const GEO_URI = /^\s*geo:([^,;?]*,[^,;?]*)(?:,[-+\d.]+)?(?:[;?][a-z].*)?$/i;
/** Android writes a text search as a place at 0,0. That is not a position. */
const GEO_QUERY = /geo:0,0\?q=/i;

/** Removes what other apps write around coordinates, such as `lat:` and `(...)`. */
const plain = (text: string) =>
  text.replace(/\b(geo|lat|lng|long?)(itude|gitude)?\b|[()[\]{}:=@]/gi, ' ');

const COORD_CHARS = /^[\d\s.,;°'"′″’”+\-NSEW]+$/i;
const COORD_SHAPE = /\d[.,]\d|^\s*[-+]?\d+\s*[°,;NS]/i;
/** Two decimal numbers in any text, such as a map link. Rather refuse too much. */
const PAIR_IN_TEXT = /\d(?:\.\d|,\d\d)[^]*\d(?:\.\d|,\d\d)/;

function signed(value: string, side: string | undefined, negative: string): number | null {
  const n = Number(value.replace(',', '.'));
  if (!side) return n;
  // "-33.9 S" says south two times. Do not guess what it means.
  if (/^[-+]/.test(value)) return null;
  return side.toUpperCase() === negative ? -n : n;
}

/** Reads `44.4094, 26.1050`, `44,4094; 26,1050` and `44.4094° N, 26.1050° E`. */
export function parseCoords(text: string): LatLng | null {
  const source = normal(text);
  if (GEO_QUERY.test(source)) return null;
  const clean = plain(GEO_URI.exec(source)?.[1] ?? source);
  const match = DECIMAL_POINT.exec(clean) ?? DECIMAL_COMMA.exec(clean);
  if (!match) return null;
  const lat = signed(match[1], match[2], 'S');
  const lng = signed(match[3], match[4], 'W');
  if (lat === null || lng === null || Math.abs(lat) > 90 || Math.abs(lng) > 180) return null;
  return { lat, lng };
}

/** True for text that is meant as coordinates, so it must not go to the server. */
export function isCoordLike(text: string): boolean {
  const source = normal(text);
  if (HAS_GEO.test(source)) return true;
  const clean = plain(source);
  return PAIR_IN_TEXT.test(clean) || (COORD_CHARS.test(clean) && COORD_SHAPE.test(clean));
}
