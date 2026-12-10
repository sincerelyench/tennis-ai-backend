import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const injectFriends = path.join(root, "scripts/inject-friends-invite-resume.py");
const injectAccept = path.join(root, "scripts/inject-accept-notify.py");

const SNAPSHOTS = [
  "/cursor/stores/bc-f98fd786-b5b4-41c4-9e5b-4a743d4f7816/media/ladder-no-q-live/friends-view.tsx",
  "/tmp/zq197-friends-view.tsx",
].filter((p) => fs.existsSync(p));

const ACCEPT_SNIPPET = `  // ZQ-150: 发出的邀请被接受 → 发起方
  notifySubscribe({
    event: "invite_accepted",
    phone: intro.fromPhone,
    displayName: intro.fromName,
    page: "pages/web/web?next=%2Ffriends",
    data: {
      name: session.displayName || intro.toName,
      peerName: session.displayName || intro.toName,
      status: "已应战",
    },
  });
`;

test("inject-friends patches openIntro to save pending + after-subscribe", () => {
  assert.ok(SNAPSHOTS.length > 0, "need at least one friends-view snapshot");
  for (const snap of SNAPSHOTS) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "zq197-friends-"));
    const target = path.join(dir, "friends-view.tsx");
    fs.copyFileSync(snap, target);
    // Pretend ZQ-150 before-invite was present
    let src = fs.readFileSync(target, "utf8");
    if (!src.includes("requestSubscribeBeforeInvite")) {
      src = src.replace(
        "    setIntroBusy(true);\n    try {\n      const res = await fetch(\"/tennis/api/friends/intros\", {",
        "    setIntroBusy(true);\n    try {\n      // ZQ-150 wechat-subscribe\n      if (isWeChatMiniProgram()) requestSubscribeBeforeInvite();\n      const res = await fetch(\"/tennis/api/friends/intros\", {",
      );
      fs.writeFileSync(target, src);
    }
    execFileSync("python3", [injectFriends, target], { stdio: "pipe" });
    const out = fs.readFileSync(target, "utf8");
    assert.match(out, /savePendingInvite/);
    assert.match(out, /requestSubscribeAfterInvite/);
    assert.match(out, /before-nav removed/);
    assert.doesNotMatch(out, /if \(isWeChatMiniProgram\(\)\) requestSubscribeBeforeInvite\(\);/);
    assert.match(out, /loadPendingInvite\(\)/);
    // idempotent
    execFileSync("python3", [injectFriends, target], { stdio: "pipe" });
  }
});

test("inject-accept-notify enriches initiator WeChat payload", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "zq197-accept-"));
  const target = path.join(dir, "match-intros.ts");
  fs.writeFileSync(
    target,
    `export function acceptIntro() {\n${ACCEPT_SNIPPET}  return { ok: true };\n}\n`,
  );
  execFileSync("python3", [injectAccept, target], { stdio: "pipe" });
  const out = fs.readFileSync(target, "utf8");
  assert.match(out, /ZQ-197 invite-accepted notify/);
  assert.match(out, /邀请已接受|挑战已应战/);
  assert.match(out, /event: "invite_accepted"/);
  assert.match(out, /next=%2Fnotices/);
  execFileSync("python3", [injectAccept, target], { stdio: "pipe" });
});
