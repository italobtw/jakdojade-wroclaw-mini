import { singleflight } from "./cache.mjs";
import { haversineMeters } from "./stops.mjs";

const BASE = "https://api.koleo.pl/v2/main";
const HEADERS = {
  accept: "application/json",
  "X-KOLEO-Version": "2",
  "user-agent": "jakdojade-wroclaw-mini/1.0 (+https://jakdojade-wroclaw-mini.onrender.com)",
};

const cache = new Map();

function cacheGet(key, ttl) {
  const entry = cache.get(key);
  if (!entry) return null;
  if (Date.now() - entry.at > ttl) {
    cache.delete(key);
    return null;
  }
  return entry.value;
}

function cacheSet(key, value) {
  if (cache.size > 600) {
    const oldest = cache.keys().next().value;
    if (oldest) cache.delete(oldest);
  }
  cache.set(key, { at: Date.now(), value });
  return value;
}

async function koleoGet(path) {
  const response = await fetch(BASE + path, {
    headers: HEADERS,
    signal: AbortSignal.timeout(9000),
  });
  if (!response.ok) {
    const error = new Error(`Koleo HTTP ${response.status}`);
    error.status = response.status;
    throw error;
  }
  return response.json();
}

export function warsawDate(date = new Date()) {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/Warsaw",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(date);
}

async function getBrands() {
  const key = "koleo:brands";
  const hit = cacheGet(key, 24 * 60 * 60 * 1000);
  if (hit) return hit;
  return singleflight(key, async () => {
    const list = await koleoGet("/brands");
    const map = new Map((Array.isArray(list) ? list : []).map((brand) => [brand.id, brand]));
    return cacheSet(key, map);
  });
}

export async function nearestRailStation(lat, lon) {
  const key = `koleo:nearest:${lat.toFixed(3)}:${lon.toFixed(3)}`;
  const hit = cacheGet(key, 5 * 60 * 1000);
  if (hit) return hit;
  return singleflight(key, async () => {
    const station = await koleoGet(`/stations/near/${lat.toFixed(6)}/${lon.toFixed(6)}`);
    if (!station?.id) return null;
    const value = {
      id: station.id,
      name: station.name,
      slug: station.name_slug,
      lat: Number(station.latitude),
      lon: Number(station.longitude),
      distance: Number.isFinite(Number(station.latitude))
        ? Math.round(haversineMeters(lat, lon, Number(station.latitude), Number(station.longitude)))
        : null,
    };
    return cacheSet(key, value);
  });
}

export async function railStationById(id) {
  const key = `koleo:station:${id}`;
  const hit = cacheGet(key, 24 * 60 * 60 * 1000);
  if (hit) return hit;
  return singleflight(key, async () => {
    const station = await koleoGet(`/stations/by_id/${encodeURIComponent(id)}`);
    if (!station?.id) return null;
    return cacheSet(key, {
      id: station.id,
      name: station.name,
      slug: station.name_slug,
      lat: Number(station.latitude),
      lon: Number(station.longitude),
      distance: null,
    });
  });
}

function brandTextColor(hex) {
  const value = String(hex ?? "").replace("#", "");
  if (value.length !== 6) return "#ffffff";
  const r = parseInt(value.slice(0, 2), 16);
  const g = parseInt(value.slice(2, 4), 16);
  const b = parseInt(value.slice(4, 6), 16);
  const luminance = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  return luminance > 0.6 ? "#111111" : "#ffffff";
}

function normalizeDeparture(item, brandMap) {
  const time = Date.parse(item?.departure ?? item?.arrival ?? "");
  if (!Number.isFinite(time)) return null;
  const rawName = String(item.train_full_name ?? "").trim();
  const [number, ...rest] = rawName.split(/\s+/);
  const brand = brandMap.get(item.brand_id) ?? null;
  const destination = Array.isArray(item.stations) ? item.stations.at(-1) : null;
  return {
    time,
    train: number || rawName,
    name: rest.join(" "),
    brand: brand?.display_name || brand?.name || "",
    brandColor: brand?.color || null,
    brandTextColor: brand?.color ? brandTextColor(brand.color) : "#ffffff",
    destination: destination?.name || "",
    destinationSlug: destination?.slug || "",
    platform: String(item.platform ?? "").trim(),
    track: String(item.track ?? "").trim(),
  };
}

