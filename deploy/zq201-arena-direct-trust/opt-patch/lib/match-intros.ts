/**
 * 涨球乐球友 · 匹配/挑战应战确认 + 约球成功后站内留言
 * awaiting_accept = 已发出邀请，对方未应战；发起方等待确认
 * pending = 对方已应战，约球成功（站内留言始终可用；微信可选）
 * replied / cancelled = 已回复或已取消
 *
 * 对方应战后：发起方收到通知中心未读（fromNotify），约球页展示成功态并引导录入比分。
 * 站内留言：约球成功后双方可互发；对方经通知中心收到「新留言」。
 */
import { randomBytes } from "crypto";
import {
  getUser,
  getWechatIdForPlayer,
  isAllowDirectChallengeSuccess,
  listDirectoryUsers,
  sanitizeDisplayName,
} from "@/lib/auth-store";
import {
  findConfirmedScoreBetween,
  findEnteredScoreBetween,
  publicScore,
} from "@/lib/match-scores";
import { userDbLoad, userDbSave } from "@/lib/user-db-sync";
import { notifySubscribe } from "@/lib/wechat-subscribe";

/** Align with lib/matchmaking LEVEL_OPTIONS (avoid importing client-shared module here). */
const LEVEL_OPTIONS = [2.0, 2.5, 3.0, 3.5, 4.0, 4.5, 5.0] as const;

export type IntroKind = "match" | "challenge" | "arena";
export type IntroStatus = "awaiting_accept" | "pending" | "replied" | "cancelled";

export type MatchThreadMessage = {
  id: string;
  fromPhone: string;
  fromName: string;
  body: string;
  createdAt: string;
};

export type MatchIntro = {
  id: string;
  kind: IntroKind;
  status: IntroStatus;
  createdAt: string;
  updatedAt: string;
  fromPhone: string;
  fromName: string;
  toPhone?: string;
  toName: string;
  buddyId: string;
  cityId?: string;
  locale: "zh" | "en";
  bodyZh: string;
  bodyEn: string;
  repliedAt?: string;
  cancelledAt?: string;
  cancelledByPhone?: string;
  /** 对方应战时间；发起方据此收到「约球成功」通知 */
  acceptedAt?: string;
  /** 发起方是否仍有「对方已应战」未读通知 */
  fromNotify?: boolean;
  /** 约球成功后的站内留言（挂在 intro 上，无独立表） */
  messages?: MatchThreadMessage[];
  /** 仍有未读留言通知的手机号（对端） */
  messageUnreadBy?: string[];
  /** ZQ-201 擂台：可接受对手水平下限（含） */
  levelMin?: number;
  /** ZQ-201 擂台：可接受对手水平上限（含） */
  levelMax?: number;
  /** ZQ-201 擂台：约定开始时间 ISO */
  startsAt?: string;
  /** ZQ-201 擂台：过期自动关闭 ISO */
  expiresAt?: string;
  /** ZQ-201 擂台：可选场地/备注 */
  venueNote?: string;
};

/** Open arena posts use empty toName until first 应战 locks the challenger. */
export function isOpenArenaIntro(intro: MatchIntro): boolean {
  return (
    intro.kind === "arena" &&
    intro.status === "awaiting_accept" &&
    !intro.acceptedAt &&
    !String(intro.toPhone || "").trim() &&
    !sanitizeDisplayName(intro.toName)
  );
}

function clampLevel(n: number): number {
  const allowed = LEVEL_OPTIONS as readonly number[];
  if (allowed.includes(n)) return n;
  // Snap to nearest allowed option
  let best = allowed[0];
  let bestD = Math.abs(n - best);
  for (const lv of allowed) {
    const d = Math.abs(n - lv);
    if (d < bestD) {
      best = lv;
      bestD = d;
    }
  }
  return best;
}

function viewerLevelForSession(session: { phone: string; displayName: string }): number | null {
  const user = getUser(session.phone);
  if (typeof user?.level === "number" && Number.isFinite(user.level)) return user.level;
  return null;
}

function levelInRange(level: number | null | undefined, min: number, max: number): boolean {
  if (typeof level !== "number" || !Number.isFinite(level)) return false;
  return level + 1e-9 >= min && level - 1e-9 <= max;
}

/** Lazy-expire open arenas whose expiresAt has passed. */
export function expireOpenArenas(nowMs = Date.now()): number {
  const db = load();
  let n = 0;
  const nowIso = new Date(nowMs).toISOString();
  for (const intro of db.intros) {
    if (!isOpenArenaIntro(intro)) continue;
    const exp = Date.parse(String(intro.expiresAt || ""));
    if (!Number.isFinite(exp) || exp > nowMs) continue;
    intro.status = "cancelled";
    intro.cancelledAt = nowIso;
    intro.updatedAt = nowIso;
    n += 1;
  }
  if (n) save(db);
  return n;
}

type Db = { intros: MatchIntro[] };

export const INTRO_BODY_ZH =
  "约球成功。可在站内留言约定场地时间；也可选加微信。";
export const INTRO_BODY_EN =
  "Match successful. Leave an in-app message to arrange venue and time, or optionally add WeChat.";

const empty = (): Db => ({ intros: [] });

let cache: Db | null = null;
let cacheAt = 0;
/** Short TTL so dual blob/table writers / multi-process restarts cannot hide rows forever. */
const CACHE_TTL_MS = 2500;

function load(): Db {
  const now = Date.now();
  if (cache && now - cacheAt < CACHE_TTL_MS) return cache;
  try {
    const parsed = userDbLoad("intros") as Db;
    cache = { intros: Array.isArray(parsed?.intros) ? parsed.intros : [] };
  } catch {
    cache = empty();
  }
  cacheAt = now;
  return cache;
}

