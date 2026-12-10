import fs from "node:fs/promises";
import path from "node:path";
import { normalizeName, slugify, smartTitle } from "./text.mjs";

export const CITY = "WROCLAW";
export const CITY_NAME = "Wrocław";
export const CITY_CENTER = { lat: 51.10988, lon: 17.03671 };

const INDEX_TTL = 30 * 24 * 60 * 60 * 1000;
const LINE_DETAIL_TTL = 12 * 60 * 60 * 1000;
const LINES_TTL = 15 * 60 * 1000;
const GROUP_RADIUS_M = 180;
const BUILD_DELAY_MS = 3000;
const MAX_GROUP_CODES = 24;
const OPERATORS = new Set(["MPK_WROCLAW", "UM_WROCLAW"]);

const RAD = Math.PI / 180;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export function haversineMeters(lat1, lon1, lat2, lon2) {
  const dLat = (lat2 - lat1) * RAD;
  const dLon = (lon2 - lon1) * RAD;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1 * RAD) * Math.cos(lat2 * RAD) * Math.sin(dLon / 2) ** 2;
  return 6371000 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function lineType(vehicleType) {
  if (vehicleType === "VEHICLE_TYPE_TRAM") return "tram";
  if (vehicleType === "VEHICLE_TYPE_BUS") return "bus";
  return "other";
}

function compareLines(a, b) {
  const an = Number.parseInt(a.name, 10);
  const bn = Number.parseInt(b.name, 10);
  const aNum = Number.isFinite(an);
  const bNum = Number.isFinite(bn);
  if (aNum && bNum && an !== bn) return an - bn;
  if (aNum !== bNum) return aNum ? -1 : 1;
  return a.name.localeCompare(b.name, "pl", { numeric: true });
}

async function mapLimit(items, limit, fn) {
  const results = new Array(items.length);
  let cursor = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (true) {
      const index = cursor;
      cursor += 1;
      if (index >= items.length) return;
      results[index] = await fn(items[index], index);
    }
  });
  await Promise.all(workers);
  return results;
}

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

export class StopIndex {
  constructor(client, { dataDir = "data", log = console, onProgress = null } = {}) {
    this.client = client;
    this.log = log;
    this.onProgress = onProgress;
    this.dataDir = dataDir;
    this.file = path.join(dataDir, "stops.json");
    this.stops = [];
    this.byId = new Map();
    this.builtAt = 0;
    this.error = null;
    this.refreshing = null;
    this.initializing = false;
    this.nextRetryAt = 0;
    this.progress = { phase: "idle", done: 0, total: 0 };
  }

  get ready() {
    return this.stops.length > 0;
  }

  get building() {
    return Boolean(this.refreshing);
  }

  async init({ force = false } = {}) {
    this.initializing = true;
    try {
      await this.loadFromDisk();
      if (this.stops.length && !force) {
        if (Date.now() - this.builtAt > INDEX_TTL) {
          this.log.info?.(
            "[stops] cache jest starszy niż 30 dni — używam go; odśwież ręcznie: npm run rebuild-stops"
          );
        }
        return;
      }
      try {
        await this.refresh();
      } catch (error) {
        this.error = error.message;
        if (error.retryAfter) {
          this.nextRetryAt = Date.now() + error.retryAfter * 1000;
        }
        this.log.warn?.(`[stops] nie udało się zbudować indeksu: ${error.message}`);
      }
    } finally {
      this.initializing = false;
    }
  }

  async loadFromDisk() {
    try {
      const raw = JSON.parse(await fs.readFile(this.file, "utf8"));
      if (Array.isArray(raw?.stops) && raw.stops.length) {
        this.stops = raw.stops;
        this.builtAt = Number(raw.builtAt) || 0;
        this.error = null;
        this.mergePlatformStops();
        this.log.info?.(`[stops] wczytano ${this.stops.length} przystanków z cache`);
      }
    } catch (error) {
      if (error?.code !== "ENOENT") {
        this.log.warn?.(`[stops] cache nieczytelny: ${error.message}`);
      }
    }
  }

