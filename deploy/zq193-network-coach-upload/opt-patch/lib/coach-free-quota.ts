/**
 * ZQ-193 · Free-tier display stub (Yanqing 2026-12-08 / 2026-12-09).
 * AI 对话：免费 10 次；AI 视频分析：免费 5 次（分池，不再共用 10）。
 * 真人网络教练：共享免费池（默认 1）；发 N 个教练扣 N 条。
 * localStorage only — no billing DB / no payment rails.
 */

export const AI_CHAT_FREE_TOTAL = 10;
export const AI_VIDEO_FREE_TOTAL = 5;
/** @deprecated Use AI_CHAT_FREE_TOTAL; kept for older UI imports. */
export const AI_FREE_TOTAL = AI_CHAT_FREE_TOTAL;
export const NETWORK_FREE_TOTAL = 1;
export const COACH_FREE_QUOTA_EVENT = "tennis-coach-free-quota-changed";

const STORAGE_KEY = "tennis-coach-free-quota-v2";
/** Migrate once from ZQ-190 v1 (aiUsed shared pool). */
const LEGACY_STORAGE_KEY = "tennis-coach-free-quota-v1";

export type CoachFreeQuotaState = {
  /** Billable AI 对话 sends already used from free pool. */
  aiChatUsed: number;
  /** Billable AI 视频分析 sends already used from free pool. */
  aiVideoUsed: number;
  /** Billable network sends already used (1 per target coach). */
  networkUsed: number;
};

function clampUsed(n: number, max: number): number {
  if (!Number.isFinite(n) || n < 0) return 0;
  return Math.min(max, Math.floor(n));
}

function storageKeyFor(userKey?: string | null, base = STORAGE_KEY): string {
  const id = String(userKey || "").trim();
  return id ? `${base}:${id}` : base;
}

function emptyState(): CoachFreeQuotaState {
  return { aiChatUsed: 0, aiVideoUsed: 0, networkUsed: 0 };
}

function normalizeState(raw: Partial<CoachFreeQuotaState> & { aiUsed?: number }): CoachFreeQuotaState {
  // Legacy v1 had aiUsed (shared). Prefer explicit chat/video; else map aiUsed → chat.
  const chat =
    raw.aiChatUsed != null
      ? Number(raw.aiChatUsed)
      : raw.aiUsed != null
        ? Number(raw.aiUsed)
        : 0;
  return {
    aiChatUsed: clampUsed(chat, AI_CHAT_FREE_TOTAL),
    aiVideoUsed: clampUsed(Number(raw.aiVideoUsed || 0), AI_VIDEO_FREE_TOTAL),
    networkUsed: clampUsed(Number(raw.networkUsed || 0), NETWORK_FREE_TOTAL),
  };
}

export function readFreeQuota(userKey?: string | null): CoachFreeQuotaState {
  if (typeof window === "undefined") return emptyState();
  try {
    const key = storageKeyFor(userKey);
    let raw = window.localStorage.getItem(key);
    if (!raw) {
      const legacy = window.localStorage.getItem(storageKeyFor(userKey, LEGACY_STORAGE_KEY));
      if (legacy) {
        const migrated = normalizeState(JSON.parse(legacy) as Partial<CoachFreeQuotaState> & { aiUsed?: number });
        writeFreeQuota(migrated, userKey);
        return migrated;
      }
      return emptyState();
    }
    return normalizeState(JSON.parse(raw) as Partial<CoachFreeQuotaState> & { aiUsed?: number });
  } catch {
    return emptyState();
  }
}

export function writeFreeQuota(state: CoachFreeQuotaState, userKey?: string | null): void {
  if (typeof window === "undefined") return;
  try {
    const next = normalizeState(state);
    window.localStorage.setItem(storageKeyFor(userKey), JSON.stringify(next));
    window.dispatchEvent(new CustomEvent(COACH_FREE_QUOTA_EVENT));
  } catch {
    /* ignore */
  }
}

export function aiChatFreeRemaining(state: CoachFreeQuotaState): number {
  return Math.max(0, AI_CHAT_FREE_TOTAL - clampUsed(state.aiChatUsed, AI_CHAT_FREE_TOTAL));
}