function save(db: Db) {
  cache = db;
  cacheAt = Date.now();
  userDbSave("intros", db);
}

function normName(raw: string) {
  return sanitizeDisplayName(raw).toLowerCase();
}

/**
 * Resolve displayName → user id.
 * When ladder/challenge passes buddyId, prefer that exact account (avoids Shanghai twin
 * 13900000003 stealing Wuxi 18662147197 for 「陈燕青」). Optional cityId prefers same city.
 */
function resolveUserIdByName(
  name: string,
  preferredId?: string,
  cityId?: string,
): string | undefined {
  const n = normName(name);
  if (!n) return undefined;
  const directory = listDirectoryUsers({ role: "any" });
  const preferred = String(preferredId || "").trim();
  if (preferred) {
    const byId = directory.find((u) => u.phone === preferred);
    if (byId && (!n || normName(byId.displayName) === n || !sanitizeDisplayName(byId.displayName))) {
      return byId.phone;
    }
    // buddyId may be a valid phone even if displayName briefly empty
    if (byId) return byId.phone;
  }
  const users = directory.filter((u) => normName(u.displayName) === n);
  if (users.length === 0) return preferred || undefined;
  const city = String(cityId || "").trim();
  const pool = city ? users.filter((u) => String(u.cityId || "").trim() === city) : users;
  const ranked = pool.length > 0 ? pool : users;
  // Prefer real CN mobile accounts over synthetic u_* ids when names collide.
  const phoneLike = ranked.find((u) => /^1\d{10}$/.test(String(u.phone || "")));
  return (phoneLike || ranked[0])?.phone;
}

function newId() {
  return `mi-${Date.now().toString(36)}-${randomBytes(3).toString("hex")}`;
}

function currentDisplayNameForPhone(phone?: string): string {
  const id = String(phone || "").trim();
  if (!id) return "";
  const hit = listDirectoryUsers({ role: "any" }).find((u) => u.phone === id);
  return sanitizeDisplayName(hit?.displayName || "");
}

/** Phones that share the same WeChat id as the session (same person, multi-login). */
function linkedPhonesForSession(session: { phone: string; displayName: string }): Set<string> {
  const out = new Set<string>([String(session.phone || "").trim()].filter(Boolean));
  const wx = getWechatIdForPlayer({ phone: session.phone, displayName: session.displayName });
  if (!wx) return out;
  for (const u of listDirectoryUsers({ role: "any" })) {
    const other = getWechatIdForPlayer({ phone: u.phone, displayName: u.displayName || "" });
    if (other && other === wx) out.add(u.phone);
  }
  return out;
}

/**
 * Own one side of an intro without inventing rows:
 * - phone / wechat-linked phone match, or
 * - target-side ladder buddyId (challenge/match from 本地排行 always stores opponent id here), or
 * - historical displayName match when that side's phone no longer claims the name
 *   (orphan/ghost accounts after trim/fix-db cleared names, e.g. u_111 → 袁啸).
 * Active accounts that still claim the same displayName do NOT steal each other's phone-bound rows
 * — except when buddyId explicitly points at this session (mis-bound twin toPhone).
 */
function ownsIntroSide(
  session: { phone: string; displayName: string },
  intro: MatchIntro,
  side: "from" | "to",
): boolean {
  const phone = side === "from" ? intro.fromPhone : intro.toPhone;
  const name = side === "from" ? intro.fromName : intro.toName;
  const linked = linkedPhonesForSession(session);
  if (phone && linked.has(phone)) return true;
  // Ladder challenges set buddyId = target player id; honor it even if toPhone was
  // wrongly resolved to a same-name twin (e.g. 陈燕青 shanghai 13900000003).
  if (side === "to") {
    const buddy = String(intro.buddyId || "").trim();
    if (buddy && linked.has(buddy)) return true;
  }
  const my = normName(session.displayName);
  if (!my || my !== normName(name)) return false;
  if (!phone) return true;
  const ownerName = normName(currentDisplayNameForPhone(phone));
  // Orphan: intro still says my name, but that phone id no longer holds it.
  return !ownerName || ownerName !== my;
}

function involved(session: { phone: string; displayName: string }, intro: MatchIntro) {
  return ownsIntroSide(session, intro, "from") || ownsIntroSide(session, intro, "to");
}

function iAmFromSession(session: { phone: string; displayName: string }, intro: MatchIntro) {
  return ownsIntroSide(session, intro, "from");
}

function iAmTargetSession(session: { phone: string; displayName: string }, intro: MatchIntro) {
  return ownsIntroSide(session, intro, "to");
}

