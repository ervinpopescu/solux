import { afterEach, describe, expect, it } from 'vitest';
import { DEFAULT_PREFS, dropPastDate, loadPrefs, savePrefs } from './prefs';
import type { Prefs } from '../types';

afterEach(() => {
  window.localStorage.clear();
});

describe('prefs storage', () => {
  it('returns DEFAULT_PREFS when nothing is stored', () => {
    expect(loadPrefs()).toEqual(DEFAULT_PREFS);
  });

  it('round-trips a valid Prefs object', () => {
    const p: Prefs = {
      pin: { lat: 51.5074, lng: -0.1278 },
      date: '2026-06-14',
    };
    savePrefs(p);
    expect(loadPrefs()).toEqual(p);
  });

  it('returns defaults when the stored JSON is malformed', () => {
    window.localStorage.setItem('solux:prefs:v1', '{not json');
    expect(loadPrefs()).toEqual(DEFAULT_PREFS);
  });

  it('ignores the display mode that older versions stored', () => {
    window.localStorage.setItem(
      'solux:prefs:v1',
      JSON.stringify({ pin: { lat: 1, lng: 2 }, date: '2026-06-14', displayMode: 'popup' }),
    );
    expect(loadPrefs()).toEqual({ pin: { lat: 1, lng: 2 }, date: '2026-06-14' });
  });

  it('drops a pin with non-numeric coordinates', () => {
    window.localStorage.setItem(
      'solux:prefs:v1',
      JSON.stringify({ pin: { lat: 'oops', lng: 0 }, date: '' }),
    );
    expect(loadPrefs().pin).toBeNull();
  });

  it('drops a pin with out-of-range coordinates', () => {
    window.localStorage.setItem(
      'solux:prefs:v1',
      JSON.stringify({ pin: { lat: 999, lng: 999 }, date: '' }),
    );
    expect(loadPrefs().pin).toBeNull();

    window.localStorage.setItem(
      'solux:prefs:v1',
      JSON.stringify({ pin: { lat: -90.1, lng: 0 }, date: '' }),
    );
    expect(loadPrefs().pin).toBeNull();

    window.localStorage.setItem(
      'solux:prefs:v1',
      JSON.stringify({ pin: { lat: 0, lng: 180.1 }, date: '' }),
    );
    expect(loadPrefs().pin).toBeNull();
  });

  it('preserves valid boundary coordinates', () => {
    const boundaryPrefs: Prefs = {
      pin: { lat: -90, lng: 180 },
      date: '',
    };
    savePrefs(boundaryPrefs);
    expect(loadPrefs().pin).toEqual({ lat: -90, lng: 180 });
  });
});

describe('dropPastDate', () => {
  it.each([
    ['2026-12-25', ''], // past: back to "today"
    ['2026-12-26', '2026-12-26'], // today
    ['2027-01-02', '2027-01-02'], // planned
    ['', ''],
    ['soon', ''], // malformed
    ['2099-02-31', ''], // not in the calendar
  ])('%s -> "%s"', (date, expected) => {
    const prefs: Prefs = { ...DEFAULT_PREFS, pin: { lat: 44.4, lng: 26.1 }, date };
    expect(dropPastDate(prefs, '2026-12-26')).toEqual({ ...prefs, date: expected });
  });
});
