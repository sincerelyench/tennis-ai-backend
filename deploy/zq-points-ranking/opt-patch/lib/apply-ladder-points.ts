/**
 * ZQ-200f · Apply cumulative ladder points v2 after a score is confirmed.
 *
 * Same gate as UTR: only confirmed scores that enter listConfirmedLadderMatches
 * (both player ids resolved). Hide-from-public alone does NOT skip points.
 * Pending / rejected never apply.
 *
 * R = pre-confirm published UTR-style rating (rateLadder without this match),
 * falling back to utrSeedFromSelfLevel. Gains are always ≥ 0 (cumulative).
 * Unplayed players read as 0 points.
 */

import {
  actualForSideA,
  initialPointsFromSelfLevel,
  matchGain,
  matchInPointsSeason,
  pointsSeasonYear,
  resultFromActual,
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
  setUserPoints,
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
  const rows = rateLadder(ratingFmt, new Date(), players, matches, null);
  const out: Record<string, number> = {};
  for (const r of rows) out[r.id] = r.rating;
  for (const p of players) {
    if (out[p.id] == null) out[p.id] = utrSeedFromSelfLevel(p.ntrp);
  }
  return out;
}

function matchTime(m: {
  confirmedAt?: string;
  createdAt?: string;
  date?: string;
}): string {
  return String(m.confirmedAt || m.createdAt || m.date || "");
}

function playerMatchesBefore(
  phone: string,
  format: LadderFormat,
  beforeId: string,
  beforeTime: string,
  seasonYear: number,
): Array<{ win: boolean }> {
  const ratingFmt = ratingFormatOf(format);
  const rows = listConfirmedLadderMatches(ratingFmt)
    .filter((m) => m.winners.includes(phone) || m.losers.includes(phone))
    .filter((m) => m.id !== beforeId)
    .filter((m) =>
      matchInPointsSeason(
        (m as { confirmedAt?: string }).confirmedAt || (m as { createdAt?: string }).createdAt,
        seasonYear,
        (m as { date?: string }).date,
      ),
    )
    .filter((m) => {
      const t = matchTime(m);
      if (!beforeTime) return true;
      if (!t) return m.id < beforeId;
      return t < beforeTime || (t === beforeTime && m.id < beforeId);
    })
    .sort((a, b) => {
      const c = matchTime(a).localeCompare(matchTime(b));
      return c !== 0 ? c : String(a.id).localeCompare(String(b.id));
    });

  return rows.map((m) => ({ win: m.winners.includes(phone) }));
}

function careerAndStreak(history: Array<{ win: boolean }>): {
  careerWins: number;
  careerLosses: number;
  recentLossStreak: number;
} {
  let careerWins = 0;
  let careerLosses = 0;
  for (const h of history) {
    if (h.win) careerWins += 1;
    else careerLosses += 1;
  }
  let recentLossStreak = 0;
  for (let i = history.length - 1; i >= 0; i--) {
    if (history[i].win) break;
    recentLossStreak += 1;
  }
  return { careerWins, careerLosses, recentLossStreak };
}

function countConfirmedFor(
  phone: string,
  format: LadderFormat,
  seasonYear: number,
): number {
  const ratingFmt = ratingFormatOf(format);
  let n = 0;
  for (const m of listConfirmedLadderMatches(ratingFmt)) {
    if (!(m.winners.includes(phone) || m.losers.includes(phone))) continue;
    if (
      !matchInPointsSeason(
        (m as { confirmedAt?: string }).confirmedAt || (m as { createdAt?: string }).createdAt,
        seasonYear,
        (m as { date?: string }).date,
      )
    ) {
      continue;
    }
    n += 1;
  }
  return n;
}

/**
 * After confirmScore persisted the row: add non-negative v2 gains for both sides.
 * Only current Asia/Shanghai calendar-year matches count (annual season).
 */
export function applyLadderPointsAfterConfirm(score: MatchScore): PointsApplyResult {
  const aId = score.playerAId;
  const bId = score.playerBId;
  if (!aId || !bId) {
    return { applied: false, reason: "missing_player_ids" };
  }
  const seasonYear = pointsSeasonYear(
    score.confirmedAt || (score as { createdAt?: string }).createdAt || new Date(),
  );
  const currentYear = pointsSeasonYear(new Date());
  // Past-season confirms (rare) do not change the live season total.
  if (seasonYear !== currentYear) {
    return { applied: false, reason: "out_of_season" };
  }
  const format = (score.format || "singles") as LadderFormat;
  const ratings = preMatchRatings(format, score.id);
  const levelA = selfLevelOf(aId);
  const levelB = selfLevelOf(bId);
  const ratingA = ratings[aId] ?? utrSeedFromSelfLevel(levelA);
  const ratingB = ratings[bId] ?? utrSeedFromSelfLevel(levelB);

  const actualA: MatchActual = actualForSideA(score.winner);
  const beforeTime = matchTime(score);
  const histA = playerMatchesBefore(aId, format, score.id, beforeTime, seasonYear);
  const histB = playerMatchesBefore(bId, format, score.id, beforeTime, seasonYear);
  const optsA = careerAndStreak(histA);
  const optsB = careerAndStreak(histB);
  // Season points before this match — win catch-up uses max(0, opp − self).
  const pointsBeforeA = roundPoints(peekUserPoints(aId) ?? 0);
  const pointsBeforeB = roundPoints(peekUserPoints(bId) ?? 0);

  const deltaA = roundPoints(
    matchGain(ratingA, ratingB, resultFromActual(actualA), {
      ...optsA,
      selfPoints: pointsBeforeA,
      oppPoints: pointsBeforeB,
    }),
  );
  const deltaB = roundPoints(
    matchGain(ratingB, ratingA, resultFromActual((1 - actualA) as MatchActual), {
      ...optsB,
      selfPoints: pointsBeforeB,
      oppPoints: pointsBeforeA,
    }),
  );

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
  /** Always false — 暂定 removed (燕青). */
  pointsProvisional: boolean;
  pointsMatchCount: number;
  pointsThreshold: number;
  pointsSeasonYear: number;
};

