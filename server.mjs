import http from "node:http";
import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { JakdojadeClient, JakdojadeError } from "./lib/jakdojade.mjs";
import {
  StopIndex,
  CITY,
  CITY_NAME,
  CITY_CENTER,
} from "./lib/stops.mjs";
import { normalizeName, smartTitle } from "./lib/text.mjs";
import { DepartureCache } from "./lib/store.mjs";
import { SwrCache, singleflight } from "./lib/cache.mjs";
import { normalizeDepartures, parseApiDate, vehicleKind } from "./lib/departures.mjs";
import { startBot } from "./lib/bot.mjs";
import { railBoard, warmRailIndex } from "./lib/koleo.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.join(__dirname, "public");

function loadEnvFile() {
  try {
    const text = fs.readFileSync(path.join(__dirname, ".env"), "utf8");
    for (const line of text.split(/\r?\n/)) {
      const match = line.match(/^\s*([A-Za-z0-9_]+)\s*=\s*(.*)\s*$/);
      if (!match) continue;
      const key = match[1];
      if (process.env[key] !== undefined) continue;
      let value = match[2].trim();
      if (
        (value.startsWith('"') && value.endsWith('"')) ||
        (value.startsWith("'") && value.endsWith("'"))
      ) {
        value = value.slice(1, -1);
      }
      process.env[key] = value;
    }
  } catch {
    // no .env
  }
}

loadEnvFile();

const PORT = Number(process.env.PORT) || 8787;
const FLY_APP_NAME = (process.env.FLY_APP_NAME || "").trim();
const WEBAPP_URL = (
  process.env.WEBAPP_URL ||
  (FLY_APP_NAME ? `https://${FLY_APP_NAME}.fly.dev` : "")
)
  .trim()
  .replace(/\/+$/, "");
const BOT_TOKEN = (process.env.BOT_TOKEN || "").trim();
const log = console;
const dataDir = process.env.DATA_DIR
  ? path.resolve(process.env.DATA_DIR)
  : path.join(__dirname, "data");

const client = new JakdojadeClient({ maxConcurrency: 4, log, dataDir });
const index = new StopIndex(client, { dataDir, log });
const departureCache = new DepartureCache({
  file: path.join(dataDir, "departures.json"),
  log,
});
const departuresSwr = new SwrCache({ max: 500, freshMs: 15000, staleMs: 45000 });

async function ensureSeedData() {
  const seedFile = path.join(__dirname, "seed", "stops.json");
  const target = path.join(dataDir, "stops.json");
  try {
    await fsp.access(target);
    return;
  } catch {}
  try {
    await fsp.mkdir(dataDir, { recursive: true });
    await fsp.copyFile(seedFile, target);
    log.info?.("[seed] skopiowano gotowy indeks przystanków do data/");
  } catch (error) {
    if (error?.code !== "ENOENT") {
      log.warn?.(`[seed] nie udało się skopiować indeksu: ${error.message}`);
    }
  }
}

await ensureSeedData();
await Promise.all([
  departureCache.load(),
  client.loadCooldown(),
  client.loadSessionFromDisk(),
]);

index.init().catch((error) => {
  log.warn?.(`[index] ${error.message}`);
});

function sendJson(res, status, data) {
  const body = JSON.stringify(data);
  res.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
    "x-content-type-options": "nosniff",
    "referrer-policy": "same-origin",
  });
  res.end(body);
}

function sendText(res, status, text) {
  res.writeHead(status, {
    "content-type": "text/plain; charset=utf-8",
    "cache-control": "no-store",
  });
  res.end(text);
}

function parseNumber(value, fallback = null) {
  if (value === null || value === undefined || value === "") return fallback;
  const number = Number(value);
  return Number.isFinite(number) ? number : fallback;
}

function fetchDeparturesValue(stop) {
  return singleflight(`dep:${stop.id}`, async () => {
    const data = await client.request(
      "/api/jd/v1/schedule/nearest-departures",
      { city_symbol: CITY, stop_point_id: stop.codes },
      { ttl: 0 }
    );
    const departures = normalizeDepartures(data);
    const nextRefreshAt =
      parseApiDate(data?.nextRefreshTime) ?? Date.now() + 30000;
    const value = { departures, savedAt: Date.now(), nextRefreshAt };
    if (departures.length) {
      departureCache.set(stop.id, value);
    }
    return value;
  });
}

function publicStopWithCodes(stop, origin) {
  return {
    ...index.publicStop(stop, origin),
    codes: stop.codes,
  };
}

const LINE_ROUTE_TTL = 6 * 60 * 60 * 1000;
const LINE_ROUTES_MAX = 240;
const lineRoutes = new Map();

