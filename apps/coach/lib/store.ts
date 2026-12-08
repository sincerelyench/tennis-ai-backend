/**
 * Local JSON store for Coach slice (no prod migrate).
 * Shape mirrors schema/001_coach_accounts.sql.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "fs";
import path from "path";
import { dataDir } from "./paths";
import { hashPassword, newId, newToken, verifyPassword } from "./crypto";

export type CoachAccount = {
  id: string;
  username: string;
  passwordHash: string;
  displayName: string;
  coachId: string;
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

function toPublicAccount(account: CoachAccount) {
  const intro = normalizeIntroFields(account);
  return {
    id: account.id,
    username: account.username,
    displayName: account.displayName,
    coachId: account.coachId,
    specialty: intro.specialty,
    achievements: intro.achievements,
    styleTagline: intro.styleTagline,
    typicalReplyWindow: intro.typicalReplyWindow,
    createdAt: account.createdAt,
    updatedAt: account.updatedAt || account.createdAt,
  };
}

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
        ? parsed.accounts.map((a) => {
            const intro = normalizeIntroFields(a);
            return {
              ...a,
              ...intro,
              updatedAt: String(a.updatedAt || a.createdAt || new Date().toISOString()),
            };
          })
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

export function normalizeUsername(raw: string) {
  return String(raw || "").trim().toLowerCase();
}

export function registerCoach(input: {
  username: string;
  password: string;
  displayName: string;
  coachId: string;
}): { ok: true; account: Omit<CoachAccount, "passwordHash"> } | { ok: false; error: string } {
  const username = normalizeUsername(input.username);
  const password = String(input.password || "");
  const displayName = String(input.displayName || "").trim();
  const coachId = String(input.coachId || "").trim();
  if (!username || username.length < 2) return { ok: false, error: "用户名太短" };
  if (password.length < 4) return { ok: false, error: "密码至少 4 位" };
  if (!displayName) return { ok: false, error: "请填写显示名" };
  if (!coachId) return { ok: false, error: "请填写 coachId（如 nan_ge）" };

  const db = load();
  if (db.accounts.some((a) => a.username === username)) {
    return { ok: false, error: "用户名已存在" };
  }

  const now = new Date().toISOString();
  const account: CoachAccount = {
    id: newId("ca"),
    username,
    passwordHash: hashPassword(password),
    displayName,
    coachId,
    specialty: "",
    achievements: "",
    styleTagline: "",
    typicalReplyWindow: "",
    createdAt: now,
    updatedAt: now,
  };
  db.accounts.push(account);
  save(db);
  return {
    ok: true,
    account: toPublicAccount(account),
  };
}

export function loginCoach(usernameRaw: string, password: string) {
  const username = normalizeUsername(usernameRaw);
  const db = load();
  const account = db.accounts.find((a) => a.username === username);
  if (!account || !verifyPassword(password, account.passwordHash)) {
    return { ok: false as const, error: "用户名或密码错误" };
  }
  const token = newToken();
  const expiresAt = new Date(Date.now() + 30 * 24 * 3600 * 1000).toISOString();
  db.sessions = db.sessions.filter((s) => s.accountId !== account.id && new Date(s.expiresAt) > new Date());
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
  },
):
  | { ok: true; account: ReturnType<typeof toPublicAccount> }
  | { ok: false; error: string } {
  const db = load();
  const idx = db.accounts.findIndex((a) => a.id === accountId);
  if (idx < 0) return { ok: false, error: "账号不存在" };
  const current = db.accounts[idx];
  const displayName =
    input.displayName != null ? String(input.displayName).trim().slice(0, 40) : current.displayName;
  if (!displayName) return { ok: false, error: "请填写显示名" };
  const intro = normalizeIntroFields({
    specialty: input.specialty != null ? input.specialty : current.specialty,
    achievements: input.achievements != null ? input.achievements : current.achievements,
    styleTagline: input.styleTagline != null ? input.styleTagline : current.styleTagline,
    typicalReplyWindow:
      input.typicalReplyWindow != null ? input.typicalReplyWindow : current.typicalReplyWindow,
  });
  const updated: CoachAccount = {
    ...current,
    ...intro,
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
    updatedAt: pub.updatedAt,
  };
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
    // mark pending student notes as replied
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
  registerCoach({
    username: "nange",
    password,
    displayName: "南哥",
    coachId: "nan_ge",
  });
  // demo inbox sample (local only)
  postLocalMessage({
    coachId: "nan_ge",
    from: "student",
    text: "南哥好，正手老是打薄，麻烦看看这段视频。",
    fromName: "学员示例",
    studentKey: "demo-student",
    studentLabel: "学员示例",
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
