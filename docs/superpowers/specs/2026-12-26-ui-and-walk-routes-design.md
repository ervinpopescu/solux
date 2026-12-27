# UI Cleanup and Walk Routes - Design Spec

**Date:** 2026-12-26
**Branch:** docs/ui-and-walk-routes
**Status:** Awaiting review
**Base:** `main` after PR #88 merges

## Goal

A photographer drops a pin on a viewpoint and taps **Go here**. Solux gives the
fastest walking path from the current location. It shows sun or building shadow
along the path at the time the person gets to each part, and the light at the
viewpoint on arrival. The person can then follow the path live.

The UI is cleaned up first, because the present layout has no free space for a
route.

## Defects to fix (all confirmed in the running app or in the code)

1. The pin popup has near-white text on a white background. Its CSS targets
   Leaflet classes. It is 633 px high and goes off the screen.
2. The time slider goes back to the current time at each new minute.
3. The app saves "today" as a fixed date on the first visit. The next day it
   opens with the old date.
4. At 768 px, and in phone landscape, the search box and the location button
   cover the control bar. In landscape the bar also covers the info card.
5. The side panel covers the zoom and compass buttons, and the control bar covers
   its coordinates.
6. Search sends a Nominatim request while the user types. The Nominatim usage
   policy forbids client-side auto-complete, so the server can block the app.
7. Search has no keyboard control, and shows nothing for "no results" or an error.

## 1. Layout

One layout replaces the four view modes. The view selector and `displayMode` go
away.

- **Width above 640 px:** a 360 px panel on the left. From top to bottom it holds
  search and location, date, time slider, and the solar times or the route. The
  panel scrolls. Map controls stay at the top right. This also applies to phone
  landscape, where the panel is 320 px.
- **Width of 640 px or less:** search and location at the top. A bottom sheet
  holds all other content. The closed sheet shows the sunrise and sunset summary
  from PR #88, the time and the day strip. The time ruler shows only in the open
  sheet, which is at most 60% of the screen height.
- The map uses padding, so the pin stays in the center of the visible map area.
- The visual style does not change: dark theme and the present CSS variables.
- Touch targets are at least 36 px high.

**Time.** A time that the user selects stays until the user taps **Now**. The
time is live again only after that. A pin change does not reset it.

**Time control.** The user approved a prototype
(`2026-12-26-time-control-prototype.html`, beside this file) with these parts:

- The time as 24-hour text that the user can type (`HH:MM` or `HHMM`), with `-`
  and `+` buttons for 1 minute. Bad input goes back to the last time.
- A **day strip**: the full day in phase colors (night, blue hour, golden hour, soft
  light, day). It is a native range input, so keyboard and screen readers work.
- A **ruler**: 1 pixel for each minute, with the marker in the center. The user
  drags the day below the marker. On release it snaps to a phase edge that is 3
  minutes away or less. It shows on desktop and in the open sheet.
- A tap on a phase in the list goes to the start of that phase.

The colors show the geometric phases. The list keeps the building-adjusted times.
On days when the clock changes, the selected clock time and the sun position must
agree.

**Date.** An empty stored date means "today at the pin". The app never writes
today's date to storage by itself. A stored date that is before today at the pin
is dropped on load. The date changes at midnight while the app is open.

**Phases.** The panel shows the current phase and the next phase for the selected
time at the top, with the time until the next one. The same rows are highlighted
in the list. Building-adjusted times are used when they are available.

**Search.**

- Photon (`https://photon.komoot.io/api/`) gives suggestions while the user types,
  from 2 characters and 250 ms after the last key. Places near the map center come
  first.
- If Photon fails, the box says "Place search is not available. Press Enter to
  try again." There is no second search server: the policy of Nominatim limits the
  whole app to one request each second, and an app with no server cannot count that.
- Each result has two lines: the name, then the kind and the area.
- Arrow keys select, Enter opens, Escape closes. There is a clear button.
- "No places found" is shown.
- An empty box shows the last 5 places, with a button to clear them. They stay on
  the device.
- Pasted coordinates (`44.4094, 26.1050`, `44.4094 N, 26.1050 E` or
  `44°24'34"N 26°06'18"E`, also inside other text) and links of OpenStreetMap,
  Google Maps and Apple Maps give a pin with no network request. Other links are
  refused with a message. A link is never sent.

## 2. Go here (route planning)

**Flow.** The pin panel has a **Go here** button. Solux reads the current location
one time and asks the routing server for a path. If location access is denied or
fails, the panel asks the user to tap a start point on the map.

- **Add stop** is optional. After a tap on it, the next map tap adds a stop before
  the viewpoint. Each stop has a wait time in minutes (default 0) and a remove
  button. Stop markers can be dragged.
- While a route is open and not followed, a normal map tap moves the pin, and the
  route goes to the new pin.
- **Close route** removes the route and shows the solar times again.
- The plan survives a reload.

