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

/** Places added in this tab while storage refused them, newest first. */
let pending: Place[] = [];

function readStored(): Place[] {
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '[]');
    return Array.isArray(raw) ? raw.filter(isPlace).slice(0, MAX_RECENT) : [];
  } catch {
    return [];
  }
}

function merge(front: Place[], back: Place[]): Place[] {
  const seen = new Set(front.map((p) => p.id));
  return [...front, ...back.filter((p) => !seen.has(p.id))].slice(0, MAX_RECENT);
}

/** The last places that the user opened, newest first. */
export function loadRecent(): Place[] {
  return merge(pending, readStored());
}

/** Puts `place` in front of the stored list, which another tab can have changed. */
export function addRecent(place: Place): Place[] {
  const queued = [place, ...pending.filter((p) => p.id !== place.id)].slice(0, MAX_RECENT);
  const next = merge(queued, readStored());
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    pending = [];
  } catch {
    pending = queued;
  }
  return next;
}

export function clearRecent(): void {
  pending = [];
  try {
    localStorage.removeItem(STORAGE_KEY);
  } catch {
    // Storage is blocked, so nothing was stored.
  }
}
