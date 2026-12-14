export const tg = window.Telegram?.WebApp ?? null;

export const $ = (selector, root = document) => root.querySelector(selector);
export const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];

export const CENTER = { lat: 51.11006, lon: 17.03199 };
export const FAV_KEY = "jd.favs.v2";
export const HABITS_KEY = "jd.habits.v1";
export const REFRESH_MS = 25000;
export const NEAREST_LIMIT = 5;
export const NEARBY_MAX_METERS = 3000;
export const SHEET_MIN = 0.26;

export const mapEl = document.getElementById("map");
export const sheet = document.getElementById("sheet");
export const sheetScroll = document.getElementById("sheetScroll");
export const topChrome = document.querySelector(".top");
export const tabbar = document.getElementById("tabbar");
export const tripPage = document.getElementById("tripPage");
export const tripScroll = document.getElementById("tripScroll");
export const favPage = document.getElementById("favPage");
export const favScroll = document.getElementById("favScroll");
export const searchShell = document.getElementById("searchShell");
export const locateBtn = document.getElementById("locateBtn");
export const searchOverlay = document.getElementById("searchOverlay");
export const searchInput = document.getElementById("searchInput");
export const searchClear = document.getElementById("searchClear");
export const searchCancel = document.getElementById("searchCancel");
export const searchResults = document.getElementById("searchResults");
export const lineOverlay = document.getElementById("lineOverlay");
export const linePanel = document.getElementById("linePanel");
export const toastEl = document.getElementById("toast");


export const themeMedia = window.matchMedia("(prefers-color-scheme: dark)");

export const state = {
  nav: "map",
  view: "list",
  sheetDetent: "medium",
  sheetTab: "stops",
  sheetTabTouched: false,
  user: null,
  nearby: [],
  nearbyMode: "city",
  locationFar: false,
  mapStops: [],
  mapStopsLoaded: false,
  favs: loadFavorites(),
  habits: loadHabits(),
  searchMode: "stop",
  trip: {
    from: { mode: "location" },
    to: null,
    loading: false,
    data: null,
    error: null,
    needsOrigin: false,
    preview: null,
    token: 0,
  },
  trains: {
    loading: false,
    data: null,
    error: null,
    token: 0,
    key: "",
  },
  trainStation: null,
  trainDepartures: [],
  trainLoading: false,
  trainError: null,
  trainUpdatedAt: 0,
  trainToken: 0,
  favPreviews: {},
  favPreviewToken: 0,
  stop: null,
  departures: [],
  lineFilter: null,
  loadingStop: false,
  stopError: null,
  stopWarning: null,
  stopStale: false,
  lastUpdated: 0,
  lastStopId: null,
  lastEmptyRefreshAt: 0,
  stopToken: 0,
  nearbyToken: 0,
  warmTimer: null,
  warmStartedAt: 0,
  refreshTimer: null,
  refreshingStop: false,
  locating: false,
  searchToken: 0,
  searchDebounce: null,
  searchStops: [],
  line: null,
  lineDir: 0,
  toastTimer: null,
  indexProgress: null,
};

export const timeFormatter = new Intl.DateTimeFormat("pl-PL", {
  hour: "2-digit",
  minute: "2-digit",
});


export function haptic(style = "light") {
  try {
    tg?.HapticFeedback?.impactOccurred(style);
  } catch {}
}


export function favoriteEntry(value) {
  if (!value) return null;
  const ids =
    typeof value === "string"
      ? [value]
      : [value.id, ...(value.aliases ?? [])].filter(Boolean);
  return (
    state.favs.find(
      (favorite) =>
        ids.includes(favorite.id) ||
        (favorite.aliases ?? []).some((alias) => ids.includes(alias))
    ) ?? null
  );
}

export function isFavorite(value) {
  return Boolean(favoriteEntry(value));
}

export function migrateFavoriteStop(stop) {
  if (!stop?.id) return;
  const ids = new Set([stop.id, ...(stop.aliases ?? [])].filter(Boolean));
  const favorite = state.favs.find(
    (entry) =>
      ids.has(entry.id) ||
      (entry.aliases ?? []).some((alias) => ids.has(alias))
  );
  if (!favorite) return;
  if (
    favorite.id === stop.id &&
    favorite.name === stop.name &&
    Array.isArray(favorite.aliases)
  ) {
    return;
  }
  favorite.id = stop.id;
  favorite.name = stop.name;
  favorite.x = stop.x;
  favorite.y = stop.y;
  favorite.types = stop.types ?? [];
  favorite.lines = stop.lines ?? [];
  favorite.codes = stop.codes ?? [];
  favorite.aliases = stop.aliases ?? [stop.id];
  saveFavorites();
}


