# Solux

A map-driven golden hour calculator for photographers. Click anywhere on the map and instantly see every solar phase for that location on any date — expressed in the **local time of the pinned location**, not your browser clock.

## Features

- **Click-to-pin** — drop a marker anywhere on the world map; clicking again moves it
- **Full solar timeline** — every phase from astronomical dawn to astronomical dusk, in chronological order:
  - Astronomical / nautical / civil dawn
  - Blue hour (AM)
  - Sunrise · Golden hour · Soft light · Late morning
  - Solar noon
  - Late afternoon · Soft light · Golden hour · Sunset
  - Blue hour (PM) · Civil / nautical / astronomical dusk
- **Obstruction-aware times** — fetches OSM building footprints (within 1 km) and tree features (within 400 m) via Overpass, constructs a 360° obstruction profile, and replaces every sun-direct phase with the moment it actually clears the surrounding skyline; adjusted values are tinted and tappable to reveal the geometric baseline
- **Explicit timezone disclosure** — the pinned location's IANA zone and UTC offset are always shown; a secondary note appears when your browser is in a different zone
- **Place search** - suggestions while you type, pasted coordinates, arrow keys and Enter, and your last places on this device
- **Date picker + presets** - Today / Tomorrow / +7 days in the pin's timezone; a stored date that is in the past goes back to today
- **One layout** - a panel on the left on wide screens; on phones, search at the top and a sheet at the bottom that shows sunrise, sunset and the time while it is closed. The pin stays in the middle of the visible part of the map
- **3D buildings** — OpenFreeMap vector tiles extrude nearby buildings; tilt and rotate the map freely
- **Sun path arc** — a coloured 3D arc floats above the pin showing the day's path; segments are tinted by phase (deep blue → blue hour → amber golden hour → white midday)
- **Time control** - type a time, drag along a strip that shows the light of the whole day, or use the ruler for exact minutes; a tap on a phase goes to its start. The time follows the clock until you select one, and **Now** goes back to the clock
- **Current and next phase** - the panel says which light you have now, and what comes next
- **Offline support** — installable as a Progressive Web App (PWA); timezone lookup uses an embedded offline polygon table, and core map assets are cached
- **Persistence** - pin, date, last places, and building profiles survive page reload via `localStorage`

## Stack

| Concern | Library |
| --- | --- |
| Build | Vite 8 + TypeScript 5 + Vite PWA 2 |
| UI | React 19 API on Preact 11 (`preact/compat`) |
| Map | MapLibre GL JS 6 + OpenFreeMap (vector tiles, no API key) |
| 3D / sun arc | Custom WebGL layer inside MapLibre |
| Search | Photon, with Nominatim on Enter when Photon fails |
| Solar math | SunCalc 2 |
| Timezone | Packed offline zone table from tz-lookup |
| Date formatting | Intl.DateTimeFormat |
| Building data | OpenStreetMap via Overpass API |
| Tests | Vitest + React Testing Library + Playwright |

## Getting started

```sh
npm install
npm run dev       # or: just dev
```

Open the URL printed by Vite, click anywhere on the map.

### Development commands

A [`justfile`](./justfile) provides task runner shortcuts (run `just` or `just --list` for all available recipes):

```sh
just dev          # start dev server with HMR
just check        # run format check, linter, typecheck, and unit tests
just test         # run Vitest unit tests
just build        # production bundle (tsc -b && vite build)
just preview      # preview production build locally
```

Equivalent `npm` scripts are also available (`npm run dev`, `npm test`, `npm run build`, `npm run lint`, `npm run format:check`).

### HTTPS Support (for Geolocation)

The Geolocation API requires a secure context (HTTPS). You can use the included Nginx reverse proxy (requires Docker):

1. Start the dev server with `wss` protocol:

   ```sh
   VITE_HMR_PROTOCOL=wss npm run dev
   ```

2. Start the HTTPS proxy:

   ```sh
   npm run serve:https
   ```

3. Open [https://localhost:8443](https://localhost:8443) (you will need to accept the self-signed certificate).

Alternatively, use **ngrok**:

```sh
npm run serve:ngrok
```

## Deployment

Solux is deployed as a static web application to `/var/www/solux` (default). The deployment pipeline validates build completeness, preserves older hashed assets for active sessions, and atomically updates lifecycle entrypoints (`index.html`, `sw.js`, `manifest.webmanifest`). Solux owns these application artifacts and their reviewed deployment path; the installed host Nginx routes, security policy, and TLS are owned by [`archnet-cfg`](https://github.com/ervinpopescu/archnet-cfg). See the [production deployment boundary](./docs/deployment.md#ownership-and-rollout-boundary) before proposing a routing or lifecycle change.

```sh
# Build and deploy to /var/www/solux (default)
just deploy
# Or with npm:
npm run deploy

# Validate build artifacts and simulate deployment without disk writes (dry run)
just deploy-check
# Or with npm:
npm run deploy:check
```

To specify a custom web root:

```sh
# Via CLI flag
just deploy --target /custom/webroot
npm run deploy -- --target /custom/webroot

# Or via environment variable
SOLUX_TARGET_DIR=/custom/webroot just deploy
```

## How the building-horizon works

1. On each new pin, `useHorizon` POSTs an Overpass QL query for building ways within 1 km, and tree nodes and forest/wood ways within 400 m
2. Each obstruction's footprint vertices are projected from the pin's eye position (1.7 m) to produce an azimuth + altitude angle
3. A 360-element `Float32Array` records the maximum obstruction altitude per degree
4. The profile is persisted in `localStorage` keyed by a ~500 m grid cell (30-day TTL) so revisiting a nearby spot is instant
5. `applyHorizonToSolarTimes` clips every sun-direct phase window to the sub-interval where the sun's altitude exceeds the profile at its instantaneous azimuth; fully-blocked phases return `null`

Twilight and blue-hour times are **not** adjusted — they're atmospheric scattering phenomena, not direct-sun events.

## Caveats

- Only OSM-tagged buildings, trees, and forest/wood areas are considered; billboards and untagged non-tree structures are ignored
- Buildings without `height` or `building:levels` tags are skipped rather than defaulted (better to under-report than invent tall buildings)
- Terrain / hills are not accounted for
