# Agent instructions

## Project overview

Solux is a pure-frontend Progressive Web App (Vite + TypeScript, with the React API on Preact) that calculates
solar phase times for any location on an interactive map. MapLibre GL JS
renders the vector-tile map with 3D buildings; a custom WebGL
layer draws the 3D sun path arc. No backend, no accounts, no build-time
secrets.

## Commands

Using `just` (command runner):

```sh
just dev           # dev server (http://localhost:5173)
just check         # all quality gates: format-check, lint, typecheck, test
just test          # vitest unit tests — run before every commit
just typecheck     # type-check only (tsc -b)
just build         # tsc -b && vite build — must succeed with zero errors
just lint          # eslint check (just lint-fix to auto-fix)
just format-check  # prettier check (just format to reformat)
just deploy-check  # dry-run validate production build artifacts
just deploy        # build and deploy static bundle to /var/www/solux (or $SOLUX_TARGET_DIR)
```

Direct `npm` equivalents:

```sh
npm run dev
npm test
npx tsc -b
npm run build
npm run lint
npm run format:check
npm run deploy:check
npm run deploy
```

Always run `npm test` and `npx tsc -b` (or `just check`) before considering a task done.

## Architecture

```
src/
  types.ts              shared domain types (LatLng, SolarTimes, Prefs, …)
  solar/
    calc.ts             pure SunCalc wrapper → SolarTimes; no React, no I/O
    phases.ts           phase labels, current/next phase at an instant
    dayPhases.ts        light bands of one day for the time strip and ruler
  timezone/lookup.ts    packed offline zone table → IANA zone string
  storage/prefs.ts      typed localStorage adapter; drops a stored date in the past
  search/
    lookup.ts           one search: coordinates, else Photon (loaded on first use)
    photon.ts           suggestions
    coords.ts           coordinates in many formats → LatLng; links, and text that
                        looks like coordinates, never go to the server
    cardinal.ts         two angles with N/S and E/W in any text → LatLng
    mapLinks.ts         links of known maps → LatLng
    recent.ts           last places in localStorage
  util/zoneDate.ts      Intl.DateTimeFormat helpers (isoDateInZone, formatTimeInZone, …)
  buildings/
    overpass.ts         Overpass QL fetch → Obstruction[]
    geo.ts              haversine distance + bearing
    horizon.ts          Obstruction[] → HorizonProfile (Float32Array, 360 buckets)
    effective.ts        HorizonProfile + SolarTimes → visibility-clipped SolarTimes
    cache.ts            localStorage cache for HorizonProfile (~500 m grid, 30-day TTL)
  hooks/
    usePrefs.ts         persisted pin / date state
    useSolarData.ts     memoised computeSolarTimes
    useTimezone.ts      memoised ianaZoneFor
    useHorizon.ts       async Overpass pipeline: idle → loading → ready | error
    useEffectiveSolarTimes.ts  memoised applyHorizonToSolarTimes
    useMediaQuery.ts    CSS media query subscription
    useTimeOfDay.ts     clock in steps of 10 s, and its minute in a requested zone
    useLiveTimeSelection.ts  follows the clock until the user selects a time;
                        goLive() goes back to the clock
    usePlaceSearch.ts   search state: debounce, abort, retry
  map/
    MapLibreView.tsx    MapLibre GL JS map, click-to-pin, camera padding, 3D buildings &
                        ground shadows
    MapLibreView.module.css
    pinFraming.ts       camera padding; keeps a visible pin visible after a resize
    arcGeometry.ts      Pure functions: sun→XYZ, phase classification, arc samples
    arcGeometry.test.ts
    shadowGeometry.ts   Shadow footprint & static extrusion mesh geometry
    shadowPreselection.ts Bounded nearest-caster selection heap
    shadowRenderBudget.ts Shadow caster selection & vertex/byte budgeting
    tileShadowBuildings.ts OpenMapTiles vector-tile building shadow caster conversion
    remoteShadowObstructions.ts Overpass obstruction shadow caster conversion
    tileShadowRefresh.ts Camera move and tile load refresh gate
    layers/
      linkProgram.ts    shared WebGL shader compilation, linking and shader cleanup
      sunPathLayer.ts   WebGL CustomLayerInterface: arc tube + sphere
      shadowLayer.ts    WebGL CustomLayerInterface: stencil ground shadows
  components/
    Shell.tsx           the one layout: left panel, or phone search + bottom sheet;
                        reports the covered map area (MapInset)
    Controls.tsx        date picker + presets
    TimeControl.tsx     time field, day strip, Now button
    TimeRuler.tsx       ruler for exact minutes (lazy; pointer only)
    SearchBox.tsx       place search combobox + current location
    BuildingsSummary.tsx what the times were adjusted for (lazy)
    SolarInfo.tsx       phase list with TZ disclosure + building-adjusted values
  App.tsx               orchestrates all hooks and fills the Shell
```

