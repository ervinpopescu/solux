import { useLayoutEffect } from 'react';
import { useEffectiveSolarTimes } from '../hooks/useEffectiveSolarTimes';
import { useHorizon, type HorizonState } from '../hooks/useHorizon';
import type { LatLng, SolarTimes } from '../types';

export type HorizonUpdate = {
  horizon: HorizonState;
  effectiveTimes: SolarTimes | null;
};

type Props = {
  pin: LatLng | null;
  solarTimes: SolarTimes | null;
  onUpdate: (update: HorizonUpdate) => void;
};

/**
 * Lazy-loaded bridge that runs the Overpass + horizon obstruction pipeline
 * off the initial critical path so geometric sun times paint first.
 */
export default function HorizonBridge({ pin, solarTimes, onUpdate }: Props) {
  const horizon = useHorizon(pin);
  const effectiveTimes = useEffectiveSolarTimes(pin, solarTimes, horizon.profile);

  // Layout effect: the parent must get the new values before the browser
  // paints, or a date change shows the old adjusted times for one frame.
  useLayoutEffect(() => {
    onUpdate({ horizon, effectiveTimes });
  }, [horizon, effectiveTimes, onUpdate]);

  return null;
}