function normalizeLineRoute(id, data) {
  const line = {
    id: data?.line?.lineId ?? id,
    name: data?.line?.lineName ?? "",
    type: vehicleKind(data?.line?.lineVehicleType),
  };
  const directions = [];
  for (const direction of data?.directions ?? []) {
    const rawStops = Array.isArray(direction?.stops) ? direction.stops : [];
    const main = direction?.drawing?.mainVariant;
    let chosen = rawStops;
    if (Array.isArray(main) && main.length) {
      const byIndex = new Map(rawStops.map((stop, stopIndex) => [stopIndex, stop]));
      chosen = main
        .map((entry) => byIndex.get(entry?.stopIndex))
        .filter(Boolean);
    }
    const stops = chosen
      .map((entry) => {
        const point = entry?.stopPoint;
        const x = Number(point?.coordinate?.x_lon);
        const y = Number(point?.coordinate?.y_lat);
        if (!point?.stopPointCode || !Number.isFinite(x) || !Number.isFinite(y)) {
          return null;
        }
        return {
          code: String(point.stopPointCode),
          name: smartTitle(point.stopName || ""),
          x,
          y,
          minutes: Number.isFinite(Number(entry?.travelMinutesSum))
            ? Number(entry.travelMinutesSum)
            : null,
          variant: Boolean(entry?.variantStop),
        };
      })
      .filter(Boolean);
    if (stops.length) {
      directions.push({
        heading: smartTitle(direction?.lineHeadingText || ""),
        stops,
      });
    }
  }
  return { line, directions };
}

function getLineRoute(id) {
  const hit = lineRoutes.get(id);
  if (hit && Date.now() - hit.at < LINE_ROUTE_TTL) return Promise.resolve(hit.data);
  return singleflight("line-route:" + id, async () => {
    const data = await client.request(
      "/api/jd/v1/schedule/line",
      { city_symbol: CITY, line_id: id },
      { ttl: LINE_ROUTE_TTL }
    );
    const route = normalizeLineRoute(id, data);
    lineRoutes.set(id, { at: Date.now(), data: route });
    if (lineRoutes.size > LINE_ROUTES_MAX) {
      let oldestKey = null;
      let oldestAt = Infinity;
      for (const [key, entry] of lineRoutes) {
        if (entry.at < oldestAt) {
          oldestAt = entry.at;
          oldestKey = key;
        }
      }
      if (oldestKey) lineRoutes.delete(oldestKey);
    }
    return route;
  });
}

function routeCodeSet(stop) {
  return new Set((stop?.codes ?? []).map((code) => String(code)));
}

function firstRouteIndex(routeStops, codes) {
  let first = -1;
  for (let index = 0; index < routeStops.length; index += 1) {
    if (codes.has(String(routeStops[index].code))) {
      first = index;
      break;
    }
  }
  return first;
}

function headingReaches(routeStops, destIndex, heading, directionHeading) {
  const normalized = normalizeName(heading);
  if (!normalized) return false;
  if (normalized === normalizeName(directionHeading)) return true;
  let headingIndex = -1;
  for (let index = 0; index < routeStops.length; index += 1) {
    const name = normalizeName(routeStops[index].name);
    if (!name) continue;
    if (
      name === normalized ||
      name.startsWith(normalized + " ") ||
      normalized.startsWith(name + " ")
    ) {
      headingIndex = index;
      break;
    }
  }
  return headingIndex >= destIndex;
}

async function mapLimit(items, limit, fn) {
  const results = new Array(items.length);
  let cursor = 0;
  const workers = Array.from(
    { length: Math.min(Math.max(1, limit), items.length) },
    async () => {
      while (true) {
        const index = cursor;
        cursor += 1;
        if (index >= items.length) return;
        results[index] = await fn(items[index], index);
      }
    }
  );
  await Promise.all(workers);
  return results;
}

const planCache = new Map();
const PLAN_CACHE_TTL = 30000;
const PLAN_ROUTES_MAX = 5;

function planPointFromQuery(url, prefix) {
  const id = (url.searchParams.get(`${prefix}Id`) || "").trim();
  if (id) {
    const stop = index.get(id);
    if (!stop) return null;
    return { lat: stop.y, lon: stop.x, name: stop.name, id: stop.id };
  }
  const lat = parseNumber(url.searchParams.get(`${prefix}Lat`));
  const lon = parseNumber(url.searchParams.get(`${prefix}Lon`));
  if (
    !Number.isFinite(lat) ||
    !Number.isFinite(lon) ||
    lat < -90 ||
    lat > 90 ||
    lon < -180 ||
    lon > 180
  ) {
    return null;
  }
  const name = (url.searchParams.get(`${prefix}Name`) || "").trim();
  return { lat, lon, name: name || (prefix === "from" ? "Start" : "Cel") };
}

function planShape(points) {
  const out = [];
  for (const point of points) {
    const lat = Number(point?.[0]);
    const lon = Number(point?.[1]);
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;
    if (lat < -90 || lat > 90 || lon < -180 || lon > 180) continue;
    const last = out[out.length - 1];
    if (last && Math.abs(last[0] - lat) < 1e-6 && Math.abs(last[1] - lon) < 1e-6) {
      continue;
    }
    out.push([lat, lon]);
  }
  return out;
}

function planWalkShape(part) {
  const walk = part?.routeWalk?.walkShape;
  if (!Array.isArray(walk)) return [];
  return planShape(walk.map((point) => [point?.y_lat, point?.x_lon]));
}

