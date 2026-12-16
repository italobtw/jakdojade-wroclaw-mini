import https from "node:https";
import { singleflight } from "./cache.mjs";

const agent = new https.Agent({ rejectUnauthorized: false, keepAlive: true });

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
  if (cache.size > 400) {
    const oldest = cache.keys().next().value;
    if (oldest) cache.delete(oldest);
  }
  cache.set(key, { at: Date.now(), value });
  return value;
}

function portalRequest(path, { method = "GET", headers = {}, body, timeout = 7000 } = {}) {
  return new Promise((resolve, reject) => {
    const url = new URL("https://portalpasazera.pl" + path);
    const request = https.request(
      {
        hostname: url.hostname,
        path: url.pathname + url.search,
        method,
        headers: {
          "user-agent": "jakdojade-wroclaw-mini/1.0 (+https://jakdojade-wroclaw-mini.onrender.com)",
          "accept-language": "pl-PL,pl;q=0.9",
          ...headers,
        },
        agent,
      },
      (response) => {
        const chunks = [];
        response.on("data", (chunk) => chunks.push(chunk));
        response.on("end", () => {
          resolve({
            status: response.statusCode || 0,
            text: Buffer.concat(chunks).toString("utf8"),
          });
        });
      }
    );
    request.on("error", reject);
    request.setTimeout(timeout, () => request.destroy(new Error("Portal Pasażera timeout")));
    if (body) request.write(body);
    request.end();
  });
}

export function portalStationSlug(name) {
  return String(name ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/ł/g, "l")
    .replace(/Ł/g, "L")
    .replace(/[^A-Za-z0-9]+/g, "+")
    .replace(/^\+|\+$/g, "");
}

async function fetchPortalSid(slug) {
  const key = `portal:sid:${slug}`;
  const hit = cacheGet(key, 6 * 60 * 60 * 1000);
  if (hit) return hit;
  return singleflight(key, async () => {
    try {
      const response = await portalRequest(`/KatalogStacji?stacja=${encodeURIComponent(slug)}`);
      if (response.status !== 200) return null;
      const link = response.text.match(/href="\/Wyswietlacz\?sid=([^"&]+)/);
      if (!link) return null;
      return cacheSet(key, decodeURIComponent(link[1]));
    } catch {
      return null;
    }
  });
}

function parsePortalDelay(value) {
  if (!value) return 0;
  const parts = String(value).split(":").map(Number);
  if (parts.length !== 3 || parts.some((part) => !Number.isFinite(part))) return 0;
  return Math.max(0, parts[0] * 3600 + parts[1] * 60 + parts[2]);
}

function normalizePortalPlatform(value) {
  return String(value ?? "")
    .replace(/^peron\s*/i, "")
    .split(/[\/,]/)[0]
    .trim();
}

function normalizePortalBoard(data) {
  const map = new Map();
  const trains = Array.isArray(data?.Pociagi) ? data.Pociagi : [];
  for (const train of trains) {
    const number = String(train?.NumerPociaguWyjazdowy ?? "").trim();
    const arrivalNumber = String(train?.NumerPociaguWjazdowy ?? "").trim();
    if (!number && !arrivalNumber) continue;
    const platform = normalizePortalPlatform(train?.PeronTorOdjazdowy);
    const value = {
      train: number || arrivalNumber,
      arrivalTrain: arrivalNumber,
      carrier: String(train?.KodPrzewoznika ?? "").trim(),
      category: String(train?.KategoriaHandlowaWyjazdowa ?? "").trim(),
      name: String(train?.NazwaPociagu ?? "").trim(),
      scheduled: String(train?.GodzinaOdjazdu ?? "").trim(),
      delaySeconds: parsePortalDelay(train?.OpoznienieOdjazdu),
      platform: platform || null,
      platformChanged: Boolean(train?.CzyZmianaPeronu),
      canceled: Boolean(train?.CzyOdwolany),
      destination: train?.StacjeKoncowe?.at?.(-1)?.Nazwa ?? "",
    };
    if (value.train) map.set(value.train, value);
    if (value.arrivalTrain) map.set(value.arrivalTrain, value);
  }
  return map;
}

async function fetchPortalBoardUncached(slug, sid) {
  const body = `s=${encodeURIComponent(`${sid}#O#brak`)}&m=0`;
  const response = await portalRequest("/Wyswietlacz/PobierzDaneTablicy", {
    method: "POST",
    headers: {
      "content-type": "application/x-www-form-urlencoded; charset=UTF-8",
      "x-requested-with": "XMLHttpRequest",
      referer: `https://portalpasazera.pl/Wyswietlacz?sid=${sid}`,
    },
    body,
    timeout: 6000,
  });
  if (response.status !== 200) return null;
  const text = response.text.trim();
  if (!text || !text.startsWith("{")) return null;
  try {
    return normalizePortalBoard(JSON.parse(text));
  } catch {
    return null;
  }
}

function withTimeout(promise, ms) {
  return new Promise((resolve) => {
    let settled = false;
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      resolve(new Map());
    }, ms);
    promise
      .then((value) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve(value ?? new Map());
      })
      .catch(() => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve(new Map());
      });
  });
}

export async function portalDelaysForStation(stationName) {
  const slug = portalStationSlug(stationName);
  if (!slug) return new Map();
  const key = `portal:board:${slug}`;
  const hit = cacheGet(key, 25 * 1000);
  if (hit) return hit;
  const pending = singleflight(key, async () => {
    try {
      let sid = await fetchPortalSid(slug);
      if (!sid) return new Map();
      let board = await fetchPortalBoardUncached(slug, sid);
      if (!board) {
        cache.delete(`portal:sid:${slug}`);
        sid = await fetchPortalSid(slug);
        if (sid) board = await fetchPortalBoardUncached(slug, sid);
      }
      return cacheSet(key, board ?? new Map());
    } catch {
      return new Map();
    }
  });
  return withTimeout(pending, 1000);
}

export function portalCacheStats() {
  return { size: cache.size };
}