## Key conventions

**Pure functions in `solar/` and `buildings/`**
`computeSolarTimes`, `buildHorizonProfile`, `applyHorizonToSolarTimes`, etc.
take plain data and return plain data. No React, no `Date.now()`, no I/O.
Keep them that way — it's what makes them fast to unit-test.

**Null for absent solar events**
SunCalc returns `Invalid Date` for phases that don't occur (polar night/day).
`nullIfInvalid` in `solar/calc.ts` normalises these to `null`. Every consumer
branches on presence, never on `isNaN`. Do not reintroduce `NaN` checks.

**Timezone in the pin's location, always**
Times are always formatted in the IANA zone of the *pinned coordinate*, not
the viewer's browser. `SolarInfo` surfaces this explicitly with a zone label
and — when zones differ — a secondary note. Do not add any logic that silently
falls back to the browser zone for displayed times.

**Twilight / blue-hour phases bypass building adjustment**
`applyHorizonToSolarTimes` in `effective.ts` passes civil/nautical/astronomical
dawn-dusk and blue-hour windows through unchanged. These are atmospheric
scattering phenomena; building silhouettes don't affect them. Do not add
horizon clipping to these fields.

**CSS modules, no Tailwind**
All component styles use `*.module.css`. Dark-theme CSS custom properties
are defined in `src/styles/global.css` (`--bg`, `--fg`, `--accent`, `--blue`,
`--border`, …). Use those variables; don't hard-code hex values in component
CSS.

**Layout**
`Shell` has the only two forms of the app, split at `max-width: 640px`:

- Wide: one scrolling panel on the left, 360 px (320 px on a phone on its side)
- Phone: search at the top, sheet at the bottom. The sheet starts closed and
  then shows sunrise, sunset, the time field and the day strip. The date, the
  ruler and the phases are in the open sheet
- `Shell` reports the covered area as a `MapInset`. `MapLibreView` uses it as
  camera padding and to place the MapLibre buttons and the attribution. Do not
  put fixed offsets for them in CSS
- All interactive elements have a minimum touch target of 36 px

**Selected time and date**
The time follows the clock at the pin until the user selects one, and holds it
until they press **Now**. An empty stored date means "today at the pin". A
stored date in the past becomes empty on the next visit.

`App` makes one instant (`at`) from the date and the time, and all views read
it. In live mode it is the clock. A selected time means the last instant of its
minute, because the phase list shows whole minutes. Do not resolve a clock time again in a view: on the day when clocks go back
it occurs two times. Add days with `addDays`, not with 24 hours.

**First load**
The first sun times must not wait for the map. Load code that the first view
does not need with a dynamic `import()`, and catch a failed chunk.

**3D arc layer**
`sunPathLayer.ts` shares MapLibre's WebGL context via `CustomLayerInterface`
(`renderingMode: '3d'`). Never call `renderer.setSize()` or set
`renderer.autoClear = true` — MapLibre owns the canvas. Always call
`renderer.resetState()` at the start of each `render()` callback.

