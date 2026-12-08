"use client";

/**
 * ZQ-190 · Side-by-side 「AI 教练」+ 「真实网络教练」.
 * Not exclusive-only: both stay available; focus highlights the viewed thread.
 * ZQ-193/194: browsing/city filter owned by city-filter worker; do not require pre-bind to message.
 * Viewing a coach thread may still focus a name; messaging is compose-first + multi-select.
 * Draft CNY price tags only — no checkout.
 */

import { useCallback, useEffect, useState } from "react";
import { cn } from "@/lib/utils";
import {
  DEFAULT_COACH_ID,
  normalizeDisplayName,
  PLAYER_SELECTED_COACH_KEY,
} from "@/lib/coach-publish";
import { COACH_SELECTED_EVENT } from "@/lib/coach-selection";
import {
  COACH_PRICING_DRAFT,
  formatDraftPriceZh,
  pricingTierForCoachId,
  shortPriceLineEn,
  shortPriceLineZh,
} from "@/lib/coach-pricing-draft";
import {
  AI_CHAT_FREE_TOTAL,
  AI_VIDEO_FREE_TOTAL,
  COACH_FREE_QUOTA_EVENT,
  NETWORK_FREE_TOTAL,
  aiChatFreeRemaining,
  aiVideoFreeRemaining,
  freeLabelEn,
  freeLabelZh,
  networkFreeRemaining,
  readFreeQuota,
} from "@/lib/coach-free-quota";

const FAKE_NETWORK_COACH_IDS = new Set(["lin_kai", "linkai", "chen_xiao"]);
const FAKE_NETWORK_NAMES = /^(林凯教练|林凯|Coach Lin Kai|陈晓)$/i;

function isRealNetworkCoach(card: { coachId?: string; displayName?: string } | null | undefined) {
  if (!card) return false;
  const id = String(card.coachId || "").trim().toLowerCase();
  if (!id || id === "poppy" || id === "zhangqiu") return false;
  if (FAKE_NETWORK_COACH_IDS.has(id)) return false;
  const name = String(card.displayName || "").trim();
  if (!name || FAKE_NETWORK_NAMES.test(name)) return false;
  return true;
}

function splitBioLines(raw: string | undefined | null): string[] {
  return String(raw || "")
    .split(/\n+| · /)
    .map((s) => s.trim())
    .filter(Boolean);
}

export type ChatPersona = {
  id: string;
  name: string;
  kind: "zhangqiu" | "network";
  styleTagline?: string;
  specialty?: string;
  achievements?: string;
  typicalReplyWindow?: string;
};

type Locale = "zh" | "en";

type Props = {
  locale?: Locale;
  /** Which thread is focused for viewing (not an exclusive lock-out). */
  value: string;
  onChange: (id: string, persona: ChatPersona) => void;
  onOpenPicker?: () => void;
  className?: string;
  /** Optional session key so free quota is per-user in localStorage. */
  quotaUserKey?: string | null;
};

type PublishedCard = {
  coachId: string;
  displayName: string;
  styleTagline?: string;
  specialty?: string;
  achievements?: string;
  typicalReplyWindow?: string;
};

function copy(locale: Locale) {
  if (locale === "zh") {
    return {
      myCoaches: "我的教练",
      dualHint: "可分别提问，或勾选同时发给双方",
      ai: "AI 教练",
      aiSpecialty: "擅长正手、反手、发球",
      aiHint: "即时问答",
      aiFocus: "查看中",
      network: "真实网络教练",
      specialtyPending: "特长待补充",
      achievementsPending: "过往成绩待补充",
      networkHint: "离线留言",
      networkFocus: "查看中",
      selectCoach: "浏览真实教练",
      changeCoach: "更换",
      nonePick: "尚未选择",
      replyFallback: "一般 24 小时内回复",
      draftBadge: "价格草案",
    };
  }
  return {
    myCoaches: "My coaches",
    dualHint: "Ask each separately, or send the same question to both",
    ai: "AI Coach",
    aiSpecialty: "Forehand, backhand & serve",
    aiHint: "Instant Q&A",
    aiFocus: "Viewing",
    network: "Network coach",
    specialtyPending: "Specialty pending",
    achievementsPending: "Achievements pending",
    networkHint: "Offline notes",
    networkFocus: "Viewing",
    selectCoach: "Pick a coach",
    changeCoach: "Change",
    nonePick: "Not selected",
    replyFallback: "Usually replies within 24h",
    draftBadge: "Draft pricing",
  };
}

