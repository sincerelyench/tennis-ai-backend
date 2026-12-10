import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const clientSrc = fs.readFileSync(
  path.join(root, "opt-patch/lib/mp-subscribe-client.ts"),
  "utf8",
);
const wechatSrc = fs.readFileSync(
  path.join(root, "opt-patch/lib/wechat-subscribe.ts"),
  "utf8",
);
const subscribeJs = fs.readFileSync(
  path.join(root, "mp-patch/pages/subscribe/subscribe.js"),
  "utf8",
);
const utilJs = fs.readFileSync(path.join(root, "mp-patch/utils/subscribe.js"), "utf8");
const configJs = fs.readFileSync(path.join(root, "mp-patch/config.js"), "utf8");
const routeSrc = fs.readFileSync(
  path.join(root, "opt-patch/app/api/auth/wechat-subscribe/route.ts"),
  "utf8",
);

test("before-invite is a no-op (does not navigate away)", () => {
  assert.match(clientSrc, /export function requestSubscribeBeforeInvite/);
  assert.match(
    clientSrc,
    /export function requestSubscribeBeforeInvite[\s\S]*?\{\s*return false;\s*\}/,
  );
});

test("after-invite requests invite + invite_accepted + message with resume", () => {
  assert.match(clientSrc, /requestSubscribeAfterInvite/);
  assert.match(clientSrc, /"invite_accepted"/);
  assert.match(clientSrc, /resume:\s*true/);
  assert.match(clientSrc, /PENDING_INVITE_STORAGE_KEY/);
  assert.match(clientSrc, /savePendingInvite/);
  assert.match(clientSrc, /loadPendingInvite/);
});

test("invite_accepted falls back to INVITE template id", () => {
  assert.match(wechatSrc, /event === "invite_accepted"/);
  assert.match(wechatSrc, /WECHAT_MP_TMPL_INVITE/);
  assert.match(wechatSrc, /inviteAcceptedUsesInviteTemplate/);
  assert.match(wechatSrc, /thing13/);
  assert.match(wechatSrc, /邀请已接受/);
});

test("subscribe page prefers navigateBack over redirectTo web", () => {
  assert.match(subscribeJs, /function leaveSubscribe/);
  assert.match(subscribeJs, /navigateBack/);
  assert.match(subscribeJs, /onSkip\(\)\s*\{[\s\S]*leaveSubscribe/);
  assert.match(subscribeJs, /拒绝订阅不影响约球/);
});

test("mp config reuses invite template for invite_accepted", () => {
  assert.match(configJs, /y3dQG1ss-l3h_Ebe2fhWymaigXuuDYgvL_rvgeT7lg/);
  assert.match(
    configJs,
    /invite_accepted:\s*"y3dQG1ss-l3h_Ebe2fhWymaigXuuDYgvL_rvgeT7lg"/,
  );
  assert.match(utilJs, /invite_accepted/);
  assert.match(utilJs, /idToEvents/);
});

test("wechat-subscribe POST credits all events sharing a template id", () => {
  assert.match(routeSrc, /idToEvents/);
  assert.match(routeSrc, /for \(const ev of events\)/);
});
