import { mkdirSync, writeFileSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import test from "node:test";
import assert from "node:assert/strict";

const KIT = new URL("..", import.meta.url).pathname;

function run(script, root) {
  const r = spawnSync("python3", [join(KIT, "scripts", script), root], {
    encoding: "utf8",
  });
  assert.equal(r.status, 0, r.stderr + r.stdout);
  return r.stdout;
}

test("middleware expands ZQ-202 coach redirect to leftover guest routes", () => {
  const root = join(tmpdir(), `zq211-mw-${Date.now()}`);
  mkdirSync(root, { recursive: true });
  writeFileSync(
    join(root, "middleware.ts"),
    `import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { COACH_HIDDEN_REDIRECT, SHOW_COACH_TAB } from "@/lib/feature-flags";

export function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;
  // ZQ-202: hide-coach redirect before auth wall (layout never runs for guests).
  if (
    !SHOW_COACH_TAB &&
    (
      pathname === "/coach" ||
      pathname.startsWith("/coach/") ||
      pathname === "/tennis/coach" ||
      pathname.startsWith("/tennis/coach/")
    )
  ) {
    const url = request.nextUrl.clone();
    url.pathname = "/ladder";
    return NextResponse.redirect(url);
  }
  return NextResponse.next();
}
`,
  );
  run("inject-middleware-hide-coach-guest.py", root);
  const text = readFileSync(join(root, "middleware.ts"), "utf8");
  assert.match(text, /\/guest\/coach/);
  assert.match(text, /\/coaches/);
  assert.match(text, /\/guest\/leaderboard/);
  rmSync(root, { recursive: true, force: true });
});

test("copy patch keeps login onboarding coach selling points", () => {
  const root = join(tmpdir(), `zq211-copy-${Date.now()}`);
  mkdirSync(join(root, "lib", "i18n"), { recursive: true });
  writeFileSync(
    join(root, "lib", "i18n", "messages.ts"),
    `lead: "多打球、约对手、看排名、找教练——让我们大家一起涨球。",
history: "AI 教练与真实网络教练",
historyDesc: "日常训练有疑问，可获 AI 教练与真实网络教练指导。",
name: "显示名（球友/教练可见）",
guestLead: "访客模式 · 排行榜与教练介绍",
guestHint: "访客可以浏览排行榜和教练介绍；发起约球、查看「我的」需微信登录并同意隐私政策。",
`,
  );
  writeFileSync(
    join(root, "app-layout-stub.html"),
    `<meta name="description" content="涨球乐：视频分析、AI 教练、训练计划与约球，一站完成。"/>`,
  );
  run("patch-visible-coach-copy.py", root);
  const msg = readFileSync(join(root, "lib", "i18n", "messages.ts"), "utf8");
  assert.match(msg, /多打球、约对手、看排名、找教练——让我们大家一起涨球。/);
  assert.match(msg, /AI 教练与真实网络教练/);
  assert.match(msg, /显示名（球友\/教练可见）/);
  assert.equal(msg.includes("教练介绍"), false);
  assert.match(msg, /访客模式 · 排行榜/);
  const meta = readFileSync(join(root, "app-layout-stub.html"), "utf8");
  assert.equal(meta.includes("AI 教练"), false);
  rmSync(root, { recursive: true, force: true });
});

test("copy patch skips backup trees", () => {
  const root = join(tmpdir(), `zq211-bak-${Date.now()}`);
  mkdirSync(join(root, ".zq-hide-coach-guest-backup-1", "lib"), { recursive: true });
  writeFileSync(
    join(root, ".zq-hide-coach-guest-backup-1", "lib", "messages.ts"),
    `lead: "多打球、约对手、看排名、找教练——让我们大家一起涨球。",\n`,
  );
  run("patch-visible-coach-copy.py", root);
  const bak = readFileSync(
    join(root, ".zq-hide-coach-guest-backup-1", "lib", "messages.ts"),
    "utf8",
  );
  assert.match(bak, /找教练/);
  rmSync(root, { recursive: true, force: true });
});

test("feature flag stays false without rewriting unrelated flags", () => {
  const root = join(tmpdir(), `zq211-flag-${Date.now()}`);
  mkdirSync(join(root, "lib"), { recursive: true });
  writeFileSync(
    join(root, "lib", "feature-flags.ts"),
    `export const SHOW_ANALYSIS_TAB = false;
export const SHOW_COACH_TAB = true;
export const SHOW_MOMENTS_TAB = true;
`,
  );
  run("ensure-show-coach-false.py", root);
  const text = readFileSync(join(root, "lib", "feature-flags.ts"), "utf8");
  assert.match(text, /SHOW_COACH_TAB = false/);
  assert.match(text, /SHOW_MOMENTS_TAB = true/);
  rmSync(root, { recursive: true, force: true });
});
