import { afterEach, describe, expect, it, vi } from 'vitest';
import { parseCoords } from './coords';
import { parseNominatim } from './nominatim';
import { parsePhoton, searchPhoton } from './photon';
import { addRecent, clearRecent, loadRecent } from './recent';
import type { Place } from './types';

const feature = (properties: Record<string, unknown>, coordinates: unknown = [25.59, 45.64]) => ({
  type: 'Feature',
  properties,
  geometry: { type: 'Point', coordinates },
});

describe('parsePhoton', () => {
  it('reads the name, the kind, the area and the position', () => {
    const raw = {
      features: [
        feature({
          osm_type: 'N',
          osm_id: 7,
          osm_value: 'viewpoint',
          name: 'Belvedere',
          city: 'Brasov',
          country: 'Romania',
        }),
      ],
    };
    expect(parsePhoton(raw)).toEqual([
      {
        id: 'osm:N7',
        name: 'Belvedere',
        detail: 'Viewpoint, Brasov, Romania',
        at: { lat: 45.64, lng: 25.59 },
      },
    ]);
  });

  it('uses the address when there is no name, and leaves out missing parts', () => {
    const raw = {
      features: [
        feature({
          osm_type: 'W',
          osm_id: 8,
          osm_value: 'yes',
          type: 'house',
          street: 'Strada Lunga',
          housenumber: '5',
          country: 'Romania',
        }),
      ],
    };
    expect(parsePhoton(raw)[0]).toMatchObject({
      name: 'Strada Lunga 5',
      detail: 'House, Romania',
    });
  });

  it('does not repeat the city in its own detail', () => {
    const raw = {
      features: [
        feature({
          osm_type: 'R',
          osm_id: 9,
          osm_value: 'city',
          name: 'Brasov',
          city: 'Brasov',
          county: 'Brasov',
          country: 'Romania',
        }),
      ],
    };
    expect(parsePhoton(raw)[0].detail).toBe('City, Romania');
  });

  it('drops duplicates and entries with no name or no position', () => {
    const good = feature({ osm_type: 'N', osm_id: 1, osm_value: 'park', name: 'A' });
    const raw = {
      features: [
        good,
        good,
        feature({ osm_type: 'N', osm_id: 2, osm_value: 'park' }),
        feature({ osm_type: 'N', osm_id: 3, name: 'B' }, ['x', 1]),
        null,
      ],
    };
    expect(parsePhoton(raw)).toHaveLength(1);
  });

  it.each([null, {}, { features: 'x' }, []])('gives nothing for a malformed body %#', (raw) => {
    expect(parsePhoton(raw)).toEqual([]);
  });
});

describe('searchPhoton', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('sends a rounded position, and rejects on an HTTP error', async () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: false, status: 429 });
    vi.stubGlobal('fetch', fetchMock);
    const search = searchPhoton(
      'lac',
      { lat: 44.43219, lng: 26.10626 },
      new AbortController().signal,
    );
    await expect(search).rejects.toThrow('429');
    const url = new URL(String(fetchMock.mock.calls[0][0]));
    expect(url.origin + url.pathname).toBe('https://photon.komoot.io/api/');
    expect(url.searchParams.get('lat')).toBe('44.43');
    expect(url.searchParams.get('lon')).toBe('26.11');
  });
});

describe('parseNominatim', () => {
  it('splits the long address into a name and an area', () => {
    const raw = [
      { place_id: 1, display_name: 'London, Greater London, England', lat: '51.5', lon: '-0.12' },
      { place_id: 2, display_name: 'Bad', lat: 'x', lon: '0' },
    ];
    expect(parseNominatim(raw)).toEqual([
      {
        id: 'nominatim:1',
        name: 'London',
        detail: 'Greater London, England',
        at: { lat: 51.5, lng: -0.12 },
      },
    ]);
  });
});

describe('parseCoords', () => {
  it.each([
    ['44.4094, 26.1050', 44.4094, 26.105],
    ['44.4094 26.1050', 44.4094, 26.105],
    ['44.4094 N, 26.1050 E', 44.4094, 26.105],
    ['44.4094° N, 26.1050° E', 44.4094, 26.105],
    ['33.9 S, 18.4 E', -33.9, 18.4],
    ['-33.9,18.4', -33.9, 18.4],
  ])('%s', (text, lat, lng) => expect(parseCoords(text)).toEqual({ lat, lng }));

  it.each(['91, 0', '0, 181', '10 Main Street 5', '2026-12-26', '44.4', '', '-33.9 S, 18.4 E'])(
    'rejects "%s"',
    (text) => expect(parseCoords(text)).toBeNull(),
  );
});

describe('recent places', () => {
  afterEach(() => localStorage.clear());
  const place = (n: number): Place => ({
    id: `osm:N${n}`,
    name: `P${n}`,
    detail: '',
    at: { lat: n, lng: n },
  });

  it('keeps the last 5, newest first, with no duplicates', () => {
    for (let n = 1; n <= 6; n++) addRecent(place(n));
    addRecent(place(4));
    expect(loadRecent().map((p) => p.name)).toEqual(['P4', 'P6', 'P5', 'P3', 'P2']);
    clearRecent();
    expect(loadRecent()).toEqual([]);
  });

  it.each(['{bad', '{}', '[{"id":1}]', '[{"id":"a","name":"b","detail":"","at":{"lat":99}}]'])(
    'ignores malformed storage %s',
    (raw) => {
      localStorage.setItem('solux:recent:v1', raw);
      expect(loadRecent()).toEqual([]);
    },
  );
});
