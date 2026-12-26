import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { isCoordLike, parseCoords } from './coords';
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

  it.each([
    ['a latitude out of range', feature({ osm_id: 2, name: 'B' }, [10, 95])],
    ['a longitude out of range', feature({ osm_id: 2, name: 'B' }, [181, 10])],
    ['coordinates that are not a list', feature({ osm_id: 2, name: 'B' }, 5)],
    ['coordinates that are text', feature({ osm_id: 2, name: 'B' }, ['10', '20'])],
    ['a name that is not text', feature({ osm_id: 2, name: { en: 'B' } })],
    ['a feature that is not an object', 7],
  ])('drops only the bad entry: %s', (_, bad) => {
    const good = feature({ osm_type: 'N', osm_id: 1, osm_value: 'park', name: 'A' });
    expect(parsePhoton({ features: [bad, good] }).map((p) => p.name)).toEqual(['A']);
  });

  it('ignores details that are not text, and keeps places that have no id', () => {
    const raw = {
      features: [
        feature({ osm_value: 5, name: 'A', city: {}, country: 'Romania' }, [1, 2]),
        feature({ name: 'B' }, [3, 4]),
      ],
    };
    expect(parsePhoton(raw)).toMatchObject([{ name: 'A', detail: 'Romania' }, { name: 'B' }]);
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

describe('parseNominatim with bad positions', () => {
  it.each([
    ['12garbage', '0'],
    ['95', '0'],
    ['0', '-181'],
    ['', '0'],
    [null, '0'],
    [[5], '0'],
  ])('drops lat %j, lon %j', (lat, lon) => {
    const good = { place_id: 1, display_name: 'Good', lat: '1', lon: '2' };
    const bad = { place_id: 2, display_name: 'Bad', lat, lon };
    expect(parseNominatim([bad, 7, null, good]).map((p) => p.name)).toEqual(['Good']);
  });
});

describe('searchNominatim', () => {
  let sentAt: number[];
  let status: number;
  // A fresh copy for each test, because the module remembers the last request.
  let searchNominatim: typeof import('./nominatim').searchNominatim;

  beforeEach(async () => {
    vi.resetModules();
    ({ searchNominatim } = await import('./nominatim'));
    vi.useFakeTimers();
    sentAt = [];
    status = 200;
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        sentAt.push(Date.now());
        return { ok: status === 200, status, json: async () => [] };
      }),
    );
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  const search = (signal = new AbortController().signal) =>
    searchNominatim('x', signal).then(
      () => 'ok',
      (e: Error) => e.message,
    );

  it('sends at most one request each second', async () => {
    const all = Promise.all([search(), search(), search()]);
    await vi.advanceTimersByTimeAsync(5000);
    expect(await all).toEqual(['ok', 'ok', 'ok']);
    expect(sentAt).toHaveLength(3);
    expect(sentAt[1] - sentAt[0]).toBeGreaterThanOrEqual(1000);
    expect(sentAt[2] - sentAt[1]).toBeGreaterThanOrEqual(1000);
  });

  it('does not send a search that was cancelled while it waited', async () => {
    const second = new AbortController();
    const all = Promise.all([search(), search(second.signal)]);
    second.abort();
    await vi.advanceTimersByTimeAsync(5000);
    await all;
    expect(sentAt).toHaveLength(1);
  });

  it('sends nothing for one minute after the server says 429', async () => {
    status = 429;
    expect(await search()).toContain('429');
    status = 200;
    await vi.advanceTimersByTimeAsync(59_000);
    expect(await search()).not.toBe('ok');
    expect(sentAt).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(2000);
    expect(await search()).toBe('ok');
    expect(sentAt).toHaveLength(2);
  });
});

describe('isCoordLike', () => {
  it.each([
    '95, 10',
    '44,4094',
    '44.4094',
    '44.4094, ',
    '95 N 10 E',
    '(95.5, 10.2)',
    'geo:95.5,10.2',
    'lat: 95.5 lng: 10.2',
    '\u221295.5, 10.2',
    'near 44.4094, 26.1050',
    '@44.4094,26.1050,15z',
    'N 95.5, E 10.2',
    '44,4094,26,1050',
    '44\u00b024\'33"N 26\u00b006\'18"E',
  ])('keeps "%s" on the device', (text) => expect(isCoordLike(text)).toBe(true));

  it.each(['London', 'SE1 9SE', 'N1 9', '110 00', '90210', '10 Main Street, 5', 'Route 66', '1st'])(
    'lets "%s" go to the place search',
    (text) => expect(isCoordLike(text)).toBe(false),
  );
});

describe('parseCoords', () => {
  it.each([
    ['44.4094, 26.1050', 44.4094, 26.105],
    ['44.4094 26.1050', 44.4094, 26.105],
    ['44.4094 N, 26.1050 E', 44.4094, 26.105],
    ['44.4094° N, 26.1050° E', 44.4094, 26.105],
    ['33.9 S, 18.4 E', -33.9, 18.4],
    ['-33.9,18.4', -33.9, 18.4],
    ['44.4094; 26.1050', 44.4094, 26.105],
    ['44,4094; 26,1050', 44.4094, 26.105],
    ['44,4094 26,1050', 44.4094, 26.105],
    ['44,4094, 26,1050', 44.4094, 26.105],
    ['33,9 S; 18,4 E', -33.9, 18.4],
    ['44,26', 44, 26],
    ['(44.4094, 26.1050)', 44.4094, 26.105],
    ['geo:44.4094,26.1050', 44.4094, 26.105],
    ['Lat: 44.4094, Lng: 26.1050', 44.4094, 26.105],
    ['\u221233.9, 18.4', -33.9, 18.4],
    ['44.4094\u00ba N, 26.1050\u00ba E', 44.4094, 26.105],
  ])('%s', (text, lat, lng) => expect(parseCoords(text)).toEqual({ lat, lng }));

  it.each([
    '91, 0',
    '0, 181',
    '44,4094,26,1050',
    '95,5; 10,2',
    '10 Main Street 5',
    '2026-12-26',
    '44.4',
    '',
    '-33.9 S, 18.4 E',
  ])('rejects "%s"', (text) => expect(parseCoords(text)).toBeNull());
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
    let list: Place[] = [];
    for (const n of [1, 2, 3, 4, 5, 6, 4]) list = addRecent(list, place(n));
    expect(list).toEqual(loadRecent());
    expect(loadRecent().map((p) => p.name)).toEqual(['P4', 'P6', 'P5', 'P3', 'P2']);
    clearRecent();
    expect(loadRecent()).toEqual([]);
  });

  it('keeps the places in memory when the storage is full', () => {
    const full = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('full', 'QuotaExceededError');
    });
    const list = addRecent(addRecent([], place(1)), place(2));
    full.mockRestore();
    expect(list.map((p) => p.name)).toEqual(['P2', 'P1']);
  });

  it.each(['{bad', '{}', '[{"id":1}]', '[{"id":"a","name":"b","detail":"","at":{"lat":99}}]'])(
    'ignores malformed storage %s',
    (raw) => {
      localStorage.setItem('solux:recent:v1', raw);
      expect(loadRecent()).toEqual([]);
    },
  );
});
