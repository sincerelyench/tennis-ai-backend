"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { EmptyState } from "@/components/empty-state";
import { pageClass } from "@/lib/data";
import { rateLadder, utrSeedFromSelfLevel, playersFromDirectory, ensureSelfInPlayers, type LadderFormat, type LadderPlayer, type LadderRow } from "@/lib/local-ladder";
import { isFemalePlayer } from "@/lib/player-gender";
import { useSessionRole } from "@/lib/session-role";
import {
  CITY_STORAGE_KEY,
  DEFAULT_CITY_ID,
  citiesForLocale,
  cityLabel,
  getCity,
  loadStoredCityId,
  matchCityFromGeo,
  persistCityId,
  type City,
} from "@/lib/cities";
import {
  LEVEL_OPTIONS,
  loadSelfLevel,
  loadSelfName,
  matchSearchMs,
  persistSelfLevel,
  persistSelfName,
  pickBestMatch,
  type MatchCandidate,
  type MatchPhase,
} from "@/lib/matchmaking";
import { useI18n } from "@/components/i18n-provider";
import {
  clearPendingInvite,
  currentAppPath,
  isWeChatMiniProgram,
  loadPendingInvite,
  markPendingInviteSent,
  requestSubscribeAfterInvite,
  requestSubscribeBeforeInvite,
  requestSubscribeBeforeMessage,
  requestSubscribeBeforeScore,
  savePendingInvite,
} from "@/lib/mp-subscribe-client";
import { RatingHelpTip } from "@/components/rating-help-tip";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { cn } from "@/lib/utils";

/** UI tabs: 单打 + 女单 (no doubles for now; ZQ-147). */
const FORMATS: LadderFormat[] = ["singles", "womens_singles"];
const FORMAT_LABEL_KEY: Record<string, string> = {
  singles: "friends.singles",
  womens_singles: "friends.womensSingles",
  doubles: "friends.doubles",
};
/** Scores / city results always use the underlying rating track (女单 → singles). */
function scoreFormatOf(format: LadderFormat): "singles" | "doubles" {
  return format === "doubles" ? "doubles" : "singles";
}
const SCORE_KEY = "zq-match-scores-v1";
const INTRO_KEY = "zq-match-intros-v1";

/** ZQ-140: match length for score entry. Default bo3 = current common case. */
type MatchLength = "bo3" | "bo5" | "single";
/** Short single-set casual formats. */
type ShortFormat = "race7" | "race10" | "free";

const MATCH_LENGTHS: MatchLength[] = ["bo3", "bo5", "single"];
const SHORT_FORMATS: ShortFormat[] = ["race7", "race10", "free"];

function emptySetLines(count: number): { a: string; b: string }[] {
  return Array.from({ length: count }, () => ({ a: "", b: "" }));
}

function setCountForLength(length: MatchLength): number {
  if (length === "bo5") return 5;
  if (length === "single") return 1;
  return 3;
}

function raceTarget(short: ShortFormat): number | null {
  if (short === "race7") return 7;
  if (short === "race10") return 10;
  return null;
}

function setPlaceholders(
  length: MatchLength,
  short: ShortFormat,
): { a: string; b: string } {
  if (length === "single") {
    if (short === "race7") return { a: "7", b: "5" };
    if (short === "race10") return { a: "10", b: "8" };
    return { a: "8", b: "4" };
  }
  return { a: "6", b: "4" };
}

type IntroStatus = "awaiting_accept" | "pending" | "replied" | "cancelled";

type MatchCommentPublic = {
  id: string;
  authorName: string;
  body: string;
  createdAt: string;
};

type MatchChatMessage = {
  id: string;
  body: string;
  createdAt: string;
  fromName: string;
  mine?: boolean;
};

type MatchIntroRow = {
  openArena?: boolean;
  levelMin?: number | null;
  levelMax?: number | null;
  startsAt?: string | null;
  expiresAt?: string | null;
  venueNote?: string | null;
  id: string;
  kind: "match" | "challenge" | "arena";
  status: IntroStatus;
  fromName: string;
  toName: string;
  buddyId: string;
  body: string;
  canCancel?: boolean;
  needsAccept?: boolean;
  iAmTarget?: boolean;
  iAmFrom?: boolean;
  awaitingOther?: boolean;
  matchSuccess?: boolean;
  acceptedAt?: string | null;
  acceptedUnread?: boolean;
  fromNotify?: boolean;
  opponentName?: string;
  opponentWechat?: string | null;
  canMessage?: boolean;
  messageCount?: number;
  messageUnread?: boolean;
  lastMessage?: {
    body: string;
    createdAt: string;
    fromName: string;
    mine?: boolean;
  } | null;
  /** Server-attached confirmed score between the pair (optional). */
  linkedScore?: {
    id: string;
    createdAt?: string;
    confirmedAt?: string | null;
    playerA: string;
    playerB: string;
    sets: [number, number][];
    winner: "A" | "B";
    status?: ScoreStatus;
    opponentName?: string;
    needsConfirm?: boolean;
    description?: string;
    highlightUrl?: string;
    highlightName?: string;
    comments?: MatchCommentPublic[];
    commentCount?: number;
    submitterHideFromPublic?: boolean;
    opponentHideFromPublic?: boolean;
    hideFromPublicFeed?: boolean;
  } | null;
  createdAt?: string;
  updatedAt?: string;
  source?: "server" | "local";
};

type ScoreStatus = "pending" | "confirmed" | "rejected";

type SavedMatch = {
  id: string;
  savedAt: string;
  playerA: string;
  playerB: string;
  sets: [number, number][];
  winner: "A" | "B";
  status?: ScoreStatus;
  opponentName?: string;
  needsConfirm?: boolean;
  source?: "server" | "local";
  description?: string;
  highlightUrl?: string;
  highlightName?: string;
  comments?: MatchCommentPublic[];
  commentCount?: number;
  submitterHideFromPublic?: boolean;
  opponentHideFromPublic?: boolean;
  hideFromPublicFeed?: boolean;
};

type LadderApiRow = LadderRow;

