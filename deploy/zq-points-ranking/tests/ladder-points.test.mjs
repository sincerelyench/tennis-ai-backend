/**
 * ZQ-200 · unit tests for Elo-like ladder points + inject smokes.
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

describe("ladder-points formula", () => {
  it("TS source still documents the MVP formula constants", () => {
    const ts = readFileSync(POINTS_TS, "utf8");
    assert.match(ts, /POINTS_K = 32/);
    assert.match(ts, /POINTS_DIFF_SCALE = 0\.8/);
    assert.match(ts, /\[2\.0, 1000\]/);
    assert.match(ts, /\[5\.0, 2700\]/);
  });

  it("expectedScore is 0.5 when ratings equal", () => {
    assert.equal(mod.expectedScore(4, 4), 0.5);
  });

  it("favorite has E > 0.5", () => {
    const e = mod.expectedScore(5, 3);
    assert.ok(e > 0.5 && e < 1);
  });

  it("upset win yields large positive delta", () => {
    const d = mod.pointsDelta(3, 5, 1);
    assert.ok(d > 20, `expected large gain, got ${d}`);
  });

  it("favorite win yields small positive delta", () => {
    const d = mod.pointsDelta(5, 3, 1);
    assert.ok(d > 0 && d < 10, `expected small gain, got ${d}`);
  });

  it("P_A = 32 * (actual - E)", () => {
    const ra = 4.3;
    const rb = 4.0;
    const e = mod.expectedScore(ra, rb);
    const d = mod.pointsDelta(ra, rb, 1);
    assert.ok(Math.abs(d - 32 * (1 - e)) < 1e-9);
  });

  it("draw uses actual 0.5", () => {
    assert.equal(mod.actualForSideA("draw"), 0.5);
    assert.equal(mod.actualForSideA("A"), 1);
    assert.equal(mod.actualForSideA("B"), 0);
    assert.equal(mod.pointsDelta(4, 4, 0.5), 0);
  });

  it("initial points table + interpolation", () => {
    assert.equal(mod.initialPointsFromSelfLevel(2), 1000);
    assert.equal(mod.initialPointsFromSelfLevel(3), 1400);
    assert.equal(mod.initialPointsFromSelfLevel(5), 2700);
    assert.equal(mod.initialPointsFromSelfLevel(null), 1400);
    assert.equal(mod.initialPointsFromSelfLevel(2.25), 1100);
    assert.equal(mod.initialPointsFromSelfLevel(3.25), 1525);
  });

  it("provisional thresholds by self-level", () => {
    assert.equal(mod.provisionalMatchThreshold(2.5), 5);
    assert.equal(mod.provisionalMatchThreshold(3), 5);
    assert.equal(mod.provisionalMatchThreshold(3.5), 10);
    assert.equal(mod.provisionalMatchThreshold(4), 15);
    assert.equal(mod.isPointsProvisional(4, 3), true);
    assert.equal(mod.isPointsProvisional(5, 3), false);
    assert.equal(mod.isPointsProvisional(9, 3.5), true);
    assert.equal(mod.isPointsProvisional(10, 3.5), false);
  });
});

describe("inject scripts smoke", () => {
  it("inject-auth-points adds helpers", () => {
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
      `export const messages = {\n  en: {\n    friends: {\n      singles: "Singles",\n      doubles: "Doubles",\n    },\n  },\n  zh: {\n    friends: {\n      singles: "单打",\n      doubles: "双打",\n    },\n  },\n};\n`,
    );
    const r = spawnSync("python3", [join(KIT, "scripts/inject-messages-points.py"), file], {
      encoding: "utf8",
    });
    assert.equal(r.status, 0, r.stderr || r.stdout);
    const out = readFileSync(file, "utf8");
    assert.match(out, /metricPoints: "Points"/);
    assert.match(out, /metricPoints: "积分"/);
    assert.match(out, /colRank: "排名"/);
    assert.match(out, /colName: "名字"/);
    assert.match(out, /pointsProvisional: "暂定"/);
    rmSync(dir, { recursive: true, force: true });
  });

  it("inject-friends-points-ui adds dual sortable columns", () => {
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
    assert.match(out, /data-ladder-column-headers/);
    assert.match(out, /data-ladder-points-col/);
    assert.match(out, /data-ladder-rating-col/);
    assert.match(out, /data-ladder-name-actions/);
    assert.match(out, /const ratingLabel = row\.rating\.toFixed\(3\)/);
    assert.doesNotMatch(out, /const ratingLabel = row\.rating\.toFixed\(1\)/);
    assert.match(out, /String\(Math\.round\(pointsValue\)\)/);
    assert.doesNotMatch(out, /pointsValue\.toFixed\(1\)/);
    assert.doesNotMatch(out, /data-ladder-metric-toggle/);
    assert.doesNotMatch(out, /w-\[4\.5rem\] shrink-0" aria-hidden/);
    assert.match(out, /metric: ladderSort/);
    // Idempotent re-run keeps 3dp rating + integer points
    const r2 = spawnSync("python3", [join(KIT, "scripts/inject-friends-points-ui.py"), file], {
      encoding: "utf8",
    });
    assert.equal(r2.status, 0, r2.stderr || r2.stdout);
    const out2 = readFileSync(file, "utf8");
    assert.match(out2, /const ratingLabel = row\.rating\.toFixed\(3\)/);
    assert.match(out2, /String\(Math\.round\(pointsValue\)\)/);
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
    assert.match(out, /ZQ-200d rating-3dp/);
    assert.match(out, /rating: round3\(ratings\[p\.id\]\)/);
    assert.doesNotMatch(out, /rating: round1\(ratings\[p\.id\]\)/);
    const r2 = spawnSync("python3", [join(KIT, "scripts/inject-local-ladder-rating3.py"), file], {
      encoding: "utf8",
    });
    assert.equal(r2.status, 0, r2.stderr || r2.stdout);
    assert.equal((readFileSync(file, "utf8").match(/function round3\(/g) || []).length, 1);
    rmSync(dir, { recursive: true, force: true });
  });
});
