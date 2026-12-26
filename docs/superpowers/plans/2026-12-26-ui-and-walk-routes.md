# UI Cleanup and Walk Routes Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Clean up the Solux UI, then add "Go here": a walking route to the pin with sun and building shadow at arrival time, live follow, and saved routes.

**Architecture:** One responsive layout replaces four view modes. Route logic is pure functions in `src/route/`, with two network adapters and two hooks. All route code is a lazy chunk, so the PR #88 first-paint budget holds.

**Tech Stack:** TypeScript, React API on Preact (from PR #88), MapLibre GL JS, SunCalc, Vitest, Playwright. No new runtime dependency.

**Spec:** `docs/superpowers/specs/2026-12-26-ui-and-walk-routes-design.md`

## Global Constraints

- Start only after PR #88 is on `main`. One branch and one `.worktrees/<branch>` for each PR.
- PR 1 = Tasks 1, 2, 2A, 2B, 3 and 4, PR 2 = Tasks 5-10, PR 3 = Tasks 11-13, PR 4 = Tasks 14-16.
- Pure code takes the time as a parameter. No `Date.now()` in `src/solar/`, `src/route/` pure modules or `src/buildings/`.
- All displayed times use the IANA zone of the pin (`formatTimeInZone(when, zone)`).
- An absent solar event is `null`. No `NaN` checks.
- Component styles are CSS modules with the variables from `src/styles/global.css`.
- Route code loads with `lazy(() => import(...))`. Entry JS (gzip) grows by at most 3 kB over the branch base; compare `npm run build` output before and after.
- Pace 4.5 km/h, range 2-7. Sample step 50 m. Building check up to 10,000 m. Corridor 300 m for buildings, 150 m for trees. Eye height 1.7 m.
- Follow: good fix is 30 m accuracy or better; off route is more than 40 m for 3 good fixes; re-route at most one time in 30 s; stop reached at 25 m.
- No em dash in new copy. UI copy is short, plain English.
- Playwright uses port 4173 and reuses any server that is already there. Make sure that port is free before `npm run test:e2e`, or the tests run against a different app.
- Each task ends with `just check` green and a semantic commit with no agent co-author. Each PR also needs `npm run test:e2e` and `npm run build`.

## Review Focus

1. A route or an arrive-by time that crosses midnight, or a viewpoint in a different timezone from the browser: dates and times stay those of the viewpoint (Tasks 6, 7).
2. A path that crosses itself or returns along the same street: progress must not jump to the later part (Task 11).
3. The user moves the pin or closes the route while a routing or Overpass request is open: the old answer must not replace the new state (Task 8).
4. The start is less than 25 m from the viewpoint, or two stops are at the same place: no division by zero, no empty path (Tasks 5, 6).
5. On a day when the clock changes, the selected time, the sun position and the phase colors disagree by one hour (Task 2A).
6. The phone screen locks during follow and the app comes back: the screen lock is requested again, and progress continues (Task 12).

---

# PR 1: UI (branch `feat/single-layout`)

### Task 1: Time and date that stay correct

**Files:**
- Modify: `src/hooks/useLiveTimeSelection.ts`, `src/hooks/usePrefs.ts`, `src/storage/prefs.ts`, `src/App.tsx`, `src/components/Controls.tsx`
- Test: `src/hooks/useLiveTimeSelection.test.ts`, `src/storage/prefs.test.ts`, `e2e/core-flows.spec.ts`

**Interfaces:**
- Produces: `useLiveTimeSelection(liveTime: TimeOfDayReading): { minutes: number; isLive: boolean; select(minutes: number): void; goLive(): void }`
- Produces: `dropPastDate(prefs: Prefs, todayAtPin: string): Prefs` in `storage/prefs.ts`

- [ ] **Step 1: Replace the two "snaps" tests**, which pin the defect, with:

```ts
it('holds a manual selection when the clock ticks', () => {
  const { result, rerender } = renderHook(({ t }) => useLiveTimeSelection(t), {
    initialProps: { t: { minutes: 600, minuteKey: 1000 } },
  });
  act(() => result.current.select(720));
  rerender({ t: { minutes: 601, minuteKey: 1001 } });
  expect(result.current.minutes).toBe(720);
  expect(result.current.isLive).toBe(false);
  act(() => result.current.goLive());
  expect(result.current.minutes).toBe(601);
  expect(result.current.isLive).toBe(true);
});
it('holds a manual selection when the zone changes', () => {
  /* same setup; rerender with { minutes: 300, minuteKey: 1000 } */
  expect(result.current.minutes).toBe(720);
});
```

- [ ] **Step 2: Add prefs tests**

```ts
const base = { ...DEFAULT_PREFS, pin: { lat: 44.4, lng: 26.1 } };
it.each([
  ['2026-12-25', ''],            // past: back to "today"
  ['2026-12-26', '2026-12-26'],  // today
  ['2027-01-02', '2027-01-02'],  // planned
  ['', ''],
])('dropPastDate %s -> %s', (date, expected) => {
  expect(dropPastDate({ ...base, date }, '2026-12-26').date).toBe(expected);
});
```

- [ ] **Step 3: Run** `npx vitest run src/hooks/useLiveTimeSelection.test.ts src/storage/prefs.test.ts`. Expected: FAIL.
- [ ] **Step 4: Implement.** `usePrefs` applies `dropPastDate` in its initializer with `isoDateInZone(new Date(), pin ? ianaZoneFor(pin) : browserZone())`. In `App.tsx`, delete the `initialDate` effect and add `liveTime.minuteKey` to the `effectiveDate` memo dependencies. The **Today** preset calls `onDateChange('')`; its pressed state compares the shown date with today. Add a **Now** button beside the slider, visible only when `isLive` is false; it calls `goLive()`.
- [ ] **Step 5: Add an e2e test** `'selected time stays after a minute passes'`: `page.clock.install`, set the slider to 720, `page.clock.runFor(120_000)`, expect `time-label` to be `12:00`; click **Now**, expect it to differ from `12:00` (install the clock at 09:30).
- [ ] **Step 6: Run** `just check && npm run test:e2e`. Expected: PASS.
- [ ] **Step 7: Commit** `fix(time): keep the selected time and drop stale dates`

### Task 2: Current and next phase

**Files:**
- Create: `src/solar/phases.ts`, `src/solar/phases.test.ts`
- Modify: `src/components/SolarInfo.tsx`, `src/components/SolarInfo.module.css`, `src/App.tsx`

**Interfaces:**
- Produces:

```ts
export type PhaseKey = Exclude<keyof SolarTimes, 'solarNoon'>;
export type PhaseStatus = {
  current: PhaseKey | null;                    // a window that contains `at`
  next: { key: PhaseKey; startsAt: Date } | null; // earliest later window start, sunrise or sunset
};
export function phaseStatus(times: SolarTimes, at: Date): PhaseStatus;
export const PHASE_LABELS: Record<keyof SolarTimes, string>; // moved from SolarInfo rows
```

- [ ] **Step 1: Write tests** with a hand-made `SolarTimes`: inside `goldenHourEvening` gives `current: 'goldenHourEvening'` and `next.key: 'sunset'`; the exact end of a window belongs to the next window, not to both; after the last event gives `next: null`; all fields `null` gives `{ current: null, next: null }`; `null` windows (blocked) are skipped.
- [ ] **Step 2: Run** `npx vitest run src/solar/phases.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** `phaseStatus`. Windows are half-open (`start <= at < end`). Twilight instants are not candidates for `next`.
- [ ] **Step 4: Show it.** `SolarInfo` gets a new prop `at: Date | null`. The top line reads `Now: Soft light (PM). Next: Golden hour (PM) in 1 h 12 min.` When the time is not live, `Now` becomes `At 15:20`. Rows get `data-state="current" | "next"`; style with `--accent-soft` and a left border. Use `effective ?? times`.
- [ ] **Step 5: Run** `just check`. Expected: PASS. **Commit** `feat(panel): highlight the current and next phase`

### Task 2A: Day strip and ruler

**Files:**
- Create: `src/solar/dayPhases.ts`, `src/solar/dayPhases.test.ts`, `src/components/TimeControl.tsx`, `src/components/TimeControl.module.css`, `src/util/timeText.ts`, `src/util/timeText.test.ts`
- Modify: `src/util/zoneDate.ts` and its test, `src/App.tsx`, `src/map/MapLibreView.tsx`, `src/components/Controls.tsx`, `src/components/SolarInfo.tsx`, `src/styles/global.css`, `e2e/core-flows.spec.ts`

**Interfaces:**
- Consumes: `useLiveTimeSelection` (Task 1), `minutesInZone(when, zone)`, `zonedTimeToUtc(iso, h, m, zone)`
- Produces:

```ts
// dayPhases.ts: covers 0..1440 with no gap; geometric times
export type DayBand = { fromMin: number; toMin: number; tone: 'night' | 'blue' | 'golden' | 'soft' | 'day' };
export function dayBands(times: SolarTimes, date: string, zone: string, sunUpAtNoon: boolean): DayBand[];
export function snapMinute(minute: number, bands: DayBand[], withinMin?: number): number; // default 3
// timeText.ts
export function parseTimeText(text: string): number | null; // minutes 0..1439
// zoneDate.ts
export function instantAtMinute(isoDate: string, minute: number, zone: string): Date;
// TimeControl.tsx
type TimeControlProps = {
  minutes: number; isLive: boolean; bands: DayBand[]; showRuler: boolean;
  onSelect(minutes: number): void; onNow(): void;
};
```

- [ ] **Step 1: Write unit tests.** `dayBands` for Bucharest on 2026-12-26 starts and ends with `night`, has no gap or overlap, and has `golden` on both sides of `day`; with every phase `null`, `sunUpAtNoon` true gives one `day` band and false gives one `night` band; a phase that ends after midnight at the pin is cut at 1440. `snapMinute`: 3 minutes from an edge snaps, 4 does not. `parseTimeText`: `'7:05'` and `'0705'` give 425, `'24:00'`, `'12:60'`, `''` and `'abc'` give `null`.
- [ ] **Step 2: Write the clock-change test.** In `Europe/Bucharest` on 2026-10-25, `instantAtMinute(date, 720, zone)` is `2026-10-25T10:00:00Z`; the present `dayStart + minutes` method gives 09:00Z. Replace that method in `App.tsx` and both places in `MapLibreView.tsx`.
- [ ] **Step 3: Write e2e tests.** Type `18:30` in the time field: the range has the value 1110. Type `99:99`: the old time comes back. Drag the ruler 60 px to the left: the time is 60 minutes later, or at a phase edge 3 minutes or less from that. Tap **Golden hour (PM)** in the list: the time is the start of that row. Focus the strip and press ArrowRight: 1 minute later. Change the old `time-label` assertions to the value of the time field.
- [ ] **Step 4: Run** the unit and e2e tests. Expected: FAIL.
- [ ] **Step 5: Implement.** The strip is `<input type="range" min=0 max=1439 step=1>` with `aria-valuetext` "HH:MM, phase", over a CSS gradient. The ruler is a `<canvas>`, `aria-hidden`, with pointer capture and `touch-action: pan-y`; draw with the device pixel ratio. Add `--phase-night #1b2233`, `--phase-blue #3f7fc0`, `--phase-golden #f5a623`, `--phase-soft #f3cf86`, `--phase-day #e9e4d0` to `global.css`; the canvas reads them one time with `getComputedStyle`. A phase row becomes a button that goes to its shown start; the present detail text moves to a small info button on adjusted, blocked and missing rows, and blocked and missing rows do not go to a time.
- [ ] **Step 6: Run** `just check && npm run test:e2e`. Expected: PASS. Try the drag on a phone or with touch emulation: the page must not scroll sideways. **Commit** `feat(time): add the day strip and the exact ruler`

### Task 2B: Place search

**Files:**
- Create: `src/search/photon.ts`, `src/search/nominatim.ts`, `src/search/coords.ts`, `src/search/recent.ts`, tests beside them, `src/hooks/usePlaceSearch.ts`, `src/hooks/usePlaceSearch.test.ts`, `e2e/fixtures/photon.json`, `e2e/search.spec.ts`
- Modify: `src/components/SearchBox.tsx`, `src/components/SearchBox.module.css`, `src/App.tsx`, `src/map/MapLibreView.tsx`, `e2e/helpers.ts`, `e2e/core-flows.spec.ts`, `docs/deployment.md`

**Interfaces:**
- Produces:

```ts
export type Place = { id: string; name: string; detail: string; at: LatLng };
export function parsePhoton(raw: unknown): Place[];
export function searchPhoton(q: string, near: LatLng | null, signal: AbortSignal): Promise<Place[]>;
export function searchNominatim(q: string, signal: AbortSignal): Promise<Place[]>;
export function parseCoords(text: string): LatLng | null;
export function loadRecent(): Place[];              // key solux:recent:v1, newest first
export function addRecent(place: Place): Place[];   // max 5, no duplicate id
export function clearRecent(): void;
export type SearchState = {
  status: 'idle' | 'loading' | 'ready' | 'empty' | 'error' | 'enter_only';
  places: Place[];
};
export function usePlaceSearch(query: string, near: () => LatLng | null): SearchState & { submit(): void };
```

- Produces: `MapLibreView` prop `onCenter?(at: LatLng): void`, called on `moveend`. `App` keeps the value in a ref, so a map move causes no render.

- [ ] **Step 1: Write unit tests.** `parsePhoton` turns `[lng, lat]` into `{ lat, lng }`, removes duplicate `osm_type + osm_id`, uses the street and house number when there is no name, gives `detail` as "Viewpoint, Brasov, Romania" from `osm_value`, `city` and `country` with missing parts left out, and gives `[]` for a malformed body. `parseCoords` accepts `44.4094, 26.1050`, `44.4094 26.1050`, `44.4094 N, 26.1050 E` and `33.9 S, 18.4 E` (negative latitude); it rejects `91, 0`, `10 Main Street 5` and `2026-12-26`. Recent: 6 adds keep 5; malformed JSON gives `[]`.
- [ ] **Step 2: Write hook tests** with fake timers: 5 fast keys make one request; an old answer never replaces a new one; HTTP 429 gives `enter_only`, and only `submit()` calls Nominatim; coordinates make no request.
- [ ] **Step 3: Write `e2e/search.spec.ts`:** ArrowDown, ArrowDown, Enter pins the second place; Escape closes the list; no result shows "No places found"; Photon aborted shows the Enter hint, and Enter gives the Nominatim result; the last place is in the list after a reload, and **Clear** removes it. Fail the test if a Nominatim request occurs before Enter.
- [ ] **Step 4: Run.** Expected: FAIL.
- [ ] **Step 5: Implement.** Use the ARIA combobox pattern: `role="combobox"`, `aria-controls`, `aria-activedescendant`, and a status line with `aria-live="polite"`. Use pointer events in place of the blur timer. Send `lat` and `lon` to Photon with 2 decimals, so the exact map center is not shared. Read the Photon usage terms and give the credit that they require.
- [ ] **Step 6: Add the Photon `connect-src` handoff** to `docs/deployment.md` and to the PR body as a deploy blocker.
- [ ] **Step 7: Run** `just check && npm run test:e2e`. Expected: PASS. **Commit** `feat(search): add suggestions and keyboard control`

### Task 3: One layout

**Files:**
- Create: `src/components/Shell.tsx`, `src/components/Shell.module.css`
- Modify: `src/App.tsx`, `src/App.module.css`, `src/components/Controls.tsx`, `src/components/Controls.module.css`, `src/components/SearchBox.module.css`, `src/map/MapLibreView.tsx`, `src/map/MapLibreView.module.css`, `src/styles/global.css`, `src/types.ts`, `src/storage/prefs.ts`, `src/hooks/usePrefs.ts`
- Delete: `src/components/display/` (all four wrappers and styles)
- Test: `e2e/layout.spec.ts`, `src/storage/prefs.test.ts`

**Interfaces:**
- Produces:

```ts
type ShellProps = {
  search: ReactNode;   // top of the panel, or top of the phone screen
  controls(open: boolean): ReactNode; // date and TimeControl; showRuler = open. Always true on desktop
  summary?: ReactNode; // closed sheet line (sunrise and sunset from PR #88)
  children: ReactNode; // SolarInfo, later RoutePanel
  onInsetChange(inset: MapInset): void;
};
export type MapInset = { top: number; right: number; bottom: number; left: number };
```

- Produces: `MapLibreView` prop `inset?: MapInset`, used with `map.setPadding` and in `flyTo`.

- [ ] **Step 1: Write `e2e/layout.spec.ts`** for the viewports 1280x800, 768x1024, 844x390, 390x844 and 360x640, each with a pin. Assert:

```ts
expect(overlaps(await box(search), await box(controls))).toBe(false);
expect(overlaps(await box(zoomIn), await box(panel))).toBe(false);
expect(overlaps(await box(locate), await box(controls))).toBe(false);
expect(pinCenterIsInside(visibleMapArea)).toBe(true);
for (const b of await page.locator('button:visible, input:visible').all()) {
  // phone viewports only; skip MapLibre controls and the range track
  expect((await b.boundingBox())!.height).toBeGreaterThanOrEqual(36);
}
```

Also assert, on 390x844 with the sheet closed, that the sunrise summary, the time field and the day strip are visible, that the strip is at least 280 px wide, and that the ruler is not visible. Open the sheet: the ruler is visible.
- [ ] **Step 2: Run** `npx playwright test e2e/layout.spec.ts`. Expected: FAIL.
- [ ] **Step 3: Implement `Shell`** with the sizes in spec section 1. Keep `BottomDrawer` behavior for the handle, `aria-expanded` and safe-area insets. Remove `displayMode`, `DISPLAY_MODES`, `popupContent` and all popup code in `MapLibreView`. Remove every `.leaflet-*` rule and both mobile rules that push `.maplibregl-ctrl-top-right` by a fixed offset; use `inset.top` instead. Old stored `displayMode` values are ignored; the key stays `solux:prefs:v1`.
- [ ] **Step 4: Update `core-flows.spec.ts` and `prefs.test.ts`** for the removed selector.
- [ ] **Step 5: Run** `just check && npm run test:e2e`. Expected: PASS.
- [ ] **Step 6: Look at screenshots** of the five viewports, with the sheet open and closed. Fix visible defects.
- [ ] **Step 7: Commit** `feat(ui)!: replace four view modes with one layout`

### Task 4: Docs for PR 1

**Files:** Modify `README.md`, `AGENTS.md`

- [ ] **Step 1:** Remove the four display modes, the Three.js and Leaflet text, and the "slider override reset" line. Describe `Shell`, `phases.ts`, `TimeControl`, `src/search/`, the key `solux:recent:v1`, the **Now** button and the date rule. Correct the stack table to the versions in `package.json`.
- [ ] **Step 2: Run** `command grep -nE 'Leaflet|displayMode|Pin popup|Three' README.md AGENTS.md`. Expected: no output. **Commit** `docs: describe the single layout`

---

# PR 2: Go here (branch `feat/go-here`)

### Task 5: Walking path

**Files:**
- Create: `src/route/types.ts`, `src/route/walkPath.ts`, `src/route/walkPath.test.ts`

**Interfaces:**
- Produces, in `types.ts`:

```ts
export type RouteStop = { id: string; at: LatLng; waitMin: number };
export type RouteAnchor =
  | { kind: 'now' }
  | { kind: 'depart'; atMs: number }
  | { kind: 'arrive'; stopId: string; atMs: number };
/** The last stop is the viewpoint. `stops` is never empty. */
export type RoutePlan = {
  start: LatLng;
  stops: RouteStop[];
  paceKmh: number;
  anchor: RouteAnchor;
};
/** legMeters[i] is the distance from the previous point to stops[i]. */
export type WalkPath = { points: LatLng[]; legMeters: number[]; snapped: boolean };
```

- Produces, in `walkPath.ts`:
  `straightPath(via: LatLng[]): WalkPath`,
  `parseOsrm(raw: unknown): WalkPath | null`,
  `fetchWalkPath(via: LatLng[], signal?: AbortSignal): Promise<WalkPath>` (rejects on failure; the caller selects the fallback).

- [ ] **Step 1: Write tests.** `straightPath` of 3 points has 2 legs whose sum is the haversine sum, and `snapped: false`. Two equal points give `legMeters: [0]` and 2 points. `parseOsrm` on a body with 2 legs returns `[lng, lat]` swapped to `{ lat, lng }`; `{ code: 'NoRoute' }`, `{}`, `null` and non-finite coordinates return `null`. `fetchWalkPath` calls exactly the URL in spec section 2 with 6 decimals; it rejects on HTTP 429, on `NoRoute` and after 10 s (fake timers), and rejects with `AbortError` on abort.
- [ ] **Step 2: Run** `npx vitest run src/route/walkPath.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.** Combine the caller signal and the 10 s timeout with one `AbortController`.
- [ ] **Step 4: Run** the test. Expected: PASS. **Commit** `feat(route): get walking paths from OSRM`

### Task 6: Schedule and samples

**Files:**
- Create: `src/route/schedule.ts`, `src/route/samples.ts`, and tests beside them

**Interfaces:**
- Consumes: `RoutePlan`, `WalkPath`
- Produces:

```ts
export type Schedule = {
  departMs: number;
  stops: { id: string; arriveMs: number; leaveMs: number }[];
  /** > 0 when an arrive-by time needs a start before `nowMs`. */
  lateMs: number;
};
export function scheduleRoute(plan: RoutePlan, legMeters: number[], nowMs: number): Schedule;
export function timeAtMeters(s: Schedule, legMeters: number[], paceKmh: number, m: number): number;
export type PathSample = { at: LatLng; meters: number };
export function samplePath(points: LatLng[], stepM?: number): PathSample[]; // default 50
```

- [ ] **Step 1: Write tests** (pace 4.5 km/h = 75 m per minute, `T` = a fixed epoch):

```ts
// legs 750 m and 1500 m, 15 min wait at the first stop, now = T
expect(min(scheduleRoute(planNow, [750, 1500], T))).toEqual({ depart: 0, a: [10, 25], b: [45, 45] });
// arrive at the viewpoint at T+60: leave at T+15
expect(min(scheduleRoute(arriveB60, [750, 1500], T)).depart).toBe(15);
// arrive at T+30: the start was needed at T-15, so leave now and be 15 min late
const late = scheduleRoute(arriveB30, [750, 1500], T);
expect(late.departMs).toBe(T); expect(late.lateMs).toBe(15 * 60_000);
expect(late.stops[1].arriveMs).toBe(T + 45 * 60_000);
```

Also: an arrive anchor on the first stop ignores later waits; the viewpoint wait is ignored; a zero-length leg gives arrive = previous leave; an anchor whose `stopId` no longer exists is handled as the viewpoint; a schedule across midnight keeps absolute times. `timeAtMeters` at 750 m returns the arrival and at 751 m a time after the wait. `samplePath` includes the first and last point, spaces samples by 50 m within 0.5 m, and returns one sample for a zero-length path.
- [ ] **Step 2: Run** the tests. Expected: FAIL. **Step 3: Implement. Step 4: Run.** Expected: PASS.
- [ ] **Step 5: Commit** `feat(route): schedule stops and sample the path`

### Task 7: Light along the path

**Files:**
- Create: `src/route/corridor.ts`, `src/route/shade.ts`, `src/route/light.ts`, and tests beside them
- Modify: `src/buildings/overpass.ts` (split the fetch loop from the query)

**Interfaces:**
- Consumes: `parseObstructions(raw)`, `apparentToGeometricAltitude(deg)`, `PathSample`
- Produces, in `overpass.ts`: `runOverpass(query: string, signal?: AbortSignal): Promise<unknown>`, used by `fetchObstructions` too.
- Produces:

```ts
// corridor.ts
export type Corridor = { obstructions: Obstruction[]; buildings: number; withHeight: number };
export function buildCorridorQuery(points: LatLng[]): string;
export function fetchCorridor(points: LatLng[], signal?: AbortSignal): Promise<Corridor>;
// shade.ts
export type ShadeIndex; // opaque: planar rings in metres, bounding boxes, heights
export function buildShadeIndex(obstructions: Obstruction[], origin: LatLng): ShadeIndex;
export function isShaded(ix: ShadeIndex, at: LatLng, sunAzimuthDeg: number, sunAltitudeDeg: number): boolean;
// light.ts
export type Light = 'sun' | 'shade' | 'down' | 'unchecked';
export type LightSegment = { fromM: number; toM: number; light: Light };
export function lightAlong(samples: PathSample[], timeAt: (m: number) => number, ix: ShadeIndex | null): LightSegment[];
export function sunShare(segments: LightSegment[]): number | null; // 0..1, null when unchecked
```

- [ ] **Step 1: Write shade tests.** One 20 m high, 20 m wide building, its near wall 30 m south of the point. With the sun at 180 degrees: altitude 31 gives shaded, 32 gives not shaded (`atan(18.3 / 30)` = 31.4). With the sun at 0 degrees: not shaded. A 1.5 m wall never shades. A point inside a wood polygon uses the distance to its edge toward the sun.
- [ ] **Step 2: Write the parity test.** For 200 seeded random points and sun positions around 30 synthetic buildings, `isShaded` equals `sunAltitude <= obstructionAt(buildHorizonProfile(...))`, called with the same obstructions. Skip a case when the profile changes its answer for a sun moved by 1.5 degrees in azimuth or altitude: the profile has 1-degree buckets. Assert that at least 100 cases remain.
- [ ] **Step 3: Write query and light tests.** The query thins points to 100 m or more apart, always keeps the last one, uses 5 decimals, `around:300` for buildings and `around:150` for the three tree filters. `withHeight` counts parsed buildings and `buildings` counts all building ways. `lightAlong` merges equal neighbors, covers 0 to the full length with no gap, gives `down` below the horizon and `unchecked` when `ix` is null and the sun is up. A walk from 23:30 to 00:30 is all `down`.
- [ ] **Step 4: Run** `npx vitest run src/route src/buildings`. Expected: FAIL for new tests only.
- [ ] **Step 5: Implement.** `isShaded` casts one ray toward the sun. Its length is `(maxHeight - 1.7) / tan(altitude)`, at most 300 m. Reject by bounding box, then test ring edges; the building shades when `(height - 1.7) / distance > tan(altitude)` at any edge crossing more than 1 m away. SunCalc 2 gives compass azimuth in degrees and apparent altitude; convert with `apparentToGeometricAltitude`.
- [ ] **Step 6: Run** `just check`. Expected: PASS. **Commit** `feat(route): find sun and shadow along a path`

### Task 8: Route state

**Files:**
- Create: `src/hooks/useRoute.ts`, `src/hooks/useRoute.test.ts`, `src/storage/routePlan.ts`, `src/storage/routePlan.test.ts`

**Interfaces:**
- Consumes: Tasks 5-7
- Produces:

```ts
export type RouteState = {
  plan: RoutePlan;
  path: WalkPath | null;            // null while the first request is open
  pathStatus: 'loading' | 'ready' | 'straight';
  schedule: Schedule | null;
  light: LightSegment[];
  lightStatus: 'loading' | 'ready' | 'too_long' | 'failed';
  heights: { known: number; total: number } | null;
};
export type RouteActions = {
  open(start: LatLng, viewpoint: LatLng, anchor: RouteAnchor): void;
  close(): void;
  setViewpoint(at: LatLng): void;
  addStop(at: LatLng): void;        // inserts before the viewpoint
  moveStop(id: string, at: LatLng): void;
  removeStop(id: string): void;     // never the viewpoint
  setWait(id: string, waitMin: number): void; // 0..600
  setPace(kmh: number): void;       // 2..7
  setAnchor(anchor: RouteAnchor): void;
  replacePath(start: LatLng, stops: RouteStop[], path: WalkPath): void; // for re-route
};
export function useRoute(nowMs: number): { route: RouteState | null; actions: RouteActions };
// storage key solux:route:v1; malformed data gives null
export function loadPlan(): RoutePlan | null;
export function savePlan(plan: RoutePlan | null): void;
```

- [ ] **Step 1: Write hook tests** with a mocked `fetch`: a routing failure gives `pathStatus: 'straight'`; an Overpass failure gives `'failed'` with `unchecked` light; a path of 10,001 m gives `'too_long'` and no Overpass request; a pace or anchor change makes no request; `setViewpoint` during an open request ignores the first answer, also when it arrives last; `close()` during a request leaves `route` null; `removeStop` of the anchor stop moves the anchor to the viewpoint with the same time. Storage tests follow `prefs.test.ts`: round trip, malformed JSON, out-of-range coordinates, empty `stops`.
- [ ] **Step 2: Run.** Expected: FAIL. **Step 3: Implement.** Wait 400 ms after the last stop or viewpoint change before a request, for server fair use. A stored `now` anchor stays `now`; a stored plan whose `atMs` is more than 12 h in the past becomes `now`.
- [ ] **Step 4: Run** `just check`. Expected: PASS. **Commit** `feat(route): add route state and storage`

### Task 9: Route on the map and in the panel

**Files:**
- Create: `src/route/RouteFeature.tsx` (lazy entry; owns `useRoute`), `src/components/RoutePanel.tsx`, `src/components/RoutePanel.module.css`, `src/map/layers/routeLayer.ts`, `src/map/layers/routeLayer.test.ts`
- Modify: `src/App.tsx`, `src/components/SolarInfo.tsx`, `src/components/SearchBox.tsx`, `src/map/MapLibreView.tsx`, `e2e/helpers.ts`
- Create: `src/util/geolocate.ts` (moved from `SearchBox`), `e2e/fixtures/osrm-foot.json`, `e2e/go-here.spec.ts`

**Interfaces:**
- Consumes: Task 8
- Produces: `getPosition(): Promise<LatLng>` (rejects on denial or after 10 s);
  `routeFeatures(points: LatLng[], segments: LightSegment[]): GeoJSON.FeatureCollection` with property `light`;
  `MapLibreView` props `route?: { points: LatLng[]; segments: LightSegment[]; stops: RouteStop[] } | null` and `onStopMove?(id: string, at: LatLng): void`.

- [ ] **Step 1: Write `routeFeatures` tests:** one line for each segment; neighbor lines share their end point; a cut inside a path edge is interpolated; empty input gives an empty collection.
- [ ] **Step 2: Write `e2e/go-here.spec.ts`.** Add `routing.openstreetmap.de` to `mockNetwork` with the fixture. Tests:
  - granted location: **Go here** shows distance, time, "Leave now", and an arrival time in the zone of the pin with a browser in `America/New_York`;
  - denied location: shows "Tap your start point on the map", and the next tap creates the route and does not move the pin;
  - routing aborted: shows "Straight line, not a path. The real walk is longer.";
  - Overpass aborted: shows "Buildings not checked";
  - **Arrive by** > **Golden hour (PM)** shows "Leave at HH:MM", and the time field shows the arrival;
  - **Add stop**, tap, set 15 min: the arrival is later by 15 minutes or more; **Remove** restores it;
  - reload keeps the route; **Close route** shows the solar times, and a reload does not bring the route back.
- [ ] **Step 3: Run both.** Expected: FAIL.
- [ ] **Step 4: Implement.** `App` owns one handler for map taps and search results, with the modes `pin | pickStart | addStop`. Draw one casing line and one line layer for each light state below the sun arc: sun `#f5a623`, shade `#5b7bb0`, down `#3a4152`, unchecked `#f5a623` dashed. Call `fitBounds` with `inset` when the viewpoint, start or stops change, not when only the time changes. Exact copy: "Start, stops and viewpoint are sent to routing.openstreetmap.de." and "Height known for 808 of 3,465 buildings. Others are ignored." (with real numbers). When the sun is below 4 degrees at any sample above the horizon, add: "Low sun: long shadows from far buildings are not included." The panel shows `62% of the walk in the sun` from `sunShare`. Credit the routing server as its usage policy requires; read the policy first.
- [ ] **Step 5: Run** `just check && npm run test:e2e && npm run build`. Expected: PASS, and the entry chunk is within the 3 kB limit.
- [ ] **Step 6: Check on real data** with `just dev`: one route in a dense city. Compare 5 points on the line with the pin badge at the same time. With the sun above 5 degrees they must agree. Look at the phone and desktop layouts.
- [ ] **Step 7: Commit** `feat(route): add Go here with sun and shadow`

### Task 10: Docs and CSP handoff

**Files:** Modify `README.md`, `AGENTS.md`, `docs/deployment.md`

- [ ] **Step 1:** Document `src/route/`, the storage key `solux:route:v1`, the external server and the height limit. In `docs/deployment.md`, add the `connect-src` handoff for the routing server. Put the same text in the PR body as a deploy blocker.
- [ ] **Step 2: Commit** `docs: describe walk routes and the CSP handoff`

---

# PR 3: Live follow (branch `feat/live-follow`)

### Task 11: Progress and off-route logic

**Files:**
- Create: `src/route/progress.ts`, `src/route/follow.ts`, and tests beside them

**Interfaces:**
- Produces:

```ts
// progress.ts
export function progressOnPath(points: LatLng[], at: LatLng, lastM: number): { meters: number; offsetM: number };
// follow.ts
export type Fix = { at: LatLng; accuracyM: number; timeMs: number };
export type FollowState = {
  meters: number; offsetM: number; offCount: number;
  lastRerouteMs: number | null; lastGoodFixMs: number | null;
  reachedMs: Record<string, number>; // by stop id
};
export const INITIAL_FOLLOW: FollowState;
export function onFix(s: FollowState, fix: Fix, path: WalkPath, stops: RouteStop[]): { state: FollowState; reroute: boolean };
export function liveSchedule(plan: RoutePlan, legMeters: number[], s: FollowState, nowMs: number): Schedule;
```

- [ ] **Step 1: Write tests.** `progressOnPath`: on an out-and-back street, a fix at 100 m with `lastM` 90 gives 100, not the return part; on a figure-8 crossing it stays on the current part. `onFix`: 40 m accuracy changes nothing; offsets of 41, 41, 41 m give `reroute: true` on the third only; 41, 10, 41, 41 does not; a second re-route within 30 s does not occur, at 30 s it does; 25 m from a stop sets `reachedMs` one time only. `liveSchedule`: 750 m left at 4.5 km/h gives now + 10 min; at a stop with a 15 min wait reached 5 min ago, 10 min of wait remain; an arrive anchor gives `lateMs` from the new arrival.
- [ ] **Step 2: Run.** Expected: FAIL. **Step 3: Implement.** `progressOnPath` first searches from `lastM - 100` to `lastM + 500`; it searches the full path only when the best offset there is more than 40 m.
- [ ] **Step 4: Run.** Expected: PASS. **Commit** `feat(route): track progress and off-route state`

### Task 12: Follow hook and UI

**Files:**
- Create: `src/hooks/useFollow.ts`, `src/hooks/useFollow.test.ts`, `src/components/FollowPanel.tsx`, `src/components/FollowPanel.module.css`, `e2e/follow.spec.ts`
- Modify: `src/route/RouteFeature.tsx`, `src/map/MapLibreView.tsx`

**Interfaces:**
- Consumes: Task 11, `actions.replacePath`, `fetchWalkPath`
- Produces: `useFollow(route: RouteState | null, actions: RouteActions): { status: 'off' | 'locating' | 'active' | 'weak' | 'denied'; follow: FollowState; schedule: Schedule | null; rerouting: boolean; start(): void; stop(): void }`;
  `MapLibreView` prop `position?: { at: LatLng; accuracyM: number } | null`

- [ ] **Step 1: Write hook tests** with a fake `navigator.geolocation` and `navigator.wakeLock`: `stop()` and unmount both call `clearWatch` and release the lock; a `visibilitychange` to visible requests the lock again; a missing `wakeLock` API does not throw; 20 s without a good fix gives `'weak'`; a failed re-route keeps the old path; a re-route sends only stops that are not reached.
- [ ] **Step 2: Write `e2e/follow.spec.ts`** with `context.setGeolocation`: start, move along the fixture path, and the remaining distance goes down; move 100 m off for 3 fixes and one more routing request occurs; a map tap does not move the pin; **Stop** shows the plan again.
- [ ] **Step 3: Run.** Expected: FAIL.
- [ ] **Step 4: Implement.** `watchPosition` with `enableHighAccuracy: true`. The map follows the position until the user pans; a **Center** button resumes it. Exact copy: "Keep Solux open. GPS stops when the screen locks.", "Weak GPS signal", "Off route", "8 min late for 15:20".
- [ ] **Step 5: Run** `just check && npm run test:e2e`. Expected: PASS. **Commit** `feat(route): follow a route live`

### Task 13: Field check and docs

- [ ] **Step 1:** Ask the user to walk a short route with a phone over HTTPS, lock and unlock the screen one time, and leave the path one time. Record the result in the PR. This step needs a person.
- [ ] **Step 2:** Update `README.md` and `AGENTS.md`. **Commit** `docs: describe live follow`

---

# PR 4: Saved routes and tracks (branch `feat/saved-routes`)

### Task 14: GPX and track filter

**Files:** Create `src/route/gpx.ts`, `src/route/track.ts`, and tests beside them

**Interfaces:**
- Produces:

```ts
export type TrackPoint = { at: LatLng; timeMs: number };
export function appendFix(track: TrackPoint[], fix: Fix): TrackPoint[]; // same array when the fix is dropped
export function routeToGpx(name: string, plan: RoutePlan, path: WalkPath): string;
export function trackToGpx(name: string, points: TrackPoint[]): string;
export function gpxFileName(name: string): string;
```

- [ ] **Step 1: Write tests.** Accuracy 51 m is dropped and 50 m is kept; 4 m from the last point is dropped and 5 m is kept. The GPX parses with `DOMParser` with no `parsererror`, has `version="1.1"` and the namespace `http://www.topografix.com/GPX/1/1`; the name `A & B <"x">` survives a round trip; track times are ISO UTC; `gpxFileName('Lac / Apus')` is `lac-apus.gpx` and an empty result is `solux.gpx`.
- [ ] **Step 2: Run.** Expected: FAIL. **Step 3: Implement. Step 4: Run.** Expected: PASS. **Commit** `feat(route): export GPX`

### Task 15: Saved list

**Files:**
- Create: `src/storage/routeDb.ts`, `src/components/SavedList.tsx`, `src/components/SavedList.module.css`, `e2e/saved.spec.ts`
- Modify: `src/route/RouteFeature.tsx`, `src/components/SolarInfo.tsx`, `src/hooks/useFollow.ts`

**Interfaces:**
- Produces:

```ts
export type SavedItem =
  | { id: string; kind: 'route'; name: string; createdMs: number; plan: RoutePlan; path: WalkPath }
  | { id: string; kind: 'track'; name: string; createdMs: number; points: TrackPoint[] };
export function putItem(item: SavedItem): Promise<void>;
export function listItems(): Promise<SavedItem[]>; // newest first
export function deleteItem(id: string): Promise<void>;
```

Database `solux`, version 1, object store `items`, key path `id`. All three reject when IndexedDB is not available.

- [ ] **Step 1: Write `e2e/saved.spec.ts`:** save, reload, open, rename and delete a route (a cancelled confirmation keeps it); a follow session of 40 s with fixes makes one track, and a page close without **Stop** keeps it; **Export GPX** starts a download with the correct name; with `indexedDB` removed by an init script, **Go here** still works and the panel shows "Saving is off in this browser."
- [ ] **Step 2: Run.** Expected: FAIL.
- [ ] **Step 3: Implement.** Reach **Saved** from the solar times panel and the route panel. An opened route uses the anchor `now`. The track is written every 30 s, on `visibilitychange` to hidden, and on **Stop**; a track with fewer than 2 points is not stored. Show "Recording your track on this device" during follow.
- [ ] **Step 4: Run** `just check && npm run test:e2e && npm run build`. Expected: PASS. **Commit** `feat(route): save routes and tracks`

### Task 16: Docs for PR 4

- [ ] **Step 1:** Add the IndexedDB store, the recording rule and GPX export to `README.md` and `AGENTS.md`. **Commit** `docs: describe saved routes and tracks`
