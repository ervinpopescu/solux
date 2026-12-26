import type { MapLibreMap } from 'maplibre-gl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { MapInset } from '../types';
import { startPinFraming } from './pinFraming';

const PIN = { lat: 1, lng: 2 };
const NO_INSET: MapInset = { top: 0, right: 0, bottom: 0, left: 0 };

/** A map that has its center in the middle, and the pin `dx`, `dy` from there. */
function setup({ dx, dy }: { dx: number; dy: number }) {
  const size = { clientWidth: 844, clientHeight: 844 };
  let inset = NO_INSET;
  const easeTo = vi.fn();
  const map = {
    getContainer: () => size,
    getCenter: () => 'center',
    project: (at: unknown) => (at === PIN ? { x: 500 + dx, y: 500 + dy } : { x: 500, y: 500 }),
    isMoving: () => false,
    easeTo,
    on: vi.fn(),
    off: vi.fn(),
  };
  const framing = startPinFraming(map as unknown as MapLibreMap, () => ({ pin: PIN, inset }));
  // The first call sets the padding, and the end of that move notes the pin.
  const settle = () => {
    framing.update();
    vi.runAllTimers();
    framing.update();
  };
  settle();
  easeTo.mockClear();
  return {
    easeTo,
    resize(width: number, height: number, next = NO_INSET) {
      size.clientWidth = width;
      size.clientHeight = height;
      inset = next;
      settle();
    },
  };
}

describe('startPinFraming', () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  it.each([
    ['the whole marker is in view, 4 px from the edge', { dx: 175, dy: 0 }, false],
    ['the marker touches the edge', { dx: 179, dy: 0 }, false],
    ['the edge clips the marker', { dx: 181, dy: 0 }, true],
    ['the marker is out of view', { dx: 260, dy: 0 }, true],
    ['the marker is in view at the top', { dx: 0, dy: -378 }, false],
    ['the top edge clips the marker', { dx: 0, dy: -380 }, true],
  ])('after a resize to 390x800: %s', (_, offset, moves) => {
    const { easeTo, resize } = setup(offset);
    resize(390, 800);
    expect(easeTo).toHaveBeenCalledOnce();
    expect('center' in easeTo.mock.calls[0][0]).toBe(moves);
  });

  it('counts the part under a panel as out of view', () => {
    const { easeTo, resize } = setup({ dx: 0, dy: 200 });
    resize(844, 844, { ...NO_INSET, bottom: 500 });
    expect(easeTo.mock.calls[0][0]).toMatchObject({ center: PIN, padding: { bottom: 500 } });
  });

  it('leaves a pin that was not in view before', () => {
    const { easeTo, resize } = setup({ dx: 600, dy: 0 });
    resize(390, 844);
    expect(easeTo.mock.calls[0][0]).not.toHaveProperty('center');
  });
});
