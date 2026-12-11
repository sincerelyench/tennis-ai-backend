import { createHash, randomBytes, randomInt, scryptSync, timingSafeEqual } from "crypto";
import { roleForPhone, type UserRole } from "@/lib/role";
import { userDbLoad, userDbSave } from "@/lib/user-db-sync";
import { sanitizeGender, type PlayerGender } from "@/lib/player-gender";

export const sessionCookie = "tennis_session";
/**
 * ZQ-204: 登录态保活 90 天（原 30 天）。小程序每次进入都会重新落一次 cookie，
 * 相当于滑动续期；直接扫码/浏览器打开 H5 则是固定 90 天。
 */
export const sessionMaxAge = 60 * 60 * 24 * 90;

/** Known demo / seed labels — never treat as real logged-in display names. */
const BANNED_DISPLAY_NAMES =
  /^(林凯教练|林凯|陈晓|李佳|周宁|王硕|赵琳|孙凯|钱芳|吴迪|陆明|唐悦|何川|沈琪|韩磊|马婷|刘洋|梁浩|陈雨|黄凯|林萱|徐峰|蒋宁|顾然|Alex Chen|Alex Kim|Sam Rivera|Jamie Cole|Yuki Sato|Mei Tan|Coach Lin Kai|111|Help Tip Demo|Restore QA|Signup Demo|ZQ85|zqdemo|probe|webview测试|yanqing|chenyanqing|yanqing Chen|严庆测试|位置测试|小朱|截图账号|截图验证|测试球友甲|测试球员甲|涨球测试|空成绩测试)$/i;

export type AuthUser = {
  phone: string;
  createdAt: string;
  role: UserRole;
  /** Real profile display name set by the logged-in user. Empty = not set. */
  displayName?: string;
  /** Login username (unique, lowercase). Optional for phone/WeChat-only accounts. */
  username?: string;
  /** scrypt salt:hash for username/password login. */
  passwordHash?: string;
  cityId?: string;
  /** Self-level seed for UTR-like ladder (2–5). */
  level?: number;
  /**
   * WeChat ID for 约球 (required in 完善资料).
   * Private: never expose via directory; only reveal to counterpart after match accept.
   */
  wechatId?: string;
  /**
   * ZQ-139 · 战绩可见 (profile-level).
   * true / missing = 全局可见 (default): others can see recent matches under the ladder.
   * false = 不可见: hide this user's public recent history (ladder modal + city「比赛结果」).
   * Does not affect UTR / ladder rating; 约战双方 views unchanged.
   * Score entry no longer asks to hide one match; this setting is the visibility control.
   */
  matchHistoryPublic?: boolean;
  /**
   * ZQ-201 · 允许对方直接挑战成功.
   * true = 他人挑战/约战你时无需点接受即成功；false / missing = 保持待接受（默认关）.
   */
  allowDirectChallengeSuccess?: boolean;
  /**
   * ZQ-201 · 信任对方录入的比分.
   * true = 对方录分后你无需确认即写入排行/UTR；false / missing = 须确认（默认关）.
   */
  trustOpponentScore?: boolean;
  /**
   * Optional self-report gender for 女单 ladder (ZQ-147).
   * "female" | "male" only when user sets it — never invent in prod DB.
   */
  gender?: PlayerGender;
  /** WeChat mini-program openid when account was created via wx.login. */
  openid?: string;
  unionid?: string;
};

/** Default 全局可见 when field missing. */
export function isMatchHistoryPublic(
  user: { matchHistoryPublic?: boolean } | null | undefined,
): boolean {
  return user?.matchHistoryPublic !== false;
}

/** Default 关 when field missing. */
export function isAllowDirectChallengeSuccess(
  user: { allowDirectChallengeSuccess?: boolean } | null | undefined,
): boolean {
  return user?.allowDirectChallengeSuccess === true;
}

/** Default 关 when field missing. */
export function isTrustOpponentScore(
  user: { trustOpponentScore?: boolean } | null | undefined,
): boolean {
  return user?.trustOpponentScore === true;
}

export function isAllowDirectChallengeSuccessForPhone(
  phone: string | null | undefined,
): boolean {
  const id = String(phone || "").trim();
  if (!id) return false;
  return isAllowDirectChallengeSuccess(getUser(id));
}

