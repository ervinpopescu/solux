// ==============================================================================
// Timezone resolution
// ==============================================================================
//
// Maps a lat/lng to an IANA timezone string (e.g. "Europe/London") using a
// compact lossless encoding of tz-lookup's offline 48x24 + quadtree table.
// This avoids any network call while cutting the embedded timezone payload
// roughly in half (both raw and gzipped).
//
// Edge case: out-of-range or NaN coordinates fall back to UTC so the app stays
// usable everywhere. The UI surfaces the fallback explicitly.

import type { LatLng } from '../types';
import { TZ_BITS, TZ_LEAVES, TZ_NAMES, TZ_NODE_COUNT } from './tzData';

export const UTC_FALLBACK = 'UTC';

const ROOT_CELLS = 48 * 24;

let cachedTree: Int32Array | null = null;
let cachedZones: string[] | null = null;

function decodeSym(code: number): number {
  return code > 92 ? code - 36 : code - 35;
}

function ensureTable(): { tree: Int32Array; zones: string[] } {
  if (cachedTree && cachedZones) {
    return { tree: cachedTree, zones: cachedZones };
  }

  const zones = TZ_NAMES.split('\n');
  const tree = new Int32Array(ROOT_CELLS + TZ_NODE_COUNT * 4);

  // Move-to-front table stored in a typed array so leaf decoding allocates
  // nothing and only shifts the small prefix before rank r.
  const mtf = new Uint16Array(zones.length);
  for (let i = 0; i < zones.length; i++) mtf[i] = i;

  let bitCharIdx = 0;
  let bitVal = 0;
  let bitRem = 0;
  const readBit = (): number => {
    if (bitRem === 0) {
      bitVal = decodeSym(TZ_BITS.charCodeAt(bitCharIdx++));
      bitRem = 6;
    }
    const b = bitVal & 1;
    bitVal >>= 1;
    bitRem--;
    return b;
  };

  let leafPos = 0;
  const readLeaf = (): number => {
    const c = decodeSym(TZ_LEAVES.charCodeAt(leafPos++));
    let r = c;
    if (c >= 85) {
      r = 85 + ((c - 85) << 6) + decodeSym(TZ_LEAVES.charCodeAt(leafPos++));
    }
    const z = mtf[r];
    if (r > 0) {
      mtf.copyWithin(1, 0, r);
      mtf[0] = z;
    }
    return z;
  };

  let nextNode = 0;
  const fillNode = (nodeIdx: number): void => {
    const base = ROOT_CELLS + nodeIdx * 4;
    for (let k = 0; k < 4; k++) {
      if (readBit()) {
        const child = nextNode++;
        tree[base + k] = child;
        fillNode(child);
      } else {
        tree[base + k] = -(readLeaf() + 1);
      }
    }
  };

  for (let c = 0; c < ROOT_CELLS; c++) {
    if (readBit()) {
      const child = nextNode++;
      tree[c] = child;
      fillNode(child);
    } else {
      tree[c] = -(readLeaf() + 1);
    }
  }

  cachedTree = tree;
  cachedZones = zones;
  return { tree, zones };
}

/**
 * Resolve the IANA timezone identifier for a coordinate.
 *
 * Returns `'UTC'` for invalid/out-of-range coordinates. The UI is responsible
 * for communicating to the user when this fallback is in effect.
 */
export function ianaZoneFor(latLng: LatLng): string {
  const lat = +latLng.lat;
  const lon = +latLng.lng;
  if (!(lat >= -90 && lat <= 90 && lon >= -180 && lon <= 180)) {
    return UTC_FALLBACK;
  }
  if (lat >= 90) {
    return 'Etc/GMT';
  }

  const { tree, zones } = ensureTable();
  let x = ((180 + lon) * 48) / 360.00000000000006;
  let y = ((90 - lat) * 24) / 180.00000000000003;
  let u = x | 0;
  let v = y | 0;

  let val = tree[v * 48 + u];
  while (val >= 0) {
    x = ((x - u) * 2) % 2;
    y = ((y - v) * 2) % 2;
    u = x | 0;
    v = y | 0;
    val = tree[ROOT_CELLS + val * 4 + v * 2 + u];
  }

  return zones[-val - 1];
}
