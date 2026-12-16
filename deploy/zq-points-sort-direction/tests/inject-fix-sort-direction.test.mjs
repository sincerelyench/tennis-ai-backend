/**
 * ZQ-210 · inject sort-direction UI + API against fixtures (no live /opt).
 */
import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const KIT = path.resolve(__dirname, "..");
const UI_SCRIPT = path.join(KIT, "scripts", "inject-fix-sort-direction-ui.py");
const API_SCRIPT = path.join(KIT, "scripts", "inject-fix-sort-direction-api.py");

function runPy(script, args) {
  const r = spawnSync("python3", [script, ...args], { encoding: "utf-8" });
  if (r.status !== 0) {
    throw new Error(`inject failed (${script}): ${r.stdout}\n${r.stderr}`);
  }
  return r.stdout;
}

const HEADER = `
        <div data-ladder-column-headers="true" data-ladder-four-cols="true" role="row">
          <button
            type="button"
            role="columnheader"
            aria-sort={ladderSort === "points" ? "descending" : "none"}
            data-ladder-sort="points"
            data-ladder-sort-active={ladderSort === "points" ? "true" : undefined}
            onClick={() => setLadderSort("points")}
            className={cn(
              "w-[4.25rem] shrink-0 text-right",
              ladderSort === "points" ? "text-primary" : "hover:text-foreground",
            )}
          >
            {t("friends.metricPoints")}{ladderSort === "points" ? " ↓" : ""}
          </button>
          <button
            type="button"
            role="columnheader"
            aria-sort={ladderSort === "rating" ? "descending" : "none"}
            data-ladder-sort="rating"
            data-ladder-sort-active={ladderSort === "rating" ? "true" : undefined}
            onClick={() => setLadderSort("rating")}
            className={cn(
              "w-[3.5rem] shrink-0 text-right",
              ladderSort === "rating" ? "text-primary" : "hover:text-foreground",
            )}
          >
            {t("friends.metricRating")}{ladderSort === "rating" ? " ↓" : ""}
          </button>
        </div>
`;

function fixtureFriendsView(withOptimistic209 = true) {
  const optimistic = withOptimistic209
    ? `
  // ZQ-209 optimistic-column-sort: re-sort whole table immediately on 积分/评分 header click
  useEffect(() => {
    setLadderRows((prev) => {
      if (!Array.isArray(prev) || prev.length === 0) return prev;
      const pts = (r) => Number(r.points) || 0;
      const sorted = prev.slice().sort((a, b) => {
        if (ladderSort === "points") {
          const dp = pts(b) - pts(a);
          if (dp !== 0) return dp;
          return String(a.name || "").localeCompare(String(b.name || ""));
        }
        const dr = (Number(b.rating) || 0) - (Number(a.rating) || 0);
        if (dr !== 0) return dr;
        return String(a.name || "").localeCompare(String(b.name || ""));
      });
      return sorted.map((r, i) => ({
        ...r,
        rank: i + 1,
        rankDelta: null,
        ratingDelta: null,
      }));
    });
  }, [ladderSort]);
`
    : "";
  return `import { useEffect, useState, useRef } from "react";

export function FriendsView() {
  const [format, setFormat] = useState("singles");
  const [ladderSort, setLadderSort] = useState("points");
  // ZQ-209: track whether the SSR-seed defer already ran (one-shot only)
  const ladderSsrDeferDoneRef = useRef(false);
  const [ladderRows, setLadderRows] = useState([]);
  const cityReady = true;
  const cityId = "wuxi";
  const initialLadderRows = [{ id: "a", name: "A", points: 88, rating: 6.75 }];

  async function refreshLadder() {
    // ZQ-200b: metric follows column sort (default points)
    const q = new URLSearchParams({
      format,
      cityId: cityId || "",
      metric: ladderSort,
    });
    await fetch(\`/tennis/api/friends/ladder?\${q}\`);
  }

  useEffect(() => {
    if (!cityReady) return;
    // ZQ-209 one-shot-ssr-defer: defer ONLY the first paint when SSR seeded.
    const seeded =
      Array.isArray(initialLadderRows) && initialLadderRows.length > 0;
    const firstPaint = !ladderSsrDeferDoneRef.current;
    if (seeded && firstPaint) {
      ladderSsrDeferDoneRef.current = true;
      const t = window.setTimeout(() => {
        void refreshLadder();
      }, 2500);
      return () => window.clearTimeout(t);
    }
    ladderSsrDeferDoneRef.current = true;
    void refreshLadder();
  }, [format, cityId, cityReady, ladderSort]);
${optimistic}
  return (${HEADER});
}
`;
}

