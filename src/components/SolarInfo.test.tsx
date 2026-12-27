import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { computeSolarTimes, isoDateToNoonUtc } from '../solar/calc';
import SolarInfo from './SolarInfo';

const LONDON = { lat: 51.5074, lng: -0.1278 };
const DATE = '2099-06-20';

describe('SolarInfo', () => {
  it('reads the light at the given instant, as the map does', () => {
    const times = computeSolarTimes(LONDON, isoDateToNoonUtc(DATE));
    const start = times.goldenHourEvening!.start.getTime();
    const show = (at: number) => (
      <SolarInfo
        times={times}
        zone="Europe/London"
        latLng={LONDON}
        date={DATE}
        at={new Date(at)}
        isNow={false}
        onSelectInstant={() => {}}
      />
    );
    const { rerender } = render(show(start - 1000));
    expect(screen.getByTestId('phase-now').textContent).toContain(': Soft light (PM).');
    rerender(show(start));
    expect(screen.getByTestId('phase-now').textContent).toContain(': Golden hour (PM).');
  });
});
