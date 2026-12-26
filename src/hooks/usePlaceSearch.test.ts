import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { usePlaceSearch } from './usePlaceSearch';

const near = () => null;
type Reply = { ok: boolean; status?: number; json?: () => Promise<unknown> };
let replies: { url: URL; resolve: (r: Reply) => void; reject: (e: Error) => void }[];

const photon = (name: string): Reply => ({
  ok: true,
  json: async () => ({
    features: [
      {
        properties: { osm_type: 'N', osm_id: name.length, osm_value: 'park', name },
        geometry: { coordinates: [1, 2] },
      },
    ],
  }),
});

beforeEach(() => {
  vi.useFakeTimers();
  replies = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(
      (url: string) =>
        new Promise((resolve, reject) => replies.push({ url: new URL(url), resolve, reject })),
    ),
  );
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const wait = (ms: number) =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
    // The code for each search server loads on its first use.
    await vi.dynamicImportSettled();
  });
const setup = (query: string) =>
  renderHook(({ q }) => usePlaceSearch(q, near), { initialProps: { q: query } });

describe('usePlaceSearch', () => {
  it('sends one request after the user stops typing', async () => {
    const { result, rerender } = setup('b');
    expect(result.current.status).toBe('idle');
    for (const q of ['be', 'bel', 'belv', 'belve']) {
      rerender({ q });
      await wait(100);
    }
    expect(result.current.status).toBe('loading');
    expect(replies).toHaveLength(0);
    await wait(250);
    expect(replies).toHaveLength(1);
    expect(replies[0].url.searchParams.get('q')).toBe('belve');
    replies[0].resolve(photon('Belvedere'));
    await wait(0);
    expect(result.current.status).toBe('ready');
    expect(result.current.places[0].name).toBe('Belvedere');
  });

  it('never shows an old answer for a new query', async () => {
    const { result, rerender } = setup('old');
    await wait(250);
    rerender({ q: 'newer' });
    await wait(250);
    replies[1].resolve(photon('New'));
    await wait(0);
    replies[0].resolve(photon('Old'));
    await wait(0);
    expect(result.current.places.map((p) => p.name)).toEqual(['New']);
  });

  it('asks for Enter when Photon fails, and only then uses Nominatim', async () => {
    const { result } = setup('london');
    await wait(250);
    replies[0].resolve({ ok: false, status: 429 });
    await wait(0);
    expect(result.current.status).toBe('enter_only');
    expect(replies.every((r) => r.url.hostname === 'photon.komoot.io')).toBe(true);

    act(() => result.current.submit());
    expect(result.current.status).toBe('loading');
    await wait(0);
    expect(replies[1].url.hostname).toBe('nominatim.openstreetmap.org');
    replies[1].reject(new Error('offline'));
    await wait(0);
    expect(result.current.status).toBe('error');
  });

  it('hands over the first result, but not after the query changes', async () => {
    const pick = vi.fn();
    const { result, rerender } = setup('old');
    act(() => result.current.pickFirst(pick));
    rerender({ q: 'newer' });
    await wait(250);
    replies[0].resolve(photon('New'));
    await wait(0);
    expect(pick).not.toHaveBeenCalled();

    rerender({ q: 'newest' });
    act(() => result.current.pickFirst(pick));
    await wait(250);
    replies[1].resolve(photon('Newest'));
    await wait(0);
    expect(pick).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ name: 'Newest' }));
  });

  it('forgets the queued selection when the user cancels it', async () => {
    const pick = vi.fn();
    const { result } = setup('london');
    act(() => result.current.pickFirst(pick));
    act(() => result.current.pickFirst(null));
    await wait(250);
    replies[0].resolve(photon('London'));
    await wait(0);
    expect(result.current.status).toBe('ready');
    expect(pick).not.toHaveBeenCalled();
  });

  it('keeps bad coordinates on the device', async () => {
    const { result } = setup('95, 10');
    act(() => result.current.submit());
    await wait(1000);
    expect(replies).toHaveLength(0);
    expect(result.current.status).toBe('bad_coords');
  });

  it('gives up on a silent Photon', async () => {
    const { result } = setup('london');
    await wait(250 + 6000);
    expect(result.current.status).toBe('enter_only');
  });

  it('reports no results', async () => {
    const { result } = setup('zzzz');
    await wait(250);
    replies[0].resolve({ ok: true, json: async () => ({ features: [] }) });
    await wait(0);
    expect(result.current.status).toBe('empty');
  });

  it('reads coordinates with no request', async () => {
    const { result } = setup('44.4094, 26.1050');
    await wait(1000);
    expect(replies).toHaveLength(0);
    expect(result.current.status).toBe('ready');
    expect(result.current.places[0].at).toEqual({ lat: 44.4094, lng: 26.105 });
  });
});