export function createMatchIntro(input: {
  fromPhone: string;
  fromName: string;
  toName: string;
  buddyId: string;
  cityId?: string;
  locale?: string;
  kind?: IntroKind;
  openIntro?: boolean;
}): { ok: true; intro: MatchIntro } | { error: string } {
  const fromName = sanitizeDisplayName(input.fromName);
  const toName = sanitizeDisplayName(input.toName);
  if (!fromName) return { error: "Set your display name first" };
  if (!getWechatIdForPlayer({ phone: input.fromPhone, displayName: fromName })) {
    return { error: "Add your WeChat ID in profile first" };
  }
  if (!toName) return { error: "Pick a player" };
  if (normName(fromName) === normName(toName)) return { error: "Cannot match yourself" };

  const kind: IntroKind = input.kind === "challenge" ? "challenge" : "match";
  const toPhone = resolveUserIdByName(toName, String(input.buddyId || ""), input.cityId);
  // 匹配与挑战均先进入应战确认；显式 openIntro=true 或对方开启「直接挑战成功」时跳过
  let openIntro = input.openIntro === true;
  let directByPreference = false;
  if (!openIntro && toPhone && isAllowDirectChallengeSuccess(getUser(toPhone))) {
    openIntro = true;
    directByPreference = true;
  }
  const locale: "zh" | "en" = String(input.locale || "zh").toLowerCase().startsWith("zh") ? "zh" : "en";
  const now = new Date().toISOString();
  const intro: MatchIntro = {
    id: newId(),
    kind,
    status: openIntro ? "pending" : "awaiting_accept",
    createdAt: now,
    updatedAt: now,
    fromPhone: input.fromPhone,
    fromName,
    toPhone,
    toName,
    buddyId: String(input.buddyId || toName),
    cityId: input.cityId,
    locale,
    bodyZh: INTRO_BODY_ZH,
    bodyEn: INTRO_BODY_EN,
  };

  // 直开 / 对方允许直接挑战成功 → 约球成功记录
  if (openIntro) {
    intro.acceptedAt = now;
    // 直约成功：被挑战方也要能在站内看到成功态（fromNotify 给发起方已不必要；仍发订阅）
    if (directByPreference) {
      intro.fromNotify = true;
    }
  }

  const db = load();
  const next: MatchIntro[] = [];
  for (const row of db.intros) {
    if (row.status === "cancelled" || row.status === "replied") {
      next.push(row);
      continue;
    }
    const samePair =
      (normName(row.fromName) === normName(fromName) && normName(row.toName) === normName(toName)) ||
      (normName(row.fromName) === normName(toName) && normName(row.toName) === normName(fromName));
    if (!samePair) {
      next.push(row);
      continue;
    }
    // 同对手再约：已应战的旧记录归档为 replied，保留在「约球成功」列表；未应战的替换掉
    if (row.status === "pending" || row.acceptedAt) {
      next.push({
        ...row,
        status: "replied",
        repliedAt: row.repliedAt || now,
        updatedAt: now,
        fromNotify: false,
      });
    }
  }
  db.intros = next;
  db.intros.unshift(intro);
  save(db);
  // ZQ-150: 收到约战/挑战邀请 → 对方微信订阅消息（有 openid 才发）
  if (intro.status === "awaiting_accept") {
    const inviteTitle = intro.kind === "challenge" ? "挑战邀请" : "约球邀请";
    notifySubscribe({
      event: "invite",
      phone: intro.toPhone,
      displayName: intro.toName,
      page: "pages/web/web?next=%2Fnotices",
      data: {
        name: intro.fromName,
        peerName: intro.fromName,
        title: inviteTitle,
        kind: intro.kind,
        detail:
          intro.kind === "challenge"
            ? `${intro.fromName}向你发起挑战，请打开涨球乐应战`
            : `${intro.fromName}邀你约球，请打开涨球乐查看`,
        body:
          intro.kind === "challenge"
            ? `${intro.fromName}向你发起挑战，请打开涨球乐应战`
            : `${intro.fromName}邀你约球，请打开涨球乐查看`,
      },
    });
  } else if (directByPreference) {
    // ZQ-201: 对方允许直接挑战成功 → 双方通知（站内 + 订阅）
    notifySubscribe({
      event: "invite",
      phone: intro.toPhone,
      displayName: intro.toName,
      page: "pages/web/web?next=%2Fnotices",
      data: {
        name: intro.fromName,
        peerName: intro.fromName,
        title: intro.kind === "challenge" ? "挑战已直接成功" : "约球已直接成功",
        kind: intro.kind,
        detail: `${intro.fromName}已与你约球成功（你已开启直接挑战成功）`,
        body: `${intro.fromName}已与你约球成功（你已开启直接挑战成功）`,
      },
    });
    notifySubscribe({
      event: "invite_accepted",
      phone: intro.fromPhone,
      displayName: intro.fromName,
      page: "pages/web/web?next=%2Fnotices",
      data: {
        name: intro.toName,
        peerName: intro.toName,
        status: "已应战",
        title: intro.kind === "challenge" ? "挑战已直接成功" : "约球已直接成功",
        detail: `${intro.toName}已开启直接挑战成功，约球已成立`,
        body: `${intro.toName}已开启直接挑战成功，约球已成立`,
        kind: intro.kind,
      },
    });
  }
  return { ok: true, intro };
}

const ARENA_BODY_ZH =
  "擂台应战成功。可在站内留言约定场地时间；也可选加微信。";
const ARENA_BODY_EN =
  "Arena challenge locked. Leave an in-app message to arrange venue and time, or optionally add WeChat.";

