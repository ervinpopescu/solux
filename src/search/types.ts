import type { LatLng } from '../types';

export type Place = { id: string; name: string; detail: string; at: LatLng };

export type SearchState = {
  status: 'idle' | 'loading' | 'ready' | 'empty' | 'error' | 'bad_coords';
  places: Place[];
};