function planTransitShape(vehicle) {
  const stops = Array.isArray(vehicle?.routeStops) ? vehicle.routeStops : [];
  const start = Number(vehicle?.stopsStartIndex);
  const end = Number(vehicle?.stopsEndIndex);
  if (!Number.isInteger(start) || !Number.isInteger(end) || end <= start) return [];
  const points = [];
  const first = stops[start];
  if (first?.location) points.push([first.location.y_lat, first.location.x_lon]);
  for (let index = start + 1; index <= end && index < stops.length; index += 1) {
    for (const point of stops[index]?.shape ?? []) {
      points.push([point?.y_lat, point?.x_lon]);
    }
    const location = stops[index]?.location;
    if (location) points.push([location.y_lat, location.x_lon]);
  }
  return planShape(points);
}

function planLineId(vehicle) {
  const line = vehicle?.routeLine?.line;
  const name = line?.lineDisplayName?.lineName ?? line?.lineName ?? "";
  const operator = vehicle?.routeLine?.transportOperator?.transportOperatorSymbol ?? "";
  if (operator && name) return `${operator}-${name}`;
  return line?.lineId ?? "";
}

function normalizePlanRoute(route, { from = null } = {}) {
  const parts = [];
  let transitCount = 0;
  let walkMeters = 0;
  let walkSeconds = 0;
  let startAt = null;
  let endAt = null;

  for (const part of route?.routeParts ?? []) {
    const partStart = parseApiDate(
      part?.startDeparture?.realtimeDateTime ?? part?.startDeparture?.dateTime
    );
    const partEnd = parseApiDate(
      part?.targetArrival?.realtimeDateTime ?? part?.targetArrival?.dateTime
    );
    if (partStart) startAt = startAt === null ? partStart : Math.min(startAt, partStart);
    if (partEnd) endAt = endAt === null ? partEnd : Math.max(endAt, partEnd);

    if (part?.routePartType === "WALK") {
      const meters = Number(part.routePartDistanceMeters) || 0;
      const seconds = Number(part.durationSeconds) || 0;
      const minutes = Math.max(1, Math.round(seconds / 60));
      if (meters > 0) {
        walkMeters += meters;
        walkSeconds += seconds;
        parts.push({
          type: "walk",
          minutes,
          seconds,
          meters: Math.round(meters),
          startAt: partStart,
          endAt: partEnd,
          shape: planWalkShape(part),
        });
      } else if (seconds > 0) {
        parts.push({
          type: "transfer",
          minutes,
          seconds,
          meters: 0,
          startAt: partStart,
          endAt: partEnd,
          shape: planWalkShape(part),
        });
      }
      continue;
    }

    if (part?.routePartType !== "VEHICLE_TRANSPORT") continue;
    const vehicle = part.routeVehicle;
    const stops = vehicle?.routeStops;
    if (!Array.isArray(stops) || !stops.length) continue;
    const board = stops[vehicle.stopsStartIndex];
    const alight = stops[vehicle.stopsEndIndex];
    if (!board || !alight) continue;
    const line = vehicle?.routeLine?.line;
    const boardPoint = board?.lineStop?.stopPoint;
    const alightPoint = alight?.lineStop?.stopPoint;
    if (!boardPoint || !alightPoint) continue;
    const departureAt = parseApiDate(
      board?.departureTime?.realtimeDateTime ?? board?.departureTime?.dateTime
    );
    const arrivalAt = parseApiDate(
      alight?.arrivalTime?.realtimeDateTime ?? alight?.arrivalTime?.dateTime
    );
    if (departureAt) startAt = startAt === null ? departureAt : Math.min(startAt, departureAt);
    if (arrivalAt) endAt = endAt === null ? arrivalAt : Math.max(endAt, arrivalAt);
    transitCount += 1;
    parts.push({
      type: "transit",
      line: line?.lineDisplayName?.lineName ?? "",
      lineId: planLineId(vehicle),
      lineType: vehicleKind(line?.vehicleType),
      direction: smartTitle(vehicle?.routeLine?.lineHeadingText ?? ""),
      from: smartTitle(boardPoint.stopName ?? ""),
      to: smartTitle(alightPoint.stopName ?? ""),
      fromCode: boardPoint.stopPointCode ?? null,
      toCode: alightPoint.stopPointCode ?? null,
      minutes: Math.max(1, Math.round((Number(part.durationSeconds) || 0) / 60)),
      stops: Math.max(0, vehicle.stopsEndIndex - vehicle.stopsStartIndex),
      departureAt,
      arrivalAt,
      startAt: departureAt,
      endAt: arrivalAt,
      live:
        Boolean(board?.departureTime?.realtimeDateTime) ||
        vehicle?.routeLine?.line?.lineVehicleType === "VEHICLE_TYPE_TRAM",
      shape: planTransitShape(vehicle),
    });
  }

  if (
    from?.id &&
    parts.length > 1 &&
    parts[0]?.type === "walk" &&
    parts[0].minutes <= 1 &&
    parts[0].meters <= 120
  ) {
    parts.shift();
  }

  walkMeters = 0;
  walkSeconds = 0;
  for (const part of parts) {
    if (part.type !== "walk") continue;
    walkMeters += Number(part.meters) || 0;
    walkSeconds += Number(part.seconds) || 0;
  }

  for (let index = 1; index < parts.length - 1; index += 1) {
    if (
      parts[index].type === "walk" &&
      parts[index - 1].type === "transit" &&
      parts[index + 1].type === "transit"
    ) {
      parts[index].type = "transfer";
    }
  }

  const firstPart = parts[0] ?? null;
  const lastPart = parts[parts.length - 1] ?? null;
  const firstAt = firstPart?.startAt ?? firstPart?.departureAt ?? startAt;
  const lastAt = lastPart?.endAt ?? lastPart?.arrivalAt ?? endAt;
  if (firstAt !== null && firstAt !== undefined) startAt = firstAt;
  if (lastAt !== null && lastAt !== undefined) endAt = lastAt;

  const durationSeconds =
    startAt !== null && endAt !== null && endAt > startAt
      ? Math.round((endAt - startAt) / 1000)
      : parts.reduce((sum, part) => sum + (part.type === "transit" ? part.minutes * 60 : 0), 0);
  return {
    id: route?.routeId ?? "",
    description: route?.routeDescription ?? "",
    transfers: Math.max(0, transitCount - 1),
    transitParts: transitCount,
    durationMinutes: Math.max(1, Math.round(durationSeconds / 60)),
    walkMeters: Math.round(walkMeters),
    walkMinutes: Math.max(0, Math.round(walkSeconds / 60)),
    startAt,
    endAt,
    parts,
    realtimeStatus: route?.realtimeInformation?.realtimeStatus ?? null,
  };
}