function fixtureRoute() {
  return `import { json } from "@/lib/auth-http";
import {
  getCachedLadderResponse,
  ladderCacheKey,
  setCachedLadderResponse,
} from "@/lib/ladder-response-cache";

function parseMetric(raw: string | null): "rating" | "points" {
  // ZQ-200b: default 积分降序; UI shows both columns and sorts via this param.
  const v = String(raw || "points").trim().toLowerCase();
  if (v === "rating" || v === "utr" || v === "评分" || v === "score") return "rating";
  return "points";
}

/**
 * GET /api/friends/ladder?cityId=&format=singles|womens_singles&metric=points|rating
 */
export async function GET(request: Request) {
  const url = new URL(request.url);
  const cityId = (url.searchParams.get("cityId") || "").trim() || null;
  const fmt = "singles";
  const metric = parseMetric(url.searchParams.get("metric"));
  const selfKey = "guest";
  const cacheKey = ladderCacheKey({
    format: fmt,
    metric,
    cityId: cityId || "",
    selfKey,
  });
  const cached = getCachedLadderResponse(cacheKey);
  if (cached) return json(request, cached);

  let rows = [
    { name: "A", points: 88, rating: 6.75, rank: 1, rankDelta: null, ratingDelta: null },
    { name: "B", points: 11, rating: 7.63, rank: 2, rankDelta: null, ratingDelta: null },
  ];

  if (metric === "points") {
    rows = rows
      .slice()
      .sort((a, b) => b.points - a.points || a.name.localeCompare(b.name))
      .map((r, i) => ({ ...r, rank: i + 1, rankDelta: null, ratingDelta: null }));
  }

  const body = {
    ok: true,
    format: fmt,
    ratingFormat: fmt,
    metric,
    cityId: cityId || "",
    rows,
    cache: "miss" as const,
  };
  setCachedLadderResponse(cacheKey, { ...body, cache: "hit" });
  return json(request, body);
}
`;
}

function fixtureCache() {
  return `/**
 * ZQ-206 · Process-local cache for GET /api/friends/ladder.
 */

export function ladderCacheKey(parts: {
  format: string;
  metric: string;
  cityId: string;
  /** guest | phone — session may inject self into roster */
  selfKey: string;
}): string {
  return \`\${parts.format}|\${parts.metric}|\${parts.cityId}|\${parts.selfKey}\`;
}

export function getCachedLadderResponse(key: string): unknown | null {
  return null;
}
export function setCachedLadderResponse(key: string, body: unknown): void {}
`;
}

