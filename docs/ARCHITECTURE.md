# Architecture

## Decision: no frontend framework (yet)

This app stays on **vanilla ES modules, no build step and zero npm dependencies**. At this size the bottleneck is shared state and module boundaries, not rendering; React/Preact/Svelte + Vite would add a build, dist artifacts and CI changes for no functional gain, while making Leaflet/Telegram lifecycle harder. Preact + htm (no JSX build) is the only reasonable escape hatch if screens/state grow substantially.

## Runtime shape

- Node service serves `public/`, `/api/*`, and Telegram long polling.
- Browser entry: `public/app.js` (type=module).
- `public/js/core.js` owns constants, DOM refs, state, storage, habits/favorites, work with API, formatting and geo helpers.
- Leaflet and Telegram remain globals loaded before the module.

## Target module split (migration in progress)

```
core.js            constants, DOM refs, state, api, storage, habits, favorites, format/geo
map.js             Leaflet, tiles, nearest/all-stops layers, zoom modes, fit/fly, route polyline
sheet.js           bottom sheet metrics, detents, drag
search.js          one shared search input, results overlay, mode routing
views/list.js      nearby list, empty/far state, quick access
views/stop.js      stop detail, departures, line filter, refresh
views/line.js      line route panel
views/trip.js      planner form/results
views/favorites.js favorites/frequent/recent
components.js      stopCard, lineBadge, emptyState, skeletonRows
router.js          nav, back, sheet action routing
main.js            boot and wiring
```

Dependency rule: `main/router → views/ui/map → core`; views never import each other. Cross-view intents go through a small event bus or an injected `actions` registry (`stop:open`, `search:open`, `nav:go`). Map receives an `onStopSelect` callback rather than importing views. Telegram callbacks are injected.

Current status: `core.js`, `map.js`, `actions.js`, `components.js`, `trip.js`, `search.js`, `favorites.js` and `line.js` are extracted. `app.js` is the composition root and still holds the boot/router, sheet controller, nearby list and stop view. Next splits: `sheet.js`, `views/list.js`, `views/stop.js`, then `router.js` / `main.js`.

CSS target: `public/css/{base,shell,lists,stop,search,line,nav,trip,favorites,responsive}.css`, loaded in the same order as the current single file.

## Data flow

- `state` is a mutable singleton owned by core. Each field has one owner (nearby/user, stop view, trip, line, favorites/habits).
- localStorage keys: `jd.favs.v2`, `jd.habits.v1`.
- API calls are same-origin only; Jakdojade signing and anonymous sessions never reach the browser.
- Telegram theme: `tg.colorScheme` when inside Telegram, `prefers-color-scheme` otherwise; theme changes propagate to tiles and CSS.

## Map algorithm

