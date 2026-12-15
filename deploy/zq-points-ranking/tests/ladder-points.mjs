/** JS twin of opt-patch/lib/ladder-points.ts for node:test (keep in sync). */
export const POINTS_VERSION = 2;
export const GAP_SCALE = 0.45;
export const WIN_BASE = 18;
export const WIN_UPSET = 40;
export const WIN_CATCHUP = 0.65;
export const LOSS_BASE = 6;
export const LOSS_GAP = 4;
export const LOSS_STREAK_LAMBDA = 0.4;
export const LOSS_STREAK_CAP = 8;

function sigmoid(x) {
  if (x > 20) return 1;
  if (x < -20) return 0;
  return 1 / (1 + Math.exp(-x));
}

function finitePoints(x) {
  return typeof x === "number" && Number.isFinite(x) ? Math.max(0, x) : 0;
}

export function strengthGap(selfRating, oppRating) {
  return oppRating - selfRating;
}

export function underdogFactor(selfRating, oppRating) {
  return sigmoid(strengthGap(selfRating, oppRating) / GAP_SCALE);
}

export function resultFromActual(actual) {
  if (actual === 1) return "win";
  if (actual === 0) return "loss";
  return "draw";
}

export function matchGain(selfRating, oppRating, result, opts = {}) {
  const u = underdogFactor(selfRating, oppRating);
  const gap = strengthGap(selfRating, oppRating);
  const selfPts = finitePoints(opts.selfPoints);
  const oppPts = finitePoints(opts.oppPoints);

  if (result === "win") {
    const catchup = WIN_CATCHUP * Math.max(0, oppPts - selfPts);
    return Math.max(0, Math.round(WIN_BASE + WIN_UPSET * u + catchup));
  }
  if (result === "draw") {
    return Math.max(0, Math.round((WIN_BASE + LOSS_BASE * u) / 2));
  }

  let raw = LOSS_BASE * u + LOSS_GAP * Math.max(0, gap);
  const streak = Math.min(LOSS_STREAK_CAP, Math.max(0, Math.floor(opts.recentLossStreak ?? 0)));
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

export function pointsDelta(ratingA, ratingB, actual, opts = {}) {
  return matchGain(ratingA, ratingB, resultFromActual(actual), opts);
}

export function roundPoints(x) {
  return Math.round(x);
}

export function initialPointsFromSelfLevel(_selfLevel) {
  return 0;
}

export const POINTS_TZ = "Asia/Shanghai";

export function pointsSeasonYear(at = new Date()) {
  const d = at instanceof Date ? at : new Date(at);
  if (!Number.isFinite(d.getTime())) return pointsSeasonYear(new Date());
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: POINTS_TZ,
    year: "numeric",
  }).formatToParts(d);
  return Number(parts.find((p) => p.type === "year")?.value);
}

export function matchInPointsSeason(isoOrDate, seasonYear, fallback) {
  const raw = String(isoOrDate || fallback || "").trim();
  if (!raw) return false;
  let ms;
  if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) {
    ms = Date.parse(`${raw}T12:00:00+08:00`);
  } else {
    ms = Date.parse(raw);
  }
  if (!Number.isFinite(ms)) return false;
  return pointsSeasonYear(ms) === seasonYear;
}

export const RATING_PROVISIONAL_MATCH_THRESHOLD = 3;

export function ratingProvisionalMatchThreshold() {
  return RATING_PROVISIONAL_MATCH_THRESHOLD;
}

export function isRatingProvisional(confirmedPublicMatchCount) {
  const n =
    typeof confirmedPublicMatchCount === "number" && Number.isFinite(confirmedPublicMatchCount)
      ? Math.max(0, Math.floor(confirmedPublicMatchCount))
      : 0;
  return n < RATING_PROVISIONAL_MATCH_THRESHOLD;
}

/** @deprecated Points column — always 0. */
export function provisionalMatchThreshold() {
  return 0;
}

export function isPointsProvisional() {
  return false;
}

export function actualForSideA(winner) {
  if (winner === "A") return 1;
  if (winner === "B") return 0;
  return 0.5;
}
