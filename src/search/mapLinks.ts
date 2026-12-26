import type { LatLng } from '../types';
import { inRange } from './range';

// `https://...`, `www...`, `example.com/...`, and `maps:q=...`. A name such as
// `St.Gallen` is not a link.
const LINK = /:\/\/|\bwww\.|[\p{L}\d-]\.\p{L}{2,}(?::\d+)?[/?#]|\p{L}:\S*=/iu;

const HOST = /(?:[\p{L}\d-]+\.)+\p{L}{2,}/u;
const KNOWN_HOST = /(?:^|\.)(?:openstreetmap\.org|osm\.org|maps\.apple\.com|google\.[a-z.]{2,6})$/i;

const N = String.raw`([-+]?\d{1,3}(?:\.\d+)?)(?!\.?\d)`;
const PAIR = String.raw`${N}(?:,[\s+]*|[\s+]+)${N}`;
// The value ends here. `q=10,12+Main+Street` is an address.
const END = String.raw`[\s+]*(?=[).,>"']*$|[&#(/?])`;
const param = (names: string) =>
  new RegExp(String.raw`[?&](?:${names})=(?:loc:)?[\s+]*${PAIR}${END}`, 'i');

// The exact place comes before the center of the view.
const PLACES = [
  new RegExp(`!3d${N}!4d${N}`),
  new RegExp(`[?&]mlat=${N}&mlon=${N}`),
  param('q|query|destination|daddr|coordinate'),
  new RegExp(String.raw`/(?:search|place)/${PAIR}${END}`),
  param('ll|center'),
  new RegExp(`/@${PAIR}`),
  new RegExp(String.raw`#map=[\d.]+/${N}/${N}`),
];

/** The first link in the text. `decode` removes the percent codes of a word. */
export function findLink(text: string, decode: (word: string) => string): string | null {
  const words = text.split(/\s+/).map(decode);
  return words.find((word) => LINK.test(word)) ?? null;
}

/** The position in a link of a known map, or `null`. Works on the device only. */
export function parseMapLink(link: string): LatLng | null {
  if (!KNOWN_HOST.test(HOST.exec(link)?.[0] ?? '')) return null;
  // Directions have many places, and none of them is the one place to open.
  if (link.includes('/dir/')) return null;
  for (const place of PLACES) {
    const match = place.exec(link);
    if (match) return inRange(Number(match[1]), Number(match[2]));
  }
  return null;
}
