// Photon is an OSM geocoder made for search while the user types.
// https://photon.komoot.io/ - fair use, no uptime guarantee.

import { isLatLng } from '../storage/prefs';
import type { LatLng } from '../types';
import type { Place } from './types';

const ENDPOINT = 'https://photon.komoot.io/api/';

type Texts = Partial<Record<string, string>>;

/** Only the text values. Anything else from the server is not safe to show. */
function textsOf(properties: unknown): Texts {
  return Object.fromEntries(
    Object.entries(properties ?? {}).filter(([, value]) => typeof value === 'string'),
  );
}

function kindLabel(p: Texts): string | undefined {
  // "yes" and "administrative" are OSM bookkeeping and say nothing to a reader.
  const vague = !p.osm_value || p.osm_value === 'yes' || p.osm_value === 'administrative';
  const kind = (vague ? p.type : p.osm_value)?.replaceAll('_', ' ');
  return kind && kind[0].toUpperCase() + kind.slice(1);
}

export function parsePhoton(raw: unknown): Place[] {
  const features = (raw as { features?: unknown } | null)?.features;
  if (!Array.isArray(features)) return [];

  const places = new Map<string, Place>();
  for (const feature of features) {
    const p = textsOf(feature?.properties);
    const position: unknown = feature?.geometry?.coordinates;
    const at = Array.isArray(position) && { lat: position[1], lng: position[0] };
    const name = p.name ?? [p.street, p.housenumber].filter(Boolean).join(' ');
    const osmId: unknown = feature?.properties?.osm_id;
    if (!name || !isLatLng(at) || !(typeof osmId === 'number' || typeof osmId === 'string'))
      continue;

    const id = `osm:${p.osm_type}${osmId}`;
    if (places.has(id)) continue;
    const area = [p.city, p.county, p.state].find((a) => a && a !== name);
    const detail = [kindLabel(p), area, p.country].filter(Boolean).join(', ');
    places.set(id, { id, name, detail, at });
  }
  return [...places.values()];
}

/** `near` puts closer places first. It is rounded to about 1 km for privacy. */
export async function searchPhoton(
  q: string,
  near: LatLng | null,
  signal: AbortSignal,
): Promise<Place[]> {
  const url = new URL(ENDPOINT);
  url.searchParams.set('q', q);
  url.searchParams.set('limit', '6');
  url.searchParams.set('lang', 'en');
  if (near) {
    url.searchParams.set('lat', near.lat.toFixed(2));
    url.searchParams.set('lon', near.lng.toFixed(2));
  }
  const res = await fetch(url.toString(), { signal });
  if (!res.ok) throw new Error(`Photon HTTP ${res.status}`);
  return parsePhoton(await res.json());
}