function loadLocalScores(): SavedMatch[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = localStorage.getItem(SCORE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function persistLocalScores(rows: SavedMatch[]) {
  try {
    localStorage.setItem(SCORE_KEY, JSON.stringify(rows.slice(0, 40)));
  } catch {
    /* ignore quota */
  }
}

function mapApiScore(row: {
  id: string;
  createdAt?: string;
  confirmedAt?: string | null;
  playerA: string;
  playerB: string;
  sets: [number, number][];
  winner: "A" | "B";
  status?: ScoreStatus;
  opponentName?: string;
  needsConfirm?: boolean;
  description?: string;
  highlightUrl?: string;
  highlightName?: string;
  comments?: MatchCommentPublic[];
  commentCount?: number;
  submitterHideFromPublic?: boolean;
  opponentHideFromPublic?: boolean;
  hideFromPublicFeed?: boolean;
}): SavedMatch {
  const comments = Array.isArray(row.comments) ? row.comments : [];
  return {
    id: row.id,
    savedAt: row.confirmedAt || row.createdAt || new Date().toISOString(),
    playerA: row.playerA,
    playerB: row.playerB,
    sets: row.sets,
    winner: row.winner,
    status: row.status || "pending",
    opponentName: row.opponentName,
    needsConfirm: Boolean(row.needsConfirm),
    source: "server",
    description: String(row.description || ""),
    highlightUrl: String(row.highlightUrl || ""),
    highlightName: String(row.highlightName || ""),
    comments,
    commentCount: typeof row.commentCount === "number" ? row.commentCount : comments.length,
    submitterHideFromPublic: row.submitterHideFromPublic === true,
    opponentHideFromPublic: row.opponentHideFromPublic === true,
    hideFromPublicFeed: row.hideFromPublicFeed === true,
  };
}

/** 展示/隐藏 segmented control for score privacy (default 展示). */
function ScorePrivacyToggle({
  valueHide,
  onChange,
  label,
  hint,
  testId,
}: {
  valueHide: boolean;
  onChange: (hide: boolean) => void;
  label: string;
  hint: string;
  testId: string;
}) {
  const { t } = useI18n();
  return (
    <div className="space-y-1.5" data-score-privacy={testId}>
      <p className="text-[11px] font-medium text-muted-foreground">{label}</p>
      <div className="grid grid-cols-2 gap-2" role="group" aria-label={label}>
        <button
          type="button"
          data-score-privacy-show={testId}
          aria-pressed={!valueHide}
          onClick={() => onChange(false)}
          className={cn(
            "h-9 rounded-lg border px-3 text-sm font-semibold transition-colors",
            !valueHide
              ? "border-primary bg-primary text-primary-foreground"
              : "border-border bg-background text-muted-foreground",
          )}
        >
          {t("friends.scorePrivacyShow")}
        </button>
        <button
          type="button"
          data-score-privacy-hide={testId}
          aria-pressed={valueHide}
          onClick={() => onChange(true)}
          className={cn(
            "h-9 rounded-lg border px-3 text-sm font-semibold transition-colors",
            valueHide
              ? "border-primary bg-primary text-primary-foreground"
              : "border-border bg-background text-muted-foreground",
          )}
        >
          {t("friends.scorePrivacyHide")}
        </button>
      </div>
      <p className="text-[11px] leading-4 text-muted-foreground">{hint}</p>
    </div>
  );
}

function isHighlightVideoUrl(url: string) {
  return (
    /\.(mp4|webm|mov)(\?|$)/i.test(url) ||
    url.includes("/match-highlights/") ||
    url.includes("/coach-demos/")
  );
}

function MatchMedia({ url, name }: { url: string; name?: string }) {
  const { t } = useI18n();
  if (!url) return null;
  if (isHighlightVideoUrl(url)) {
    return (
      <video
        className="max-h-56 w-full rounded-md bg-black"
        src={url}
        controls
        playsInline
        preload="metadata"
      />
    );
  }
  return (
    <a
      href={url}
      target="_blank"
      rel="noreferrer"
      className="text-xs font-medium text-primary underline-offset-2 hover:underline"
    >
      {name || t("friends.highlightOpenLink")}
    </a>
  );
}

function parseSetPair(a: string, b: string): [number, number] | null {
  const ga = Number(a);
  const gb = Number(b);
  if (!Number.isFinite(ga) || !Number.isFinite(gb)) return null;
  if (ga < 0 || gb < 0 || ga > 99 || gb > 99) return null;
  if (ga === 0 && gb === 0) return null;
  return [Math.floor(ga), Math.floor(gb)];
}

function winnerFromSets(sets: [number, number][]): "A" | "B" | null {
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

function normName(value: string | undefined | null): string {
  return String(value || "").trim().toLowerCase();
}

/** 约球成功行：用对手名匹配已录比分（排除已拒绝），优先已确认、再待确认、再最新。 */
function findScoreForOpponent(opponent: string, scores: SavedMatch[]): SavedMatch | undefined {
  const o = normName(opponent);
  if (!o) return undefined;
  const candidates = scores.filter((s) => {
    if (s.status === "rejected") return false;
    return (
      normName(s.opponentName) === o ||
      normName(s.playerA) === o ||
      normName(s.playerB) === o
    );
  });
  if (candidates.length === 0) return undefined;
  const rank = (s: SavedMatch) => (s.status === "confirmed" || !s.status ? 0 : s.status === "pending" ? 1 : 2);
  candidates.sort((a, b) => rank(a) - rank(b) || b.savedAt.localeCompare(a.savedAt));
  return candidates[0];
}

function successSortTs(row: MatchIntroRow): string {
  return String(row.acceptedAt || row.updatedAt || row.createdAt || "");
}

/** 严格跟库：API 已按真实成功 intro 返回，前端不再按对手折叠。 */
function orderSuccessRecords(rows: MatchIntroRow[]): MatchIntroRow[] {
  return [...rows].sort((a, b) => successSortTs(b).localeCompare(successSortTs(a)));
}

function formatSets(sets: [number, number][]): string {
  return sets.map(([a, b]) => `${a}-${b}`).join(" · ");
}

function loadLocalIntros(): MatchIntroRow[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = localStorage.getItem(INTRO_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function persistLocalIntros(rows: MatchIntroRow[]) {
  try {
    localStorage.setItem(INTRO_KEY, JSON.stringify(rows.slice(0, 40)));
  } catch {
    /* ignore */
  }
}

function introBodyForLocale(locale: string) {
  return locale.toLowerCase().startsWith("zh")
    ? "约球成功。可在站内留言约定场地时间；也可选加微信。"
    : "Match successful. Leave an in-app message to arrange venue and time. WeChat is optional.";
}

async function detectCityFromIp(locale: string): Promise<string> {
  const pool = citiesForLocale(locale);
  try {
    const res = await fetch("/tennis/api/geo/city", { credentials: "include", signal: AbortSignal.timeout(2500) }); // ZQ-164
    if (res.ok) {
      const data = (await res.json()) as {
        cityId?: string;
        city?: string;
        region?: string;
        countryCode?: string;
      };
      if (data.cityId && pool.some((c) => c.id === data.cityId)) return data.cityId;
      const matched = matchCityFromGeo(data);
      if (matched && pool.some((c) => c.id === matched.id)) return matched.id;
      if (!locale.toLowerCase().startsWith("zh") && matched) return matched.id;
    }
  } catch {
    /* fall through */
  }
  if (pool.some((c) => c.id === DEFAULT_CITY_ID)) return DEFAULT_CITY_ID;
  return pool[0]?.id || DEFAULT_CITY_ID;
}

export function FriendsView({
  surface = "match",
  initialCityId = null,
  initialLadderRows = null,
  initialSuccessRecords = null,
}: {
  surface?: "match" | "ladder";
  /** ZQ-164d: SSR-seeded city so first paint matches seeded ladder. */
  initialCityId?: string | null;
  initialLadderRows?: LadderApiRow[] | null;
  initialSuccessRecords?: MatchIntroRow[] | null;
}) {
  const { t, locale } = useI18n();
  const session = useSessionRole();
  const [format, setFormat] = useState<LadderFormat>("singles");
  const cityOptions = useMemo(() => citiesForLocale(locale), [locale]);

  const [cityId, setCityId] = useState<string>(() => initialCityId || DEFAULT_CITY_ID); // ZQ-164d
  const [citySource, setCitySource] = useState<"ip" | "manual" | "default">("default");
  const [cityReady, setCityReady] = useState(true); // ZQ-164: cityReady starts true — do not block ladder reads on geo
  const [directoryPlayers, setDirectoryPlayers] = useState<LadderPlayer[]>([]);
  const [directoryCount, setDirectoryCount] = useState(0);
  const [ladderRows, setLadderRows] = useState<LadderApiRow[]>(() =>
    Array.isArray(initialLadderRows) ? initialLadderRows : [],
  ); // ZQ-164d
  const [ladderFromApi, setLadderFromApi] = useState(() => initialLadderRows != null); // ZQ-164d
  const [ladderAuthError, setLadderAuthError] = useState(false); // ZQ-164b: ladderAuthError
  const [ladderFetchError, setLadderFetchError] = useState(false);
  const [pendingForMe, setPendingForMe] = useState<SavedMatch[]>([]);
  const [minePending, setMinePending] = useState<SavedMatch[]>([]);
  const [scoreBusy, setScoreBusy] = useState(false);
  const [scoreNotice, setScoreNotice] = useState("");

  const [playerA, setPlayerA] = useState("");
  const [playerB, setPlayerB] = useState("");
  /** Default 三盘两胜 — matches prior fixed 3-row layout. */
  const [matchLength, setMatchLength] = useState<MatchLength>("bo3");
  /** Default 抢7 when user switches to 一盘制. */
  const [shortFormat, setShortFormat] = useState<ShortFormat>("race7");
  const [setLines, setSetLines] = useState(() => emptySetLines(3));
  const [history, setHistory] = useState<SavedMatch[]>([]);
  const [formError, setFormError] = useState("");

  const [selfName, setSelfName] = useState("");
  const [selfLevel, setSelfLevel] = useState(3.5);
  const [matchPhase, setMatchPhase] = useState<MatchPhase>("idle");
  /** ZQ-201 · 约球子模式：匹配 | 擂台 */
  const [matchSubMode, setMatchSubMode] = useState<"match" | "arena">("match");
  const [arenaLevelMin, setArenaLevelMin] = useState(3.0);
  const [arenaLevelMax, setArenaLevelMax] = useState(4.0);
  const [arenaStartsAt, setArenaStartsAt] = useState("");
  const [arenaVenueNote, setArenaVenueNote] = useState("");
  const [arenaMine, setArenaMine] = useState<MatchIntroRow[]>([]);
  const [arenaUpcoming, setArenaUpcoming] = useState<MatchIntroRow[]>([]);
  const [arenaOpenList, setArenaOpenList] = useState<MatchIntroRow[]>([]);
  const [arenaLive, setArenaLive] = useState<MatchIntroRow[]>([]);
  const [arenaEnded, setArenaEnded] = useState<MatchIntroRow[]>([]);
  const [arenaBusy, setArenaBusy] = useState(false);
  const [arenaNote, setArenaNote] = useState("");
  // ZQ-201-arena-state
  // ZQ-201-ia-tabs

  const [matchHintIdx, setMatchHintIdx] = useState(0);
  const [matched, setMatched] = useState<MatchCandidate | null>(null);
  const [recentMatchIds, setRecentMatchIds] = useState<string[]>([]);
  const [activeIntro, setActiveIntro] = useState<MatchIntroRow | null>(null);
  const [introInbox, setIntroInbox] = useState<MatchIntroRow[]>([]);
  const [sentPending, setSentPending] = useState<MatchIntroRow[]>([]);
  const [successRecords, setSuccessRecords] = useState<MatchIntroRow[]>(() =>
    Array.isArray(initialSuccessRecords) ? initialSuccessRecords : [],
  ); // ZQ-164d
  const [introBusy, setIntroBusy] = useState(false);
  const [chatIntroId, setChatIntroId] = useState<string | null>(null);
  const [chatPeerName, setChatPeerName] = useState("");
  const [chatMessages, setChatMessages] = useState<MatchChatMessage[]>([]);
  const [chatDraft, setChatDraft] = useState("");
  const [chatBusy, setChatBusy] = useState(false);
  const [chatError, setChatError] = useState("");
  const chatEndRef = useRef<HTMLDivElement | null>(null);
  const [challengeQuery, setChallengeQuery] = useState("");
  const router = useRouter();
  const friendsMainTab = surface;
  const isLadderSurface = surface === "ladder";
  const isMatchSurface = surface === "match";
  /** 录入比分表单默认收起，点「录入比分 / 去录入比分」后再展开 */
  const [scoreFormOpen, setScoreFormOpen] = useState(false);
  /** false = 展示 (default); true = 隐藏 from ladder city feed */
  const [scoreHideFromPublic, setScoreHideFromPublic] = useState(false);
  /** Per pending-inbox row: opponent hide choice at confirm (default 展示) */
  const [confirmHideById, setConfirmHideById] = useState<Record<string, boolean>>({});
  const [scoreDescDraft, setScoreDescDraft] = useState("");
  const [scoreHighlightFile, setScoreHighlightFile] = useState<File | null>(null);
  const scoreHighlightFileRef = useRef<HTMLInputElement | null>(null);
  const [commentDrafts, setCommentDrafts] = useState<Record<string, string>>({});
  const [commentBusyId, setCommentBusyId] = useState<string | null>(null);
  const [commentsOpen, setCommentsOpen] = useState<Record<string, boolean>>({});
  const [highlightNotice, setHighlightNotice] = useState("");
  const [ladderDetail, setLadderDetail] = useState<{
    id: string;
    name: string;
    rank: number;
    rating: number;
    played: boolean;
  } | null>(null);
  const [ladderDetailMatches, setLadderDetailMatches] = useState<
    {
      id: string;
      date: string;
      opponentName: string;
      result: "win" | "loss";
      sets: [number, number][];
      ratingDelta?: number;
      excluded?: boolean;
      softExcluded?: boolean;
      description?: string;
      highlightUrl?: string;
      highlightName?: string;
      comments?: MatchCommentPublic[];
      commentCount?: number;
    }[]
  >([]);
  const [ladderDetailBusy, setLadderDetailBusy] = useState(false);
  /** ZQ-139: target profile 战绩可见=不可见 → hide recent section for others. */
  const [ladderDetailHistoryHidden, setLadderDetailHistoryHidden] = useState(false);
  const [cityMatches, setCityMatches] = useState<SavedMatch[]>([]);
  const [cityMatchDetail, setCityMatchDetail] = useState<SavedMatch | null>(null);
  const searchTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const hintTimer = useRef<ReturnType<typeof setInterval> | null>(null);

  /** 仅对方待应战的新邀请；约球成功后不再出现在邀请列表 */
  function isOpenInvite(row: MatchIntroRow) {
    if (row.status !== "awaiting_accept") return false;
    if (row.awaitingOther || row.iAmFrom === true) return false;
    return Boolean(row.needsAccept) || row.iAmTarget === true;
  }

  /** 我发出、对方尚未应战；进约球成功后离开此列表 */
  function isSentPendingInvite(row: MatchIntroRow) {
    if (row.status !== "awaiting_accept") return false;
    if (row.awaitingOther === true) return true;
    if (row.iAmFrom === true && row.iAmTarget !== true) return true;
    return false;
  }

  const selfUtr = useMemo(() => utrSeedFromSelfLevel(selfLevel), [selfLevel]);

  const ladderPlayers = useMemo(() => {
    const name = selfName.trim() || String(session.displayName || "").trim();
    return ensureSelfInPlayers(directoryPlayers, {
      id: session.phone,
      phone: session.phone,
      name,
      level: selfLevel,
      cityId,
      // ZQ-148: client fallback 女单 must see self-report gender, not seed name only.
      gender: session.gender || undefined,
    });
  }, [
    directoryPlayers,
    selfName,
    selfLevel,
    cityId,
    session.phone,
    session.displayName,
    session.gender,
  ]);

  const clientLadder = useMemo(
    () => rateLadder(format, new Date(), ladderPlayers, [], cityId),
    [format, cityId, ladderPlayers],
  );

  const ladder = useMemo(() => {
    if (!ladderFromApi) return clientLadder;
    const name = selfName.trim() || String(session.displayName || "").trim();
    if (!name || !cityId) return ladderRows;
    const selfId = session.phone || `self:${name}`;
    if (ladderRows.some((r) => r.id === selfId || r.name === name)) return ladderRows;
    // ZQ-148: do not force-merge male (or non-female) self onto 女单 when API correctly omitted them.
    if (
      format === "womens_singles" &&
      !isFemalePlayer({ gender: session.gender, displayName: name })
    ) {
      return ladderRows;
    }
    // API city filter lagged behind selected city — still show self locally.
    const seed = utrSeedFromSelfLevel(selfLevel);
    const merged: LadderApiRow[] = [
      ...ladderRows,
      {
        id: selfId,
        name,
        cityId,
        placeKey: "",
        strokes: [],
        rank: 0,
        rating: seed,
        seed,
        wins: 0,
        losses: 0,
        played: false,
        qualifiedMatches: 0,
        projected: true,
        ntrp: selfLevel,
        lastOpponentName: "",
        lastResult: undefined,
      },
    ];
    merged.sort((a, b) => b.rating - a.rating || a.name.localeCompare(b.name));
    merged.forEach((r, i) => {
      r.rank = i + 1;
    });
    return merged;
  }, [
    ladderFromApi,
    ladderRows,
    clientLadder,
    selfName,
    session.displayName,
    session.phone,
    session.gender,
    cityId,
    selfLevel,
    format,
  ]);
  const city = getCity(cityId);
  const cityName = city ? cityLabel(city, locale) : cityId;

  async function refreshDirectory() {
    try {
      const res = await fetch("/tennis/api/friends/directory?role=player&includeSelf=1", {
        credentials: "include",
      });
      if (!res.ok) {
        setDirectoryPlayers([]);
        setDirectoryCount(0);
        return;
      }
      const data = (await res.json()) as {
        users?: {
          id: string;
          displayName: string;
          cityId?: string;
          level?: number;
          gender?: string | null;
        }[];
        count?: number;
        self?: {
          displayName?: string;
          cityId?: string;
          level?: number | null;
          gender?: string | null;
        };
      };
      const users = Array.isArray(data.users) ? data.users : [];
      const players = playersFromDirectory(users);
      setDirectoryPlayers(players);
      setDirectoryCount(typeof data.count === "number" ? data.count : players.length);
      const dn = String(data.self?.displayName || session.displayName || "").trim();
      if (dn) {
        setSelfName(dn);
        persistSelfName(dn);
        setPlayerA((prev) => prev || dn);
      }
      if (typeof data.self?.level === "number") {
        setSelfLevel(data.self.level);
        persistSelfLevel(data.self.level);
      }
    } catch {
      setDirectoryPlayers([]);
      setDirectoryCount(0);
    }
  }

  async function refreshLadder() {
    try {
      const load = async (cid: string): Promise<{ rows: LadderApiRow[] | null; status: number }> => {
        const q = new URLSearchParams({ format, cityId: cid || "" });
        const res = await fetch(`/tennis/api/friends/ladder?${q}`, { credentials: "include" });
        if (!res.ok) return { rows: null, status: res.status };
        const data = (await res.json()) as {
          rows?: LadderApiRow[];
          count?: number;
          empty?: boolean;
        };
        return { rows: Array.isArray(data.rows) ? data.rows : [], status: res.status };
      };
      let loaded = await load(cityId || "");
      if (loaded.rows === null) {
        setLadderFromApi(false);
        setLadderAuthError(loaded.status === 401);
        setLadderFetchError(loaded.status !== 401);
        return;
      }
      let rows = loaded.rows;
      // ZQ-163: city filter empty but DB has people — fall back to Wuxi then unscoped.
      if (rows.length === 0 && cityId) {
        if (cityId !== DEFAULT_CITY_ID) {
          const wuxi = await load(DEFAULT_CITY_ID);
          if (wuxi.rows && wuxi.rows.length > 0) {
            rows = wuxi.rows;
            setCityId(DEFAULT_CITY_ID);
            persistCityId(DEFAULT_CITY_ID);
          }
        }
        if (rows.length === 0) {
          const all = await load("");
          if (all.rows && all.rows.length > 0) rows = all.rows;
        }
      }
      setLadderRows(rows);
      setLadderFromApi(true);
      setLadderAuthError(false);
      setLadderFetchError(false);
    } catch {
      setLadderFromApi(false);
      setLadderFetchError(true);
    }
  }

  async function refreshScores() {
    try {
      const res = await fetch("/tennis/api/friends/scores", { credentials: "include" });
      if (!res.ok) {
        setHistory(loadLocalScores());
        setPendingForMe([]);
        setMinePending([]);
        return;
      }
      const data = (await res.json()) as {
        pendingForMe?: Parameters<typeof mapApiScore>[0][];
        minePending?: Parameters<typeof mapApiScore>[0][];
        confirmed?: Parameters<typeof mapApiScore>[0][];
      };
      const pending = (data.pendingForMe || []).map(mapApiScore);
      const mine = (data.minePending || []).map(mapApiScore);
      const confirmed = (data.confirmed || []).map(mapApiScore);
      setPendingForMe(pending);
      setMinePending(mine);
      const merged = [...pending, ...mine, ...confirmed];
      setHistory(merged);
      persistLocalScores(merged);
    } catch {
      setHistory(loadLocalScores());
    }
  }

  async function refreshCityMatches() {
    if (!cityReady || !cityId) {
      setCityMatches([]);
      return;
    }
    try {
      const q = new URLSearchParams({
        scope: "city",
        cityId,
        format: scoreFormatOf(format),
      });
      const res = await fetch(`/tennis/api/friends/scores?${q}`, { credentials: "include" });
      if (!res.ok) {
        setCityMatches([]);
        return;
      }
      const data = (await res.json()) as {
        matches?: Parameters<typeof mapApiScore>[0][];
      };
      setCityMatches((Array.isArray(data.matches) ? data.matches : []).map(mapApiScore));
    } catch {
      setCityMatches([]);
    }
  }

  function patchScoreInHistory(next: SavedMatch) {
    const apply = (rows: SavedMatch[]) => rows.map((r) => (r.id === next.id ? { ...r, ...next } : r));
    setHistory((prev) => {
      const merged = apply(prev);
      persistLocalScores(merged);
      return merged;
    });
    setPendingForMe((prev) => apply(prev));
    setMinePending((prev) => apply(prev));
    setCityMatches((prev) => apply(prev));
    setCityMatchDetail((prev) => (prev && prev.id === next.id ? { ...prev, ...next } : prev));
    setLadderDetailMatches((prev) =>
      prev.map((m) =>
        m.id === next.id
          ? {
              ...m,
              description: next.description,
              highlightUrl: next.highlightUrl,
              highlightName: next.highlightName,
              comments: next.comments,
              commentCount: next.commentCount,
            }
          : m,
      ),
    );
  }

  async function submitComment(scoreId: string) {
    const body = String(commentDrafts[scoreId] || "").trim();
    if (!body) return;
    setCommentBusyId(scoreId);
    setHighlightNotice("");
    try {
      const res = await fetch(`/tennis/api/friends/scores/${encodeURIComponent(scoreId)}/comments`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ body }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        error?: string;
        score?: Parameters<typeof mapApiScore>[0];
      };
      if (!res.ok || !data.score) {
        setHighlightNotice(data.error || t("friends.commentFail"));
        return;
      }
      patchScoreInHistory(mapApiScore(data.score));
      setCommentDrafts((prev) => ({ ...prev, [scoreId]: "" }));
      setCommentsOpen((prev) => ({ ...prev, [scoreId]: true }));
    } catch {
      setHighlightNotice(t("friends.commentFail"));
    } finally {
      setCommentBusyId(null);
    }
  }

  async function removeComment(scoreId: string, commentId: string) {
    setCommentBusyId(scoreId);
    setHighlightNotice("");
    try {
      const res = await fetch(`/tennis/api/friends/scores/${encodeURIComponent(scoreId)}/comments`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "delete", commentId }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        error?: string;
        score?: Parameters<typeof mapApiScore>[0];
      };
      if (!res.ok || !data.score) {
        setHighlightNotice(data.error || t("friends.commentFail"));
        return;
      }
      patchScoreInHistory(mapApiScore(data.score));
    } catch {
      setHighlightNotice(t("friends.commentFail"));
    } finally {
      setCommentBusyId(null);
    }
  }

  useEffect(() => {
    setHistory(loadLocalScores());
    setSelfLevel(loadSelfLevel(session.level ?? 3.5));
    const authName = (session.displayName || "").trim() || loadSelfName("");
    setSelfName(authName);
    if (authName && !playerA) setPlayerA(authName);
  }, [session.displayName, session.level]);

  async function refreshIntros() {
    try {
      const res = await fetch("/tennis/api/friends/intros", {
        credentials: "include",
        headers: { "Accept-Language": locale === "zh" ? "zh-CN" : "en" },
      });
      if (!res.ok) {
        const local = loadLocalIntros();
        setIntroInbox(local.filter(isOpenInvite));
        setSentPending(local.filter(isSentPendingInvite));
        const active = local.find((row) => row.status === "pending" || row.status === "awaiting_accept") || null;
        setActiveIntro(active);
        setSuccessRecords(
          orderSuccessRecords(
            local.filter(
              (row) =>
                row.matchSuccess ||
                row.status === "pending" ||
                Boolean(row.acceptedAt),
            ),
          ),
        );
        return;
      }
      const data = (await res.json()) as {
        active?: MatchIntroRow[];
        inbox?: MatchIntroRow[];
        pendingAccept?: MatchIntroRow[];
        sentPending?: MatchIntroRow[];
        success?: MatchIntroRow[];
      };
      const activeRows = Array.isArray(data.active) ? data.active : [];
      const inbox = Array.isArray(data.inbox) ? data.inbox : [];
      const pendingAccept = Array.isArray(data.pendingAccept) ? data.pendingAccept : [];
      const sentFromApi = Array.isArray(data.sentPending) ? data.sentPending : [];
      const success = orderSuccessRecords(Array.isArray(data.success) ? data.success : []);
      const openInvites =
        pendingAccept.length > 0 ? pendingAccept.filter(isOpenInvite) : inbox.filter(isOpenInvite);
      setIntroInbox(openInvites);
      const sentRows =
        sentFromApi.length > 0
          ? sentFromApi.filter(isSentPendingInvite)
          : activeRows.filter(isSentPendingInvite);
      setSentPending(sentRows);
      const current = activeRows[0] || null;
      setActiveIntro(current);
      setSuccessRecords(success);
      persistLocalIntros([...activeRows, ...inbox, ...pendingAccept, ...sentRows, ...success]);
    } catch {
      const local = loadLocalIntros();
      setIntroInbox(local.filter(isOpenInvite));
      setSentPending(local.filter(isSentPendingInvite));
      setSuccessRecords(
        orderSuccessRecords(
          local.filter(
            (row) =>
              row.matchSuccess ||
              row.status === "pending" ||
              Boolean(row.acceptedAt),
          ),
        ),
      );
    }
  }


  // ZQ-197 ladder-invite-subscribe-resume: after subscribe sheet (or cold return), finish/restore 约球
  useEffect(() => {
    if (!session?.phone) return;
    const pending = loadPendingInvite();
    if (!pending) return;
    if (pending.sent) {
      setMatched({
        id: pending.buddyId,
        name: pending.buddyName,
        cityId: pending.cityId || cityId,
        ntrp: selfLevel,
        rating: selfUtr,
        rank: 0,
        wins: 0,
        losses: 0,
        score: selfUtr,
        utrDelta: 0,
        levelDelta: 0,
        sameCity: true,
        reasonKey: "sameCityOk",
        projected: false,
      });
      setMatchPhase("found");
      clearPendingInvite();
      return;
    }
    void (async () => {
      await openIntroWithBuddy(
        { id: pending.buddyId, name: pending.buddyName },
        pending.kind,
        pending.openIntro,
      );
    })();
    // openIntroWithBuddy is stable enough for one-shot resume
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session?.phone]);

  async function openIntroWithBuddy(
    buddy: { id: string; name: string },
    kind: "match" | "challenge",
    openIntro: boolean,
  ) {
    const body = introBodyForLocale(locale);
    setIntroBusy(true);
    // ZQ-197 ladder-invite-subscribe-resume
    savePendingInvite({
      buddyId: buddy.id,
      buddyName: buddy.name,
      kind,
      openIntro,
      cityId,
      surface: currentAppPath().includes("/ladder") ? "ladder" : "match",
      step: "send",
      sent: false,
      createdAt: Date.now(),
    });
    try {
      // ZQ-197 ladder-invite-subscribe-resume: subscribe AFTER invite (see success path); before-nav removed
      const res = await fetch("/tennis/api/friends/intros", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "create",
          kind,
          openIntro,
          toName: buddy.name,
          buddyId: buddy.id,
          cityId,
          locale,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as { intro?: MatchIntroRow };
      if (res.ok && data.intro) {
        setActiveIntro(data.intro);
        setMatchPhase("found");
        await refreshIntros();
        // ZQ-197 ladder-invite-subscribe-resume
        markPendingInviteSent({ step: "found" });
        if (isWeChatMiniProgram()) {
          requestSubscribeAfterInvite({ next: currentAppPath() });
        } else {
          clearPendingInvite();
        }
        setIntroBusy(false);
        return data.intro;
      }
    } catch {
      /* offline */
    }
    const local: MatchIntroRow = {
      id: `local-${Date.now()}`,
      kind,
      status: openIntro ? "pending" : "awaiting_accept",
      fromName: selfName.trim() || t("friends.matchYou"),
      toName: buddy.name,
      buddyId: buddy.id,
      body,
      canCancel: true,
      needsAccept: false,
      iAmFrom: true,
      iAmTarget: false,
      awaitingOther: !openIntro,
      matchSuccess: Boolean(openIntro),
      source: "local",
    };
    persistLocalIntros([local, ...loadLocalIntros().filter((row) => row.buddyId !== buddy.id)].slice(0, 40));
    setActiveIntro(local);
    setMatchPhase("found");
    // ZQ-197 ladder-invite-subscribe-resume
    markPendingInviteSent({ step: "found" });
    if (isWeChatMiniProgram()) {
      requestSubscribeAfterInvite({ next: currentAppPath() });
    } else {
      clearPendingInvite();
    }
    setIntroBusy(false);
    return local;
  }

  async function onIntroAction(id: string, action: "cancel" | "accept" | "reply") {
    setIntroBusy(true);
    try {
      const res = await fetch("/tennis/api/friends/intros", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, id, locale }),
      });
      if (res.ok) {
        if (action === "cancel") {
          setActiveIntro(null);
          setMatched(null);
          setMatchPhase("postCancel");
        } else if (action === "accept") {
          setMatchPhase("found");
        }
        await refreshIntros();
        setIntroBusy(false);
        return;
      }
    } catch {
      /* local */
    }
    const rows = loadLocalIntros().map((row) => {
      if (row.id !== id) return row;
      if (action === "cancel") return { ...row, status: "cancelled" as const, canCancel: false, needsAccept: false };
      if (action === "accept")
        return {
          ...row,
          status: "pending" as const,
          needsAccept: false,
          canCancel: true,
          body: introBodyForLocale(locale),
        };
      return { ...row, status: "replied" as const, canCancel: false };
    });
    persistLocalIntros(rows);
    if (action === "cancel") {
      setActiveIntro(null);
      setMatched(null);
      setMatchPhase("postCancel");
    } else if (action === "accept") {
      setActiveIntro(rows.find((row) => row.id === id) || null);
      setMatchPhase("found");
    }
    setIntroInbox(rows.filter(isOpenInvite));
    setSentPending(rows.filter(isSentPendingInvite));
    setIntroBusy(false);
  }

  useEffect(() => {
    void refreshDirectory();
    void refreshScores();
    void refreshIntros();
  }, [session.displayName, cityOptions]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    if (window.location.hash !== "#score-entry") return;
    /* surface fixed per route */
    setScoreFormOpen(true);
  }, []);

  // 通知「新留言」深链：#chat-<introId>（只处理一次）
  useEffect(() => {
    if (typeof window === "undefined") return;
    const hash = window.location.hash || "";
    const m = /^#chat-(.+)$/.exec(hash);
    if (!m) return;
    const introId = decodeURIComponent(m[1] || "").trim();
    if (!introId) return;
    let cancelled = false;
    /* surface fixed per route */
    void (async () => {
      try {
        const res = await fetch("/tennis/api/friends/intros", {
          credentials: "include",
          headers: { "Accept-Language": locale === "zh" ? "zh-CN" : "en" },
        });
        if (!res.ok || cancelled) return;
        const data = (await res.json()) as { success?: MatchIntroRow[] };
        const row = (data.success || []).find((r) => r.id === introId);
        if (row && !cancelled) void openMatchChat(row);
      } catch {
        /* ignore */
      }
      try {
        if (window.location.hash.startsWith("#chat-")) {
          window.history.replaceState(
            null,
            "",
            `${window.location.pathname}${window.location.search}`,
          );
        }
      } catch {
        /* ignore */
      }
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- hash deep-link once on mount
  }, []);

  useEffect(() => {
    if (!scoreFormOpen || typeof document === "undefined") return;
    const timer = window.setTimeout(() => {
      document.getElementById("score-entry")?.scrollIntoView({ behavior: "smooth", block: "start" });
      const input = document.querySelector('[data-score-player="b"]') as HTMLInputElement | null;
      input?.focus();
    }, 120);
    return () => window.clearTimeout(timer);
  }, [scoreFormOpen]);

  // 等待对方应战时轮询，应战后发起方约球页立刻切到成功态
  useEffect(() => {
    if (activeIntro?.status !== "awaiting_accept") return;
    const timer = window.setInterval(() => {
      void refreshIntros();
    }, 4000);
    return () => window.clearInterval(timer);
  }, [activeIntro?.id, activeIntro?.status]);

  // 录入方等待对方确认时轮询：确认后排行榜 / 比赛结果 / UTR 即时刷新（服务端按确认场即时重放）
  useEffect(() => {
    if (minePending.length === 0 && pendingForMe.length === 0) return;
    const timer = window.setInterval(() => {
      void (async () => {
        await refreshScores();
        await Promise.all([refreshLadder(), refreshCityMatches()]);
      })();
    }, 4000);
    return () => window.clearInterval(timer);
  }, [minePending.length, pendingForMe.length, format, cityId, cityReady]);

  function goEnterScoreFromMatch(opponentName?: string) {
    /* surface fixed per route */
    setScoreFormOpen(true);
    const me = selfName.trim() || t("friends.matchYou");
    const other = (opponentName || matched?.name || activeIntro?.toName || "").trim();
    if (!playerA.trim()) setPlayerA(me);
    if (other) setPlayerB(other);
  }

  function peerNameForIntro(row: MatchIntroRow) {
    return (
      String(row.opponentName || "").trim() ||
      (row.iAmFrom ? row.toName : row.fromName) ||
      row.toName ||
      row.fromName ||
      ""
    );
  }

  async function openMatchChat(row: MatchIntroRow) {
    const id = String(row.id || "").trim();
    if (!id) return;
    /* surface fixed per route */
    setChatIntroId(id);
    setChatPeerName(peerNameForIntro(row));
    setChatDraft("");
    setChatError("");
    setChatBusy(true);
    try {
      const res = await fetch(`/tennis/api/friends/messages?introId=${encodeURIComponent(id)}`, {
        credentials: "include",
        headers: { "Accept-Language": locale === "zh" ? "zh-CN" : "en" },
      });
      if (!res.ok) {
        const err = (await res.json().catch(() => null)) as { error?: string } | null;
        setChatError(err?.error || t("friends.matchChatEmpty"));
        setChatMessages([]);
        setChatBusy(false);
        return;
      }
      const data = (await res.json()) as {
        messages?: MatchChatMessage[];
        intro?: MatchIntroRow;
      };
      setChatMessages(Array.isArray(data.messages) ? data.messages : []);
      if (data.intro) {
        setChatPeerName(peerNameForIntro(data.intro));
        setSuccessRecords((prev) =>
          prev.map((r) => (r.id === id ? { ...r, ...data.intro, messageUnread: false } : r)),
        );
        if (activeIntro?.id === id) {
          setActiveIntro({ ...activeIntro, ...data.intro, messageUnread: false });
        }
      }
      await refreshIntros();
    } catch {
      setChatError(t("friends.matchChatEmpty"));
      setChatMessages([]);
    }
    setChatBusy(false);
    window.setTimeout(() => chatEndRef.current?.scrollIntoView({ behavior: "smooth", block: "end" }), 80);
  }

  async function sendMatchChat() {
    const id = String(chatIntroId || "").trim();
    const text = chatDraft.trim();
    if (!id || !text || chatBusy) return;
    setChatBusy(true);
    setChatError("");
    try {
      // ZQ-150 wechat-subscribe
      if (isWeChatMiniProgram()) requestSubscribeBeforeMessage();
      const res = await fetch("/tennis/api/friends/messages", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "send", introId: id, body: text, locale }),
      });
      if (!res.ok) {
        const err = (await res.json().catch(() => null)) as { error?: string } | null;
        setChatError(err?.error || t("friends.matchChatEmpty"));
        setChatBusy(false);
        return;
      }
      const data = (await res.json()) as {
        messages?: MatchChatMessage[];
        intro?: MatchIntroRow;
      };
      setChatMessages(Array.isArray(data.messages) ? data.messages : []);
      setChatDraft("");
      if (data.intro) {
        setSuccessRecords((prev) => prev.map((r) => (r.id === id ? { ...r, ...data.intro } : r)));
        if (activeIntro?.id === id) setActiveIntro({ ...activeIntro, ...data.intro });
      }
      await refreshIntros();
    } catch {
      setChatError(t("friends.matchChatEmpty"));
    }
    setChatBusy(false);
    window.setTimeout(() => chatEndRef.current?.scrollIntoView({ behavior: "smooth", block: "end" }), 80);
  }

  function closeMatchChat() {
    setChatIntroId(null);
    setChatDraft("");
    setChatError("");
    setChatMessages([]);
  }

  useEffect(() => {
    if (!cityReady) return;
    void refreshLadder();
    void refreshCityMatches();
  }, [format, cityId, cityReady, directoryCount]);

  // ZQ-164b: soft-nav / background tab can keep a shell while APIs 401 — refetch on focus.
  useEffect(() => {
    if (typeof window === "undefined") return;
    const onVis = () => {
      if (document.visibilityState !== "visible") return;
      void refreshDirectory();
      void refreshScores();
      void refreshIntros();
      if (cityReady) {
        void refreshLadder();
        void refreshCityMatches();
      }
    };
    document.addEventListener("visibilitychange", onVis);
    window.addEventListener("focus", onVis);
    return () => {
      document.removeEventListener("visibilitychange", onVis);
      window.removeEventListener("focus", onVis);
    };
  }, [cityReady, format, cityId]);


  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const stored = loadStoredCityId();
        if (stored && cityOptions.some((c) => c.id === stored)) {
          if (!cancelled) {
            setCityId(stored);
            setCitySource("manual");
          }
          return;
        }
        const detected = await detectCityFromIp(locale);
        if (!cancelled) {
          setCityId(detected);
          setCitySource(detected ? "ip" : "default");
        }
      } finally {
        // ZQ-164: always unblock ladder/city-results even if geo hangs/cancels mid-flight
        if (!cancelled) setCityReady(true);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [locale, cityOptions]);

  useEffect(() => {
    if (!cityOptions.some((c) => c.id === cityId)) {
      const next = cityOptions.some((c) => c.id === DEFAULT_CITY_ID)
        ? DEFAULT_CITY_ID
        : cityOptions[0]?.id || DEFAULT_CITY_ID;
      setCityId(next);
    }
  }, [cityOptions, cityId]);

  useEffect(() => {
    return () => {
      if (searchTimer.current) clearTimeout(searchTimer.current);
      if (hintTimer.current) clearInterval(hintTimer.current);
    };
  }, []);


  async function saveAuthProfile(patch: { displayName?: string; cityId?: string; level?: number }) {
    try {
      await fetch("/tennis/api/auth/profile", {
        method: "PATCH",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(patch),
      });
    } catch {
      /* ignore */
    }
  }

  function onPickCity(next: string) {
    setCityId(next);
    setCitySource("manual");
    setCityReady(true); // ZQ-164: manual city must unlock ladder fetch
    persistCityId(next);
    void saveAuthProfile({ cityId: next });
  }

  function onPickLevel(next: number) {
    setSelfLevel(next);
    persistSelfLevel(next);
    void saveAuthProfile({ level: next });
  }

  function clearSearchTimers() {
    if (searchTimer.current) {
      clearTimeout(searchTimer.current);
      searchTimer.current = null;
    }
    if (hintTimer.current) {
      clearInterval(hintTimer.current);
      hintTimer.current = null;
    }
  }

  function startMatchmaking() {
    clearSearchTimers();
    setMatched(null);
    setActiveIntro(null);
    setChallengeQuery("");
    setMatchPhase("searching");
    setMatchHintIdx(0);
    hintTimer.current = setInterval(() => {
      setMatchHintIdx((i) => (i + 1) % 4);
    }, 700);
    const profile = {
      name: selfName.trim() || t("friends.matchYou"),
      level: selfLevel,
      cityId,
      utr: selfUtr,
    };
    searchTimer.current = setTimeout(() => {
      if (hintTimer.current) {
        clearInterval(hintTimer.current);
        hintTimer.current = null;
      }
      const buddy = pickBestMatch(profile, "singles", recentMatchIds.slice(0, 3), ladderPlayers, session.phone);
      if (!buddy) {
        setMatchPhase("empty");
        setMatched(null);
        return;
      }
      setMatched(buddy);
      setRecentMatchIds((prev) => [buddy.id, ...prev.filter((id) => id !== buddy.id)].slice(0, 6));
      setMatchPhase("found");
      void openIntroWithBuddy({ id: buddy.id, name: buddy.name }, "match", false);
    }, matchSearchMs());
  }

  function cancelMatchmaking() {
    clearSearchTimers();
    setMatchPhase("idle");
    setMatched(null);
  }

  function openSearchChallenge() {
    clearSearchTimers();
    setChallengeQuery("");
    setMatchPhase("searchChallenge");
  }

  const challengeResults = useMemo(() => {
    const q = challengeQuery.trim().toLowerCase();
    const self = (selfName.trim() || session.displayName || "").trim().toLowerCase();
    const pool = ladderPlayers.filter((p) => {
      if (!p?.name) return false;
      if (self && p.name.toLowerCase() === self) return false;
      if (session.phone && p.id === session.phone) return false;
      if (String(p.id || "").startsWith("self:")) return false;
      return true;
    });
    if (!q) return pool.slice(0, 8);
    return pool.filter((p) => p.name.toLowerCase().includes(q)).slice(0, 12);
  }, [challengeQuery, ladderPlayers, selfName, session.displayName, session.phone]);

  function updateSetLine(index: number, side: "a" | "b", value: string) {
    const cleaned = value.replace(/[^\d]/g, "").slice(0, 2);
    setSetLines((prev) => prev.map((row, i) => (i === index ? { ...row, [side]: cleaned } : row)));
  }

  function applyMatchLength(next: MatchLength) {
    setMatchLength(next);
    setSetLines(emptySetLines(setCountForLength(next)));
    setFormError("");
  }

  function applyShortFormat(next: ShortFormat) {
    setShortFormat(next);
    setFormError("");
  }

  async function onSaveScore() {
    const aName = playerA.trim();
    const bName = playerB.trim();
    if (!aName || !bName) {
      setFormError(t("friends.scoreNeedNames"));
      return;
    }
    if (aName === bName) {
      setFormError(t("friends.scoreDistinctNames"));
      return;
    }
    const sets: [number, number][] = [];
    for (const line of setLines) {
      if (!line.a && !line.b) continue;
      const pair = parseSetPair(line.a, line.b);
      if (!pair) {
        setFormError(t("friends.scoreBadSets"));
        return;
      }
      sets.push(pair);
    }
    if (!sets.length) {
      setFormError(
        matchLength === "single" ? t("friends.scoreNeedSingle") : t("friends.scoreNeedSets"),
      );
      return;
    }
    if (matchLength === "single" && sets.length !== 1) {
      setFormError(t("friends.scoreNeedSingle"));
      return;
    }
    const maxSets = setCountForLength(matchLength);
    if (sets.length > maxSets) {
      setFormError(t("friends.scoreTooManySets"));
      return;
    }
    const winner = winnerFromSets(sets);
    if (!winner) {
      setFormError(
        matchLength === "single" ? t("friends.scoreNeedGameWinner") : t("friends.scoreNeedWinner"),
      );
      return;
    }
    if (matchLength === "single") {
      const target = raceTarget(shortFormat);
      if (target != null) {
        const [ga, gb] = sets[0];
        const winGames = winner === "A" ? ga : gb;
        if (winGames < target) {
          setFormError(t("friends.scoreRaceNeed", { n: target }));
          return;
        }
      }
    }
    setFormError("");
    setScoreNotice("");
    setHighlightNotice("");
    setScoreBusy(true);
    try {
      // ZQ-150 wechat-subscribe
      if (isWeChatMiniProgram()) requestSubscribeBeforeScore();
      const res = await fetch("/tennis/api/friends/scores", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          playerA: aName,
          playerB: bName,
          sets,
          // 女单 tab still records singles scores (ratings feed both boards).
          format: scoreFormatOf(format),
          matchLength,
          shortFormat: matchLength === "single" ? shortFormat : undefined,
          description: scoreDescDraft,
          hideFromPublic: scoreHideFromPublic === true,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        error?: string;
        score?: Parameters<typeof mapApiScore>[0];
        message?: string;
      };
      if (!res.ok) {
        setFormError(data.error || t("friends.scoreNeedNames"));
        return;
      }
      if (scoreHighlightFile && data.score?.id) {
        const form = new FormData();
        form.append("video", scoreHighlightFile);
        form.append("description", scoreDescDraft);
        await fetch(`/tennis/api/friends/scores/${encodeURIComponent(data.score.id)}/highlight`, {
          method: "POST",
          credentials: "include",
          body: form,
        });
      }
      setScoreNotice(t("friends.scorePendingHint"));
      setPlayerA(selfName.trim() || aName);
      setPlayerB("");
      setMatchLength("bo3");
      setShortFormat("race7");
      setSetLines(emptySetLines(3));
      setScoreDescDraft("");
      setScoreHideFromPublic(false);
      setScoreHighlightFile(null);
      if (scoreHighlightFileRef.current) scoreHighlightFileRef.current.value = "";
      setScoreFormOpen(false);
      await refreshScores();
      // Pending does NOT update ranking/UTR yet
    } catch {
      // Offline fallback: local pending only (not ranked)
      const row: SavedMatch = {
        id: `s-${Date.now()}`,
        savedAt: new Date().toISOString(),
        playerA: aName,
        playerB: bName,
        sets,
        winner,
        status: "pending",
        source: "local",
        description: scoreDescDraft,
        submitterHideFromPublic: scoreHideFromPublic === true,
        hideFromPublicFeed: scoreHideFromPublic === true,
      };
      const next = [row, ...history].slice(0, 40);
      setHistory(next);
      persistLocalScores(next);
      setMinePending((prev) => [row, ...prev]);
      setScoreNotice(t("friends.scorePendingHint"));
      setFormError(t("friends.scoreOfflinePending"));
      setScoreDescDraft("");
      setScoreHideFromPublic(false);
      setScoreHighlightFile(null);
      if (scoreHighlightFileRef.current) scoreHighlightFileRef.current.value = "";
      setScoreFormOpen(false);
    } finally {
      setScoreBusy(false);
    }
  }

  async function onScoreAction(id: string, action: "confirm" | "reject") {
    setScoreBusy(true);
    setFormError("");
    try {
      const hideFromPublic = action === "confirm" && confirmHideById[id] === true;
      const res = await fetch("/tennis/api/friends/scores/action", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id,
          action,
          ...(action === "confirm" ? { hideFromPublic } : {}),
        }),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        setFormError(data.error || t("friends.scoreNeedNames"));
        return;
      }
      setScoreNotice(
        action === "confirm" ? t("friends.scoreConfirmedHint") : t("friends.scoreRejectedHint"),
      );
      setConfirmHideById((prev) => {
        const next = { ...prev };
        delete next[id];
        return next;
      });
      // Ladder + city「比赛结果」must refetch after confirm (UTR is computed on read).
      await Promise.all([
        refreshScores(),
        refreshLadder(),
        refreshDirectory(),
        refreshCityMatches(),
      ]);
    } catch {
      setFormError(t("friends.scoreNeedNames"));
    } finally {
      setScoreBusy(false);
    }
  }

  function isSelfLadderRow(row: LadderRow) {
    const selfId = String(session.phone || "").trim();
    const name = (selfName.trim() || String(session.displayName || "").trim()).toLowerCase();
    if (selfId && (row.id === selfId || String(row.id) === selfId)) return true;
    if (name && row.name.trim().toLowerCase() === name) return true;
    return false;
  }

  async function openLadderPlayerDetail(row: LadderRow) {
    setLadderDetail({
      id: row.id,
      name: row.name,
      rank: row.rank,
      rating: row.rating,
      played: Boolean(row.played),
    });
    setLadderDetailMatches([]);
    setLadderDetailHistoryHidden(false);
    setLadderDetailBusy(true);
    try {
      const q = new URLSearchParams({
        playerId: row.id,
        name: row.name,
        format: scoreFormatOf(format),
      });
      const res = await fetch(`/tennis/api/friends/player-matches?${q}`, {
        credentials: "include",
      });
      if (res.ok) {
        const data = (await res.json()) as {
          historyHidden?: boolean;
          matches?: {
            id: string;
            date: string;
            opponentName: string;
            result: "win" | "loss";
            sets: [number, number][];
            ratingDelta?: number;
            excluded?: boolean;
            softExcluded?: boolean;
            description?: string;
            highlightUrl?: string;
            highlightName?: string;
            comments?: MatchCommentPublic[];
            commentCount?: number;
          }[];
        };
        setLadderDetailHistoryHidden(data.historyHidden === true);
        setLadderDetailMatches(
          data.historyHidden === true
            ? []
            : Array.isArray(data.matches)
              ? data.matches.map((m) => ({
                  ...m,
                  description: String(m.description || ""),
                  highlightUrl: String(m.highlightUrl || ""),
                  highlightName: String(m.highlightName || ""),
                  comments: Array.isArray(m.comments) ? m.comments : [],
                  commentCount:
                    typeof m.commentCount === "number"
                      ? m.commentCount
                      : Array.isArray(m.comments)
                        ? m.comments.length
                        : 0,
                }))
              : [],
        );
      }
    } catch {
      setLadderDetailMatches([]);
      setLadderDetailHistoryHidden(false);
    } finally {
      setLadderDetailBusy(false);
    }
  }

  function challengeLadderRow(row: LadderRow) {
    if (isSelfLadderRow(row) || introBusy) return;
    setMatched({
      id: row.id,
      name: row.name,
      cityId: row.cityId || cityId,
      ntrp: Number(row.ntrp) || selfLevel,
      rating: row.rating,
      rank: row.rank,
      wins: row.wins,
      losses: row.losses,
      score: row.rating,
      utrDelta: Math.abs(row.rating - selfUtr),
      levelDelta: 0,
      sameCity: (row.cityId || cityId) === cityId,
      reasonKey: (row.cityId || cityId) === cityId ? "sameCityOk" : "nearbyOk",
      projected: row.projected,
    });
    void openIntroWithBuddy({ id: row.id, name: row.name }, "challenge", false);
    if (isLadderSurface) router.push("/friends");
  }

  const matchHints = [
    t("friends.matchHint1"),
    t("friends.matchHint2"),
    t("friends.matchHint3"),
    t("friends.matchHint4"),
  ];

  const matchedCityName = matched
    ? cityLabel(getCity(matched.cityId) || { id: matched.cityId, zh: matched.cityId, en: matched.cityId, countryCode: "", aliases: [] }, locale)
    : "";


  async function refreshArenaOpen() {
    if (!session.phone || !cityId) {
      setArenaMine([]);
      setArenaUpcoming([]);
      setArenaOpenList([]);
      setArenaLive([]);
      setArenaEnded([]);
      return;
    }
    try {
      const res = await fetch(
        `/tennis/api/friends/arena?cityId=${encodeURIComponent(cityId)}`,
        { credentials: "include" },
      );
      const data = (await res.json()) as {
        mine?: MatchIntroRow[];
        upcoming?: MatchIntroRow[];
        open?: MatchIntroRow[];
        openEligible?: MatchIntroRow[];
        live?: MatchIntroRow[];
        ended?: MatchIntroRow[];
        error?: string;
      };
      if (!res.ok) {
        setArenaMine([]);
        setArenaUpcoming([]);
        setArenaOpenList([]);
        setArenaLive([]);
        setArenaEnded([]);
        return;
      }
      setArenaMine(Array.isArray(data.mine) ? data.mine : []);
      setArenaUpcoming(Array.isArray(data.upcoming) ? data.upcoming : []);
      // 看板分区用全员可见 open/upcoming；应战按钮在行内按 openArena && !iAmFrom 显示
      setArenaOpenList(Array.isArray(data.open) ? data.open : []);
      setArenaLive(Array.isArray(data.live) ? data.live : []);
      setArenaEnded(Array.isArray(data.ended) ? data.ended : []);
    } catch {
      setArenaMine([]);
      setArenaUpcoming([]);
      setArenaOpenList([]);
      setArenaLive([]);
      setArenaEnded([]);
    }
  }

  async function publishArena() {
    setArenaBusy(true);
    setArenaNote("");
    try {
      const startsAt = arenaStartsAt
        ? new Date(arenaStartsAt).toISOString()
        : new Date(Date.now() + 60 * 60 * 1000).toISOString();
      const res = await fetch("/tennis/api/friends/arena", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "create",
          cityId,
          locale,
          levelMin: arenaLevelMin,
          levelMax: arenaLevelMax,
          startsAt,
          venueNote: arenaVenueNote.trim() || undefined,
        }),
      });
      const data = (await res.json()) as { error?: string; intro?: MatchIntroRow };
      if (!res.ok) {
        setArenaNote(data.error || t("friends.arenaPublishFail"));
        return;
      }
      setArenaNote(t("friends.arenaPublished"));
      setArenaVenueNote("");
      await refreshIntros();
      await refreshArenaOpen();
    } catch {
      setArenaNote(t("friends.arenaPublishFail"));
    } finally {
      setArenaBusy(false);
    }
  }

  async function acceptArena(id: string) {
    setArenaBusy(true);
    setArenaNote("");
    try {
      const res = await fetch("/tennis/api/friends/arena", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "accept", id, locale }),
      });
      const data = (await res.json()) as { error?: string; intro?: MatchIntroRow };
      if (!res.ok) {
        setArenaNote(data.error || t("friends.arenaAcceptFail"));
        return;
      }
      setArenaNote(t("friends.arenaAcceptOk"));
      await refreshIntros();
      await refreshArenaOpen();
    } catch {
      setArenaNote(t("friends.arenaAcceptFail"));
    } finally {
      setArenaBusy(false);
    }
  }

  async function cancelArena(id: string) {
    setArenaBusy(true);
    setArenaNote("");
    try {
      const res = await fetch("/tennis/api/friends/arena", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "cancel", id, locale }),
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) {
        setArenaNote(data.error || t("friends.arenaPublishFail"));
        return;
      }
      await refreshIntros();
      await refreshArenaOpen();
    } catch {
      setArenaNote(t("friends.arenaPublishFail"));
    } finally {
      setArenaBusy(false);
    }
  }

  useEffect(() => {
    if (!isMatchSurface || matchSubMode !== "arena") return;
    void refreshArenaOpen();
    const timer = setInterval(() => void refreshArenaOpen(), 8000);
    return () => clearInterval(timer);
    // ZQ-201-arena-refresh
  }, [isMatchSurface, matchSubMode, cityId, session.phone]);

  function formatArenaWhen(iso?: string | null) {
    if (!iso) return "";
    try {
      return new Date(iso).toLocaleString(locale === "zh" ? "zh-CN" : "en", {
        month: "numeric",
        day: "numeric",
        hour: "2-digit",
        minute: "2-digit",
      });
    } catch {
      return "";
    }
  }

  function arenaRowMeta(row: MatchIntroRow) {
    const level =
      typeof row.levelMin === "number" && typeof row.levelMax === "number"
        ? `${row.levelMin.toFixed(1)}–${row.levelMax.toFixed(1)}`
        : "";
    const when = formatArenaWhen(row.startsAt);
    const venue = String(row.venueNote || "").trim();
    return [level, when, venue].filter(Boolean).join(" · ");
  }

  const arenaBoardEmpty =
    arenaUpcoming.length + arenaOpenList.length + arenaLive.length + arenaEnded.length === 0 &&
    arenaMine.length === 0;

  const arenaBlock = (
    <div className="space-y-6" data-arena-panel="true">
      <section className="space-y-3" data-arena-host="true" aria-label={t("friends.arenaHostTitle")}>
        <div>
          <h2 className="text-sm font-semibold text-foreground">{t("friends.arenaHostTitle")}</h2>
          <p className="mt-1 text-xs leading-5 text-muted-foreground" data-arena-host-hint="true">
            {t("friends.arenaHostHint")}
          </p>
        </div>
        <div className="space-y-3 rounded-lg border border-border bg-card p-4">
          <div className="space-y-1">
            <label htmlFor="arena-starts-at" className="text-[11px] font-medium text-muted-foreground">
              {t("friends.arenaStartTime")}
            </label>
            <input
              id="arena-starts-at"
              type="datetime-local"
              data-arena-starts-at="true"
              value={arenaStartsAt}
              onChange={(e) => setArenaStartsAt(e.target.value)}
              className="h-9 w-full rounded-lg border border-input bg-background px-2.5 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50"
            />
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div className="space-y-1">
              <label htmlFor="arena-level-min" className="text-[11px] font-medium text-muted-foreground">
                {t("friends.arenaLevelMin")}
              </label>
              <select
                id="arena-level-min"
                data-arena-level-min="true"
                value={String(arenaLevelMin)}
                onChange={(e) => setArenaLevelMin(Number(e.target.value))}
                className="h-9 w-full rounded-lg border border-input bg-background px-2.5 text-sm"
              >
                {LEVEL_OPTIONS.map((lv) => (
                  <option key={`min-${lv}`} value={lv}>
                    {lv.toFixed(1)}
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-1">
              <label htmlFor="arena-level-max" className="text-[11px] font-medium text-muted-foreground">
                {t("friends.arenaLevelMax")}
              </label>
              <select
                id="arena-level-max"
                data-arena-level-max="true"
                value={String(arenaLevelMax)}
                onChange={(e) => setArenaLevelMax(Number(e.target.value))}
                className="h-9 w-full rounded-lg border border-input bg-background px-2.5 text-sm"
              >
                {LEVEL_OPTIONS.map((lv) => (
                  <option key={`max-${lv}`} value={lv}>
                    {lv.toFixed(1)}
                  </option>
                ))}
              </select>
            </div>
          </div>
          <div className="space-y-1">
            <label htmlFor="arena-venue-note" className="text-[11px] font-medium text-muted-foreground">
              {t("friends.arenaVenueNote")}
            </label>
            <input
              id="arena-venue-note"
              data-arena-venue-note="true"
              value={arenaVenueNote}
              onChange={(e) => setArenaVenueNote(e.target.value)}
              placeholder={t("friends.arenaVenueNotePh")}
              className="h-9 w-full rounded-lg border border-input bg-background px-2.5 text-sm"
            />
          </div>
          <button
            type="button"
            data-arena-publish="true"
            disabled={arenaBusy}
            onClick={() => void publishArena()}
            className="relative h-12 w-full overflow-hidden rounded-xl bg-primary text-base font-bold text-primary-foreground shadow-sm transition active:scale-[0.99] disabled:opacity-60"
          >
            {t("friends.arenaPublish")}
          </button>
          {arenaNote ? (
            <p className="text-xs text-muted-foreground" data-arena-note="true">
              {arenaNote}
            </p>
          ) : null}
        </div>

        {arenaMine.length > 0 ? (
          <div className="space-y-2" data-arena-my-list="true">
            {arenaMine.map((row) => {
              const open = Boolean(row.openArena);
              const opponent = row.toName || row.opponentName || "";
              return (
                <div
                  key={row.id}
                  className="flex items-center justify-between gap-2 rounded-lg border border-border bg-card px-3 py-2"
                  data-arena-my-row={row.id}
                  data-arena-my-open={open ? "true" : "false"}
                >
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium text-foreground">
                      {open
                        ? t("friends.arenaWaiting")
                        : opponent
                          ? t("friends.arenaVs", { name: opponent })
                          : t("friends.arenaTitle")}
                    </p>
                    <p className="truncate text-xs text-muted-foreground">{arenaRowMeta(row)}</p>
                  </div>
                  {open ? (
                    <button
                      type="button"
                      data-arena-cancel={row.id}
                      disabled={arenaBusy}
                      onClick={() => void cancelArena(row.id)}
                      className="shrink-0 rounded-md border border-border px-2.5 py-1.5 text-xs font-medium"
                    >
                      {t("friends.arenaCancel")}
                    </button>
                  ) : null}
                </div>
              );
            })}
          </div>
        ) : null}
      </section>

      <section className="space-y-3" data-arena-board="true" aria-label={t("friends.arenaBoardTitle")}>
        <div>
          <h2 className="text-sm font-semibold text-foreground">{t("friends.arenaBoardTitle")}</h2>
          <p className="mt-1 text-xs leading-5 text-muted-foreground">{t("friends.arenaBoardHint")}</p>
        </div>

        {arenaBoardEmpty ? (
          <p className="text-xs text-muted-foreground" data-arena-open-empty="true">
            {t("friends.arenaOpenEmpty")}
          </p>
        ) : null}

        {[
          { key: "open", title: t("friends.arenaSectionOpen"), rows: arenaOpenList, accept: true },
          { key: "upcoming", title: t("friends.arenaSectionUpcoming"), rows: arenaUpcoming, accept: true },
          { key: "live", title: t("friends.arenaSectionLive"), rows: arenaLive, accept: false },
          { key: "ended", title: t("friends.arenaSectionEnded"), rows: arenaEnded, accept: false },
        ].map((sec) =>
          sec.rows.length === 0 ? null : (
            <div key={sec.key} className="space-y-2" data-arena-section={sec.key}>
              <h3 className="text-xs font-semibold text-foreground">{sec.title}</h3>
              {sec.rows.map((row) => {
                const canAccept = sec.accept && Boolean(row.openArena) && row.iAmFrom !== true;
                const opponent = row.toName || row.opponentName || "";
                const linked = row.linkedScore;
                const scoreSets = linked && Array.isArray(linked.sets) ? linked.sets : [];
                const scoreText = scoreSets.length
                  ? scoreSets.map((pair) => `${pair[0]}-${pair[1]}`).join(" / ")
                  : "";
                return (
                  <div
                    key={row.id}
                    className="flex items-center justify-between gap-2 rounded-lg border border-border bg-card px-3 py-2"
                    data-arena-board-row={row.id}
                    data-arena-board-phase={sec.key}
                  >
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold text-foreground">
                        {row.fromName}
                        {opponent ? ` · ${opponent}` : ""}
                      </p>
                      <p className="truncate text-xs text-muted-foreground">{arenaRowMeta(row)}</p>
                      {sec.key === "ended" && scoreText ? (
                        <p className="mt-0.5 text-xs tabular-nums text-foreground" data-arena-result={row.id}>
                          {scoreText}
                        </p>
                      ) : null}
                      {sec.key === "live" && !scoreText ? (
                        <p className="mt-0.5 text-xs text-muted-foreground">{t("friends.arenaResultPending")}</p>
                      ) : null}
                    </div>
                    {canAccept ? (
                      <button
                        type="button"
                        data-arena-accept={row.id}
                        disabled={arenaBusy}
                        onClick={() => void acceptArena(row.id)}
                        className="shrink-0 rounded-md bg-primary px-2.5 py-1.5 text-xs font-semibold text-primary-foreground disabled:opacity-60"
                      >
                        {t("friends.arenaAccept")}
                      </button>
                    ) : null}
                  </div>
                );
              })}
            </div>
          ),
        )}
      </section>
    </div>
  );
  // ZQ-201-arena-helpers

  const matchmakingBlock = (
      <section className="space-y-3" data-matchmaking="true" aria-label={t("friends.matchTitle")}>
        <div>
          <h2 className="text-sm font-semibold text-foreground">{t("friends.matchTitle")}</h2>
          <p className="mt-1 text-xs leading-5 text-muted-foreground" data-match-flow-hint="true">
            {t("friends.matchFlowHint")}
          </p>
        </div>

        <div className="space-y-3 rounded-lg border border-border bg-card p-4">
          <div className="space-y-1">
            <div className="flex items-center gap-1">
              <label
                htmlFor="match-self-level"
                className="text-[11px] font-medium text-muted-foreground"
              >
                {t("friends.matchSelfLevel")}
              </label>
              <RatingHelpTip
                kind="level"
                title={t("friends.levelHelpTitle")}
                body={t("friends.levelHelpBody")}
                ariaLabel={t("friends.levelHelpAria")}
              />
            </div>
            <select
              id="match-self-level"
              data-match-self-level="true"
              value={String(selfLevel)}
              onChange={(e) => onPickLevel(Number(e.target.value))}
              className="h-9 w-full rounded-lg border border-input bg-background px-2.5 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50"
              aria-label={t("friends.matchSelfLevel")}
            >
              {LEVEL_OPTIONS.map((lv) => (
                <option key={lv} value={lv}>
                  {lv.toFixed(1)}
                </option>
              ))}
            </select>
          </div>

          <div className="flex items-center justify-between gap-3 rounded-lg bg-muted/60 px-3 py-2" data-match-self-stats="true">
            <div className="min-w-0">
              <p
                className="truncate text-sm font-semibold text-foreground"
                data-match-self-name-display="true"
                title={t("friends.matchSelfNameReadonlyHint")}
              >
                {selfName.trim() || session.displayName || t("friends.matchYou")}
              </p>
              <p className="mt-0.5 text-[11px] text-muted-foreground">
                {t("friends.matchSelfMeta", { city: cityName, level: selfLevel.toFixed(1), utr: selfUtr.toFixed(1) })}
              </p>
            </div>
            <div className="flex shrink-0 flex-col items-end gap-0.5">
              <span className="inline-flex items-center gap-1 text-[10px] font-medium uppercase tracking-wide text-muted-foreground">
                {t("friends.utrLabel")}
                <RatingHelpTip
                  kind="utr"
                  title={t("friends.utrHelpTitle")}
                  body={t("friends.utrHelpBody")}
                  ariaLabel={t("friends.utrHelpAria")}
                />
              </span>
              <p className="text-lg font-bold tabular-nums text-primary" data-match-self-utr={selfUtr}>
                {selfUtr.toFixed(1)}
              </p>
            </div>
          </div>

          {matchPhase === "idle" || matchPhase === "empty" ? (
            <div className="space-y-2">
              {matchPhase === "empty" ? (
                <p className="text-xs text-muted-foreground" data-match-empty="true">
                  {t("friends.matchEmpty", { city: cityName })}
                </p>
              ) : null}
              <button
                type="button"
                data-match-start="true"
                onClick={startMatchmaking}
                className="relative h-12 w-full overflow-hidden rounded-xl bg-primary text-base font-bold text-primary-foreground shadow-sm transition active:scale-[0.99]"
              >
                {t("friends.matchStart")}
              </button>
            </div>
          ) : null}

          {matchPhase === "searching" ? (
            <div className="space-y-3 py-2 text-center" data-match-searching="true">
              <div className="relative mx-auto flex size-16 items-center justify-center">
                <span className="absolute size-14 animate-ping rounded-full bg-primary/20" aria-hidden />
                <span className="relative size-10 rounded-full bg-primary/90 shadow-inner" aria-hidden />
              </div>
              <p className="text-sm font-semibold text-foreground">{t("friends.matchSearching")}</p>
              <p className="text-xs text-muted-foreground" data-match-hint={matchHintIdx}>
                {matchHints[matchHintIdx]}
              </p>
              <button
                type="button"
                data-match-cancel="true"
                onClick={cancelMatchmaking}
                className="h-9 w-full rounded-lg border border-border bg-background px-3 text-sm font-medium text-muted-foreground"
              >
                {t("friends.matchCancel")}
              </button>
            </div>
          ) : null}

          {matchPhase === "found" && matched ? (
            <div className="space-y-3" data-match-found="true" data-match-buddy={matched.id}>
              <p className="text-center text-sm font-semibold text-primary">{t("friends.matchFound")}</p>
              <div className="flex items-start gap-3 rounded-lg border border-primary/25 bg-primary/5 px-3 py-3">
                <Avatar className="size-12">
                  <AvatarFallback className="bg-primary text-base font-bold text-primary-foreground">
                    {matched.name.slice(0, 1)}
                  </AvatarFallback>
                </Avatar>
                <div className="min-w-0 flex-1">
                  <div className="flex items-baseline justify-between gap-2">
                    <p className="truncate text-base font-bold text-foreground" data-match-buddy-name="true">
                      {matched.name}
                    </p>
                    <p className="shrink-0 text-base font-bold tabular-nums text-foreground" data-match-buddy-utr={matched.rating}>
                      {matched.rating.toFixed(1)}
                    </p>
                  </div>
                  <p className="mt-1 text-xs text-muted-foreground" data-match-buddy-meta="true">
                    {t("friends.matchBuddyMeta", {
                      city: matchedCityName,
                      level: matched.ntrp.toFixed(1),
                      rank: matched.rank,
                    })}
                  </p>
                  <p className="mt-1 text-[11px] leading-5 text-primary" data-match-reason={matched.reasonKey}>
                    {t(`friends.matchReason.${matched.reasonKey}`, {
                      utrDelta: matched.utrDelta.toFixed(1),
                      city: matchedCityName,
                    })}
                  </p>
                </div>
              </div>

              <div
                className="space-y-2 rounded-lg border border-border bg-card px-3 py-3"
                data-match-intro="true"
                data-match-intro-id={activeIntro?.id || ""}
                data-match-success={
                  activeIntro?.status === "pending" || activeIntro?.matchSuccess ? "true" : undefined
                }
              >
                <p className="text-[11px] font-medium text-muted-foreground">{t("friends.matchIntroTitle")}</p>
                {activeIntro?.status === "awaiting_accept" ? (
                  <p className="text-sm leading-6 text-foreground" data-match-awaiting="true">
                    {t("friends.matchAwaitingAccept", { name: matched.name })}
                  </p>
                ) : (
                  <>
                    <p
                      className="text-sm font-semibold leading-6 text-primary"
                      data-match-success-title="true"
                    >
                      {t("friends.matchSuccessTitle")}
                    </p>
                    <p className="text-sm leading-6 text-foreground" data-match-success-body="true">
                      {t("friends.matchSuccessBody")}
                    </p>
                    <p className="text-sm leading-6 text-foreground" data-match-intro-body="true">
                      {activeIntro?.body || t("friends.matchIntroBody")}
                    </p>
                    {activeIntro?.opponentWechat ? (
                      <>
                        <p className="text-[11px] text-muted-foreground" data-match-success-wechat="true">
                          {t("friends.matchSuccessWechatHint")}
                        </p>
                        <p
                          className="mt-1 text-[11px] text-muted-foreground"
                          data-match-opponent-wechat="true"
                          data-match-opponent-name={matched.name}
                        >
                          {t("friends.matchOpponentWechat", {
                            name: matched.name,
                            wechat: String(activeIntro.opponentWechat),
                          })}
                        </p>
                      </>
                    ) : (
                      <p
                        className="text-[11px] text-muted-foreground"
                        data-match-success-wechat-missing="true"
                      >
                        {t("friends.matchSuccessWechatMissing")}
                      </p>
                    )}
                  </>
                )}
                {(activeIntro?.status === "pending" || activeIntro?.matchSuccess) && activeIntro?.id ? (
                  <button
                    type="button"
                    data-match-chat-open={activeIntro.id}
                    data-match-chat-unread={activeIntro.messageUnread ? "true" : undefined}
                    onClick={() => void openMatchChat(activeIntro)}
                    className="relative h-10 w-full rounded-lg border border-border bg-background px-3 text-sm font-semibold text-foreground"
                  >
                    {t("friends.matchChatOpen")}
                    {activeIntro.messageUnread ? (
                      <span
                        aria-label={t("friends.matchChatUnread")}
                        data-match-chat-unread-dot="true"
                        className="absolute top-1.5 right-1.5 h-2.5 w-2.5 rounded-full bg-red-500"
                      />
                    ) : null}
                  </button>
                ) : null}
                {(activeIntro?.status === "pending" || activeIntro?.matchSuccess) &&
                !(
                  (activeIntro?.linkedScore && mapApiScore(activeIntro.linkedScore)) ||
                  findScoreForOpponent(matched.name, history)
                ) ? (
                  <button
                    type="button"
                    data-match-enter-score="true"
                    onClick={() => goEnterScoreFromMatch(matched.name)}
                    className="h-10 w-full rounded-lg bg-primary px-3 text-sm font-semibold text-primary-foreground"
                  >
                    {t("friends.matchEnterScore")}
                  </button>
                ) : null}
                {(activeIntro?.canCancel !== false) ? (
                  <button
                    type="button"
                    data-match-intro-cancel="true"
                    disabled={introBusy}
                    onClick={() => {
                      if (activeIntro?.id) void onIntroAction(activeIntro.id, "cancel");
                      else {
                        setActiveIntro(null);
                        setMatched(null);
                        setMatchPhase("postCancel");
                      }
                    }}
                    className="h-10 w-full rounded-lg border border-border bg-background px-3 text-sm font-semibold text-foreground"
                  >
                    {t("friends.matchIntroCancel")}
                  </button>
                ) : null}
              </div>
              {/* 录入对阵 / 去录入比分：仅对方应战后显示（上方 data-match-enter-score） */}
            </div>
          ) : null}

          {matchPhase === "postCancel" ? (
            <div className="space-y-3" data-match-post-cancel="true">
              <p className="text-xs leading-5 text-muted-foreground">{t("friends.matchIntroCancelled")}</p>
              <button
                type="button"
                data-match-rematch="true"
                onClick={startMatchmaking}
                className="h-12 w-full rounded-xl bg-primary text-base font-bold text-primary-foreground"
              >
                {t("friends.matchRematch")}
              </button>
              <button
                type="button"
                data-match-search-challenge="true"
                onClick={openSearchChallenge}
                className="h-10 w-full rounded-lg border border-border bg-background px-3 text-sm font-semibold text-foreground"
              >
                {t("friends.matchSearchChallenge")}
              </button>
            </div>
          ) : null}

          {matchPhase === "searchChallenge" ? (
            <div className="space-y-3" data-match-search-challenge-panel="true">
              <label className="block space-y-1">
                <span className="text-[11px] font-medium text-muted-foreground">{t("friends.matchSearchChallenge")}</span>
                <input
                  data-match-search-input="true"
                  value={challengeQuery}
                  onChange={(e) => setChallengeQuery(e.target.value)}
                  placeholder={t("friends.matchSearchPh")}
                  className="h-10 w-full rounded-lg border border-input bg-background px-3 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50"
                />
              </label>
              {challengeResults.length === 0 ? (
                <p className="text-xs text-muted-foreground" data-match-search-empty="true">
                  {t("friends.matchSearchEmpty")}
                </p>
              ) : (
                <div className="overflow-hidden rounded-lg border border-border">
                  {challengeResults.map((row, index) => (
                    <div
                      key={row.id}
                      data-match-search-row={row.id}
                      className={`flex items-center justify-between gap-3 px-3 py-2.5 ${
                        index === challengeResults.length - 1 ? "" : "border-b border-border"
                      }`}
                    >
                      <div className="min-w-0">
                        <p className="truncate text-sm font-semibold text-foreground">{row.name}</p>
                        <p className="text-[11px] text-muted-foreground">
                          {(getCity(row.cityId) ? cityLabel(getCity(row.cityId) as City, locale) : row.cityId)} · {Number(row.ntrp).toFixed(1)}
                        </p>
                      </div>
                      <button
                        type="button"
                        data-match-challenge={row.id}
                        disabled={introBusy}
                        onClick={() => {
                          setMatched({
                            id: row.id,
                            name: row.name,
                            cityId: row.cityId,
                            ntrp: row.ntrp,
                            rating: utrSeedFromSelfLevel(row.ntrp),
                            rank: 0,
                            wins: 0,
                            losses: 0,
                            score: 0,
                            utrDelta: 0,
                            levelDelta: 0,
                            sameCity: row.cityId === cityId,
                            reasonKey: row.cityId === cityId ? "sameCityOk" : "nearbyOk",
                            projected: true,
                          });
                          void openIntroWithBuddy({ id: row.id, name: row.name }, "challenge", false);
                        }}
                        className="h-9 shrink-0 rounded-lg bg-primary px-3 text-sm font-semibold text-primary-foreground"
                      >
                        {t("friends.matchChallenge")}
                      </button>
                    </div>
                  ))}
                </div>
              )}
              <button
                type="button"
                data-match-rematch="true"
                onClick={startMatchmaking}
                className="h-10 w-full rounded-lg border border-border bg-background px-3 text-sm font-semibold text-foreground"
              >
                {t("friends.matchRematch")}
              </button>
            </div>
          ) : null}
        </div>
      </section>
      );

  return (
    <div
      className={pageClass}
      data-page={isLadderSurface ? "ladder" : "friends"}
      data-friends-city={cityId}
      data-friends-matchmaking={isMatchSurface ? "true" : undefined}
      data-friends-surface={surface}
      data-ladder-bottom-tab="true"
      data-friends-main-tab={friendsMainTab}
    >
      <div>
        <h1 className="text-base font-bold text-foreground">
          {isLadderSurface ? t("friends.ladderPageTitle") : t("friends.title")}
        </h1>
        {!cityReady ? (
          <p className="mt-1 text-xs text-muted-foreground" data-city-detecting="true">
            {t("friends.cityDetecting")}
          </p>
        ) : null}
      </div>

      <section className="space-y-2" data-city-scope="true" data-city-before-match="true">
        <div className="flex items-end justify-between gap-3">
          <label className="min-w-0 flex-1 space-y-1">
            <span className="text-[11px] font-medium text-muted-foreground">{t("friends.cityLabel")}</span>
            <select
              data-city-select="true"
              value={cityId}
              onChange={(e) => onPickCity(e.target.value)}
              className="h-9 w-full rounded-lg border border-input bg-background px-2.5 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50"
              aria-label={t("friends.cityLabel")}
            >
              {cityOptions.map((c: City) => (
                <option key={c.id} value={c.id}>
                  {cityLabel(c, locale)}
                </option>
              ))}
            </select>
          </label>
        </div>
      </section>

      {friendsMainTab === "match" ? (
      <div className="space-y-6" data-friends-main-panel="match" data-friends-match-panel="true" data-match-panel-order="matchmaking-records-invites-sent">

      <div
        className="flex gap-2 rounded-lg border border-border bg-card p-1"
        role="tablist"
        aria-label={t("friends.matchTitle")}
        data-match-submode-tabs="true"
      >
        <button
          type="button"
          role="tab"
          data-match-submode="match"
          aria-selected={matchSubMode === "match"}
          onClick={() => setMatchSubMode("match")}
          className={
            matchSubMode === "match"
              ? "flex-1 rounded-md bg-primary px-3 py-2 text-sm font-semibold text-primary-foreground"
              : "flex-1 rounded-md px-3 py-2 text-sm font-medium text-foreground hover:bg-muted"
          }
        >
          {t("friends.matchModeMatch")}
        </button>
        <button
          type="button"
          role="tab"
          data-match-submode="arena"
          aria-selected={matchSubMode === "arena"}
          onClick={() => setMatchSubMode("arena")}
          className={
            matchSubMode === "arena"
              ? "flex-1 rounded-md bg-primary px-3 py-2 text-sm font-semibold text-primary-foreground"
              : "flex-1 rounded-md px-3 py-2 text-sm font-medium text-foreground hover:bg-muted"
          }
        >
          {t("friends.matchModeArena")}
        </button>
      </div>
      {matchSubMode === "match" ? matchmakingBlock : arenaBlock}

      {matchSubMode === "match" ? (
      <div className="space-y-6" data-match-results-panel="true">

      <section
        className="space-y-4"
        data-match-records="true"
        data-match-records-inline-scores="true"
        data-score-mine-pending={minePending.length}
        aria-label={t("friends.matchSuccessListTitle")}
      >
        <div className="space-y-2" data-match-success-list="true" data-match-success-db-fidelity="true" data-match-ssr-seed={initialSuccessRecords != null ? "true" : "false"} data-match-success-count={successRecords.length}>
          <div>
            <h2 className="text-sm font-semibold text-foreground">{t("friends.matchSuccessListTitle")}</h2>
          </div>
          {successRecords.length === 0 ? (
            <p className="text-xs text-muted-foreground" data-match-success-empty="true">
              {t("friends.matchSuccessListEmpty")}
            </p>
          ) : (
            <div className="overflow-hidden rounded-lg border border-border bg-card">
              {successRecords.map((row, index) => {
                const opponent =
                  row.opponentName ||
                  (row.iAmFrom === false ? row.fromName : row.toName) ||
                  row.toName ||
                  row.fromName;
                const linkedFromIntro = row.linkedScore
                  ? mapApiScore(row.linkedScore)
                  : undefined;
                const fromHistoryById = linkedFromIntro
                  ? history.find((s) => s.id === linkedFromIntro.id)
                  : undefined;
                const linkedScore =
                  fromHistoryById || linkedFromIntro || findScoreForOpponent(opponent, history);
                const hasScore = Boolean(linkedScore);
                const acceptRaw = row.acceptedAt || row.updatedAt || row.createdAt || "";
                const scoreWhenRaw = linkedScore?.savedAt || acceptRaw;
                const whenLabel = scoreWhenRaw
                  ? new Date(scoreWhenRaw).toLocaleString(locale === "zh" ? "zh-CN" : "en", {
                      month: "numeric",
                      day: "numeric",
                      hour: "2-digit",
                      minute: "2-digit",
                    })
                  : "";
                const winnerName = linkedScore
                  ? linkedScore.winner === "A"
                    ? linkedScore.playerA
                    : linkedScore.playerB
                  : "";
                const status = linkedScore?.status || "confirmed";
                const statusLabel =
                  status === "pending"
                    ? t("friends.scoreStatusPending")
                    : status === "rejected"
                      ? t("friends.scoreStatusRejected")
                      : t("friends.scoreStatusConfirmed");
                return (
                  <div
                    key={row.id}
                    data-match-success-row={row.id}
                    data-match-success-opponent={opponent}
                    data-match-success-scored={hasScore ? "true" : "false"}
                    className={`space-y-2 px-4 py-3 ${
                      index === successRecords.length - 1 ? "" : "border-b border-border"
                    }`}
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0 flex-1">
                        <p
                          className="truncate text-sm font-semibold text-foreground"
                          data-match-success-opponent-name={opponent}
                          data-match-success-kind={row.kind || "match"}
                        >
                          {row.kind === "arena"
                            ? t("friends.matchSuccessRecordArena", { name: opponent })
                            : t("friends.matchSuccessRecord", { name: opponent })}
                        </p>
                        {row.opponentWechat ? (
                          <p
                            className="mt-0.5 text-[11px] text-muted-foreground"
                            data-match-success-opponent-wechat={row.id}
                          >
                            {t("friends.matchOpponentWechat", {
                              name: opponent,
                              wechat: String(row.opponentWechat),
                            })}
                          </p>
                        ) : (
                          <p
                            className="mt-0.5 text-[11px] text-muted-foreground"
                            data-match-success-wechat-missing={row.id}
                          >
                            {t("friends.matchSuccessWechatMissing")}
                          </p>
                        )}
                        {row.lastMessage?.body ? (
                          <p
                            className="mt-0.5 truncate text-[11px] text-muted-foreground"
                            data-match-success-last-message={row.id}
                          >
                            {row.lastMessage.mine ? `${t("friends.matchChatSend")}: ` : ""}
                            {row.lastMessage.body}
                          </p>
                        ) : null}
                        {hasScore && linkedScore ? (
                          <>
                            <p
                              className="mt-0.5 text-xs text-muted-foreground"
                              data-match-success-score={row.id}
                            >
                              {formatSets(linkedScore.sets)}
                            </p>
                            <p
                              className="mt-0.5 text-[11px] text-muted-foreground"
                              data-match-success-winner={row.id}
                            >
                              {t("friends.winnerLine", { name: winnerName })}
                              {status === "pending" ? ` · ${statusLabel}` : ""}
                            </p>
                            {whenLabel ? (
                              <p
                                className="mt-0.5 text-[11px] text-muted-foreground"
                                data-match-success-time={row.id}
                              >
                                {whenLabel}
                              </p>
                            ) : null}
                          </>
                        ) : (
                          <>
                            <p className="mt-0.5 text-[11px] text-primary">
                              {t("friends.matchSuccessRecordMeta")}
                            </p>
                            {whenLabel ? (
                              <p className="mt-0.5 text-[11px] text-muted-foreground">{whenLabel}</p>
                            ) : null}
                          </>
                        )}
                      </div>
                      <div className="flex shrink-0 flex-col items-stretch gap-2">
                        <button
                          type="button"
                          data-match-success-chat={row.id}
                          data-match-chat-unread={row.messageUnread ? "true" : undefined}
                          onClick={() => void openMatchChat(row)}
                          className="relative h-9 rounded-lg border border-border bg-background px-3 text-sm font-semibold text-foreground"
                        >
                          {t("friends.matchChatOpen")}
                          {row.messageUnread ? (
                            <span
                              aria-label={t("friends.matchChatUnread")}
                              data-match-chat-unread-dot="true"
                              className="absolute -top-1 -right-1 h-2.5 w-2.5 rounded-full bg-red-500"
                            />
                          ) : null}
                        </button>
                        {!hasScore ? (
                          <button
                            type="button"
                            data-match-success-enter-score={row.id}
                            onClick={() => goEnterScoreFromMatch(opponent)}
                            className="h-9 rounded-lg bg-primary px-3 text-sm font-semibold text-primary-foreground"
                          >
                            {t("friends.matchEnterScore")}
                          </button>
                        ) : null}
                      </div>
                    </div>

                    {hasScore && linkedScore ? (
                      <div
                        className="space-y-2 border-t border-border/60 pt-2"
                        data-match-highlight-block={linkedScore.id}
                      >
                        {linkedScore.description ? (
                          <p
                            className="text-xs leading-5 text-foreground"
                            data-match-highlight-desc={linkedScore.id}
                          >
                            {linkedScore.description}
                          </p>
                        ) : null}
                        {linkedScore.highlightUrl ? (
                          <div data-match-highlight-media={linkedScore.id}>
                            <MatchMedia
                              url={linkedScore.highlightUrl}
                              name={linkedScore.highlightName}
                            />
                          </div>
                        ) : null}
                        {status === "pending" &&
                        (linkedScore.description || linkedScore.highlightUrl) ? (
                          <p
                            className="text-[11px] text-muted-foreground"
                            data-match-highlight-pending-note={linkedScore.id}
                          >
                            {t("friends.highlightPendingNote")}
                          </p>
                        ) : null}

                        {status === "confirmed" || !linkedScore.status ? (
                          <div className="space-y-2" data-match-comments={linkedScore.id}>
                            <button
                              type="button"
                              onClick={() =>
                                setCommentsOpen((prev) => ({
                                  ...prev,
                                  [linkedScore.id]: !prev[linkedScore.id],
                                }))
                              }
                              className="text-[11px] font-medium text-muted-foreground"
                              data-match-comments-toggle={linkedScore.id}
                            >
                              {t("friends.commentsTitle", {
                                count: String(
                                  linkedScore.commentCount || linkedScore.comments?.length || 0,
                                ),
                              })}
                            </button>
                            {commentsOpen[linkedScore.id] ? (
                              <div
                                className="space-y-2"
                                data-match-comments-panel={linkedScore.id}
                              >
                                {(linkedScore.comments || []).length === 0 ? (
                                  <p className="text-[11px] text-muted-foreground">
                                    {t("friends.commentsEmpty")}
                                  </p>
                                ) : (
                                  <ul className="space-y-1.5">
                                    {(linkedScore.comments || []).map((c) => (
                                      <li
                                        key={c.id}
                                        className="rounded-md bg-muted/30 px-2 py-1.5"
                                        data-match-comment={c.id}
                                      >
                                        <div className="flex items-start justify-between gap-2">
                                          <p className="text-[11px] font-semibold text-foreground">
                                            {c.authorName}
                                          </p>
                                          {normName(c.authorName) ===
                                          normName(selfName || session.displayName || "") ? (
                                            <button
                                              type="button"
                                              disabled={commentBusyId === linkedScore.id}
                                              onClick={() =>
                                                void removeComment(linkedScore.id, c.id)
                                              }
                                              className="text-[10px] text-muted-foreground"
                                              data-match-comment-delete={c.id}
                                            >
                                              {t("friends.commentDelete")}
                                            </button>
                                          ) : null}
                                        </div>
                                        <p className="mt-0.5 text-xs leading-5 text-foreground">
                                          {c.body}
                                        </p>
                                      </li>
                                    ))}
                                  </ul>
                                )}
                                <div className="flex gap-2">
                                  <input
                                    type="text"
                                    value={commentDrafts[linkedScore.id] || ""}
                                    onChange={(e) =>
                                      setCommentDrafts((prev) => ({
                                        ...prev,
                                        [linkedScore.id]: e.target.value,
                                      }))
                                    }
                                    maxLength={1000}
                                    placeholder={t("friends.commentPlaceholder")}
                                    className="h-8 min-w-0 flex-1 rounded-md border border-border bg-background px-2 text-xs text-foreground"
                                    data-match-comment-input={linkedScore.id}
                                  />
                                  <button
                                    type="button"
                                    disabled={
                                      commentBusyId === linkedScore.id ||
                                      !String(commentDrafts[linkedScore.id] || "").trim()
                                    }
                                    onClick={() => void submitComment(linkedScore.id)}
                                    className="h-8 shrink-0 rounded-md bg-primary px-3 text-xs font-semibold text-primary-foreground disabled:opacity-50"
                                    data-match-comment-submit={linkedScore.id}
                                  >
                                    {t("friends.commentSubmit")}
                                  </button>
                                </div>
                              </div>
                            ) : null}
                          </div>
                        ) : null}
                      </div>
                    ) : null}
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {highlightNotice ? (
          <p className="text-[11px] text-muted-foreground" data-match-highlight-notice="true">
            {highlightNotice}
          </p>
        ) : null}

        {minePending.length > 0 ? (
          <div className="space-y-2" data-score-mine-pending-list="true">
            <h3 className="text-sm font-semibold text-foreground">{t("friends.scorePendingHint")}</h3>
            <div className="overflow-hidden rounded-lg border border-border bg-card">
              {minePending.map((row, index) => {
                const winnerName = row.winner === "A" ? row.playerA : row.playerB;
                return (
                  <div
                    key={row.id}
                    data-score-mine-pending-row={row.id}
                    className={cn(
                      "space-y-2 px-4 py-3",
                      index === minePending.length - 1 ? "" : "border-b border-border",
                    )}
                  >
                    <p className="truncate text-sm font-medium text-foreground">
                      {row.playerA} vs {row.playerB}
                    </p>
                    <p className="text-xs text-muted-foreground">{formatSets(row.sets)}</p>
                    <p className="text-[11px] text-muted-foreground">
                      {t("friends.winnerLine", { name: winnerName })} · {t("friends.scoreStatusPending")}
                    </p>
                    <p
                      className="text-[11px] text-muted-foreground"
                      data-score-mine-pending-privacy={row.id}
                    >
                      {row.submitterHideFromPublic
                        ? t("friends.scorePrivacyPendingHide")
                        : t("friends.scorePrivacyPendingShow")}
                    </p>
                    {row.description || row.highlightUrl ? (
                      <div className="space-y-2" data-score-mine-pending-highlight={row.id}>
                        {row.description ? (
                          <p className="text-xs leading-5 text-foreground">{row.description}</p>
                        ) : null}
                        {row.highlightUrl ? (
                          <MatchMedia url={row.highlightUrl} name={row.highlightName} />
                        ) : null}
                        <p className="text-[11px] text-muted-foreground">
                          {t("friends.highlightPendingNote")}
                        </p>
                      </div>
                    ) : null}
                  </div>
                );
              })}
            </div>
          </div>
        ) : null}

        {pendingForMe.length > 0 ? (
          <div className="space-y-2" data-score-pending-inbox="true">
            <h3 className="text-sm font-semibold text-foreground">{t("friends.scorePendingInbox")}</h3>
            <div className="overflow-hidden rounded-lg border border-amber-500/30 bg-amber-500/5">
              {pendingForMe.map((row, index) => {
                const winnerName = row.winner === "A" ? row.playerA : row.playerB;
                const confirmHide = confirmHideById[row.id] === true;
                return (
                  <div
                    key={row.id}
                    data-score-pending-row={row.id}
                    className={cn(
                      "space-y-2 px-4 py-3",
                      index === pendingForMe.length - 1 ? "" : "border-b border-border",
                    )}
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-medium text-foreground">
                          {row.playerA} vs {row.playerB}
                        </p>
                        <p className="mt-0.5 text-xs text-muted-foreground">{formatSets(row.sets)}</p>
                        <p className="mt-0.5 text-[11px] text-muted-foreground">
                          {t("friends.winnerLine", { name: winnerName })} · {t("friends.scoreStatusPending")}
                        </p>
                      </div>
                    </div>
                    {row.description || row.highlightUrl ? (
                      <div className="space-y-2" data-score-pending-highlight={row.id}>
                        {row.description ? (
                          <p className="text-xs leading-5 text-foreground">{row.description}</p>
                        ) : null}
                        {row.highlightUrl ? (
                          <MatchMedia url={row.highlightUrl} name={row.highlightName} />
                        ) : null}
                      </div>
                    ) : null}
                    <ScorePrivacyToggle
                      valueHide={confirmHide}
                      onChange={(hide) =>
                        setConfirmHideById((prev) => ({ ...prev, [row.id]: hide }))
                      }
                      label={t("friends.scorePrivacyConfirmLabel")}
                      hint={
                        row.submitterHideFromPublic
                          ? t("friends.scorePrivacySubmitterHid")
                          : t("friends.scorePrivacyHint")
                      }
                      testId={`confirm-${row.id}`}
                    />
                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        data-score-reject={row.id}
                        disabled={scoreBusy}
                        onClick={() => void onScoreAction(row.id, "reject")}
                        className="h-9 rounded-lg border border-border bg-background px-3 text-sm font-semibold text-muted-foreground"
                      >
                        {t("friends.scoreReject")}
                      </button>
                      <button
                        type="button"
                        data-score-confirm-btn={row.id}
                        disabled={scoreBusy}
                        onClick={() => void onScoreAction(row.id, "confirm")}
                        className="h-9 rounded-lg bg-primary px-3 text-sm font-semibold text-primary-foreground"
                      >
                        {t("friends.scoreConfirm")}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        ) : null}

        {scoreFormOpen ? (
          <section
            id="score-entry"
            className="space-y-3 scroll-mt-20"
            data-score-entry="true"
            data-score-confirm="true"
            data-score-form-open="true"
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="text-sm font-semibold text-foreground">{t("friends.scoreTitle")}</h2>
                <p className="mt-1 text-xs leading-5 text-muted-foreground">{t("friends.scoreLeadConfirm")}</p>
              </div>
              <button
                type="button"
                data-score-form-toggle="true"
                data-score-form-open="true"
                onClick={() => setScoreFormOpen(false)}
                className="shrink-0 text-[11px] font-medium text-muted-foreground underline-offset-2 hover:underline"
              >
                {t("friends.scoreFormHide")}
              </button>
            </div>
            <div className="space-y-3 rounded-lg border border-border bg-card p-4">
              <div className="grid grid-cols-2 gap-2">
                <label className="space-y-1">
                  <span className="text-[11px] font-medium text-muted-foreground">{t("friends.playerA")}</span>
                  <input
                    data-score-player="a"
                    value={playerA}
                    onChange={(e) => setPlayerA(e.target.value)}
                    placeholder={t("friends.playerAPh")}
                    className="h-9 w-full rounded-lg border border-input bg-background px-2.5 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-[11px] font-medium text-muted-foreground">{t("friends.playerB")}</span>
                  <input
                    data-score-player="b"
                    value={playerB}
                    onChange={(e) => setPlayerB(e.target.value)}
                    placeholder={t("friends.playerBPh")}
                    className="h-9 w-full rounded-lg border border-input bg-background px-2.5 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50"
                  />
                </label>
              </div>
              <div className="space-y-2" data-score-match-length="true">
                <p className="text-[11px] font-medium text-muted-foreground">
                  {t("friends.matchLengthLabel")}
                </p>
                <div className="grid grid-cols-3 gap-1.5" role="radiogroup" aria-label={t("friends.matchLengthLabel")}>
                  {MATCH_LENGTHS.map((opt) => {
                    const selected = matchLength === opt;
                    const label =
                      opt === "bo3"
                        ? t("friends.matchLengthBo3")
                        : opt === "bo5"
                          ? t("friends.matchLengthBo5")
                          : t("friends.matchLengthSingle");
                    return (
                      <button
                        key={opt}
                        type="button"
                        role="radio"
                        aria-checked={selected}
                        data-score-match-length-opt={opt}
                        onClick={() => applyMatchLength(opt)}
                        className={cn(
                          "h-9 rounded-lg border px-1.5 text-[12px] font-semibold transition-colors",
                          selected
                            ? "border-primary bg-primary text-primary-foreground"
                            : "border-border bg-background text-muted-foreground hover:text-foreground",
                        )}
                      >
                        {label}
                      </button>
                    );
                  })}
                </div>
              </div>
              {matchLength === "single" ? (
                <div className="space-y-2" data-score-short-format="true">
                  <p className="text-[11px] font-medium text-muted-foreground">
                    {t("friends.shortFormatLabel")}
                  </p>
                  <div className="grid grid-cols-3 gap-1.5" role="radiogroup" aria-label={t("friends.shortFormatLabel")}>
                    {SHORT_FORMATS.map((opt) => {
                      const selected = shortFormat === opt;
                      const label =
                        opt === "race7"
                          ? t("friends.shortFormatRace7")
                          : opt === "race10"
                            ? t("friends.shortFormatRace10")
                            : t("friends.shortFormatFree");
                      return (
                        <button
                          key={opt}
                          type="button"
                          role="radio"
                          aria-checked={selected}
                          data-score-short-format-opt={opt}
                          onClick={() => applyShortFormat(opt)}
                          className={cn(
                            "h-9 rounded-lg border px-1.5 text-[12px] font-semibold transition-colors",
                            selected
                              ? "border-primary bg-primary text-primary-foreground"
                              : "border-border bg-background text-muted-foreground hover:text-foreground",
                          )}
                        >
                          {label}
                        </button>
                      );
                    })}
                  </div>
                  <p className="text-[11px] leading-5 text-muted-foreground" data-score-short-format-hint="true">
                    {shortFormat === "race7"
                      ? t("friends.shortFormatHintRace7")
                      : shortFormat === "race10"
                        ? t("friends.shortFormatHintRace10")
                        : t("friends.shortFormatHintFree")}
                  </p>
                </div>
              ) : null}
              <div className="space-y-2">
                <p className="text-[11px] font-medium text-muted-foreground">
                  {matchLength === "single" ? t("friends.singleScore") : t("friends.setScores")}
                </p>
                {setLines.map((line, index) => {
                  const ph = setPlaceholders(matchLength, shortFormat);
                  const rowLabel =
                    matchLength === "single"
                      ? t("friends.singleScoreRow")
                      : t("friends.setN", { n: index + 1 });
                  return (
                    <div key={index} className="flex items-center gap-2" data-score-set={index + 1}>
                      <span className="w-14 shrink-0 text-[11px] text-muted-foreground">{rowLabel}</span>
                      <input
                        inputMode="numeric"
                        value={line.a}
                        onChange={(e) => updateSetLine(index, "a", e.target.value)}
                        aria-label={
                          matchLength === "single"
                            ? t("friends.singleGamesA")
                            : t("friends.setGamesA", { n: index + 1 })
                        }
                        className="h-9 w-full rounded-lg border border-input bg-background px-2.5 text-center text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50"
                        placeholder={ph.a}
                      />
                      <span className="text-sm text-muted-foreground">–</span>
                      <input
                        inputMode="numeric"
                        value={line.b}
                        onChange={(e) => updateSetLine(index, "b", e.target.value)}
                        aria-label={
                          matchLength === "single"
                            ? t("friends.singleGamesB")
                            : t("friends.setGamesB", { n: index + 1 })
                        }
                        className="h-9 w-full rounded-lg border border-input bg-background px-2.5 text-center text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50"
                        placeholder={ph.b}
                      />
                    </div>
                  );
                })}
              </div>
              <ScorePrivacyToggle
                valueHide={scoreHideFromPublic}
                onChange={setScoreHideFromPublic}
                label={t("friends.scorePrivacyLabel")}
                hint={t("friends.scorePrivacyHint")}
                testId="entry"
              />
              <div className="space-y-2" data-score-highlight-fields="true">
                <textarea
                  value={scoreDescDraft}
                  onChange={(e) => setScoreDescDraft(e.target.value)}
                  rows={2}
                  maxLength={2000}
                  placeholder={t("friends.highlightDescPlaceholder")}
                  className="w-full rounded-md border border-border bg-background px-2 py-1.5 text-xs text-foreground"
                  data-score-highlight-desc="true"
                />
                <p className="text-[11px] text-muted-foreground" data-score-highlight-hint="true">
                  {t("friends.highlightWithScoreHint")}
                </p>
                <input
                  ref={scoreHighlightFileRef}
                  type="file"
                  accept="video/mp4,video/webm,video/quicktime,.mp4,.webm,.mov"
                  onChange={(e) => setScoreHighlightFile(e.target.files?.[0] || null)}
                  className="sr-only"
                  data-score-highlight-file="true"
                  tabIndex={-1}
                  aria-hidden="true"
                />
                <button
                  type="button"
                  data-score-highlight-pick="true"
                  onClick={() => scoreHighlightFileRef.current?.click()}
                  className="flex h-10 w-full items-center justify-center rounded-lg bg-primary px-3 text-sm font-semibold text-primary-foreground"
                >
                  {t("friends.highlightFileLabel")}
                </button>
                {scoreHighlightFile ? (
                  <p className="truncate text-center text-xs font-medium text-foreground" data-score-highlight-chosen="true">
                    {scoreHighlightFile.name}
                  </p>
                ) : null}
              </div>
              {formError ? (
                <p className="text-xs text-destructive" data-score-error="true">
                  {formError}
                </p>
              ) : null}
              {scoreNotice ? (
                <p className="text-xs text-primary" data-score-notice="true">
                  {scoreNotice}
                </p>
              ) : null}
              <button
                type="button"
                data-score-save="true"
                disabled={scoreBusy}
                onClick={() => void onSaveScore()}
                className="h-9 w-full rounded-lg bg-primary px-3 text-sm font-semibold text-primary-foreground disabled:opacity-60"
              >
                {t("friends.saveScore")}
              </button>
            </div>
          </section>
        ) : null}
      </section>

      {introInbox.some((row) => row.kind !== "arena" && isOpenInvite(row)) ? (
        <section className="space-y-2" data-match-intro-inbox="true">
          <h2 className="text-sm font-semibold text-foreground">{t("friends.matchIntroInbox")}</h2>
          <div className="overflow-hidden rounded-lg border border-border bg-card">
            {introInbox.filter((row) => row.kind !== "arena" && isOpenInvite(row)).map((row, index, list) => (
              <div
                key={row.id}
                data-match-intro-inbox-row={row.id}
                className={`space-y-2 px-4 py-3 ${index === list.length - 1 ? "" : "border-b border-border"}`}
              >
                <p className="text-sm font-medium text-foreground">
                  {row.fromName} → {row.toName}
                </p>
                <p className="text-xs text-muted-foreground" data-match-intro-incoming="true">
                  {t("friends.matchInviteIncoming", { name: row.fromName })}
                </p>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    data-match-intro-decline={row.id}
                    disabled={introBusy}
                    onClick={() => void onIntroAction(row.id, "cancel")}
                    className="h-9 rounded-lg border border-border bg-background px-3 text-sm font-semibold text-muted-foreground"
                  >
                    {t("friends.matchChallengeDecline")}
                  </button>
                  <button
                    type="button"
                    data-match-intro-accept={row.id}
                    disabled={introBusy}
                    onClick={() => void onIntroAction(row.id, "accept")}
                    className="h-9 rounded-lg bg-primary px-3 text-sm font-semibold text-primary-foreground"
                  >
                    {t("friends.matchChallengeAccept")}
                  </button>
                </div>
              </div>
            ))}
          </div>
        </section>
      ) : null}

      <section className="space-y-2" data-match-sent-pending="true" aria-label={t("friends.matchSentPendingTitle")}>
        <h2 className="text-sm font-semibold text-foreground">{t("friends.matchSentPendingTitle")}</h2>
        {sentPending.filter((row) => row.kind !== "arena" && isSentPendingInvite(row)).length === 0 ? (
          <p className="text-xs text-muted-foreground" data-match-sent-pending-empty="true">
            {t("friends.matchSentPendingEmpty")}
          </p>
        ) : (
          <div className="overflow-hidden rounded-lg border border-border bg-card">
            {sentPending.filter((row) => row.kind !== "arena" && isSentPendingInvite(row)).map((row, index, list) => {
              const opponent =
                row.opponentName ||
                row.toName ||
                row.fromName ||
                "";
              return (
                <div
                  key={row.id}
                  data-match-sent-pending-row={row.id}
                  data-match-sent-pending-opponent={opponent}
                  className={`space-y-2 px-4 py-3 ${index === list.length - 1 ? "" : "border-b border-border"}`}
                >
                  <p className="text-sm font-medium text-foreground">{opponent}</p>
                  <p className="text-xs text-muted-foreground" data-match-sent-pending-waiting="true">
                    {t("friends.matchSentPendingWaiting", { name: opponent })}
                  </p>
                  {row.canCancel !== false ? (
                    <button
                      type="button"
                      data-match-sent-pending-cancel={row.id}
                      disabled={introBusy}
                      onClick={() => void onIntroAction(row.id, "cancel")}
                      className="h-9 w-full rounded-lg border border-border bg-background px-3 text-sm font-semibold text-muted-foreground disabled:opacity-60"
                    >
                      {t("friends.matchIntroCancel")}
                    </button>
                  ) : null}
                </div>
              );
            })}
          </div>
        )}
      </section>
      </div>
      ) : null}
      </div>
      ) : (
      <div className="space-y-6" data-friends-main-panel="ladder" data-friends-ladder-panel="true" data-ladder-panel-order="ladder-results">
      <section className="space-y-3" data-ladder={format} data-ladder-city={cityId} data-ladder-from-api={ladderFromApi ? "true" : "false"} data-ladder-count={ladder.length} data-ladder-ssr-seed={initialLadderRows != null ? "true" : "false"} data-ladder-auth-error={ladderAuthError ? "true" : undefined}>
        <div>
          <div className="flex items-center gap-1.5">
            <h2 className="text-sm font-semibold text-foreground">{t("friends.rankTitle")}</h2>
            <span className="inline-flex items-center gap-1 text-[10px] font-medium uppercase tracking-wide text-muted-foreground">
              {t("friends.utrLabel")}
              <RatingHelpTip
                kind="utr"
                title={t("friends.utrHelpTitle")}
                body={t("friends.utrHelpBody")}
                ariaLabel={t("friends.utrHelpAria")}
              />
            </span>
          </div>
        </div>
        <div className="flex gap-2" data-ladder-toggle="true" role="tablist" aria-label={t("friends.rankTitle")}>
          {FORMATS.map((item) => (
            <button
              key={item}
              type="button"
              role="tab"
              aria-selected={format === item}
              data-ladder-format={item}
              data-ladder-selected={format === item ? "true" : undefined}
              onClick={() => setFormat(item)}
              className={cn(
                "flex-1 rounded-lg px-3 py-2 text-sm font-semibold",
                format === item ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground",
              )}
            >
              {t(FORMAT_LABEL_KEY[item] || `friends.${item}`)}
            </button>
          ))}
        </div>
        {ladder.length === 0 ? (
          ladderAuthError || ladderFetchError ? (
            <div
              className="rounded-lg border border-dashed border-border bg-card px-4 py-8 text-center"
              data-ladder-load-error={ladderAuthError ? "auth" : "fetch"}
            >
              <p className="text-sm font-semibold text-foreground">
                {ladderAuthError ? t("friends.ladderAuthErrorTitle") : t("friends.ladderFetchErrorTitle")}
              </p>
              <p className="mt-1 text-xs leading-5 text-muted-foreground">
                {ladderAuthError ? t("friends.ladderAuthErrorBody") : t("friends.ladderFetchErrorBody")}
              </p>
              <button
                type="button"
                className="mt-4 h-9 rounded-lg bg-primary px-4 text-sm font-semibold text-primary-foreground"
                data-ladder-retry="true"
                onClick={() => {
                  if (ladderAuthError) {
                    window.location.href = "/tennis/login?next=/ladder";
                    return;
                  }
                  void refreshLadder();
                  void refreshCityMatches();
                }}
              >
                {ladderAuthError ? t("friends.ladderAuthErrorCta") : t("friends.ladderFetchErrorCta")}
              </button>
            </div>
          ) : (
            <EmptyState title={t("friends.emptyRank")} description={t("friends.emptyRankCity", { city: cityName })} />
          )
        ) : (
          <div className="overflow-hidden rounded-lg border border-border bg-card">
            {ladder.map((row, index) => (
              <LadderRowView
                key={row.id}
                row={row}
                last={index === ladder.length - 1}
                selfRow={isSelfLadderRow(row)}
                busy={introBusy}
                onOpen={() => void openLadderPlayerDetail(row)}
                onChallenge={() => challengeLadderRow(row)}
              />
            ))}
          </div>
        )}

        <Dialog
          open={Boolean(ladderDetail)}
          onOpenChange={(open) => {
            if (!open) setLadderDetail(null);
          }}
        >
          <DialogContent
            className="max-h-[min(80vh,36rem)] overflow-y-auto sm:max-w-md"
            data-ladder-player-modal={ladderDetail?.id || ""}
            data-ladder-player-detail={ladderDetail?.id || ""}
            showCloseButton
          >
            {ladderDetail ? (
              <>
                <DialogHeader>
                  <DialogTitle className="truncate pr-8">
                    {t("friends.playerDetailTitle", { name: ladderDetail.name })}
                  </DialogTitle>
                  <DialogDescription className="text-[11px] text-muted-foreground">
                    <span
                      data-ladder-detail-rating={ladderDetail.rating}
                      data-ladder-detail-untested={!ladderDetail.played ? "true" : "false"}
                    >
                      #{ladderDetail.rank} · {ladderDetail.rating.toFixed(1)}
                    </span>
                    {!ladderDetail.played ? (
                      <span
                        className="mt-1 block text-[10px] font-normal leading-snug text-muted-foreground"
                        data-ladder-detail-untested-hint="true"
                      >
                        {t("friends.seedOnly")}
                      </span>
                    ) : null}
                  </DialogDescription>
                </DialogHeader>
                {!ladderDetailHistoryHidden ? (
                <div className="space-y-3" data-ladder-player-recent="true">
                  <h4 className="text-xs font-semibold text-foreground">{t("friends.playerRecentTitle")}</h4>
                  {ladderDetailBusy ? (
                    <p className="text-xs text-muted-foreground">…</p>
                  ) : ladderDetailMatches.length === 0 ? (
                    <p className="text-xs text-muted-foreground" data-ladder-player-recent-empty="true">
                      {t("friends.playerRecentEmpty")}
                    </p>
                  ) : (
                    <div className="overflow-hidden rounded-lg border border-border">
                      {ladderDetailMatches.map((m, index) => (
                        <div
                          key={m.id}
                          data-ladder-player-recent-row={m.id}
                          className={cn(
                            "space-y-2 px-3 py-2.5",
                            index === ladderDetailMatches.length - 1 ? "" : "border-b border-border",
                          )}
                        >
                          <div className="flex items-start justify-between gap-3">
                            <div className="min-w-0">
                              <p className="truncate text-sm font-medium text-foreground">
                                {t(
                                  m.result === "win"
                                    ? "friends.playerRecentWin"
                                    : "friends.playerRecentLoss",
                                  { name: m.opponentName || "—" },
                                )}
                              </p>
                              <p className="mt-0.5 text-[11px] text-muted-foreground">
                                {m.sets?.length ? formatSets(m.sets) : ""}
                                {m.sets?.length ? " · " : ""}
                                {m.date}
                              </p>
                            </div>
                            <div className="shrink-0 text-right">
                              {typeof m.ratingDelta === "number" && m.ratingDelta !== 0 ? (
                                <p
                                  className={cn(
                                    "text-xs font-semibold tabular-nums",
                                    m.ratingDelta > 0 ? "text-emerald-600" : "text-rose-600",
                                  )}
                                  data-ladder-player-recent-delta={m.ratingDelta}
                                >
                                  {m.ratingDelta > 0
                                    ? t("friends.deltaRatingUp", { n: m.ratingDelta.toFixed(1) })
                                    : t("friends.deltaRatingDown", { n: m.ratingDelta.toFixed(1) })}
                                </p>
                              ) : typeof m.ratingDelta === "number" ? (
                                <p
                                  className="text-xs font-semibold tabular-nums text-muted-foreground"
                                  data-ladder-player-recent-delta={m.ratingDelta}
                                >
                                  0.0
                                </p>
                              ) : null}
                              {m.softExcluded ? (
                                <p
                                  className="mt-0.5 max-w-[9.5rem] text-[10px] leading-4 text-muted-foreground"
                                  data-ladder-player-soft-exclude="true"
                                >
                                  {t("journey.softExcludeHint")}
                                </p>
                              ) : null}
                              {!m.softExcluded && m.excluded ? (
                                <p
                                  className="mt-0.5 max-w-[9.5rem] text-[10px] leading-4 text-muted-foreground"
                                  data-ladder-player-excluded="true"
                                >
                                  {t("journey.excludedHint")}
                                </p>
                              ) : null}
                              {!m.softExcluded &&
                              !m.excluded &&
                              m.result === "win" &&
                              typeof m.ratingDelta === "number" &&
                              m.ratingDelta === 0 ? (
                                <p
                                  className="mt-0.5 max-w-[9.5rem] text-[10px] leading-4 text-muted-foreground"
                                  data-ladder-player-barely="true"
                                >
                                  {t("journey.barelyCountHint")}
                                </p>
                              ) : null}
                            </div>
                          </div>
                          {m.description || m.highlightUrl ? (
                            <div className="space-y-1.5" data-ladder-player-highlight={m.id}>
                              {m.description ? (
                                <p className="text-xs leading-5 text-foreground">{m.description}</p>
                              ) : null}
                              {m.highlightUrl ? (
                                <MatchMedia url={m.highlightUrl} name={m.highlightName} />
                              ) : null}
                            </div>
                          ) : null}
                          <div className="space-y-2" data-ladder-player-comments={m.id}>
                            <button
                              type="button"
                              onClick={() =>
                                setCommentsOpen((prev) => ({
                                  ...prev,
                                  [m.id]: !prev[m.id],
                                }))
                              }
                              className="text-[11px] font-medium text-muted-foreground"
                              data-ladder-player-comments-toggle={m.id}
                            >
                              {t("friends.commentsTitle", {
                                count: String(m.commentCount || m.comments?.length || 0),
                              })}
                            </button>
                            {commentsOpen[m.id] ? (
                              <div className="space-y-2" data-ladder-player-comments-panel={m.id}>
                                {(m.comments || []).length === 0 ? (
                                  <p className="text-[11px] text-muted-foreground">
                                    {t("friends.commentsEmpty")}
                                  </p>
                                ) : (
                                  <ul className="space-y-1.5">
                                    {(m.comments || []).map((c) => (
                                      <li
                                        key={c.id}
                                        className="rounded-md bg-muted/30 px-2 py-1.5"
                                        data-ladder-player-comment={c.id}
                                      >
                                        <div className="flex items-start justify-between gap-2">
                                          <p className="text-[11px] font-semibold text-foreground">
                                            {c.authorName}
                                          </p>
                                          {normName(c.authorName) ===
                                          normName(selfName || session.displayName || "") ? (
                                            <button
                                              type="button"
                                              disabled={commentBusyId === m.id}
                                              onClick={() => void removeComment(m.id, c.id)}
                                              className="text-[10px] text-muted-foreground"
                                              data-ladder-player-comment-delete={c.id}
                                            >
                                              {t("friends.commentDelete")}
                                            </button>
                                          ) : null}
                                        </div>
                                        <p className="mt-0.5 text-xs leading-5 text-foreground">
                                          {c.body}
                                        </p>
                                      </li>
                                    ))}
                                  </ul>
                                )}
                                <div className="flex gap-2">
                                  <input
                                    type="text"
                                    value={commentDrafts[m.id] || ""}
                                    onChange={(e) =>
                                      setCommentDrafts((prev) => ({
                                        ...prev,
                                        [m.id]: e.target.value,
                                      }))
                                    }
                                    maxLength={1000}
                                    placeholder={t("friends.commentPlaceholder")}
                                    className="h-8 min-w-0 flex-1 rounded-md border border-border bg-background px-2 text-xs text-foreground"
                                    data-ladder-player-comment-input={m.id}
                                  />
                                  <button
                                    type="button"
                                    disabled={
                                      commentBusyId === m.id ||
                                      !String(commentDrafts[m.id] || "").trim()
                                    }
                                    onClick={() => void submitComment(m.id)}
                                    className="h-8 shrink-0 rounded-md bg-primary px-3 text-xs font-semibold text-primary-foreground disabled:opacity-50"
                                    data-ladder-player-comment-submit={m.id}
                                  >
                                    {t("friends.commentSubmit")}
                                  </button>
                                </div>
                              </div>
                            ) : null}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
                ) : null}
                <button
                  type="button"
                  data-ladder-player-detail-close="true"
                  onClick={() => setLadderDetail(null)}
                  className="mt-3 w-full rounded-lg border border-border bg-background px-3 py-2 text-sm font-semibold text-muted-foreground"
                >
                  {t("friends.playerDetailClose")}
                </button>
              </>
            ) : null}
          </DialogContent>
        </Dialog>
      </section>

      <section className="space-y-3" data-ladder-city-results="true" data-ladder-city-results-city={cityId}>
        <h2 className="text-sm font-semibold text-foreground">{t("friends.cityResultsTitle")}</h2>
        {cityMatches.length === 0 ? (
          <p className="text-xs text-muted-foreground" data-ladder-city-results-empty="true">
            {t("friends.cityResultsEmpty")}
          </p>
        ) : (
          <div className="overflow-hidden rounded-lg border border-border bg-card" data-ladder-city-results-list="true">
            {cityMatches.map((m, index) => {
              const when = formatMatchTime(m.savedAt);
              const scoreLine = m.sets?.length ? formatSets(m.sets) : "";
              const winnerName = m.winner === "A" ? m.playerA : m.playerB;
              return (
                <button
                  key={m.id}
                  type="button"
                  data-ladder-city-result-row={m.id}
                  onClick={() => {
                    setCityMatchDetail(m);
                    setCommentsOpen((prev) => ({ ...prev, [m.id]: true }));
                  }}
                  className={cn(
                    "flex w-full items-start justify-between gap-3 px-3 py-2.5 text-left transition hover:bg-muted/40",
                    index === cityMatches.length - 1 ? "" : "border-b border-border",
                  )}
                >
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium text-foreground">
                      {t("friends.cityResultsVs", { a: m.playerA, b: m.playerB })}
                    </p>
                    <p className="mt-0.5 text-[11px] text-muted-foreground">
                      {scoreLine}
                      {scoreLine && when ? " · " : ""}
                      {when}
                      {winnerName ? ` · ${t("friends.cityResultsWinner", { name: winnerName })}` : ""}
                    </p>
                  </div>
                  <span className="shrink-0 text-[11px] font-medium text-primary">
                    {t("friends.cityResultsOpen")}
                  </span>
                </button>
              );
            })}
          </div>
        )}

        <Dialog
          open={Boolean(cityMatchDetail)}
          onOpenChange={(open) => {
            if (!open) setCityMatchDetail(null);
          }}
        >
          <DialogContent
            className="max-h-[min(80vh,36rem)] overflow-y-auto sm:max-w-md"
            data-ladder-city-result-modal={cityMatchDetail?.id || ""}
            showCloseButton
          >
            {cityMatchDetail ? (
              <>
                <DialogHeader>
                  <DialogTitle className="truncate pr-8">
                    {t("friends.cityResultsDetailTitle")}
                  </DialogTitle>
                  <DialogDescription className="text-[11px] text-muted-foreground">
                    {t("friends.cityResultsVs", {
                      a: cityMatchDetail.playerA,
                      b: cityMatchDetail.playerB,
                    })}
                    {cityMatchDetail.sets?.length ? ` · ${formatSets(cityMatchDetail.sets)}` : ""}
                    {cityMatchDetail.savedAt
                      ? ` · ${formatMatchTime(cityMatchDetail.savedAt)}`
                      : ""}
                  </DialogDescription>
                </DialogHeader>
                <div className="space-y-3" data-ladder-city-result-detail={cityMatchDetail.id}>
                  {cityMatchDetail.description || cityMatchDetail.highlightUrl ? (
                    <div className="space-y-1.5" data-ladder-city-result-highlight={cityMatchDetail.id}>
                      {cityMatchDetail.description ? (
                        <p className="text-xs leading-5 text-foreground">{cityMatchDetail.description}</p>
                      ) : null}
                      {cityMatchDetail.highlightUrl ? (
                        <MatchMedia
                          url={cityMatchDetail.highlightUrl}
                          name={cityMatchDetail.highlightName}
                        />
                      ) : null}
                    </div>
                  ) : null}
                  <div className="space-y-2" data-ladder-city-result-comments={cityMatchDetail.id}>
                    <button
                      type="button"
                      onClick={() =>
                        setCommentsOpen((prev) => ({
                          ...prev,
                          [cityMatchDetail.id]: !prev[cityMatchDetail.id],
                        }))
                      }
                      className="text-[11px] font-medium text-muted-foreground"
                      data-ladder-city-result-comments-toggle={cityMatchDetail.id}
                    >
                      {t("friends.commentsTitle", {
                        count: String(
                          cityMatchDetail.commentCount || cityMatchDetail.comments?.length || 0,
                        ),
                      })}
                    </button>
                    {commentsOpen[cityMatchDetail.id] ? (
                      <div
                        className="space-y-2"
                        data-ladder-city-result-comments-panel={cityMatchDetail.id}
                      >
                        {(cityMatchDetail.comments || []).length === 0 ? (
                          <p className="text-[11px] text-muted-foreground">
                            {t("friends.commentsEmpty")}
                          </p>
                        ) : (
                          <ul className="space-y-1.5">
                            {(cityMatchDetail.comments || []).map((c) => (
                              <li
                                key={c.id}
                                className="rounded-md bg-muted/30 px-2 py-1.5"
                                data-ladder-city-result-comment={c.id}
                              >
                                <div className="flex items-start justify-between gap-2">
                                  <p className="text-[11px] font-semibold text-foreground">
                                    {c.authorName}
                                  </p>
                                  {normName(c.authorName) ===
                                  normName(selfName || session.displayName || "") ? (
                                    <button
                                      type="button"
                                      disabled={commentBusyId === cityMatchDetail.id}
                                      onClick={() => void removeComment(cityMatchDetail.id, c.id)}
                                      className="text-[10px] text-muted-foreground"
                                      data-ladder-city-result-comment-delete={c.id}
                                    >
                                      {t("friends.commentDelete")}
                                    </button>
                                  ) : null}
                                </div>
                                <p className="mt-0.5 text-xs leading-5 text-foreground">{c.body}</p>
                              </li>
                            ))}
                          </ul>
                        )}
                        <div className="flex gap-2">
                          <input
                            type="text"
                            value={commentDrafts[cityMatchDetail.id] || ""}
                            onChange={(e) =>
                              setCommentDrafts((prev) => ({
                                ...prev,
                                [cityMatchDetail.id]: e.target.value,
                              }))
                            }
                            maxLength={1000}
                            placeholder={t("friends.commentPlaceholder")}
                            className="h-8 min-w-0 flex-1 rounded-md border border-border bg-background px-2 text-xs text-foreground"
                            data-ladder-city-result-comment-input={cityMatchDetail.id}
                          />
                          <button
                            type="button"
                            disabled={
                              commentBusyId === cityMatchDetail.id ||
                              !String(commentDrafts[cityMatchDetail.id] || "").trim()
                            }
                            onClick={() => void submitComment(cityMatchDetail.id)}
                            className="h-8 shrink-0 rounded-md bg-primary px-3 text-xs font-semibold text-primary-foreground disabled:opacity-50"
                            data-ladder-city-result-comment-submit={cityMatchDetail.id}
                          >
                            {t("friends.commentSubmit")}
                          </button>
                        </div>
                      </div>
                    ) : null}
                  </div>
                  <button
                    type="button"
                    data-ladder-city-result-close="true"
                    onClick={() => setCityMatchDetail(null)}
                    className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm font-semibold text-muted-foreground"
                  >
                    {t("friends.cityResultsClose")}
                  </button>
                </div>
              </>
            ) : null}
          </DialogContent>
        </Dialog>
      </section>

      </div>
      )}

      {chatIntroId ? (
        <div
          className="fixed inset-0 z-[60] flex items-end justify-center bg-black/40 p-0 sm:items-center sm:p-4"
          data-match-chat-overlay="true"
          role="dialog"
          aria-modal="true"
          aria-label={t("friends.matchChatTitle", { name: chatPeerName || "" })}
        >
          <div
            className="flex max-h-[85vh] w-full max-w-md flex-col rounded-t-2xl border border-border bg-background shadow-lg sm:rounded-2xl"
            data-match-chat-panel={chatIntroId}
          >
            <div className="flex items-center justify-between gap-3 border-b border-border px-4 py-3">
              <div className="min-w-0">
                <p className="truncate text-sm font-semibold text-foreground" data-match-chat-title="true">
                  {t("friends.matchChatTitle", { name: chatPeerName || "" })}
                </p>
              </div>
              <button
                type="button"
                data-match-chat-close="true"
                onClick={closeMatchChat}
                className="h-8 shrink-0 rounded-lg border border-border bg-background px-3 text-xs font-semibold text-muted-foreground"
              >
                {t("friends.matchChatClose")}
              </button>
            </div>
            <div
              className="min-h-[12rem] flex-1 space-y-2 overflow-y-auto px-4 py-3"
              data-match-chat-messages="true"
            >
              {chatMessages.length === 0 && !chatBusy ? (
                <p className="text-xs text-muted-foreground" data-match-chat-empty="true">
                  {t("friends.matchChatEmpty")}
                </p>
              ) : null}
              {chatMessages.map((m) => (
                <div
                  key={m.id}
                  data-match-chat-bubble={m.id}
                  data-match-chat-mine={m.mine ? "true" : "false"}
                  className={`max-w-[85%] rounded-lg px-3 py-2 text-sm leading-5 ${
                    m.mine
                      ? "ml-auto bg-primary text-primary-foreground"
                      : "mr-auto bg-muted text-foreground"
                  }`}
                >
                  {!m.mine ? (
                    <p className="mb-0.5 text-[10px] opacity-80">{m.fromName}</p>
                  ) : null}
                  <p>{m.body}</p>
                </div>
              ))}
              <div ref={chatEndRef} />
            </div>
            {chatError ? (
              <p className="px-4 text-[11px] text-rose-600" data-match-chat-error="true">
                {chatError}
              </p>
            ) : null}
            <div className="flex gap-2 border-t border-border px-4 py-3">
              <input
                type="text"
                value={chatDraft}
                onChange={(e) => setChatDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    void sendMatchChat();
                  }
                }}
                maxLength={500}
                placeholder={t("friends.matchChatPlaceholder")}
                className="h-10 min-w-0 flex-1 rounded-lg border border-border bg-background px-3 text-sm text-foreground"
                data-match-chat-input="true"
                disabled={chatBusy}
              />
              <button
                type="button"
                data-match-chat-send="true"
                disabled={chatBusy || !chatDraft.trim()}
                onClick={() => void sendMatchChat()}
                className="h-10 shrink-0 rounded-lg bg-primary px-4 text-sm font-semibold text-primary-foreground disabled:opacity-50"
              >
                {t("friends.matchChatSend")}
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}

function formatMatchTime(raw?: string) {
  const s = String(raw || "").trim();
  if (!s) return "";
  const d = new Date(s);
  if (Number.isNaN(d.getTime())) return s.slice(0, 16).replace("T", " ");
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function formatLadderDelta(
  t: (key: string, params?: Record<string, string | number>) => string,
  rankDelta: number | null | undefined,
  ratingDelta: number | null | undefined,
) {
  if (rankDelta == null && ratingDelta == null) return "";
  const rank =
    !rankDelta || rankDelta === 0
      ? ""
      : rankDelta > 0
        ? t("friends.deltaRankUp", { n: rankDelta })
        : t("friends.deltaRankDown", { n: Math.abs(rankDelta) });
  const rating =
    ratingDelta == null || ratingDelta === 0
      ? ""
      : ratingDelta > 0
        ? t("friends.deltaRatingUp", { n: ratingDelta.toFixed(1) })
        : t("friends.deltaRatingDown", { n: ratingDelta.toFixed(1) });
  if (!rank && !rating) return t("friends.deltaFlat");
  return [rank, rating].filter(Boolean).join(" ");
}

function LadderRowView({
  row,
  last,
  selfRow,
  busy,
  onOpen,
  onChallenge,
}: {
  row: LadderRow & { rankDelta?: number | null; ratingDelta?: number | null };
  last: boolean;
  selfRow: boolean;
  busy: boolean;
  onOpen: () => void;
  onChallenge: () => void;
}) {
  const { t } = useI18n();
  const unplayed = !row.played;
  // ZQ-139: under-name W-L / 胜于负于 only when there is a *public* record.
  // API sends public-only wins/losses; 不可见 users arrive as 0-0 → hide the line.
  const publicRecord =
    (row as { publicRecord?: boolean }).publicRecord === true ||
    (typeof row.wins === "number" && typeof row.losses === "number" && row.wins + row.losses > 0);
  const form = t("friends.form", { w: row.wins, l: row.losses });
  const unprovenNote = t("friends.seedOnly");
  // Plain numeric rating (no trailing ?); unplayed → small caption under score.
  const ratingLabel = row.rating.toFixed(1);
  const lastLine =
    publicRecord && row.lastResult && row.lastOpponentName
      ? t(row.lastResult === "win" ? "friends.beat" : "friends.lost", { name: row.lastOpponentName })
      : "";
  const deltaLabel = unplayed ? "" : formatLadderDelta(t, row.rankDelta, row.ratingDelta);
  const deltaUp = (row.rankDelta || 0) > 0 || (row.ratingDelta || 0) > 0;
  const deltaDown = (row.rankDelta || 0) < 0 || (row.ratingDelta || 0) < 0;
  return (
    <div
      data-ladder-row={row.id}
      data-ladder-rank={row.rank}
      data-ladder-city={row.cityId}
      data-ladder-self={selfRow ? "true" : undefined}
      data-ladder-unplayed={unplayed ? "true" : "false"}
      data-ladder-rank-delta={unplayed ? "" : row.rankDelta ?? ""}
      data-ladder-rating-delta={unplayed ? "" : row.ratingDelta ?? ""}
      className={cn("flex items-start gap-3 px-4 py-3", last ? "" : "border-b border-border")}
    >
      <p className="w-6 shrink-0 text-sm font-bold text-primary">{row.rank}</p>
      <div className="flex min-w-0 flex-1 items-start gap-3">
        <Avatar className="size-10">
          <AvatarFallback className="bg-primary-subtle text-sm font-semibold text-primary">
            {row.name.slice(0, 1)}
          </AvatarFallback>
        </Avatar>
        <div className="min-w-0 flex-1">
          <div className="flex items-start justify-between gap-2">
            <button
              type="button"
              data-ladder-player-open={row.id}
              data-ladder-player-name={row.id}
              onClick={onOpen}
              className="truncate text-left text-sm font-medium text-foreground underline-offset-2 hover:underline"
            >
              {row.name}
            </button>
            <div
              className="flex shrink-0 flex-col items-end gap-0.5"
              data-ladder-rating-block={unplayed ? "unproven" : "tested"}
            >
              <p
                className="text-sm font-bold tabular-nums text-foreground"
                data-ladder-rating={row.rating}
                data-ladder-rating-display={ratingLabel}
                data-ladder-untested={unplayed ? "true" : "false"}
                data-ladder-projected={!unplayed && row.projected ? "true" : "false"}
                aria-label={unplayed ? `${ratingLabel} · ${unprovenNote}` : ratingLabel}
              >
                {ratingLabel}
              </p>
              {unplayed ? (
                <p
                  className="max-w-[8.5rem] text-right text-[10px] font-normal leading-snug text-muted-foreground"
                  data-ladder-untested-hint="true"
                  data-ladder-unproven-note="true"
                >
                  {unprovenNote}
                </p>
              ) : null}
            </div>
          </div>
          {publicRecord ? (
            <p
              className="mt-0.5 text-xs text-muted-foreground"
              data-ladder-record={`${row.wins}-${row.losses}`}
              data-ladder-public-record="true"
            >
              {form}
              {lastLine ? ` · ${lastLine}` : ""}
            </p>
          ) : null}
          {deltaLabel ? (
            <p
              className={cn(
                "mt-0.5 text-[11px] font-medium tabular-nums",
                deltaUp ? "text-emerald-600" : deltaDown ? "text-rose-600" : "text-muted-foreground",
              )}
              data-ladder-delta-label="true"
            >
              {deltaLabel}
            </p>
          ) : null}
        </div>
      </div>
      {selfRow ? (
        <span
          className="shrink-0 rounded-md bg-muted px-2 py-1 text-[11px] font-medium text-muted-foreground"
          data-ladder-self-badge="true"
        >
          {t("friends.matchYou")}
        </span>
      ) : (
        <button
          type="button"
          data-ladder-challenge={row.id}
          disabled={busy}
          onClick={onChallenge}
          className="h-9 shrink-0 rounded-lg bg-primary px-3 text-sm font-semibold text-primary-foreground disabled:opacity-60"
        >
          {t("friends.matchChallenge")}
        </button>
      )}
    </div>
  );
}

void CITY_STORAGE_KEY;
