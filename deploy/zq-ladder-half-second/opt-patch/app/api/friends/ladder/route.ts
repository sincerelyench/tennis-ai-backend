import { cookies } from "next/headers";
import { getSession, listDirectoryUsers, sessionCookie } from "@/lib/auth-store";
import { bearerToken, json, preflight } from "@/lib/auth-http";
import {
  dedupePlayersByName,
  rateLadderWithDeltas,
  ratingFormatOf,
  type LadderFormat,
  type LadderPlayer,
} from "@/lib/local-ladder";
import {
  listConfirmedLadderMatches,
  listPublicLadderDisplayForPlayers,
} from "@/lib/match-scores";
import { pointsFieldsForPlayer } from "@/lib/apply-ladder-points";
import {
  isRatingProvisional,
  pointsSeasonYear,
  ratingProvisionalMatchThreshold,
} from "@/lib/ladder-points";
import {
  getCachedLadderResponse,
  ladderCacheKey,
  setCachedLadderResponse,
} from "@/lib/ladder-response-cache";

export async function OPTIONS(request: Request) {
  return preflight(request);
}

function parseLadderFormat(raw: string | null): LadderFormat {
  const v = String(raw || "singles").trim();
  if (v === "womens_singles" || v === "womens" || v === "female") return "womens_singles";
  if (v === "doubles") return "doubles";
  return "singles";
}

function parseMetric(raw: string | null): "rating" | "points" {
  // ZQ-200b: default 积分降序; UI shows both columns and sorts via this param.
  const v = String(raw || "points").trim().toLowerCase();
  if (v === "rating" || v === "utr" || v === "评分" || v === "score") return "rating";
  return "points";
}

/**
 * GET /api/friends/ladder?cityId=&format=singles|womens_singles&metric=points|rating
 * ZQ-200b: default metric=points. Rows always include both points + rating;
 * metric only controls sort / rank. UI shows both columns (no metric tabs).
 *
 * Guest-readable when middleware allows (prefs: 游客可看排行榜). Session optional.
 *
 * ZQ-206: process-local TTL cache — warm hits skip rateLadderWithDeltas.
 * Invalidate via invalidateLadderResponseCache on confirm/points writes.
 */
