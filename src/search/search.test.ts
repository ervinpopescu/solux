import { afterEach, describe, expect, it, vi } from 'vitest';
import { isCoordLike, parseCoords } from './coords';
import { lookup } from './lookup';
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
    ['an id that is an object', feature({ osm_id: {}, name: 'B' })],
    ['an id that has no text form', feature({ osm_id: Object.create(null), name: 'B' })],
    ['no id', feature({ name: 'B' })],
  ])('drops only the bad entry: %s', (_, bad) => {
    const good = feature({ osm_type: 'N', osm_id: 1, osm_value: 'park', name: 'A' });
    expect(parsePhoton({ features: [bad, good] }).map((p) => p.name)).toEqual(['A']);
  });

  it('ignores details that are not text', () => {
    const raw = {
      features: [feature({ osm_id: 1, osm_value: 5, name: 'A', city: {}, country: 'Romania' })],
    };
    expect(parsePhoton(raw)).toMatchObject([{ name: 'A', detail: 'Romania' }]);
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

describe('lookup', () => {
  afterEach(() => vi.unstubAllGlobals());

  it.each([
    ['geo:44.4,26.1?z=12', 'ready'],
    ['geo:95,10?z=12', 'bad_coords'],
    ['https://maps.google.com/?q=44%2C26', 'ready'],
    ['https:maps.google.com/?q=44,26', 'ready'],
    ['https://maps.app.goo.gl/AbCdEf123', 'bad_coords'],
    ['https:example.com', 'bad_coords'],
    ['  HTTPS:EXAMPLE.COM  ', 'bad_coords'],
    ['www.example.com', 'bad_coords'],
    ['https://maps.google.com@example.org/?q=44,26', 'bad_coords'],
    ['https://%23@example.org/secret', 'bad_coords'],
    ['https://maps.google.com%2F@example.org/?q=44,26', 'bad_coords'],
    ['https://maps.google.com%3F@example.org/?q=44,26', 'bad_coords'],
    ['https://maps.google.com%23@example.org/?q=44,26', 'bad_coords'],
    ['https://maps.google.com%5C@example.org/?q=44,26', 'bad_coords'],
    ['https://maps.google.com%40example.org/?q=44,26', 'bad_coords'],
    ['https://maps.google.com%2F%40example.org/?q=44,26', 'bad_coords'],
    ['https%3A%2F%2F%2523%40example.org%2Fsecret', 'bad_coords'],
    ['https%3A%2F%2Fmaps.google.com%252F%40example.org%2F%3Fq%3D44%2C26', 'bad_coords'],
  ])('answers "%s" on the device', async (q, status) => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    const answer = await lookup(q, null, new AbortController().signal);
    expect(answer.status).toBe(status);
    expect(fetchMock).not.toHaveBeenCalled();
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
    'latitude 44.4094 and longitude 26.1050',
    '44.4 north, 26.1 east',
    '44.4094%2C26.1050',
    'https://www.openstreetmap.org/#map=12/44.4094/26.1050',
    'https://maps.example/place/Park/data=!3d44.4094!4d26.1050',
    '44,4094 si 26,1050',
    'geo:95,10?z=12',
    'geo:44.4',
    'geo:Bucharest',
    'geo:0,0?q=44.4,26.1',
    'N 95.5, E 10.2',
    '44,4094,26,1050',
    '44\u00b024\'33"N 26\u00b006\'18"E',
    'https://maps.app.goo.gl/AbCdEf123',
    'https%3A%2F%2Fmaps.app.goo.gl%2FAbCdEf123',
    'https:example.com',
    'http:example.com/path',
    'HTTPS:EXAMPLE.COM',
    'HTTP://EXAMPLE.COM/map',
    '  https:example.com  ',
    'Meet here: https:example.com at 5',
    'See (https://example.com/map) soon',
    'www.example.com',
    'WWW.EXAMPLE.COM',
    'Meet here: www.example.com/map',
    'mailto:user@example.com',
    'ftp:example.com/file',
    'https://maps.google.com@example.org/?q=44,26',
    'https://%23@example.org/secret',
    'https://%2F@example.org/secret',
    'https://%3F@example.org/secret',
    'https://%5C@example.org/secret',
    'https://user%3Apass%231@example.org/secret',
    'https:%23@example.org/secret',
    'https://maps.google.com%2F@example.org/?q=44,26',
    'https://maps.google.com%2F%40example.org/?q=44,26',
    'https%3A%2F%2F%2523%40example.org%2Fsecret',
    'https%3A%2F%2Fmaps.google.com%252F%40example.org%2F%3Fq%3D44%2C26',
    'https%3A%2F%2Fexample.org/secret',
    'See https%3A%2F%2Fexample.org/secret soon',
    'https%3A%2F%2Fexample.org%2Fsecret@maps.google.com/?q=44,26',
    'example.com/?at=44,26',
    'maps.google.com?q=Bucharest',
    'google.navigation:q=44,26',
    'https://www.google.com/maps/dir/44,26/45,27/@44.5,26.5,9z',
    'https://maps.google.com/?q=95,10',
    '44%2C',
    'Point 95\u00b0 N, 10\u00b0 E',
    'Point 95 degrees north, 10 degrees east',
    "Point 44\u00b061'N 26\u00b006'E",
    'View from 44\u00b0 to 26\u00b0',
    'Point 44 24.5 N, 26 6.3 E',
    '44 24 33 N 26 06 18 E',
  ])('keeps "%s" on the device', (text) => expect(isCoordLike(text)).toBe(true));

  it.each([
    'London',
    'SE1 9SE',
    'N1 9',
    '110 00',
    '90210',
    '10 Main Street, 5',
    'Route 66',
    '1st',
    'Strada Lunga 10,12,14',
    'Studio 5.1',
    '010 01',
    '12:30',
    '12 Main Street',
    'km 12.5',
    '360\u00b0 Restaurant',
    '100 N 200 E, Provo',
    'St.Gallen',
    '100% Bio',
    'Hotel: North 5',
    'Str. Lunga 5/7',
    'Berlin: Mitte',
    'S:t Eriksplan',
    'Cafe:Mitte',
    'foo:bar',
    '50% Cafe',
    'C# Bar',
    'Main St #4',
    'Hotel%20North%205',
    'Berlin 44.5 east 10',
  ])('lets "%s" go to the place search', (text) => expect(isCoordLike(text)).toBe(false));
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
    ['geo:44.4,26.1?z=12', 44.4, 26.1],
    ['geo:44.4,26.1;u=35', 44.4, 26.1],
    ['GEO:-33.9,18.4,120;crs=wgs84', -33.9, 18.4],
    ['geo:44,4;26,1', 44.4, 26.1],
    ['Lat: 44.4094, Lng: 26.1050', 44.4094, 26.105],
    ['lat 44.4094 long 26.1050', 44.4094, 26.105],
    ['\u221233.9, 18.4', -33.9, 18.4],
    ['44.4094\u00ba N, 26.1050\u00ba E', 44.4094, 26.105],
    ['44 N 26 E', 44, 26],
    ['44\u00b0 26\u00b0', 44, 26],
    ['lat 44 lng 26', 44, 26],
    ['44%2C26', 44, 26],
    ['44,4 north and 26,1 east', 44.4, 26.1],
    ['Park - 33.9 S, 18.4 E, near the gate', -33.9, 18.4],
    ['The point 26.1 E / 44.4 N', 44.4, 26.1],
    ['Go to N 44.4 E 26.1 South Street', 44.4, 26.1],
    ['Berlin N44.4E26.1', 44.4, 26.1],
    ['Point 44 degrees 30 minutes north, 26 degrees 15 minutes west', 44.5, -26.25],
    ['Meeting point: 44\u00b024\u203236\u2033N 26\u00b006\u203218\u2033E', 44.41, 26.105],
    ['44\u00b024\'36"N 26\u00b006\'18"E', 44.41, 26.105],
    ['44\u00b024\'33"N 26\u00b006\'18"E', 44.409167, 26.105],
    ["N44\u00b024.6' W26\u00b06.3'", 44.41, -26.105],
    ['https://www.openstreetmap.org/#map=12/44.4094/26', 44.4094, 26],
    ['https://www.openstreetmap.org/?mlat=44.41&mlon=26.1#map=5/10/20', 44.41, 26.1],
    ['https://maps.google.com/?q=44%2C26', 44, 26],
    ['https%3A%2F%2Fmaps.google.com%2F%3Fq%3D44%2C26', 44, 26],
    ['https://maps.google.com/?ll=1,2&q=loc:44.4+26.1', 44.4, 26.1],
    ['https://www.google.com/maps/@44.4094,26.105,15z', 44.4094, 26.105],
    ['https://www.google.ro/maps/search/44.4094,+26.105?entry=tts', 44.4094, 26.105],
    ['https://www.google.co.uk/maps/place/Park/@1,2,17z/data=!3d44.41!4d-26.1!16s', 44.41, -26.1],
    ['Meet here: https://maps.apple.com/?ll=44.41,26.1&q=Park at 5', 44.41, 26.1],
  ])('%s', (text, lat, lng) => expect(parseCoords(text)).toEqual({ lat, lng }));

  it.each([
    '91, 0',
    '0, 181',
    '44,4094,26,1050',
    '95,5; 10,2',
    'geo:95,10?z=12',
    'geo:0,0?q=Bucharest',
    '10 Main Street 5',
    '010 01',
    '-33 18',
    '12:30',
    'https://maps.google.com/?q=10,12+Main+Street',
    'https://maps.google.com@example.org/?q=44,26',
    'maps.google.com@example.org/?q=44,26',
    'https://maps.google.com%2F@example.org/?q=44,26',
    'https://maps.google.com%3F@example.org/?q=44,26',
    'https://maps.google.com%23@example.org/?q=44,26',
    'https://maps.google.com%5C@example.org/?q=44,26',
    'https://maps.google.com%40example.org/?q=44,26',
    'https://maps.google.com%2F%40example.org/?q=44,26',
    'maps.google.com%2F@example.org/?q=44,26',
    'https%3A%2F%2Fmaps.google.com%252F%40example.org%2F%3Fq%3D44%2C26',
    'https%3A%2F%2Fexample.org%2Fsecret@maps.google.com/?q=44,26',
    'https://example.com/?q=44,26',
    'https://www.google.com/maps/dir/44,26/45,27/@44.5,26.5,9z',
    'Point 44 24.5 N, 26 6.3 E',
    'Point -44.4 N, 26.1 E',
    "Point 44.5\u00b030'N 26\u00b030'E",
    '2026-12-26',
    '44.4',
    '',
    '-33.9 S, 18.4 E',
  ])('rejects "%s"', (text) => expect(parseCoords(text)).toBeNull());
});

