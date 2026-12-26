// The fallback when Photon does not answer. The Nominatim usage policy forbids
// search while the user types, so call this only for an explicit search.
// https://operations.osmfoundation.org/policies/nominatim/

import { isLatLng } from '../storage/prefs';
import type { Place } from './types';

const ENDPOINT = 'https://nominatim.openstreetmap.org/search';
/** The policy permits one request each second. */
const GAP_MS = 1000;
/** How long to send nothing after the server says "too many requests". */
const PAUSE_MS = 60_000;

const toNumber = (v: unknown) => (typeof v === 'string' && v.trim() ? Number(v) : NaN);

export function parseNominatim(raw: unknown): Place[] {
  if (!Array.isArray(raw)) return [];
  const places: Place[] = [];
  for (const hit of raw) {
    const at = { lat: toNumber(hit?.lat), lng: toNumber(hit?.lon) };
    if (typeof hit?.display_name !== 'string' || !isLatLng(at)) continue;
    const [name, ...area] = hit.display_name.split(',').map((s: string) => s.trim());
    places.push({
      id: `nominatim:${hit.place_id}`,
      name,
      detail: area.join(', '),
      at,
    });
  }
  return places;
}

let nextSlot = 0;
let pausedUntil = 0;

/** Waits for the next free second. Each caller takes its own second. */
async function waitForSlot(): Promise<void> {
  const now = Date.now();
  const slot = Math.max(now, nextSlot);
  nextSlot = slot + GAP_MS;
  if (slot > now) await new Promise((resolve) => setTimeout(resolve, slot - now));
}

export async function searchNominatim(q: string, signal: AbortSignal): Promise<Place[]> {
  await waitForSlot();
  signal.throwIfAborted();
  if (Date.now() < pausedUntil) throw new Error('Nominatim is paused');
  const url = new URL(ENDPOINT);
  url.searchParams.set('q', q);
  url.searchParams.set('format', 'json');
  url.searchParams.set('limit', '6');
  // Identifies the app, as the policy asks. See .env.example.
  const contact = import.meta.env.VITE_NOMINATIM_CONTACT as string | undefined;
  if (contact) url.searchParams.set('email', contact);
  const res = await fetch(url.toString(), { signal });
  if (res.status === 429) pausedUntil = Date.now() + PAUSE_MS;
  if (!res.ok) throw new Error(`Nominatim HTTP ${res.status}`);
  return parseNominatim(await res.json());
}
