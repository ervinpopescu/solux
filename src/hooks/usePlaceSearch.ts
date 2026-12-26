import { useCallback, useEffect, useRef, useState } from 'react';
import type { Place, SearchState } from '../search/types';
import type { LatLng } from '../types';

const MIN_CHARS = 2;
const TYPING_PAUSE_MS = 250;
const TIMEOUT_MS = 6000;

const IDLE: SearchState = { status: 'idle', places: [] };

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

  const active = q.length >= MIN_CHARS;

  const run = useCallback(
    async (server: 'photon' | 'nominatim', onFail: 'error' | 'enter_only'): Promise<void> => {
      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;
      let timer: ReturnType<typeof setTimeout> | undefined;
      const timeout = new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error('timeout')), TIMEOUT_MS);
      });

      let state: SearchState;
      try {
        // Needed only after typing starts, so it is not in the first load.
        const search = import('../search/lookup').then(({ lookup }) =>
          lookup(server, q, near(), controller.signal),
        );
        state = await Promise.race([search, timeout]);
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
    [q, near],
  );

  useEffect(() => {
    if (!active) return;
    const timer = setTimeout(() => void run('photon', 'enter_only'), TYPING_PAUSE_MS);
    return () => {
      clearTimeout(timer);
      abortRef.current?.abort();
      abortRef.current = null;
      pickRef.current = null;
    };
  }, [active, run]);

  const submit = useCallback(() => {
    if (!active) return;
    setAnswer(null);
    void run('nominatim', 'error');
  }, [active, run]);

  let state: SearchState;
  if (!active) state = IDLE;
  else if (answer?.q === q) state = answer.state;
  else state = { status: 'loading', places: [] };

  const pickFirst = useCallback((onPick: ((place: Place) => void) | null) => {
    pickRef.current = onPick;
  }, []);

  return { ...state, submit, pickFirst };
}
