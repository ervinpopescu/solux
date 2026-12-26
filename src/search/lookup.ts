import type { LatLng } from '../types';
import { isCoordLike, parseCoords } from './coords';
import { searchNominatim } from './nominatim';
import { searchPhoton } from './photon';
import type { Place, SearchState } from './types';

/** Finds places for `q`. Text that looks like coordinates never goes to a server. */
export async function lookup(
  server: 'photon' | 'nominatim',
  q: string,
  near: LatLng | null,
  signal: AbortSignal,
): Promise<SearchState> {
  const at = parseCoords(q);
  if (at) {
    const name = `${at.lat}, ${at.lng}`;
    const place: Place = { id: `geo:${name}`, name, detail: 'Coordinates', at };
    return { status: 'ready', places: [place] };
  }
  if (isCoordLike(q)) return { status: 'bad_coords', places: [] };

  const places = await (server === 'photon'
    ? searchPhoton(q, near, signal)
    : searchNominatim(q, signal));
  return { status: places.length > 0 ? 'ready' : 'empty', places };
}
