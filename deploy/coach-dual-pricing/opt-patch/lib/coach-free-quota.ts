/**
 * ZQ-190 · Free-tier display stub (Yanqing 2026-12-08).
 * AI: 10 free billable sends (对话+视频共用).
 * Real coaches: 1 free send per user shared across all network coaches.
 * localStorage only — no billing DB / no payment rails.
 */

export const AI_FREE_TOTAL = 10;
export const NETWORK_FREE_TOTAL = 1;
export const COACH_FREE_QUOTA_EVENT = "tennis-coach-free-quota-changed";

const STORAGE_KEY = "tennis-coach-free-quota-v1";

export type CoachFreeQuotaState = {
  /** Billable AI sends already used from free pool. */
  aiUsed: number;
  /** Billable network sends already used from free pool (shared across 许曙东/南哥). */
  networkUsed: number;
};

function clampUsed(n: number, max: number): number {
  if (!Number.isFinite(n) || n < 0) return 0;
  return Math.min(max, Math.floor(n));
}

export function readFreeQuota(userKey?: string | null): CoachFreeQuotaState {
  if (typeof window === "undefined") return { aiUsed: 0, networkUsed: 0 };
  try {
    const raw = window.localStorage.getItem(storageKeyFor(userKey));
    if (!raw) return { aiUsed: 0, networkUsed: 0 };
    const data = JSON.parse(raw) as Partial<CoachFreeQuotaState>;
    return {
      aiUsed: clampUsed(Number(data.aiUsed || 0), AI_FREE_TOTAL),
      networkUsed: clampUsed(Number(data.networkUsed || 0), NETWORK_FREE_TOTAL),
    };
  } catch {
    return { aiUsed: 0, networkUsed: 0 };
  }
}

function storageKeyFor(userKey?: string | null): string {
  const id = String(userKey || "").trim();
  return id ? `${STORAGE_KEY}:${id}` : STORAGE_KEY;
}

export function writeFreeQuota(state: CoachFreeQuotaState, userKey?: string | null): void {
  if (typeof window === "undefined") return;
  try {
    const next: CoachFreeQuotaState = {
      aiUsed: clampUsed(state.aiUsed, AI_FREE_TOTAL),
      networkUsed: clampUsed(state.networkUsed, NETWORK_FREE_TOTAL),
    };
    window.localStorage.setItem(storageKeyFor(userKey), JSON.stringify(next));
  } catch {
    /* ignore */
  }
}

export function aiFreeRemaining(state: CoachFreeQuotaState): number {
  return Math.max(0, AI_FREE_TOTAL - clampUsed(state.aiUsed, AI_FREE_TOTAL));
}

export function networkFreeRemaining(state: CoachFreeQuotaState): number {
  return Math.max(0, NETWORK_FREE_TOTAL - clampUsed(state.networkUsed, NETWORK_FREE_TOTAL));
}

/** Consume one free slot per target that still has free remaining. Returns updated state. */
export function consumeFreeQuota(
  state: CoachFreeQuotaState,
  opts: { ai?: boolean; network?: boolean },
  userKey?: string | null,
): CoachFreeQuotaState {
  const next = { ...state };
  if (opts.ai && aiFreeRemaining(next) > 0) next.aiUsed += 1;
  if (opts.network && networkFreeRemaining(next) > 0) next.networkUsed += 1;
  writeFreeQuota(next, userKey);
  return next;
}

export function freeLabelZh(kind: "ai" | "network", remaining: number): string {
  if (kind === "ai") {
    return remaining > 0 ? `免费剩 ${remaining}/${AI_FREE_TOTAL}` : "免费已用完 · 按草案价";
  }
  return remaining > 0 ? `免费剩 ${remaining}/${NETWORK_FREE_TOTAL}` : "免费已用完 · 按草案价";
}

export function freeLabelEn(kind: "ai" | "network", remaining: number): string {
  if (kind === "ai") {
    return remaining > 0 ? `Free left ${remaining}/${AI_FREE_TOTAL}` : "Free used up · draft price";
  }
  return remaining > 0 ? `Free left ${remaining}/${NETWORK_FREE_TOTAL}` : "Free used up · draft price";
}
