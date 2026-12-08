/**
 * ZQ-190/193 · Coach fee schedule — try-ops display (Yanqing approved 2026-12-08).
 * Display only; no checkout / no prod money tables.
 * Free tier: AI 对话 10 · AI 视频 5 · 真人按教练计（见 coach-free-quota.ts）。
 * Canonical product copy: docs/coach-dual-pricing.md (Project store).
 */

export {
  AI_CHAT_FREE_TOTAL,
  AI_VIDEO_FREE_TOTAL,
  AI_FREE_TOTAL,
  NETWORK_FREE_TOTAL,
  aiChatFreeRemaining,
  aiVideoFreeRemaining,
  aiFreeRemaining,
  networkFreeRemaining,
  freeLabelZh,
  freeLabelEn,
} from "@/lib/coach-free-quota";

export type CoachPricingTierId = "ai" | "xu_shudong" | "nange";

export type CoachPricingDraft = {
  id: CoachPricingTierId;
  displayNameZh: string;
  displayNameEn: string;
  /** Mark every number as draft in UI. */
  draft: true;
  chatPerQuestionCny: number;
  chatSessionPackCny: number;
  chatSessionHours: number;
  videoPerReplyCny: number;
  videoPack10Cny: number;
  monthlyCny: number;
  monthlyChatQuota: number | "unlimited";
  monthlyVideoQuota: number;
  blurbZh: string;
  blurbEn: string;
};

export const COACH_PRICING_DRAFT: Record<CoachPricingTierId, CoachPricingDraft> = {
  ai: {
    id: "ai",
    displayNameZh: "AI 教练",
    displayNameEn: "AI Coach",
    draft: true,
    chatPerQuestionCny: 1.9,
    chatSessionPackCny: 9.9,
    chatSessionHours: 48,
    videoPerReplyCny: 4.9,
    videoPack10Cny: 39,
    monthlyCny: 29.9,
    monthlyChatQuota: "unlimited",
    monthlyVideoQuota: 8,
    blurbZh: "即时问答 · 站内最低档",
    blurbEn: "Instant Q&A · lowest tier",
  },
  xu_shudong: {
    id: "xu_shudong",
    displayNameZh: "许曙东",
    displayNameEn: "Xu Shudong",
    draft: true,
    chatPerQuestionCny: 9.9,
    chatSessionPackCny: 49,
    chatSessionHours: 48,
    videoPerReplyCny: 29,
    videoPack10Cny: 199,
    monthlyCny: 199,
    monthlyChatQuota: 40,
    monthlyVideoQuota: 8,
    blurbZh: "真人离线 · 约线下 1/10",
    blurbEn: "Human offline · ~1/10 of offline rate",
  },
  nange: {
    id: "nange",
    displayNameZh: "南哥",
    displayNameEn: "Nan Ge",
    draft: true,
    chatPerQuestionCny: 4.9,
    chatSessionPackCny: 29,
    chatSessionHours: 48,
    videoPerReplyCny: 15,
    videoPack10Cny: 99,
    monthlyCny: 99,
    monthlyChatQuota: 40,
    monthlyVideoQuota: 8,
    blurbZh: "真人离线 · 更低价档（试运营展示）",
    blurbEn: "Human offline · lower tier (try-ops display)",
  },
};

/** Catalog constants for 南哥 (publish profile; bio pending Yanqing copy). */
export const NANGE_COACH_ID = "nange";
export const NANGE_DISPLAY_NAME = "南哥";
export const NANGE_SPECIALTY_PLACEHOLDER = "待补全";
export const NANGE_ACHIEVEMENTS_PLACEHOLDER = "待补全（燕青提供原文后再写，勿编造成绩）";
export const NANGE_TYPICAL_REPLY_WINDOW = "一般 24 小时内回复";

/** Map published coachId → pricing tier. Unknown real coaches fall back to xu_shudong band. */
export function pricingTierForCoachId(coachId: string | null | undefined): CoachPricingTierId {
  const id = String(coachId || "").trim().toLowerCase();
  if (!id || id === "poppy" || id === "zhangqiu" || id === "ai") return "ai";
  if (id === "nange" || id === "nan_ge" || id === "南哥") return "nange";
  if (id === "xu_shudong" || id === "xushudong") return "xu_shudong";
  return "xu_shudong";
}

export function formatDraftPriceZh(cny: number): string {
  const n = Number.isInteger(cny) ? String(cny) : cny.toFixed(1).replace(/\.0$/, "");
  return `【草案】¥${n}`;
}

export function shortPriceLineZh(tier: CoachPricingDraft): string {
  return `${formatDraftPriceZh(tier.chatPerQuestionCny)}/题 · 会话包 ${formatDraftPriceZh(tier.chatSessionPackCny)}`;
}

export function shortPriceLineEn(tier: CoachPricingDraft): string {
  return `[Draft] ¥${tier.chatPerQuestionCny}/Q · pack ¥${tier.chatSessionPackCny}`;
}
