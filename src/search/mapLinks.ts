import type { LatLng } from '../types';
import { inRange } from './range';

// Non-hierarchical URI schemes without `//`. Special schemes (`http:`, `https:`,
// `ftp:`, `ws:`, `wss:`) always yield a non-empty `url.hostname`.
const URI_SCHEMES = new Set([
  'geo:',
  'mailto:',
  'tel:',
  'sms:',
  'file:',
  'data:',
  'javascript:',
  'about:',
  'blob:',
  'urn:',
]);

const BARE_TLD = /\.(?:[a-z]{2,}|xn--[a-z0-9-]+)$/;
const KNOWN_HOST = /(?:^|\.)(?:openstreetmap\.org|osm\.org|maps\.apple\.com|google\.[a-z.]{2,6})$/i;
const MALFORMED_LINK = /^(?:[a-z][a-z\d+.-]*:\/\/|(?:https?|ftp|wss?):\S)/i;

const N = String.raw`([-+]?\d{1,3}(?:\.\d+)?)(?!\.?\d)`;
const PAIR = String.raw`${N}(?:,[\s+]*|[\s+]+)${N}`;
// The value ends here. `q=10,12+Main+Street` is an address.
const END = String.raw`[\s+]*(?=[).,>"']*$|[&#(/?])`;
const param = (names: string) =>
  new RegExp(String.raw`[?&](?:${names})=(?:loc:)?[\s+]*${PAIR}${END}`, 'i');

// The exact place comes before the center of the view.
const PLACES: ReadonlyArray<readonly ['pathname' | 'search' | 'hash', RegExp]> = [
  ['pathname', new RegExp(`!3d${N}!4d${N}`)],
  ['search', new RegExp(`[?&]mlat=${N}&mlon=${N}`)],
  ['search', param('q|query|destination|daddr|coordinate')],
  ['pathname', new RegExp(String.raw`/(?:search|place)/${PAIR}${END}`)],
  ['search', param('ll|center')],
  ['pathname', new RegExp(`/@${PAIR}`)],
  ['hash', new RegExp(String.raw`#map=[\d.]+/${N}/${N}`)],
];

// Structural URL delimiters that must not be split across encoded and open layers.
const DELIM = /[:/?#@]/;

export type FoundLink = { url: URL | null };

function parseLinkToken(token: string): FoundLink | null {
  const clean = token.replace(/^[<("'[]+|[>)"'\],.;!?]+$/g, '');
  if (!clean) return null;

  try {
    const url = new URL(clean);
    const rest = clean.slice(url.protocol.length);
    const isLink =
      url.hostname !== '' ||
      rest.startsWith('//') ||
      (URI_SCHEMES.has(url.protocol) && (url.protocol === 'geo:' || rest !== '')) ||
      url.search !== '' ||
      url.pathname.includes('=');
    // `host.tld:8080/path` parses with `host.tld:` as the scheme; fall through
    // so `https://` parses its real hostname.
    if (isLink && (url.hostname !== '' || !/^\d+(?:[/?#]|$)/.test(rest))) {
      // Never trust a host when userinfo precedes `@` (spoofed or mixed-encoding URL).
      return url.username || url.password ? { url: null } : { url };
    }
  } catch {
    // A malformed link stays on the device without trusting any decoded host.
    if (MALFORMED_LINK.test(clean)) return { url: null };
  }

  try {
    const url = new URL(`https://${clean}`);
    const isWww = url.hostname.startsWith('www.') && url.hostname.length > 4;
    if (isWww || (/[/?#]/.test(clean) && BARE_TLD.test(url.hostname))) {
      return url.username || url.password ? { url: null } : { url };
    }
  } catch {
    // Not a bare link.
  }

  return null;
}

/** Parses one whitespace-free token as a URL if it is a link, or `null`. */
export function parseLink(token: string): URL | null {
  return parseLinkToken(token)?.url ?? null;
}

/**
 * The first link in the text. Parses each original token first so percent codes
 * inside userinfo or paths cannot rewrite the URL structure; always runs the
 * decode loop to catch mixed-encoding links, but only trusts the host when the
 * link was either fully open or uniformly encoded as a whole.
 */
export function findLink(text: string, decodeOnce: (word: string) => string): FoundLink | null {
  for (const word of text.split(/\s+/)) {
    const direct = parseLinkToken(word);
    if (direct) return direct;
    let mixed = DELIM.test(word);
    let cur = word;
    for (;;) {
      const next = decodeOnce(cur);
      if (next === cur) break;
      const decoded = parseLinkToken(next);
      if (decoded) return mixed ? { url: null } : decoded;
      if (DELIM.test(next)) mixed = true;
      cur = next;
    }
  }
  return null;
}

/** Decodes percent-encoded value characters without turning `%2F`/`%3F`/`%23`/`%26`/`%3D` into delimiters. */
const decodeValues = (part: string, decode: (text: string) => string) =>
  part.replace(/(?:%(?!2[36f]|3[df])[\da-f]{2})+/gi, decode);

/** The position in a link of a known map, or `null`. Works on the device only. */
export function parseMapLink(link: URL, decode: (text: string) => string): LatLng | null {
  if (!KNOWN_HOST.test(link.hostname)) return null;
  // Directions have many places, and none of them is the one place to open.
  if (link.pathname.includes('/dir/')) return null;
  const parts = {
    pathname: decodeValues(link.pathname, decode),
    search: decodeValues(link.search, decode),
    hash: decodeValues(link.hash, decode),
  };
  for (const [part, place] of PLACES) {
    const match = place.exec(parts[part]);
    if (match) return inRange(Number(match[1]), Number(match[2]));
  }
  return null;
}
