/**
 * ZQ-206 unit tests for ladder-response-cache semantics (plain JS mirror).
 * Run: node --test deploy/zq-ladder-half-second/tests/*.mjs
 */
import { describe, it, beforeEach } from "node:test";
import assert from "node:assert/strict";

const LADDER_RESPONSE_CACHE_TTL_MS = 60_000;

function makeCache() {
  let generation = 1;
  const store = new Map();
  return {
    key(parts) {
      return `${parts.format}|${parts.metric}|${parts.cityId}|${parts.selfKey}`;
    },
    get(key) {
      const hit = store.get(key);
      if (!hit) return null;
      if (hit.gen !== generation) {
        store.delete(key);
        return null;
      }
      if (hit.expires <= Date.now()) {
        store.delete(key);
        return null;
      }
      return hit.body;
    },
    set(key, body) {
      store.set(key, {
        expires: Date.now() + LADDER_RESPONSE_CACHE_TTL_MS,
        body,
        gen: generation,
      });
    },
    invalidate() {
      generation += 1;
      store.clear();
    },
    stats() {
      return { generation, size: store.size, ttlMs: LADDER_RESPONSE_CACHE_TTL_MS };
    },
    /** test-only: force expiry */
    expireNow(key) {
      const hit = store.get(key);
      if (hit) hit.expires = Date.now() - 1;
    },
  };
}

describe("ladder-response-cache", () => {
  /** @type {ReturnType<typeof makeCache>} */
  let cache;

  beforeEach(() => {
    cache = makeCache();
  });

  it("miss then hit returns same body", () => {
    const k = cache.key({
      format: "singles",
      metric: "points",
      cityId: "wuxi",
      selfKey: "guest",
    });
    assert.equal(cache.get(k), null);
    const body = { ok: true, rows: [{ id: "a", points: 10 }], cache: "hit" };
    cache.set(k, body);
    assert.deepEqual(cache.get(k), body);
    assert.equal(cache.stats().size, 1);
  });

  it("keys isolate format/metric/city/self", () => {
    const a = cache.key({
      format: "singles",
      metric: "points",
      cityId: "wuxi",
      selfKey: "guest",
    });
    const b = cache.key({
      format: "singles",
      metric: "rating",
      cityId: "wuxi",
      selfKey: "guest",
    });
    const c = cache.key({
      format: "singles",
      metric: "points",
      cityId: "shanghai",
      selfKey: "guest",
    });
    const d = cache.key({
      format: "singles",
      metric: "points",
      cityId: "wuxi",
      selfKey: "u:138",
    });
    cache.set(a, { k: "a" });
    cache.set(b, { k: "b" });
    cache.set(c, { k: "c" });
    cache.set(d, { k: "d" });
    assert.equal(cache.get(a).k, "a");
    assert.equal(cache.get(b).k, "b");
    assert.equal(cache.get(c).k, "c");
    assert.equal(cache.get(d).k, "d");
  });

  it("invalidate bumps generation and clears", () => {
    const k = cache.key({
      format: "singles",
      metric: "points",
      cityId: "",
      selfKey: "guest",
    });
    cache.set(k, { ok: 1 });
    assert.ok(cache.get(k));
    const gen0 = cache.stats().generation;
    cache.invalidate();
    assert.equal(cache.get(k), null);
    assert.equal(cache.stats().size, 0);
    assert.equal(cache.stats().generation, gen0 + 1);
  });

  it("expired entry is treated as miss", () => {
    const k = cache.key({
      format: "singles",
      metric: "points",
      cityId: "wuxi",
      selfKey: "guest",
    });
    cache.set(k, { ok: 1 });
    cache.expireNow(k);
    assert.equal(cache.get(k), null);
  });

  it("does not invent points/rating — opaque body passthrough", () => {
    const k = cache.key({
      format: "singles",
      metric: "points",
      cityId: "wuxi",
      selfKey: "guest",
    });
    const body = {
      rows: [
        {
          points: 42,
          pointsProvisional: false,
          rating: 7.512,
          ratingProvisional: true,
        },
      ],
    };
    cache.set(k, body);
    assert.deepEqual(cache.get(k), body);
  });
});
