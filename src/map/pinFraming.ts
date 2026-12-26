import type { MapLibreMap } from 'maplibre-gl';
import type { LatLng, MapInset } from '../types';

/** Half of the 32 x 44 px marker, which has its center on the pin. */
const HALF_WIDTH = 16;
const HALF_HEIGHT = 22;
/** The window and the panels do not change in the same frame when a phone turns. */
const SETTLE_MS = 100;

export type PinFraming = {
  /** Call this when the panels cover another part of the map. */
  update: () => void;
  stop: () => void;
};

/**
 * Keeps the map center in the middle of the part that no panel covers. If a
 * change of the window or the panels hides a pin that the user could see, moves
 * the map to the pin. A pin that the user moved out of view stays there.
 */
export function startPinFraming(
  map: MapLibreMap,
  read: () => { pin: LatLng | null; inset: MapInset },
): PinFraming {
  let framed = '';
  let wasInView = false;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const measure = () => {
    const { pin, inset } = read();
    const { clientWidth, clientHeight } = map.getContainer();
    const { top, right, bottom, left } = inset;
    let inView = false;
    if (pin) {
      // The pin keeps its distance to the map center when the padding changes.
      const at = map.project(pin);
      const center = map.project(map.getCenter());
      inView =
        Math.abs(at.x - center.x) + HALF_WIDTH <= (clientWidth - left - right) / 2 &&
        Math.abs(at.y - center.y) + HALF_HEIGHT <= (clientHeight - top - bottom) / 2;
    }
    const size = [clientWidth, clientHeight, top, right, bottom, left].join();
    return { pin, inset, inView, size };
  };

  const apply = () => {
    // A new camera move would stop a flight to a pin. Its end calls `update`.
    if (map.isMoving()) return;
    const { pin, inset, inView, size } = measure();
    framed = size;
    map.easeTo({
      padding: inset,
      duration: 200,
      ...(pin && wasInView && !inView && { center: pin }),
    });
  };

  const update = () => {
    const { inView, size } = measure();
    if (size === framed) {
      wasInView = inView;
      return;
    }
    clearTimeout(timer);
    timer = setTimeout(apply, SETTLE_MS);
  };

  map.on('moveend', update);
  return {
    update,
    stop: () => {
      clearTimeout(timer);
      map.off('moveend', update);
    },
  };
}
