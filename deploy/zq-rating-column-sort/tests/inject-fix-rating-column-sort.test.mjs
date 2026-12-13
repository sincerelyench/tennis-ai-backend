/**
 * ZQ-207 · inject-fix-rating-column-sort against fixtures (no live /opt).
 */
import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const KIT = path.resolve(__dirname, "..");
const SCRIPT = path.join(KIT, "scripts", "inject-fix-rating-column-sort.py");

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

function fixtureForeverDefer(withCityMatches = true) {
  const cm = withCityMatches ? "    void refreshCityMatches();\n" : "";
  return `import { useEffect, useState } from "react";

export function FriendsView() {
  const [format, setFormat] = useState("singles");
  const [ladderSort, setLadderSort] = useState("points");
  const [ladder, setLadder] = useState([]);
  const cityReady = true;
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

describe("ZQ-207 rating column sort inject", () => {
  /** @type {string} */
  let root;

  before(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), "zq207-"));
    fs.mkdirSync(path.join(root, "components"), { recursive: true });
  });

  after(() => {
    fs.rmSync(root, { recursive: true, force: true });
  });

  it("upgrades forever-defer to one-shot + optimistic sort", () => {
    const fv = path.join(root, "components", "friends-view.tsx");
    fs.writeFileSync(fv, fixtureForeverDefer(true));
    const out = runPy([fv]);
    assert.match(out, /OK ZQ-207/);
    const src = fs.readFileSync(fv, "utf8");
    assert.match(src, /ZQ-207 one-shot-ssr-defer/);
    assert.match(src, /ZQ-207 optimistic-column-sort/);
    assert.match(src, /ladderSsrDeferDoneRef/);
    assert.match(src, /useRef/);
    assert.match(src, /firstPaint/);
    assert.match(src, /setLadder\(\(prev\)/);
    assert.match(src, /ladderSort === "points"/);
    assert.match(src, /metric: ladderSort/);
    assert.match(src, /data-ladder-sort="rating"/);
    // Must NOT forever-defer on every seeded effect run
    assert.doesNotMatch(
      src,
      /if \(seeded\) \{\s*const t = window\.setTimeout/,
    );
    assert.match(src, /if \(seeded && firstPaint\)/);
  });

  it("is idempotent", () => {
    const fv = path.join(root, "components", "friends-view.tsx");
    const before = fs.readFileSync(fv, "utf8");
    const out = runPy([fv]);
    assert.match(out, /OK already/);
    assert.equal(fs.readFileSync(fv, "utf8"), before);
  });

  it("works when pointed at ROOT dir", () => {
    const fv = path.join(root, "components", "friends-view2.tsx");
    // apply script resolves components/friends-view.tsx under root — use that path
    const main = path.join(root, "components", "friends-view.tsx");
    fs.writeFileSync(main, fixtureForeverDefer(false));
    const out = runPy([root]);
    assert.match(out, /OK ZQ-207|OK already/);
    const src = fs.readFileSync(main, "utf8");
    assert.match(src, /ZQ-207 optimistic-column-sort/);
  });

  it("rejects missing rating header", () => {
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
    assert.match(r.stderr + r.stdout, /rating column header missing/);
  });
});
