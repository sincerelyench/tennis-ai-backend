#!/usr/bin/env node
/**
 * ZQ-208 · Dry-run win-weight formula on 2026 Wuxi confirmed public chronology.
 *
 * Ratings are approximate mid/post-season published values (live ladder API).
 * Production backfill uses rateLadder pre-match replay; totals here are guidance
 * for the catch-up effect (陈发财 beat 陈燕青 after her four wins).
 *
 * Usage: node deploy/zq-points-ranking/scripts/replay-wuxi-2026-dry.mjs
 */
import {
  matchGain,
  roundPoints,
  WIN_BASE,
  WIN_UPSET,
  WIN_CATCHUP,
  LOSS_BASE,
  LOSS_GAP,
} from "../tests/ladder-points.mjs";

const R = {
  陈燕青: 6.7,
  Ivy: 5.5,
  "Allen Gu": 5.3,
  小猪: 6.0,
  费费: 5.7,
  陈发财: 7.5,
};

/** Chronology from live moments + Elo-era diag (Asia/Shanghai 2026). */
const MATCHES = [
  {
    id: "ms-ivy",
    confirmedAt: "2026-11-13T00:57:00.000Z",
    a: "陈燕青",
    b: "Ivy",
    winner: "A",
  },
  {
    id: "ms-1794543127774-c883c0",
    confirmedAt: "2026-11-13T04:13:10.226Z",
    a: "陈燕青",
    b: "Allen Gu",
    winner: "A",
  },
  {
    id: "ms-1794584009394-d31478",
    confirmedAt: "2026-11-14T03:41:40.910Z",
    a: "陈燕青",
    b: "小猪",
    winner: "A",
  },
  {
    id: "ms-1794678501177-1b9379",
    confirmedAt: "2026-11-15T11:02:57.415Z",
    a: "陈燕青",
    b: "费费",
    winner: "A",
  },
  {
    id: "ms-1794738211387-f8dc44",
    confirmedAt: "2026-11-15T11:30:35.652Z",
    a: "陈燕青",
    b: "陈发财",
    winner: "B",
  },
];

const LIVE_NOW = {
  陈燕青: 129,
  陈发财: 34,
  Ivy: 31,
  "Allen Gu": 30,
  小猪: 30,
  费费: 30,
};

function main() {
  const points = Object.fromEntries(Object.keys(R).map((n) => [n, 0]));
  const career = Object.fromEntries(
    Object.keys(R).map((n) => [n, { wins: 0, losses: 0, streak: 0 }]),
  );
  const log = [];

  for (const m of MATCHES) {
    const ptsA = points[m.a];
    const ptsB = points[m.b];
    const stA = career[m.a];
    const stB = career[m.b];
    const wonA = m.winner === "A";
    const dA = matchGain(R[m.a], R[m.b], wonA ? "win" : "loss", {
      recentLossStreak: stA.streak,
      careerWins: stA.wins,
      careerLosses: stA.losses,
      selfPoints: ptsA,
      oppPoints: ptsB,
    });
    const dB = matchGain(R[m.b], R[m.a], wonA ? "loss" : "win", {
      recentLossStreak: stB.streak,
      careerWins: stB.wins,
      careerLosses: stB.losses,
      selfPoints: ptsB,
      oppPoints: ptsA,
    });
    points[m.a] = roundPoints(points[m.a] + dA);
    points[m.b] = roundPoints(points[m.b] + dB);
    if (wonA) {
      stA.wins += 1;
      stA.streak = 0;
      stB.losses += 1;
      stB.streak += 1;
    } else {
      stB.wins += 1;
      stB.streak = 0;
      stA.losses += 1;
      stA.streak += 1;
    }
    log.push({
      id: m.id,
      confirmedAt: m.confirmedAt,
      pair: `${m.a} vs ${m.b}`,
      winner: m.winner === "A" ? m.a : m.b,
      dA,
      dB,
      after: { ...points },
    });
  }

  const out = {
    constants: { WIN_BASE, WIN_UPSET, WIN_CATCHUP, LOSS_BASE, LOSS_GAP },
    note:
      "Approximate ratings; prod uses rateLadder pre-match. Compare live ×2 totals.",
    liveNow: LIVE_NOW,
    projected: points,
    matches: log,
  };
  console.log(JSON.stringify(out, null, 2));
}

main();