describe("ZQ-210 sort-direction UI inject", () => {
  let tmp;
  before(() => {
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), "zq210-ui-"));
  });
  after(() => {
    fs.rmSync(tmp, { recursive: true, force: true });
  });

  it("adds ladderSortDir, sync onClick, layout effect, order param", () => {
    const fv = path.join(tmp, "friends-view.tsx");
    fs.writeFileSync(fv, fixtureFriendsView(true));
    runPy(UI_SCRIPT, [fv]);
    const out = fs.readFileSync(fv, "utf8");
    assert.match(out, /ladderSortDir/);
    assert.match(out, /ZQ-210 ladderSortDir/);
    assert.match(out, /order: ladderSortDir/);
    assert.match(out, /ZQ-210 optimistic-sort-direction/);
    assert.match(out, /ZQ-210 sync-onclick-sort/);
    assert.match(out, /sortLadderRowsByMetric/);
    assert.match(out, /useLayoutEffect/);
    assert.match(out, /ladderSortDir === "asc" \? " ↑"/);
    assert.match(out, /\[ladderSort, ladderSortDir\]/);
    assert.match(out, /ladderSortDir, directoryCount|ladderSort, ladderSortDir/);
    assert.doesNotMatch(out, /ZQ-209 optimistic-column-sort/);
  });

  it("is idempotent", () => {
    const fv = path.join(tmp, "friends-view-idem.tsx");
    fs.writeFileSync(fv, fixtureFriendsView(true));
    runPy(UI_SCRIPT, [fv]);
    const once = fs.readFileSync(fv, "utf8");
    runPy(UI_SCRIPT, [fv]);
    const twice = fs.readFileSync(fv, "utf8");
    assert.equal(once, twice);
  });

  it("works without prior ZQ-209 optimistic (still injects)", () => {
    const fv = path.join(tmp, "friends-view-no-opt.tsx");
    fs.writeFileSync(fv, fixtureFriendsView(false));
    runPy(UI_SCRIPT, [fv]);
    const out = fs.readFileSync(fv, "utf8");
    assert.match(out, /ZQ-210 optimistic-sort-direction/);
    assert.match(out, /ZQ-210 sync-onclick-sort/);
    assert.match(out, /order: ladderSortDir/);
  });

  it("upgrades prior ZQ-210 useEffect optimistic to sync+layout", () => {
    const fv = path.join(tmp, "friends-view-upgrade.tsx");
    fs.writeFileSync(fv, fixtureFriendsView(true));
    runPy(UI_SCRIPT, [fv]);
    // Simulate older #204 tip: useEffect optimistic + toggle without sync helper
    let out = fs.readFileSync(fv, "utf8");
    out = out.replace(
      /\/\/ ZQ-210 optimistic-sort-direction:[\s\S]*?\}, \[ladderSort, ladderSortDir\]\);/,
      `// ZQ-210 optimistic-sort-direction: re-sort whole table immediately on metric/dir change
  useEffect(() => {
    setLadderRows((prev) => prev);
  }, [ladderSort, ladderSortDir]);`,
    );
    // strip helper + sync marks to force re-inject paths
    out = out.replace(/\n  \/\/ ZQ-210 sortLadderRowsByMetric:[\s\S]*?\n  \}\n/, "\n");
    out = out.replace(/ZQ-210 sync-onclick-sort/g, "ZQ-210 old-toggle");
    fs.writeFileSync(fv, out);
    runPy(UI_SCRIPT, [fv]);
    const upgraded = fs.readFileSync(fv, "utf8");
    assert.match(upgraded, /useLayoutEffect/);
    assert.match(upgraded, /ZQ-210 sync-onclick-sort/);
    assert.match(upgraded, /sortLadderRowsByMetric/);
  });

  it("rewrites self-inject display useMemo to respect ladderSortDir", () => {
    const fv = path.join(tmp, "friends-view-display.tsx");
    const src = `import { useEffect, useState, useRef, useMemo } from "react";

export function FriendsView() {
  const [format, setFormat] = useState("singles");
  const [ladderSort, setLadderSort] = useState("points");
  const ladderSsrDeferDoneRef = useRef(false);
  const [ladderRows, setLadderRows] = useState([]);
  const cityReady = true;
  const cityId = "wuxi";
  const initialLadderRows = [{ id: "a", name: "A", points: 88, rating: 6.75 }];
  const [ladderFromApi, setLadderFromApi] = useState(true);
  const clientLadder = [{ name: "local", points: 0, rating: 9 }];
  const selfName = "燕青";
  const selfLevel = 3.5;
  const session = { displayName: "燕青", phone: "138" };

  async function refreshLadder() {
    const q = new URLSearchParams({
      format,
      cityId: cityId || "",
      metric: ladderSort,
    });
    await fetch(\`/tennis/api/friends/ladder?\${q}\`);
  }

  useEffect(() => {
    if (!cityReady) return;
    const seeded = Array.isArray(initialLadderRows) && initialLadderRows.length > 0;
    const firstPaint = !ladderSsrDeferDoneRef.current;
    if (seeded && firstPaint) {
      ladderSsrDeferDoneRef.current = true;
      const t = window.setTimeout(() => { void refreshLadder(); }, 2500);
      return () => window.clearTimeout(t);
    }
    ladderSsrDeferDoneRef.current = true;
    void refreshLadder();
  }, [format, cityId, cityReady, ladderSort]);

  // ZQ-209 optimistic-column-sort: re-sort whole table immediately on 积分/评分 header click
  useEffect(() => {
    setLadderRows((prev) => prev);
  }, [ladderSort]);

  const ladder = useMemo(() => {
    if (!ladderFromApi) return clientLadder;
    const name = selfName.trim() || String(session.displayName || "").trim();
    if (!name || !cityId) return ladderRows;
    const selfId = session.phone || \`self:\${name}\`;
    if (ladderRows.some((r) => r.id === selfId || r.name === name)) return ladderRows;
    const seed = 6.5;
    const merged = [
      ...ladderRows,
      {
        id: selfId,
        name,
        cityId,
        placeKey: "",
        strokes: [],
        rank: 0,
        rating: seed,
        seed,
        wins: 0,
        losses: 0,
        played: false,
        qualifiedMatches: 0,
        projected: true,
        ntrp: selfLevel,
        lastOpponentName: "",
        lastResult: undefined,
      },
    ];
    merged.sort((a, b) => b.rating - a.rating || a.name.localeCompare(b.name));
    merged.forEach((r, i) => {
      r.rank = i + 1;
    });
    return merged;
  }, [
    ladderFromApi,
    ladderRows,
    clientLadder,
    selfName,
    session.displayName,
    session.phone,
    cityId,
    selfLevel,
  ]);

  return (${HEADER});
}
`;
    fs.writeFileSync(fv, src);
    runPy(UI_SCRIPT, [fv]);
    const out = fs.readFileSync(fv, "utf8");
    assert.match(out, /ZQ-210 display-sort-respect-dir/);
    assert.match(out, /applyLadderDir/);
    assert.match(out, /return applyLadderDir\(merged\)/);
    assert.match(out, /return applyLadderDir\(clientLadder\)/);
    assert.match(out, /return applyLadderDir\(ladderRows\)/);
    assert.doesNotMatch(out, /b\.rating - a\.rating/);
    assert.match(out, /ladderSort, ladderSortDir/);
    // idempotent
    runPy(UI_SCRIPT, [fv]);
    assert.equal(out, fs.readFileSync(fv, "utf8"));
  });
});

