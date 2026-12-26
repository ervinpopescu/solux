// ==============================================================================
// Solux — App orchestration
// ==============================================================================
//
// Wires together persistent state, the controls, the solar times panel, and
// (after the first paint) the lazy-loaded 3D map and building-horizon pipeline.
//
// Critical path for first sun times:
//   prefs -> useTimezone(pin) -> useSolarData(pin, date) -> <SolarInfo>
// Neither MapLibre GL nor Overpass/horizon code is loaded before the first
// geometric sun times paint.

import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Controls from './components/Controls';
import SearchBox from './components/SearchBox';
import Shell from './components/Shell';
import SolarInfo from './components/SolarInfo';
import TimeControl from './components/TimeControl';
import type { HorizonUpdate } from './components/HorizonBridge';
import type { HorizonState } from './hooks/useHorizon';
import { usePrefs } from './hooks/usePrefs';
import { useSolarData } from './hooks/useSolarData';
import { useTimezone } from './hooks/useTimezone';
import { useLiveTimeSelection } from './hooks/useLiveTimeSelection';
import { useTimeOfDayReading } from './hooks/useTimeOfDay';
import { dayBands, MINUTE_END_MS, toneAt } from './solar/dayPhases';
import {
  browserZone,
  formatTimeInZone,
  instantAtMinute,
  isoDateInZone,
  minutesInZone,
  shownMinute,
} from './util/zoneDate';
import type { LatLng, MapInset, SolarTimes } from './types';
import appStyles from './App.module.css';

// A lazy chunk can fail on a bad network. Without a catch the whole app
// unmounts and takes the sun times with it.
const MapLibreView = lazy(() =>
  import('./map/MapLibreView').catch(() => ({
    default: () => <div className={appStyles.mapPlaceholder} />,
  })),
);
const HorizonBridge = lazy(() =>
  import('./components/HorizonBridge').catch(() => ({ default: HorizonUnavailable })),
);

/** Stands in for HorizonBridge when its chunk does not load. */
function HorizonUnavailable({ onUpdate }: { onUpdate: (update: HorizonUpdate) => void }) {
  useEffect(() => {
    onUpdate({
      horizon: { status: 'error', profile: null, obstructions: null, error: 'load failed' },
      effectiveTimes: null,
    });
  }, [onUpdate]);
  return null;
}

const IDLE_HORIZON: HorizonState = {
  status: 'idle',
  profile: null,
  obstructions: null,
  error: null,
};

const LOADING_HORIZON: HorizonState = {
  status: 'loading',
  profile: null,
  obstructions: null,
  error: null,
};

/** Below this zoom the map shows a continent, and its center means nothing. */
const NEAR_ZOOM = 6;

const NO_INSET: MapInset = { top: 0, right: 0, bottom: 0, left: 0 };

function pinKey(pin: LatLng | null): string | null {
  return pin ? `${pin.lat},${pin.lng}` : null;
}

