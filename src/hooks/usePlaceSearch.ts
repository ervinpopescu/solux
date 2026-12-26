import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { isCoordLike, parseCoords } from '../search/coords';
import type { Place } from '../search/types';
import type { LatLng } from '../types';

const MIN_CHARS = 2;
const TYPING_PAUSE_MS = 250;
const TIMEOUT_MS = 6000;

export type SearchState = {
  /** `enter_only`: suggestions failed, so the user must press Enter to search. */
  status: 'idle' | 'loading' | 'ready' | 'empty' | 'error' | 'enter_only' | 'bad_coords';
  places: Place[];
};

// The search servers are needed only after typing starts, so their code is not
// in the first load.
const searchPhoton = async (q: string, near: LatLng | null, signal: AbortSignal) =>
  (await import('../search/photon')).searchPhoton(q, near, signal);
const searchNominatim = async (q: string, signal: AbortSignal) =>
  (await import('../search/nominatim')).searchNominatim(q, signal);

const IDLE: SearchState = { status: 'idle', places: [] };

function coordPlace(at: LatLng): Place {
  const name = `${at.lat}, ${at.lng}`;
  return { id: `geo:${name}`, name, detail: 'Coordinates', at };
}

/**
 * Suggestions for `query` while the user types. `submit` does an explicit
 * search with the fallback server. `pickFirst` hands over the first result of the
 * open request, unless the query changes first; `null` cancels that. `near` is
 * read when a request starts.
 */
export function usePlaceSearch(
  query: string,
  near: () => LatLng | null,
): SearchState & {
  submit: () => void;
  pickFirst: (onPick: ((place: Place) => void) | null) => void;
} {
  const q = query.trim();
  const [answer, setAnswer] = useState<{ q: string; state: SearchState } | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const pickRef = useRef<((place: Place) => void) | null>(null);

  const coords = useMemo(() => parseCoords(q), [q]);
  const badCoords = !coords && isCoordLike(q);
  const active = q.length >= MIN_CHARS && !coords && !badCoords;

  const run = useCallback(
    async (
      search: (signal: AbortSignal) => Promise<Place[]>,
      onFail: 'error' | 'enter_only',
    ): Promise<void> => {
      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;
      let timer: ReturnType<typeof setTimeout> | undefined;
      const timeout = new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error('timeout')), TIMEOUT_MS);
      });

      let state: SearchState;
      try {
        const places = await Promise.race([search(controller.signal), timeout]);
        state = { status: places.length > 0 ? 'ready' : 'empty', places };
      } catch {
        state = { status: onFail, places: [] };
      } finally {
        clearTimeout(timer);
      }
      // A newer request or a new query owns the box now.
      if (abortRef.current !== controller) return;
      controller.abort();
      setAnswer({ q, state });
      const pick = pickRef.current;
      pickRef.current = null;
      if (state.places.length > 0) pick?.(state.places[0]);
    },
    [q],
  );

  useEffect(() => {
    if (!active) return;
    const timer = setTimeout(
      () => void run((signal) => searchPhoton(q, near(), signal), 'enter_only'),
      TYPING_PAUSE_MS,
    );
    return () => {
      clearTimeout(timer);
      abortRef.current?.abort();
      abortRef.current = null;
      pickRef.current = null;
    };
  }, [active, q, near, run]);

  const submit = useCallback(() => {
    if (!active) return;
    setAnswer(null);
    void run((signal) => searchNominatim(q, signal), 'error');
  }, [active, q, run]);

  let state: SearchState;
  if (coords) state = { status: 'ready', places: [coordPlace(coords)] };
  else if (badCoords) state = { status: 'bad_coords', places: [] };
  else if (!active) state = IDLE;
  else if (answer?.q === q) state = answer.state;
  else state = { status: 'loading', places: [] };

  const pickFirst = useCallback((onPick: ((place: Place) => void) | null) => {
    pickRef.current = onPick;
  }, []);

  return { ...state, submit, pickFirst };
}
