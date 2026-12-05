/**
 * Temporary product flags. Flip these rather than deleting routes/UI.
 *
 * SHOW_ANALYSIS_TAB: bottom-nav 「分析」.
 * Set to true to restore the Analysis tab in the bottom nav.
 *
 * ZQ-177: bottom 「分析」 tab stays hidden by default, but 全场/比赛录制
 * remains reachable via 教练 → 全场视频分析 → /analysis/match
 * (see analysis/layout.tsx allowlist).
 */
export const SHOW_ANALYSIS_TAB = false;

/**
 * SHOW_COACH_TAB: bottom-nav 「教练」.
 * ZQ-187 / prefs: 底栏必须露出「教练」；游客可浏览教练；约球/我的仍需登录。
 * 顺序（分析隐藏时）：约球 · 排行榜 · 教练 · 我的。
 * 仅在产品明确要求临时隐藏时改 false；默认必须为 true。
 */
export const SHOW_COACH_TAB = true;

/** First visible player tab when Analysis is hidden (约球). */
export const PLAYER_DEFAULT_TAB = "/friends";
