// Photon is an OSM geocoder made for search while the user types.
// https://photon.komoot.io/ - fair use, no uptime guarantee.

import type { LatLng } from '../types';
import type { Place } from './types';

const ENDPOINT = 'https://photon.komoot.io/api/';

type Properties = Partial<
  Record<
    | 'osm_type'
    | 'osm_value'
    | 'type'
    | 'name'
    | 'street'
    | 'housenumber'
    | 'city'
    | 'county'
    | 'state'
    | 'country',
    string
  >
> & { osm_id?: number };

function kindLabel(p: Properties): string | undefined {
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
    const p = (feature?.properties ?? {}) as Properties;
    const [lng, lat] = feature?.geometry?.coordinates ?? [];
    const name = p.name ?? [p.street, p.housenumber].filter(Boolean).join(' ');
    if (!name || !Number.isFinite(lat) || !Number.isFinite(lng)) continue;

    const id = `osm:${p.osm_type}${p.osm_id}`;
    if (places.has(id)) continue;
    const area = [p.city, p.county, p.state].find((a) => a && a !== name);
    const detail = [kindLabel(p), area, p.country].filter(Boolean).join(', ');
    places.set(id, { id, name, detail, at: { lat, lng } });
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
