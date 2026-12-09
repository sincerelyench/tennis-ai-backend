/**
 * Lightweight mirror of coach-free-quota rules (no TS loader required).
 * Run: node --test deploy/zq196-remove-draft-prices/tests/coach-free-quota.test.mjs
 */

const AI_CHAT_FREE_TOTAL = 10;
const AI_VIDEO_FREE_TOTAL = 5;
const NETWORK_FREE_TOTAL = 1;

function clampUsed(n, max) {
  if (!Number.isFinite(n) || n < 0) return 0;
  return Math.min(max, Math.floor(n));
}

function consume(state, opts) {
  const next = { ...state };
  const chatLeft = () => Math.max(0, AI_CHAT_FREE_TOTAL - clampUsed(next.aiChatUsed, AI_CHAT_FREE_TOTAL));
  const videoLeft = () => Math.max(0, AI_VIDEO_FREE_TOTAL - clampUsed(next.aiVideoUsed, AI_VIDEO_FREE_TOTAL));
  const netLeft = () => Math.max(0, NETWORK_FREE_TOTAL - clampUsed(next.networkUsed, NETWORK_FREE_TOTAL));
  if (opts.aiChat && chatLeft() > 0) next.aiChatUsed += 1;
  if (opts.aiVideo && videoLeft() > 0) next.aiVideoUsed += 1;
  let hits = opts.networkCount || (opts.network ? 1 : 0);
  for (let i = 0; i < hits; i++) {
    if (netLeft() <= 0) break;
    next.networkUsed += 1;
  }
  return next;
}

function assert(cond, msg) {
  if (!cond) throw new Error(msg);
}

let s = { aiChatUsed: 0, aiVideoUsed: 0, networkUsed: 0 };
s = consume(s, { aiChat: true });
assert(s.aiChatUsed === 1 && s.aiVideoUsed === 0, "chat burns chat pool only");
s = consume(s, { aiVideo: true });
assert(s.aiVideoUsed === 1 && s.aiChatUsed === 1, "video burns video pool only");
s = consume(s, { networkCount: 2 });
assert(s.networkUsed === 1, "network pool 1: two targets burn only 1 free");
for (let i = 0; i < 20; i++) s = consume(s, { aiChat: true });
assert(s.aiChatUsed === AI_CHAT_FREE_TOTAL, "chat capped at 10");
for (let i = 0; i < 20; i++) s = consume(s, { aiVideo: true });
assert(s.aiVideoUsed === AI_VIDEO_FREE_TOTAL, "video capped at 5");

console.log("ok coach-free-quota rules");