  refresh() {
    if (this.refreshing) return this.refreshing;
    this.refreshing = this.build()
      .then(async (stops) => {
        this.stops = this.mergePlatformStops(stops);
        this.builtAt = Date.now();
        this.error = null;
        this.progress = { phase: "done", done: stops.length, total: stops.length };
        await this.saveToDisk();
        this.log.info?.(`[stops] gotowe: ${stops.length} przystanków`);
        return stops;
      })
      .finally(() => {
        this.refreshing = null;
      });
    return this.refreshing;
  }

  async fetchLines() {
    const data = await this.client.request(
      "/api/jd/v1/schedule/lines",
      { city_symbol: CITY },
      { ttl: LINES_TTL }
    );
    const lines = [];
    for (const operator of data?.transportOperators ?? []) {
      const symbol = operator?.transportOperator?.transportOperatorSymbol;
      if (!OPERATORS.has(symbol)) continue;
      for (const line of operator?.lines ?? []) {
        if (line.lineVehicleType !== "VEHICLE_TYPE_TRAM" && line.lineVehicleType !== "VEHICLE_TYPE_BUS") {
          continue;
        }
        if (symbol === "UM_WROCLAW" && !/^[12]\d{2}$/.test(line.lineName)) {
          continue;
        }
        lines.push({
          id: line.lineId,
          name: line.lineName,
          type: lineType(line.lineVehicleType),
        });
      }
    }
    return lines;
  }

  async build() {
    const lines = await this.fetchLines();
    if (!lines.length) throw new Error("Jakdojade nie zwrócił linii MPK/UM");

    const total = lines.length;
    this.progress = { phase: "lines", done: 0, total };
    const platforms = new Map();
    let succeeded = 0;
    let failed = 0;

    await mapLimit(lines, 1, async (line) => {
      try {
        const detail = await this.client.request(
          "/api/jd/v1/schedule/line",
          { city_symbol: CITY, line_id: line.id },
          { ttl: LINE_DETAIL_TTL }
        );
        succeeded += 1;
        for (const direction of detail?.directions ?? []) {
          const heading = direction?.lineHeadingText ? smartTitle(direction.lineHeadingText) : "";
          for (const lineStop of direction?.stops ?? []) {
            const stopPoint = lineStop?.stopPoint;
            const code = stopPoint?.stopPointCode ? String(stopPoint.stopPointCode) : "";
            const x = Number(stopPoint?.coordinate?.x_lon);
            const y = Number(stopPoint?.coordinate?.y_lat);
            if (!code || !Number.isFinite(x) || !Number.isFinite(y)) continue;

            let platform = platforms.get(code);
            if (!platform) {
              platform = {
                code,
                name: stopPoint.stopName || "",
                x,
                y,
                lines: new Map(),
                headings: new Set(),
              };
              platforms.set(code, platform);
            }
            platform.lines.set(line.id, line);
            if (heading) platform.headings.add(heading);
          }
        }
      } catch (error) {
        if (error.retryAfter && error.retryAfter > 120) {
          this.nextRetryAt = Date.now() + error.retryAfter * 1000;
          throw error;
        }
        failed += 1;
        this.log.warn?.(`[stops] linia ${line.name}: ${error.message}`);
      } finally {
        this.progress = { phase: "lines", done: succeeded + failed, total };
        this.onProgress?.(this.progress);
        if (succeeded + failed < total) await sleep(BUILD_DELAY_MS);
      }
    });

    if (succeeded < 5 || succeeded / total < 0.5) {
      throw new Error(`Pobrano tylko ${succeeded}/${total} linii — przerywam`);
    }
    if (!platforms.size) throw new Error("Indeks przystanków jest pusty");

    const groups = [];
    const byName = new Map();
    const ordered = [...platforms.values()].sort((a, b) => a.code.localeCompare(b.code));

    for (const platform of ordered) {
      const norm = normalizeName(platform.name);
      if (!norm) continue;
      let bucket = byName.get(norm);
      if (!bucket) {
        bucket = [];
        byName.set(norm, bucket);
      }
      let group = bucket.find(
        (candidate) =>
          haversineMeters(candidate.y, candidate.x, platform.y, platform.x) <= GROUP_RADIUS_M
      );
      if (!group) {
        group = {
          id: "",
          name: smartTitle(platform.name),
          norm,
          x: platform.x,
          y: platform.y,
          count: 0,
          codes: [],
          lineMap: new Map(),
        };
        bucket.push(group);
        groups.push(group);
      }
      group.count += 1;
      group.x = (group.x * (group.count - 1) + platform.x) / group.count;
      group.y = (group.y * (group.count - 1) + platform.y) / group.count;
      group.codes.push(platform.code);
      for (const line of platform.lines.values()) {
        group.lineMap.set(`${line.type}:${line.name}`, line);
      }
    }

    const stops = [];
    for (const group of groups) {
      const codes = [...new Set(group.codes)].sort((a, b) => {
        const an = Number(a);
        const bn = Number(b);
        if (Number.isFinite(an) && Number.isFinite(bn) && an !== bn) return an - bn;
        return a.localeCompare(b);
      });
      if (!codes.length) continue;
      const lines = [...group.lineMap.values()].sort(compareLines);
      const types = [];
      if (lines.some((line) => line.type === "tram")) types.push("tram");
      if (lines.some((line) => line.type === "bus")) types.push("bus");
      stops.push({
        id: `${slugify(group.name)}-${codes[0]}`,
        name: group.name,
        norm: group.norm,
        x: Number(group.x.toFixed(6)),
        y: Number(group.y.toFixed(6)),
        codes: codes.slice(0, MAX_GROUP_CODES),
        lines,
        types,
      });
    }

    stops.sort((a, b) => a.name.localeCompare(b.name, "pl", { numeric: true }));
    if (!stops.length) throw new Error("Nie udało się pogrupować przystanków");
    return stops;
  }