**Path.** FOSSGIS OSRM foot:
`https://routing.openstreetmap.de/routed-foot/route/v1/foot/{lng,lat;...}?overview=full&geometries=geojson`.
The panel says that the start, the stops and the viewpoint are sent to this
server. If the request fails or takes more than 10 s, Solux draws straight lines
and says "Straight line, not a path. The real walk is longer."

**Time.** Default pace is 4.5 km/h (range 2 to 7). Each route has exactly one time
anchor:

- **Leave now** (default when the selected date is today).
- **Leave at** a time.
- **Arrive by** a time at the viewpoint or at one stop. Shortcuts: sunrise, start
  of golden hour AM, start of golden hour PM, sunset. A shortcut is hidden when
  the phase does not occur or is blocked. The panel shows when to leave. If that
  time is in the past, it shows how late the arrival is.

All times are in the timezone of the viewpoint.

**Light along the path.** Solux samples the path every 50 m, at the arrival time
for each sample.

- For routes up to 10 km, it gets buildings within 300 m and trees within 150 m of
  the path in one Overpass request. A sample is in shadow when an obstruction in
  the direction of the sun is higher than the sun, with an eye height of 1.7 m.
- Obstructions outside that corridor are not seen. A 20 m building at 300 m blocks
  the sun up to 3.5 degrees. When the sun is below 4 degrees, the panel thus says
  "Low sun: long shadows from far buildings are not included".
- For longer routes, or when Overpass fails, it shows sun above or below the
  horizon only, with the label "Buildings not checked".
- The map line and a bar in the panel use the same states: sun, shadow, sun down,
  not checked. The panel gives the part of the walk in the sun as text, so color
  is not the only signal.
- The panel shows how many buildings have a known height. In a test on an 8.1 km
  route in Bucharest, only 808 of 3,465 buildings (23%) had one. Solux ignores the
  others, as it does today for the pin. "Sun" can thus be wrong.

When a route opens or its time changes, the date and the time control go to the
arrival at the viewpoint. The 3D arc and the ground shadows then show that moment.

## 3. Live follow

**Start** on the route panel starts GPS tracking and asks the browser to keep the
screen on. The panel says that the app must stay open.

- It shows the position, the distance and arrival time for the next stop and for
  the viewpoint, and the updated light along the remaining path.
- With an arrive-by anchor, it warns when the new arrival is more than 1 minute
  late.
- A fix with an accuracy worse than 30 m does not change progress or cause a
  re-route. After 20 s without a good fix, the panel shows "Weak GPS signal".
- **Re-route:** after 3 good fixes in sequence that are more than 40 m off the
  path, Solux asks for a new path through the remaining stops, at most one time in
  30 s. If the request fails, the old path stays and the panel shows "Off route".
- A stop is reached at 25 m or less. Its wait time starts then.
- Map taps do not move the pin while a route is followed.
- **Stop** ends GPS tracking and the screen lock.

## 4. Saved routes and tracks

- **Save** stores the planned route with a name. A **Saved** list opens, renames
  and deletes routes and tracks. A deletion asks for confirmation.
- Solux records a track only during live follow, and says so. Fixes with an
  accuracy worse than 50 m, or less than 5 m from the last one, are not recorded.
  The track is stored at least every 30 s, so a closed app loses little.
- **Export GPX** gives a GPX 1.1 file: `<rte>` for a route, `<trk>` for a track.
- Routes and tracks are in IndexedDB, on the device only. If IndexedDB is not
  available, planning and live follow still work, and the panel says that saving
  is off.

## Architecture

- `src/route/` holds pure functions (schedule, sampling, shadow test, progress,
  off-route state, GPX) and two network adapters (routing, corridor).
- Hooks connect them to the UI: `useRoute`, `useFollow`.
- The shadow test is a direct ray test for one sun direction. It does not build a
  full 360-degree profile for each sample. With the same obstructions, it must
  agree with the pin badge, apart from the 1-degree resolution of the badge.
- All route code loads after the first tap on **Go here** or when a stored plan
  exists. The PR #88 budget for the first sun times must not get worse.

## Production dependency

The production CSP in `archnet-cfg`
(`etc/nginx/snippets/solux-security-headers.conf`) must add to `connect-src`:

- `https://photon.komoot.io` **before** PR 1 is deployed. If not, search works only
  with Enter.
- `https://routing.openstreetmap.de` **before** PR 2 is deployed. If not, each
  route becomes a straight line.

One change can add both. Solux does not edit that repository;
this section is the handoff.

## Not included

Bike, car and public transport. GPX import. GPS in the background. Accounts or
sync. Turn-by-turn directions. Hill (terrain) shadow. An estimate for buildings
without a known height.

## Delivery

PR #88 merges first. Then four PRs, each useful alone: 1) UI, 2) Go here,
3) live follow, 4) saved routes and tracks.
