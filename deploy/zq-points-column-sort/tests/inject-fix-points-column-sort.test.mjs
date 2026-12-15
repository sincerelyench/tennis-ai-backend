/**
 * ZQ-209 · inject-fix-points-column-sort against fixtures (no live /opt).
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
const SCRIPT = path.join(KIT, "scripts", "inject-fix-points-column-sort.py");

function runPy(args) {
  const r = spawnSync("python3", [SCRIPT, ...args], { encoding: "utf-8" });
  if (r.status !== 0) {
    throw new Error(`inject failed: ${r.stdout}\n${r.stderr}`);
  }
  return r.stdout;
}

const HEADER = `
        <div data-ladder-column-headers="true" data-ladder-four-cols="true" role="row">
          <button type="button" data-ladder-sort="points" onClick={() => setLadderSort("points")}>积分</button>
          <button type="button" data-ladder-sort="rating" onClick={() => setLadderSort("rating")}>评分</button>
        </div>
`;

function fixtureForeverDefer(withCityMatches = true, setter = "setLadder") {
  const cm = withCityMatches ? "    void refreshCityMatches();\n" : "";
  const state =
    setter === "setLadderRows"
      ? `  const [ladderRows, setLadderRows] = useState([]);\n`
      : `  const [ladder, setLadder] = useState([]);\n`;
  return `import { useEffect, useState } from "react";

export function FriendsView() {
  const [format, setFormat] = useState("singles");
  const [ladderSort, setLadderSort] = useState("points");
${state}  const cityReady = true;
  const cityId = "wuxi";
  const initialLadderRows = [{ id: "a", name: "A", points: 10, rating: 5 }];

  async function refreshLadder() {
    // ZQ-200b: metric follows column sort (default points)
    const q = new URLSearchParams({
      format,
      cityId: cityId || "",
      metric: ladderSort,
    });
    await fetch(\`/tennis/api/friends/ladder?\${q}\`);
  }
  function refreshCityMatches() {}

  useEffect(() => {
    if (!cityReady) return;
${cm}    // ZQ-206 defer-ssr-refetch: SSR HTML already has rows — avoid stacking a cold API on first paint.
    const seeded =
      Array.isArray(initialLadderRows) && initialLadderRows.length > 0;
    if (seeded) {
      const t = window.setTimeout(() => {
        void refreshLadder();
      }, 2500);
      return () => window.clearTimeout(t);
    }
    void refreshLadder();
  }, [format, cityId, cityReady, ladderSort]);

  return (${HEADER});
}
`;
}

/** Live 2026-12-15 shape: cityMatches inside seeded branch; nested if (cityReady). */
function fixtureLiveNested() {
  return `import { useEffect, useState } from "react";

export function FriendsView() {
  const [format, setFormat] = useState("singles");
  const [ladderSort, setLadderSort] = useState("points");
  const [ladderRows, setLadderRows] = useState([]);
  const cityReady = true;
  const cityId = "wuxi";
  const directoryCount = 0;
  const initialLadderRows = [{ id: "a", name: "A", points: 129, rating: 6.75 }];

  async function refreshLadder() {
    const q = new URLSearchParams({
      format,
      cityId: cityId || "",
      metric: ladderSort,
    });
    await fetch(\`/tennis/api/friends/ladder?\${q}\`);
  }
  function refreshCityMatches() {}

  useEffect(() => {
    if (cityReady) {
      if (Array.isArray(initialLadderRows) && initialLadderRows.length > 0) {
        const t = window.setTimeout(() => {
          void refreshLadder();
        }, 2500);
        return (void refreshCityMatches(), () => window.clearTimeout(t));
      }
      void refreshLadder();
      void refreshCityMatches();
    }
  }, [format, cityId, cityReady, ladderSort, directoryCount]);

  return (${HEADER});
}
`;
}

/** Live-B: early return + cityMatches before cleanup inside seeded. */
function fixtureLiveEarlyCityInside() {
  return `import { useEffect, useState } from "react";

export function FriendsView() {
  const [format, setFormat] = useState("singles");
  const [ladderSort, setLadderSort] = useState("points");
  const [ladderRows, setLadderRows] = useState([]);
  const cityReady = true;
  const cityId = "wuxi";
  const initialLadderRows = [{ id: "a", name: "A", points: 129, rating: 6.75 }];

  async function refreshLadder() {
    const q = new URLSearchParams({
      format,
      cityId: cityId || "",
      metric: ladderSort,
    });
    await fetch(\`/tennis/api/friends/ladder?\${q}\`);
  }
  function refreshCityMatches() {}

  useEffect(() => {
    if (!cityReady) return;
    const seeded =
      Array.isArray(initialLadderRows) && initialLadderRows.length > 0;
    if (seeded) {
      const t = window.setTimeout(() => {
        void refreshLadder();
      }, 2500);
      void refreshCityMatches();
      return () => window.clearTimeout(t);
    }
    void refreshLadder();
    void refreshCityMatches();
  }, [format, cityId, cityReady, ladderSort]);

  return (${HEADER});
}
`;
}