- Always show the user's blue dot, even outside Wrocław.
- Camera helper \`centerMapPoint\` places a point at the center of the visible map area (between top chrome and the current sheet height), not the full viewport; it is used by locate/flyTo and re-run when the sheet detent changes in empty mode.
- Fetch the 5 nearest merged stop groups. If the nearest is ≤ 3 km → **nearby mode**: fit user + 5 stops, show their transit icons and the list.
- If the nearest is > 3 km → **empty mode**: keep the map on the user, show no fake “nearby” list/distances; sheet explains there are no stops within 3 km and links to the planner.
- If geolocation is unavailable → **city mode**: central Wrocław stops (no user dot).
- **Sheet tabs**: \`Przystanki\` / \`Pociągi\` when a rail station is within 12 km. Empty mode defaults to \`Pociągi\` and titles the sheet “Pociągi w pobliżu” instead of “Brak przystanków”; the MPK empty state is secondary. A train pin on the map opens the station board.
- `/api/map-stops` sends all ~681 merged stops once. At low zoom the overview layer clusters them; at higher zoom it shows small dots, while the nearest stops are larger transit icons. Nearest icons appear from zoom 14. Clusters zoom on tap. Overview dots are excluded where nearest icons are present to avoid duplicates.
- Platform groups with the same base name within 500 m are merged server-side; aliases preserve old favorite IDs.

## Search UX

- One real input in the top bar — the same element in normal and search mode.
- Focusing it or tapping the shell opens search mode; the input does not get replaced, so there is no second field/focus jump.
- `body[data-search="open"]`: results overlay below the bar, locate replaced by Anuluj, top bar above the overlay.
- The trip page uses the same input/overlay; origin/destination modes are stored in `state.searchMode`.

## Transfer planner

- `GET /api/plan` calls the real Jakdojade planner: `POST /api/jd/v3/routes` through the existing signed `JakdojadeClient`.
- Input: `fromId` or `fromLat/fromLon/fromName`; `toId` or `toLat/toLon/toName`; count.
- The backend normalizes walking, transit, transfer and waiting parts, line names/types, directions, stop names/codes, departure/arrival times and totals into `routes[]`.
- A minute-keyed 30 s cache prevents duplicate planner calls.
- The UI shows door-to-door itineraries: departure → arrival, duration, transfers, walking distance, each leg, explicit “Przesiadka” rows, line badges and departure times.
- Every route part carries a \`shape\` polyline (walk geometry from \`routeWalk.walkShape\`, transit geometry from route-stop shapes). Tapping a route card opens a map preview with the full geometry, start/end pins and a compact sheet.
- A leading walk of ≤1 min/≤120 m is removed when the origin is a selected stop, so a route from that stop does not show a fake “1 min walk to the same stop”.
- Direct-only `/api/trip` remains as a lightweight fallback/debug endpoint; the UI uses the real planner.

## Trains (PKP)

- \`GET /api/trains?lat=&lon=&stationId=&limit=\` returns the nearest PKP station and its next departures.
- Data comes from Koleo's public web API (\`api.koleo.pl/v2/main\`): station lookup, timetable departures, brand colours and train numbers; no HTML scraping and no API key.
- Portal Pasażera is used only for the **station board** (delays/cancellations/platform changes): its timetable JSON via `/Wyswietlacz/PobierzDaneTablicy` is lightweight and does not require PoW; its search/connection endpoints are challenge-protected and are not scraped.
- Server-side caching: 45 s for a station/day departure list, 5 min for nearest-station lookup, 24 h for brands.
- The map sheet has a \`Pociągi\` tab for stations within 12 km: station card + next departures; tapping it opens the full station board with platform/track. No manual refresh buttons: the board refreshes every 45 s while visible and preserves scroll.

## Deployment

- Render Free, Node service, auto-deploy from `main`. The keepalive workflow runs a ~5h50 loop pinging every 4 min because GitHub's 5-minute cron is heavily throttled; `README` explains external ping alternatives.
- The client `api()` has a 25 s timeout; transient failures (network, 502/503/504) keep the sheet in a “Łączę z serwerem” warming state and auto-retry for up to 90 s before showing the error card.
- Static assets are served with `cache-control: no-cache`; fonts self-hosted.
- Public repo; no secrets in frontend.

## iOS app (Expo Go)

- `mobile/` is a separate Expo SDK 58 iOS app using Expo Go: Expo Router `NativeTabs` (native Liquid Glass tab bar + bottom accessory summary), `react-native-maps` (Apple Maps, mutedStandard) with named PKP station pins, `@expo/ui/swift-ui` native `BottomSheet` with Liquid Glass, drag indicator and detents 132pt / 46% / large, native SwiftUI `TextField` with `glassEffect`, SwiftUI `Picker`/glass `Button` and SwiftUI sheet content; `expo-glass-effect`/`expo-blur` fallback for locate button, and `expo-symbols`. One sheet only: it auto-opens; bottom accessory is visible only while the sheet is dismissed and reopens that same sheet. Neutral iOS palette (system blue accent).
- Calls the same backend. `/api/trains` now returns `stations[]` (up to 3 nearest PKP stations within 15 km, primary 6 departures, others 4) while keeping the legacy `station`/`departures` fields for the Telegram client.
- Location uses `watchPositionAsync` (15 s / 35 m) and refreshes nearby + trains automatically; no manual reset.
- Details: [mobile/README.md](../mobile/README.md).