export function isTrustOpponentScoreForPhone(phone: string | null | undefined): boolean {
  const id = String(phone || "").trim();
  if (!id) return false;
  return isTrustOpponentScore(getUser(id));
}

type Code = { codeHash: string; expiresAt: number };
type Session = { phone: string; createdAt: string; role: UserRole };
type Db = {
  users: Record<string, AuthUser>;
  codes: Record<string, Code>;
  sessions: Record<string, Session>;
};

const empty = (): Db => ({ users: {}, codes: {}, sessions: {} });

/**
 * Next bundles auth-store into many server chunks; a module-local `let cache`
 * is NOT shared across them. Profile PATCH can update one chunk while
 * /api/friends/scores still reads a stale copy → 战绩可见=不可见 fails to
 * hide city「比赛结果」. Use globalThis so every chunk shares one cache.
 */
const AUTH_CACHE_KEY = "__tennis_ai_auth_db_cache_v1";

type AuthCacheGlobal = typeof globalThis & {
  [AUTH_CACHE_KEY]?: Db | null;
};

function readAuthCache(): Db | null {
  return (globalThis as AuthCacheGlobal)[AUTH_CACHE_KEY] ?? null;
}

function writeAuthCache(db: Db | null) {
  (globalThis as AuthCacheGlobal)[AUTH_CACHE_KEY] = db;
}

function normalize(raw: unknown): Db {
  const parsed = (raw && typeof raw === "object" ? raw : {}) as Partial<Db>;
  return {
    users: parsed.users || {},
    codes: parsed.codes || {},
    sessions: parsed.sessions || {},
  };
}

export function invalidateAuthCache() {
  writeAuthCache(null);
}

function load(): Db {
  const hit = readAuthCache();
  if (hit) return hit;
  let next: Db;
  try {
    next = normalize(userDbLoad("auth"));
  } catch {
    next = empty();
  }
  writeAuthCache(next);
  return next;
}

function save(db: Db) {
  writeAuthCache(db);
  userDbSave("auth", db);
}

export function normalizePhone(value: string) {
  const phone = value.replace(/\s/g, "").toLowerCase();
  if (phone === "coach" || phone === "coach@" || phone === "coach@tennis") return "13900001390";
  return /^1\d{10}$/.test(phone) ? phone : "";
}

/** Username for password login: 3–32 chars, letters/digits/_/-. Not a bare CN phone. */
export function normalizeUsername(value: string) {
  const name = String(value || "")
    .trim()
    .toLowerCase()
    .replace(/\s+/g, "");
  if (!/^[a-z0-9_\-]{3,32}$/.test(name)) return "";
  if (name.startsWith("wx_") || name.startsWith("u_")) return "";
  if (/^1\d{10}$/.test(name)) return "";
  return name;
}

export function usernameAccountKey(username: string) {
  const name = normalizeUsername(username);
  return name ? `u_${name}` : "";
}

function hashPassword(password: string) {
  const salt = randomBytes(16).toString("hex");
  const hash = scryptSync(password, salt, 32).toString("hex");
  return `${salt}:${hash}`;
}

function verifyPassword(password: string, stored: string) {
  const [salt, expected] = String(stored || "").split(":");
  if (!salt || !expected || expected.length !== 64) return false;
  const actual = scryptSync(password, salt, 32);
  try {
    return timingSafeEqual(Buffer.from(expected, "hex"), actual);
  } catch {
    return false;
  }
}

function findUserForPasswordLogin(db: Db, username: string, phoneHint: string): AuthUser | null {
  const name = normalizeUsername(username);
  if (name) {
    for (const user of Object.values(db.users)) {
      if (!user?.phone) continue;
      if (normalizeUsername(user.username || "") === name) return user;
      if (normalizeUsername(user.displayName || "") === name) return user;
      if (user.phone === usernameAccountKey(name)) return user;
    }
  }
  if (phoneHint && db.users[phoneHint]) return db.users[phoneHint];
  return null;
}

/** Sanitize WeChat ID for 约球 (letters/digits/_/- , 3–32). */
export function sanitizeWechatId(raw: string | null | undefined): string {
  const id = String(raw || "")
    .trim()
    .replace(/\s+/g, "")
    .slice(0, 32);
  if (!id) return "";
  if (!/^[A-Za-z0-9_-]{3,32}$/.test(id)) return "";
  return id;
}

