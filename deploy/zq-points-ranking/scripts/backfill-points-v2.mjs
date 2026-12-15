#!/usr/bin/env node
/**
 * ZQ-200f · Full historical points v2 recompute.
 *
 * Default: dry-run (no writes).
 * Write mode (prod): CONFIRM_BACKFILL=燕青 --write --scores … --auth …
 *
 * Always back up DB first on the server:
 *   bash /opt/tennis-ai/scripts/backup-db.sh /opt/tennis-ai
 *
 * Usage:
 *   node scripts/backfill-points-v2.mjs --fixture
 *   node scripts/backfill-points-v2.mjs --scores match-scores.json --levels levels.json
 *   CONFIRM_BACKFILL=燕青 node scripts/backfill-points-v2.mjs --write \
 *     --scores /opt/tennis-ai/.data/match-scores.json \
 *     --auth /opt/tennis-ai/.data/auth.json
 *
 * Prefer the server TypeScript path (apply-ladder-points replay) when available;
 * this script is a portable JSON replay using demo / provided ratings.
 */
import { readFileSync, writeFileSync, copyFileSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  actualForSideA,
  initialPointsFromSelfLevel,
  matchGain,
  resultFromActual,
  roundPoints,
} from "../tests/ladder-points.mjs";

const __dirname = dirname(fileURLToPath(import.meta.url));

function parseArgs(argv) {
  const out = {
    scores: null,
    auth: null,
    levels: null,
    ratings: null,
    fixture: false,
    write: false,
    out: null,
  };
  for (let i = 2; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--scores") out.scores = argv[++i];
    else if (a === "--auth") out.auth = argv[++i];
    else if (a === "--levels") out.levels = argv[++i];
    else if (a === "--ratings") out.ratings = argv[++i];
    else if (a === "--out") out.out = argv[++i];
    else if (a === "--fixture") out.fixture = true;
    else if (a === "--write") out.write = true;
  }
  return out;
}

function fixtureScores() {
  return {
    scores: [
      {
        id: "ms-1",
        status: "confirmed",
        format: "singles",
        playerAId: "strong",
        playerBId: "weak",
        winner: "A",
        confirmedAt: "2026-11-01T00:00:00Z",
      },
      {
        id: "ms-2",
        status: "confirmed",
        format: "singles",
        playerAId: "weak",
        playerBId: "strong",
        winner: "B",
        confirmedAt: "2026-11-02T00:00:00Z",
      },
      {
        id: "ms-3",
        status: "confirmed",
        format: "singles",
        playerAId: "weak",
        playerBId: "strong",
        winner: "A",
        confirmedAt: "2026-11-03T00:00:00Z",
      },
      {
        id: "ms-4",
        status: "confirmed",
        format: "singles",
        playerAId: "farmer",
        playerBId: "strong",
        winner: "B",
        confirmedAt: "2026-11-04T00:00:00Z",
      },
      {
        id: "ms-5",
        status: "confirmed",
        format: "singles",
        playerAId: "farmer",
        playerBId: "strong",
        winner: "B",
        confirmedAt: "2026-11-05T00:00:00Z",
      },
      {
        id: "ms-6",
        status: "confirmed",
        format: "singles",
        playerAId: "farmer",
        playerBId: "strong",
        winner: "B",
        confirmedAt: "2026-11-06T00:00:00Z",
      },
      {
        id: "ms-7",
        status: "confirmed",
        format: "singles",
        playerAId: "farmer",
        playerBId: "strong",
        winner: "B",
        confirmedAt: "2026-11-07T00:00:00Z",
      },
      {
        id: "ms-8",
        status: "confirmed",
        format: "singles",
        playerAId: "farmer",
        playerBId: "strong",
        winner: "B",
        confirmedAt: "2026-11-08T00:00:00Z",
      },
      {
        id: "ms-9",
        status: "confirmed",
        format: "singles",
        playerAId: "farmer",
        playerBId: "strong",
        winner: "B",
        confirmedAt: "2026-11-09T00:00:00Z",
      },
    ],
  };
}

const FIXTURE_RATING = { strong: 5.0, weak: 3.2, farmer: 3.0 };

function careerState() {
  return { wins: 0, losses: 0, streak: 0, points: 0 };
}

function applyOne(state, selfR, oppR, won, oppPoints = 0) {
  const result = won ? "win" : "loss";
  const gain = matchGain(selfR, oppR, result, {
    recentLossStreak: state.streak,
    careerWins: state.wins,
    careerLosses: state.losses,
    selfPoints: state.points,
    oppPoints,
  });
  state.points = roundPoints(state.points + gain);
  if (won) {
    state.wins += 1;
    state.streak = 0;
  } else {
    state.losses += 1;
    state.streak += 1;
  }
  return gain;
}

