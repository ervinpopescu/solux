import type { LatLng } from '../types';

export type Place = { id: string; name: string; detail: string; at: LatLng };

export type SearchState = {
  /** `enter_only`: suggestions failed, so the user must press Enter to search. */
  status: 'idle' | 'loading' | 'ready' | 'empty' | 'error' | 'enter_only' | 'bad_coords';
  places: Place[];
};