/**
 * Legacy ZQ-149/151 helper: openid-shaped handle that was wrongly written into
 * wechatId. Kept only to detect / clear that pollution — never write this into
 * profile.wechatId again. Official MP APIs cannot return a real 微信号.
 */
export function wechatIdFromOpenid(openid: string | null | undefined): string {
  const oid = String(openid || "").trim();
  if (!oid || oid.length < 8 || oid.length > 128) return "";
  const direct = sanitizeWechatId(oid);
  if (direct) return direct;
  const hex = createHash("sha256").update(`wxid:${oid}`).digest("hex");
  return sanitizeWechatId(`w${hex.slice(0, 31)}`);
}

/** True when stored wechatId is the openid-derived autofill (not a real 微信号). */
export function isOpenidDerivedWechatId(
  wechatId: string | null | undefined,
  openid: string | null | undefined,
): boolean {
  const id = sanitizeWechatId(wechatId);
  if (!id) return false;
  const derived = wechatIdFromOpenid(openid);
  return !!derived && id === derived;
}

/**
 * User-facing / 约球 微信号: real sanitizeWechatId only.
 * openid-derived autofills from ZQ-149/151 are treated as empty.
 */
export function effectiveWechatId(user: {
  wechatId?: string | null;
  openid?: string | null;
} | null | undefined): string {
  const id = sanitizeWechatId(user?.wechatId);
  if (!id) return "";
  if (isOpenidDerivedWechatId(id, user?.openid)) return "";
  return id;
}

/**
 * 约球 / 完善资料 WeChat contact requirement.
 * Satisfied only by a real user-set wechatId — NOT by openid / openid-derived handles.
 * WeChat login cannot supply a contactable 微信号; user must fill 「我的」.
 */
export function wechatContactSatisfied(user: {
  wechatId?: string | null;
  openid?: string | null;
} | null | undefined): boolean {
  return !!effectiveWechatId(user);
}

/**
 * True when signed-in user still needs 约球-required profile fields.
 * Required: real display name (not blank/placeholder) + real wechatId.
 * City alone must NOT open the gate. openid binding alone is not enough.
 * Callers open the dialog only after session hydrate.
 */
export function needsProfileSetup(user: {
  displayName?: string | null;
  cityId?: string | null;
  wechatId?: string | null;
  openid?: string | null;
} | null | undefined) {
  return (
    isBlankOrPlaceholderDisplayName(user?.displayName) ||
    !wechatContactSatisfied(user)
  );
}

function issueSession(db: Db, user: AuthUser) {
  const token = randomBytes(32).toString("hex");
  db.sessions[token] = {
    phone: user.phone,
    createdAt: new Date().toISOString(),
    role: user.role || roleForPhone(user.phone),
  };
  save(db);
  const displayName = sanitizeDisplayName(user.displayName);
  const cityId = String(user.cityId || "").trim();
  const openid = String(user.openid || "").trim() || undefined;
  const wechatId = effectiveWechatId({ wechatId: user.wechatId, openid });
  return {
    token,
    phone: user.phone,
    role: user.role || roleForPhone(user.phone),
    displayName,
    cityId,
    wechatId,
    matchHistoryPublic: isMatchHistoryPublic(user),
    allowDirectChallengeSuccess: isAllowDirectChallengeSuccess(user),
    trustOpponentScore: isTrustOpponentScore(user),
    username: normalizeUsername(user.username || "") || undefined,
    needsProfileSetup: needsProfileSetup({ displayName, wechatId, openid }),
  };
}

/**
 * Create a username/password account. Does not invent a display name or city —
 * callers must collect those in post-signup onboarding.
 * ZQ-167: optional role from signup UI (学员/教练); defaults via roleForPhone.
 */
