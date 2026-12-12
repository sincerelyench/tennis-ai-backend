#!/usr/bin/env node
/**
 * ZQ-204 · Read-only audit: match score id binding vs same-displayName twins.
 *
 * Usage:
 *   node audit-score-attribution.mjs --auth auth_blob.json --scores match_scores_blob.json
 *
 * Never writes. Exit 0 always unless files missing / JSON invalid (exit 2).
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

function arg(name) {
  const i = process.argv.indexOf(name);
  return i >= 0 ? process.argv[i + 1] : "";
}

function loadJson(path) {
  return JSON.parse(readFileSync(resolve(path), "utf8"));
}

function normName(raw) {
  return String(raw || "")
    .trim()
    .toLowerCase();
}

const authPath = arg("--auth");
const scoresPath = arg("--scores");
if (!authPath || !scoresPath) {
  console.error("Usage: --auth <auth_blob.json> --scores <match_scores_blob.json>");
  process.exit(2);
}

const auth = loadJson(authPath);
const scoresDb = loadJson(scoresPath);
const users = auth.users || auth;
const userList = Array.isArray(users)
  ? users
  : Object.entries(users).map(([phone, u]) => ({ phone, ...(u || {}) }));

const byName = new Map();
for (const u of userList) {
  const phone = String(u.phone || u.id || "").trim();
  const name = String(u.displayName || u.name || "").trim();
  if (!phone || !name) continue;
  const key = normName(name);
  if (!byName.has(key)) byName.set(key, []);
  byName.get(key).push({
    phone,
    displayName: name,
    cityId: u.cityId || "",
    points: u.points ?? null,
  });
}

const twins = [...byName.entries()]
  .filter(([, list]) => list.length > 1)
  .map(([name, list]) => ({ name, accounts: list }));

const scores = Array.isArray(scoresDb.scores) ? scoresDb.scores : [];
const confirmed = scores.filter((s) => s.status === "confirmed");

const rows = confirmed.map((s) => {
  const aName = normName(s.playerA);
  const bName = normName(s.playerB);
  const aTwins = byName.get(aName) || [];
  const bTwins = byName.get(bName) || [];
  const aOk = !s.playerAId || aTwins.some((t) => t.phone === s.playerAId);
  const bOk = !s.playerBId || bTwins.some((t) => t.phone === s.playerBId);
  const aAmbiguous = aTwins.length > 1;
  const bAmbiguous = bTwins.length > 1;
  return {
    id: s.id,
    status: s.status,
    playerA: s.playerA,
    playerB: s.playerB,
    playerAId: s.playerAId || null,
    playerBId: s.playerBId || null,
    hideFromPublicFeed: s.hideFromPublicFeed === true,
    pointsApplied: s.pointsApplied ?? null,
    aAmbiguous,
    bAmbiguous,
    aIdInNameCluster: aOk,
    bIdInNameCluster: bOk,
    risk:
      (aAmbiguous && !s.playerAId) ||
      (bAmbiguous && !s.playerBId) ||
      !aOk ||
      !bOk
        ? "check"
        : "ok",
  };
});

/** Simulate legacy name-based listScoresForUser leak for a phone. */
function legacyNameLeak(phone) {
  const me = userList.find((u) => String(u.phone || u.id) === phone);
  if (!me) return { phone, error: "user not found" };
  const myName = normName(me.displayName || me.name);
  const byId = confirmed.filter(
    (s) =>
      s.submitterPhone === phone ||
      s.opponentPhone === phone ||
      s.playerAId === phone ||
      s.playerBId === phone,
  );
  const byNameOnly = confirmed.filter((s) => {
    const involved =
      s.submitterPhone === phone ||
      s.opponentPhone === phone ||
      s.playerAId === phone ||
      s.playerBId === phone;
    if (involved) return false;
    return normName(s.playerA) === myName || normName(s.playerB) === myName;
  });
  return {
    phone,
    displayName: me.displayName || me.name,
    byIdCount: byId.length,
    legacyNameExtraCount: byNameOnly.length,
    legacyNameExtraIds: byNameOnly.map((s) => s.id),
  };
}

const samplePhones = ["18662147197", "13900000003", "13900000002", "u_ivy"];
const leakSims = samplePhones.map(legacyNameLeak);

const out = {
  mode: "dry-run-audit",
  twinNameClusters: twins,
  confirmedCount: confirmed.length,
  scoreRows: rows,
  leakSims,
  notes: [
    "ZQ-204 fix: listScoresForUser must use phone/id only (see deploy/zq204-yanqing-ladder-miss).",
    "Do not CONFIRM_BACKFILL if 18662147197 points already 129 after v2×2.",
  ],
};

console.log(JSON.stringify(out, null, 2));
