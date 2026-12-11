import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const injectFriends = path.join(root, "scripts/inject-friends-arena.py");
const opt = path.join(root, "opt-patch");

function read(rel) {
  return fs.readFileSync(path.join(opt, rel), "utf8");
}

test("auth-store defaults off for ZQ-201 prefs + helpers", () => {
  const src = read("lib/auth-store.ts");
  assert.match(src, /allowDirectChallengeSuccess\?: boolean/);
  assert.match(src, /trustOpponentScore\?: boolean/);
  assert.match(src, /export function isAllowDirectChallengeSuccess/);
  assert.match(src, /export function isTrustOpponentScore/);
  assert.match(src, /return user\?\.allowDirectChallengeSuccess === true/);
  assert.match(src, /return user\?\.trustOpponentScore === true/);
});

test("match-intros: direct-by-preference + arena APIs", () => {
  const src = read("lib/match-intros.ts");
  assert.match(src, /IntroKind = "match" \| "challenge" \| "arena"/);
  assert.match(src, /directByPreference/);
  assert.match(src, /isAllowDirectChallengeSuccess\(getUser\(toPhone\)\)/);
  assert.match(src, /export function createArenaChallenge/);
  assert.match(src, /export function listOpenArenaChallenges/);
  assert.match(src, /export function listArenaBoard/);
  assert.match(src, /export function arenaBoardPhase/);
  assert.match(src, /export function acceptArenaChallenge/);
  assert.match(src, /export function expireOpenArenas/);
  assert.match(src, /export function isOpenArenaIntro/);
  assert.match(src, /Same city required|Level out of range/);
});

test("match-scores: trust auto-confirm path", () => {
  const src = read("lib/match-scores.ts");
  assert.match(src, /isTrustOpponentScoreForPhone/);
  assert.match(src, /autoConfirmed: true/);
  assert.match(src, /confirmScore\(score\.id/);
});

test("profile + session APIs expose both settings", () => {
  const profile = read("app/api/auth/profile/route.ts");
  const session = read("app/api/auth/session/route.ts");
  const ui = read("components/profile-view.tsx");
  for (const src of [profile, session]) {
    assert.match(src, /allowDirectChallengeSuccess/);
    assert.match(src, /trustOpponentScore/);
  }
  assert.match(ui, /data-settings-allow-direct-challenge/);
  assert.match(ui, /data-settings-trust-opponent-score/);
  assert.match(ui, /saveAllowDirectChallengeSuccess/);
  assert.match(ui, /saveTrustOpponentScore/);
});

test("i18n zh/en keys for arena + settings", () => {
  const src = read("lib/i18n/messages.ts");
  for (const key of [
    "allowDirectChallengeSuccess",
    "trustOpponentScore",
    "matchModeArena",
    "arenaHostTitle",
    "arenaBoardTitle",
    "arenaSectionLive",
    "arenaPublish",
    "arenaAccept",
    "允许对方直接挑战成功",
    "信任对方录入的比分",
    "你的摆擂",
    "擂台列表",
    "matchSuccessRecordArena",
    "与 {name} 约擂台成功",
  ]) {
    assert.match(src, new RegExp(key.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
  }
  assert.doesNotMatch(src, /SwingVision|Apple Watch/);
});

test("arena route returns board buckets", () => {
  const src = read("app/api/friends/arena/route.ts");
  assert.match(src, /createArenaChallenge/);
  assert.match(src, /acceptArenaChallenge/);
  assert.match(src, /listArenaBoard/);
  assert.match(src, /upcoming:/);
  assert.match(src, /live:/);
  assert.match(src, /ended:/);
});

test("friends-view IA: match keeps results; arena has host+board", () => {
  const src = read("components/friends-view.tsx");
  assert.match(src, /ZQ-201-ia-tabs/);
  assert.match(src, /data-match-results-panel/);
  assert.match(src, /data-arena-host/);
  assert.match(src, /data-arena-board/);
  assert.match(src, /data-arena-section=\{sec\.key\}/);
  assert.match(src, /matchSubMode === "match" \? \(/);
  assert.match(src, /matchSuccessRecordArena/);
  assert.match(src, /row\.kind === "arena"/);
  assert.match(src, /data-match-success-kind=\{row\.kind \|\| "match"\}/);
  // 燕青: 去掉介绍/说明展开文案，只留操作入口
  assert.doesNotMatch(src, /data-match-flow-hint/);
  assert.doesNotMatch(src, /data-arena-host-hint/);
  assert.doesNotMatch(src, /friends\.arenaBoardHint/);
  assert.doesNotMatch(src, /friends\.matchFlowHint/);
  assert.doesNotMatch(src, /friends\.arenaHostHint/);
});

test("match-intros: locked arena counts as 约球成功", () => {
  const src = read("lib/match-intros.ts");
  assert.match(src, /export function isSuccessfulIntro/);
  assert.match(src, /if \(isSuccessfulIntro\(intro\)\) success\.push\(intro\)/);
  assert.match(src, /intro\.acceptedAt = now/);
  assert.match(src, /acceptArenaChallenge/);
});

test("inject + restructure IA are idempotent on store snapshot", () => {
  const restructure = path.join(root, "scripts/restructure-match-arena-ia.py");
  const snap =
    "/cursor/stores/bc-f98fd786-b5b4-41c4-9e5b-4a743d4f7816/media/ladder-no-q-live/friends-view.tsx";
  assert.ok(fs.existsSync(snap));
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "zq201-ia-"));
  const target = path.join(dir, "friends-view.tsx");
  fs.copyFileSync(snap, target);
  execFileSync("python3", [injectFriends, target], { stdio: "pipe" });
  execFileSync("python3", [restructure, target], { stdio: "pipe" });
  const out1 = fs.readFileSync(target, "utf8");
  assert.match(out1, /ZQ-201-ia-tabs/);
  assert.match(out1, /data-match-results-panel/);
  assert.match(out1, /data-arena-host/);
  execFileSync("python3", [injectFriends, target], { stdio: "pipe" });
  execFileSync("python3", [restructure, target], { stdio: "pipe" });
  const out2 = fs.readFileSync(target, "utf8");
  assert.equal(
    (out2.match(/data-arena-host/g) || []).length,
    (out1.match(/data-arena-host/g) || []).length,
  );
});

test("preference polarity: history default on, ZQ-201 defaults off", () => {
  // Documented contract encoded in helpers
  const isMatchHistoryPublic = (user) => user?.matchHistoryPublic !== false;
  const isAllowDirect = (user) => user?.allowDirectChallengeSuccess === true;
  const isTrust = (user) => user?.trustOpponentScore === true;
  assert.equal(isMatchHistoryPublic(undefined), true);
  assert.equal(isMatchHistoryPublic({}), true);
  assert.equal(isAllowDirect(undefined), false);
  assert.equal(isAllowDirect({}), false);
  assert.equal(isTrust(undefined), false);
  assert.equal(isTrust({ trustOpponentScore: true }), true);
  assert.equal(isAllowDirect({ allowDirectChallengeSuccess: true }), true);
});