async function departuresForDate(stationId, date, brandMap) {
  const key = `koleo:deps:${stationId}:${date}`;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at <= 45 * 1000) return hit.value;
  return singleflight(key, async () => {
    try {
      const list = await koleoGet(
        `/timetables/${encodeURIComponent(stationId)}/${date}/departures`
      );
      const normalized = (Array.isArray(list) ? list : [])
        .map((item) => normalizeDeparture(item, brandMap))
        .filter(Boolean)
        .sort((a, b) => a.time - b.time);
      return cacheSet(key, normalized);
    } catch (error) {
      const stale = cache.get(key);
      if (stale?.value) return stale.value;
      throw error;
    }
  });
}

export async function railDepartures(stationId, limit = 8) {
  const brandMap = await getBrands().catch(() => new Map());
  const now = Date.now();
  const count = Math.max(1, Math.min(30, limit));
  const list = await departuresForDate(stationId, warsawDate(), brandMap);
  let upcoming = list.filter((item) => item.time >= now - 60 * 1000);
  if (upcoming.length < Math.min(count, 4)) {
    try {
      const tomorrow = new Date(now + 24 * 60 * 60 * 1000);
      const nextDay = await departuresForDate(
        stationId,
        warsawDate(tomorrow),
        brandMap
      );
      upcoming = upcoming
        .concat(nextDay.filter((item) => item.time >= now - 60 * 1000))
        .sort((a, b) => a.time - b.time);
    } catch {
      // keep today's board if tomorrow is unavailable
    }
  }
  return upcoming.slice(0, count);
}

async function railStationsIndex() {
  const key = "koleo:stations:rail";
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < 24 * 60 * 60 * 1000) return hit.value;
  return singleflight(key, async () => {
    try {
      const list = await koleoGet("/stations");
      const stations = (Array.isArray(list) ? list : [])
        .filter(
          (station) =>
            station &&
            station.transport_mode === "rail" &&
            !station.is_group &&
            Number.isFinite(Number(station.latitude)) &&
            Number.isFinite(Number(station.longitude))
        )
        .map((station) => ({
          id: station.id,
          name: station.name,
          slug: station.name_slug,
          lat: Number(station.latitude),
          lon: Number(station.longitude),
        }));
      return cacheSet(key, stations);
    } catch (error) {
      const stale = cache.get(key);
      if (stale?.value) return stale.value;
      throw error;
    }
  });
}

export async function nearbyRailStations(lat, lon, { radius = 15000, limit = 3 } = {}) {
  const list = await railStationsIndex();
  return list
    .map((station) => ({
      ...station,
      distance: Math.round(haversineMeters(lat, lon, station.lat, station.lon)),
    }))
    .filter((station) => station.distance <= radius)
    .sort((a, b) => a.distance - b.distance)
    .slice(0, Math.max(1, Math.min(8, limit)));
}

export async function railBoard({
  lat,
  lon,
  stationId,
  limit = 8,
  stationLimit = 3,
  radius = 15000,
} = {}) {
  let stationList = [];
  if (stationId) {
    const station = await railStationById(stationId);
    if (station) stationList = [station];
  } else if (Number.isFinite(lat) && Number.isFinite(lon)) {
    stationList = await nearbyRailStations(lat, lon, {
      radius,
      limit: stationLimit,
    });
  }
  if (!stationList.length) {
    return { ok: false, station: null, departures: [], stations: [] };
  }
  const primaryCount = Math.max(1, Math.min(30, limit));
  let stations = await Promise.all(
    stationList.map(async (station, index) => {
      let departures = [];
      try {
        departures = await railDepartures(
          station.id,
          index === 0 ? primaryCount : 4
        );
      } catch {
        departures = [];
      }
      return { ...station, departures };
    })
  );
  stations = stations.filter(
    (station, index) => index === 0 || station.departures.length > 0
  );
  const primary = stations[0];
  return {
    ok: true,
    station: primary,
    departures: primary.departures,
    stations,
    fetchedAt: Date.now(),
    attribution: "Dane: Koleo / PKP",
  };
}
