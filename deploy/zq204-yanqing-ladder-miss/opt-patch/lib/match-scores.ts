/**
 * Friends match scores — pending until opponent confirms, then feed UTR ladder.
 * ZQ-115: highlight + description are attached with the pending score and only
 * become public when the opponent confirms (same gate as the score). After
 * confirm, any signed-in user may comment. Persisted in match_scores blob.
 *
 * ZQ-138 score privacy: each side may choose 展示/隐藏 (default 展示). If either
 * chooses 隐藏, the confirmed match is omitted from the ladder city「比赛结果」
 * public feed only. UTR / ladder rating / personal & opponent views unchanged.
 * Stored as JSON fields on match_scores_blob — no Postgres column migration.
 *
 * ZQ-140 score formats: optional matchLength (bo3|bo5|single) + shortFormat
 * (race7|race10|free) on the same JSON blob. Still stored as sets of games;
 * UTR continues to sum games via winnerGameShare. Missing fields = legacy bo3.
 */
import { randomBytes } from "crypto";
import type { LadderFormat, LadderMatch } from "@/lib/local-ladder";
import {
  invalidateAuthCache,
  isMatchHistoryPublicForPlayer,
  isTrustOpponentScoreForPhone,
  listDirectoryUsers,
  sanitizeDisplayName,
} from "@/lib/auth-store";
import { userDbLoad, userDbSave } from "@/lib/user-db-sync";
import { notifySubscribe } from "@/lib/wechat-subscribe";

export type ScoreStatus = "pending" | "confirmed" | "rejected";

/** How many sets the match is played to. Default / legacy = bo3. */
export type MatchLength = "bo3" | "bo5" | "single";

/** Short single-set casual formats (only when matchLength === "single"). */
export type ShortFormat = "race7" | "race10" | "free";

export type MatchComment = {
  id: string;
  authorPhone: string;
  authorName: string;
  body: string;
  createdAt: string;
};

export type MatchScore = {
  id: string;
  status: ScoreStatus;
  format: LadderFormat;
  createdAt: string;
  confirmedAt?: string;
  rejectedAt?: string;
  /** Phone of the user who submitted the score. */
  submitterPhone: string;
  submitterName: string;
  playerA: string;
  playerB: string;
  /** Resolved directory ids (phones) when names match logged-in users. */
  playerAId?: string;
  playerBId?: string;
  /** Opponent who must confirm (the side that is not the submitter). */
  opponentPhone?: string;
  opponentName: string;
  sets: [number, number][];
  winner: "A" | "B";
  /**
   * Declared match length at entry. Missing on legacy rows → treat as bo3.
   * Does not change game-sum UTR math; used for weight hints + display.
   */
  matchLength?: MatchLength;
  /** Only meaningful when matchLength === "single". Missing → free. */
  shortFormat?: ShortFormat;
  /** 精彩集锦 — text description (submitted with score; public after confirm). */
  description?: string;
  /** Public URL for highlight video (upload or external). */
  highlightUrl?: string;
  highlightName?: string;
  highlightUpdatedAt?: string;
  highlightUpdatedBy?: string;
  comments?: MatchComment[];
  /**
   * Submitter's public-feed preference at create time.
   * false/undefined = 展示 (default); true = 隐藏.
   */
  submitterHideFromPublic?: boolean;
  /**
   * Opponent's public-feed preference at confirm time.
   * false/undefined = 展示 (default); true = 隐藏.
   */
  opponentHideFromPublic?: boolean;
  /**
   * Final public-feed flag after confirm: OR of both sides' hide choices.
   * Only gates listConfirmedScoresForCity (排行榜下比赛结果). Missing = show.
   */
  hideFromPublicFeed?: boolean;
};

/** True when either side chose 隐藏 (or final flag set). Missing fields → show. */
export function isHiddenFromPublicFeed(score: Pick<
  MatchScore,
  "hideFromPublicFeed" | "submitterHideFromPublic" | "opponentHideFromPublic"
>): boolean {
  if (score.hideFromPublicFeed === true) return true;
  return score.submitterHideFromPublic === true || score.opponentHideFromPublic === true;
}

type Db = { scores: MatchScore[] };

const empty = (): Db => ({ scores: [] });

let cache: Db | null = null;