/** Resolve display points for a directory player (no write). Missing → 0. */
export function pointsFieldsForPlayer(
  phone: string,
  selfLevel: number,
  format: LadderFormat = "singles",
): PointsLadderFields {
  const seasonYear = pointsSeasonYear(new Date());
  const stored = peekUserPoints(phone);
  const points =
    typeof stored === "number" && Number.isFinite(stored) ? roundPoints(stored) : 0;
  const pointsMatchCount = countConfirmedFor(phone, format, seasonYear);
  return {
    points,
    pointsProvisional: false,
    pointsMatchCount,
    pointsThreshold: 0,
    pointsSeasonYear: seasonYear,
  };
}

export type RecomputePointsResult = {
  usersReset: number;
  matches: number;
  seasonYear: number;
  applied: number;
  sample: Array<{ id: string; name: string; before: number | null; after: number | null }>;
};

/**
 * Season recompute: zero everyone, replay confirmed ladder matches in the
 * Asia/Shanghai calendar year only (default: current year).
 */
export function recomputeAllUserPointsV2(opts: {
  write?: boolean;
  sampleNameHints?: string[];
  /** Defaults to current Asia/Shanghai calendar year. */
  seasonYear?: number;
}): RecomputePointsResult {
  const write = opts.write === true;
  const seasonYear = opts.seasonYear ?? pointsSeasonYear(new Date());
  const hints = opts.sampleNameHints || ["陈燕青", "燕青", "陈发财", "Ivy"];
  const users = listDirectoryUsers({ role: "player", cityId: null, excludePhone: null });
  const before: Record<string, number | null> = {};
  for (const u of users) before[u.id] = peekUserPoints(u.id);

  if (write) {
    for (const u of users) setUserPoints(u.id, 0);
  }

  const formats: LadderFormat[] = ["singles", "womens_singles", "doubles"];
  const seen = new Set<string>();
  const all: Array<MatchScore & { winners?: string[]; losers?: string[]; date?: string }> = [];
  for (const fmt of formats) {
    for (const m of listConfirmedLadderMatches(fmt) as Array<
      MatchScore & { winners?: string[]; losers?: string[]; date?: string }
    >) {
      if (seen.has(m.id)) continue;
      if (
        !matchInPointsSeason(
          m.confirmedAt || (m as { createdAt?: string }).createdAt,
          seasonYear,
          m.date,
        )
      ) {
        continue;
      }
      seen.add(m.id);
      all.push(m);
    }
  }
  all.sort((a, b) => {
    const ta = String(a.confirmedAt || (a as { createdAt?: string }).createdAt || a.date || "");
    const tb = String(b.confirmedAt || (b as { createdAt?: string }).createdAt || b.date || "");
    return ta.localeCompare(tb) || String(a.id).localeCompare(String(b.id));
  });

  let applied = 0;
  if (write) {
    for (const m of all) {
      let score: MatchScore = m;
      if (!m.playerAId || !m.playerBId) {
        const w = m.winners || [];
        const l = m.losers || [];
        if (!w[0] || !l[0]) continue;
        score = {
          ...m,
          playerAId: w[0],
          playerBId: l[0],
          winner: "A",
          format: (m.format || "singles") as LadderFormat,
          status: "confirmed",
        } as MatchScore;
      }
      const r = applyLadderPointsAfterConfirm(score);
      if (r.applied) applied += 1;
    }
  }

  const sample: RecomputePointsResult["sample"] = [];
  for (const u of users) {
    const name = String(u.displayName || "");
    if (!hints.some((h) => name.includes(h))) continue;
    sample.push({
      id: u.id,
      name,
      before: before[u.id],
      after: write ? peekUserPoints(u.id) : before[u.id],
    });
  }

  return {
    usersReset: write ? users.length : 0,
    matches: all.length,
    seasonYear,
    applied,
    sample,
  };
}

export { getUserPoints, initialPointsFromSelfLevel, pointsSeasonYear };