export default function App() {
  const { prefs, setPin, setDate } = usePrefs();
  const { pin, date } = prefs;

  // Mount the map and building-horizon pipeline immediately after the first
  // frame paints so geometric sun times appear with minimal JS/CSS on the wire.
  const [deferredReady, setDeferredReady] = useState(false);
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | null = null;
    const raf = requestAnimationFrame(() => {
      timer = setTimeout(() => setDeferredReady(true), 0);
    });
    return () => {
      cancelAnimationFrame(raf);
      if (timer !== null) clearTimeout(timer);
    };
  }, []);

  const [inset, setInset] = useState(NO_INSET);
  const handleInset = useCallback((next: MapInset) => {
    setInset((prev) =>
      prev.top === next.top &&
      prev.right === next.right &&
      prev.bottom === next.bottom &&
      prev.left === next.left
        ? prev
        : next,
    );
  }, []);

  // Search puts places near a close map view first. A ref, so that a map move
  // renders nothing.
  const centerRef = useRef<LatLng | null>(pin);
  const handleCenter = useCallback((center: LatLng, zoom: number) => {
    centerRef.current = zoom >= NEAR_ZOOM ? center : null;
  }, []);
  const searchNear = useCallback(() => centerRef.current, []);

  const zone = useTimezone(pin);

  const liveTime = useTimeOfDayReading(pin ? zone : browserZone());
  const { minuteKey } = liveTime;

  // Follows the clock until the user selects a time, then holds it.
  const time = useLiveTimeSelection(liveTime);

  // Resolve the effective date the rest of the app uses. Persisted empty
  // string -> "today in the zone we currently know about". The minute key makes
  // the date change at midnight while the app stays open.
  const effectiveDate = useMemo(() => {
    if (date) return date;
    return isoDateInZone(new Date(minuteKey * 60_000), pin ? zone : browserZone());
  }, [date, pin, zone, minuteKey]);

  // UTC instant of local midnight at the pin — the reference point for the arc
  // sample loop (minute 0 = local midnight).
  const dayStartUtc = useMemo<Date | null>(() => {
    if (!pin || !effectiveDate) return null;
    return instantAtMinute(effectiveDate, 0, zone);
  }, [effectiveDate, zone, pin]);

  const solarTimes = useSolarData(pin, effectiveDate);

  // Building horizon state arrives asynchronously from the lazy HorizonBridge.
  // Keyed by the active pin so tapping a new location never flashes the old
  // pin's adjusted times.
  const activePinKey = pinKey(pin);
  const [horizonResult, setHorizonResult] = useState<{
    key: string | null;
    horizon: HorizonState;
    effectiveTimes: SolarTimes | null;
  } | null>(null);

  const handleHorizonUpdate = useCallback(
    (update: HorizonUpdate) => {
      setHorizonResult({
        key: activePinKey,
        horizon: update.horizon,
        effectiveTimes: update.effectiveTimes,
      });
    },
    [activePinKey],
  );

  const matchesPin = horizonResult !== null && horizonResult.key === activePinKey;
  const horizon: HorizonState = !pin
    ? IDLE_HORIZON
    : matchesPin
      ? horizonResult.horizon
      : LOADING_HORIZON;
  const effectiveTimes: SolarTimes | null = matchesPin ? horizonResult.effectiveTimes : null;

  const activeZone = pin ? zone : browserZone();

  const isToday = effectiveDate === isoDateInZone(new Date(minuteKey * 60_000), activeZone);
  const isNow = time.isLive && isToday;

  // Clocks can skip the selected time on this date. Show one that they have.
  const timeMinutes = useMemo(
    () => shownMinute(effectiveDate, time.minutes, activeZone),
    [effectiveDate, time.minutes, activeZone],
  );
  // The one instant that all views use. In live mode it is the clock, so no
  // phase shows early. Not the clock time, which occurs two times when clocks go
  // back. A selected minute means its last instant.
  const now = isNow ? liveTime.now : null;
  const at = useMemo(() => {
    if (!pin) return null;
    if (now !== null) return new Date(now);
    const minuteStart = instantAtMinute(effectiveDate, timeMinutes, zone).getTime();
    return new Date(minuteStart + MINUTE_END_MS);
  }, [pin, now, effectiveDate, timeMinutes, zone]);

  const bands = useMemo(
    () => (pin ? dayBands(pin, effectiveDate, zone) : null),
    [pin, effectiveDate, zone],
  );

  const { select, goLive } = time;
  const selectMinutes = useCallback(
    (minutes: number, step = 0) => select(shownMinute(effectiveDate, minutes, activeZone, step)),
    [select, effectiveDate, activeZone],
  );
  const goNow = useCallback(() => {
    setDate('');
    goLive();
  }, [setDate, goLive]);
  const selectInstant = useCallback(
    (when: Date) => selectMinutes(minutesInZone(when, activeZone)),
    [selectMinutes, activeZone],
  );

  const info = useMemo(
    () => (
      <SolarInfo
        times={solarTimes}
        effective={effectiveTimes}
        zone={activeZone}
        latLng={pin}
        date={effectiveDate}
        at={at}
        isNow={isNow}
        onSelectInstant={selectInstant}
        horizon={horizon}
      />
    ),
    [solarTimes, effectiveTimes, pin, activeZone, effectiveDate, at, isNow, selectInstant, horizon],
  );

  // Sunrise and sunset for the closed phone sheet.
  const summary = useMemo(() => {
    if (!pin || !solarTimes) return 'Tap the map to pick a place';
    const rise = effectiveTimes ? effectiveTimes.sunrise : solarTimes.sunrise;
    const set = effectiveTimes ? effectiveTimes.sunset : solarTimes.sunset;
    const riseTxt = rise ? formatTimeInZone(rise, activeZone) : '—';
    const setTxt = set ? formatTimeInZone(set, activeZone) : '—';
    return (
      <>
        <span>☀ {riseTxt}</span>
        <span>·</span>
        <span>☾ {setTxt}</span>
        {horizon.status === 'ready' && (
          <span className={appStyles.adjustedDot} title="Adjusted for buildings" />
        )}
      </>
    );
  }, [pin, solarTimes, effectiveTimes, activeZone, horizon.status]);

  return (
    <>
      {deferredReady ? (
        <Suspense fallback={<div className={appStyles.mapPlaceholder} />}>
          <MapLibreView
            pin={pin}
            onPin={setPin}
            onCenter={handleCenter}
            inset={inset}
            solarTimes={solarTimes}
            dayStartUtc={dayStartUtc}
            at={at}
            horizonProfile={horizon.profile}
            buildings={horizon.obstructions}
          />
        </Suspense>
      ) : (
        <div className={appStyles.mapPlaceholder} />
      )}
      {deferredReady && pin && (
        <Suspense fallback={null}>
          <HorizonBridge pin={pin} solarTimes={solarTimes} onUpdate={handleHorizonUpdate} />
        </Suspense>
      )}
      <Shell
        search={<SearchBox onPin={setPin} near={searchNear} />}
        summary={summary}
        onInsetChange={handleInset}
        controls={(open) => (
          <>
            {open && <Controls date={effectiveDate} onDateChange={setDate} pinZone={activeZone} />}
            {pin && at && bands && (
              <TimeControl
                minutes={timeMinutes}
                isLive={isNow}
                nowMinute={isToday ? liveTime.minutes : null}
                bands={bands}
                tone={toneAt(pin, at)}
                showRuler={open}
                onSelect={selectMinutes}
                onNow={goNow}
              />
            )}
          </>
        )}
      >
        {info}
      </Shell>
    </>
  );
}
