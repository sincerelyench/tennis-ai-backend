/**
 * ZQ-200f · 排行榜「积分」v2（累计型）
 *
 * Product (燕青 2026-12-11):
 * - Unplayed → 0 (no Elo-style 1400 seed)
 * - Cumulative: match gains are always ≥ 0
 * - Lose to stronger → some points; beat stronger → much more
 * - Beat weaker → still a floor (encourage accepting challenges)
 * - Lose a lot → gains dampen (anti farm-by-losing)
 *
 * Strength signal = UTR-style published rating R (评分列); this module does not
 * change rating math. See store: internal/zq-points-v2-formula.md
 */

export const POINTS_VERSION = 2;

/** Logistic scale for rating gap (UTR units). */
export const GAP_SCALE = 0.45;

/** Win floor — even beating a much weaker player (accept challenge). */
export const WIN_BASE = 24;
/** Win extra when opponent is stronger (max ≈ WIN_UPSET). */
export const WIN_UPSET = 56;

/** Loss raw scale when facing stronger opposition. */
export const LOSS_BASE = 16;
/** Loss extra per positive rating gap (opp − self). */
export const LOSS_GAP = 12;

/** Consecutive-loss dampener: 1 / (1 + λ n). */
export const LOSS_STREAK_LAMBDA = 0.4;
export const LOSS_STREAK_CAP = 8;

export type MatchActual = 0 | 0.5 | 1;
export type MatchResult = "win" | "loss" | "draw";

export type MatchGainOpts = {
  /** Consecutive losses immediately before this match. */
  recentLossStreak?: number;
  /** Career wins before this match. */
  careerWins?: number;
  /** Career losses before this match. */
  careerLosses?: number;
};

function sigmoid(x: number): number {
  if (x > 20) return 1;
  if (x < -20) return 0;
  return 1 / (1 + Math.exp(-x));
}

/** g = R_opp − R_self (positive ⇒ opponent stronger). */
export function strengthGap(selfRating: number, oppRating: number): number {
  return oppRating - selfRating;
}

/** Underdog / “opp stronger” factor in (0, 1). */
export function underdogFactor(selfRating: number, oppRating: number): number {
  return sigmoid(strengthGap(selfRating, oppRating) / GAP_SCALE);
}

export function resultFromActual(actual: MatchActual): MatchResult {
  if (actual === 1) return "win";
  if (actual === 0) return "loss";
  return "draw";
}

/**
 * Integer points gained from one match (always ≥ 0).
 * Does not mutate totals — caller accumulates.
 */
export function matchGain(
  selfRating: number,
  oppRating: number,
  result: MatchResult,
  opts: MatchGainOpts = {},
): number {
  const u = underdogFactor(selfRating, oppRating);
  const gap = strengthGap(selfRating, oppRating);

  if (result === "win") {
    return Math.max(0, Math.round(WIN_BASE + WIN_UPSET * u));
  }

  if (result === "draw") {
    return Math.max(0, Math.round((WIN_BASE + LOSS_BASE * u) / 2));
  }

  // loss
  let raw = LOSS_BASE * u + LOSS_GAP * Math.max(0, gap);
  const streak = Math.min(
    LOSS_STREAK_CAP,
    Math.max(0, Math.floor(opts.recentLossStreak ?? 0)),
  );
  const dampStreak = 1 / (1 + LOSS_STREAK_LAMBDA * streak);

  const wins = Math.max(0, opts.careerWins ?? 0);
  const losses = Math.max(0, opts.careerLosses ?? 0);
  const played = wins + losses;
  let dampFarm = 1;
  if (played >= 5) {
    const wr = wins / played;
    dampFarm = Math.max(0.2, Math.min(1, 0.35 + wr));
  }

  return Math.max(0, Math.round(raw * dampStreak * dampFarm));
}

/**
 * @deprecated Elo MVP name — maps to matchGain for one side.
 * Prefer matchGain / resultFromActual in new code.
 */
