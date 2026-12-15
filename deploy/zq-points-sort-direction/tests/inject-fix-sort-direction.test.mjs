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

  it("adds ladderSortDir, toggles, order param, upgrades optimistic", () => {
    const fv = path.join(tmp, "friends-view.tsx");
    fs.writeFileSync(fv, fixtureFriendsView(true));
    runPy(UI_SCRIPT, [fv]);
    const out = fs.readFileSync(fv, "utf8");
    assert.match(out, /ladderSortDir/);
    assert.match(out, /ZQ-210 ladderSortDir/);
    assert.match(out, /order: ladderSortDir/);
    assert.match(out, /ZQ-210 optimistic-sort-direction/);
    assert.match(out, /ladderSortDir === "asc" \? " ↑"/);
    assert.match(out, /setLadderSortDir\(\(d\) =>/);
    assert.match(out, /\[ladderSort, ladderSortDir\]/);
    assert.match(out, /ladderSortDir, directoryCount|ladderSort, ladderSortDir/);
    // legacy mark replaced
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
    assert.match(out, /order: ladderSortDir/);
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
  it("asc points puts low first; desc high first", () => {
    const rows = [
      { name: "燕青", points: 88, rating: 6.75 },
      { name: "发财", points: 77, rating: 7.63 },
      { name: "Allen", points: 11, rating: 5.28 },
    ];
    const sort = (dir) => {
      const dirMul = dir === "asc" ? 1 : -1;
      return rows
        .slice()
        .sort(
          (a, b) =>
            dirMul * (a.points - b.points) || a.name.localeCompare(b.name),
        )
        .map((r) => r.name);
    };
    assert.deepEqual(sort("desc"), ["燕青", "发财", "Allen"]);
    assert.deepEqual(sort("asc"), ["Allen", "发财", "燕青"]);
  });

  it("asc rating puts low first", () => {
    const rows = [
      { name: "发财", rating: 7.63 },
      { name: "燕青", rating: 6.75 },
      { name: "Allen", rating: 5.28 },
    ];
    const dirMul = 1;
    const names = rows
      .slice()
      .sort(
        (a, b) =>
          dirMul * (a.rating - b.rating) || a.name.localeCompare(b.name),
      )
      .map((r) => r.name);
    assert.deepEqual(names, ["Allen", "燕青", "发财"]);
  });
});