export function registerWithPassword(
  usernameRaw: string,
  passwordRaw: string,
  roleRaw?: string | null,
) {
  const password = String(passwordRaw || "");
  if (password.length < 4 || password.length > 72) {
    return { error: "Password must be 4–72 characters" as const };
  }
  const username = normalizeUsername(usernameRaw);
  if (!username) {
    return { error: "Enter a username (3–32 letters, digits, _ or -)" as const };
  }

  const db = load();
  if (findUserForPasswordLogin(db, username, "")) {
    return { error: "That username is already taken" as const };
  }
  const phone = usernameAccountKey(username);
  if (db.users[phone]) {
    return { error: "That username is already taken" as const };
  }
  const picked =
    roleRaw === "coach" || roleRaw === "player" ? (roleRaw as UserRole) : null;
  const role = picked || roleForPhone(phone);
  const user: AuthUser = {
    phone,
    createdAt: new Date().toISOString(),
    role,
    displayName: "",
    username,
    passwordHash: hashPassword(password),
  };
  db.users[phone] = user;
  return issueSession(db, user);
}

/**
 * Username/password login. New usernames must use register first.
 * Existing phone users can sign in with their displayName/username once a password is set;
 * if they have no password yet, the first successful password attempt sets it (claim).
 */
export function loginWithPassword(usernameRaw: string, passwordRaw: string) {
  const password = String(passwordRaw || "");
  if (password.length < 4 || password.length > 72) {
    return { error: "Password must be 4–72 characters" as const };
  }
  const username = normalizeUsername(usernameRaw);
  const phoneHint = normalizePhone(usernameRaw);
  if (!username && !phoneHint) {
    return { error: "Enter a username (3+ letters/digits) or phone number" as const };
  }

  const db = load();
  let user = findUserForPasswordLogin(db, username || usernameRaw, phoneHint);

  if (!user) {
    if (!username) {
      return { error: "No account for that phone. Use verification code first, or register a username." as const };
    }
    return { error: "No account for that username. Please register first." as const };
  }

  if (!user.passwordHash) {
    // Only the phone number itself may set the first password (avoids name squatting).
    if (!phoneHint || phoneHint !== user.phone) {
      return {
        error: "This account has no password yet. Sign in with phone + code, or use the phone number as the username to set one." as const,
      };
    }
    user.passwordHash = hashPassword(password);
    if (!normalizeUsername(user.username || "") && username) {
      user.username = username;
    }
    db.users[user.phone] = user;
    return issueSession(db, user);
  }

  if (!verifyPassword(password, user.passwordHash)) {
    return { error: "Incorrect username or password" as const };
  }
  if (username && !normalizeUsername(user.username || "")) {
    user.username = username;
    db.users[user.phone] = user;
  }
  return issueSession(db, user);
}

/** Sanitize a user-facing display name. Returns "" if empty or a known fake demo label. */
export function sanitizeDisplayName(raw: string | null | undefined): string {
  const name = String(raw || "").trim().slice(0, 40);
  if (!name) return "";
  if (BANNED_DISPLAY_NAMES.test(name)) return "";
  if (/poppy|东东|dongdong|掌球/i.test(name)) return "";
  return name;
}

/**
 * ZQ-153: true when displayName is missing or a WeChat/system placeholder.
 * Used so login can default 显示名 to WeChat nickName without clobbering a
 * real custom name the user already set.
 */
export function isBlankOrPlaceholderDisplayName(
  raw: string | null | undefined,
): boolean {
  const name = sanitizeDisplayName(raw);
  if (!name) return true;
  // Common WeChat defaults / stubs — not a real custom 显示名.
  if (/^(微信用户|微信昵称|wechat\s*user|wx\s*user|user)$/i.test(name)) {
    return true;
  }
  return false;
}

function hashCode(phone: string, code: string) {
  return createHash("sha256").update(`${phone}:${code}`).digest("hex");
}

export function issueCode(phone: string) {
  const code = randomInt(0, 10000).toString().padStart(4, "0");
  const db = load();
  db.codes[phone] = {
    codeHash: hashCode(phone, code),
    expiresAt: Date.now() + 10 * 60 * 1000,
  };
  save(db);
  return code;
}

export function loginWithCode(phone: string, code: string) {
  const db = load();
  const pending = db.codes[phone];
  if (!pending || pending.expiresAt < Date.now()) {
    return { error: "That code expired. Get a new one." as const };
  }
  if (pending.codeHash !== hashCode(phone, code.trim())) {
    return { error: "That verification code is incorrect" as const };
  }
  delete db.codes[phone];
  const role = db.users[phone]?.role || roleForPhone(phone);
  if (!db.users[phone]) {
    db.users[phone] = { phone, createdAt: new Date().toISOString(), role, displayName: "" };
  } else if (!db.users[phone].role) {
    db.users[phone].role = role;
  }
  return issueSession(db, db.users[phone]);
}