export async function GET(request: Request) {
  const jar = await cookies();
  const token = bearerToken(request) || jar.get(sessionCookie)?.value || "";
  // Fresh auth so profile gender is not stale vs seed allowlist.
  const session = token ? getSession(token, { fresh: true }) : null;

  const url = new URL(request.url);
  const cityId = (url.searchParams.get("cityId") || "").trim() || null;
  const fmt = parseLadderFormat(url.searchParams.get("format"));
  const metric = parseMetric(url.searchParams.get("metric"));
  const ratingFmt = ratingFormatOf(fmt);

  const selfKey = session?.phone ? `u:${session.phone}` : "guest";
  const cacheKey = ladderCacheKey({
    format: fmt,
    metric,
    cityId: cityId || "",
    selfKey,
  });
  const cached = getCachedLadderResponse(cacheKey);
  if (cached) {
    return json(request, cached);
  }

  const directory = listDirectoryUsers({
    role: "player",
    cityId: null,
    excludePhone: null,
    fresh: false,
  });

  let players: LadderPlayer[] = directory.map((u) => ({
    id: u.id,
    name: u.displayName,
    ntrp: u.level,
    cityId: u.cityId || "unknown",
    placeKey: "",
    strokes: [],
    gender: u.gender,
  }));

  const selfName = String(session?.displayName || "").trim();
  if (session && selfName) {
    const selfId = session.phone;
    const selfCity = cityId || String(session.cityId || "").trim() || "unknown";
    const selfLevel =
      typeof session.level === "number" && [2, 2.5, 3, 3.5, 4, 4.5, 5].includes(session.level)
        ? session.level
        : 3;
    players = players.filter((p) => {
      if (p.id === selfId) return false;
      if (p.name === selfName && p.cityId === selfCity) return false;
      return true;
    });
    players.push({
      id: selfId,
      name: selfName,
      ntrp: selfLevel,
      cityId: selfCity,
      placeKey: "",
      strokes: [],
      gender: session.gender,
    });
  }

  if (cityId) {
    players = players.filter((p) => p.cityId === cityId);
  }
  players = dedupePlayersByName(players);

  const matches = listConfirmedLadderMatches(ratingFmt);
  const ratingRows = rateLadderWithDeltas(fmt, new Date(), players, matches, cityId);
  const publicDisplay = listPublicLadderDisplayForPlayers(ratingRows.map((r) => r.id));

  type OutRow = {
    id: string;
    name: string;
    cityId: string;
    rank: number;
    rating: number;
    seed: number;
    wins: number;
    losses: number;
    played: boolean;
    publicRecord: boolean;
    qualifiedMatches: number;
    projected: boolean;
    ntrp: number;
    lastOpponentName: string;
    lastResult: "win" | "loss" | null;
    rankDelta: number | null;
    ratingDelta: number | null;
    points: number;
    /** Always false — 积分列不标暂定. */
    pointsProvisional: boolean;
    pointsMatchCount: number;
    pointsThreshold: number;
    pointsSeasonYear: number;
    /** 评分列：确认公开赛 &lt; 3 则暂定（需比赛验证）. */
    ratingProvisional: boolean;
    ratingMatchCount: number;
    ratingProvisionalThreshold: number;
  };

  let rows: OutRow[] = ratingRows.map((r) => {
    const pub = publicDisplay.get(r.id) || {
      wins: 0,
      losses: 0,
      opponentName: "",
      result: null as "win" | "loss" | null,
    };
    const publicPlayed = pub.wins + pub.losses > 0;
    const pf = pointsFieldsForPlayer(r.id, r.ntrp, ratingFmt);
    // Prefer public W+L; fall back to qualifiedMatches when public record empty but rated.
    const ratingMatchCount = Math.max(
      pub.wins + pub.losses,
      typeof r.qualifiedMatches === "number" ? r.qualifiedMatches : 0,
    );
    return {
      id: r.id,
      name: r.name,
      cityId: r.cityId,
      rank: r.rank,
      rating: r.rating,
      seed: r.seed,
      wins: pub.wins,
      losses: pub.losses,
      played: r.played,
      publicRecord: publicPlayed,
      qualifiedMatches: r.qualifiedMatches,
      projected: r.projected,
      ntrp: r.ntrp,
      lastOpponentName: pub.opponentName || "",
      lastResult: pub.result || null,
      rankDelta: r.rankDelta ?? null,
      ratingDelta: r.ratingDelta ?? null,
      points: pf.points,
      pointsProvisional: false,
      pointsMatchCount: pf.pointsMatchCount,
      pointsThreshold: 0,
      pointsSeasonYear: pf.pointsSeasonYear,
      ratingProvisional: isRatingProvisional(ratingMatchCount),
      ratingMatchCount,
      ratingProvisionalThreshold: ratingProvisionalMatchThreshold(),
    };
  });

  if (metric === "points") {
    rows = rows
      .slice()
      .sort((a, b) => b.points - a.points || a.name.localeCompare(b.name))
      .map((r, i) => ({ ...r, rank: i + 1, rankDelta: null, ratingDelta: null }));
  }

  const body = {
    ok: true,
    format: fmt,
    ratingFormat: ratingFmt,
    metric,
    cityId: cityId || "",
    count: rows.length,
    empty: rows.length === 0,
    confirmedMatches: matches.length,
    pointsSeasonYear: pointsSeasonYear(new Date()),
    rows,
    self: session
      ? {
          phone: session.phone,
          displayName: session.displayName || "",
          cityId: session.cityId || "",
          level: session.level,
          gender: session.gender || "",
        }
      : null,
    /** ZQ-206 observability — clients ignore. */
    cache: "miss" as const,
  };

  setCachedLadderResponse(cacheKey, { ...body, cache: "hit" });
  return json(request, body);
}
