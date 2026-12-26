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
import SolarInfo from './components/SolarInfo';
import BottomDrawer from './components/display/BottomDrawer';
import FloatingCard from './components/display/FloatingCard';
import MarkerPopup from './components/display/MarkerPopup';
import SidePanel from './components/display/SidePanel';
import type { HorizonUpdate } from './components/HorizonBridge';
import type { HorizonState } from './hooks/useHorizon';
import { useMediaQuery } from './hooks/useMediaQuery';
import { usePrefs } from './hooks/usePrefs';
import { useSolarData } from './hooks/useSolarData';
import { useTimezone } from './hooks/useTimezone';
import { useLiveTimeSelection } from './hooks/useLiveTimeSelection';
import { useTimeOfDayReading } from './hooks/useTimeOfDay';
import { browserZone, formatTimeInZone, isoDateInZone, zonedTimeToUtc } from './util/zoneDate';
import type { LatLng, SolarTimes } from './types';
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

function pinKey(pin: LatLng | null): string | null {
  return pin ? `${pin.lat},${pin.lng}` : null;
}

export default function App() {
  const { prefs, setPin, setDate, setDisplayMode } = usePrefs();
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

  // Mobile detection: under 640px we force the bottom drawer (the other
  // display modes leave too little of the screen for actually tapping the
  // map). The user's preference is preserved in storage and re-applies on
  // larger viewports.
  const isMobile = useMediaQuery('(max-width: 640px)');
  const displayMode = isMobile ? 'drawer' : prefs.displayMode;

  const zone = useTimezone(pin);

  // Live minutes in the pin's timezone; used as default for timeMinutes
  // and to show the live indicator dot on the slider.
  const liveTime = useTimeOfDayReading(pin ? zone : browserZone());
  const liveMinutes = liveTime.minutes;

  // Slider drags override the live time temporarily; the next clock tick
  // snaps it back to the real current time.
  const [timeMinutes, setTimeMinutes] = useLiveTimeSelection(liveTime);

  // Resolve the effective date the rest of the app uses. Persisted empty
  // string -> "today in the zone we currently know about".
  const effectiveDate = useMemo(() => {
    if (date) return date;
    return isoDateInZone(new Date(), pin ? zone : browserZone());
  }, [date, pin, zone]);

  // UTC instant of local midnight at the pin — the reference point for the arc
  // sample loop (minute 0 = local midnight).
  const dayStartUtc = useMemo<Date | null>(() => {
    if (!pin || !effectiveDate) return null;
    return zonedTimeToUtc(effectiveDate, 0, 0, zone);
  }, [effectiveDate, zone, pin]);

  // Mirror the computed "today" into prefs once when no date was stored.
  const initialDate = useRef({ date, effectiveDate });
  useEffect(() => {
    if (!initialDate.current.date && initialDate.current.effectiveDate) {
      setDate(initialDate.current.effectiveDate);
    }
  }, [setDate]);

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

  // The SolarInfo block is reused verbatim across all four display modes.
  const info = useMemo(
    () => (
      <SolarInfo
        times={solarTimes}
        effective={effectiveTimes}
        zone={activeZone}
        latLng={pin}
        date={effectiveDate}
        horizon={horizon}
      />
    ),
    [solarTimes, effectiveTimes, pin, activeZone, effectiveDate, horizon],
  );

  // Compact mobile peek summary so photographers see sunrise/sunset on load
  // without even tapping the collapsed drawer.
  const mobileSummary = useMemo(() => {
    if (!pin || !solarTimes) return undefined;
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

  // Pick the wrapper for the current display mode.
  const overlay = useMemo(() => {
    if (!pin) {
      return isMobile ? (
        <BottomDrawer compact startCollapsed>
          {info}
        </BottomDrawer>
      ) : (
        <FloatingCard>{info}</FloatingCard>
      );
    }
    switch (displayMode) {
      case 'card':
        return <FloatingCard>{info}</FloatingCard>;
      case 'drawer':
        return (
          <BottomDrawer compact={isMobile} startCollapsed={isMobile} summary={mobileSummary}>
            {info}
          </BottomDrawer>
        );
      case 'panel':
        return <SidePanel>{info}</SidePanel>;
      case 'popup':
        return null; // rendered inside the marker
    }
  }, [pin, isMobile, info, displayMode, mobileSummary]);

  const popupContent = useMemo(
    () => (pin && displayMode === 'popup' ? <MarkerPopup>{info}</MarkerPopup> : undefined),
    [pin, displayMode, info],
  );

  return (
    <>
      {deferredReady ? (
        <Suspense fallback={<div className={appStyles.mapPlaceholder} />}>
          <MapLibreView
            pin={pin}
            onPin={setPin}
            popupContent={popupContent}
            solarTimes={solarTimes}
            dayStartUtc={dayStartUtc}
            timeMinutes={timeMinutes}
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
      <div className={appStyles.topStack}>
        <Controls
          date={effectiveDate}
          onDateChange={setDate}
          displayMode={displayMode}
          onDisplayModeChange={setDisplayMode}
          pinZone={activeZone}
          hideDisplayMode={isMobile}
          timeMinutes={timeMinutes}
          onTimeMinutesChange={setTimeMinutes}
          liveMinutes={liveMinutes}
        />
        <SearchBox onPin={setPin} />
      </div>
      {overlay}
    </>
  );
}