/** ZQ-201: publish an open arena challenge (city + level range + time). */
export function createArenaChallenge(input: {
  fromPhone: string;
  fromName: string;
  cityId?: string;
  locale?: string;
  levelMin: number;
  levelMax: number;
  startsAt: string;
  expiresAt?: string;
  venueNote?: string;
}): { ok: true; intro: MatchIntro } | { error: string } {
  expireOpenArenas();
  const fromName = sanitizeDisplayName(input.fromName);
  if (!fromName) return { error: "Set your display name first" };
  if (!getWechatIdForPlayer({ phone: input.fromPhone, displayName: fromName })) {
    return { error: "Add your WeChat ID in profile first" };
  }
  const cityId = String(input.cityId || "").trim();
  if (!cityId) return { error: "Pick a city first" };

  let levelMin = clampLevel(Number(input.levelMin));
  let levelMax = clampLevel(Number(input.levelMax));
  if (levelMin > levelMax) {
    const tmp = levelMin;
    levelMin = levelMax;
    levelMax = tmp;
  }
  const startsMs = Date.parse(String(input.startsAt || ""));
  if (!Number.isFinite(startsMs)) return { error: "Pick a start time" };
  const startsAt = new Date(startsMs).toISOString();
  // Default expire: start time + 24h, or now+48h if start already passed soon
  let expiresMs = Date.parse(String(input.expiresAt || ""));
  if (!Number.isFinite(expiresMs)) {
    expiresMs = Math.max(startsMs, Date.now()) + 24 * 60 * 60 * 1000;
  }
  if (expiresMs <= Date.now()) return { error: "Expiry must be in the future" };
  const expiresAt = new Date(expiresMs).toISOString();
  const venueNote = String(input.venueNote || "")
    .trim()
    .slice(0, 200);
  const locale: "zh" | "en" = String(input.locale || "zh").toLowerCase().startsWith("zh")
    ? "zh"
    : "en";
  const now = new Date().toISOString();

  // One open arena per publisher (replace older open posts)
  const db = load();
  const next: MatchIntro[] = [];
  for (const row of db.intros) {
    if (
      row.kind === "arena" &&
      row.status === "awaiting_accept" &&
      !row.acceptedAt &&
      (row.fromPhone === input.fromPhone || normName(row.fromName) === normName(fromName))
    ) {
      next.push({
        ...row,
        status: "cancelled",
        cancelledAt: now,
        cancelledByPhone: input.fromPhone,
        updatedAt: now,
      });
      continue;
    }
    next.push(row);
  }

  const intro: MatchIntro = {
    id: newId(),
    kind: "arena",
    status: "awaiting_accept",
    createdAt: now,
    updatedAt: now,
    fromPhone: input.fromPhone,
    fromName,
    toName: "",
    buddyId: "arena-open",
    cityId,
    locale,
    bodyZh: ARENA_BODY_ZH,
    bodyEn: ARENA_BODY_EN,
    levelMin,
    levelMax,
    startsAt,
    expiresAt,
  };
  if (venueNote) intro.venueNote = venueNote;

  db.intros = next;
  db.intros.unshift(intro);
  save(db);
  return { ok: true, intro };
}

/** List open arenas for a city (same-city first rule). Filters by viewer level when known. */
export function listOpenArenaChallenges(opts: {
  cityId?: string;
  viewer?: { phone: string; displayName: string };
}): MatchIntro[] {
  expireOpenArenas();
  const cityId = String(opts.cityId || "").trim();
  const viewerLevel = opts.viewer ? viewerLevelForSession(opts.viewer) : null;
  const db = load();
  const out: MatchIntro[] = [];
  for (const intro of db.intros) {
    if (!isOpenArenaIntro(intro)) continue;
    if (cityId && String(intro.cityId || "").trim() !== cityId) continue;
    const min = typeof intro.levelMin === "number" ? intro.levelMin : 2;
    const max = typeof intro.levelMax === "number" ? intro.levelMax : 5;
    if (opts.viewer && viewerLevel != null && !levelInRange(viewerLevel, min, max)) continue;
    // Hide own posts from the open "应战" list (still in mine/sentPending)
    if (opts.viewer && iAmFromSession(opts.viewer, intro)) continue;
    out.push(intro);
  }
  out.sort((a, b) => {
    const ta = Date.parse(a.startsAt || a.createdAt) || 0;
    const tb = Date.parse(b.startsAt || b.createdAt) || 0;
    return ta - tb;
  });
  return out;
}

/** ZQ-201 IA: public board phases for 擂台列表. */
export type ArenaBoardPhase = "upcoming" | "open" | "live" | "ended";

export function arenaBoardPhase(intro: MatchIntro, nowMs = Date.now()): ArenaBoardPhase | null {
  if (intro.kind !== "arena") return null;
  if (isOpenArenaIntro(intro)) {
    const starts = Date.parse(String(intro.startsAt || intro.createdAt || ""));
    if (Number.isFinite(starts) && starts > nowMs) return "upcoming";
    return "open";
  }
  if (intro.status === "cancelled") return "ended";
  if (isSuccessfulIntro(intro)) {
    const scored = findEnteredScoreBetween(intro.fromName, intro.toName || "");
    if (scored && scored.status === "confirmed") return "ended";
    // 已应战、尚未确认完赛 → 进行中
    return "live";
  }
  return "ended";
}

/**
 * 全员可见擂台看板（同城）：未来 / 开放应战 / 进行中 / 已结束（含结果）.
 * mine = 当前用户发起的擂台（摆擂区用）.
 */
