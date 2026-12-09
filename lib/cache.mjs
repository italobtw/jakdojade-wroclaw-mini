const inflight = new Map();

export function singleflight(key, fn) {
  if (inflight.has(key)) return inflight.get(key);
  const promise = (async () => {
    try {
      return await fn();
    } finally {
      inflight.delete(key);
    }
  })();
  inflight.set(key, promise);
  return promise;
}

export class SwrCache {
  constructor({ max = 500, freshMs = 45_000, staleMs = 75_000 } = {}) {
    this.max = max;
    this.freshMs = freshMs;
    this.staleMs = staleMs;
    this.map = new Map();
    this.hits = 0;
    this.stales = 0;
    this.misses = 0;
  }

  peek(key) {
    const entry = this.map.get(key);
    if (!entry) return { status: "miss" };
    const age = Date.now() - entry.at;
    if (age < this.freshMs) {
      return { status: "hit", value: entry.value, ageMs: age };
    }
    if (age < this.freshMs + this.staleMs) {
      return { status: "stale", value: entry.value, ageMs: age };
    }
    this.map.delete(key);
    return { status: "miss" };
  }

  set(key, value) {
    if (this.map.has(key)) {
      this.map.delete(key);
    } else if (this.map.size >= this.max) {
      this.map.delete(this.map.keys().next().value);
    }
    this.map.set(key, { at: Date.now(), value });
  }

  stats() {
    return {
      size: this.map.size,
      hits: this.hits,
      stales: this.stales,
      misses: this.misses,
    };
  }
}