function load(): Db {
  if (cache) return cache;
  try {
    const parsed = userDbLoad("scores") as Db;
    cache = { scores: Array.isArray(parsed?.scores) ? parsed.scores : [] };
  } catch {
    cache = empty();
  }
  return cache;
}

function save(db: Db) {
  cache = db;
  userDbSave("scores", db);
}

function normName(raw: string) {
  return sanitizeDisplayName(raw).toLowerCase();
}

function resolveUserIdByName(
  name: string,
  opts?: { preferPhone?: string; preferCityId?: string },
): string | undefined {
  const n = normName(name);
  if (!n) return undefined;
  const users = listDirectoryUsers({ role: "any" }).filter((u) => normName(u.displayName) === n);
  if (users.length === 0) return undefined;
  // Exact session/submitter phone wins over same-name twins.
  if (opts?.preferPhone) {
    const self = users.find((u) => u.phone === opts.preferPhone);
    if (self) return self.phone;
  }
  // Same-city twin beats a cross-city name collision.
  const preferCity = String(opts?.preferCityId || "").trim();
  if (preferCity) {
    const cityHit = users.find((u) => String(u.cityId || "").trim() === preferCity);
    if (cityHit) return cityHit.phone;
  }
  // Prefer real CN mobiles; de-prioritize known demo twin phones 1390000000x.
  const phoneLike = users.filter((u) => /^1\d{10}$/.test(String(u.phone || "")));
  const nonDemo = phoneLike.filter((u) => !/^1390000000\d$/.test(String(u.phone || "")));
  return (nonDemo[0] || phoneLike[0] || users[0])?.phone;
}

