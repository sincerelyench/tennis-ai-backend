#!/usr/bin/env node
/**
 * Seed 南哥 coach_accounts locally (coachId=nan_ge).
 * Password from COACH_SEED_PASSWORD only — never print it.
 */
import path from "path";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(__dirname, "..");
const password = String(process.env.COACH_SEED_PASSWORD || "").trim();
if (!password) {
  console.error("Set COACH_SEED_PASSWORD before seeding.");
  process.exit(1);
}

// Compile-free: call store via tsx if available, else dynamic import after build.
// Prefer running through next's node with a tiny inline using compiled crypto.
async function main() {
  // Use the TypeScript source via node --experimental / transpile: keep seed in plain JS duplicate of hash.
  const { randomBytes, scryptSync } = await import("crypto");
  const { existsSync, mkdirSync, readFileSync, writeFileSync } = await import("fs");

  function hashPassword(pw) {
    const salt = randomBytes(16).toString("hex");
    const hash = scryptSync(pw, salt, 32).toString("hex");
    return `${salt}:${hash}`;
  }
  function newId(prefix) {
    return `${prefix}-${Date.now().toString(36)}-${randomBytes(3).toString("hex")}`;
  }

  const dataDir = process.env.COACH_DATA_DIR || path.join(root, ".data");
  const fp = path.join(dataDir, "coach-admin.json");
  if (!existsSync(dataDir)) mkdirSync(dataDir, { recursive: true });
  let db = {
    accounts: [],
    sessions: [],
    messages: [],
    invites: [],
    feedback: [],
    replyCountByCoach: {},
    incomeCentsByCoach: {},
  };
  if (existsSync(fp)) {
    try {
      db = { ...db, ...JSON.parse(readFileSync(fp, "utf8")) };
    } catch {
      /* keep empty */
    }
  }
  if (db.accounts?.some((a) => a.username === "nange" || a.coachId === "nan_ge")) {
    console.log("seed: nange / nan_ge already present");
    return;
  }
  const now = new Date().toISOString();
  const account = {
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
  db.accounts = db.accounts || [];
  db.accounts.push(account);
  db.messages = db.messages || [];
  db.messages.push({
    id: newId("msg"),
    coachId: "nan_ge",
    text: "南哥好，正手老是打薄，麻烦看看这段视频。",
    at: new Date().toISOString(),
    from: "student",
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
  writeFileSync(fp, JSON.stringify(db, null, 2), "utf8");
  console.log("seed: created nange → coachId nan_ge (password not printed)");
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
