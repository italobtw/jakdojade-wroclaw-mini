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
- Fetch the 5 nearest merged stop groups. If the nearest is ≤ 3 km → **nearby mode**: fit user + 5 stops, show their transit icons and the list.
- If the nearest is > 3 km → **empty mode**: keep the map on the user, show no fake “nearby” list/distances; sheet explains there are no stops within 3 km and links to the planner.
- If geolocation is unavailable → **city mode**: central Wrocław stops (no user dot).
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
- Direct-only `/api/trip` remains as a lightweight fallback/debug endpoint; the UI uses the real planner.

## Deployment

- Render Free, Node service, auto-deploy from `main`, keepalive workflow every 5 min.
- Static assets are served with `cache-control: no-cache`; fonts self-hosted.
- Public repo; no secrets in frontend.
