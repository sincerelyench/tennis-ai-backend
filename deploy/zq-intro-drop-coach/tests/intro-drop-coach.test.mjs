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

test("intro lead drops 找教练 and keeps product name keys", () => {
  const root = join(tmpdir(), `zq212-copy-${Date.now()}`);
  mkdirSync(join(root, "lib", "i18n"), { recursive: true });
  writeFileSync(
    join(root, "lib", "i18n", "messages.ts"),
    `brand: "涨球乐",
onboard: {
  title: "欢迎来到涨球乐",
  lead: "多打球、约对手、看排名、找教练——让我们大家一起涨球。",
  level: "一起涨球",
  score: "约到水平相当的球友",
  analyze: "赛后看排名变化",
  history: "AI 教练与真实网络教练",
},
enLead: "Play more, find rivals, track your rank, and get coaching — let's all level up together.",
`,
  );
  run("patch-intro-copy.py", root);
  const msg = readFileSync(join(root, "lib", "i18n", "messages.ts"), "utf8");
  assert.match(msg, /多打球、约对手、看排名——让我们大家一起涨球。/);
  assert.equal(msg.includes("找教练"), false);
  assert.match(msg, /欢迎来到涨球乐/);
  assert.match(msg, /一起涨球/);
  assert.match(msg, /约到水平相当的球友/);
  assert.match(msg, /赛后看排名变化/);
  assert.match(
    msg,
    /Play more, find rivals, track your rank — let's all level up together\./,
  );
  rmSync(root, { recursive: true, force: true });
});

test("onboarding list drops fourth coach item only", () => {
  const root = join(tmpdir(), `zq212-list-${Date.now()}`);
  mkdirSync(join(root, "components"), { recursive: true });
  writeFileSync(
    join(root, "components", "login-view.tsx"),
    `const POINTS = [
  { titleKey: "onboard.level", descKey: "onboard.levelDesc" },
  { titleKey: "onboard.score", descKey: "onboard.scoreDesc" },
  { titleKey: "onboard.analyze", descKey: "onboard.analyzeDesc" },
  { titleKey: "onboard.history", descKey: "onboard.historyDesc" },
];
const KEY = "tennis-onboarded";
`,
  );
  run("patch-onboarding-list.py", root);
  const text = readFileSync(join(root, "components", "login-view.tsx"), "utf8");
  assert.match(text, /onboard\.level/);
  assert.match(text, /onboard\.score/);
  assert.match(text, /onboard\.analyze/);
  assert.equal(text.includes("onboard.history"), false);
  assert.match(text, /tennis-onboarded/);
  rmSync(root, { recursive: true, force: true });
});

test("copy patch skips backup trees and does not touch ladder provisional copy", () => {
  const root = join(tmpdir(), `zq212-bak-${Date.now()}`);
  mkdirSync(join(root, ".zq-intro-drop-coach-backup-1", "lib"), {
    recursive: true,
  });
  writeFileSync(
    join(root, ".zq-intro-drop-coach-backup-1", "lib", "messages.ts"),
    `lead: "多打球、约对手、看排名、找教练——让我们大家一起涨球。",\n`,
  );
  mkdirSync(join(root, "lib"), { recursive: true });
  writeFileSync(
    join(root, "lib", "ladder.ts"),
    `hint: "3.5 级 · 比赛较少，等级分为预估";
provisional: "评分暂定 · 需比赛验证";
`,
  );
  run("patch-intro-copy.py", root);
  const bak = readFileSync(
    join(root, ".zq-intro-drop-coach-backup-1", "lib", "messages.ts"),
    "utf8",
  );
  assert.match(bak, /找教练/);
  const ladder = readFileSync(join(root, "lib", "ladder.ts"), "utf8");
  assert.match(ladder, /比赛较少，等级分为预估/);
  assert.match(ladder, /评分暂定 · 需比赛验证/);
  rmSync(root, { recursive: true, force: true });
});

test("mini-program home coach selling card is replaced", () => {
  const root = join(tmpdir(), `zq212-mp-${Date.now()}`);
  mkdirSync(join(root, "pages", "home"), { recursive: true });
  writeFileSync(
    join(root, "pages", "home", "home.wxml"),
    `<text class="feature-title">教练与 AI 建议</text>
<text class="feature-desc">向真实教练留言请教，或用 AI 问答解决训练疑问。</text>
`,
  );
  run("patch-mp-home.py", root);
  const wxml = readFileSync(join(root, "pages", "home", "home.wxml"), "utf8");
  assert.equal(wxml.includes("教练与 AI 建议"), false);
  assert.match(wxml, /赛后看排名变化/);
  rmSync(root, { recursive: true, force: true });
});