describe("ZQ-210 sort-direction API inject", () => {
  let tmp;
  before(() => {
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), "zq210-api-"));
  });
  after(() => {
    fs.rmSync(tmp, { recursive: true, force: true });
  });

  it("adds parseOrder, dirMul sort, order in cache key + body", () => {
    const root = path.join(tmp, "app-root");
    fs.mkdirSync(path.join(root, "app/api/friends/ladder"), { recursive: true });
    fs.mkdirSync(path.join(root, "lib"), { recursive: true });
    fs.writeFileSync(
      path.join(root, "app/api/friends/ladder/route.ts"),
      fixtureRoute(),
    );
    fs.writeFileSync(path.join(root, "lib/ladder-response-cache.ts"), fixtureCache());
    runPy(API_SCRIPT, [root]);
    const route = fs.readFileSync(
      path.join(root, "app/api/friends/ladder/route.ts"),
      "utf8",
    );
    const cache = fs.readFileSync(
      path.join(root, "lib/ladder-response-cache.ts"),
      "utf8",
    );
    assert.match(route, /function parseOrder/);
    assert.match(route, /dirMul/);
    assert.match(route, /const order = parseOrder/);
    assert.match(route, /order,/);
    assert.match(cache, /order\?:/);
    assert.match(cache, /parts\.order/);
  });

  it("is idempotent on route+cache", () => {
    const root = path.join(tmp, "app-root-idem");
    fs.mkdirSync(path.join(root, "app/api/friends/ladder"), { recursive: true });
    fs.mkdirSync(path.join(root, "lib"), { recursive: true });
    fs.writeFileSync(
      path.join(root, "app/api/friends/ladder/route.ts"),
      fixtureRoute(),
    );
    fs.writeFileSync(path.join(root, "lib/ladder-response-cache.ts"), fixtureCache());
    runPy(API_SCRIPT, [root]);
    const onceR = fs.readFileSync(
      path.join(root, "app/api/friends/ladder/route.ts"),
      "utf8",
    );
    const onceC = fs.readFileSync(
      path.join(root, "lib/ladder-response-cache.ts"),
      "utf8",
    );
    runPy(API_SCRIPT, [root]);
    const twiceR = fs.readFileSync(
      path.join(root, "app/api/friends/ladder/route.ts"),
      "utf8",
    );
    const twiceC = fs.readFileSync(
      path.join(root, "lib/ladder-response-cache.ts"),
      "utf8",
    );
    assert.equal(onceR, twiceR);
    assert.equal(onceC, twiceC);
  });
});

