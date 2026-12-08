/**
 * Local JSON store for Coach slice (no prod migrate).
 * Shape mirrors schema/001_coach_accounts.sql.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "fs";
import path from "path";
import { dataDir } from "./paths";
import { hashPassword, newId, newToken, verifyPassword } from "./crypto";

export type CoachRole = "coach" | "admin";
export type CertStatus = "pending" | "certified" | "rejected";

export type CertFile = {
  url: string;
  name: string;
  uploadedAt: string;
};

export type CoachAccount = {
  id: string;
  username: string;
  passwordHash: string;
  displayName: string;
  /** Internal id — assigned by system, never chosen from catalog on register */
  coachId: string;
  role: CoachRole;
  /** Certification pipeline for coaches (admins ignore) */
  certStatus: CertStatus;
  city: string;
  area: string;
  nearestCourt: string;
  bio: string;
  certificates: CertFile[];
  reviewNote: string;
  reviewedAt: string;
  reviewedBy: string;
  /** 学员侧卡片名下特长/认证介绍（可多行） */
  specialty: string;
  /** 成绩履历（可多行） */
  achievements: string;
  /** 一句话风格/定位 */
  styleTagline: string;
  /** 如「一般 24 小时内回复」 */
  typicalReplyWindow: string;
  createdAt: string;
  updatedAt: string;
};

export type CoachPublicIntro = {
  coachId: string;
  displayName: string;
  specialty: string;
  achievements: string;
  styleTagline: string;
  typicalReplyWindow: string;
  city: string;
  area: string;
  nearestCourt: string;
  bio: string;
  certStatus: CertStatus;
  updatedAt: string;
};

function normalizeIntroFields(input: Partial<CoachAccount> | null | undefined) {
  return {
    specialty: String(input?.specialty || "").slice(0, 400),
    achievements: String(input?.achievements || "").slice(0, 1200),
    styleTagline: String(input?.styleTagline || "").slice(0, 200),
    typicalReplyWindow: String(input?.typicalReplyWindow || "").slice(0, 80),
  };
}

function normalizeLocation(input: Partial<CoachAccount> | null | undefined) {
  return {
    city: String(input?.city || "").trim().slice(0, 40),
    area: String(input?.area || "").trim().slice(0, 80),
    nearestCourt: String(input?.nearestCourt || "").trim().slice(0, 120),
    bio: String(input?.bio || "").trim().slice(0, 2000),
  };
}

function normalizeCerts(raw: unknown): CertFile[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .map((c) => {
      const row = c as Partial<CertFile>;
      return {
        url: String(row.url || "").trim(),
        name: String(row.name || "").trim().slice(0, 120),
        uploadedAt: String(row.uploadedAt || new Date().toISOString()),
      };
    })
    .filter((c) => c.url);
}

function hydrateAccount(a: Partial<CoachAccount>): CoachAccount {
  const intro = normalizeIntroFields(a);
  const loc = normalizeLocation(a);
  const role: CoachRole = a.role === "admin" ? "admin" : "coach";
  let certStatus: CertStatus = "pending";
  if (role === "admin") certStatus = "certified";
  else if (a.certStatus === "certified" || a.certStatus === "rejected") {
    certStatus = a.certStatus;
  } else if (!a.certStatus && a.coachId === "nan_ge") {
    // legacy seed coach treated as certified
    certStatus = "certified";
  }
  return {
    id: String(a.id || newId("ca")),
    username: String(a.username || ""),
    passwordHash: String(a.passwordHash || ""),
    displayName: String(a.displayName || ""),
    coachId: String(a.coachId || ""),
    role,
    certStatus,
    ...loc,
    certificates: normalizeCerts(a.certificates),
    reviewNote: String(a.reviewNote || ""),
    reviewedAt: String(a.reviewedAt || ""),
    reviewedBy: String(a.reviewedBy || ""),
    ...intro,
    createdAt: String(a.createdAt || new Date().toISOString()),
    updatedAt: String(a.updatedAt || a.createdAt || new Date().toISOString()),
  };
}