export function aiVideoFreeRemaining(state: CoachFreeQuotaState): number {
  return Math.max(0, AI_VIDEO_FREE_TOTAL - clampUsed(state.aiVideoUsed, AI_VIDEO_FREE_TOTAL));
}

/** Combined remaining for compact badges that still say「AI」. */
export function aiFreeRemaining(state: CoachFreeQuotaState): number {
  return aiChatFreeRemaining(state) + aiVideoFreeRemaining(state);
}

export function networkFreeRemaining(state: CoachFreeQuotaState): number {
  return Math.max(0, NETWORK_FREE_TOTAL - clampUsed(state.networkUsed, NETWORK_FREE_TOTAL));
}

export type ConsumeFreeQuotaOpts = {
  /** Consume 1 from AI 对话 pool. */
  aiChat?: boolean;
  /** Consume 1 from AI 视频分析 pool. */
  aiVideo?: boolean;
  /**
   * @deprecated Prefer aiChat / aiVideo.
   * Legacy single AI flag → counted as 对话.
   */
  ai?: boolean;
  /**
   * How many real-coach targets this send hits (N coaches → try to burn N).
   * Alias: network: true means count 1.
   */
  networkCount?: number;
  network?: boolean;
};

/** Burn free slots; never blocks send; no payment. Returns updated state. */
export function consumeFreeQuota(
  state: CoachFreeQuotaState,
  opts: ConsumeFreeQuotaOpts,
  userKey?: string | null,
): CoachFreeQuotaState {
  const next = { ...state };
  const wantChat = Boolean(opts.aiChat || (opts.ai && !opts.aiVideo));
  const wantVideo = Boolean(opts.aiVideo);
  if (wantChat && aiChatFreeRemaining(next) > 0) next.aiChatUsed += 1;
  if (wantVideo && aiVideoFreeRemaining(next) > 0) next.aiVideoUsed += 1;

  let networkHits = 0;
  if (typeof opts.networkCount === "number" && Number.isFinite(opts.networkCount)) {
    networkHits = Math.max(0, Math.floor(opts.networkCount));
  } else if (opts.network) {
    networkHits = 1;
  }
  for (let i = 0; i < networkHits; i += 1) {
    if (networkFreeRemaining(next) <= 0) break;
    next.networkUsed += 1;
  }

  writeFreeQuota(next, userKey);
  return next;
}

export function freeLabelZh(
  kind: "ai" | "aiChat" | "aiVideo" | "network",
  remaining: number,
): string {
  if (kind === "aiChat") {
    return remaining > 0
      ? `对话免费剩 ${remaining}/${AI_CHAT_FREE_TOTAL}`
      : "对话免费已用完 · 按草案价";
  }
  if (kind === "aiVideo") {
    return remaining > 0
      ? `视频免费剩 ${remaining}/${AI_VIDEO_FREE_TOTAL}`
      : "视频免费已用完 · 按草案价";
  }
  if (kind === "ai") {
    return remaining > 0
      ? `AI 免费剩 对话${Math.min(remaining, AI_CHAT_FREE_TOTAL)}/${AI_CHAT_FREE_TOTAL} · 视频见视频指导`
      : "AI 免费已用完 · 按草案价";
  }
  return remaining > 0
    ? `真人免费剩 ${remaining}/${NETWORK_FREE_TOTAL}（按教练计）`
    : "真人免费已用完 · 按草案价";
}

export function freeLabelEn(
  kind: "ai" | "aiChat" | "aiVideo" | "network",
  remaining: number,
): string {
  if (kind === "aiChat") {
    return remaining > 0
      ? `Chat free ${remaining}/${AI_CHAT_FREE_TOTAL}`
      : "Chat free used up · draft price";
  }
  if (kind === "aiVideo") {
    return remaining > 0
      ? `Video free ${remaining}/${AI_VIDEO_FREE_TOTAL}`
      : "Video free used up · draft price";
  }
  if (kind === "ai") {
    return remaining > 0
      ? `AI free left (chat pool)`
      : "AI free used up · draft price";
  }
  return remaining > 0
    ? `Human free ${remaining}/${NETWORK_FREE_TOTAL} (per coach)`
    : "Human free used up · draft price";
}
