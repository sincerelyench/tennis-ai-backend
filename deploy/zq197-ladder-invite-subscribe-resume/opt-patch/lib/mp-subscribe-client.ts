/**
 * H5 (web-view) helper: ask the native mini-program shell to show
 * wx.requestSubscribeMessage via navigateTo(/pages/subscribe/…).
 *
 * ZQ-197: invite/challenge must NOT be blocked by subscribe.
 * Persist pending invite context, prefer resume via navigateBack on the
 * native side, and request subscribe AFTER the in-app invite is sent.
 */
export type MpSubscribeEvent =
  | "ladder"
  | "invite"
  | "invite_accepted"
  | "score_confirm"
  | "message";

export type PendingInviteKind = "match" | "challenge";

export type PendingInvite = {
  buddyId: string;
  buddyName: string;
  kind: PendingInviteKind;
  openIntro: boolean;
  cityId?: string;
  surface?: "match" | "ladder";
  /** UI step hint: e.g. "send" | "found" | "compose" */
  step?: string;
  /** true once /api/friends/intros create succeeded (or local fallback) */
  sent?: boolean;
  createdAt: number;
};

export const PENDING_INVITE_STORAGE_KEY = "zq_pending_ladder_invite_v1";

declare global {
  interface Window {
    wx?: {
      miniProgram?: {
        navigateTo?: (opts: { url: string }) => void;
        getEnv?: (cb: (res: { miniprogram?: boolean }) => void) => void;
      };
    };
    __wxjs_environment?: string;
  }
}

export function isWeChatMiniProgram(): boolean {
  if (typeof window === "undefined") return false;
  if (window.__wxjs_environment === "miniprogram") return true;
  const ua = typeof navigator !== "undefined" ? navigator.userAgent || "" : "";
  return /miniProgram/i.test(ua) || /MicroMessenger/i.test(ua);
}

/** App path inside Next (`/ladder`, `/friends`, …) without `/tennis` prefix. */
export function currentAppPath(): string {
  if (typeof window === "undefined") return "/";
  let path = window.location.pathname || "/";
  if (path.startsWith("/tennis/")) path = path.slice("/tennis".length) || "/";
  else if (path === "/tennis") path = "/";
  if (!path.startsWith("/")) path = `/${path}`;
  return path || "/";
}

export function savePendingInvite(pending: PendingInvite): void {
  if (typeof window === "undefined") return;
  try {
    window.sessionStorage.setItem(
      PENDING_INVITE_STORAGE_KEY,
      JSON.stringify({ ...pending, createdAt: pending.createdAt || Date.now() }),
    );
  } catch {
    /* private mode / quota */
  }
}

export function loadPendingInvite(): PendingInvite | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.sessionStorage.getItem(PENDING_INVITE_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as PendingInvite;
    if (!parsed || !parsed.buddyId || !parsed.buddyName) return null;
    // Drop stale drafts (>30 min)
    if (parsed.createdAt && Date.now() - parsed.createdAt > 30 * 60 * 1000) {
      clearPendingInvite();
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function clearPendingInvite(): void {
  if (typeof window === "undefined") return;
  try {
    window.sessionStorage.removeItem(PENDING_INVITE_STORAGE_KEY);
  } catch {
    /* ignore */
  }
}

export function markPendingInviteSent(extra?: Partial<PendingInvite>): void {
  const cur = loadPendingInvite();
  if (!cur) return;
  savePendingInvite({ ...cur, ...extra, sent: true, step: extra?.step || "found" });
}

/**
 * Navigate to native subscribe page. Safe after invite/accept/score/message.
 * Does not await the WeChat sheet (web-view cannot). Native page should
 * navigateBack when possible so the web-view React tree stays alive.
 */
export function requestMpSubscribe(
  events: MpSubscribeEvent[],
  opts?: { next?: string; resume?: boolean },
): boolean {
  if (typeof window === "undefined") return false;
  const list = Array.from(new Set(events.filter(Boolean)));
  if (!list.length) return false;
  const nextRaw = opts?.next || currentAppPath();
  const next = nextRaw.startsWith("/") ? nextRaw : `/${nextRaw}`;
  let url =
    "/pages/subscribe/subscribe?events=" +
    encodeURIComponent(list.join(",")) +
    "&next=" +
    encodeURIComponent(next);
  if (opts?.resume) url += "&resume=1";

  const mp = window.wx?.miniProgram;
  if (mp && typeof mp.navigateTo === "function") {
    try {
      mp.navigateTo({ url });
      return true;
    } catch {
      /* fall through */
    }
  }
  return false;
}

/**
 * ZQ-197: do NOT navigate away before invite is sent.
 * Kept for older call sites — becomes a no-op so deny/skip cannot block 约球.
 * Call requestSubscribeAfterInvite() once the in-app invite has succeeded.
 */
export function requestSubscribeBeforeInvite(_opts?: { next?: string }): boolean {
  return false;
}

/** After invite is persisted (API or local), optionally ask for WeChat push. */
export function requestSubscribeAfterInvite(opts?: { next?: string }): boolean {
  if (!isWeChatMiniProgram()) return false;
  return requestMpSubscribe(["invite", "invite_accepted", "message"], {
    next: opts?.next || currentAppPath(),
    resume: true,
  });
}

export function requestSubscribeBeforeAccept() {
  return requestMpSubscribe(["invite_accepted", "message", "score_confirm"], {
    next: "/notices",
  });
}

export function requestSubscribeBeforeScore() {
  return requestMpSubscribe(["score_confirm", "ladder", "message"], {
    next: currentAppPath() || "/friends",
  });
}

export function requestSubscribeBeforeMessage() {
  return requestMpSubscribe(["message"], { next: "/notices" });
}
