import { isLatLng } from '../storage/prefs';
import type { Place } from './types';

const STORAGE_KEY = 'solux:recent:v1';
const MAX_RECENT = 5;

function isPlace(v: unknown): v is Place {
  const p = v as Place | null;
  return (
    typeof p?.id === 'string' &&
    typeof p.name === 'string' &&
    typeof p.detail === 'string' &&
    isLatLng(p.at)
  );
}

/** The list while the storage refuses it. The search box can mount again. */
let unsaved: Place[] | null = null;

/** The last places that the user opened, newest first. */
export function loadRecent(): Place[] {
  if (unsaved) return unsaved;
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '[]');
    return Array.isArray(raw) ? raw.filter(isPlace).slice(0, MAX_RECENT) : [];
  } catch {
    return [];
  }
}

/** Puts `place` in front of the stored list, which another tab can have changed. */
export function addRecent(place: Place): Place[] {
  const next = [place, ...loadRecent().filter((p) => p.id !== place.id)].slice(0, MAX_RECENT);
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    unsaved = null;
  } catch {
    unsaved = next;
  }
  return next;
}

export function clearRecent(): void {
  unsaved = null;
  try {
    localStorage.removeItem(STORAGE_KEY);
  } catch {
    // Storage is blocked, so nothing was stored.
  }
}
