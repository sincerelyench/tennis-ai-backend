/**
 * Smoke-test inject scripts against fixtures (no live /opt tree).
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
const SCRIPTS = path.join(KIT, "scripts");

function runPy(script, args) {
  const r = spawnSync("python3", [path.join(SCRIPTS, script), ...args], {
    encoding: "utf-8",
  });
  if (r.status !== 0) {
    throw new Error(`${script} failed: ${r.stdout}\n${r.stderr}`);
  }
  return r.stdout;
}

describe("ZQ-206 inject scripts", () => {
  /** @type {string} */
  let root;

  before(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), "zq206-"));
    fs.mkdirSync(path.join(root, "lib"), { recursive: true });
    fs.mkdirSync(path.join(root, "components"), { recursive: true });
    fs.mkdirSync(path.join(root, "app/(main)"), { recursive: true });

    fs.writeFileSync(
      path.join(root, "app/(main)/page.tsx"),
      'export default function Home(){ return <div data-profile="true">me</div>; }\n',
    );
    fs.writeFileSync(
      path.join(root, "components/app-shell.tsx"),
      `const playerNavAll = [
  { href: "/friends", key: "friends", labelKey: "nav.friends", icon: Users },
  { href: "/ladder", key: "ladder", labelKey: "nav.ladder", icon: Trophy },
  { href: "/moments", key: "moments", labelKey: "nav.moments", icon: Sparkles },
  { href: "/", key: "profile", labelKey: "nav.me", icon: User },
];
`,
    );
    fs.writeFileSync(
      path.join(root, "components/friends-view.tsx"),
      `  useEffect(() => {
    if (!cityReady) return;
    void refreshLadder();
  }, [format, cityId, cityReady]);

  useEffect(() => {
    void refreshScores();
  }, [cityReady]);
`,
    );
    fs.writeFileSync(
      path.join(root, "lib/match-scores.ts"),
      `import { applyLadderPointsAfterConfirm } from "@/lib/apply-ladder-points";

export function confirmScore(id: string) {
  applyLadderPointsAfterConfirm(id, "singles");
  return { ok: true };
}
`,
    );
    fs.writeFileSync(
      path.join(root, "lib/apply-ladder-points.ts"),
      `export function applyLadderPointsAfterConfirm() {
  return { applied: true, reason: "ok" };
}
`,
    );
  });

  after(() => {
    fs.rmSync(root, { recursive: true, force: true });
  });

  it("inject-default-ladder-nav moves root → profile and patches href", () => {
    const out = runPy("inject-default-ladder-nav.py", [root]);
    assert.match(out, /OK/);
    const shell = fs.readFileSync(path.join(root, "components/app-shell.tsx"), "utf8");
    assert.match(shell, /href: "\/profile"/);
    assert.match(shell, /ZQ-206 default-ladder/);
    assert.ok(fs.existsSync(path.join(root, "app/(main)/profile/page.tsx")));
    const profile = fs.readFileSync(
      path.join(root, "app/(main)/profile/page.tsx"),
      "utf8",
    );
    assert.match(profile, /data-profile/);
  });

  it("inject-defer-ssr-refetch wraps refreshLadder effect", () => {
    const out = runPy("inject-defer-ssr-refetch.py", [
      path.join(root, "components/friends-view.tsx"),
    ]);
    assert.match(out, /OK deferred/);
    const fv = fs.readFileSync(path.join(root, "components/friends-view.tsx"), "utf8");
    assert.match(fv, /ZQ-206 defer-ssr-refetch/);
    assert.match(fv, /initialLadderRows/);
    assert.match(fv, /setTimeout/);
  });

  it("inject-defer-ssr-refetch handles refreshCityMatches + ladderSort deps", () => {
    const fvPath = path.join(root, "components/friends-view-live.tsx");
    fs.writeFileSync(
      fvPath,
      `  useEffect(() => {
    if (!cityReady) return;
    void refreshCityMatches();
    void refreshLadder();
  }, [format, cityId, cityReady, ladderSort]);
`,
    );
    const out = runPy("inject-defer-ssr-refetch.py", [fvPath]);
    assert.match(out, /OK deferred/);
    const fv = fs.readFileSync(fvPath, "utf8");
    assert.match(fv, /ladderSort/);
    assert.match(fv, /setTimeout/);
    assert.doesNotMatch(fv, /void refreshCityMatches/);
  });

  it("inject-invalidate-on-confirm wires cache bust", () => {
    const out = runPy("inject-invalidate-on-confirm.py", [root]);
    assert.match(out, /OK/);
    const ms = fs.readFileSync(path.join(root, "lib/match-scores.ts"), "utf8");
    assert.match(ms, /invalidateLadderResponseCache/);
    const ap = fs.readFileSync(path.join(root, "lib/apply-ladder-points.ts"), "utf8");
    assert.match(ap, /invalidateLadderResponseCache/);
  });

  it("inject-middleware-default-ladder redirects bare /", () => {
    const mw = path.join(root, "middleware.ts");
    fs.writeFileSync(
      mw,
      `import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
export function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;
  return NextResponse.next();
}
`,
    );
    const out = runPy("inject-middleware-default-ladder.py", [mw]);
    assert.match(out, /OK middleware/);
    const text = fs.readFileSync(mw, "utf8");
    assert.match(text, /ZQ-206 default-ladder middleware/);
    assert.match(text, /pathname = "\/ladder"/);
  });
});