export function listArenaBoard(opts: {
  cityId?: string;
  viewer?: { phone: string; displayName: string };
}): {
  mine: MatchIntro[];
  upcoming: MatchIntro[];
  open: MatchIntro[];
  live: MatchIntro[];
  ended: MatchIntro[];
} {
  expireOpenArenas();
  const cityId = String(opts.cityId || "").trim();
  const nowMs = Date.now();
  const db = load();
  const mine: MatchIntro[] = [];
  const upcoming: MatchIntro[] = [];
  const open: MatchIntro[] = [];
  const live: MatchIntro[] = [];
  const ended: MatchIntro[] = [];

  for (const intro of db.intros) {
    if (intro.kind !== "arena") continue;
    if (cityId && String(intro.cityId || "").trim() !== cityId) continue;
    if (opts.viewer && iAmFromSession(opts.viewer, intro)) mine.push(intro);
    const phase = arenaBoardPhase(intro, nowMs);
    if (phase === "upcoming") upcoming.push(intro);
    else if (phase === "open") open.push(intro);
    else if (phase === "live") live.push(intro);
    else if (phase === "ended") ended.push(intro);
  }

  const byStartAsc = (a: MatchIntro, b: MatchIntro) => {
    const ta = Date.parse(a.startsAt || a.createdAt) || 0;
    const tb = Date.parse(b.startsAt || b.createdAt) || 0;
    return ta - tb;
  };
  const byStartDesc = (a: MatchIntro, b: MatchIntro) => -byStartAsc(a, b);
  upcoming.sort(byStartAsc);
  open.sort(byStartAsc);
  live.sort(byStartDesc);
  ended.sort(byStartDesc);
  mine.sort(byStartDesc);
  return { mine, upcoming, open, live, ended };
}

/** First eligible challenger locks the arena → 约球成功. */
export function acceptArenaChallenge(
  id: string,
  session: { phone: string; displayName: string },
): { ok: true; intro: MatchIntro } | { error: string } {
  expireOpenArenas();
  const db = load();
  const intro = db.intros.find((row) => row.id === id);
  if (!intro) return { error: "Not found" };
  if (intro.kind !== "arena") return { error: "Not an arena challenge" };
  if (!isOpenArenaIntro(intro)) return { error: "Arena already locked or closed" };
  if (iAmFromSession(session, intro)) return { error: "Cannot accept your own arena" };

  const accepterName = sanitizeDisplayName(session.displayName);
  if (!accepterName) return { error: "Set your display name first" };
  if (!getWechatIdForPlayer({ phone: session.phone, displayName: accepterName })) {
    return { error: "Add your WeChat ID in profile first" };
  }

  const cityId = String(intro.cityId || "").trim();
  const viewerCity = String(getUser(session.phone)?.cityId || "").trim();
  if (cityId && viewerCity && cityId !== viewerCity) {
    return { error: "Same city required" };
  }

  const min = typeof intro.levelMin === "number" ? intro.levelMin : 2;
  const max = typeof intro.levelMax === "number" ? intro.levelMax : 5;
  const myLevel = viewerLevelForSession(session);
  if (myLevel == null || !levelInRange(myLevel, min, max)) {
    return { error: "Level out of range" };
  }

  const now = new Date().toISOString();
  intro.toPhone = session.phone;
  intro.toName = accepterName;
  intro.buddyId = session.phone;
  intro.status = "pending";
  intro.acceptedAt = now;
  intro.fromNotify = true;
  intro.updatedAt = now;
  intro.bodyZh = ARENA_BODY_ZH;
  intro.bodyEn = ARENA_BODY_EN;
  save(db);

  notifySubscribe({
    event: "invite_accepted",
    phone: intro.fromPhone,
    displayName: intro.fromName,
    page: "pages/web/web?next=%2Fnotices",
    data: {
      name: accepterName,
      peerName: accepterName,
      status: "已应战",
      title: "擂台已应战",
      detail: `${accepterName}应战了你的擂台，请打开涨球乐查看`,
      body: `${accepterName}应战了你的擂台，请打开涨球乐查看`,
      kind: "arena",
    },
  });
  return { ok: true, intro };
}

/** 已应战 / 约球成功（含归档后的 replied）；须有 acceptedAt，或仍处 pending 应战成功态。 */
export function isSuccessfulIntro(intro: MatchIntro): boolean {
  if (intro.status === "cancelled" || intro.status === "awaiting_accept") return false;
  if (intro.acceptedAt) return true;
  return intro.status === "pending";
}

export function acceptIntro(
  id: string,
  session: { phone: string; displayName: string },
): { ok: true; intro: MatchIntro } | { error: string } {
  const db = load();
  const intro = db.intros.find((row) => row.id === id);
  if (!intro) return { error: "Not found" };
  if (intro.status !== "awaiting_accept") return { error: "Not awaiting accept" };
  const iAmTarget = iAmTargetSession(session, intro);
  if (!iAmTarget) return { error: "Only the challenged player can accept" };
  const now = new Date().toISOString();
  intro.status = "pending";
  intro.acceptedAt = now;
  intro.fromNotify = true;
  intro.updatedAt = now;
  // Bind / repair target phone: empty, or twin mis-bind when buddyId is this session.
  const buddy = String(intro.buddyId || "").trim();
  if (!intro.toPhone || (buddy && buddy === session.phone && intro.toPhone !== session.phone)) {
    intro.toPhone = session.phone;
  }
  save(db);
  // ZQ-150 + ZQ-197 invite-accepted notify: 发出的邀请被接受 → 发起方微信订阅消息（站内仍保留）
  {
    const accepter = session.displayName || intro.toName || "球友";
    notifySubscribe({
      event: "invite_accepted",
      phone: intro.fromPhone,
      displayName: intro.fromName,
      page: "pages/web/web?next=%2Fnotices",
      data: {
        name: accepter,
        peerName: accepter,
        status: "已应战",
        title: intro.kind === "challenge" ? "挑战已应战" : "邀请已接受",
        detail: `${accepter}已应战，请打开涨球查看`,
        body: `${accepter}已应战，请打开涨球查看`,
        kind: intro.kind,
      },
    });
  }
  return { ok: true, intro };
}