export function loadHabits() {
  try {
    const parsed = JSON.parse(localStorage.getItem(HABITS_KEY) || "{}");
    if (!Array.isArray(parsed.events)) return { events: [] };
    return {
      events: parsed.events
        .filter((event) => event && typeof event.at === "number")
        .slice(-200),
    };
  } catch {
    return { events: [] };
  }
}

export function saveHabits() {
  try {
    localStorage.setItem(
      HABITS_KEY,
      JSON.stringify({ events: state.habits.events.slice(-200) })
    );
  } catch {}
}

export function sameDayType(a, b) {
  const weekend = (date) => date.getDay() === 0 || date.getDay() === 6;
  return weekend(a) === weekend(b);
}

export function habitWeight(at, now = Date.now()) {
  const days = Math.max(0, (now - at) / 86400000);
  const recency = Math.exp(-days / 21);
  const eventDate = new Date(at);
  const nowDate = new Date(now);
  const minutes = eventDate.getHours() * 60 + eventDate.getMinutes();
  const nowMinutes = nowDate.getHours() * 60 + nowDate.getMinutes();
  const distance = Math.min(
    Math.abs(minutes - nowMinutes),
    1440 - Math.abs(minutes - nowMinutes)
  );
  const timeBoost = sameDayType(eventDate, nowDate) && distance <= 120 ? 1.7 : 1;
  return recency * timeBoost;
}

export function recordHabit(event) {
  if (!event || !event.at) return;
  state.habits.events.push(event);
  if (state.habits.events.length > 200) {
    state.habits.events.splice(0, state.habits.events.length - 200);
  }
  saveHabits();
}

export function recordStopHabit(stop) {
  if (!stop?.id || !stop?.name) return;
  recordHabit({ type: "stop", id: stop.id, name: stop.name, at: Date.now() });
}

export function recordTripHabit(to, from = null) {
  if (!to?.id || !to?.name) return;
  const fromStop = from?.mode === "stop" ? from.stop : null;
  recordHabit({
    type: "trip",
    toId: to.id,
    toName: to.name,
    fromId: fromStop?.id ?? null,
    fromName: fromStop?.name ?? "Moja lokalizacja",
    at: Date.now(),
  });
}

export function habitStopList(limit = 6, excludeIds = new Set()) {
  const now = Date.now();
  const scores = new Map();
  const labels = new Map();
  for (const event of state.habits.events) {
    const items =
      event.type === "trip"
        ? [
            { id: event.fromId, name: event.fromName, weight: 1.1 },
            { id: event.toId, name: event.toName, weight: 1.25 },
          ]
        : [{ id: event.id, name: event.name, weight: 1 }];
    for (const item of items) {
      if (!item.id || !item.name || excludeIds.has(item.id)) continue;
      if (!labels.has(item.id)) labels.set(item.id, item.name);
      scores.set(
        item.id,
        (scores.get(item.id) ?? 0) + habitWeight(event.at, now) * item.weight
      );
    }
  }
  return [...scores.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, limit)
    .map(([id, score]) => ({ id, name: labels.get(id), score }));
}

export function recentStopList(limit = 5) {
  const seen = new Set();
  const result = [];
  for (const event of [...state.habits.events].reverse()) {
    if (event.type !== "stop" || !event.id || seen.has(event.id)) continue;
    seen.add(event.id);
    result.push({ id: event.id, name: event.name });
    if (result.length >= limit) break;
  }
  return result;
}

export function recentDestinationList(limit = 5) {
  const seen = new Set();
  const result = [];
  for (const event of [...state.habits.events].reverse()) {
    if (event.type !== "trip" || !event.toId || seen.has(event.toId)) continue;
    seen.add(event.toId);
    result.push({ id: event.toId, name: event.toName, at: event.at });
    if (result.length >= limit) break;
  }
  return result;
}

