import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";

const API_BASE = "https://api.jakdojade.pl";
const USER_AGENT =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export class JakdojadeError extends Error {
  constructor(message, status = 502, code = "", data = null) {
    super(message);
    this.name = "JakdojadeError";
    this.status = status;
    this.code = code;
    this.data = data;
  }
}

function b64url(input) {
  return Buffer.from(input)
    .toString("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
}

function sha256b64(text) {
  return b64url(crypto.createHash("sha256").update(String(text), "utf8").digest());
}

function hmacSha512b64(key, text) {
  return b64url(crypto.createHmac("sha512", String(key)).update(String(text), "utf8").digest());
}

function rateLimitMessage(data) {
  if (
    data?.error_name === "rate_limited" ||
    data?.error_code === 1015 ||
    /rate.?limit/i.test(String(data?.title || ""))
  ) {
    return "Jakdojade chwilowo ogranicza dostęp z tego adresu. Spróbuj ponownie później.";
  }
  return "Jakdojade chwilowo ogranicza liczbę zapytań. Spróbuj ponownie za chwilę.";
}

function longRateLimitError(data, retryAfter) {
  const error = new JakdojadeError(rateLimitMessage(data), 429, "RATE_LIMITED", data);
  error.retryAfter = retryAfter;
  return error;
}

function paramPairs(params) {
  const pairs = [];
  for (const [key, value] of Object.entries(params ?? {})) {
    if (value === undefined || value === null) continue;
    const values = Array.isArray(value) ? value : [value];
    for (const item of values) {
      pairs.push([String(key).toLowerCase(), String(item)]);
    }
  }
  pairs.sort((a, b) => {
    if (a[0] < b[0]) return -1;
    if (a[0] > b[0]) return 1;
    if (a[1] < b[1]) return -1;
    if (a[1] > b[1]) return 1;
    return 0;
  });
  return pairs;
}

function canonicalParams(params) {
  const pairs = paramPairs(params);
  if (!pairs.length) return "";
  const search = new URLSearchParams();
  for (const [key, value] of pairs) search.append(key, value);
  return search
    .toString()
    .replace(/:/g, "%3A")
    .replace(/%20/g, "+")
    .replace(/ /g, "+")
    .replace(/\(/g, "%28")
    .replace(/\)/g, "%29")
    .replace(/'/g, "%27")
    .replace(/,/g, "%2C")
    .replace(/;/g, "%3B");
}

class Semaphore {
  constructor(limit) {
    this.limit = limit;
    this.active = 0;
    this.waiters = [];
  }

  async run(fn) {
    await this.acquire();
    try {
      return await fn();
    } finally {
      this.release();
    }
  }

  acquire() {
    if (this.active < this.limit) {
      this.active += 1;
      return Promise.resolve();
    }
    return new Promise((resolve) => this.waiters.push(resolve));
  }

  release() {
    const next = this.waiters.shift();
    if (next) next();
    else this.active = Math.max(0, this.active - 1);
  }
}

export class JakdojadeClient {
  constructor({
    maxConcurrency = 4,
    log = console,
    dataDir = null,
    minIntervalMs = 300,
  } = {}) {
    this.log = log;
    this.sessions = [];
    this.sessionPromise = null;
    this.sessionCursor = 0;
    this.sessionLoaded = false;
    this.dataDir = dataDir;
    this.sessionFile = dataDir ? path.join(dataDir, "session.json") : null;
    this.cooldownFile = dataDir ? path.join(dataDir, "rate-limit.json") : null;
    this.cooldownLoaded = false;
    this.cooldownUntil = 0;
    this.minIntervalMs = Math.max(0, Number(minIntervalMs) || 0);
    this.nextRequestAt = 0;
    this.cache = new Map();
    this.sem = new Semaphore(Math.max(1, maxConcurrency));
  }

  async waitCooldown() {
    while (Date.now() < this.cooldownUntil) {
      await sleep(Math.min(1000, Math.max(50, this.cooldownUntil - Date.now())));
    }
  }

  async loadCooldown() {
    if (this.cooldownLoaded) return;
    this.cooldownLoaded = true;
    if (!this.cooldownFile) return;
    try {
      const data = JSON.parse(await fs.readFile(this.cooldownFile, "utf8"));
      const until = Number(data?.until) || 0;
      if (until > Date.now()) {
        this.cooldownUntil = Math.max(this.cooldownUntil, until);
        this.log.info?.(
          `[jakdojade] aktywna pauza do ${new Date(until).toISOString()}`
        );
      } else if (until) {
        await fs.unlink(this.cooldownFile);
      }
    } catch {
      // no cooldown file
    }
  }

  async persistCooldown(ms) {
    const until = Math.max(this.cooldownUntil, Date.now() + Math.max(0, ms));
    this.cooldownUntil = until;
    if (!this.cooldownFile) return;
    try {
      await fs.mkdir(this.dataDir, { recursive: true });
      const tmp = `${this.cooldownFile}.tmp`;
      await fs.writeFile(tmp, JSON.stringify({ until }), "utf8");
      await fs.rename(tmp, this.cooldownFile);
    } catch (error) {
      this.log.warn?.(`[jakdojade] nie zapisano pauzy: ${error.message}`);
    }
  }

  async clearCooldown() {
    this.cooldownUntil = 0;
    if (!this.cooldownFile) return;
    try {
      await fs.unlink(this.cooldownFile);
    } catch {}
  }

  async assertAvailable() {
    await this.loadCooldown();
    const remaining = this.cooldownUntil - Date.now();
    if (remaining > 120000) {
      const error = new JakdojadeError(rateLimitMessage(null), 429, "RATE_LIMITED");
      error.retryAfter = Math.ceil(remaining / 1000);
      throw error;
    }
    if (remaining > 0) await this.waitCooldown();
  }

  async pace() {
    const now = Date.now();
    const wait = Math.max(0, this.nextRequestAt - now);
    this.nextRequestAt = Math.max(now, this.nextRequestAt) + this.minIntervalMs;
    if (wait > 0) await sleep(wait);
  }

  async loadSessionFromDisk() {
    if (this.sessionLoaded) return;
    this.sessionLoaded = true;
    if (process.env.JD_PROFILE_LOGIN && process.env.JD_PASSWORD_HASH) {
      this.sessions.push({
        deviceId:
          process.env.JD_DEVICE_ID || `device-web-${crypto.randomUUID()}`,
        profileLogin: process.env.JD_PROFILE_LOGIN,
        passwordHash: process.env.JD_PASSWORD_HASH,
        createdAt: Date.now(),
      });
      this.log.info?.("[jakdojade] sesja z ENV");
      return;
    }
    if (!this.sessionFile) return;
    try {
      const data = JSON.parse(await fs.readFile(this.sessionFile, "utf8"));
      if (data?.deviceId && data?.profileLogin && data?.passwordHash) {
        this.sessions.push({
          deviceId: data.deviceId,
          profileLogin: data.profileLogin,
          passwordHash: data.passwordHash,
          createdAt: Number(data.savedAt) || 0,
        });
        this.log.info?.("[jakdojade] sesja z cache");
      }
    } catch {
      // no cached session
    }
  }

  async saveSessionToDisk(session) {
    if (!this.sessionFile) return;
    try {
      await fs.mkdir(this.dataDir, { recursive: true });
      await fs.writeFile(
        this.sessionFile,
        JSON.stringify({ ...session, savedAt: Date.now() }),
        "utf8"
      );
    } catch (error) {
      this.log.warn?.(`[jakdojade] nie zapisano sesji: ${error.message}`);
    }
  }

  async removeSessionFromDisk() {
    if (!this.sessionFile) return;
    try {
      await fs.unlink(this.sessionFile);
    } catch {}
  }

  async session() {
    if (!this.sessionLoaded) await this.loadSessionFromDisk();
    if (this.sessions.length) {
      const session = this.sessions[this.sessionCursor % this.sessions.length];
      this.sessionCursor += 1;
      return session;
    }
    if (!this.sessionPromise) {
      this.sessionPromise = this.createSession().finally(() => {
        this.sessionPromise = null;
      });
    }
    return this.sessionPromise;
  }

  async createSession() {
    let lastError = null;
    for (let attempt = 0; attempt < 4; attempt += 1) {
      await this.assertAvailable();
      const deviceId = crypto.randomUUID();
      const headers = {
        "user-agent": USER_AGENT,
        accept: "application/json, text/plain, */*",
        "accept-language": "pl-PL,pl;q=0.9,en;q=0.8",
        "content-type": "application/json",
        origin: "https://jakdojade.pl",
        referer: "https://jakdojade.pl/",
        "x-jd-param-user-device-id": deviceId,
        "x-jd-param-app-platform": "web",
        "x-jd-param-app-version": "1.0.0",
        "x-jd-param-locale": "pl",
      };
      try {
        const response = await fetch(`${API_BASE}/api/profiles/v2/register-anonymous`, {
          method: "POST",
          headers,
          body: "{}",
          signal: AbortSignal.timeout(20000),
        });
        const data = await response.json().catch(() => null);
        if (response.ok && data?.profileLogin && data?.passwordHash) {
          const session = {
            deviceId,
            profileLogin: data.profileLogin,
            passwordHash: data.passwordHash,
            createdAt: Date.now(),
          };
          this.sessions.push(session);
          if (this.sessions.length > 5) this.sessions.shift();
          await this.saveSessionToDisk(session);
          this.log.info?.("[jakdojade] nowa sesja anonimowa");
          return session;
        }
        lastError = new JakdojadeError(
          data?.error?.errorMessage || `Rejestracja sesji: HTTP ${response.status}`,
          response.status || 502,
          data?.error?.errorCode || "",
          data
        );
        if (response.status !== 429) break;
        const retryAfter = Number(response.headers.get("retry-after")) || 0;
        if (retryAfter > 120) {
          await this.persistCooldown(retryAfter * 1000);
          throw longRateLimitError(data, retryAfter);
        }
        const delay = retryAfter > 0 ? retryAfter * 1000 : 4000 * (attempt + 1);
        this.cooldownUntil = Math.max(this.cooldownUntil, Date.now() + delay);
        await this.waitCooldown();
      } catch (error) {
        if (error instanceof JakdojadeError && error.retryAfter > 120) throw error;
        lastError = error;
        await sleep(1500 * (attempt + 1));
      }
    }
    throw lastError instanceof JakdojadeError
      ? lastError
      : new JakdojadeError("Nie udało się utworzyć sesji Jakdojade", 502);
  }

  retireSession(session) {
    const index = this.sessions.indexOf(session);
    if (index >= 0) this.sessions.splice(index, 1);
    if (!this.sessions.length) this.removeSessionFromDisk();
  }

  async request(path, params = {}, options = {}) {
    const method = options.method ?? "GET";
    const body = options.body;
    const ttl = options.ttl ?? 0;
    const cacheKey = `${method} ${path}?${paramPairs(params)
      .map(([key, value]) => `${key}=${value}`)
      .join("&")}${body === undefined ? "" : " body:" + JSON.stringify(body)}`;

    if (ttl > 0) {
      const hit = this.cache.get(cacheKey);
      if (hit) {
        if (hit.pending) return hit.pending;
        if (hit.expires > Date.now()) return hit.value;
        this.cache.delete(cacheKey);
      }
    }

    const pending = this.execute(path, params, method, body, cacheKey, ttl);
    if (ttl > 0) {
      this.cache.set(cacheKey, { pending, expires: 0 });
      pending.catch(() => this.cache.delete(cacheKey));
    }
    return pending;
  }

  async execute(path, params, method, body, cacheKey, ttl) {
    let lastError = null;
    for (let attempt = 0; attempt < 4; attempt += 1) {
      await this.assertAvailable();
      const session = await this.session();
      const timestamp = String(Math.floor(Date.now() / 1000));
      const url = new URL(API_BASE + path);
      for (const [key, value] of paramPairs(params)) {
        url.searchParams.append(key, value);
      }
      const headers = this.headers(session, path, params, body, timestamp);

      let response;
      try {
        response = await this.sem.run(async () => {
          await this.pace();
          return fetch(url, {
            method,
            headers,
            body: body === undefined ? undefined : JSON.stringify(body),
            signal: AbortSignal.timeout(30000),
          });
        });
      } catch (error) {
        lastError = error;
        await sleep(350 * (attempt + 1));
        continue;
      }

      const text = await response.text();
      let data = null;
      try {
        data = text ? JSON.parse(text) : null;
      } catch {
        data = null;
      }

      if (response.ok && data) {
        if (this.cooldownUntil) await this.clearCooldown();
        if (ttl > 0) {
          this.cache.set(cacheKey, { value: data, expires: Date.now() + ttl });
          if (this.cache.size > 500) {
            const now = Date.now();
            for (const [key, entry] of this.cache) {
              if (!entry.pending && entry.expires <= now) this.cache.delete(key);
            }
          }
        }
        return data;
      }

      const code = data?.error?.errorCode || data?.debug?.message || "";
      const message =
        response.status === 429
          ? rateLimitMessage(data)
          : data?.displayModel?.message ||
            data?.error?.errorMessage ||
            `Jakdojade HTTP ${response.status}`;

      if (response.status === 429) {
        const retryAfter = Number(response.headers.get("retry-after")) || 0;
        if (retryAfter > 120) {
          await this.persistCooldown(retryAfter * 1000);
          throw longRateLimitError(data, retryAfter);
        }
        if (attempt < 3) {
          const delay = retryAfter > 0 ? retryAfter * 1000 : 4000 * (attempt + 1);
          this.cooldownUntil = Math.max(this.cooldownUntil, Date.now() + delay);
          lastError = new JakdojadeError(message, 429, "RATE_LIMITED", data);
          this.log.warn?.(`[jakdojade] 429 — pauza ${Math.round(delay / 1000)}s`);
          await this.waitCooldown();
          continue;
        }
      }

      if (response.status === 401 && attempt < 3) {
        this.retireSession(session);
        lastError = new JakdojadeError(message, 401, code, data);
        await sleep(250);
        continue;
      }

      throw new JakdojadeError(message, response.status || 502, code, data);
    }

    throw lastError instanceof JakdojadeError
      ? lastError
      : new JakdojadeError("Jakdojade nie odpowiada", 502);
  }

  headers(session, path, params, body, timestamp) {
    const signature = this.sign(session, path, params, body, timestamp);
    return {
      "user-agent": USER_AGENT,
      accept: "application/json, text/plain, */*",
      "accept-language": "pl-PL,pl;q=0.9,en;q=0.8",
      "content-type": "application/json",
      origin: "https://jakdojade.pl",
      referer: "https://jakdojade.pl/",
      "x-jd-param-user-device-id": session.deviceId,
      "x-jd-param-app-platform": "web",
      "x-jd-param-app-version": "1.0.0",
      "x-jd-param-locale": "pl",
      "x-jd-timestamp": timestamp,
      "x-jd-sign": signature,
      "x-jd-param-profile-login": session.profileLogin,
      "x-jd-security-version": "4",
      "x-jd-ticket-system-version": "33",
    };
  }

  sign(session, path, params, body, timestamp) {
    const bodyHash =
      body === undefined || body === null || body === ""
        ? ""
        : sha256b64(typeof body === "string" ? body : JSON.stringify(body));
    const canonical = canonicalParams(params);
    const paramsHash = canonical ? sha256b64(canonical) : "";
    const cleanPath = path.split("?")[0].toLowerCase();
    const message = [cleanPath, timestamp, session.profileLogin, bodyHash, paramsHash].join("_");
    return hmacSha512b64(session.passwordHash, message);
  }
}