function main() {
  const args = parseArgs(process.argv);
  console.log("ZQ-200f points v2 backfill — cumulative replay");

  if (args.write) {
    if (process.env.CONFIRM_BACKFILL !== "燕青") {
      console.error("Refusing --write without CONFIRM_BACKFILL=燕青");
      process.exit(3);
    }
    if (!args.auth) {
      console.error("--write requires --auth <auth.json>");
      process.exit(2);
    }
  }

  let db;
  let ratings = { ...FIXTURE_RATING };
  if (args.fixture) {
    db = fixtureScores();
  } else if (args.scores) {
    db = JSON.parse(readFileSync(args.scores, "utf8"));
  } else {
    console.error("Pass --fixture or --scores <match-scores.json>");
    process.exit(2);
  }
  if (args.ratings) {
    ratings = { ...ratings, ...JSON.parse(readFileSync(args.ratings, "utf8")) };
  }

  const confirmed = (db.scores || [])
    .filter((s) => s.status === "confirmed" && s.playerAId && s.playerBId)
    .slice()
    .sort((a, b) =>
      String(a.confirmedAt || a.createdAt || "").localeCompare(
        String(b.confirmedAt || b.createdAt || ""),
      ),
    );

  /** @type {Record<string, ReturnType<typeof careerState>>} */
  const byId = {};
  const ensure = (id) => {
    if (!byId[id]) byId[id] = careerState();
    return byId[id];
  };

  // Everyone starts at 0 (including known directory ids from auth if present)
  let authDb = null;
  if (args.auth) {
    authDb = JSON.parse(readFileSync(args.auth, "utf8"));
    for (const id of Object.keys(authDb.users || {})) {
      ensure(id);
    }
  }

  const log = [];
  for (const s of confirmed) {
    const a = s.playerAId;
    const b = s.playerBId;
    const ra = ratings[a] ?? 4;
    const rb = ratings[b] ?? 4;
    const actualA = actualForSideA(s.winner);
    const wonA = actualA === 1;
    const wonB = actualA === 0 ? true : actualA === 1 ? false : false;
    // draw: both get draw gain
    const stA = ensure(a);
    const stB = ensure(b);
    let dA;
    let dB;
    const ptsA = stA.points;
    const ptsB = stB.points;
    if (actualA === 0.5) {
      dA = matchGain(ra, rb, "draw", {
        recentLossStreak: stA.streak,
        careerWins: stA.wins,
        careerLosses: stA.losses,
        selfPoints: ptsA,
        oppPoints: ptsB,
      });
      dB = matchGain(rb, ra, "draw", {
        recentLossStreak: stB.streak,
        careerWins: stB.wins,
        careerLosses: stB.losses,
        selfPoints: ptsB,
        oppPoints: ptsA,
      });
      stA.points = roundPoints(stA.points + dA);
      stB.points = roundPoints(stB.points + dB);
    } else {
      // Snapshot pre-match points so B does not see A's already-applied gain.
      dA = applyOne(stA, ra, rb, wonA, ptsB);
      dB = applyOne(stB, rb, ra, !wonA, ptsA);
    }
    log.push({
      id: s.id,
      a,
      b,
      dA,
      dB,
      pointsA: stA.points,
      pointsB: stB.points,
    });
  }

  const points = Object.fromEntries(
    Object.entries(byId).map(([id, st]) => [id, st.points]),
  );

  // Unplayed stay 0
  for (const id of Object.keys(points)) {
    if (!Number.isFinite(points[id])) points[id] = 0;
  }

  const summary = {
    mode: args.write ? "write" : "dry-run",
    version: 2,
    matches: log.length,
    players: Object.keys(points).length,
    points,
    sample: log.slice(0, 8),
    note: "Unplayed = 0; gains ≥ 0; integer totals",
  };
  console.log(JSON.stringify(summary, null, 2));

  if (args.out) {
    writeFileSync(args.out, JSON.stringify(summary, null, 2));
    console.log("wrote", args.out);
  }

  if (args.write && authDb) {
    const stamp = new Date().toISOString().replace(/[:.]/g, "-");
    const bakDir = join(dirname(args.auth), `points-v2-bak-${stamp}`);
    mkdirSync(bakDir, { recursive: true });
    copyFileSync(args.auth, join(bakDir, "auth.json"));
    if (args.scores) copyFileSync(args.scores, join(bakDir, "match-scores.json"));
    console.log("local JSON backup:", bakDir);

    for (const [id, user] of Object.entries(authDb.users || {})) {
      user.points = roundPoints(points[id] ?? 0);
    }
    writeFileSync(args.auth, JSON.stringify(authDb, null, 2) + "\n");
    console.log("Wrote points into", args.auth);
    console.log("Also run Postgres backup: bash /opt/tennis-ai/scripts/backup-db.sh /opt/tennis-ai");
  } else {
    console.log("No files written (dry-run). For prod: CONFIRM_BACKFILL=燕青 --write + DB backup.");
  }
}

main();