  mergePlatformStops(stops = this.stops) {
    const baseName = (value) =>
      smartTitle(String(value || "").replace(/\s+\d{1,2}$/, "").trim() || value);
    const groups = [];
    const byBase = new Map();

    for (const stop of stops) {
      if (!stop || !Array.isArray(stop.codes) || !stop.codes.length) continue;
      const name = baseName(stop.name);
      const norm = normalizeName(name);
      if (!norm) continue;
      let bucket = byBase.get(norm);
      if (!bucket) {
        bucket = [];
        byBase.set(norm, bucket);
      }
      let group = bucket.find(
        (candidate) =>
          haversineMeters(candidate.y, candidate.x, stop.y, stop.x) <= 500
      );
      if (!group) {
        group = {
          ...stop,
          name,
          norm,
          x: stop.x,
          y: stop.y,
          codes: [...stop.codes],
          lines: [...(stop.lines ?? [])],
          types: [...(stop.types ?? [])],
          aliases: [...(stop.aliases ?? [stop.id])],
          platforms: stop.platforms ?? 1,
          count: 1,
        };
        bucket.push(group);
        groups.push(group);
        continue;
      }

      group.count += 1;
      group.x = (group.x * (group.count - 1) + stop.x) / group.count;
      group.y = (group.y * (group.count - 1) + stop.y) / group.count;
      for (const code of stop.codes) {
        if (!group.codes.includes(code)) group.codes.push(code);
      }
      for (const line of stop.lines ?? []) {
        if (!group.lines.some((item) => item.id === line.id)) {
          group.lines.push(line);
        }
      }
      for (const type of stop.types ?? []) {
        if (!group.types.includes(type)) group.types.push(type);
      }
      for (const alias of stop.aliases ?? [stop.id]) {
        if (!group.aliases.includes(alias)) group.aliases.push(alias);
      }
      group.platforms += stop.platforms ?? 1;
      group.norm = norm;
    }

    const byId = new Map();
    for (const group of groups) {
      group.codes = [...new Set(group.codes)]
        .sort((a, b) => {
          const an = Number(a);
          const bn = Number(b);
          if (Number.isFinite(an) && Number.isFinite(bn) && an !== bn) return an - bn;
          return String(a).localeCompare(String(b));
        })
        .slice(0, 48);
      group.lines = group.lines.sort(compareLines);
      group.types = [...new Set(group.types)];
      group.x = Number(group.x.toFixed(6));
      group.y = Number(group.y.toFixed(6));
      group.name = baseName(group.name);
      group.norm = normalizeName(group.name);
      group.platforms = Math.max(1, group.platforms ?? 1);
      for (const alias of group.aliases ?? [group.id]) byId.set(alias, group);
      byId.set(group.id, group);
    }

    this.stops = groups;
    this.byId = byId;
    return groups;
  }