describe("ZQ-209 points column sort inject", () => {
  /** @type {string} */
  let root;

  before(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), "zq209-"));
    fs.mkdirSync(path.join(root, "components"), { recursive: true });
  });

  after(() => {
    fs.rmSync(root, { recursive: true, force: true });
  });

  it("upgrades forever-defer to one-shot + optimistic points sort", () => {
    const fv = path.join(root, "components", "friends-view.tsx");
    fs.writeFileSync(fv, fixtureForeverDefer(true, "setLadder"));
    const out = runPy([fv]);
    assert.match(out, /OK ZQ-209/);
    const src = fs.readFileSync(fv, "utf8");
    assert.match(src, /ZQ-209 one-shot-ssr-defer/);
    assert.match(src, /ZQ-209 optimistic-column-sort/);
    assert.match(src, /ladderSsrDeferDoneRef/);
    assert.match(src, /useRef/);
    assert.match(src, /firstPaint/);
    assert.match(src, /setLadder\(\(prev\)/);
    assert.match(src, /ladderSort === "points"/);
    assert.match(src, /metric: ladderSort/);
    assert.match(src, /data-ladder-sort="points"/);
    assert.match(src, /data-ladder-sort="rating"/);
    assert.doesNotMatch(
      src,
      /if \(seeded\) \{\s*const t = window\.setTimeout/,
    );
    assert.match(src, /if \(seeded && firstPaint\)/);
  });

  it("matches live nested if(cityReady) + cityMatches-in-seeded shape", () => {
    const fv = path.join(root, "components", "friends-view-live.tsx");
    fs.writeFileSync(fv, fixtureLiveNested());
    const out = runPy([fv]);
    assert.match(out, /OK ZQ-209/);
    assert.match(out, /setter=setLadderRows/);
    const src = fs.readFileSync(fv, "utf8");
    assert.match(src, /ZQ-209 one-shot-ssr-defer/);
    assert.match(src, /ZQ-209 optimistic-column-sort/);
    assert.match(src, /setLadderRows\(\(prev\)/);
    assert.match(src, /if \(seeded && firstPaint\)/);
    assert.match(src, /void refreshCityMatches\(\)/);
    // Must NOT forever-defer on every seeded effect run
    assert.doesNotMatch(
      src,
      /if \(Array\.isArray\(initialLadderRows\) && initialLadderRows\.length > 0\) \{\s*const t = window\.setTimeout/,
    );
  });

  it("matches live early-return with cityMatches inside seeded", () => {
    const fv = path.join(root, "components", "friends-view-live-b.tsx");
    fs.writeFileSync(fv, fixtureLiveEarlyCityInside());
    const out = runPy([fv]);
    assert.match(out, /OK ZQ-209/);
    const src = fs.readFileSync(fv, "utf8");
    assert.match(src, /setLadderRows\(\(prev\)/);
    assert.match(src, /firstPaint/);
  });

  it("is idempotent", () => {
    const fv = path.join(root, "components", "friends-view.tsx");
    const before = fs.readFileSync(fv, "utf8");
    const out = runPy([fv]);
    assert.match(out, /OK already/);
    assert.equal(fs.readFileSync(fv, "utf8"), before);
  });

  it("works when pointed at ROOT dir", () => {
    const main = path.join(root, "components", "friends-view.tsx");
    fs.writeFileSync(main, fixtureForeverDefer(false, "setLadderRows"));
    const out = runPy([root]);
    assert.match(out, /OK ZQ-209|OK already/);
    const src = fs.readFileSync(main, "utf8");
    assert.match(src, /ZQ-209 optimistic-column-sort/);
    assert.match(src, /setLadderRows\(\(prev\)/);
  });

  it("rejects missing points header", () => {
    const fv = path.join(root, "components", "friends-view-bad.tsx");
    fs.writeFileSync(
      fv,
      `import { useEffect, useState } from "react";
const [ladderSort, setLadderSort] = useState("points");
useEffect(() => {
  if (!cityReady) return;
  void refreshLadder();
}, [format, cityId, cityReady, ladderSort]);
`,
    );
    const r = spawnSync("python3", [SCRIPT, fv], { encoding: "utf-8" });
    assert.notEqual(r.status, 0);
    assert.match(r.stderr + r.stdout, /points column header missing|rating column header missing/);
  });
});
