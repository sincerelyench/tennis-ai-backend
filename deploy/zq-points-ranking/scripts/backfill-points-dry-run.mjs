#!/usr/bin/env node
/**
 * ZQ-200 · DRY-RUN only — estimate points from confirmed scores.
 *
 * Does NOT write auth_blob / production DB.
 * Replaying historical matches onto prod points requires 燕青 explicit approval.
 *
 * Usage (on a box that can read scores JSON or with a fixture):
 *   node scripts/backfill-points-dry-run.mjs --scores /path/to/match-scores.json
 *   node scripts/backfill-points-dry-run.mjs --fixture
 */
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  initialPointsFromSelfLevel,
  pointsDelta,
  roundPoints,
  actualForSideA,
} from "../tests/ladder-points.mjs";

const __dirname = dirname(fileURLToPath(import.meta.url));

function parseArgs(argv) {
  const out = { scores: null, fixture: false };
  for (let i = 2; i < argv.length; i++) {
    if (argv[i] === "--scores") out.scores = argv[++i];
    else if (argv[i] === "--fixture") out.fixture = true;
  }
  return out;
}

function fixtureScores() {
  return {
    scores: [
      {
        id: "ms-demo-1",
        status: "confirmed",
        format: "singles",
        playerAId: "p1",
        playerBId: "p2",
        winner: "A",
        confirmedAt: "2026-12-01T00:00:00Z",
      },
      {
        id: "ms-demo-2",
        status: "confirmed",
        format: "singles",
        playerAId: "p2",
        playerBId: "p1",
        winner: "A",
        confirmedAt: "2026-12-02T00:00:00Z",
      },
    ],
  };
}

/** Demo ratings (would come from UTR replay in a real backfill). */
const DEMO_RATING = { p1: 4.2, p2: 3.8 };
const DEMO_LEVEL = { p1: 3.5, p2: 3.0 };

function main() {
  const args = parseArgs(process.argv);
  console.log("ZQ-200 backfill DRY-RUN — no writes");
  let db;
  if (args.fixture) {
    db = fixtureScores();
  } else if (args.scores) {
    db = JSON.parse(readFileSync(args.scores, "utf8"));
  } else {
    console.error("Pass --fixture or --scores <match-scores.json>");
    console.error("Refusing to touch production. Ask 燕青 before any write backfill.");
    process.exit(2);
  }

  const points = {};
  for (const [id, level] of Object.entries(DEMO_LEVEL)) {
    points[id] = initialPointsFromSelfLevel(level);
  }

  const confirmed = (db.scores || [])
    .filter((s) => s.status === "confirmed" && s.playerAId && s.playerBId)
    .slice()
    .sort((a, b) => String(a.confirmedAt || a.createdAt || "").localeCompare(String(b.confirmedAt || b.createdAt || "")));

  const log = [];
  for (const s of confirmed) {
    const a = s.playerAId;
    const b = s.playerBId;
    const ra = DEMO_RATING[a] ?? 4;
    const rb = DEMO_RATING[b] ?? 4;
    const actualA = actualForSideA(s.winner);
    const dA = roundPoints(pointsDelta(ra, rb, actualA));
    const dB = roundPoints(pointsDelta(rb, ra, /** @type {0|0.5|1} */ (1 - actualA)));
    points[a] = roundPoints((points[a] ?? 1400) + dA);
    points[b] = roundPoints((points[b] ?? 1400) + dB);
    log.push({ id: s.id, a, b, dA, dB, pointsA: points[a], pointsB: points[b] });
  }

  console.log(JSON.stringify({ mode: "dry-run", matches: log.length, points, log }, null, 2));
  console.log("\nNo files written. For prod apply of historical points, get 燕青 approval first.");
}

main();