/** 发起方查看/确认「对方已应战」通知后清除未读 */
export function ackAcceptedIntro(
  id: string,
  session: { phone: string; displayName: string },
): { ok: true; intro: MatchIntro } | { error: string } {
  const db = load();
  const intro = db.intros.find((row) => row.id === id);
  if (!intro) return { error: "Not found" };
  const iAmFrom =
    intro.fromPhone === session.phone || normName(intro.fromName) === normName(session.displayName);
  if (!iAmFrom) return { error: "Only the initiator can acknowledge" };
  if (!intro.fromNotify) return { ok: true, intro };
  intro.fromNotify = false;
  intro.updatedAt = new Date().toISOString();
  save(db);
  return { ok: true, intro };
}

export function ackAllAcceptedForUser(session: { phone: string; displayName: string }): number {
  const db = load();
  let n = 0;
  const now = new Date().toISOString();
  for (const intro of db.intros) {
    if (!intro.fromNotify) continue;
    const iAmFrom =
      intro.fromPhone === session.phone || normName(intro.fromName) === normName(session.displayName);
    if (!iAmFrom) continue;
    intro.fromNotify = false;
    intro.updatedAt = now;
    n += 1;
  }
  if (n) save(db);
  return n;
}

const MAX_THREAD_MESSAGES = 200;
const MAX_MESSAGE_LEN = 500;

function peerPhoneForSession(
  intro: MatchIntro,
  session: { phone: string; displayName: string },
): string | undefined {
  if (iAmFromSession(session, intro)) {
    return (
      String(intro.toPhone || "").trim() ||
      resolveUserIdByName(intro.toName, String(intro.buddyId || ""), intro.cityId)
    );
  }
  if (iAmTargetSession(session, intro)) {
    return String(intro.fromPhone || "").trim() || undefined;
  }
  return undefined;
}

function hasMessageUnread(
  intro: MatchIntro,
  session: { phone: string; displayName: string },
): boolean {
  const list = Array.isArray(intro.messageUnreadBy) ? intro.messageUnreadBy : [];
  if (!list.length) return false;
  const linked = linkedPhonesForSession(session);
  // buddyId may be stored as unread target for ladder-challenge twins
  const buddy = String(intro.buddyId || "").trim();
  if (buddy && linked.has(buddy) && list.includes(buddy)) return true;
  return list.some((p) => linked.has(p));
}

/** All phones that should receive unread for the peer of this session. */
function peerUnreadTargets(
  intro: MatchIntro,
  session: { phone: string; displayName: string },
): string[] {
  const peerPhone = peerPhoneForSession(intro, session);
  const peerName = iAmFromSession(session, intro) ? intro.toName : intro.fromName;
  const linked = linkedPhonesForSession({
    phone: String(peerPhone || "").trim(),
    displayName: peerName || "",
  });
  if (peerPhone) linked.add(peerPhone);
  const buddy = String(intro.buddyId || "").trim();
  if (buddy && iAmFromSession(session, intro)) linked.add(buddy);
  // Never mark sender's own linked phones
  const mine = linkedPhonesForSession(session);
  return Array.from(linked).filter((p) => p && !mine.has(p));
}

/** List messages for a successful intro the session is part of. */
export function listMessagesForIntro(
  introId: string,
  session: { phone: string; displayName: string },
): { ok: true; intro: MatchIntro; messages: MatchThreadMessage[] } | { error: string } {
  const db = load();
  const intro = db.intros.find((row) => row.id === introId);
  if (!intro) return { error: "Not found" };
  if (!involved(session, intro)) return { error: "Not your thread" };
  if (!isSuccessfulIntro(intro)) return { error: "Chat opens after match success" };
  const messages = Array.isArray(intro.messages) ? intro.messages.slice() : [];
  return { ok: true, intro, messages };
}

/** Post an in-app message; peer gets messageUnread notify. */
export function postMessageToIntro(
  introId: string,
  session: { phone: string; displayName: string },
  rawBody: string,
):
  | { ok: true; intro: MatchIntro; message: MatchThreadMessage; messages: MatchThreadMessage[] }
  | { error: string } {
  const body = String(rawBody || "").trim();
  if (!body) return { error: "Empty message" };
  if (body.length > MAX_MESSAGE_LEN) return { error: "Message too long" };
  const db = load();
  const intro = db.intros.find((row) => row.id === introId);
  if (!intro) return { error: "Not found" };
  if (!involved(session, intro)) return { error: "Not your thread" };
  if (!isSuccessfulIntro(intro)) return { error: "Chat opens after match success" };

  // Repair toPhone when target accepts later / twin fix
  if (iAmTargetSession(session, intro) && intro.toPhone !== session.phone) {
    const buddy = String(intro.buddyId || "").trim();
    if (!intro.toPhone || (buddy && buddy === session.phone)) {
      intro.toPhone = session.phone;
    }
  }

  const now = new Date().toISOString();
  const message: MatchThreadMessage = {
    id: `mm-${Date.now().toString(36)}-${randomBytes(3).toString("hex")}`,
    fromPhone: session.phone,
    fromName: sanitizeDisplayName(session.displayName) || session.displayName || "",
    body,
    createdAt: now,
  };
  const prev = Array.isArray(intro.messages) ? intro.messages : [];
  intro.messages = [...prev, message].slice(-MAX_THREAD_MESSAGES);
  const mine = linkedPhonesForSession(session);
  const unread = new Set(
    (Array.isArray(intro.messageUnreadBy) ? intro.messageUnreadBy : []).filter(
      (p) => p && !mine.has(p),
    ),
  );
  for (const p of peerUnreadTargets(intro, session)) unread.add(p);
  intro.messageUnreadBy = Array.from(unread);
  intro.updatedAt = now;
  save(db);
  // ZQ-150: 站内留言 → 对端（含约球成功后互留；教练留言若上服务端亦走同类钩子）
  for (const peerPhone of Array.from(unread)) {
    notifySubscribe({
      event: "message",
      phone: peerPhone,
      page: "pages/web/web?next=%2Fnotices",
      data: {
        name: message.fromName,
        peerName: message.fromName,
        body: message.body,
        detail: message.body,
      },
    });
  }
  return { ok: true, intro, message, messages: intro.messages };
}