/** Stable account key for a WeChat openid (stored in the phone field). */
export function wechatAccountKey(openid: string) {
  const id = String(openid || "").trim();
  if (!id) return "";
  return id.startsWith("wx_") ? id : `wx_${id}`;
}

/**
 * Bind or create a 涨球 session from WeChat openid.
 * ZQ-157 / ZQ-153:
 * - displayName: default to WeChat nickName when empty/missing/placeholder;
 *   never overwrite a real custom 显示名 the user already set.
 * - wechatId: leave empty — MP API cannot return a real 微信号. Do NOT write
 *   openid / openid-derived handles into 微信号 (ZQ-149/151 mistake). Keep a
 *   real user-set wechatId; clear openid-derived pollution lazily.
 */
export function loginWithWeChat(opts: {
  openid: string;
  unionid?: string;
  nickName?: string;
  loginMode?: string;
}) {
  const openid = String(opts.openid || "").trim();
  if (!openid || openid.length < 8 || openid.length > 128) {
    return { error: "Invalid WeChat openid" as const };
  }
  const phone = wechatAccountKey(openid);
  const db = load();
  const role: UserRole = db.users[phone]?.role || "player";
  const nick = sanitizeDisplayName(opts.nickName);
  if (!db.users[phone]) {
    db.users[phone] = {
      phone,
      createdAt: new Date().toISOString(),
      role,
      // New WeChat account: 显示名默认用微信名（may be "" if nick omitted).
      displayName: nick,
      openid,
      unionid: opts.unionid ? String(opts.unionid).trim() : undefined,
      // wechatId intentionally unset — user fills real 微信号 in 「我的」.
    };
  } else {
    db.users[phone].openid = openid;
    if (opts.unionid) db.users[phone].unionid = String(opts.unionid).trim();
    // Fill 显示名 from WeChat nick only when blank/placeholder — keep custom names.
    if (isBlankOrPlaceholderDisplayName(db.users[phone].displayName) && nick) {
      db.users[phone].displayName = nick;
    }
    if (!db.users[phone].role) db.users[phone].role = role;
  }
  // ZQ-157: never autofill wechatId from openid. Clear prior openid-derived
  // pollution only — never wipe a custom 微信号 the user typed.
  if (
    isOpenidDerivedWechatId(db.users[phone].wechatId, openid)
  ) {
    delete db.users[phone].wechatId;
  }
  const issued = issueSession(db, db.users[phone]);
  return {
    ...issued,
    openid,
    loginMode: opts.loginMode || "wechat",
  };
}

export function getUser(phone: string): AuthUser | null {
  const user = load().users[phone];
  return user || null;
}

/** Resolve profile 战绩可见 by phone; unknown phone → treat as visible. */
export function isMatchHistoryPublicForPhone(phone: string | null | undefined): boolean {
  const id = String(phone || "").trim();
  if (!id) return true;
  return isMatchHistoryPublic(getUser(id));
}

/**
 * Fresh Postgres reload, then decide whether this player hides public history.
 * Use on public ladder feeds so chunk-local stale caches cannot leak 战绩.
 * Phone id preferred; display name fallback for twin/legacy rows.
 */
export function isMatchHistoryPublicForPlayer(opts: {
  phone?: string | null;
  displayName?: string | null;
  /** When true (default), invalidate + reload auth from DB first. */
  fresh?: boolean;
}): boolean {
  if (opts.fresh !== false) invalidateAuthCache();
  const id = String(opts.phone || "").trim();
  if (id) {
    const byPhone = getUser(id);
    if (byPhone) return isMatchHistoryPublic(byPhone);
  }
  const name = sanitizeDisplayName(opts.displayName).toLowerCase();
  if (!name) return true;
  const hits = Object.values(load().users).filter(
    (user) => sanitizeDisplayName(user.displayName).toLowerCase() === name,
  );
  if (hits.length === 0) return true;
  // If any same-name account hides history, treat as hidden (safe for public feed).
  return hits.every((u) => isMatchHistoryPublic(u));
}