function cardToPersona(card: PublishedCard, fallbackName: string): ChatPersona {
  return {
    id: card.coachId,
    name: normalizeDisplayName(card.displayName) || fallbackName,
    kind: "network",
    styleTagline: card.styleTagline,
    specialty: String(card.specialty || card.styleTagline || "").trim(),
    achievements: String(card.achievements || "").trim(),
    typicalReplyWindow: String(card.typicalReplyWindow || "").trim(),
  };
}

export function CoachChatPersonas({
  locale = "zh",
  value,
  onChange,
  onOpenPicker,
  className,
  quotaUserKey = null,
}: Props) {
  const t = copy(locale);
  const zh = locale === "zh";
  const [network, setNetwork] = useState<ChatPersona | null>(null);
  const [aiChatFreeLeft, setAiChatFreeLeft] = useState(AI_CHAT_FREE_TOTAL);
  const [aiVideoFreeLeft, setAiVideoFreeLeft] = useState(AI_VIDEO_FREE_TOTAL);
  const [networkFreeLeft, setNetworkFreeLeft] = useState(NETWORK_FREE_TOTAL);

  const refreshFree = useCallback(() => {
    const q = readFreeQuota(quotaUserKey);
    setAiChatFreeLeft(aiChatFreeRemaining(q));
    setAiVideoFreeLeft(aiVideoFreeRemaining(q));
    setNetworkFreeLeft(networkFreeRemaining(q));
  }, [quotaUserKey]);

  useEffect(() => {
    refreshFree();
    const onQuota = () => refreshFree();
    window.addEventListener(COACH_FREE_QUOTA_EVENT, onQuota);
    window.addEventListener("focus", onQuota);
    return () => {
      window.removeEventListener(COACH_FREE_QUOTA_EVENT, onQuota);
      window.removeEventListener("focus", onQuota);
    };
  }, [refreshFree]);

  const applyCard = useCallback(
    (card: PublishedCard | null) => {
      if (card && isRealNetworkCoach(card)) {
        setNetwork(cardToPersona(card, t.network));
      } else {
        setNetwork(null);
      }
    },
    [t.network],
  );

  const load = useCallback(async () => {
    let selectedId = "";
    try {
      selectedId = window.localStorage.getItem(PLAYER_SELECTED_COACH_KEY) || "";
    } catch {
      /* ignore */
    }

    let card: PublishedCard | null = null;
    try {
      const selRes = await fetch("/tennis/api/player/coach", { credentials: "include" });
      if (selRes.ok) {
        const data = await selRes.json();
        selectedId = data.coachId || selectedId;
        if (data.coach) {
          card = {
            coachId: data.coach.coachId,
            displayName: normalizeDisplayName(data.coach.displayName),
            styleTagline: data.coach.styleTagline || "",
            specialty: data.coach.specialty || data.coach.styleTagline || "",
            achievements: data.coach.achievements || "",
            typicalReplyWindow: data.coach.typicalReplyWindow || "",
          };
        }
      }
    } catch {
      /* local fallback */
    }

    if (!card && selectedId && selectedId !== DEFAULT_COACH_ID && selectedId !== "poppy") {
      try {
        const listRes = await fetch("/tennis/api/coaches?published=1", {
          credentials: "include",
        });
        if (listRes.ok) {
          const data = await listRes.json();
          const list = (data.coaches || []) as PublishedCard[];
          card = list.find((c) => c.coachId === selectedId) || null;
        }
      } catch {
        /* ignore */
      }
      if (!card && selectedId === "xu_shudong") {
        card = {
          coachId: "xu_shudong",
          displayName: "许曙东",
          specialty: "",
          achievements: "",
          typicalReplyWindow: t.replyFallback,
        };
      }
    }

    applyCard(card);
  }, [applyCard, t.replyFallback]);

  useEffect(() => {
    void load();
    const onFocus = () => void load();
    const onSelected = (ev: Event) => {
      const detail = (ev as CustomEvent<PublishedCard | undefined>).detail;
      if (detail?.coachId) {
        applyCard(detail);
        try {
          window.localStorage.setItem(PLAYER_SELECTED_COACH_KEY, detail.coachId);
        } catch {
          /* ignore */
        }
      } else {
        void load();
      }
    };
    window.addEventListener("focus", onFocus);
    window.addEventListener(COACH_SELECTED_EVENT, onSelected as EventListener);
    return () => {
      window.removeEventListener("focus", onFocus);
      window.removeEventListener(COACH_SELECTED_EVENT, onSelected as EventListener);
    };
  }, [load, applyCard]);

  const zhangqiu: ChatPersona = {
    id: DEFAULT_COACH_ID,
    name: t.ai,
    kind: "zhangqiu",
  };

  const networkSlot: ChatPersona = network || {
    id: "__pick_network__",
    name: t.network,
    kind: "network",
  };

  const aiTier = COACH_PRICING_DRAFT.ai;
  const networkTier = COACH_PRICING_DRAFT[pricingTierForCoachId(network?.id)];

  return (
    <section
      className={cn("space-y-1.5", className)}
      data-coach-chat-personas="true"
      data-coach-header-compact="true"
      data-coach-dual-side-by-side="true"
      data-zq="190"
      data-network-empty={network ? undefined : "true"}
      data-network-coach-id={network?.id || undefined}
    >
      <div className="flex items-baseline justify-between gap-2">
        <p className="text-xs font-semibold text-muted-foreground">{t.myCoaches}</p>
        <p className="text-[10px] text-muted-foreground" data-coach-dual-hint="true">
          {t.dualHint}
        </p>
      </div>
      <div className="grid grid-cols-2 gap-2" role="list" data-coach-persona-row="true">
        {[zhangqiu, networkSlot].map((p) => {
          const isPickSlot = p.id === "__pick_network__";
          const focused =
            !isPickSlot &&
            (value === p.id ||
              (p.kind === "zhangqiu" &&
                (value === "poppy" || value === "zhangqiu" || !value)));
          const specialtyLines =
            p.kind === "zhangqiu"
              ? [t.aiSpecialty]
              : isPickSlot
                ? []
                : splitBioLines(p.specialty);
          const achievementLines =
            p.kind === "network" && !isPickSlot ? splitBioLines(p.achievements) : [];
          const specialtyPending =
            p.kind === "network" && !isPickSlot && specialtyLines.length === 0;
          const achievementsPending =
            p.kind === "network" && !isPickSlot && achievementLines.length === 0;
          const replyWindow =
            p.kind === "network" && !isPickSlot
              ? (p.typicalReplyWindow || "").trim() || t.replyFallback
              : "";
          const tier = p.kind === "zhangqiu" ? aiTier : networkTier;
          const priceLine = zh ? shortPriceLineZh(tier) : shortPriceLineEn(tier);
          return (
            <button
              key={p.id}
              type="button"
              role="listitem"
              data-coach-id={p.id}
              data-coach-kind={p.kind}
              data-coach-focused={focused ? "true" : undefined}
              data-coach-pick-slot={isPickSlot ? "true" : undefined}
              data-coach-available={!isPickSlot ? "true" : undefined}
              onClick={() => {
                if (isPickSlot) {
                  if (onOpenPicker) onOpenPicker();
                  else window.location.assign("/tennis/coaches");
                  return;
                }
                onChange(p.id, p);
              }}
              className={cn(
                "min-w-0 rounded-lg border px-2.5 py-2 text-left",
                focused ? "border-primary bg-primary/5" : "border-border bg-card",
              )}
            >
              <p className="truncate text-sm font-bold text-foreground" data-coach-name="true">
                {p.kind === "zhangqiu" ? t.ai : network ? p.name : t.network}
              </p>
              {specialtyLines.length ? (
                <div
                  className="mt-1 flex flex-wrap gap-1"
                  data-coach-specialty="true"
                  data-coach-cert-tags="true"
                >
                  {specialtyLines.map((tag) => (
                    <span
                      key={tag}
                      className="rounded border border-border/80 bg-muted/50 px-1.5 py-0.5 text-[10px] leading-4 text-muted-foreground"
                      data-coach-cert-tag="true"
                    >
                      {tag}
                    </span>
                  ))}
                </div>
              ) : specialtyPending ? (
                <p
                  className="mt-0.5 line-clamp-2 text-[11px] leading-4 text-muted-foreground"
                  data-coach-specialty="true"
                  data-placeholder="true"
                >
                  {t.specialtyPending}
                </p>
              ) : null}
              {achievementLines.length ? (
                <ul className="mt-1 space-y-0.5" data-coach-achievements="true">
                  {achievementLines.slice(0, 3).map((line) => (
                    <li
                      key={line}
                      className="line-clamp-1 text-[10px] leading-4 text-muted-foreground"
                      data-coach-achievement-line="true"
                    >
                      {line}
                    </li>
                  ))}
                  {achievementLines.length > 3 ? (
                    <li className="text-[10px] text-muted-foreground">
                      +{achievementLines.length - 3}
                    </li>
                  ) : null}
                </ul>
              ) : achievementsPending ? (
                <p
                  className="mt-0.5 line-clamp-2 text-[11px] leading-4 text-muted-foreground"
                  data-coach-achievements="true"
                  data-placeholder="true"
                >
                  {t.achievementsPending}
                </p>
              ) : null}
              {replyWindow ? (
                <p
                  className="mt-0.5 text-[10px] leading-4 text-muted-foreground"
                  data-coach-reply-window="true"
                >
                  {replyWindow}
                </p>
              ) : null}
              <p
                className="mt-1 text-[10px] font-medium text-amber-800 dark:text-amber-200"
                data-coach-price-draft="true"
                title={t.draftBadge}
              >
                {isPickSlot
                  ? zh
                    ? `真人例：许曙东 ${formatDraftPriceZh(COACH_PRICING_DRAFT.xu_shudong.chatSessionPackCny)}/会话 · 南哥 ${formatDraftPriceZh(COACH_PRICING_DRAFT.nange.chatSessionPackCny)}/会话`
                    : `e.g. Xu pack ¥${COACH_PRICING_DRAFT.xu_shudong.chatSessionPackCny} · Nan ¥${COACH_PRICING_DRAFT.nange.chatSessionPackCny}`
                  : priceLine}
              </p>
              {!isPickSlot ? (
                <p
                  className="mt-0.5 text-[10px] font-semibold text-emerald-700 dark:text-emerald-300"
                  data-coach-free-remaining="true"
                  data-coach-free-kind={p.kind === "zhangqiu" ? "ai" : "network"}
                >
                  {p.kind === "zhangqiu"
                    ? zh
                      ? `${freeLabelZh("aiChat", aiChatFreeLeft)} · ${freeLabelZh("aiVideo", aiVideoFreeLeft)}`
                      : `${freeLabelEn("aiChat", aiChatFreeLeft)} · ${freeLabelEn("aiVideo", aiVideoFreeLeft)}`
                    : zh
                      ? freeLabelZh("network", networkFreeLeft)
                      : freeLabelEn("network", networkFreeLeft)}
                </p>
              ) : (
                <p
                  className="mt-0.5 text-[10px] font-semibold text-emerald-700 dark:text-emerald-300"
                  data-coach-free-remaining="true"
                  data-coach-free-kind="network"
                >
                  {zh
                    ? `真人免费 ${NETWORK_FREE_TOTAL} 次（按教练计，发 N 扣 N）`
                    : `Human free ×${NETWORK_FREE_TOTAL} (per coach; N targets = N)`}
                </p>
              )}
              <p className="mt-0.5 text-[11px] font-medium text-primary" data-coach-status="true">
                {p.kind === "zhangqiu"
                  ? focused
                    ? t.aiFocus
                    : t.aiHint
                  : isPickSlot
                    ? t.nonePick
                    : focused
                      ? t.networkFocus
                      : t.networkHint}
              </p>
            </button>
          );
        })}
      </div>
      <div className="flex justify-end">
        <button
          type="button"
          data-action="open-coach-picker"
          className="text-[11px] font-semibold text-primary"
          onClick={() => {
            if (onOpenPicker) onOpenPicker();
            else window.location.assign("/tennis/coaches");
          }}
        >
          {network ? t.changeCoach : t.selectCoach}
        </button>
      </div>
    </section>
  );
}

export default CoachChatPersonas;