export function toPublicAccount(account: CoachAccount) {
  return {
    id: account.id,
    username: account.username,
    displayName: account.displayName,
    coachId: account.coachId,
    role: account.role,
    certStatus: account.certStatus,
    city: account.city,
    area: account.area,
    nearestCourt: account.nearestCourt,
    bio: account.bio,
    certificates: account.certificates,
    reviewNote: account.reviewNote,
    reviewedAt: account.reviewedAt,
    specialty: account.specialty,
    achievements: account.achievements,
    styleTagline: account.styleTagline,
    typicalReplyWindow: account.typicalReplyWindow,
    createdAt: account.createdAt,
    updatedAt: account.updatedAt || account.createdAt,
  };
}

export type PublicCoachAccount = ReturnType<typeof toPublicAccount>;

export type CoachSession = {
  token: string;
  accountId: string;
  expiresAt: string;
};

export type BoardMessage = {
  id: string;
  coachId: string;
  text: string;
  at: string;
  from: "student" | "coach";
  fromName?: string;
  studentKey?: string;
  studentLabel?: string;
  /** Optional player level / situation for inbox cards */
  studentLevel?: string;
  studentProfile?: string;
  kind?: "video-guidance" | "note" | "guidance" | "practice-invite";
  status?: "pending" | "replied";
  videoUrl?: string;
  videoName?: string;
};

export type PracticeInvite = {
  id: string;
  coachId: string;
  accountId: string;
  studentKey: string;
  studentLabel?: string;
  note?: string;
  feeCents: number | null;
  feeSetBy: "student" | null;
  status: "pending" | "accepted" | "declined" | "cancelled";
  createdAt: string;
};

export type FeedbackRow = {
  id: string;
  coachId: string;
  satisfactory: boolean;
  createdAt: string;
};

type Db = {
  accounts: CoachAccount[];
  sessions: CoachSession[];
  messages: BoardMessage[];
  invites: PracticeInvite[];
  feedback: FeedbackRow[];
  replyCountByCoach: Record<string, number>;
  incomeCentsByCoach: Record<string, number>;
};

const empty = (): Db => ({
  accounts: [],
  sessions: [],
  messages: [],
  invites: [],
  feedback: [],
  replyCountByCoach: {},
  incomeCentsByCoach: {},
});

function filePath() {
  return path.join(dataDir(), "coach-admin.json");
}

function load(): Db {
  try {
    const fp = filePath();
    if (!existsSync(fp)) return empty();
    const parsed = JSON.parse(readFileSync(fp, "utf8")) as Partial<Db>;
    return {
      ...empty(),
      ...parsed,
      accounts: Array.isArray(parsed.accounts)
        ? parsed.accounts.map((a) => hydrateAccount(a))
        : [],
      sessions: Array.isArray(parsed.sessions) ? parsed.sessions : [],
      messages: Array.isArray(parsed.messages) ? parsed.messages : [],
      invites: Array.isArray(parsed.invites) ? parsed.invites : [],
      feedback: Array.isArray(parsed.feedback) ? parsed.feedback : [],
      replyCountByCoach: parsed.replyCountByCoach || {},
      incomeCentsByCoach: parsed.incomeCentsByCoach || {},
    };
  } catch {
    return empty();
  }
}

function save(db: Db) {
  const dir = dataDir();
  if (!existsSync(dir)) mkdirSync(dir, { recursive: true });
  writeFileSync(filePath(), JSON.stringify(db, null, 2), "utf8");
}

/**
 * Login keys: case-insensitive, strip all whitespace.
 * "CYQ" and "C YQ" both → "cyq".
 */
export function normalizeUsername(raw: string) {
  return String(raw || "")
    .trim()
    .toLowerCase()
    .replace(/\s+/g, "");
}

function assignInternalCoachId(username: string) {
  const slug = username.replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "") || "coach";
  return `c_${slug}_${newId("id").slice(-6)}`;
}

