/**
 * ZQ-206 · Process-local cache for GET /api/friends/ladder.
 *
 * Bottleneck: every read runs rateLadderWithDeltas over the full confirmed
 * match set. Points are already persisted; ratings are not. A short TTL cache
 * (same idea as ZQ-178 SSR seed cache / network-coach CACHE_TTL) makes warm
 * SSR + client fetches cheap. Invalidate on score confirm / points writes.
 *
 * Does NOT change points or rating formulas.
 */

export const LADDER_RESPONSE_CACHE_TTL_MS = 60_000;

type Entry = {
  expires: number;
  body: unknown;
  /** generation when stored — stale if generation moved */
  gen: number;
};

let generation = 1;
const store = new Map<string, Entry>();

export function ladderCacheKey(parts: {
  format: string;
  metric: string;
  cityId: string;
  /** guest | phone — session may inject self into roster */
  selfKey: string;
}): string {
  return `${parts.format}|${parts.metric}|${parts.cityId}|${parts.selfKey}`;
}

export function getCachedLadderResponse(key: string): unknown | null {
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
}

export function setCachedLadderResponse(key: string, body: unknown): void {
  store.set(key, {
    expires: Date.now() + LADDER_RESPONSE_CACHE_TTL_MS,
    body,
    gen: generation,
  });
}

/** Drop all ladder API responses (confirm / points / roster change). */
export function invalidateLadderResponseCache(reason?: string): void {
  generation += 1;
  store.clear();
  if (reason && process.env.NODE_ENV !== "production") {
    console.info("[ladder-cache] invalidate", reason, "gen", generation);
  }
}

export function ladderResponseCacheStats(): {
  generation: number;
  size: number;
  ttlMs: number;
} {
  return {
    generation,
    size: store.size,
    ttlMs: LADDER_RESPONSE_CACHE_TTL_MS,
  };
}

/** Test helper — not used in production routes. */
export function __resetLadderResponseCacheForTests(): void {
  generation = 1;
  store.clear();
}
