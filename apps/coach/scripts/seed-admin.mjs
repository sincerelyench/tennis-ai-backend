#!/usr/bin/env node
/**
 * Seed / repair final admin account from env only.
 * Requires COACH_ADMIN_PASSWORD. Username from COACH_ADMIN_USERNAME (default CYQ).
 * "C YQ" normalizes to the same login key as CYQ (spaces stripped).
 * Never prints password.
 */
import path from "path";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(__dirname, "..");
const password = String(process.env.COACH_ADMIN_PASSWORD || "").trim();
const displayName =
  String(process.env.COACH_ADMIN_USERNAME || "CYQ").trim().replace(/\s+/g, "") || "CYQ";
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
      .replace(/\s+/g, "");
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
  db.accounts = db.accounts || [];
  const username = normalizeUsername(displayName);
  const now = new Date().toISOString();

  // Free canonical username if a non-admin occupied it (e.g. coach signup cyq).
  for (let i = 0; i < db.accounts.length; i++) {
    const a = db.accounts[i];
    if (a.role === "admin") continue;
    if (normalizeUsername(a.username) !== username) continue;
    db.accounts[i] = {
      ...a,
      username: normalizeUsername(`${a.username}_coach`) || `coach_${String(a.id || "").slice(-6)}`,
      updatedAt: now,
    };
  }

  const adminIdx = db.accounts.findIndex((a) => a.role === "admin");
  if (adminIdx >= 0) {
    const current = db.accounts[adminIdx];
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
    writeFileSync(fp, JSON.stringify(db, null, 2), "utf8");
    console.log("seed: admin account repaired (password not printed)");
    return;
  }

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