describe("ZQ-210 sort comparator unit", () => {
  function sortRows(rows, metric, dir) {
    const dirMul = dir === "asc" ? 1 : -1;
    const pts = (r) => Number(r.points) || 0;
    const rat = (r) => Number(r.rating) || 0;
    return rows
      .slice()
      .sort((a, b) => {
        if (metric === "points") {
          const dp = dirMul * (pts(a) - pts(b));
          if (dp !== 0) return dp;
          const dr = dirMul * (rat(a) - rat(b));
          if (dr !== 0) return dr;
          return String(a.name || "").localeCompare(String(b.name || ""));
        }
        const dr = dirMul * (rat(a) - rat(b));
        if (dr !== 0) return dr;
        const dp = dirMul * (pts(a) - pts(b));
        if (dp !== 0) return dp;
        return String(a.name || "").localeCompare(String(b.name || ""));
      });
  }

  it("asc points puts low first; desc high first", () => {
    const rows = [
      { name: "燕青", points: 88, rating: 6.75 },
      { name: "发财", points: 77, rating: 7.63 },
      { name: "Allen", points: 11, rating: 5.28 },
    ];
    assert.deepEqual(
      sortRows(rows, "points", "desc").map((r) => r.name),
      ["燕青", "发财", "Allen"],
    );
    assert.deepEqual(
      sortRows(rows, "points", "asc").map((r) => r.name),
      ["Allen", "发财", "燕青"],
    );
  });

  it("asc rating puts low first", () => {
    const rows = [
      { name: "发财", points: 77, rating: 7.63 },
      { name: "燕青", points: 89, rating: 6.75 },
      { name: "Allen", points: 11, rating: 5.28 },
    ];
    assert.deepEqual(
      sortRows(rows, "rating", "asc").map((r) => r.name),
      ["Allen", "燕青", "发财"],
    );
  });

  it("equal points tie-break by rating in same direction", () => {
    const rows = [
      { name: "A", points: 11, rating: 5.28 },
      { name: "B", points: 11, rating: 6.168 },
      { name: "C", points: 11, rating: 5.487 },
    ];
    assert.deepEqual(
      sortRows(rows, "points", "desc").map((r) => r.name),
      ["B", "C", "A"],
    );
  });
});