export function pointsDelta(
  ratingA: number,
  ratingB: number,
  actual: MatchActual,
  opts: MatchGainOpts = {},
): number {
  return matchGain(ratingA, ratingB, resultFromActual(actual), opts);
}

/** Display / storage: integers only. */
export function roundPoints(x: number): number {
  return Math.round(x);
}

/**
 * Initial points — always 0 (v2). Kept for call-site compatibility;
 * selfLevel ignored.
 */
export function initialPointsFromSelfLevel(
  _selfLevel?: number | null,
): number {
  return 0;
}

const DEFAULT_SELF_LEVEL = 3.0;

/** Points season timezone — annual reset at Jan 1 00:00 here. */
export const POINTS_TZ = "Asia/Shanghai";

/**
 * Calendar year for the points season in Asia/Shanghai.
 * Boundary: 12/31 23:59:59.999 CST → year Y; 1/1 00:00:00.000 CST → year Y+1.
 */
export function pointsSeasonYear(at: Date | string | number = new Date()): number {
  const d = at instanceof Date ? at : new Date(at);
  if (!Number.isFinite(d.getTime())) {
    return pointsSeasonYear(new Date());
  }
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: POINTS_TZ,
    year: "numeric",
  }).formatToParts(d);
  return Number(parts.find((p) => p.type === "year")?.value);
}

/**
 * Whether a match timestamp falls in the given Shanghai calendar year.
 * Accepts ISO datetime or date-only (`YYYY-MM-DD` → noon CST).
 * Missing/invalid date → false (excluded from season totals).
 */
export function matchInPointsSeason(
  isoOrDate: string | null | undefined,
  seasonYear: number,
  fallback?: string | null,
): boolean {
  const raw = String(isoOrDate || fallback || "").trim();
  if (!raw) return false;
  let ms: number;
  if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) {
    ms = Date.parse(`${raw}T12:00:00+08:00`);
  } else {
    ms = Date.parse(raw);
  }
  if (!Number.isFinite(ms)) return false;
  return pointsSeasonYear(ms) === seasonYear;
}

/**
 * 评分（UTR/等级分）暂定门槛：确认公开赛场次 &lt; 此值则标「评分暂定」。
 * 燕青 2026-12-13：未赛或打得很少需比赛验证；积分列不标暂定。
 */
export const RATING_PROVISIONAL_MATCH_THRESHOLD = 3;

/** Confirmed public ladder matches needed before rating drops「评分暂定」. */
export function ratingProvisionalMatchThreshold(): number {
  return RATING_PROVISIONAL_MATCH_THRESHOLD;
}

/**
 * Rating column provisional when match count is below threshold
 * (unplayed or few confirmed public matches).
 */
export function isRatingProvisional(confirmedPublicMatchCount: number): boolean {
  const n =
    typeof confirmedPublicMatchCount === "number" && Number.isFinite(confirmedPublicMatchCount)
      ? Math.max(0, Math.floor(confirmedPublicMatchCount))
      : 0;
  return n < RATING_PROVISIONAL_MATCH_THRESHOLD;
}

/**
 * @deprecated Points column never shows「暂定」(燕青). Always 0.
 * Kept for older call sites; do not use for rating — see ratingProvisionalMatchThreshold.
 */
export function provisionalMatchThreshold(_selfLevel?: number | null): number {
  return 0;
}

/** @deprecated Points always non-provisional. Use isRatingProvisional for 评分列. */
export function isPointsProvisional(
  _confirmedMatchCount?: number,
  _selfLevel?: number | null,
): boolean {
  return false;
}

/** Map set winner to E_actual for side A. Draw → 0.5. */
export function actualForSideA(winner: "A" | "B" | "draw" | null | undefined): MatchActual {
  if (winner === "A") return 1;
  if (winner === "B") return 0;
  return 0.5;
}