/** Clear message unread for this session on one intro (open thread). */
export function ackMessagesForIntro(
  introId: string,
  session: { phone: string; displayName: string },
): { ok: true; intro: MatchIntro } | { error: string } {
  const db = load();
  const intro = db.intros.find((row) => row.id === introId);
  if (!intro) return { error: "Not found" };
  if (!involved(session, intro)) return { error: "Not your thread" };
  const list = Array.isArray(intro.messageUnreadBy) ? intro.messageUnreadBy : [];
  if (!list.length) return { ok: true, intro };
  const linked = linkedPhonesForSession(session);
  const buddy = String(intro.buddyId || "").trim();
  const next = list.filter((p) => {
    if (linked.has(p)) return false;
    if (buddy && linked.has(buddy) && p === buddy) return false;
    return true;
  });
  if (next.length === list.length) return { ok: true, intro };
  intro.messageUnreadBy = next;
  intro.updatedAt = new Date().toISOString();
  save(db);
  return { ok: true, intro };
}

/** Intros where this user has unread in-app messages (for 通知). */
export function listMessageNotifyForUser(session: {
  phone: string;
  displayName: string;
}): MatchIntro[] {
  const db = load();
  const out: MatchIntro[] = [];
  for (const intro of db.intros) {
    if (!involved(session, intro)) continue;
    if (!isSuccessfulIntro(intro)) continue;
    if (!hasMessageUnread(intro, session)) continue;
    out.push(intro);
  }
  out.sort((a, b) => {
    const ta = Date.parse(a.updatedAt || a.createdAt) || 0;
    const tb = Date.parse(b.updatedAt || b.createdAt) || 0;
    return tb - ta;
  });
  return out;
}

export function publicMessage(msg: MatchThreadMessage, sessionPhone: string) {
  return {
    id: msg.id,
    body: msg.body,
    createdAt: msg.createdAt,
    fromName: msg.fromName,
    mine: msg.fromPhone === sessionPhone,
  };
}

export function replyIntro(
  id: string,
  session: { phone: string; displayName: string },
): { ok: true; intro: MatchIntro } | { error: string } {
  const db = load();
  const intro = db.intros.find((row) => row.id === id);
  if (!intro) return { error: "Not found" };
  if (intro.status !== "pending") return { error: "Not pending" };
  if (!involved(session, intro)) return { error: "Not your thread" };
  intro.status = "replied";
  intro.repliedAt = new Date().toISOString();
  intro.updatedAt = intro.repliedAt;
  save(db);
  return { ok: true, intro };
}

export function cancelIntro(
  id: string,
  session: { phone: string; displayName: string },
): { ok: true; intro: MatchIntro } | { error: string } {
  const db = load();
  const intro = db.intros.find((row) => row.id === id);
  if (!intro) return { error: "Not found" };
  if (intro.status !== "pending" && intro.status !== "awaiting_accept") {
    return { error: "Nothing to cancel" };
  }
  if (!involved(session, intro)) return { error: "Not your thread" };
  intro.status = "cancelled";
  intro.cancelledAt = new Date().toISOString();
  intro.cancelledByPhone = session.phone;
  intro.updatedAt = intro.cancelledAt;
  save(db);
  return { ok: true, intro };
}