**Arc vs. horizon pipeline**
`arcGeometry.ts` uses raw `SolarTimes` (not `effectiveTimes`) for phase
classification because the arc shows the geometric sun path regardless of
building obstruction. `effectiveTimes` is still used in `SolarInfo` for the
adjusted clock times panel.

**MapLibre coordinate transform**
Arc vertices are placed in Y-up space (X=east, Y=altitude, Z=south).
The model matrix applied in `render()` — `rotateX(PI/2)` then
`scale(s, -s, s)` — converts this to MapLibre's mercator space. The scale
factor `s = MercatorCoordinate.meterInMercatorCoordinateUnits()` converts
metres to dimensionless mercator units.

**localStorage keys**

- `solux:prefs:v1` - user preferences (pin, date); other stored fields are ignored
- `solux:recent:v1` - last places from the search
- `solux:horizon:v5:<lat>,<lng>,<radius>` — cached HorizonProfile

Bump the version suffix if the stored shape changes in a breaking way.

## Testing

Tests live next to the module they cover (`calc.test.ts` beside `calc.ts`).
Vitest globals are enabled; no need to import `describe`/`it`/`expect`.

What to test:

- Pure functions exhaustively (edge cases, polar coordinates, malformed input)
- Storage round-trips, TTL expiry, and malformed-JSON recovery
- Horizon geometry against analytically-predictable synthetic buildings

What not to test here:

- Overpass network fetches (mock at the `fetch` boundary if needed)
- React component rendering (the pure-function layer is the meaningful logic).
  Layout and user flows are in the Playwright tests in `e2e/`; run them with
  `E2E_PORT=<free port> npm run test:e2e` when another app holds port 4173

## Adding a new solar phase

1. Add the field to `SolarTimes` in `src/types.ts`
2. Register the SunCalc elevation in `solar/calc.ts` with `SunCalc.addTime`
   and extend `ExtendedTimes` if it's a custom elevation
3. Map the new SunCalc keys in `computeSolarTimes`
4. Decide whether the phase is sun-direct or sky-only:
   - Sun-direct → add `effectiveWindow` / `effectiveInstant` call in
     `applyHorizonToSolarTimes` (`effective.ts`)
   - Sky-only → pass through unchanged (copy the field from `times`)
5. Add a row in `SolarInfo.tsx` in chronological order
6. Add test coverage in `solar/calc.test.ts`

## Deployment and host ownership

Solux owns the application source, static build artifacts, and the reviewed static deployment path in `scripts/deploy.js`. The [archnet-cfg repository](https://github.com/ervinpopescu/archnet-cfg) is the source of truth for the installed host Nginx: routes, security policy, and TLS. Solux deployment must not edit live `/etc/nginx` files or reload host Nginx; the local `infra/nginx.conf` is only a standalone development HTTPS proxy.

When Solux needs a route, web-root, cache, service-worker, or other lifecycle change, document it as an application proposal and handoff. Do not add a second production Nginx configuration here. Have archnet review and roll out any required routing change before deploying the dependent app artifact. This documentation describes ownership; it does not constrain an operator or agent that already has broader host privileges.

Deployment is handled by `scripts/deploy.js` (`just deploy` / `npm run deploy`):

- Default target directory is `/var/www/solux`, overrideable via `--target <dir>`
  or the `SOLUX_TARGET_DIR` environment variable.
- Validation (`validateDist`) checks for required PWA shell files, hashed `.js`
  and `.css` bundles in `assets/`, and rejects unsafe/broken symlinks or targets
  resolving to the source `dist` directory.
- Atomic promotion sequence: hashed assets staged first in `assets/` (preserving
  prior session assets so active tabs never 404), static root files staged next,
  and lifecycle files (`manifest.webmanifest`, `registerSW.js`, `sw.js`,
  `index.html`) promoted atomically via temporary file replacement.
- Dry-run validation (`just deploy-check` / `npm run deploy:check`) exercises the
  full validation pipeline and logs planned filesystem operations without writing.