describe('encoded link delimiter matrix', () => {
  const DELIMS = [':', '/', '?', '#', '@'] as const;
  const encodeAt = (ch: string, level: 0 | 1 | 2) =>
    level === 0
      ? ch
      : level === 1
        ? encodeURIComponent(ch)
        : encodeURIComponent(encodeURIComponent(ch));

  const LINKS: Array<{ url: string; coords: { lat: number; lng: number } | null }> = [
    { url: 'https://example.org/secret', coords: null },
    { url: 'http://example.org:8080/path', coords: null },
    { url: 'www.example.org/map', coords: null },
    { url: 'https://maps.google.com/?q=44,26', coords: { lat: 44, lng: 26 } },
    { url: 'https://user@example.org/secret', coords: null },
    { url: 'https://example.org/search?a=1', coords: null },
    { url: 'https://example.org/page#frag', coords: null },
    { url: 'mailto:user@example.org', coords: null },
    { url: 'https://maps.google.com@example.org/?q=44,26', coords: null },
    { url: 'https://example.org/secret@maps.google.com?q=44,26', coords: null },
  ];

  const cases: Array<{
    input: string;
    expectedCoords: { lat: number; lng: number } | null;
  }> = [];

  for (const link of LINKS) {
    const present = DELIMS.filter((d) => link.url.includes(d));
    const total = 3 ** present.length;
    for (let mask = 0; mask < total; mask++) {
      let n = mask;
      const levels: Array<0 | 1 | 2> = [];
      let variant = link.url;
      for (const d of present) {
        const level = (n % 3) as 0 | 1 | 2;
        n = Math.floor(n / 3);
        levels.push(level);
        if (level > 0) variant = variant.replaceAll(d, encodeAt(d, level));
      }
      const uniform = levels.every((l) => l === levels[0]);
      const expectedCoords = uniform ? link.coords : null;
      cases.push({ input: variant, expectedCoords });
      cases.push({ input: `See ${variant} soon`, expectedCoords });
    }
  }

  it('keeps every delimiter-encoded link local and only parses trusted uniform map links', () => {
    const failures: string[] = [];
    for (const { input, expectedCoords } of cases) {
      const local = isCoordLike(input);
      const parsed = parseCoords(input);
      if (!local) failures.push(`LEAK: ${input}`);
      if (JSON.stringify(parsed) !== JSON.stringify(expectedCoords)) {
        failures.push(
          `COORDS: ${input} expected=${JSON.stringify(expectedCoords)} got=${JSON.stringify(parsed)}`,
        );
      }
    }
    expect(failures, `${failures.length} failures out of ${cases.length} inputs`).toEqual([]);
  });
});

