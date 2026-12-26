// Place search: suggestions while the user types, the last places, pasted
// coordinates, and the current location.

import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react';
import { usePlaceSearch, type SearchState } from '../hooks/usePlaceSearch';
import { addRecent, clearRecent, loadRecent } from '../search/recent';
import type { Place } from '../search/types';
import type { LatLng } from '../types';
import styles from './SearchBox.module.css';

const GEO_SUPPORTED = typeof navigator !== 'undefined' && 'geolocation' in navigator;

const STATUS_TEXT: Partial<Record<SearchState['status'], string>> = {
  loading: 'Searching…',
  empty: 'No places found',
  error: 'Search failed. Try again in one minute.',
  bad_coords: 'These are not valid coordinates. Example: 44.4094, 26.1050',
  enter_only: 'Suggestions are not available. Press Enter to search with Nominatim.',
};

type Props = {
  onPin: (latLng: LatLng) => void;
  /** Center of a close map view, so nearby places come first. Must be stable. */
  near: () => LatLng | null;
};

type GeoState = 'idle' | 'loading' | 'error';

export default function SearchBox({ onPin, near }: Props) {
  const listId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const [text, setText] = useState('');
  // False after a place is chosen: its name in the box is not a new search.
  const [searching, setSearching] = useState(false);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const [recent, setRecent] = useState(loadRecent);
  const [geoState, setGeoState] = useState<GeoState>('idle');

  const { status, places, submit, pickFirst } = usePlaceSearch(searching ? text : '', near);
  const showRecent = text.trim() === '';
  const shown = showRecent ? recent : places;
  const statusText = STATUS_TEXT[status];
  const expanded = open && (shown.length > 0 || statusText !== undefined);

  useEffect(() => {
    if (active < 0) return;
    document.getElementById(`${listId}-${active}`)?.scrollIntoView({ block: 'nearest' });
  }, [active, listId]);

  const close = () => {
    setOpen(false);
    setActive(-1);
    pickFirst(null);
  };

  const choose = (place: Place) => {
    setText(place.name);
    setSearching(false);
    close();
    setRecent(addRecent(recent, place));
    onPin(place.at);
  };

  const edit = (next: string) => {
    setGeoState((s) => (s === 'error' ? 'idle' : s));
    setText(next);
    setSearching(true);
    setOpen(true);
    setActive(-1);
  };

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      if (shown.length === 0) return;
      e.preventDefault();
      setOpen(true);
      const step = e.key === 'ArrowDown' ? 1 : -1;
      setActive((i) =>
        i < 0 && step < 0 ? shown.length - 1 : (i + step + shown.length) % shown.length,
      );
    } else if (e.key === 'Escape') {
      e.preventDefault();
      close();
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (expanded && active >= 0) choose(shown[active]);
      else if (showRecent || !searching) return;
      else if (places.length > 0) choose(places[0]);
      else if (status === 'loading') pickFirst(choose);
      else if (status === 'enter_only' || status === 'error') {
        setOpen(true);
        submit();
      }
    }
  };

  const locate = () => {
    setGeoState('loading');
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setGeoState('idle');
        onPin({ lat: pos.coords.latitude, lng: pos.coords.longitude });
      },
      () => setGeoState('error'),
      { enableHighAccuracy: true, timeout: 10_000 },
    );
  };

  return (
    <div className={styles.wrap}>
      <div
        className={styles.inputWrap}
        onBlur={(e) => {
          pickFirst(null);
          if (!e.currentTarget.contains(e.relatedTarget as Node | null)) close();
        }}
      >
        <input
          ref={inputRef}
          type="text"
          inputMode="search"
          enterKeyHint="search"
          autoComplete="off"
          placeholder="Search place or coordinates"
          value={text}
          onChange={(e) => edit(e.target.value)}
          onFocus={() => setOpen(true)}
          onClick={() => setOpen(true)}
          onKeyDown={onKeyDown}
          className={styles.input}
          role="combobox"
          aria-label="Search for a place"
          aria-autocomplete="list"
          aria-expanded={expanded}
          aria-controls={listId}
          aria-activedescendant={expanded && active >= 0 ? `${listId}-${active}` : undefined}
        />
        {text !== '' && (
          <button
            type="button"
            className={styles.clear}
            aria-label="Clear search"
            onClick={() => {
              edit('');
              inputRef.current?.focus();
            }}
          >
            ×
          </button>
        )}
        {open && (
          // Keep the focus in the box while the user presses in the list.
          <div className={styles.dropdown} onMouseDown={(e) => e.preventDefault()}>
            {showRecent && recent.length > 0 && (
              <div className={styles.recentHead}>
                <span>Recent</span>
                <button
                  type="button"
                  aria-label="Clear recent places"
                  onClick={() => {
                    clearRecent();
                    setRecent([]);
                  }}
                >
                  Clear
                </button>
              </div>
            )}
            <ul id={listId} role="listbox" aria-label="Places" className={styles.list}>
              {shown.map((place, i) => (
                <li
                  key={place.id}
                  id={`${listId}-${i}`}
                  role="option"
                  aria-selected={i === active}
                  className={styles.option}
                  onClick={() => choose(place)}
                >
                  <span className={styles.name}>{place.name}</span>
                  {place.detail && <span className={styles.detail}>{place.detail}</span>}
                </li>
              ))}
            </ul>
            {!showRecent && statusText && (
              <p className={styles.status} role="status">
                {statusText}
              </p>
            )}
            <p className={styles.credit}>
              Place search sends your text and the approximate map position to Photon. Coordinates
              stay on this device. Data © OpenStreetMap
            </p>
          </div>
        )}
      </div>
      {GEO_SUPPORTED && (
        <button
          type="button"
          className={styles.geoBtn + (geoState === 'error' ? ' ' + styles.geoBtnError : '')}
          onClick={locate}
          disabled={geoState === 'loading'}
          aria-label="Use my current location"
          title="Use my current location"
        >
          {geoState === 'loading' ? (
            <span className={styles.geoSpinner} aria-hidden="true" />
          ) : (
            <svg
              xmlns="http://www.w3.org/2000/svg"
              width="18"
              height="18"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <circle cx="12" cy="12" r="7" />
              <line x1="12" y1="2" x2="12" y2="5" />
              <line x1="12" y1="19" x2="12" y2="22" />
              <line x1="2" y1="12" x2="5" y2="12" />
              <line x1="19" y1="12" x2="22" y2="12" />
            </svg>
          )}
        </button>
      )}
      {geoState === 'error' && (
        <p className={styles.geoError} role="status">
          Location is not available. Check the browser permission.
        </p>
      )}
    </div>
  );
}