export function getSession(
  token: string | undefined | null,
  opts?: { fresh?: boolean },
) {
  if (!token) return null;
  // Route handlers and RSC can hold separate module caches; a login / profile
  // PATCH may update Postgres + one worker cache while another still has a
  // stale snapshot (missing gender → 女单 allowlist wrongly keeps seed names).
  // ZQ-148: callers that need authoritative gender pass fresh:true.
  if (opts?.fresh) invalidateAuthCache();
  let db = load();
  let session = db.sessions[token];
  if (!session) {
    invalidateAuthCache();
    db = load();
    session = db.sessions[token];
  }
  if (!session) return null;
  const user = db.users[session.phone];
  const role = session.role || user?.role || roleForPhone(session.phone);
  const displayName = sanitizeDisplayName(user?.displayName);
  const cityId = user?.cityId || "";
  const openid = String(user?.openid || "").trim() || undefined;
  // ZQ-157: clear openid-derived wechatId pollution (do not autofill; keep custom).
  if (user && isOpenidDerivedWechatId(user.wechatId, openid)) {
    delete user.wechatId;
    db.users[session.phone] = user;
    save(db);
  }
  const wechatId = effectiveWechatId({ wechatId: user?.wechatId, openid });
  return {
    phone: session.phone,
    createdAt: session.createdAt,
    role,
    displayName,
    cityId,
    wechatId,
    matchHistoryPublic: isMatchHistoryPublic(user),
    allowDirectChallengeSuccess: isAllowDirectChallengeSuccess(user),
    trustOpponentScore: isTrustOpponentScore(user),
    level: typeof user?.level === "number" ? user.level : null,
    gender: sanitizeGender(user?.gender),
    needsProfileSetup: needsProfileSetup({ displayName, wechatId, openid }),
  };
}

export type ProfilePatch = {
  displayName?: string;
  cityId?: string;
  wechatId?: string;
  level?: number | null;
  /** true = 全局可见; false = 不可见. */
  matchHistoryPublic?: boolean;
  /** ZQ-201 · true = 允许直接挑战成功; false = 关. */
  allowDirectChallengeSuccess?: boolean;
  /** ZQ-201 · true = 信任对方比分; false = 关. */
  trustOpponentScore?: boolean;
  /** Self-report; null clears. */
  gender?: PlayerGender | null;
};

export function updateProfile(phone: string, patch: ProfilePatch) {
  const db = load();
  const user = db.users[phone];
  if (!user) return { error: "Please sign in" as const };
  const openid = String(user.openid || "").trim() || undefined;
  if (patch.displayName !== undefined) {
    user.displayName = sanitizeDisplayName(patch.displayName);
  }
  if (patch.cityId !== undefined) {
    const city = String(patch.cityId || "").trim().slice(0, 40);
    user.cityId = city;
  }
  if (patch.wechatId !== undefined) {
    const next = sanitizeWechatId(patch.wechatId);
    // Refuse openid / openid-derived handles as 微信号 (not a contactable ID).
    if (!next || isOpenidDerivedWechatId(next, openid)) {
      delete user.wechatId;
    } else {
      user.wechatId = next;
    }
  } else if (isOpenidDerivedWechatId(user.wechatId, openid)) {
    // Lazy clear of ZQ-149/151 pollution without wiping custom wechatIds.
    delete user.wechatId;
  }
  if (patch.level !== undefined) {
    const n = Number(patch.level);
    if (patch.level === null || !Number.isFinite(n)) {
      delete user.level;
    } else {
      const allowed = [2, 2.5, 3, 3.5, 4, 4.5, 5];
      if (allowed.includes(n)) user.level = n;
    }
  }
  if (patch.matchHistoryPublic !== undefined) {
    // Persist explicit boolean; missing on old users still means 全局可见 via helper.
    user.matchHistoryPublic = patch.matchHistoryPublic !== false;
  }
  if (patch.allowDirectChallengeSuccess !== undefined) {
    user.allowDirectChallengeSuccess = patch.allowDirectChallengeSuccess === true;
  }
  if (patch.trustOpponentScore !== undefined) {
    user.trustOpponentScore = patch.trustOpponentScore === true;
  }
  if (patch.gender !== undefined) {
    if (patch.gender === null) {
      delete user.gender;
    } else {
      const g = sanitizeGender(patch.gender);
      if (g) user.gender = g;
      else delete user.gender;
    }
  }
  db.users[phone] = user;
  // Write through globalThis cache so every Next server chunk sees the new preference.
  save(db);
  const displayName = sanitizeDisplayName(user.displayName);
  const cityId = user.cityId || "";
  const wechatId = effectiveWechatId({ wechatId: user.wechatId, openid });
  return {
    phone: user.phone,
    role: user.role,
    displayName,
    cityId,
    wechatId,
    matchHistoryPublic: isMatchHistoryPublic(user),
    allowDirectChallengeSuccess: isAllowDirectChallengeSuccess(user),
    trustOpponentScore: isTrustOpponentScore(user),
    level: typeof user.level === "number" ? user.level : null,
    gender: sanitizeGender(user.gender),
    needsProfileSetup: needsProfileSetup({ displayName, wechatId, openid }),
  };
}