export function registerCoach(input: {
  username: string;
  password: string;
  displayName: string;
  city: string;
  area: string;
  nearestCourt: string;
  bio: string;
  certificates?: CertFile[];
  /** Ignored if provided — catalog picker removed; internal assign only */
  coachId?: string;
}): { ok: true; account: PublicCoachAccount } | { ok: false; error: string } {
  const username = normalizeUsername(input.username);
  const password = String(input.password || "");
  const displayName = String(input.displayName || "").trim().slice(0, 40);
  const loc = normalizeLocation(input);
  if (!username || username.length < 2) return { ok: false, error: "用户名太短" };
  if (password.length < 4) return { ok: false, error: "密码至少 4 位" };
  if (!displayName) return { ok: false, error: "请填写显示名" };
  if (!loc.city) return { ok: false, error: "请填写城市" };
  if (!loc.area) return { ok: false, error: "请填写所在区域" };
  if (!loc.nearestCourt) return { ok: false, error: "请填写最近的球场" };
  if (!loc.bio) return { ok: false, error: "请填写简介" };
  const certificates = normalizeCerts(input.certificates);
  if (!certificates.length) return { ok: false, error: "请上传至少一份证书" };

  const db = load();
  if (db.accounts.some((a) => normalizeUsername(a.username) === username)) {
    return { ok: false, error: "用户名已存在" };
  }

  const now = new Date().toISOString();
  const account: CoachAccount = {
    id: newId("ca"),
    username,
    passwordHash: hashPassword(password),
    displayName,
    coachId: assignInternalCoachId(username),
    role: "coach",
    certStatus: "pending",
    ...loc,
    certificates,
    reviewNote: "",
    reviewedAt: "",
    reviewedBy: "",
    specialty: "",
    achievements: "",
    styleTagline: "",
    typicalReplyWindow: "",
    createdAt: now,
    updatedAt: now,
  };
  db.accounts.push(account);
  save(db);
  return { ok: true, account: toPublicAccount(account) };
}

export function loginCoach(usernameRaw: string, password: string) {
  const username = normalizeUsername(usernameRaw);
  const db = load();
  const matches = db.accounts.filter(
    (a) => normalizeUsername(a.username) === username,
  );
  // Prefer admin if a legacy spaced username collided with a coach signup.
  const account = matches.find((a) => a.role === "admin") || matches[0];
  if (!account || !verifyPassword(password, account.passwordHash)) {
    return { ok: false as const, error: "用户名或密码错误" };
  }
  const token = newToken();
  const expiresAt = new Date(Date.now() + 30 * 24 * 3600 * 1000).toISOString();
  db.sessions = db.sessions.filter(
    (s) => s.accountId !== account.id && new Date(s.expiresAt) > new Date(),
  );
  db.sessions.push({ token, accountId: account.id, expiresAt });
  save(db);
  return {
    ok: true as const,
    token,
    account: toPublicAccount(account),
  };
}

export function sessionAccount(token: string | undefined | null) {
  const t = String(token || "").trim();
  if (!t) return null;
  const db = load();
  const sess = db.sessions.find((s) => s.token === t);
  if (!sess || new Date(sess.expiresAt) <= new Date()) return null;
  const account = db.accounts.find((a) => a.id === sess.accountId);
  if (!account) return null;
  return toPublicAccount(account);
}

