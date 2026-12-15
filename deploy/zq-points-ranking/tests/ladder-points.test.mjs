/**
 * ZQ-200f · unit tests for cumulative ladder points v2 + inject smokes.
 * Run: node --test deploy/zq-points-ranking/tests/*.mjs
 */
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { readFileSync, writeFileSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { spawnSync } from "node:child_process";
import * as mod from "./ladder-points.mjs";

const __dirname = dirname(fileURLToPath(import.meta.url));
const KIT = join(__dirname, "..");
const POINTS_TS = join(KIT, "opt-patch/lib/ladder-points.ts");

describe("ladder-points v2 formula", () => {
  it("TS source marks POINTS_VERSION = 2 and win-weight constants", () => {
    const ts = readFileSync(POINTS_TS, "utf8");
    assert.match(ts, /POINTS_VERSION = 2/);
    assert.match(ts, /WIN_BASE = 18/);
    assert.match(ts, /WIN_UPSET = 40/);
    assert.match(ts, /WIN_CATCHUP = 0\.65/);
    assert.match(ts, /LOSS_BASE = 6/);
    assert.match(ts, /LOSS_GAP = 4/);
    assert.doesNotMatch(ts, /POINTS_K = 32/);
  });

  it("unplayed / initial points are always 0 (no 1400 seed)", () => {
    assert.equal(mod.initialPointsFromSelfLevel(2), 0);
    assert.equal(mod.initialPointsFromSelfLevel(3), 0);
    assert.equal(mod.initialPointsFromSelfLevel(5), 0);
    assert.equal(mod.initialPointsFromSelfLevel(null), 0);
  });

  it("lose to stronger opponent still earns some points", () => {
    const d = mod.matchGain(3.5, 5.0, "loss");
    assert.ok(d > 0, `expected >0, got ${d}`);
  });

  it("win vs stronger ≫ loss vs same stronger", () => {
    const win = mod.matchGain(3.5, 5.0, "win");
    const loss = mod.matchGain(3.5, 5.0, "loss");
    assert.ok(win > loss * 1.5, `win ${win} should greatly exceed loss ${loss}`);
  });

  it("beat high-points opponent catch-up approaches their magnitude", () => {
    const fromZero = mod.matchGain(7.5, 6.7, "win", {
      selfPoints: 0,
      oppPoints: 100,
    });
    // ~ WIN_BASE + small upset + 0.65*100 ≈ 80+
    assert.ok(fromZero >= 70, `expected large catch-up, got ${fromZero}`);
    assert.ok(fromZero <= 110, `should stay near opponent magnitude, got ${fromZero}`);
    const alreadyClose = mod.matchGain(7.5, 6.7, "win", {
      selfPoints: 90,
      oppPoints: 100,
    });
    assert.ok(
      alreadyClose < fromZero,
      `close catch-up ${alreadyClose} should be < from-zero ${fromZero}`,
    );
  });

  it("win vs high-points leader ≫ loss to same leader", () => {
    const win = mod.matchGain(5.0, 6.7, "win", { selfPoints: 0, oppPoints: 100 });
    const loss = mod.matchGain(5.0, 6.7, "loss", { selfPoints: 0, oppPoints: 100 });
    assert.ok(win > loss * 4, `win ${win} should dwarf loss ${loss}`);
  });

  it("win vs weaker still has positive floor (accept challenge)", () => {
    const d = mod.matchGain(5.0, 3.2, "win");
    assert.ok(d >= mod.WIN_BASE - 1, `expected ~WIN_BASE, got ${d}`);
  });

  it("lose to much weaker earns ~0", () => {
    const d = mod.matchGain(5.0, 3.0, "loss");
    assert.ok(d <= 1, `expected ~0, got ${d}`);
  });

  it("multi-match cumulative totals rise", () => {
    let pts = 0;
    pts += mod.matchGain(4.0, 4.2, "win");
    pts += mod.matchGain(4.0, 3.8, "win");
    pts += mod.matchGain(4.0, 4.5, "loss");
    assert.ok(pts > 20, `expected cumulative rise, got ${pts}`);
  });

  it("farming losses dampens gains (streak)", () => {
    const first = mod.matchGain(3.0, 5.0, "loss", { recentLossStreak: 0 });
    const later = mod.matchGain(3.0, 5.0, "loss", {
      recentLossStreak: 6,
      careerWins: 0,
      careerLosses: 6,
    });
    assert.ok(later < first, `later ${later} should be < first ${first}`);
    assert.ok(later <= Math.ceil(first / 2), `later ${later} should grow much slower`);
  });

  it("roundPoints is integer", () => {
    assert.equal(mod.roundPoints(12.4), 12);
    assert.equal(mod.roundPoints(12.6), 13);
  });

  it("points provisional always off; rating provisional below 3 matches", () => {
    assert.equal(mod.isPointsProvisional(0, 3), false);
    assert.equal(mod.isPointsProvisional(100, 5), false);
    assert.equal(mod.provisionalMatchThreshold(3), 0);
    assert.equal(mod.ratingProvisionalMatchThreshold(), 3);
    assert.equal(mod.isRatingProvisional(0), true);
    assert.equal(mod.isRatingProvisional(2), true);
    assert.equal(mod.isRatingProvisional(3), false);
    assert.equal(mod.isRatingProvisional(10), false);
  });

  it("points season year uses Asia/Shanghai boundaries", () => {
    // 2025-12-31 23:30 CST = 2025-12-31 15:30Z
    assert.equal(mod.pointsSeasonYear("2025-12-31T15:30:00.000Z"), 2025);
    // 2026-01-01 00:00 CST = 2025-12-31 16:00Z
    assert.equal(mod.pointsSeasonYear("2025-12-31T16:00:00.000Z"), 2026);
    assert.equal(mod.matchInPointsSeason("2026-06-01T12:00:00+08:00", 2026), true);
    assert.equal(mod.matchInPointsSeason("2025-06-01T12:00:00+08:00", 2026), false);
    assert.equal(mod.matchInPointsSeason("2026-03-15", 2026), true);
  });
});

describe("inject scripts smoke", () => {
  it("inject-auth-points adds v2 helpers (0 seed, setUserPoints)", () => {
    const dir = mkdtempSync(join(tmpdir(), "zq-auth-"));
    const file = join(dir, "auth-store.ts");
    writeFileSync(
      file,
      `export type AuthUser = {\n  phone: string;\n  level?: number;\n  /** WeChat mini-program openid when account was created via wx.login. */\n  openid?: string;\n  unionid?: string;\n};\n\nfunction load() { return { users: {} }; }\nfunction save(_db: unknown) {}\nexport function getUser(phone: string): AuthUser | null {\n  return null;\n}\n\nexport type DirectoryUser = { id: string };\n`,
    );
    const r = spawnSync("python3", [join(KIT, "scripts/inject-auth-points.py"), file], {
      encoding: "utf8",
    });
    assert.equal(r.status, 0, r.stderr || r.stdout);
    const out = readFileSync(file, "utf8");
    assert.match(out, /points\?: number/);
    assert.match(out, /applyUserPointsDelta/);
    assert.match(out, /peekUserPoints/);
    assert.match(out, /setUserPoints/);
    assert.match(out, /ZQ-200f points-v2/);
    assert.doesNotMatch(out, /return 1400/);
    assert.doesNotMatch(out, /initialFromLevel/);
    rmSync(dir, { recursive: true, force: true });
  });

  it("inject-auth-points upgrades v1 1400 helpers to v2", () => {
    const dir = mkdtempSync(join(tmpdir(), "zq-auth-v1-"));
    const file = join(dir, "auth-store.ts");
    writeFileSync(
      file,
      `export type AuthUser = {\n  phone: string;\n  /** ZQ-200 · ladder points (积分). Elo-like total; separate from UTR/level.\n   * Missing → treat as initialPointsFromSelfLevel(level) at read time.\n   * Written only after opponent confirms a score that feeds the UTR ladder.\n   */\n  points?: number;\n  openid?: string;\n};\nfunction load(){return{users:{}};} function save(_d:unknown){} function getUser(p:string){return null;}\n\n/** ZQ-200 ladder-points: read stored points (null if never written). */\nexport function peekUserPoints(phone: string | null | undefined): number | null {\n  return null;\n}\nexport function getUserPoints(phone: string | null | undefined): number | null {\n  return peekUserPoints(phone);\n}\nexport function applyUserPointsDelta(phone: string, delta: number, selfLevel?: number | null): number {\n  const table: Array<[number, number]> = [[3, 1400]];\n  function initialFromLevel(lv: number): number { return 1400; }\n  const cur = 1400;\n  const next = Math.round((cur + delta) * 10) / 10;\n  return next;\n}\n\nexport type DirectoryUser = { id: string };\n`,
    );
    const r = spawnSync("python3", [join(KIT, "scripts/inject-auth-points.py"), file], {
      encoding: "utf8",
    });
    assert.equal(r.status, 0, r.stderr || r.stdout);
    const out = readFileSync(file, "utf8");
    assert.match(out, /setUserPoints/);
    assert.doesNotMatch(out, /initialFromLevel/);
    assert.doesNotMatch(out, /return 1400/);
    rmSync(dir, { recursive: true, force: true });
  });

  it("inject-confirm-points hooks confirmScore", () => {
    const dir = mkdtempSync(join(tmpdir(), "zq-ms-"));
    const file = join(dir, "match-scores.ts");
    writeFileSync(
      file,
      `import type { LadderFormat, LadderMatch } from "@/lib/local-ladder";\nimport { userDbLoad, userDbSave } from "@/lib/user-db-sync";\n\nexport function confirmScore(id: string, session: { phone: string }) {\n  const score = { id } as any;\n  score.status = "confirmed";\n  return { ok: true, score };\n}\n`,
    );
    const r = spawnSync("python3", [join(KIT, "scripts/inject-confirm-points.py"), file], {
      encoding: "utf8",
    });
    assert.equal(r.status, 0, r.stderr || r.stdout);
    const out = readFileSync(file, "utf8");
    assert.match(out, /applyLadderPointsAfterConfirm/);
    assert.match(out, /ZQ-200/);
    rmSync(dir, { recursive: true, force: true });
  });

  it("inject-messages-points adds en+zh keys", () => {
    const dir = mkdtempSync(join(tmpdir(), "zq-msg-"));
    const file = join(dir, "messages.ts");
    writeFileSync(
      file,
      `export const messages = {\n  en: {\n    friends: {\n      singles: "Singles",\n      seedOnly: "评分未经比赛证明",\n      doubles: "Doubles",\n    },\n  },\n  zh: {\n    friends: {\n      singles: "单打",\n      seedOnly: "评分未经比赛证明",\n      doubles: "双打",\n    },\n  },\n};\n`,
    );
    const r = spawnSync("python3", [join(KIT, "scripts/inject-messages-points.py"), file], {
      encoding: "utf8",
    });
    assert.equal(r.status, 0, r.stderr || r.stdout);
    const out = readFileSync(file, "utf8");
    assert.match(out, /metricPoints: "Points"/);
    assert.match(out, /metricPoints: "积分"/);
    assert.match(out, /colRank: "排名"/);
    assert.match(out, /pointsProvisional: "暂定"/);
    assert.match(out, /评分暂定 · 需比赛验证/);
    assert.doesNotMatch(out, /评分未经比赛证明/);
    rmSync(dir, { recursive: true, force: true });
  });

  it("inject-friends-points-ui adds dual sortable columns + integer points", () => {
    const dir = mkdtempSync(join(tmpdir(), "zq-fv-"));
    const file = join(dir, "friends-view.tsx");
    writeFileSync(
      file,
      `"use client";
import { useState } from "react";
type LadderFormat = "singles";
type LadderRow = { id: string; name: string; rating: number; played?: boolean; projected?: boolean; rankDelta?: number | null; ratingDelta?: number | null };
const FORMATS: LadderFormat[] = ["singles"];
export function FriendsView() {
  const [format, setFormat] = useState<LadderFormat>("singles");
  const t = (k: string) => k;
  const cn = (...a: unknown[]) => a.filter(Boolean).join(" ");
  const ladder: LadderRow[] = [];
  const introBusy = false;
  const cityId = "";
  const cityReady = true;
  const directoryCount = 0;
  const isSelfLadderRow = () => false;
  const openLadderPlayerDetail = (_r: unknown) => {};
  const challengeLadderRow = (_r: unknown) => {};
  async function refreshLadder() {
    try {
      const q = new URLSearchParams({ format, cityId: cityId || "" });
      const res = await fetch(\`/tennis/api/friends/ladder?\${q}\`, { credentials: "include" });
      if (!res.ok) return;
    } catch {}
  }
  useEffect(() => {
    if (!cityReady) return;
    void refreshLadder();
  }, [format, cityId, cityReady, directoryCount]);
  return (
    <div data-friends-ladder-panel="true" data-ladder={format}>
      <div className="flex gap-2" data-ladder-toggle="true" role="tablist">
        {FORMATS.map((item) => (
          <button key={item} type="button">{item}</button>
        ))}
      </div>
      {ladder.length === 0 ? (
        <p>empty</p>
      ) : (
      <div>
      {ladder.map((row, index) => (
              <LadderRowView
                key={row.id}
                row={row}
                last={index === ladder.length - 1}
                selfRow={isSelfLadderRow(row)}
                busy={introBusy}
                onOpen={() => void openLadderPlayerDetail(row)}
                onChallenge={() => challengeLadderRow(row)}
              />
            ))}
      </div>
      )}
    </div>
  );
}
function useEffect(_fn: () => void, _deps: unknown[]) {}
function LadderRowView({
  row,
  last,
  selfRow,
  busy,
  onOpen,
  onChallenge,
}: {
  row: LadderRow & { rankDelta?: number | null; ratingDelta?: number | null };
  last: boolean;
  selfRow: boolean;
  busy: boolean;
  onOpen: () => void;
  onChallenge: () => void;
}) {
  const { t } = { t: (k: string) => k };
  const unplayed = !row.played;
  const unprovenNote = t("friends.seedOnly");
  // Plain numeric rating (no trailing ?); unplayed → small caption under score.
  const ratingLabel = row.rating.toFixed(1);
  return (
    <div data-ladder-row={row.id} className="flex items-start gap-3 px-4 py-3">
      <div className="min-w-0 flex-1">
        <div className="flex items-start justify-between gap-2">
          <button type="button" onClick={onOpen}>{row.name}</button>
            <div
              className="flex shrink-0 flex-col items-end gap-0.5"
              data-ladder-rating-block={unplayed ? "unproven" : "tested"}
            >
              <p
                className="text-sm font-bold tabular-nums text-foreground"
                data-ladder-rating={row.rating}
                data-ladder-rating-display={ratingLabel}
                data-ladder-untested={unplayed ? "true" : "false"}
                data-ladder-projected={!unplayed && row.projected ? "true" : "false"}
                aria-label={unplayed ? \`\${ratingLabel} · \${unprovenNote}\` : ratingLabel}
              >
                {ratingLabel}
              </p>
              {unplayed ? (
                <p
                  className="max-w-[8.5rem] text-right text-[10px] font-normal leading-snug text-muted-foreground"
                  data-ladder-untested-hint="true"
                  data-ladder-unproven-note="true"
                >
                  {unprovenNote}
                </p>
              ) : null}
            </div>
        </div>
      </div>
      {selfRow ? (
        <span
          className="shrink-0 rounded-md bg-muted px-2 py-1 text-[11px] font-medium text-muted-foreground"
          data-ladder-self-badge="true"
        >
          you
        </span>
      ) : (
        <button type="button" disabled={busy} onClick={onChallenge}>go</button>
      )}
    </div>
  );
}
`,
    );
    const r = spawnSync("python3", [join(KIT, "scripts/inject-friends-points-ui.py"), file], {
      encoding: "utf8",
    });
    assert.equal(r.status, 0, r.stderr || r.stdout);
    const out = readFileSync(file, "utf8");
    assert.match(out, /ladderSort/);
    assert.match(out, /data-ladder-four-cols/);
    assert.match(out, /data-ladder-points-col/);
    assert.match(out, /String\(Math\.round\(pointsValue\)\)/);
    assert.match(out, /const ratingLabel = row\.rating\.toFixed\(3\)/);
    assert.doesNotMatch(out, /data-ladder-metric-toggle/);
    assert.doesNotMatch(out, /data-ladder-points-provisional/);
    assert.doesNotMatch(out, /provisionalNote/);
    assert.match(out, /data-ladder-rating-provisional/);
    assert.match(out, /ratingProvisionalNote/);
    assert.match(out, /data-ladder-unproven-note/);
    rmSync(dir, { recursive: true, force: true });
  });

  it("inject-local-ladder-rating3 publishes rating with round3", () => {
    const dir = mkdtempSync(join(tmpdir(), "zq-ll-"));
    const file = join(dir, "local-ladder.ts");
    writeFileSync(
      file,
      `export function utrSeedFromSelfLevel(selfLevel: number): number {
  return round1(selfLevel * 2.15);
}

function round1(x: number): number {
  return Math.round(x * 10) / 10;
}

export function rateLadder(players: { id: string; name: string; ntrp: number }[]) {
  const ratings: Record<string, number> = {};
  const rows = players.map((p) => ({
      ...p,
      rank: 0,
      rating: round1(ratings[p.id]),
      seed: utrSeedFromSelfLevel(p.ntrp),
      wins: 0,
      losses: 0,
      played: false,
  }));
  return rows;
}
`,
    );
    const r = spawnSync("python3", [join(KIT, "scripts/inject-local-ladder-rating3.py"), file], {
      encoding: "utf8",
    });
    assert.equal(r.status, 0, r.stderr || r.stdout);
    const out = readFileSync(file, "utf8");
    assert.match(out, /function round3\(/);
    assert.match(out, /rating: round3\(ratings\[p\.id\]\)/);
    rmSync(dir, { recursive: true, force: true });
  });
});
