/**
 * ZQ-200 · Apply Elo-like ladder points after a score is confirmed.
 *
 * Same gate as UTR: only confirmed scores that enter listConfirmedLadderMatches
 * (both player ids resolved). Hide-from-public alone does NOT skip points
 * (UTR still counts those). Pending / rejected never apply.
 *
 * R = pre-confirm published UTR-style rating (rateLadder without this match),
 * falling back to utrSeedFromSelfLevel. Points stored on AuthUser.points via
 * auth-store helpers (injected). Does not mutate UTR / level.
 *
 * Historical backfill of past confirmed matches is a separate script and must
 * NOT run against yqchen.blog prod without 燕青 approval.
 */

import {
  actualForSideA,
  initialPointsFromSelfLevel,
  isPointsProvisional,
  pointsDelta,
  provisionalMatchThreshold,
  roundPoints,
  type MatchActual,
} from "@/lib/ladder-points";
import {
  rateLadder,
  ratingFormatOf,
  utrSeedFromSelfLevel,
  type LadderFormat,
  type LadderPlayer,
} from "@/lib/local-ladder";
import {
  applyUserPointsDelta,
  getUser,
  getUserPoints,
  listDirectoryUsers,
  peekUserPoints,
} from "@/lib/auth-store";
import { listConfirmedLadderMatches, type MatchScore } from "@/lib/match-scores";

export type PointsApplyResult = {
  applied: boolean;
  reason?: string;
  playerAId?: string;
  playerBId?: string;
  ratingA?: number;
  ratingB?: number;
  deltaA?: number;
  deltaB?: number;
  pointsA?: number;
  pointsB?: number;
};

function selfLevelOf(phone: string | undefined): number {
  if (!phone) return 3;
  const u = getUser(phone);
  const n = u?.level;
  if (typeof n === "number" && [2, 2.5, 3, 3.5, 4, 4.5, 5].includes(n)) return n;
  return 3;
}

function directoryPlayers(): LadderPlayer[] {
  return listDirectoryUsers({ role: "player", cityId: null, excludePhone: null }).map((u) => ({
    id: u.id,
    name: u.displayName,
    ntrp: u.level,
    cityId: u.cityId || "unknown",
    placeKey: "",
    strokes: [],
    gender: u.gender,
  }));
}

/** Pre-match published rating for a player (UTR replay excluding this match). */
function preMatchRatings(
  format: LadderFormat,
  excludeMatchId: string,
): Record<string, number> {
  const ratingFmt = ratingFormatOf(format);
  const players = directoryPlayers();
  const matches = listConfirmedLadderMatches(ratingFmt).filter((m) => m.id !== excludeMatchId);
  // City null → full directory replay for ratings used as R.
  const rows = rateLadder(ratingFmt, new Date(), players, matches, null);
  const out: Record<string, number> = {};
  for (const r of rows) out[r.id] = r.rating;
  for (const p of players) {
    if (out[p.id] == null) out[p.id] = utrSeedFromSelfLevel(p.ntrp);
  }
  return out;
}

function countConfirmedFor(phone: string, format: LadderFormat): number {
  const ratingFmt = ratingFormatOf(format);
  let n = 0;
  for (const m of listConfirmedLadderMatches(ratingFmt)) {
    if (m.winners.includes(phone) || m.losers.includes(phone)) n += 1;
  }
  return n;
}

/**
 * After confirmScore persisted the row: update both players' points.
 * Idempotent if score already carries pointsApplied (caller may set it).
 */
export function applyLadderPointsAfterConfirm(score: MatchScore): PointsApplyResult {
  const aId = score.playerAId;
  const bId = score.playerBId;
  if (!aId || !bId) {
    return { applied: false, reason: "missing_player_ids" };
  }
  const ratings = preMatchRatings(score.format || "singles", score.id);
  const levelA = selfLevelOf(aId);
  const levelB = selfLevelOf(bId);
  const ratingA = ratings[aId] ?? utrSeedFromSelfLevel(levelA);
  const ratingB = ratings[bId] ?? utrSeedFromSelfLevel(levelB);

  const actualA: MatchActual = actualForSideA(score.winner);
  const actualB: MatchActual = (1 - actualA) as MatchActual;
  // Draw: both 0.5 — actualForSideA already returns 0.5 when winner missing.
  const deltaA = roundPoints(pointsDelta(ratingA, ratingB, actualA));
  const deltaB = roundPoints(pointsDelta(ratingB, ratingA, actualB));

  const pointsA = applyUserPointsDelta(aId, deltaA, levelA);
  const pointsB = applyUserPointsDelta(bId, deltaB, levelB);

  return {
    applied: true,
    playerAId: aId,
    playerBId: bId,
    ratingA,
    ratingB,
    deltaA,
    deltaB,
    pointsA,
    pointsB,
  };
}

export type PointsLadderFields = {
  points: number;
  pointsProvisional: boolean;
  pointsMatchCount: number;
  pointsThreshold: number;
};

/** Resolve display points for a directory player (no write). */
export function pointsFieldsForPlayer(
  phone: string,
  selfLevel: number,
  format: LadderFormat = "singles",
): PointsLadderFields {
  const stored = peekUserPoints(phone);
  const points =
    typeof stored === "number" && Number.isFinite(stored)
      ? roundPoints(stored)
      : initialPointsFromSelfLevel(selfLevel);
  const pointsMatchCount = countConfirmedFor(phone, format);
  const pointsThreshold = provisionalMatchThreshold(selfLevel);
  return {
    points,
    pointsProvisional: isPointsProvisional(pointsMatchCount, selfLevel),
    pointsMatchCount,
    pointsThreshold,
  };
}

/** Re-export helpers useful to routes / tests. */
export { getUserPoints, initialPointsFromSelfLevel, isPointsProvisional };