/** Own WeChat ID lookup (never put this on public directory rows). */
export function getWechatIdForPhone(phone: string | null | undefined): string {
  if (!phone) return "";
  const user = getUser(phone);
  // Real 微信号 only — never fall back to openid (not contactable for 约球).
  return effectiveWechatId(user);
}

/** Resolve WeChat ID by phone or display name (for post-accept reveal only). */
export function getWechatIdForPlayer(opts: {
  phone?: string | null;
  displayName?: string | null;
}): string {
  const byPhone = getWechatIdForPhone(opts.phone);
  if (byPhone) return byPhone;
  const name = sanitizeDisplayName(opts.displayName).toLowerCase();
  if (!name) return "";
  const db = load();
  const hits = Object.values(db.users).filter(
    (user) => sanitizeDisplayName(user.displayName).toLowerCase() === name,
  );
  if (hits.length === 0) return "";
  // Prefer real CN mobile accounts when duplicate displayNames exist.
  const phoneLike = hits.find((u) => /^1\d{10}$/.test(String(u.phone || "")));
  const pick = phoneLike || hits[0];
  return effectiveWechatId(pick);
}

export type DirectoryUser = {
  id: string;
  phone: string;
  displayName: string;
  role: UserRole;
  cityId: string;
  level: number;
  /** Self-report only; may be undefined. */
  gender?: PlayerGender;
};

/**
 * Logged-in users who have a real displayName.
 * No displayName → omitted (callers show count 0 / empty list).
 * Never invents demo names.
 */
export function listDirectoryUsers(opts?: {
  role?: UserRole | "any";
  cityId?: string | null;
  excludePhone?: string | null;
  /** Reload auth DB from Postgres (cross-worker gender / profile freshness). */
  fresh?: boolean;
}): DirectoryUser[] {
  if (opts?.fresh) invalidateAuthCache();
  const db = load();
  const roleFilter = opts?.role || "any";
  const cityFilter = (opts?.cityId || "").trim();
  const exclude = (opts?.excludePhone || "").trim();
  const out: DirectoryUser[] = [];
  for (const user of Object.values(db.users)) {
    if (!user?.phone) continue;
    if (exclude && user.phone === exclude) continue;
    const displayName = sanitizeDisplayName(user.displayName);
    if (!displayName) continue;
    const role = user.role || roleForPhone(user.phone);
    if (roleFilter !== "any" && role !== roleFilter) continue;
    const cityId = String(user.cityId || "").trim();
    if (cityFilter && cityId !== cityFilter) continue;
    const level =
      typeof user.level === "number" && [2, 2.5, 3, 3.5, 4, 4.5, 5].includes(user.level)
        ? user.level
        : 3.5;
    const gender = sanitizeGender(user.gender);
    out.push({
      id: user.phone,
      phone: user.phone,
      displayName,
      role,
      cityId,
      level,
      ...(gender ? { gender } : {}),
    });
  }
  out.sort((a, b) => a.displayName.localeCompare(b.displayName, "zh"));
  return out;
}

export function destroySession(token: string | undefined | null) {
  if (!token) return;
  const db = load();
  if (!db.sessions[token]) return;
  delete db.sessions[token];
  save(db);
}

/** 登录后默认落在「约球」tab，而不是「我的」。显式传入的 next 仍优先。 */
export const DEFAULT_LANDING = "/friends";

export function safeNext(value: string | undefined | null) {
  if (!value || !value.startsWith("/") || value.startsWith("//") || value.startsWith("/login")) {
    return DEFAULT_LANDING;
  }
  return value;
}
