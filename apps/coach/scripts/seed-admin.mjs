#!/usr/bin/env node
/**
 * Seed final admin account from env only.
 * Requires COACH_ADMIN_PASSWORD. Username from COACH_ADMIN_USERNAME (default C YQ).
 * Never prints password.
 */
import path from "path";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(__dirname, "..");
const password = String(process.env.COACH_ADMIN_PASSWORD || "").trim();
const displayName = String(process.env.COACH_ADMIN_USERNAME || "C YQ").trim() || "C YQ";
if (!password) {
  console.error("Set COACH_ADMIN_PASSWORD before seeding admin.");
  process.exit(1);
}

async function main() {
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
  function normalizeUsername(raw) {
    return String(raw || "")
      .trim()
      .toLowerCase()
      .replace(/\s+/g, " ");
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
      /* keep */
    }
  }
  const username = normalizeUsername(displayName);
  if (db.accounts?.some((a) => a.role === "admin" || a.username === username)) {
    console.log("seed: admin already present");
    return;
  }
  const now = new Date().toISOString();
  db.accounts = db.accounts || [];
  db.accounts.push({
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
  });
  writeFileSync(fp, JSON.stringify(db, null, 2), "utf8");
  console.log("seed: admin account created (password not printed)");
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
