// The fallback when Photon does not answer. The Nominatim usage policy forbids
// search while the user types, so call this only for an explicit search.
// https://operations.osmfoundation.org/policies/nominatim/

import type { Place } from './types';

const ENDPOINT = 'https://nominatim.openstreetmap.org/search';

export function parseNominatim(raw: unknown): Place[] {
  if (!Array.isArray(raw)) return [];
  const places: Place[] = [];
  for (const hit of raw) {
    const lat = parseFloat(hit?.lat);
    const lng = parseFloat(hit?.lon);
    if (typeof hit?.display_name !== 'string' || !Number.isFinite(lat) || !Number.isFinite(lng)) {
      continue;
    }
    const [name, ...area] = hit.display_name.split(',').map((s: string) => s.trim());
    places.push({
      id: `nominatim:${hit.place_id}`,
      name,
      detail: area.join(', '),
      at: { lat, lng },
    });
  }
  return places;
}

export async function searchNominatim(q: string, signal: AbortSignal): Promise<Place[]> {
  const url = new URL(ENDPOINT);
  url.searchParams.set('q', q);
  url.searchParams.set('format', 'json');
  url.searchParams.set('limit', '6');
  // Identifies the app, as the policy asks. See .env.example.
  const contact = import.meta.env.VITE_NOMINATIM_CONTACT as string | undefined;
  if (contact) url.searchParams.set('email', contact);
  const res = await fetch(url.toString(), { signal });
  if (!res.ok) throw new Error(`Nominatim HTTP ${res.status}`);
  return parseNominatim(await res.json());
}