export function updateCoachIntro(
  accountId: string,
  input: {
    displayName?: string;
    specialty?: string;
    achievements?: string;
    styleTagline?: string;
    typicalReplyWindow?: string;
    city?: string;
    area?: string;
    nearestCourt?: string;
    bio?: string;
    certificates?: CertFile[];
  },
): { ok: true; account: PublicCoachAccount } | { ok: false; error: string } {
  const db = load();
  const idx = db.accounts.findIndex((a) => a.id === accountId);
  if (idx < 0) return { ok: false, error: "账号不存在" };
  const current = db.accounts[idx];
  const displayName =
    input.displayName != null
      ? String(input.displayName).trim().slice(0, 40)
      : current.displayName;
  if (!displayName) return { ok: false, error: "请填写显示名" };
  const intro = normalizeIntroFields({
    specialty: input.specialty != null ? input.specialty : current.specialty,
    achievements: input.achievements != null ? input.achievements : current.achievements,
    styleTagline: input.styleTagline != null ? input.styleTagline : current.styleTagline,
    typicalReplyWindow:
      input.typicalReplyWindow != null
        ? input.typicalReplyWindow
        : current.typicalReplyWindow,
  });
  const loc = normalizeLocation({
    city: input.city != null ? input.city : current.city,
    area: input.area != null ? input.area : current.area,
    nearestCourt: input.nearestCourt != null ? input.nearestCourt : current.nearestCourt,
    bio: input.bio != null ? input.bio : current.bio,
  });
  const certificates =
    input.certificates != null ? normalizeCerts(input.certificates) : current.certificates;
  const updated: CoachAccount = {
    ...current,
    ...intro,
    ...loc,
    certificates,
    displayName,
    updatedAt: new Date().toISOString(),
  };
  db.accounts[idx] = updated;
  save(db);
  return { ok: true, account: toPublicAccount(updated) };
}

export function publicIntroByCoachId(coachIdRaw: string): CoachPublicIntro | null {
  const coachId = String(coachIdRaw || "").trim();
  if (!coachId) return null;
  const account = load().accounts.find((a) => a.coachId === coachId);
  if (!account) return null;
  const pub = toPublicAccount(account);
  return {
    coachId: pub.coachId,
    displayName: pub.displayName,
    specialty: pub.specialty,
    achievements: pub.achievements,
    styleTagline: pub.styleTagline,
    typicalReplyWindow: pub.typicalReplyWindow,
    city: pub.city,
    area: pub.area,
    nearestCourt: pub.nearestCourt,
    bio: pub.bio,
    certStatus: pub.certStatus,
    updatedAt: pub.updatedAt,
  };
}

export function listPendingCoaches(): PublicCoachAccount[] {
  return load()
    .accounts.filter((a) => a.role === "coach" && a.certStatus === "pending")
    .map(toPublicAccount)
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
}

