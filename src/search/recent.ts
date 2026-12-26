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

/** The last places that the user opened, newest first. */
export function loadRecent(): Place[] {
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '[]');
    return Array.isArray(raw) ? raw.filter(isPlace).slice(0, MAX_RECENT) : [];
  } catch {
    return [];
  }
}

/** `recent` with `place` in front. The caller keeps the list if storage fails. */
export function addRecent(recent: Place[], place: Place): Place[] {
  const next = [place, ...recent.filter((p) => p.id !== place.id)].slice(0, MAX_RECENT);
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Storage is full or blocked. The search still works.
  }
  return next;
}

export function clearRecent(): void {
  try {
    localStorage.removeItem(STORAGE_KEY);
  } catch {
    // Storage is blocked, so nothing was stored.
  }
}