describe('recent places', () => {
  afterEach(clearRecent);
  const place = (n: number): Place => ({
    id: `osm:N${n}`,
    name: `P${n}`,
    detail: '',
    at: { lat: n, lng: n },
  });

  it('keeps the last 5, newest first, with no duplicates', () => {
    for (const n of [1, 2, 3, 4, 5, 6, 4]) addRecent(place(n));
    expect(loadRecent().map((p) => p.name)).toEqual(['P4', 'P6', 'P5', 'P3', 'P2']);
    clearRecent();
    expect(loadRecent()).toEqual([]);
  });

  it('keeps the places that another tab added', () => {
    addRecent(place(1));
    localStorage.setItem('solux:recent:v1', JSON.stringify([place(2), place(1)]));
    expect(addRecent(place(3)).map((p) => p.name)).toEqual(['P3', 'P2', 'P1']);
    expect(loadRecent().map((p) => p.name)).toEqual(['P3', 'P2', 'P1']);
  });

  it('keeps the places in memory while the storage is full', () => {
    addRecent(place(1));
    const full = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('full', 'QuotaExceededError');
    });
    addRecent(place(2));
    addRecent(place(3));
    // The search box mounts again when a phone is turned, and reads the list.
    expect(loadRecent().map((p) => p.name)).toEqual(['P3', 'P2', 'P1']);
    full.mockRestore();
    addRecent(place(4));
    expect(localStorage.getItem('solux:recent:v1')).toContain('P2');
    clearRecent();
    expect(loadRecent()).toEqual([]);
  });

  it('merges pending places with another tab write when storage recovers', () => {
    addRecent(place(1));
    const longPlace: Place = { ...place(2), name: 'L'.repeat(80) };
    const shortPlace = place(3);
    const laterPlace = place(4);

    // Storage rejects the long place in this tab, while another tab writes a shorter one.
    const full = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('full', 'QuotaExceededError');
    });
    expect(addRecent(longPlace).map((p) => p.id)).toEqual(['osm:N2', 'osm:N1']);
    full.mockRestore();

    localStorage.setItem('solux:recent:v1', JSON.stringify([shortPlace, place(1)]));
    // Reading in this tab sees both its pending place and the other tab's saved place.
    expect(loadRecent().map((p) => p.id)).toEqual(['osm:N2', 'osm:N3', 'osm:N1']);

    // Once space is free, saving again preserves the other tab's place.
    expect(addRecent(laterPlace).map((p) => p.id)).toEqual([
      'osm:N4',
      'osm:N2',
      'osm:N3',
      'osm:N1',
    ]);
    const stored = JSON.parse(localStorage.getItem('solux:recent:v1') ?? '[]') as Place[];
    expect(stored.map((p) => p.id)).toEqual(['osm:N4', 'osm:N2', 'osm:N3', 'osm:N1']);
  });

  it.each(['{bad', '{}', '[{"id":1}]', '[{"id":"a","name":"b","detail":"","at":{"lat":99}}]'])(
    'ignores malformed storage %s',
    (raw) => {
      localStorage.setItem('solux:recent:v1', raw);
      expect(loadRecent()).toEqual([]);
    },
  );
});
