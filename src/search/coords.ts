import type { LatLng } from '../types';
import { parseCardinal } from './cardinal';
import { findLink, parseMapLink } from './mapLinks';
import { inRange } from './range';

const pair = (decimal: string, separator: string) => {
  const number = String.raw`([-+]?\d{1,3}(?:${decimal}\d+)?)\s*°?\s*`;
  return new RegExp(String.raw`^\s*${number}([NS])?\s*${separator}\s*${number}([EW])?\s*$`, 'i');
};
const DECIMAL_POINT = pair(String.raw`\.`, String.raw`[,;\s]`);
// A comma alone cannot also separate the two numbers.
const DECIMAL_COMMA = pair(',', String.raw`(?:;|,?\s)`);

const normal = (text: string) =>
  text
    .replace(/[º˚]/g, '°')
    .normalize('NFKC')
    .replace(/[\u2010-\u2015\u2212]/g, '-')
    .replace(/[‘’′]/g, "'")
    .replace(/[“”]|''/g, '"');

/** Removes one layer of percent codes from `text`. */
function decodeOnce(text: string): string {
  return text.replace(/(?:%[\da-f]{2})+/gi, (codes) => {
    try {
      return decodeURIComponent(codes);
    } catch {
      return codes;
    }
  });
}

/** Removes percent codes, also from text that was coded two times. */
function decode(text: string): string {
  const next = decodeOnce(text);
  return next === text ? text : decode(next);
}

/** `geo:lat,lng`, then an altitude and parameters that we do not use. */
const GEO_URI = /^\s*geo:([^,;?]*,[^,;?]*)(?:,[-+\d.]+)?(?:[;?][a-z].*)?$/i;
/** Android writes a text search as a place at 0,0. That is not a position. */
const GEO_QUERY = /geo:0,0\?q=/i;

/** Removes what other apps write around coordinates, such as `lat:` and `(...)`. */
const plain = (text: string) =>
  text.replace(/\b(geo|lat|lng|long?)(itude|gitude)?\b|[()[\]{}:=@]/gi, ' ');

const COORD_CHARS = /^[\d\s.,;°'"+\-NSEW]+$/i;
const COORD_SHAPE = /\d[.,]\d|^\s*[-+]?\d+\s*[°,;NS]|(?:\d\s+\d+\s+\d[^]*){2}/i;
/** Two decimal numbers in any text, such as a map link. Rather refuse too much. */
const PAIR_IN_TEXT = /\d(?:\.\d|,\d\d)[^]*\d(?:\.\d|,\d\d)|\d\s*°[^]*\d\s*°/;
/** Without one of these, `010 01` is a postal code and `12:30` is a time. */
const SEPARATOR = /[.,;°a-z]/i;

function signed(value: string, side: string | undefined, negative: string): number | null {
  const n = Number(value.replace(',', '.'));
  if (!side) return n;
  // "-33.9 S" says south two times. Do not guess what it means.
  if (/^[-+]/.test(value)) return null;
  return side.toUpperCase() === negative ? -n : n;
}

function parsePair(source: string): LatLng | null {
  if (GEO_QUERY.test(source) || !SEPARATOR.test(source)) return null;
  const clean = plain(GEO_URI.exec(source)?.[1] ?? source);
  const match = DECIMAL_POINT.exec(clean) ?? DECIMAL_COMMA.exec(clean);
  if (!match) return null;
  const lat = signed(match[1], match[2], 'S');
  const lng = signed(match[3], match[4], 'W');
  return lat === null || lng === null ? null : inRange(lat, lng);
}

/** Text that is ready to read, and the link in it. */
function read(text: string) {
  const raw = normal(text);
  const source = normal(decode(raw));
  return { source, link: findLink(raw, decodeOnce) };
}

/**
 * Reads two numbers such as `44.4094, 26.1050` and `44,4094; 26,1050`, two
 * angles with their sides in any text, and links of known maps.
 */
export function parseCoords(text: string): LatLng | null {
  const { source, link } = read(text);
  if (link) {
    if (!link.url) return null;
    if (link.url.protocol !== 'geo:') return parseMapLink(link.url, decode);
  }
  return parsePair(source) ?? parseCardinal(source) ?? null;
}

/** True for links and for text that is meant as coordinates. Do not send it. */
export function isCoordLike(text: string): boolean {
  const { source, link } = read(text);
  if (link) return true;
  const clean = plain(source);
  return (
    PAIR_IN_TEXT.test(clean) ||
    (COORD_CHARS.test(clean) && COORD_SHAPE.test(clean)) ||
    parseCardinal(source) !== undefined
  );
}
