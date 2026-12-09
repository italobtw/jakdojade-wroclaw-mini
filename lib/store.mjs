import fs from "node:fs/promises";
import path from "node:path";

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export class DepartureCache {
  constructor({
    file,
    maxEntries = 200,
    maxAgeMs = 6 * 60 * 60 * 1000,
    log = console,
  } = {}) {
    this.file = file;
    this.maxEntries = maxEntries;
    this.maxAgeMs = maxAgeMs;
    this.log = log;
    this.entries = new Map();
    this.saveTimer = null;
    this.saving = null;
  }

  async load() {
    if (!this.file) return;
    try {
      const raw = JSON.parse(await fs.readFile(this.file, "utf8"));
      const entries = raw?.entries && typeof raw.entries === "object" ? raw.entries : {};
      const now = Date.now();
      for (const [key, value] of Object.entries(entries)) {
        if (!value || !Array.isArray(value.departures)) continue;
        if (now - Number(value.savedAt || 0) > this.maxAgeMs) continue;
        this.entries.set(key, value);
      }
      this.trim();
      if (this.entries.size) {
        this.log.info?.(`[cache] wczytano ${this.entries.size} przystanków z odjazdami`);
      }
    } catch (error) {
      if (error?.code !== "ENOENT") {
        this.log.warn?.(`[cache] nieczytelny cache odjazdów: ${error.message}`);
      }
    }
  }

  get(key) {
    const value = this.entries.get(key);
    if (!value) return null;
    if (Date.now() - Number(value.savedAt || 0) > this.maxAgeMs) {
      this.entries.delete(key);
      return null;
    }
    this.entries.delete(key);
    this.entries.set(key, value);
    return value;
  }

  set(key, value) {
    const departures = Array.isArray(value?.departures)
      ? value.departures.slice(0, 40)
      : [];
    this.entries.delete(key);
    this.entries.set(key, {
      departures,
      savedAt: Number(value?.savedAt) || Date.now(),
      nextRefreshAt: Number(value?.nextRefreshAt) || 0,
    });
    this.trim();
    this.scheduleSave();
  }

  trim() {
    while (this.entries.size > this.maxEntries) {
      const oldest = this.entries.keys().next().value;
      this.entries.delete(oldest);
    }
  }

  scheduleSave() {
    if (this.saveTimer) return;
    this.saveTimer = setTimeout(() => {
      this.saveTimer = null;
      this.flush().catch((error) => {
        this.log.warn?.(`[cache] zapis odjazdów: ${error.message}`);
      });
    }, 1200);
    this.saveTimer.unref?.();
  }

  async flush() {
    if (!this.file) return;
    if (this.saving) return this.saving;
    this.saving = (async () => {
      const payload = {
        version: 1,
        savedAt: Date.now(),
        entries: Object.fromEntries(this.entries),
      };
      await fs.mkdir(path.dirname(this.file), { recursive: true });
      const tmp = `${this.file}.tmp`;
      await fs.writeFile(tmp, JSON.stringify(payload), "utf8");
      await fs.rename(tmp, this.file);
    })().finally(() => {
      this.saving = null;
    });
    return this.saving;
  }
}