export function timeDestinationList(limit = 3) {
  const now = Date.now();
  const current = new Date(now);
  const seen = new Set();
  const result = [];
  for (const event of [...state.habits.events].reverse()) {
    if (event.type !== "trip" || !event.toId || seen.has(event.toId)) continue;
    const date = new Date(event.at);
    if (!sameDayType(date, current)) continue;
    const minutes = date.getHours() * 60 + date.getMinutes();
    const nowMinutes = current.getHours() * 60 + current.getMinutes();
    const distance = Math.min(
      Math.abs(minutes - nowMinutes),
      1440 - Math.abs(minutes - nowMinutes)
    );
    if (distance > 120) continue;
    seen.add(event.toId);
    result.push({ id: event.toId, name: event.toName, at: event.at });
    if (result.length >= limit) break;
  }
  return result;
}

export async function api(path, { timeout = 25000 } = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeout);
  let response;
  try {
    response = await fetch(path, {
      headers: { accept: "application/json" },
      cache: "no-store",
      signal: controller.signal,
    });
  } catch {
    const error = new Error("Serwer nie odpowiada");
    error.status = 0;
    throw error;
  } finally {
    clearTimeout(timer);
  }
  let data = null;
  try {
    data = await response.json();
  } catch {}
  if (!response.ok) {
    const error = new Error(data?.error || `HTTP ${response.status}`);
    error.status = response.status;
    error.data = data;
    throw error;
  }
  return data;
}

export function stopDistance(stop) {
  if (!stop) return null;
  if (state.nearbyMode !== "nearby") return null;
  if (state.user && Number.isFinite(stop.x) && Number.isFinite(stop.y)) {
    return Math.round(
      haversineMeters(state.user.lat, state.user.lon, stop.y, stop.x)
    );
  }
  return Number.isFinite(stop.distance) ? stop.distance : null;
}

export function haversineMeters(lat1, lon1, lat2, lon2) {
  const rad = Math.PI / 180;
  const dLat = (lat2 - lat1) * rad;
  const dLon = (lon2 - lon1) * rad;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1 * rad) * Math.cos(lat2 * rad) * Math.sin(dLon / 2) ** 2;
  return 6371000 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

export function fmtDistance(meters) {
  if (!Number.isFinite(meters)) return "";
  if (meters < 1000) return `${Math.max(10, Math.round(meters / 10) * 10)} m`;
  return `${(meters / 1000).toFixed(1).replace(".", ",")} km`;
}

export function fmtTime(at) {
  if (!Number.isFinite(at)) return "";
  return timeFormatter.format(new Date(at));
}

export function fmtClock(at) {
  return fmtTime(at);
}

export function countdown(at) {
  if (!Number.isFinite(at)) return "";
  const diff = at - Date.now();
  if (diff < 45000) return "teraz";
  const minutes = Math.ceil(diff / 60000);
  if (minutes < 60) return `${minutes} min`;
  return fmtTime(at);
}

export function plural(count, one, few, many) {
  const absolute = Math.abs(count);
  if (absolute === 1) return one;
  const lastDigit = absolute % 10;
  const lastTwo = absolute % 100;
  if (lastDigit >= 2 && lastDigit <= 4 && !(lastTwo >= 12 && lastTwo <= 14)) return few;
  return many;
}

export function errorText(error) {
  const message = error?.message || "Nie udało się pobrać danych";
  const retryAfter = Number(error?.data?.retryAfter) || 0;
  if (retryAfter > 60) {
    return `${message} Odczekaj około ${Math.ceil(retryAfter / 60)} min.`;
  }
  return message;
}

export function esc(value) {
  return String(value ?? "").replace(/[&<>"']/g, (character) => {
    switch (character) {
      case "&":
        return "&amp;";
      case "<":
        return "&lt;";
      case ">":
        return "&gt;";
      case '"':
        return "&quot;";
      case "'":
        return "&#39;";
      default:
        return character;
    }
  });
}

export function showToast(message) {
  if (!message) return;
  toastEl.textContent = message;
  toastEl.hidden = false;
  clearTimeout(state.toastTimer);
  state.toastTimer = setTimeout(() => {
    toastEl.hidden = true;
  }, 2300);
}

export function loadFavorites() {
  try {
    const parsed = JSON.parse(localStorage.getItem(FAV_KEY) || "[]");
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((item) => item && typeof item.id === "string").slice(0, 40);
  } catch {
    return [];
  }
}

export function saveFavorites() {
  try {
    localStorage.setItem(FAV_KEY, JSON.stringify(state.favs.slice(0, 40)));
  } catch {}
}