async function handlePlanApi(url) {
  if (!index.ready) {
    return {
      status: 503,
      body: {
        error: "Indeks przystanków się buduje",
        warming: true,
        progress: index.progress,
      },
    };
  }
  const from = planPointFromQuery(url, "from");
  const to = planPointFromQuery(url, "to");
  if (!from || !to) {
    return { status: 400, body: { error: "Brak punktu początkowego lub celu" } };
  }
  const count = Math.max(1, Math.min(PLAN_ROUTES_MAX, Math.round(parseNumber(url.searchParams.get("count"), 4))));
  const minute = Math.floor(Date.now() / 60000);
  const key = [
    from.lat.toFixed(4),
    from.lon.toFixed(4),
    to.lat.toFixed(4),
    to.lon.toFixed(4),
    count,
    minute,
  ].join("|");
  const cached = planCache.get(key);
  if (cached && Date.now() - cached.at < PLAN_CACHE_TTL) {
    return { status: 200, body: cached.value };
  }

  const payload = {
    engine: "DEFAULT",
    fetchType: "SYNC",
    routesCorrelation: "NONE",
    userLocation: null,
    searchQuery: {
      start: {
        citySymbol: CITY,
        coordinate: { y_lat: from.lat, x_lon: from.lon },
        locationType: "COORDINATE",
        locationName: from.name,
      },
      destination: {
        citySymbol: CITY,
        coordinate: { y_lat: to.lat, x_lon: to.lon },
        locationType: "COORDINATE",
        locationName: to.name,
      },
      timeOptions: {
        dateTime: new Date().toISOString(),
        queryTimeType: "DEPARTURE",
      },
      realtimeSearchMode: "REALTIME_ENABLED",
      routesCount: count,
      userConnectionTypePreference: "OPTIMAL",
      publicTransportOptions: {
        avoidChanges: "DEFAULT",
        avoidVehicles: [],
        prohibitedVehicles: [],
        prohibitedOperators: [],
        avoidLineTypes: [],
        accessibilityOptions: "NONE",
        preferredLines: [],
        avoidLines: [],
        forcedChangeTime: null,
      },
    },
  };

  const data = await client.request("/api/jd/v3/routes", {}, {
    method: "POST",
    body: payload,
    ttl: 30000,
  });
  const routes = (Array.isArray(data?.routes) ? data.routes : [])
    .map((route) => normalizePlanRoute(route, { from }))
    .filter((route) => route.parts.length > 0 || route.description)
    .slice(0, count);
  const value = {
    from,
    to,
    routes,
    fetchedAt: Date.now(),
    warning:
      data?.status && data.status !== "SUCCESS"
        ? "Nie udało się pobrać pełnej trasy."
        : null,
  };
  planCache.set(key, { at: Date.now(), value });
  if (planCache.size > 120) {
    const oldest = planCache.keys().next().value;
    if (oldest) planCache.delete(oldest);
  }
  return { status: 200, body: value };
}
async function handleApi(req, res, url) {
  const pathname = url.pathname;
  const origin = {
    lat: parseNumber(url.searchParams.get("lat")),
    lon: parseNumber(url.searchParams.get("lon")),
  };
  const hasOrigin =
    Number.isFinite(origin.lat) &&
    Number.isFinite(origin.lon) &&
    origin.lat >= -90 &&
    origin.lat <= 90 &&
    origin.lon >= -180 &&
    origin.lon <= 180;

  if (pathname === "/api/plan") {
    const result = await handlePlanApi(url);
    sendJson(res, result.status, result.body);
    return;
  }

  if (pathname === "/api/status") {
    sendJson(res, 200, {
      ok: true,
      ready: index.ready,
      building: index.building,
      initializing: index.initializing,
      progress: index.progress,
      stops: index.stops.length,
      builtAt: index.builtAt,
      error: index.error,
      city: CITY_NAME,
      api: {
        blockedUntil: client.cooldownUntil || 0,
        sessions: client.sessions.length,
        cachedStops: departureCache.entries.size,
        departures: departuresSwr.stats(),
      },
    });
    return;
  }

  if (!index.ready) {
    if (
      !index.initializing &&
      !index.building &&
      (!index.nextRetryAt || Date.now() > index.nextRetryAt)
    ) {
      index.refresh().catch((error) => {
        index.error = error.message;
        if (error.retryAfter) {
          index.nextRetryAt = Date.now() + error.retryAfter * 1000;
        }
      });
    }
    sendJson(res, 503, {
      error: index.error || "Buduję indeks przystanków",
      warming: true,
      progress: index.progress,
      ready: false,
      initializing: index.initializing,
      retryAfter: index.nextRetryAt
        ? Math.max(0, Math.ceil((index.nextRetryAt - Date.now()) / 1000))
        : 0,
    });
    return;
  }

  if (pathname === "/api/map-stops") {
    if (!index.ready) {
      sendJson(res, 503, {
        error: "Indeks przystanków się buduje",
        warming: true,
        progress: index.progress,
      });
      return;
    }
    sendJson(res, 200, {
      stops: index.stops.map((stop) => ({
        id: stop.id,
        name: stop.name,
        x: stop.x,
        y: stop.y,
        types: stop.types,
      })),
    });
    return;
  }

  if (pathname === "/api/nearby") {
    const lat = parseNumber(url.searchParams.get("lat"), CITY_CENTER.lat);
    const lon = parseNumber(url.searchParams.get("lon"), CITY_CENTER.lon);
    if (lat < -90 || lat > 90 || lon < -180 || lon > 180) {
      sendJson(res, 400, { error: "Nieprawidłowe współrzędne" });
      return;
    }
    const limit = Math.max(
      1,
      Math.min(30, Math.round(parseNumber(url.searchParams.get("limit"), 12)))
    );
    const stops = index.nearby(lat, lon, limit);
    sendJson(res, 200, { stops, center: { lat, lon }, city: CITY_NAME });
    return;
  }

  if (pathname === "/api/search") {
    const query = (url.searchParams.get("q") || "").trim().slice(0, 64);
    const stops = index.search(query, 24, hasOrigin ? origin : null);
    sendJson(res, 200, { stops, query });
    return;
  }

  if (pathname === "/api/trains") {
    const stationId = (url.searchParams.get("stationId") || "").trim().slice(0, 32);
    const lat = parseNumber(url.searchParams.get("lat"));
    const lon = parseNumber(url.searchParams.get("lon"));
    const limit = Math.max(
      1,
      Math.min(30, Math.round(parseNumber(url.searchParams.get("limit"), 8)))
    );
    if (!stationId && (!Number.isFinite(lat) || !Number.isFinite(lon))) {
      sendJson(res, 400, { error: "Brak lokalizacji lub stacji" });
      return;
    }
    try {
      const data = await railBoard({ lat, lon, stationId, limit });
      sendJson(res, 200, data);
    } catch (error) {
      log.warn?.(`[koleo] ${error.message}`);
      sendJson(res, 200, {
        ok: false,
        station: null,
        departures: [],
        warning: "Pociągi chwilowo niedostępne",
      });
    }
    return;
  }

  if (pathname === "/api/stop") {
    const id = (url.searchParams.get("id") || "").trim();
    if (!id) {
      sendJson(res, 400, { error: "Brak parametru id" });
      return;
    }
    const stop = index.get(id);
    if (!stop) {
      sendJson(res, 404, { error: "Nie znaleziono przystanku" });
      return;
    }

    const key = stop.id;
    const peek = departuresSwr.peek(key);
    let value = peek.status === "miss" ? null : peek.value;
    let cacheStatus =
      peek.status === "hit" ? "HIT" : peek.status === "stale" ? "STALE" : "MISS";
    let stale = false;
    let warning = null;
    let retryAfter = 0;
    let upstreamError = null;

    if (peek.status === "hit") {
      departuresSwr.hits += 1;
    } else if (peek.status === "stale") {
      departuresSwr.stales += 1;
      fetchDeparturesValue(stop)
        .then((fresh) => departuresSwr.set(key, fresh))
        .catch(() => {});
    } else {
      departuresSwr.misses += 1;
      try {
        value = await fetchDeparturesValue(stop);
        departuresSwr.set(key, value);
      } catch (error) {
        upstreamError = error;
      }
    }

    if (!value) {
      const fallback = departureCache.get(stop.id);
      if (
        fallback &&
        upstreamError &&
        (upstreamError.status === 401 ||
          upstreamError.status === 429 ||
          upstreamError.status >= 500)
      ) {
        value = fallback;
        stale = true;
        cacheStatus = "FALLBACK";
        warning =
          "Jakdojade chwilowo nie odpowiada — pokazuję ostatnie znane odjazdy.";
        retryAfter = Number(upstreamError.retryAfter) || 0;
      } else if (upstreamError && upstreamError.status === 404) {
        value = {
          departures: [],
          savedAt: Date.now(),
          nextRefreshAt: Date.now() + 30000,
        };
        warning = "Ten przystanek nie ma teraz zaplanowanych odjazdów";
        cacheStatus = "EMPTY";
      } else if (upstreamError) {
        throw upstreamError;
      } else {
        value = {
          departures: [],
          savedAt: Date.now(),
          nextRefreshAt: Date.now() + 30000,
        };
      }
    }

    const departures = (value.departures || []).filter(
      (departure) => Number(departure.at) > Date.now() - 5000
    );
    res.setHeader("x-cache", cacheStatus);
    sendJson(res, 200, {
      stop: publicStopWithCodes(stop, hasOrigin ? origin : null),
      departures,
      updatedAt: value.savedAt,
      nextRefreshAt: value.nextRefreshAt,
      stale,
      warning,
      retryAfter,
      cache: cacheStatus,
    });
    return;
  }

  if (pathname === "/api/trip") {
    if (!index.ready) {
      sendJson(res, 503, {
        error: "Indeks przystanków się buduje",
        warming: true,
        progress: index.progress,
      });
      return;
    }

    const toId = (url.searchParams.get("to") || "").trim();
    const toStop = index.get(toId);
    if (!toStop) {
      sendJson(res, 404, { error: "Nie znaleziono przystanku docelowego" });
      return;
    }

    const fromId = (url.searchParams.get("from") || "").trim();
    let origins = [];
    let fromMeta = null;

    if (fromId) {
      const fromStop = index.get(fromId);
      if (!fromStop) {
        sendJson(res, 404, { error: "Nie znaleziono przystanku początkowego" });
        return;
      }
      origins = [{ stop: fromStop, distance: null }];
      fromMeta = {
        mode: "stop",
        stop: index.publicStop(fromStop, hasOrigin ? origin : null),
      };
    } else {
      const lat = parseNumber(url.searchParams.get("lat"));
      const lon = parseNumber(url.searchParams.get("lon"));
      if (
        !Number.isFinite(lat) ||
        !Number.isFinite(lon) ||
        lat < -90 ||
        lat > 90 ||
        lon < -180 ||
        lon > 180
      ) {
        sendJson(res, 400, { error: "Brak współrzędnych początkowych" });
        return;
      }
      const limit = Math.max(
        5,
        Math.min(15, Math.round(parseNumber(url.searchParams.get("limit"), 10)))
      );
      const nearby = index.nearby(lat, lon, limit);
      origins = nearby
        .map((pub) => {
          const internal = index.get(pub.id);
          return internal ? { stop: internal, distance: pub.distance } : null;
        })
        .filter(Boolean);
      fromMeta = {
        mode: "nearby",
        center: { lat, lon },
        stops: nearby.map((pub) => ({
          id: pub.id,
          name: pub.name,
          x: pub.x,
          y: pub.y,
          distance: pub.distance,
          walkMinutes: Number.isFinite(pub.distance)
            ? Math.max(1, Math.round(pub.distance / 80))
            : null,
        })),
      };
    }

    if (!origins.length) {
      sendJson(res, 200, {
        from: fromMeta,
        to: {
          id: toStop.id,
          name: toStop.name,
          x: toStop.x,
          y: toStop.y,
          types: toStop.types,
          lines: toStop.lines,
        },
        connections: [],
        origins: [],
        searchedLines: 0,
        warning: null,
      });
      return;
    }

    const toCodes = new Set((toStop.codes ?? []).map((code) => String(code)));
    const toLineIds = new Set(toStop.lines.map((line) => line.id));
    const sharedLines = new Map();

    for (const originEntry of origins) {
      for (const line of originEntry.stop.lines) {
        if (!toLineIds.has(line.id)) continue;
        let entry = sharedLines.get(line.id);
        if (!entry) {
          entry = { line, origins: [] };
          sharedLines.set(line.id, entry);
        }
        entry.origins.push(originEntry);
      }
    }

    const shared = [...sharedLines.values()]
      .sort((a, b) => a.line.name.localeCompare(b.line.name, "pl", { numeric: true }))
      .slice(0, 12);
    const candidates = [];
    const warnings = [];

    await mapLimit(shared, 2, async (entry) => {
      try {
        const route = await getLineRoute(entry.line.id);
        for (const originEntry of entry.origins) {
          const originCodes = routeCodeSet(originEntry.stop);
          let best = null;
          route.directions.forEach((direction, directionIndex) => {
            const destIndex = firstRouteIndex(direction.stops, toCodes);
            if (destIndex < 0) return;
            const originIndex = firstRouteIndex(direction.stops, originCodes);
            if (originIndex < 0 || originIndex >= destIndex) return;
            const a = direction.stops[originIndex];
            const b = direction.stops[destIndex];
            const minutesA = Number(a.minutes);
            const minutesB = Number(b.minutes);
            const rideMinutes =
              Number.isFinite(minutesA) &&
              Number.isFinite(minutesB) &&
              minutesB > minutesA
                ? Math.round(minutesB - minutesA)
                : Math.max(2, Math.round((destIndex - originIndex) * 2));
            const candidate = {
              originEntry,
              routeStops: direction.stops,
              direction,
              directionIndex,
              destIndex,
              originIndex,
              line: entry.line,
              rideMinutes,
              stopCount: destIndex - originIndex,
            };
            if (
              !best ||
              candidate.rideMinutes < best.rideMinutes ||
              (candidate.rideMinutes === best.rideMinutes &&
                candidate.stopCount < best.stopCount)
            ) {
              best = candidate;
            }
          });
          if (best) candidates.push(best);
        }
      } catch (error) {
        warnings.push(error?.message || "line error");
      }
    });

    const deduped = new Map();
    for (const candidate of candidates) {
      const key = candidate.originEntry.stop.id + "|" + candidate.line.id;
      const previous = deduped.get(key);
      if (
        !previous ||
        candidate.rideMinutes < previous.rideMinutes ||
        (candidate.rideMinutes === previous.rideMinutes &&
          candidate.stopCount < previous.stopCount)
      ) {
        deduped.set(key, candidate);
      }
    }

    const originById = new Map(origins.map((entry) => [entry.stop.id, entry]));
    const ordered = [...deduped.values()].sort((a, b) => {
      const aWalk = Number.isFinite(a.originEntry.distance)
        ? Math.round(a.originEntry.distance / 80)
        : 0;
      const bWalk = Number.isFinite(b.originEntry.distance)
        ? Math.round(b.originEntry.distance / 80)
        : 0;
      return aWalk + a.rideMinutes - (bWalk + b.rideMinutes);
    });
    const departureOrigins = [
      ...new Set(ordered.map((candidate) => candidate.originEntry.stop.id)),
    ].slice(0, 2);
    const departuresByOrigin = new Map();

    await mapLimit(departureOrigins, 1, async (id) => {
      const entry = originById.get(id);
      if (!entry) return;
      try {
        const value = await fetchDeparturesValue(entry.stop);
        departuresByOrigin.set(id, value.departures ?? []);
      } catch {
        // Departures are optional; the connection is still useful without them.
      }
    });

    const connections = [...deduped.values()]
      .map((candidate) => {
        const entry = originById.get(candidate.originEntry.stop.id);
        const walkMinutes = Number.isFinite(entry?.distance)
          ? Math.max(1, Math.round(entry.distance / 80))
          : null;
        const departures = (departuresByOrigin.get(candidate.originEntry.stop.id) ?? [])
          .filter(
            (departure) =>
              departure.lineId === candidate.line.id &&
              headingReaches(
                candidate.routeStops,
                candidate.destIndex,
                departure.heading,
                candidate.direction.heading
              )
          )
          .slice(0, 3)
          .map((departure) => ({
            at: departure.at,
            heading: departure.heading,
            live: departure.live,
          }));
        const waitMinutes = departures.length
          ? Math.max(0, Math.ceil((departures[0].at - Date.now()) / 60000))
          : null;
        const totalMinutes =
          walkMinutes !== null && waitMinutes !== null
            ? walkMinutes + waitMinutes + candidate.rideMinutes
            : null;
        return {
          from: {
            id: candidate.originEntry.stop.id,
            name: candidate.originEntry.stop.name,
            x: candidate.originEntry.stop.x,
            y: candidate.originEntry.stop.y,
            distance: entry?.distance ?? null,
            walkMinutes,
          },
          line: candidate.line,
          direction: candidate.direction.heading,
          stops: candidate.stopCount,
          rideMinutes: candidate.rideMinutes,
          waitMinutes,
          totalMinutes,
          departuresLoaded: departuresByOrigin.has(candidate.originEntry.stop.id),
          departures,
        };
      })
      .sort((a, b) => {
        const rank = (item) =>
          item.departures.length ? 0 : item.departuresLoaded ? 2 : 1;
        const aTimed = rank(a);
        const bTimed = rank(b);
        if (aTimed !== bTimed) return aTimed - bTimed;
        const aScore = a.totalMinutes ?? (a.walkMinutes ?? 0) + a.rideMinutes;
        const bScore = b.totalMinutes ?? (b.walkMinutes ?? 0) + b.rideMinutes;
        return aScore - bScore || (a.walkMinutes ?? 0) - (b.walkMinutes ?? 0);
      })
      .slice(0, 8);

    sendJson(res, 200, {
      from: fromMeta,
      to: {
        id: toStop.id,
        name: toStop.name,
        x: toStop.x,
        y: toStop.y,
        types: toStop.types,
        lines: toStop.lines,
      },
      connections,
      origins: origins.map((entry) => ({
        id: entry.stop.id,
        name: entry.stop.name,
        x: entry.stop.x,
        y: entry.stop.y,
        distance: entry.distance,
        walkMinutes: Number.isFinite(entry.distance)
          ? Math.max(1, Math.round(entry.distance / 80))
          : null,
      })),
      searchedLines: shared.length,
      warning:
        warnings.length > 0
          ? "Część linii nie odpowiedziała — spróbuj ponownie."
          : null,
    });
    return;
  }

  if (pathname === "/api/line") {
    const id = (url.searchParams.get("id") || "").trim();
    if (!id) {
      sendJson(res, 400, { error: "Brak parametru id" });
      return;
    }
    const route = await getLineRoute(id);
    sendJson(res, 200, route);
    return;
  }

  sendJson(res, 404, { error: "Nieznany endpoint" });
}