  async saveToDisk() {
    const payload = { version: 1, city: CITY, builtAt: this.builtAt, stops: this.stops };
    const json = JSON.stringify(payload);
    try {
      await fs.mkdir(this.dataDir, { recursive: true });
      const tmp = `${this.file}.tmp`;
      await fs.writeFile(tmp, json, "utf8");
      await fs.rename(tmp, this.file);
    } catch (error) {
      this.log.warn?.(`[stops] nie udało się zapisać cache: ${error.message}`);
    }
  }

  publicStop(stop, origin = null) {
    return {
      id: stop.id,
      name: stop.name,
      x: stop.x,
      y: stop.y,
      types: stop.types,
      lines: stop.lines.map((line) => ({ id: line.id, name: line.name, type: line.type })),
      lineCount: stop.lines.length,
      codes: stop.codes,
      aliases: stop.aliases ?? [stop.id],
      distance: origin
        ? Math.round(haversineMeters(origin.lat, origin.lon, stop.y, stop.x))
        : null,
    };
  }

  nearby(lat, lon, limit = 12) {
    if (!this.stops.length) return [];
    const origin = { lat, lon };
    return this.stops
      .map((stop) => ({
        stop,
        distance: haversineMeters(lat, lon, stop.y, stop.x),
      }))
      .sort((a, b) => a.distance - b.distance)
      .slice(0, clamp(limit, 1, 30))
      .map(({ stop }) => this.publicStop(stop, origin));
  }

  search(query, limit = 24, origin = null) {
    const normalized = normalizeName(query);
    if (normalized.length < 2) return [];
    const tokens = normalized.split(" ").filter(Boolean);
    const scored = [];

    for (const stop of this.stops) {
      const name = stop.norm;
      let score = 0;
      if (name === normalized) score = 1000;
      else if (name.startsWith(normalized)) score = 820;
      else if (name.includes(normalized)) score = 640;
      else if (tokens.every((token) => name.includes(token))) score = 540;
      else {
        const words = name.split(" ");
        if (tokens.every((token) => words.some((word) => word.startsWith(token)))) score = 460;
      }
      if (!score) continue;
      score += Math.min(30, stop.lines.length * 2);
      if (origin) {
        score -= Math.min(140, haversineMeters(origin.lat, origin.lon, stop.y, stop.x) / 90);
      }
      scored.push({ stop, score });
    }

    scored.sort((a, b) => b.score - a.score);
    return scored
      .slice(0, clamp(limit, 1, 40))
      .map(({ stop }) => this.publicStop(stop, origin));
  }

  get(id) {
    return this.byId.get(id) ?? this.stops.find((stop) => stop.id === id) ?? null;
  }
}