function sanitizeDescription(raw: unknown): string {
  return String(raw ?? "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 2000);
}

function sanitizeHighlightUrl(raw: unknown): string {
  const url = String(raw ?? "").trim().slice(0, 2000);
  if (!url) return "";
  if (url.startsWith("/tennis/match-highlights/")) return url;
  if (url.startsWith("/tennis/coach-demos/")) return url;
  try {
    const u = new URL(url);
    if (u.protocol === "https:" || u.protocol === "http:") return u.toString();
  } catch {
    /* invalid */
  }
  return "";
}

/** Latest confirmed score between two display names (either orientation). */
export function findConfirmedScoreBetween(playerNameA: string, playerNameB: string) {
  const a = normName(playerNameA);
  const b = normName(playerNameB);
  if (!a || !b) return null;
  const db = load();
  const hits = db.scores.filter((s) => {
    if (s.status !== "confirmed") return false;
    const pa = normName(s.playerA);
    const pb = normName(s.playerB);
    return (pa === a && pb === b) || (pa === b && pb === a);
  });
  hits.sort((x, y) =>
    String(y.confirmedAt || y.createdAt || "").localeCompare(String(x.confirmedAt || x.createdAt || "")),
  );
  return hits[0] || null;
}

/**
 * Latest entered (pending or confirmed) score between two display names.
 * Used to sort 「约球成功」: unscored first, then already played / scored.
 */
export function findEnteredScoreBetween(playerNameA: string, playerNameB: string) {
  const a = normName(playerNameA);
  const b = normName(playerNameB);
  if (!a || !b) return null;
  const db = load();
  const hits = db.scores.filter((s) => {
    if (s.status === "rejected") return false;
    const pa = normName(s.playerA);
    const pb = normName(s.playerB);
    return (pa === a && pb === b) || (pa === b && pb === a);
  });
  const rank = (s: MatchScore) => (s.status === "confirmed" || !s.status ? 0 : s.status === "pending" ? 1 : 2);
  hits.sort((x, y) =>
    rank(x) - rank(y) ||
    String(y.confirmedAt || y.createdAt || "").localeCompare(String(x.confirmedAt || x.createdAt || "")),
  );
  return hits[0] || null;
}

export function winnerFromSets(sets: [number, number][]): "A" | "B" | null {
  let wa = 0;
  let wb = 0;
  for (const [a, b] of sets) {
    if (a === b) continue;
    if (a > b) wa += 1;
    else wb += 1;
  }
  if (wa === wb) return null;
  return wa > wb ? "A" : "B";
}

export function normalizeMatchLength(raw: unknown): MatchLength {
  const v = String(raw || "")
    .trim()
    .toLowerCase();
  if (v === "bo5" || v === "bestof5" || v === "5") return "bo5";
  if (v === "single" || v === "oneset" || v === "1" || v === "proset") return "single";
  return "bo3";
}

export function normalizeShortFormat(raw: unknown): ShortFormat {
  const v = String(raw || "")
    .trim()
    .toLowerCase();
  if (v === "race7" || v === "to7" || v === "7") return "race7";
  if (v === "race10" || v === "to10" || v === "10") return "race10";
  return "free";
}

/** Max set rows allowed for a declared match length. */
export function maxSetsForLength(length: MatchLength): number {
  if (length === "bo5") return 5;
  if (length === "single") return 1;
  return 3;
}

/**
 * Soft race-to-N check for 抢7 / 抢10: winner games ≥ target.
 * Does not require win-by-2 (casual play freedom).
 */
export function raceTargetForShort(short: ShortFormat | undefined): number | null {
  if (short === "race7") return 7;
  if (short === "race10") return 10;
  return null;
}

export function createPendingScore(input: {
  submitterPhone: string;
  submitterName: string;
  playerA: string;
  playerB: string;
  sets: [number, number][];
  format?: LadderFormat;
  matchLength?: MatchLength | string;
  shortFormat?: ShortFormat | string;
  /** Optional 精彩集锦 — travels with pending score; public after confirm. */
  description?: string;
  highlightUrl?: string;
  highlightName?: string;
  /** true = 隐藏 from ladder city feed; default false = 展示. */
  hideFromPublic?: boolean;
}): { ok: true; score: MatchScore; autoConfirmed?: boolean } | { error: string } {
  const playerA = sanitizeDisplayName(input.playerA);
  const playerB = sanitizeDisplayName(input.playerB);
  if (!playerA || !playerB) return { error: "Enter both player names" };
  if (normName(playerA) === normName(playerB)) return { error: "Names must be different" };
  if (!input.sets.length) return { error: "Enter at least one set" };
  const matchLength = normalizeMatchLength(input.matchLength);
  const shortFormat =
    matchLength === "single" ? normalizeShortFormat(input.shortFormat) : undefined;
  const maxSets = maxSetsForLength(matchLength);
  if (input.sets.length > maxSets) {
    return { error: "盘数超过当前赛制上限" };
  }
  if (matchLength === "single" && input.sets.length !== 1) {
    return { error: "一盘制请只填一行比分" };
  }
  for (const [a, b] of input.sets) {
    if (!Number.isFinite(a) || !Number.isFinite(b) || a < 0 || b < 0 || a > 99 || b > 99) {
      return { error: "Use numbers like 6–4" };
    }
    if (a === 0 && b === 0) return { error: "Use numbers like 6–4" };
  }
  const winner = winnerFromSets(input.sets);
  if (!winner) return { error: "One side must win more sets" };
  const raceTarget = raceTargetForShort(shortFormat);
  if (raceTarget != null && matchLength === "single") {
    const [ga, gb] = input.sets[0];
    const winGames = winner === "A" ? ga : gb;
    if (winGames < raceTarget) {
      return { error: `胜方须先到 ${raceTarget}` };
    }
  }

  const submitterName = sanitizeDisplayName(input.submitterName);
  if (!submitterName) return { error: "Set your display name first" };
  const submitterNorm = normName(submitterName);
  const aNorm = normName(playerA);
  const bNorm = normName(playerB);
  // Submitter must be one of the two named players
  if (submitterNorm !== aNorm && submitterNorm !== bNorm) {
    return { error: "You must be one of the two players" };
  }
  const opponentName = submitterNorm === aNorm ? playerB : playerA;
  const submitterCityId = String(
    listDirectoryUsers({ role: "any" }).find((u) => u.phone === input.submitterPhone)?.cityId || "",
  ).trim();
  // Bind the submitter side to their real phone — never a same-name twin.
  let playerAId = resolveUserIdByName(playerA, {
    preferPhone: submitterNorm === aNorm ? input.submitterPhone : undefined,
    preferCityId: submitterCityId || undefined,
  });
  let playerBId = resolveUserIdByName(playerB, {
    preferPhone: submitterNorm === bNorm ? input.submitterPhone : undefined,
    preferCityId: submitterCityId || undefined,
  });
  if (submitterNorm === aNorm) playerAId = input.submitterPhone;
  if (submitterNorm === bNorm) playerBId = input.submitterPhone;
  const opponentPhone =
    (submitterNorm === aNorm ? playerBId : playerAId) ||
    resolveUserIdByName(opponentName, { preferCityId: submitterCityId || undefined });

  let highlightUrl: string | undefined;
  let highlightName: string | undefined;
  if (typeof input.highlightUrl === "string" && input.highlightUrl.trim()) {
    const url = sanitizeHighlightUrl(input.highlightUrl);
    if (!url) return { error: "Invalid highlight URL" };
    highlightUrl = url;
    const name = String(input.highlightName || "")
      .trim()
      .slice(0, 200);
    if (name) highlightName = name;
  }
  const description =
    typeof input.description === "string" ? sanitizeDescription(input.description) : "";

  const now = new Date().toISOString();
  const submitterHideFromPublic = input.hideFromPublic === true;
  const score: MatchScore = {
    id: `ms-${Date.now()}-${randomBytes(3).toString("hex")}`,
    status: "pending",
    format: input.format === "doubles" ? "doubles" : "singles",
    createdAt: now,
    submitterPhone: input.submitterPhone,
    submitterName,
    playerA,
    playerB,
    playerAId,
    playerBId,
    opponentPhone,
    opponentName,
    sets: input.sets.map(([a, b]) => [Math.floor(a), Math.floor(b)] as [number, number]),
    winner,
    matchLength,
    comments: [],
    submitterHideFromPublic,
  };
  if (shortFormat) score.shortFormat = shortFormat;
  if (description) score.description = description;
  if (highlightUrl) {
    score.highlightUrl = highlightUrl;
    if (highlightName) score.highlightName = highlightName;
    score.highlightUpdatedAt = now;
    score.highlightUpdatedBy = input.submitterPhone;
  }

  const db = load();
  db.scores.unshift(score);
  db.scores = db.scores.slice(0, 500);
  save(db);

  // ZQ-201: 对方开启「信任对方录入的比分」→ 录分即确认写 UTR/排行
  const trustPhone = String(opponentPhone || "").trim();
  if (trustPhone && isTrustOpponentScoreForPhone(trustPhone)) {
    const auto = confirmScore(score.id, {
      phone: trustPhone,
      displayName: opponentName,
    });
    if ("ok" in auto && auto.ok) {
      return { ok: true, score: auto.score, autoConfirmed: true as const };
    }
  }

  // ZQ-150: 录入比分结果和综述的确认邀请 → 对手
  notifySubscribe({
    event: "score_confirm",
    phone: score.opponentPhone,
    displayName: score.opponentName,
    page: "pages/web/web?next=%2Ffriends",
    data: {
      name: score.submitterName,
      peerName: score.submitterName,
      title: "请确认比分与综述",
      scoreText: score.sets.map(([a, b]) => `${a}-${b}`).join(" / "),
      review: score.description || "请确认比分与比赛综述",
    },
  });
  return { ok: true, score };
}

function isOpponent(session: { phone: string; displayName: string }, score: MatchScore): boolean {
  if (score.submitterPhone === session.phone) return false;
  if (score.opponentPhone && score.opponentPhone === session.phone) return true;
  const my = normName(session.displayName);
  if (!my) return false;
  return my === normName(score.opponentName);
}

/** Either named player (or submitter / resolved ids) may edit highlight + description. */
export function isScoreParticipant(
  session: { phone: string; displayName: string },
  score: MatchScore,
): boolean {
  if (score.submitterPhone === session.phone) return true;
  if (score.opponentPhone && score.opponentPhone === session.phone) return true;
  if (score.playerAId && score.playerAId === session.phone) return true;
  if (score.playerBId && score.playerBId === session.phone) return true;
  const my = normName(session.displayName);
  if (!my) return false;
  return my === normName(score.playerA) || my === normName(score.playerB);
}

export function getScoreById(id: string): MatchScore | null {
  const db = load();
  return db.scores.find((s) => s.id === id) || null;
}

export function confirmScore(
  id: string,
  session: { phone: string; displayName: string },
  opts?: { hideFromPublic?: boolean },
): { ok: true; score: MatchScore } | { error: string; status?: number } {
  const db = load();
  const score = db.scores.find((s) => s.id === id);
  if (!score) return { error: "Score not found", status: 404 };
  if (score.status !== "pending") return { error: "Score is not pending", status: 409 };
  if (!isOpponent(session, score)) {
    return { error: "Only the opponent can confirm this score", status: 403 };
  }
  // Always bind both sides from submitter + confirming session — never keep a stale twin id.
  const aN = normName(score.playerA);
  const bN = normName(score.playerB);
  const sessN = normName(session.displayName);
  const subN = normName(score.submitterName);
  const submitterCityId = String(
    listDirectoryUsers({ role: "any" }).find((u) => u.phone === score.submitterPhone)?.cityId || "",
  ).trim();
  if (sessN === aN) score.playerAId = session.phone;
  else if (subN === aN) score.playerAId = score.submitterPhone;
  else {
    score.playerAId =
      resolveUserIdByName(score.playerA, { preferCityId: submitterCityId || undefined }) ||
      score.playerAId ||
      undefined;
  }
  if (sessN === bN) score.playerBId = session.phone;
  else if (subN === bN) score.playerBId = score.submitterPhone;
  else {
    score.playerBId =
      resolveUserIdByName(score.playerB, { preferCityId: submitterCityId || undefined }) ||
      score.playerBId ||
      undefined;
  }
  // Privacy preference locks in at confirm: either side 隐藏 → hide public feed.
  const opponentHide = opts?.hideFromPublic === true;
  score.opponentHideFromPublic = opponentHide;
  score.hideFromPublicFeed =
    score.submitterHideFromPublic === true || opponentHide;
  score.status = "confirmed";
  score.confirmedAt = new Date().toISOString();
  score.opponentPhone = session.phone;
  save(db);
  // ZQ-150: 比分确认后排行榜/UTR 变动 → 双方（有 openid 才发）
  const setsText = score.sets.map(([a, b]) => `${a}-${b}`).join(" / ");
  for (const who of [
    { phone: score.playerAId || score.submitterPhone, name: score.playerA },
    { phone: score.playerBId || score.opponentPhone, name: score.playerB },
  ]) {
    notifySubscribe({
      event: "ladder",
      phone: who.phone,
      displayName: who.name,
      page: "pages/web/web?next=%2Fladder",
      data: {
        title: "排行榜分数已更新",
        summary: `对阵 ${score.playerA} vs ${score.playerB}（${setsText}）已确认，等级分已重算`,
        score: setsText,
      },
    });
  }
  // ZQ-200 ladder-points: Elo-like 积分 — same confirm path as UTR; skip if ids unresolved
  void import("@/lib/apply-ladder-points")
    .then((m) => m.applyLadderPointsAfterConfirm(score))
    .catch((err) => console.error("ZQ-200 ladder-points apply failed", err));

  return { ok: true, score };
}

export function rejectScore(
  id: string,
  session: { phone: string; displayName: string },
): { ok: true; score: MatchScore } | { error: string; status?: number } {
  const db = load();
  const score = db.scores.find((s) => s.id === id);
  if (!score) return { error: "Score not found", status: 404 };
  if (score.status !== "pending") return { error: "Score is not pending", status: 409 };
  if (!isOpponent(session, score)) {
    return { error: "Only the opponent can reject this score", status: 403 };
  }
  score.status = "rejected";
  score.rejectedAt = new Date().toISOString();
  score.opponentPhone = session.phone;
  save(db);
  return { ok: true, score };
}

export function listScoresForUser(session: { phone: string; displayName: string }): {
  pendingForMe: MatchScore[];
  minePending: MatchScore[];
  confirmed: MatchScore[];
  count: number;
} {
  const db = load();
  const pendingForMe: MatchScore[] = [];
  const minePending: MatchScore[] = [];
  const confirmed: MatchScore[] = [];
  for (const s of db.scores) {
    if (s.status === "pending") {
      if (isOpponent(session, s)) pendingForMe.push(s);
      else if (s.submitterPhone === session.phone) minePending.push(s);
    } else if (s.status === "confirmed") {
      // ZQ-204: attribute by phone/id only. Same displayName twins (e.g. 陈燕青
      // 无锡真号 vs 上海 13900000003) must not inherit each other's confirmed rows.
      const involved =
        s.submitterPhone === session.phone ||
        s.opponentPhone === session.phone ||
        s.playerAId === session.phone ||
        s.playerBId === session.phone;
      if (involved) confirmed.push(s);
    }
  }
  return {
    pendingForMe,
    minePending,
    confirmed,
    count: pendingForMe.length + minePending.length + confirmed.length,
  };
}

/**
 * Whether a confirmed score may appear on public ladder surfaces
 * (city「比赛结果」, row「胜于/负于」, player modal for others).
 * Per-match 隐藏 OR either player 战绩可见=不可见 → false.
 * Does not affect UTR (listConfirmedLadderMatches).
 */
export function isScorePublicOnLadder(
  score: MatchScore | null | undefined,
  opts?: { freshAuth?: boolean },
): boolean {
  if (!score || score.status !== "confirmed") return false;
  if (isHiddenFromPublicFeed(score)) return false;
  if (opts?.freshAuth) invalidateAuthCache();
  const aId = score.playerAId || resolveUserIdByName(score.playerA);
  const bId = score.playerBId || resolveUserIdByName(score.playerB);
  if (
    !isMatchHistoryPublicForPlayer({
      phone: aId,
      displayName: score.playerA,
      fresh: false,
    }) ||
    !isMatchHistoryPublicForPlayer({
      phone: bId,
      displayName: score.playerB,
      fresh: false,
    })
  ) {
    return false;
  }
  return true;
}

export type PublicLadderDisplay = {
  wins: number;
  losses: number;
  opponentName: string;
  result: "win" | "loss" | null;
};

/**
 * Public-only W-L + latest opponent blurb for ladder rows under the name
 * (`{w}–{l}` / 胜于/负于). Skips per-match hide + either-player 战绩可见=不可见.
 * UTR wins/losses/rating still come from listConfirmedLadderMatches.
 */
export function listPublicLadderDisplayForPlayers(
  playerIds: string[],
): Map<string, PublicLadderDisplay> {
  invalidateAuthCache();
  const want = new Set(playerIds.filter(Boolean));
  const out = new Map<string, PublicLadderDisplay>();
  for (const id of want) {
    out.set(id, { wins: 0, losses: 0, opponentName: "", result: null });
  }
  if (want.size === 0) return out;
  const db = load();
  const confirmed = db.scores
    .filter((s) => s.status === "confirmed")
    .slice()
    .sort((a, b) =>
      String(b.confirmedAt || b.createdAt || "").localeCompare(
        String(a.confirmedAt || a.createdAt || ""),
      ),
    );
  const sawLast = new Set<string>();
  for (const s of confirmed) {
    if (!isScorePublicOnLadder(s, { freshAuth: false })) continue;
    const aId = s.playerAId || resolveUserIdByName(s.playerA);
    const bId = s.playerBId || resolveUserIdByName(s.playerB);
    if (aId && want.has(aId)) {
      const row = out.get(aId)!;
      if (s.winner === "A") row.wins += 1;
      else row.losses += 1;
      if (!sawLast.has(aId)) {
        row.opponentName = s.playerB;
        row.result = s.winner === "A" ? "win" : "loss";
        sawLast.add(aId);
      }
    }
    if (bId && want.has(bId)) {
      const row = out.get(bId)!;
      if (s.winner === "B") row.wins += 1;
      else row.losses += 1;
      if (!sawLast.has(bId)) {
        row.opponentName = s.playerA;
        row.result = s.winner === "B" ? "win" : "loss";
        sawLast.add(bId);
      }
    }
  }
  return out;
}

/** @deprecated use listPublicLadderDisplayForPlayers */
export function listPublicLastOpponentForPlayers(
  playerIds: string[],
): Map<string, { opponentName: string; result: "win" | "loss" }> {
  const full = listPublicLadderDisplayForPlayers(playerIds);
  const out = new Map<string, { opponentName: string; result: "win" | "loss" }>();
  for (const [id, row] of full) {
    if (row.result && row.opponentName) {
      out.set(id, { opponentName: row.opponentName, result: row.result });
    }
  }
  return out;
}

/** All confirmed scores as ladder matches (UTR feed). */
export function listConfirmedLadderMatches(format?: LadderFormat | null): LadderMatch[] {
  const db = load();
  const out: LadderMatch[] = [];
  for (const s of db.scores) {
    if (s.status !== "confirmed") continue;
    if (format && s.format !== format) continue;
    const aId = s.playerAId || resolveUserIdByName(s.playerA);
    const bId = s.playerBId || resolveUserIdByName(s.playerB);
    if (!aId || !bId) continue; // need both users in directory for ladder
    const winners = s.winner === "A" ? [aId] : [bId];
    const losers = s.winner === "A" ? [bId] : [aId];
    // Normalize set orientation to winner-first for ladder actualFromSets
    const sets = s.sets.map(([ga, gb]) =>
      s.winner === "A" ? ([ga, gb] as [number, number]) : ([gb, ga] as [number, number]),
    );
    out.push({
      id: s.id,
      date: (s.confirmedAt || s.createdAt).slice(0, 10),
      format: s.format,
      winners,
      losers,
      sets,
    });
  }
  return out;
}

/**
 * Confirmed scores for the local ladder city context.
 * A match is in-city when either player has a directory profile in that city
 * (by id or display name). Newest confirmed first.
 */
export function listConfirmedScoresForCity(opts: {
  cityId?: string | null;
  format?: LadderFormat | null;
}): MatchScore[] {
  const city = String(opts.cityId || "").trim();
  const format = opts.format || null;
  // Privacy prefs must be fresh across Next server chunks (shared via globalThis + reload).
  invalidateAuthCache();
  const db = load();
  const directory = listDirectoryUsers({
    role: "any",
    cityId: null,
    excludePhone: null,
  });

  function playerInCity(name: string, id?: string): boolean {
    if (!city) return true;
    const n = normName(name);
    // ZQ-204: when playerAId/playerBId is known, city membership follows that id
    // only — do not let a same-name twin in this city claim another city's match.
    if (id) {
      return directory.some((u) => {
        const cid = String(u.cityId || "").trim();
        return cid === city && (u.phone === id || u.id === id);
      });
    }
    return directory.some((u) => {
      const cid = String(u.cityId || "").trim();
      return cid === city && Boolean(n) && normName(u.displayName) === n;
    });
  }

  const out: MatchScore[] = [];
  for (const s of db.scores) {
    if (s.status !== "confirmed") continue;
    // Public city feed only — hidden matches still count for UTR via listConfirmedLadderMatches.
    if (isHiddenFromPublicFeed(s)) continue;
    if (format && s.format !== format) continue;
    const aId = s.playerAId || resolveUserIdByName(s.playerA);
    const bId = s.playerBId || resolveUserIdByName(s.playerB);
    // ZQ-139: if EITHER player has 战绩可见=不可见, omit from global city「比赛结果」.
    // Fresh=false: one invalidate above; avoid N Postgres reloads per match.
    if (
      !isMatchHistoryPublicForPlayer({ phone: aId, displayName: s.playerA, fresh: false }) ||
      !isMatchHistoryPublicForPlayer({ phone: bId, displayName: s.playerB, fresh: false })
    ) {
      continue;
    }
    if (!playerInCity(s.playerA, aId) && !playerInCity(s.playerB, bId)) continue;
    out.push(s);
  }
  out.sort((a, b) =>
    String(b.confirmedAt || b.createdAt || "").localeCompare(String(a.confirmedAt || a.createdAt || "")),
  );
  return out;
}

/**
 * ZQ-115: highlight/description may only change while the score is still pending
 * (same bundle the opponent will confirm). Frozen after confirm/reject.
 */
export function updateScoreHighlight(
  id: string,
  session: { phone: string; displayName: string },
  input: { description?: string; highlightUrl?: string; highlightName?: string; clearHighlight?: boolean },
): { ok: true; score: MatchScore } | { error: string; status?: number } {
  const db = load();
  const score = db.scores.find((s) => s.id === id);
  if (!score) return { error: "Score not found", status: 404 };
  if (score.status !== "pending") {
    return { error: "Highlight is locked after score is confirmed", status: 409 };
  }
  if (!isScoreParticipant(session, score)) {
    return { error: "Only match players can edit the highlight", status: 403 };
  }

  if (typeof input.description === "string") {
    score.description = sanitizeDescription(input.description);
  }
  if (input.clearHighlight) {
    score.highlightUrl = undefined;
    score.highlightName = undefined;
  } else if (typeof input.highlightUrl === "string") {
    const url = sanitizeHighlightUrl(input.highlightUrl);
    if (!url && input.highlightUrl.trim()) {
      return { error: "Invalid highlight URL", status: 400 };
    }
    if (url) {
      score.highlightUrl = url;
      const name = String(input.highlightName || "")
        .trim()
        .slice(0, 200);
      if (name) score.highlightName = name;
    }
  }
  score.highlightUpdatedAt = new Date().toISOString();
  score.highlightUpdatedBy = session.phone;
  save(db);
  return { ok: true, score };
}

export function addScoreComment(
  id: string,
  session: { phone: string; displayName: string },
  bodyRaw: string,
): { ok: true; score: MatchScore; comment: MatchComment } | { error: string; status?: number } {
  const body = String(bodyRaw || "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 1000);
  if (!body) return { error: "Comment is empty", status: 400 };

  const db = load();
  const score = db.scores.find((s) => s.id === id);
  if (!score) return { error: "Score not found", status: 404 };
  if (score.status !== "confirmed") {
    return { error: "Comments open after the score is confirmed", status: 409 };
  }

  const authorName = sanitizeDisplayName(session.displayName) || "球友";
  const comment: MatchComment = {
    id: `mc-${Date.now()}-${randomBytes(3).toString("hex")}`,
    authorPhone: session.phone,
    authorName,
    body,
    createdAt: new Date().toISOString(),
  };
  if (!Array.isArray(score.comments)) score.comments = [];
  score.comments.push(comment);
  if (score.comments.length > 200) score.comments = score.comments.slice(-200);
  save(db);
  return { ok: true, score, comment };
}

export function deleteScoreComment(
  id: string,
  commentId: string,
  session: { phone: string; displayName: string },
): { ok: true; score: MatchScore } | { error: string; status?: number } {
  const db = load();
  const score = db.scores.find((s) => s.id === id);
  if (!score) return { error: "Score not found", status: 404 };
  const list = Array.isArray(score.comments) ? score.comments : [];
  const idx = list.findIndex((c) => c.id === commentId);
  if (idx < 0) return { error: "Comment not found", status: 404 };
  const comment = list[idx];
  if (comment.authorPhone !== session.phone) {
    return { error: "Only the author can delete this comment", status: 403 };
  }
  list.splice(idx, 1);
  score.comments = list;
  save(db);
  return { ok: true, score };
}

export function publicComment(c: MatchComment) {
  return {
    id: c.id,
    authorName: c.authorName,
    body: c.body,
    createdAt: c.createdAt,
  };
}

/**
 * @param revealPendingMedia when false, strip highlight/description on pending
 *   scores (for non-participant GETs). Participants / listScores keep full fields.
 */
export function publicScore(s: MatchScore, opts?: { revealPendingMedia?: boolean }) {
  const comments = Array.isArray(s.comments) ? s.comments : [];
  const confirmed = s.status === "confirmed";
  const revealMedia = confirmed || opts?.revealPendingMedia !== false;
  return {
    id: s.id,
    status: s.status,
    format: s.format,
    createdAt: s.createdAt,
    confirmedAt: s.confirmedAt || null,
    rejectedAt: s.rejectedAt || null,
    submitterName: s.submitterName,
    playerA: s.playerA,
    playerB: s.playerB,
    opponentName: s.opponentName,
    sets: s.sets,
    winner: s.winner,
    matchLength: s.matchLength || "bo3",
    shortFormat: s.shortFormat || null,
    needsConfirm: s.status === "pending",
    description: revealMedia ? s.description || "" : "",
    highlightUrl: revealMedia ? s.highlightUrl || "" : "",
    highlightName: revealMedia ? s.highlightName || "" : "",
    highlightUpdatedAt: revealMedia ? s.highlightUpdatedAt || null : null,
    comments: confirmed ? comments.map(publicComment) : [],
    commentCount: confirmed ? comments.length : 0,
    highlightPending: s.status === "pending" && Boolean(s.description || s.highlightUrl),
    submitterHideFromPublic: s.submitterHideFromPublic === true,
    opponentHideFromPublic: s.opponentHideFromPublic === true,
    hideFromPublicFeed: isHiddenFromPublicFeed(s),
  };
}