const MIME = new Map([
  [".html", "text/html; charset=utf-8"],
  [".css", "text/css; charset=utf-8"],
  [".js", "text/javascript; charset=utf-8"],
  [".mjs", "text/javascript; charset=utf-8"],
  [".json", "application/json; charset=utf-8"],
  [".svg", "image/svg+xml"],
  [".png", "image/png"],
  [".jpg", "image/jpeg"],
  [".jpeg", "image/jpeg"],
  [".webp", "image/webp"],
  [".ico", "image/x-icon"],
  [".webmanifest", "application/manifest+json"],
  [".woff2", "font/woff2"],
]);

async function serveStatic(req, res, url) {
  let pathname;
  try {
    pathname = decodeURIComponent(url.pathname);
  } catch {
    sendText(res, 400, "Bad request");
    return;
  }
  if (pathname === "/") pathname = "/index.html";
  if (pathname.includes("\0")) {
    sendText(res, 400, "Bad request");
    return;
  }
  const normalized = path.normalize(pathname).replace(/^([/\\])+/, "");
  const filePath = path.join(PUBLIC_DIR, normalized);
  if (filePath !== PUBLIC_DIR && !filePath.startsWith(PUBLIC_DIR + path.sep)) {
    sendText(res, 403, "Forbidden");
    return;
  }
  try {
    const stat = await fsp.stat(filePath);
    if (!stat.isFile()) {
      sendText(res, 404, "Not found");
      return;
    }
    const data = await fsp.readFile(filePath);
    const ext = path.extname(filePath).toLowerCase();
    res.writeHead(200, {
      "content-type": MIME.get(ext) || "application/octet-stream",
      "content-length": data.length,
      "cache-control": "no-cache",
      "x-content-type-options": "nosniff",
      "referrer-policy": "same-origin",
    });
    if (req.method === "HEAD") res.end();
    else res.end(data);
  } catch (error) {
    if (error?.code === "ENOENT" || error?.code === "EISDIR") {
      sendText(res, 404, "Not found");
    } else {
      log.warn?.(`[static] ${error.message}`);
      sendText(res, 500, "Internal error");
    }
  }
}

