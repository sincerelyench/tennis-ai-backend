/**
 * Ban-scan player-facing coach UI sources for draft price copy.
 * Run: node --test deploy/zq196-remove-draft-prices/tests/no-draft-price.test.mjs
 */
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const files = [
  "opt-patch/components/coach-view.tsx",
  "opt-patch/components/coach-chat-personas.tsx",
  "opt-patch/lib/coach-free-quota.ts",
];

const banned = [
  "【草案】",
  "草案价",
  "formatDraftPriceZh",
  "COACH_PRICING_DRAFT",
  "data-coach-price-draft",
  "data-pricing-draft-note",
  "用尽后显示草案",
  "按两侧草案",
  "Draft pricing",
  "draft prices",
];

for (const rel of files) {
  test(`no draft price tokens in ${rel}`, () => {
    const text = fs.readFileSync(path.join(root, rel), "utf8");
    for (const token of banned) {
      assert.equal(text.includes(token), false, `${rel} still contains: ${token}`);
    }
  });
}

test("video send-to-coach checkbox present", () => {
  const text = fs.readFileSync(path.join(root, "opt-patch/components/coach-view.tsx"), "utf8");
  assert.match(text, /是否要发给教练/);
  assert.match(text, /videoSendToCoach/);
  assert.match(text, /data-video-send-to-coach/);
  assert.match(text, /data-video-coach-multiselect/);
});

test("free labels keep numbers only", () => {
  const text = fs.readFileSync(path.join(root, "opt-patch/lib/coach-free-quota.ts"), "utf8");
  assert.match(text, /对话免费 \$\{remaining\}/);
  assert.match(text, /视频免费 \$\{remaining\}/);
  assert.match(text, /真人免费 \$\{remaining\}/);
  assert.equal(text.includes("按草案价"), false);
});