export function listIntrosForUser(session: { phone: string; displayName: string }): {
  active: MatchIntro[];
  inbox: MatchIntro[];
  mine: MatchIntro[];
  pendingAccept: MatchIntro[];
  /** 我发出、对方尚未应战（未进约球成功） */
  sentPending: MatchIntro[];
  acceptedNotify: MatchIntro[];
  /** 约球成功后有未读站内留言 */
  messageNotify: MatchIntro[];
  /** 与当前用户相关的全部约球成功记录（应战成功 / 已归档） */
  success: MatchIntro[];
  count: number;
  badge: number;
} {
  const db = load();
  const active: MatchIntro[] = [];
  const inbox: MatchIntro[] = [];
  const mine: MatchIntro[] = [];
  const pendingAccept: MatchIntro[] = [];
  const sentPending: MatchIntro[] = [];
  const acceptedNotify: MatchIntro[] = [];
  const messageNotify: MatchIntro[] = [];
  const success: MatchIntro[] = [];
  for (const intro of db.intros) {
    if (!involved(session, intro)) continue;
    // Open arenas are listed via /api/friends/arena, not as personal invites.
    const openArena = isOpenArenaIntro(intro);
    if (intro.status === "pending" || intro.status === "awaiting_accept") active.push(intro);
    const iAmTarget = iAmTargetSession(session, intro);
    const iAmFrom = iAmFromSession(session, intro);
    // inbox：仅未应战的新邀请；约球成功（pending/replied）走 success，不再挂邀请
    if (!openArena && iAmTarget && intro.status === "awaiting_accept") inbox.push(intro);
    if (iAmFrom) mine.push(intro);
    if (!openArena && iAmTarget && intro.status === "awaiting_accept") pendingAccept.push(intro);
    // 发出方等待应战：进「我发出的邀请」；应战后离开此列表进入 success（含我发布的未应战擂台）
    if (iAmFrom && intro.status === "awaiting_accept") sentPending.push(intro);
    // 发起方：对方已应战且未读 → 通知中心红点
    if (iAmFrom && intro.fromNotify && (intro.status === "pending" || Boolean(intro.acceptedAt))) {
      acceptedNotify.push(intro);
    }
    if (isSuccessfulIntro(intro) && hasMessageUnread(intro, session)) {
      messageNotify.push(intro);
    }
    if (isSuccessfulIntro(intro)) success.push(intro);
  }
  // 严格跟库：每条真实成功 intro 一行，不做按对手折叠。
  // 未录分/未完赛在前，已录分在后；组内仍按应战时间新→旧。
  success.sort((a, b) => {
    const scoredA = findEnteredScoreBetween(a.fromName, a.toName) ? 1 : 0;
    const scoredB = findEnteredScoreBetween(b.fromName, b.toName) ? 1 : 0;
    if (scoredA !== scoredB) return scoredA - scoredB;
    const ta = Date.parse(a.acceptedAt || a.updatedAt || a.createdAt) || 0;
    const tb = Date.parse(b.acceptedAt || b.updatedAt || b.createdAt) || 0;
    return tb - ta;
  });
  sentPending.sort((a, b) => {
    const ta = Date.parse(a.updatedAt || a.createdAt) || 0;
    const tb = Date.parse(b.updatedAt || b.createdAt) || 0;
    return tb - ta;
  });
  messageNotify.sort((a, b) => {
    const ta = Date.parse(a.updatedAt || a.createdAt) || 0;
    const tb = Date.parse(b.updatedAt || b.createdAt) || 0;
    return tb - ta;
  });
  return {
    active,
    inbox,
    mine,
    pendingAccept,
    sentPending,
    acceptedNotify,
    messageNotify,
    success,
    count: active.length + inbox.length,
    // 邀请待应战 + 对方已应战未读 + 站内留言未读
    badge: pendingAccept.length + acceptedNotify.length + messageNotify.length,
  };
}

export function publicIntro(
  intro: MatchIntro,
  locale?: string,
  session?: { phone: string; displayName: string },
) {
  const zh = String(locale || intro.locale || "zh").toLowerCase().startsWith("zh");
  const iAmTarget = session ? iAmTargetSession(session, intro) : false;
  const iAmFrom = session ? iAmFromSession(session, intro) : false;
  const acceptedUnread = Boolean(iAmFrom && intro.fromNotify);
  const matchSuccess = isSuccessfulIntro(intro);
  // Privacy: reveal counterpart WeChat ONLY after accept / 约球成功.
  // Prefer phone lookup so a duplicate displayName cannot leak another account's WeChat.
  let opponentWechat: string | null = null;
  if (matchSuccess && session) {
    if (iAmFrom) {
      opponentWechat =
        getWechatIdForPlayer({ phone: intro.toPhone, displayName: intro.toName }) || null;
    } else if (iAmTarget) {
      opponentWechat =
        getWechatIdForPlayer({ phone: intro.fromPhone, displayName: intro.fromName }) || null;
    }
  }
  const opponentName = iAmFrom ? intro.toName : intro.fromName;
  // Attach confirmed score between the two named players (if any) so 约球成功
  // can show 比分 even when the client score list is briefly empty.
  const hit = findConfirmedScoreBetween(intro.fromName, intro.toName);
  const linkedScore = hit ? publicScore(hit) : null;
  const messages = Array.isArray(intro.messages) ? intro.messages : [];
  const last = messages.length > 0 ? messages[messages.length - 1] : null;
  const messageUnread = Boolean(session && hasMessageUnread(intro, session));
  return {
    id: intro.id,
    kind: intro.kind,
    status: intro.status,
    createdAt: intro.createdAt,
    updatedAt: intro.updatedAt,
    fromName: intro.fromName,
    toName: intro.toName,
    buddyId: intro.buddyId,
    cityId: intro.cityId || null,
    body: zh ? intro.bodyZh : intro.bodyEn,
    bodyZh: intro.bodyZh,
    bodyEn: intro.bodyEn,
    canCancel: intro.status === "pending" || intro.status === "awaiting_accept",
    needsAccept: intro.status === "awaiting_accept" && (!session || iAmTarget),
    iAmTarget,
    iAmFrom,
    awaitingOther: intro.status === "awaiting_accept" && iAmFrom && !iAmTarget,
    acceptedAt: intro.acceptedAt || null,
    /** 约球已成功（对方已应战 / 已归档） */
    matchSuccess,
    acceptedUnread,
    fromNotify: acceptedUnread,
    /** Always the counterpart's display name — never WeChat id. */
    opponentName,
    /** Present only after accept; never on awaiting_accept. Optional — not required for chat. */
    opponentWechat,
    /** 约球成功后始终可站内留言 */
    canMessage: matchSuccess,
    messageCount: messages.length,
    messageUnread,
    lastMessage: last
      ? {
          body: last.body,
          createdAt: last.createdAt,
          fromName: last.fromName,
          mine: Boolean(session && last.fromPhone === session.phone),
        }
      : null,
    linkedScore,
    /** ZQ-201 arena fields (present when kind=arena) */
    levelMin: typeof intro.levelMin === "number" ? intro.levelMin : null,
    levelMax: typeof intro.levelMax === "number" ? intro.levelMax : null,
    startsAt: intro.startsAt || null,
    expiresAt: intro.expiresAt || null,
    venueNote: intro.venueNote || null,
    openArena: isOpenArenaIntro(intro),
  };
}