warmRailIndex().catch(() => {});

const server = http.createServer(async (req, res) => {
  const started = Date.now();
  let url;
  try {
    url = new URL(req.url || "/", "http://localhost");
  } catch {
    sendText(res, 400, "Bad request");
    return;
  }

  try {
    if (url.pathname.startsWith("/api/")) {
      await handleApi(req, res, url);
    } else if (req.method === "GET" || req.method === "HEAD") {
      await serveStatic(req, res, url);
    } else {
      sendText(res, 405, "Method not allowed");
    }
  } catch (error) {
    const status = error instanceof JakdojadeError ? Math.min(599, error.status || 502) : 500;
    if (status >= 500) {
      log.warn?.(`[api] ${url.pathname}: ${error.message}`);
    }
    if (!res.headersSent) {
      sendJson(res, status, {
        error:
          status >= 500 && status !== 503
            ? "Nie udało się pobrać danych z Jakdojade"
            : error.message,
        detail: error.message,
        retryAfter: Number(error.retryAfter) || 0,
      });
    } else {
      res.end();
    }
  } finally {
    if (url.pathname.startsWith("/api/") && Date.now() - started > 1500) {
      log.info?.(`[api] ${url.pathname} ${Date.now() - started}ms`);
    }
  }
});

const bot = startBot({ token: BOT_TOKEN, webAppUrl: WEBAPP_URL, log });

server.listen(PORT, "0.0.0.0", () => {
  log.info?.(`[server] http://localhost:${PORT}  (${CITY_NAME})`);
  if (!WEBAPP_URL) {
    log.info?.("[server] WEBAPP_URL nie ustawiony — bot/menu button pominięty");
  }
  log.info?.("[server] HTTPS dla Telegrama: cloudflared tunnel --url http://localhost:" + PORT);
});

for (const signal of ["SIGINT", "SIGTERM"]) {
  process.on(signal, () => {
    bot?.stop?.();
    server.close(() => {
      departureCache.flush().finally(() => process.exit(0));
    });
    setTimeout(() => process.exit(0), 2000).unref();
  });
}
