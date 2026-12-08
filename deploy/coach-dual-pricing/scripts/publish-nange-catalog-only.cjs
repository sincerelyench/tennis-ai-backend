/**
 * ZQ-190: Publish 南哥 to coach-publish catalog only.
 * Does NOT create/modify auth users (no invent login). No fabricated tournament bio.
 *
 * Usage on server (cwd /opt/tennis-ai):
 *   node /path/to/publish-nange-catalog-only.cjs [--dry-run]
 */
"use strict";

const fs = require("fs");
const path = require("path");

const ROOT = process.env.TENNIS_ROOT || process.cwd();
const DRY = process.argv.includes("--dry-run");
const SCRIPT_DIR = __dirname;
const COACH_ID = "nan_ge";
const DISPLAY_NAME = "南哥";

function loadBio() {
  const candidates = [
    path.join(SCRIPT_DIR, "nange-bio.json"),
    path.join(ROOT, "scripts", "nange-bio.json"),
  ];
  for (const fp of candidates) {
    try {
      const raw = JSON.parse(fs.readFileSync(fp, "utf8"));
      const tags = Array.isArray(raw.certTags) ? raw.certTags.map(String) : ["待补全"];
      const ach = Array.isArray(raw.achievements)
        ? raw.achievements.map(String)
        : ["待补全"];
      return {
        specialty: tags.join("\n"),
        achievements: ach.join("\n"),
        styleTagline: tags.join(" · "),
        typicalReplyWindow: String(raw.typicalReplyWindow || "一般 24 小时内回复").trim(),
        path: fp,
      };
    } catch {
      /* next */
    }
  }
  return {
    specialty: "待补全",
    achievements: "待补全（燕青提供原文后再写，勿编造成绩）",
    styleTagline: "待补全",
    typicalReplyWindow: "一般 24 小时内回复",
    path: "(fallback)",
  };
}

function loadJson(fp, fallback) {
  try {
    return JSON.parse(fs.readFileSync(fp, "utf8"));
  } catch {
    return fallback;
  }
}

function writeJson(fp, data) {
  if (DRY) return;
  fs.mkdirSync(path.dirname(fp), { recursive: true });
  fs.writeFileSync(fp, JSON.stringify(data, null, 2) + "\n", "utf8");
}

function main() {
  const now = new Date().toISOString();
  const bio = loadBio();
  const pubPaths = [
    path.join(ROOT, ".data", "coach-publish.json"),
    path.join(ROOT, "data", "coach-publish.json"),
  ];
  const dataDir = String(process.env.TENNIS_DATA_DIR || "").trim();
  if (dataDir) pubPaths.push(path.join(dataDir, "coach-publish.json"));

  const written = [];
  for (const pubPath of [...new Set(pubPaths.map((p) => path.resolve(p)))]) {
    const pub = loadJson(pubPath, {});
    const existing = pub[COACH_ID] && typeof pub[COACH_ID] === "object" ? pub[COACH_ID] : {};
    const keepSpecialty = String(existing.specialty || "").trim() && String(existing.specialty || "").trim() !== "待补全";
    const keepAchievements = String(existing.achievements || "").trim() && !String(existing.achievements || "").startsWith("待补全");
    pub[COACH_ID] = {
      ...existing,
      coachId: COACH_ID,
      displayName: DISPLAY_NAME,
      styleTagline: keepSpecialty ? (existing.styleTagline || bio.styleTagline) : bio.styleTagline,
      specialty: keepSpecialty ? existing.specialty : bio.specialty,
      achievements: keepAchievements ? existing.achievements : (String(bio.achievements || "").startsWith("待补全") ? (existing.achievements || "") : bio.achievements),
      typicalReplyWindow: bio.typicalReplyWindow || existing.typicalReplyWindow || "一般 24 小时内回复",
      status: "published",
      trainJob: existing.trainJob || {
        id: `train_${COACH_ID}`,
        status: "ready",
        startedAt: now,
        readyAt: now,
        progress: 100,
        note: "ZQ-190 catalog upsert nan_ge (no auth user)",
      },
      submittedAt: existing.submittedAt || now,
      publishedAt: existing.publishedAt || now,
      rejectedReason: null,
      libraryStrokeCount: Math.max(0, Number(existing.libraryStrokeCount || 0)),
      updatedAt: now,
      // Explicit null — do not invent ownerPhone / auth binding.
      ownerPhone: existing.ownerPhone || null,
    };
    writeJson(pubPath, pub);
    written.push(pubPath);
  }

  process.stdout.write(
    JSON.stringify(
      {
        ok: true,
        dryRun: DRY,
        coachId: COACH_ID,
        displayName: DISPLAY_NAME,
        authUserCreated: false,
        ownerPhone: null,
        specialty: bio.specialty,
        achievements: bio.achievements,
        bioSource: bio.path,
        publishPaths: written,
        note: "Catalog only. Ask Yanqing for phone/username before seeding coach login.",
      },
      null,
      2,
    ) + "\n",
  );
}

main();