export function listReviewQueue(): PublicCoachAccount[] {
  return load()
    .accounts.filter((a) => a.role === "coach")
    .map(toPublicAccount)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export function reviewCoachApplication(input: {
  accountId: string;
  decision: "certified" | "rejected";
  note?: string;
  adminUsername: string;
}): { ok: true; account: PublicCoachAccount } | { ok: false; error: string } {
  const db = load();
  const idx = db.accounts.findIndex((a) => a.id === input.accountId);
  if (idx < 0) return { ok: false, error: "账号不存在" };
  const current = db.accounts[idx];
  if (current.role === "admin") return { ok: false, error: "不能审核管理员" };
  const updated: CoachAccount = {
    ...current,
    certStatus: input.decision,
    reviewNote: String(input.note || "").trim().slice(0, 400),
    reviewedAt: new Date().toISOString(),
    reviewedBy: input.adminUsername,
    updatedAt: new Date().toISOString(),
  };
  db.accounts[idx] = updated;
  save(db);
  return { ok: true, account: toPublicAccount(updated) };
}

/**
 * Seed / repair final admin from env only — never hardcode password in repo.
 * COACH_ADMIN_USERNAME default "CYQ" (no space); "C YQ" normalizes to the same login key.
 */
export function ensureSeedAdmin():
  | { created: true }
  | { created: false; repaired?: true; error?: string } {
  const password = String(process.env.COACH_ADMIN_PASSWORD || "").trim();
  const displayName =
    String(process.env.COACH_ADMIN_USERNAME || "CYQ").trim().replace(/\s+/g, "") ||
    "CYQ";
  const username = normalizeUsername(displayName);
  if (!password) {
    return { created: false, error: "missing COACH_ADMIN_PASSWORD" };
  }
  const db = load();
  const now = new Date().toISOString();
  const adminIdx = db.accounts.findIndex((a) => a.role === "admin");

  // Free the canonical username if a non-admin occupied it (e.g. coach signup "cyq").
  for (let i = 0; i < db.accounts.length; i++) {
    const a = db.accounts[i];
    if (a.role === "admin") continue;
    if (normalizeUsername(a.username) !== username) continue;
    db.accounts[i] = {
      ...a,
      username: normalizeUsername(`${a.username}_coach`) || `coach_${a.id.slice(-6)}`,
      updatedAt: now,
    };
  }

  if (adminIdx >= 0) {
    const current = db.accounts[adminIdx];
    const needsRepair =
      normalizeUsername(current.username) !== username ||
      current.displayName !== displayName ||
      current.certStatus !== "certified";
    db.accounts[adminIdx] = {
      ...current,
      username,
      displayName,
      passwordHash: hashPassword(password),
      role: "admin",
      certStatus: "certified",
      coachId: current.coachId || "admin_cyq",
      updatedAt: now,
    };
    save(db);
    return needsRepair ? { created: false, repaired: true } : { created: false };
  }

  const account: CoachAccount = {
    id: newId("ca"),
    username,
    passwordHash: hashPassword(password),
    displayName,
    coachId: "admin_cyq",
    role: "admin",
    certStatus: "certified",
    city: "",
    area: "",
    nearestCourt: "",
    bio: "涨球乐认证审核管理员",
    certificates: [],
    reviewNote: "",
    reviewedAt: "",
    reviewedBy: "",
    specialty: "",
    achievements: "",
    styleTagline: "",
    typicalReplyWindow: "",
    createdAt: now,
    updatedAt: now,
  };
  db.accounts.push(account);
  save(db);
  return { created: true };
}

export function logoutToken(token: string | undefined | null) {
  const t = String(token || "").trim();
  if (!t) return;
  const db = load();
  db.sessions = db.sessions.filter((s) => s.token !== t);
  save(db);
}

export function listLocalMessages(coachId: string): BoardMessage[] {
  return load()
    .messages.filter((m) => m.coachId === coachId)
    .slice()
    .sort((a, b) => a.at.localeCompare(b.at));
}

/** Student-originated threads for certified coach main inbox */
export function listStudentInboxCards(coachId: string) {
  const messages = listLocalMessages(coachId).filter((m) => m.from === "student");
  const byKey = new Map<
    string,
    {
      studentKey: string;
      studentLabel: string;
      studentLevel: string;
      studentProfile: string;
      latestText: string;
      latestAt: string;
      pendingCount: number;
      videoUrl?: string;
      messages: BoardMessage[];
    }
  >();
  for (const m of messages) {
    const key = String(m.studentKey || m.fromName || m.id).trim() || m.id;
    const prev = byKey.get(key);
    const label = m.studentLabel || m.fromName || key;
    if (!prev) {
      byKey.set(key, {
        studentKey: key,
        studentLabel: label,
        studentLevel: m.studentLevel || "",
        studentProfile: m.studentProfile || "",
        latestText: m.text,
        latestAt: m.at,
        pendingCount: m.status === "pending" ? 1 : 0,
        videoUrl: m.videoUrl,
        messages: [m],
      });
    } else {
      prev.messages.push(m);
      if (m.at >= prev.latestAt) {
        prev.latestAt = m.at;
        prev.latestText = m.text;
        if (m.videoUrl) prev.videoUrl = m.videoUrl;
        if (m.studentLevel) prev.studentLevel = m.studentLevel;
        if (m.studentProfile) prev.studentProfile = m.studentProfile;
        if (m.studentLabel || m.fromName) {
          prev.studentLabel = m.studentLabel || m.fromName || prev.studentLabel;
        }
      }
      if (m.status === "pending") prev.pendingCount += 1;
    }
  }
  return Array.from(byKey.values()).sort((a, b) => b.latestAt.localeCompare(a.latestAt));
}

export function postLocalMessage(input: Omit<BoardMessage, "id" | "at"> & { at?: string }) {
  const db = load();
  const msg: BoardMessage = {
    ...input,
    id: newId("msg"),
    at: input.at || new Date().toISOString(),
    text: String(input.text || "").trim(),
  };
  db.messages.push(msg);
  if (msg.from === "coach") {
    db.replyCountByCoach[msg.coachId] = (db.replyCountByCoach[msg.coachId] || 0) + 1;
    for (const m of db.messages) {
      if (
        m.coachId === msg.coachId &&
        m.from === "student" &&
        m.studentKey === msg.studentKey &&
        m.status === "pending"
      ) {
        m.status = "replied";
      }
    }
  }
  save(db);
  return msg;
}

export function ensureSeedNanGe(password: string) {
  const db = load();
  if (db.accounts.some((a) => a.username === "nange" || a.coachId === "nan_ge")) {
    return { created: false as const };
  }
  if (!password) return { created: false as const, error: "missing COACH_SEED_PASSWORD" };
  const now = new Date().toISOString();
  const account: CoachAccount = {
    id: newId("ca"),
    username: "nange",
    passwordHash: hashPassword(password),
    displayName: "南哥",
    coachId: "nan_ge",
    role: "coach",
    certStatus: "certified",
    city: "",
    area: "",
    nearestCourt: "",
    bio: "T立方最佳教练员",
    certificates: [],
    reviewNote: "seed",
    reviewedAt: now,
    reviewedBy: "system",
    specialty: "T立方最佳教练员",
    achievements: "",
    styleTagline: "",
    typicalReplyWindow: "一般 24 小时内回复",
    createdAt: now,
    updatedAt: now,
  };
  db.accounts.push(account);
  save(db);
  postLocalMessage({
    coachId: "nan_ge",
    from: "student",
    text: "南哥好，正手老是打薄，麻烦看看这段视频。",
    fromName: "学员示例",
    studentKey: "demo-student",
    studentLabel: "学员示例",
    studentLevel: "约 3.0",
    studentProfile: "习惯底线对拉，想纠正击球点",
    kind: "video-guidance",
    status: "pending",
    videoUrl: "https://yqchen.blog/tennis/samples/demo.mp4",
    videoName: "demo.mp4",
  });
  return { created: true as const };
}

export function createPracticeInvite(input: {
  accountId: string;
  coachId: string;
  studentKey: string;
  studentLabel?: string;
  note?: string;
}) {
  const db = load();
  const invite: PracticeInvite = {
    id: newId("inv"),
    accountId: input.accountId,
    coachId: input.coachId,
    studentKey: input.studentKey,
    studentLabel: input.studentLabel,
    note: input.note,
    feeCents: null,
    feeSetBy: null,
    status: "pending",
    createdAt: new Date().toISOString(),
  };
  db.invites.push(invite);
  postLocalMessage({
    coachId: input.coachId,
    from: "coach",
    text:
      (input.note?.trim() || "约练邀请") +
      "（费用由学员自行设定，教练不报价）",
    studentKey: input.studentKey,
    studentLabel: input.studentLabel,
    kind: "practice-invite",
    status: "pending",
  });
  save(db);
  return invite;
}

export function listInvites(coachId: string) {
  return load().invites.filter((i) => i.coachId === coachId);
}

export function statsForCoach(coachId: string) {
  const db = load();
  const satisfactory = db.feedback.filter((f) => f.coachId === coachId && f.satisfactory).length;
  const feedbackTotal = db.feedback.filter((f) => f.coachId === coachId).length;
  return {
    incomeCents: db.incomeCentsByCoach[coachId] || 0,
    replyCount: db.replyCountByCoach[coachId] || 0,
    satisfactoryAnswers: satisfactory,
    feedbackTotal,
    stub: true as const,
  };
}

export function publicAccount(account: ReturnType<typeof sessionAccount>) {
  return account;
}

/** Post-login destination by role / certStatus */
export function homePathForAccount(account: PublicCoachAccount) {
  if (account.role === "admin") return "/admin";
  if (account.certStatus === "certified") return "/inbox";
  return "/status";
}
