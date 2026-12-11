/**
 * Temporary product flags. Flip these rather than deleting routes/UI.
 *
 * SHOW_ANALYSIS_TAB: bottom-nav 「分析」.
 * Set to true to restore the Analysis tab in the bottom nav.
 *
 * ZQ-177: bottom 「分析」 tab stays hidden by default, but 全场/比赛录制
 * remains reachable via 教练 → 全场视频分析 → /analysis/match
 * (see analysis/layout.tsx allowlist) — when coach tab is visible.
 */
export const SHOW_ANALYSIS_TAB = false;

/**
 * SHOW_COACH_TAB: bottom-nav 「教练」.
 * ZQ-202 / prefs (2026-12-11): 全端暂时隐藏底栏「教练」；游客也不再露出教练。
 * 顺序（教练+分析皆隐藏时）：约球 · 排行榜 · 我的。
 * 再打开：改回 true，异机构建后 sync `.next`（禁产机 next build）。
 */
export const SHOW_COACH_TAB = false;

/**
 * Soft-landing when Analysis is hidden (约球).
 * Coach deep links use /ladder when SHOW_COACH_TAB is false (see coach/layout).
 */
export const PLAYER_DEFAULT_TAB = "/friends";

/** Soft-landing when Coach tab is hidden (排行榜). */
export const COACH_HIDDEN_REDIRECT = "/ladder";
