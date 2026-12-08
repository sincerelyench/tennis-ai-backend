"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { LoadingState, EmptyState } from "@/components/empty-state";
import {
  tipVideoLocale,
  videoForSkill,
  videosForSkill,
  type ChatMessage,
  type CoachPlan,
  type CoachResponse,
  type ExampleVideo,
} from "@/lib/coach";
import type { CoachDrill } from "@/lib/eight-techniques";
import { pageClass } from "@/lib/data";
import { cn } from "@/lib/utils";
import { useI18n } from "@/components/i18n-provider";
import { DEFAULT_COACH_ID, writeCoachId, type CoachId } from "@/lib/coach-roster";
import { CoachSelectSection } from "@/components/coach-select-section";
import { CoachChatPersonas, type ChatPersona } from "@/components/coach-chat-personas";
import { TipVideoStack, isDemoOrLocalSrc } from "@/components/coach-tip-video";
import { CoachVideoUpload } from "@/components/coach-video-upload";
import type { GuidanceBundle } from "@/lib/coach-video-guidance";
import {
  appendVideoGuidancePair,
  readVideoGuidanceHistory,
} from "@/lib/coach-video-history";
import { PLAYER_SELECTED_COACH_KEY } from "@/lib/coach-publish";
import {
  COACH_SELECTED_EVENT,
  fetchPublishedCoaches,
  type PublishedCoachCard,
} from "@/lib/coach-selection";
import {
  COACH_CITY_EVENT,
  DEFAULT_CITY_ID,
  cityOptionsForLocale,
  labelForCityId,
  pickCoachCity,
  resolveDefaultCityId,
} from "@/lib/coach-city";
import { useSessionRole } from "@/lib/session-role";
import {
  appendNetworkBoard,
  listStudentKeysForCoach,
  readNetworkBoard,
  hydrateNetworkBoardFromServer,
  type NetworkBoardMessage,
} from "@/lib/network-coach-board";
import {
  COACH_PRICING_DRAFT,
  formatDraftPriceZh,
  pricingTierForCoachId,
} from "@/lib/coach-pricing-draft";
import {
  AI_CHAT_FREE_TOTAL,
  AI_VIDEO_FREE_TOTAL,
  COACH_FREE_QUOTA_EVENT,
  NETWORK_FREE_TOTAL,
  aiChatFreeRemaining,
  aiVideoFreeRemaining,
  consumeFreeQuota,
  freeLabelEn,
  freeLabelZh,
  networkFreeRemaining,
  readFreeQuota,
} from "@/lib/coach-free-quota";

type UiMessage = {
  id: string;
  role: "coach" | "user";
  text: string;
  plan?: CoachPlan | null;
  planKind?: "improve";
  drill?: CoachDrill | null;
  kind?: "video-guidance" | "welcome";
  videoSuggestion?: ExampleVideo | null;
  videoSuggestions?: ExampleVideo[];
};

/** Top-level coach sub-tabs: dialogue coaching + video guidance. */
type MainTab = "dialog" | "video";
/** ZQ-179: inside 视频指导 — 动作指导 vs 全场视频指导. */
type VideoSubTab = "stroke" | "fullmatch";

const MAIN_TAB_KEY = "tennis-coach-main-tab-v2";
const VIDEO_SUB_TAB_KEY = "tennis-coach-video-subtab-v1";
const ACTIVE_NETWORK_KEY = "tennis-ai-active-network-coach";

function readActiveChatCoach(): string {
  if (typeof window === "undefined") return DEFAULT_COACH_ID;
  try {
    return window.localStorage.getItem("tennis-ai-coach-chat") || DEFAULT_COACH_ID;
  } catch {
    return DEFAULT_COACH_ID;
  }
}

function writeActiveChatCoach(id: string) {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem("tennis-ai-coach-chat", id);
  } catch {
    /* ignore */
  }
}

function readMainTab(): MainTab {
  if (typeof window === "undefined") return "dialog";
  try {
    const v = window.localStorage.getItem(MAIN_TAB_KEY);
    if (v === "video" || v === "dialog") return v;
    // Migrate old "plan" tab → dialogue
    if (v === "plan") return "dialog";
    return "dialog";
  } catch {
    return "dialog";
  }
}

function readVideoSubTab(): VideoSubTab {
  if (typeof window === "undefined") return "stroke";
  try {
    const v = window.localStorage.getItem(VIDEO_SUB_TAB_KEY);
    if (v === "fullmatch" || v === "stroke") return v;
    return "stroke";
  } catch {
    return "stroke";
  }
}

function writeVideoSubTab(tab: VideoSubTab) {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(VIDEO_SUB_TAB_KEY, tab);
  } catch {
    /* ignore */
  }
}

function writeMainTab(tab: MainTab) {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(MAIN_TAB_KEY, tab);
  } catch {
    /* ignore */
  }
}

function isAiCoach(id: string) {
  return !id || id === DEFAULT_COACH_ID || id === "poppy" || id === "zhangqiu";
}

function resolveClientLocale(fallback: string): "zh" | "en" {
  if (typeof window !== "undefined") {
    try {
      const saved = window.localStorage.getItem("tennis-locale");
      if (saved === "zh" || saved === "en") return saved;
    } catch {
      /* ignore */
    }
  }
  return fallback === "zh" || String(fallback).startsWith("zh") ? "zh" : "en";
}

function readSelectedNetworkCoachId(): string {
  if (typeof window === "undefined") return "";
  try {
    const id = window.localStorage.getItem(PLAYER_SELECTED_COACH_KEY) || "";
    if (!id || isAiCoach(id)) return "";
    return id;
  } catch {
    return "";
  }
}

function rememberNetworkCoach(id: string) {
  if (typeof window === "undefined" || !id || isAiCoach(id)) return;
  try {
    window.localStorage.setItem(ACTIVE_NETWORK_KEY, id);
    window.localStorage.setItem(PLAYER_SELECTED_COACH_KEY, id);
  } catch {
    /* ignore */
  }
}

function studentSelfKey(session: { phone?: string; displayName?: string }) {
  return session.phone || session.displayName || "default";
}

function studentSelfLabel(session: { phone?: string; displayName?: string }, zh: boolean) {
  return session.displayName || session.phone || (zh ? "我" : "Me");
}

function inferVideoTopic(text: string): string {
  const blob = String(text || "");
  if (/球速|速度|加速|更快|力量|发力|转速|拍头速度/i.test(blob)) {
    if (/发球|一发|二发|serve/i.test(blob)) return "serve";
    if (/反手|backhand/i.test(blob)) return "bh-topspin";
    return "fh-topspin";
  }
  if (/步法|移动|到位|分腿|footwork/i.test(blob)) return "footwork";
  if (/发球|serve/i.test(blob)) return "serve";
  if (/反手|backhand/i.test(blob)) return "bh-topspin";
  if (/正手|forehand|上旋/i.test(blob)) return "fh-topspin";
  if (/稳定|一致性|容错/i.test(blob)) return "fh-topspin";
  return "fh-topspin";
}

function welcomeMessage(zh: boolean): UiMessage {
  return {
    id: "welcome-0",
    role: "coach",
    kind: "welcome",
    text: zh
      ? "想学什么直接说，比如正手上旋、反手、发球，或「我要提高球速」。我会用文字说明，并附上最匹配的视频讲解。"
      : "Tell me what you want — topspin forehand, backhand, serve, or more ball speed. I’ll answer in chat and attach the best matching video lesson.",
  };
}

export function CoachView() {
  const { t, locale } = useI18n();
  const session = useSessionRole();
  const seq = useRef(0);
  const [messages, setMessages] = useState<UiMessage[]>(() => {
    // Restore persisted video-guidance bubbles after leave/remount (ZQ-87).
    const saved = readVideoGuidanceHistory();
    return saved.map((m) => ({
      id: m.id,
      role: m.role,
      text: m.text,
      drill: m.drill || null,
      kind: "video-guidance" as const,
    }));
  });
  const [history, setHistory] = useState<ChatMessage[]>([]);
  const [draft, setDraft] = useState("");
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  const [started, setStarted] = useState(false);
  const [mainTab, setMainTab] = useState<MainTab>(readMainTab);
  const [videoSubTab, setVideoSubTab] = useState<VideoSubTab>(readVideoSubTab);
  const [coachId, setCoachId] = useState<string>(readActiveChatCoach);
  const [activePersona, setActivePersona] = useState<ChatPersona | null>(null);
  const [showPicker, setShowPicker] = useState(false);
  const [board, setBoard] = useState<NetworkBoardMessage[]>([]);
  const [coachNoteDraft, setCoachNoteDraft] = useState("");
  const [coachNoteStudent, setCoachNoteStudent] = useState("default");
  const [coachNoteTick, setCoachNoteTick] = useState(0);
  /** ZQ-182: optional video attach for player → network coach / coach offline reply. */
  const [attachFile, setAttachFile] = useState<File | null>(null);
  const [attachName, setAttachName] = useState("");
  const [coachAttachFile, setCoachAttachFile] = useState<File | null>(null);
  const [coachAttachName, setCoachAttachName] = useState("");
  const [attachBusy, setAttachBusy] = useState(false);
  /** ZQ-193: modal + multi real coaches + upload progress/success. */
  const [messageModalOpen, setMessageModalOpen] = useState(false);
  const [attachPreviewUrl, setAttachPreviewUrl] = useState("");
  const [uploadPercent, setUploadPercent] = useState<number | null>(null);
  const [uploadLoaded, setUploadLoaded] = useState(0);
  const [uploadTotal, setUploadTotal] = useState(0);
  const [sendFeedback, setSendFeedback] = useState("");
  const [publishedCoaches, setPublishedCoaches] = useState<PublishedCoachCard[]>([]);
  const [coachCityId, setCoachCityId] = useState(DEFAULT_CITY_ID);
  const [modalCoachIds, setModalCoachIds] = useState<string[]>([]);
  const studentVideoInputRef = useRef<HTMLInputElement | null>(null);
  const coachVideoInputRef = useRef<HTMLInputElement | null>(null);
  const modalVideoInputRef = useRef<HTMLInputElement | null>(null);
  /** ZQ-190: send targets — not exclusive with side-by-side coaches. */
  const [sendToAi, setSendToAi] = useState(true);
  const [sendToNetwork, setSendToNetwork] = useState(false);
  const [sendBoth, setSendBoth] = useState(false);
  const [aiChatFreeLeft, setAiChatFreeLeft] = useState(AI_CHAT_FREE_TOTAL);
  const [aiVideoFreeLeft, setAiVideoFreeLeft] = useState(AI_VIDEO_FREE_TOTAL);
  const [networkFreeLeft, setNetworkFreeLeft] = useState(NETWORK_FREE_TOTAL);

  const zh = locale === "zh" || (typeof locale === "string" && locale.startsWith("zh"));
  const isCoachRole = session.role === "coach";
  const quotaUserKey = session.phone || session.displayName || null;

  useEffect(() => {
    if (!attachFile) {
      setAttachPreviewUrl("");
      return;
    }
    const url = URL.createObjectURL(attachFile);
    setAttachPreviewUrl(url);
    return () => {
      URL.revokeObjectURL(url);
    };
  }, [attachFile]);

  async function reloadPublishedForCity(cityId: string) {
    const list = await fetchPublishedCoaches({ cityId });
    const next = list.filter((c) => Boolean(c.coachId && c.displayName));
    setPublishedCoaches(next);
    setModalCoachIds((prev) => prev.filter((id) => next.some((c) => c.coachId === id)));
  }

  useEffect(() => {
    let cancelled = false;
    (async () => {
      let profileCityId: string | null = null;
      try {
        const me = await fetch("/tennis/api/auth/me", { credentials: "include" });
        if (me.ok) {
          const data = await me.json();
          profileCityId =
            data?.user?.cityId || data?.cityId || data?.profile?.cityId || null;
        }
      } catch {
        /* guest */
      }
      const resolved = await resolveDefaultCityId({
        locale: zh ? "zh" : "en",
        profileCityId,
      });
      if (cancelled) return;
      setCoachCityId(resolved.cityId);
      await reloadPublishedForCity(resolved.cityId);
    })();
    const onCity = () => {
      void (async () => {
        const resolved = await resolveDefaultCityId({ locale: zh ? "zh" : "en" });
        if (cancelled) return;
        setCoachCityId(resolved.cityId);
        await reloadPublishedForCity(resolved.cityId);
      })();
    };
    window.addEventListener("storage", onCity);
    window.addEventListener("focus", onCity);
    window.addEventListener(COACH_CITY_EVENT, onCity as EventListener);
    return () => {
      cancelled = true;
      window.removeEventListener("storage", onCity);
      window.removeEventListener("focus", onCity);
      window.removeEventListener(COACH_CITY_EVENT, onCity as EventListener);
    };
  }, [zh]);

  function onCoachCityPick(next: string) {
    const id = pickCoachCity(next, zh ? "zh" : "en");
    setCoachCityId(id);
    void reloadPublishedForCity(id);
    void fetch("/tennis/api/auth/profile", {
      method: "PATCH",
      credentials: "include",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ cityId: id }),
    }).catch(() => {
      /* guest */
    });
  }

  // Keep shell leave-tab guard in sync while network video bytes upload (ZQ-193).
  useEffect(() => {
    try {
      window.sessionStorage.setItem("tennis-coach-byte-upload-busy", attachBusy ? "1" : "0");
      window.dispatchEvent(
        new CustomEvent("tennis-coach-byte-upload-busy", { detail: { busy: attachBusy } }),
      );
    } catch {
      /* ignore */
    }
  }, [attachBusy]);

  const videoMessages = messages.filter((m) => m.kind === "video-guidance");
  const dialogMessages = messages.filter((m) => m.kind !== "video-guidance");
  const videoBoard = board.filter((m) => m.kind === "video-guidance" || m.from === "coach" || !m.kind);
  const networkBoardTarget =
    (!isAiCoach(coachId) ? coachId : "") ||
    (activePersona?.kind === "network" && activePersona.id !== "__pick_network__"
      ? activePersona.id
      : "") ||
    readSelectedNetworkCoachId() ||
    "";
  /**
   * ZQ-193/194: 真人路径不再要求「先选定一位教练」。
   * 有已发布真人即可撰写留言/传视频，发送前多选收件教练。
   * networkBoardTarget 仅用于查看某教练线程回复，不作为发送门槛。
   * 城市筛选 UI/API 由 ZQ-194（Coach city filter）主实现；本文件勿再推选用逻辑。
   */
  const hasPublishedNetworkCoaches = publishedCoaches.length > 0;
  const hasNetworkCoach = hasPublishedNetworkCoaches; // compat alias for older gates
  const focusedNetworkId = networkBoardTarget; // view-only focus

  const coachBoardId = focusedNetworkId || "lin_kai";
  const studentOptions = listStudentKeysForCoach(coachBoardId);
  const networkPriceTier = COACH_PRICING_DRAFT[
    pricingTierForCoachId(focusedNetworkId || publishedCoaches[0]?.coachId)
  ];
  const aiPriceTier = COACH_PRICING_DRAFT.ai;
  const effectiveSendAi = sendBoth || sendToAi;
  const effectiveSendNetwork = hasPublishedNetworkCoaches && (sendBoth || sendToNetwork);

  useEffect(() => {
    const q = readFreeQuota(quotaUserKey);
    setAiChatFreeLeft(aiChatFreeRemaining(q));
    setAiVideoFreeLeft(aiVideoFreeRemaining(q));
    setNetworkFreeLeft(networkFreeRemaining(q));
  }, [quotaUserKey]);

  function refreshFreeQuotaUi(next = readFreeQuota(quotaUserKey)) {
    setAiChatFreeLeft(aiChatFreeRemaining(next));
    setAiVideoFreeLeft(aiVideoFreeRemaining(next));
    setNetworkFreeLeft(networkFreeRemaining(next));
    try {
      window.dispatchEvent(new Event(COACH_FREE_QUOTA_EVENT));
    } catch {
      /* ignore */
    }
  }

  /** Display stub: burn free slots; never blocks send; no payment. */
  function noteBillableSend(opts: {
    aiChat?: boolean;
    aiVideo?: boolean;
    ai?: boolean;
    network?: boolean;
    networkCount?: number;
  }) {
    const next = consumeFreeQuota(readFreeQuota(quotaUserKey), opts, quotaUserKey);
    refreshFreeQuotaUi(next);
  }

  function formatBytes(n: number) {
    if (!n || n < 0) return "0 B";
    if (n < 1024) return `${n} B`;
    if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
    return `${(n / (1024 * 1024)).toFixed(1)} MB`;
  }

  function openMessageModal() {
    setError("");
    setSendFeedback("");
    setUploadPercent(null);
    // Compose-first: keep prior multi-select if any; otherwise start empty (user picks after writing).
    setMessageModalOpen(true);
  }

  function selectAllModalCoaches() {
    setModalCoachIds(publishedCoaches.map((c) => c.coachId).filter(Boolean));
  }

  function clearModalCoaches() {
    setModalCoachIds([]);
  }

  function closeMessageModal() {
    if (attachBusy) return;
    setMessageModalOpen(false);
  }

  function toggleModalCoach(id: string) {
    setModalCoachIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
    );
  }

  function selectMainTab(tab: MainTab) {
    setMainTab(tab);
    writeMainTab(tab);
  }

  function selectVideoSubTab(tab: VideoSubTab) {
    setVideoSubTab(tab);
    writeVideoSubTab(tab);
  }

  /** ZQ-190: focus a thread without wiping the other (side-by-side, not exclusive). */
  function focusThread(nextId: string, persona?: ChatPersona | null) {
    setCoachId(nextId);
    writeActiveChatCoach(nextId);
    setError("");
    setStarted(true);
    if (isAiCoach(nextId)) {
      writeCoachId(DEFAULT_COACH_ID as CoachId);
      if (!sendBoth) {
        setSendToAi(true);
        setSendToNetwork(false);
      }
    } else {
      rememberNetworkCoach(nextId);
      setBoard(readNetworkBoard(nextId));
      void hydrateNetworkBoardFromServer(nextId).then((rows) => {
        if (rows && rows.length) setBoard(rows);
      });
      if (!sendBoth) {
        setSendToAi(false);
        setSendToNetwork(true);
      }
    }
    if (persona) setActivePersona(persona);
  }

  function pickPersona(id: string, persona: ChatPersona) {
    setActivePersona(persona);
    focusThread(id, persona);
  }

  function onToggleSendBoth(next: boolean) {
    setSendBoth(next);
    if (next) {
      setSendToAi(true);
      if (hasNetworkCoach) setSendToNetwork(true);
    }
  }

  function nextId(prefix: string) {
    seq.current += 1;
    return `${prefix}-${seq.current}`;
  }

  async function askCoach(
    nextHistory: ChatMessage[],
    nextCoach = coachId,
    localeOverride?: "zh" | "en",
  ) {
    if (!isAiCoach(nextCoach)) return;
    const lastUserPeek = [...nextHistory].reverse().find((m) => m.role === "user")?.content || "";
    // Chinese tip text must get Bilibili/XHS even if i18n briefly hydrated as en.
    const effectiveLocale =
      localeOverride || tipVideoLocale(resolveClientLocale(String(locale || "")), lastUserPeek);
    setPending(true);
    setError("");
    try {
      const response = await fetch("/tennis/api/coach/chat", {
        method: "POST",
        headers: { "content-type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          messages: nextHistory,
          confirmedDaily: true,
          confirmedImprove: true,
          coachId: DEFAULT_COACH_ID,
          locale: effectiveLocale,
        }),
      });
      const payload = (await response.json().catch(() => null)) as
        | (CoachResponse & {
            error?: string;
            coachName?: string;
            videoSuggestion?: ExampleVideo | null;
            videoSuggestions?: ExampleVideo[];
            suggestVideoSkill?: string;
          })
        | null;
      if (!response.ok || !payload?.text) {
        setError(payload?.error && !/[\u4e00-\u9fff]/.test(payload.error) ? payload.error : t("coach.retry"));
        return;
      }
      const lastUser = lastUserPeek;
      let videoSuggestions =
        (Array.isArray(payload.videoSuggestions) && payload.videoSuggestions.length
          ? payload.videoSuggestions
          : null) ||
        null;
      let videoSuggestion = payload.videoSuggestion || null;
      // Drop any leftover local demo /examples mp4 payloads.
      const isXhsTip = (v: { platform?: string; url?: string; channel?: string }) =>
        /xiaohongshu|小红书/i.test(`${v.platform || ""} ${v.url || ""} ${v.channel || ""}`);
      if (videoSuggestions?.length) {
        videoSuggestions = videoSuggestions.filter(
          (v) =>
            !isXhsTip(v) &&
            !isDemoOrLocalSrc(v.url) &&
            !isDemoOrLocalSrc(v.embedUrl),
        );
      }
      if (
        videoSuggestion &&
        (isXhsTip(videoSuggestion) ||
          isDemoOrLocalSrc(videoSuggestion.url) ||
          isDemoOrLocalSrc(videoSuggestion.embedUrl))
      ) {
        videoSuggestion = null;
      }
      if (!videoSuggestions?.length) {
        const skill = payload.suggestVideoSkill || inferVideoTopic(lastUser || payload.text);
        if (skill) {
          videoSuggestions = videosForSkill(skill, effectiveLocale).filter(
            (v) =>
              !isXhsTip(v) &&
              !isDemoOrLocalSrc(v.url) &&
              !isDemoOrLocalSrc(v.embedUrl),
          );
          videoSuggestion = videoSuggestions[0] || videoForSkill(skill, effectiveLocale);
          if (
            videoSuggestion &&
            (isXhsTip(videoSuggestion) || isDemoOrLocalSrc(videoSuggestion.url))
          ) {
            videoSuggestion = null;
          }
        }
      } else if (!videoSuggestion && videoSuggestions?.length) {
        videoSuggestion = videoSuggestions[0];
      }
      setHistory([...nextHistory, { role: "assistant", content: payload.text }]);
      setMessages((current) => [
        ...current.filter((m) => m.kind !== "welcome"),
        {
          id: nextId("c"),
          role: "coach",
          text: payload.text,
          plan: payload.improvePlan || null,
          planKind: payload.improvePlan ? "improve" : undefined,
          drill: payload.drill || null,
          videoSuggestion,
          videoSuggestions: videoSuggestions || undefined,
        },
      ]);
    } catch {
      setError(t("coach.network"));
    } finally {
      setPending(false);
    }
  }

  useEffect(() => {
    if (started) return;
    const timer = window.setTimeout(() => {
      setStarted(true);
      if (isAiCoach(coachId)) {
        setMessages([welcomeMessage(resolveClientLocale(String(locale || "")) === "zh")]);
      } else {
        setBoard(readNetworkBoard(coachId));
      }
    }, 0);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [started, locale]);

  useEffect(() => {
    if (!networkBoardTarget) return;
    setBoard(readNetworkBoard(networkBoardTarget));
    // ZQ-150 coach-messages hydrate
    void hydrateNetworkBoardFromServer(networkBoardTarget).then((rows) => {
      if (rows && rows.length) setBoard(rows);
    });
  }, [networkBoardTarget, coachNoteTick, mainTab]);

  async function uploadNetworkAttach(
    file: File,
    onProgress?: (percent: number, loaded: number, total: number) => void,
  ): Promise<{ videoUrl: string; videoName: string } | null> {
    const form = new FormData();
    form.append("video", file);
    try {
      const uploaded = await new Promise<{ videoUrl: string; videoName: string } | null>((resolve) => {
        const xhr = new XMLHttpRequest();
        xhr.open("POST", "/tennis/api/coach/messages/upload");
        xhr.withCredentials = true;
        xhr.upload.onprogress = (ev) => {
          if (!ev.lengthComputable) return;
          const pct = Math.max(0, Math.min(100, Math.round((ev.loaded / ev.total) * 100)));
          onProgress?.(pct, ev.loaded, ev.total);
        };
        xhr.onerror = () => resolve(null);
        xhr.onload = () => {
          let data: { ok?: boolean; videoUrl?: string; videoName?: string; error?: string } | null = null;
          try {
            data = JSON.parse(xhr.responseText || "{}");
          } catch {
            data = null;
          }
          if (xhr.status < 200 || xhr.status >= 300 || !data?.videoUrl) {
            setError(data?.error || (zh ? "视频上传失败" : "Video upload failed"));
            resolve(null);
            return;
          }
          onProgress?.(100, file.size, file.size);
          resolve({
            videoUrl: data.videoUrl,
            videoName: data.videoName || file.name,
          });
        };
        xhr.send(form);
      });
      return uploaded;
    } catch {
      setError(zh ? "视频上传失败" : "Video upload failed");
      return null;
    }
  }

  function resolveNetworkTargets(explicit?: string[]): string[] {
    const fromExplicit = (explicit || []).map((id) => String(id || "").trim()).filter(Boolean);
    // Yanqing 2026-12-09: no implicit「当前选定教练」；只发用户勾选的收件人。
    return [...new Set(fromExplicit.filter((id) => id && !isAiCoach(id)))];
  }

  function send(text: string) {
    const value = text.trim();
    if (pending || attachBusy) return;
    const wantAi = effectiveSendAi;
    const wantNetwork = effectiveSendNetwork;
    const networkTargets = wantNetwork ? resolveNetworkTargets(modalCoachIds) : [];
    if (!wantAi && !wantNetwork) {
      setError(zh ? "请选择发给 AI 教练和/或真实教练" : "Pick AI and/or your network coach");
      return;
    }
    if (wantNetwork && networkTargets.length === 0) {
      setError(zh ? "请先写内容，再多选/全选收件真实教练" : "Write first, then multi-select recipient coaches");
      if (!messageModalOpen) openMessageModal();
      return;
    }
    if (wantNetwork && !wantAi) {
      noteBillableSend({ networkCount: networkTargets.length });
      void leaveStudentMessage(value, {
        targetCoachIds: networkTargets,
        file: attachFile,
      });
      return;
    }
    if (!value && !attachFile) return;
    if (wantNetwork && (value || attachFile)) {
      noteBillableSend({ aiChat: wantAi, networkCount: networkTargets.length });
      void leaveStudentMessage(value, {
        targetCoachIds: networkTargets,
        file: attachFile,
      });
    } else if (wantAi) {
      noteBillableSend({ aiChat: true });
    }
    if (!wantAi) return;
    if (!value) return;
    setDraft("");
    selectMainTab("dialog");
    const user: ChatMessage = { role: "user", content: value };
    const nextHistory = [...history, user];
    setMessages((current) => [
      ...current.filter((m) => m.kind !== "welcome"),
      { id: nextId("u"), role: "user", text: value },
    ]);
    void askCoach(nextHistory, DEFAULT_COACH_ID);
  }

  async function leaveStudentMessage(
    text: string,
    opts?: {
      kind?: "video-guidance";
      jobId?: string;
      targetCoachId?: string;
      targetCoachIds?: string[];
      videoUrl?: string;
      videoName?: string;
      file?: File | null;
      closeModal?: boolean;
    },
  ) {
    const targets = resolveNetworkTargets(
      opts?.targetCoachIds || (opts?.targetCoachId ? [opts.targetCoachId] : undefined),
    );
    if (!targets.length) return;
    let videoUrl = opts?.videoUrl;
    let videoName = opts?.videoName;
    const file = opts?.file === undefined ? attachFile : opts.file;
    if (!opts?.kind && file && !videoUrl) {
      setAttachBusy(true);
      setUploadPercent(0);
      setUploadLoaded(0);
      setUploadTotal(file.size || 0);
      const uploaded = await uploadNetworkAttach(file, (pct, loaded, total) => {
        setUploadPercent(pct);
        setUploadLoaded(loaded);
        setUploadTotal(total);
      });
      if (!uploaded) {
        setAttachBusy(false);
        setUploadPercent(null);
        return;
      }
      videoUrl = uploaded.videoUrl;
      videoName = uploaded.videoName;
      setUploadPercent(100);
      setSendFeedback(zh ? "上传完成" : "Upload complete");
    }
    const value = text.trim() || (videoUrl ? (zh ? "附视频留言" : "Video note") : "");
    if (!value && !videoUrl) {
      setAttachBusy(false);
      return;
    }
    let posted = 0;
    for (const target of targets) {
      const item = appendNetworkBoard(target, {
        text: value,
        from: "student",
        status: "pending",
        kind: opts?.kind || "note",
        jobId: opts?.jobId,
        studentKey: studentSelfKey(session),
        studentLabel: studentSelfLabel(session, zh),
        videoUrl,
        videoName,
      });
      if (item) posted += 1;
    }
    setAttachBusy(false);
    if (!posted) return;
    if (!opts?.kind) {
      setDraft("");
      setAttachFile(null);
      setAttachName("");
      const success =
        videoUrl
          ? zh
            ? `上传完成 · 留言成功（${posted} 位教练）`
            : `Upload complete · message sent (${posted})`
          : zh
            ? `留言成功（${posted} 位教练）`
            : `Message sent (${posted})`;
      setSendFeedback(success);
      if (opts?.closeModal !== false && messageModalOpen) {
        window.setTimeout(() => {
          setMessageModalOpen(false);
          setUploadPercent(null);
        }, 900);
      }
      window.setTimeout(() => setSendFeedback(""), 4000);
    }
    if (targets.includes(coachId) || targets.includes(networkBoardTarget)) {
      const focus = targets.includes(networkBoardTarget) ? networkBoardTarget : targets[0];
      setBoard(readNetworkBoard(focus));
    }
    setCoachNoteTick((n) => n + 1);
  }

  async function leaveCoachGuidanceNote() {
    const value = coachNoteDraft.trim();
    let videoUrl: string | undefined;
    let videoName: string | undefined;
    if (coachAttachFile) {
      setAttachBusy(true);
      const uploaded = await uploadNetworkAttach(coachAttachFile);
      setAttachBusy(false);
      if (!uploaded) return;
      videoUrl = uploaded.videoUrl;
      videoName = uploaded.videoName;
    }
    const text = value || (videoUrl ? (zh ? "附视频指导" : "Video guidance") : "");
    if (!text && !videoUrl) return;
    const target = coachBoardId;
    const student = studentOptions.find((s) => s.key === coachNoteStudent) || studentOptions[0];
    appendNetworkBoard(target, {
      text,
      from: "coach",
      status: "replied",
      kind: "guidance",
      studentKey: student?.key || "default",
      studentLabel: student?.label || (zh ? "学员" : "Student"),
      videoUrl,
      videoName,
    });
    setCoachNoteDraft("");
    setCoachAttachFile(null);
    setCoachAttachName("");
    setCoachNoteTick((n) => n + 1);
    setBoard(readNetworkBoard(target));
  }

  function applyVideoGuidance(bundle: GuidanceBundle, meta: { jobId: string; strokeId: string; fileName: string }) {
    // Dedupe: resume / remount may re-apply the same finished job.
    const already = readVideoGuidanceHistory().some((m) => m.jobId && m.jobId === meta.jobId && m.role === "coach");
    if (!already) {
      appendVideoGuidancePair({
        userText: bundle.userText,
        aiText: bundle.aiText,
        drill: bundle.drill,
        jobId: meta.jobId,
      });
    }
    const userMsg: UiMessage = {
      id: nextId("u"),
      role: "user",
      text: bundle.userText,
      kind: "video-guidance",
    };
    const aiMsg: UiMessage = {
      id: nextId("c"),
      role: "coach",
      text: bundle.aiText,
      drill: bundle.drill,
      kind: "video-guidance",
    };
    setHistory((prev) => [
      ...prev,
      { role: "user", content: bundle.userText },
      { role: "assistant", content: bundle.aiText },
    ]);
    setMessages((current) => {
      if (current.some((m) => m.kind === "video-guidance" && m.text === bundle.aiText)) {
        return current;
      }
      return [...current, userMsg, aiMsg];
    });
    selectMainTab("video");

    // ZQ-190: only mirror to real coach when dual-send or network target is on.
    const networkId =
      networkBoardTarget ||
      (activePersona?.kind === "network" && activePersona.id !== "__pick_network__"
        ? activePersona.id
        : "") ||
      readSelectedNetworkCoachId();
    const mirrorNetwork = Boolean(networkId && (sendBoth || sendToNetwork));
    // Video AI result counts as one billable AI send; optional network mirror counts separately.
    const mirrorTargets = mirrorNetwork && networkId ? [networkId] : [];
    noteBillableSend({
      aiVideo: true,
      networkCount: mirrorTargets.length,
    });
    if (mirrorTargets.length) {
      void leaveStudentMessage(bundle.networkText, {
        kind: "video-guidance",
        jobId: meta.jobId,
        targetCoachIds: mirrorTargets,
      });
      setBoard(readNetworkBoard(mirrorTargets[0]));
    }
  }

  // ZQ-193: tip chips only for AI 对话; real network coach side stays free-form.
  const chips = effectiveSendAi
    ? zh
      ? ["我想学正手上旋", "我想学反手上旋", "我想学发球", "我要提高球速", t("coach.chipContact")]
      : ["Learn topspin forehand", "Learn backhand topspin", "Learn serve", "I want more ball speed", t("coach.chipContact")]
    : [];

  function formatTime(iso: string) {
    try {
      return new Date(iso).toLocaleString(zh ? "zh-CN" : "en-US", {
        month: "numeric",
        day: "numeric",
        hour: "2-digit",
        minute: "2-digit",
      });
    } catch {
      return "";
    }
  }

  const dialogTabLabel = (() => {
    const v = t("coach.dialogGuidance");
    return !v || v === "coach.dialogGuidance" ? (zh ? "对话指导" : "Chat coaching") : v;
  })();
  const videoTabLabel = (() => {
    const v = t("coach.videoGuidance");
    return !v || v === "coach.videoGuidance" ? (zh ? "视频指导" : "Video guidance") : v;
  })();
  const mainTabs: { id: MainTab; label: string }[] = [
    { id: "dialog", label: dialogTabLabel },
    { id: "video", label: videoTabLabel },
  ];

  const coachNotesPanel = isCoachRole ? (
    <section
      className="space-y-2 rounded-lg border border-border bg-card px-3 py-3"
      data-coach-network-notes="true"
      data-role="coach"
    >
      <p className="text-sm font-semibold text-foreground">{zh ? "给学员留言指导" : "Leave guidance for students"}</p>
      <div className="flex flex-wrap items-center gap-2">
        <label className="text-xs text-muted-foreground" htmlFor="coach-note-student">
          {zh ? "学员" : "Student"}
        </label>
        <select
          id="coach-note-student"
          className="h-9 rounded-md border border-input bg-background px-2 text-sm"
          value={coachNoteStudent}
          onChange={(e) => setCoachNoteStudent(e.target.value)}
          data-coach-note-student="true"
        >
          {studentOptions.map((s) => (
            <option key={s.key} value={s.key}>
              {s.label}
              {s.count ? ` (${s.count})` : ""}
            </option>
          ))}
        </select>
      </div>
      <Textarea
        className="min-h-20"
        value={coachNoteDraft}
        onChange={(e) => setCoachNoteDraft(e.target.value)}
        placeholder={zh ? "写一条指导留言（可附视频，离线回复）…" : "Write a guidance note (optional video)…"}
        data-coach-note-draft="true"
      />
      <input
        ref={coachVideoInputRef}
        type="file"
        accept="video/mp4,video/webm,video/quicktime,.mp4,.webm,.mov"
        className="hidden"
        data-coach-note-video-input="true"
        onChange={(e) => {
          const file = e.target.files?.[0] || null;
          setCoachAttachFile(file);
          setCoachAttachName(file ? file.name : "");
          e.target.value = "";
        }}
      />
      <div className="flex flex-wrap items-center gap-2">
        <Button
          type="button"
          size="sm"
          variant="outline"
          data-coach-note-attach="true"
          disabled={attachBusy}
          onClick={() => coachVideoInputRef.current?.click()}
        >
          {zh ? "附视频" : "Attach video"}
        </Button>
        {coachAttachName ? (
          <span className="truncate text-xs text-muted-foreground" data-coach-note-attach-name="true">
            {coachAttachName}
            <button
              type="button"
              className="ml-2 text-primary"
              onClick={() => {
                setCoachAttachFile(null);
                setCoachAttachName("");
              }}
            >
              {zh ? "清除" : "Clear"}
            </button>
          </span>
        ) : null}
        <Button
          type="button"
          size="sm"
          data-coach-note-send="true"
          disabled={attachBusy || (!coachNoteDraft.trim() && !coachAttachFile)}
          onClick={() => void leaveCoachGuidanceNote()}
        >
          {attachBusy ? (zh ? "上传中…" : "Uploading…") : zh ? "发送留言" : "Send note"}
        </Button>
      </div>
    </section>
  ) : null;

  function renderBoardVideo(item: NetworkBoardMessage) {
    if (!item.videoUrl) return null;
    return (
      <div className="mt-2 space-y-1" data-message-video="true">
        <video
          className="max-h-56 w-full rounded-md bg-black"
          controls
          playsInline
          preload="metadata"
          src={item.videoUrl}
        />
        {item.videoName ? (
          <p className="truncate text-[11px] text-muted-foreground">{item.videoName}</p>
        ) : null}
      </div>
    );
  }

  return (
    <div
      className={pageClass}
      data-network-coach-chat="true"
      data-coach-mode={
        effectiveSendAi && effectiveSendNetwork
          ? "dual-send"
          : effectiveSendNetwork
            ? "human-message"
            : "ai-chat"
      }
      data-coach-main-tab={mainTab}
      data-coach-video-subtab={mainTab === "video" ? videoSubTab : undefined}
      data-coach-header-compact="true"
      data-coach-dual-side-by-side="true"
      data-zq="194"
      data-coach-city={coachCityId}
      data-network-video-attach="true"
      data-coach-dialog-video-tabs="true"
      data-send-both={sendBoth ? "true" : undefined}
    >
      <input
        ref={studentVideoInputRef}
        type="file"
        accept="video/mp4,video/webm,video/quicktime,.mp4,.webm,.mov"
        className="hidden"
        data-network-video-input="true"
        onChange={(e) => {
          const file = e.target.files?.[0] || null;
          setAttachFile(file);
          setAttachName(file ? file.name : "");
          e.target.value = "";
        }}
      />
      {/* Compact header: AI 教练 + 真实网络教练（可选）— no instructional clutter */}
      <section className="space-y-2" data-coach-pick-section="true" data-coach-pick-before-tabs="true">
        <CoachChatPersonas
          locale={zh ? "zh" : "en"}
          value={coachId}
          onChange={pickPersona}
          onOpenPicker={() => setShowPicker((v) => !v)}
          quotaUserKey={quotaUserKey}
        />
        {showPicker ? (
          <div className="rounded-lg border border-border bg-card p-2" data-coach-picker-panel="true">
            <CoachSelectSection
              locale={zh ? "zh" : "en"}
              onCityChange={(cityId, coaches) => {
                setCoachCityId(cityId);
                setPublishedCoaches(coaches.filter((c) => Boolean(c.coachId && c.displayName)));
                setModalCoachIds((prev) =>
                  prev.filter((id) => coaches.some((c) => c.coachId === id)),
                );
              }}
              onSelect={(id, card?: PublishedCoachCard) => {
                /* Optional reply-thread focus only — not a send bind (ZQ-193 compose-first). */
                if (!id || id === DEFAULT_COACH_ID || id === "poppy") return;
                const persona: ChatPersona = {
                  id,
                  name:
                    (card?.displayName || "").trim() ||
                    (id === "xu_shudong" ? "许曙东" : zh ? "真实网络教练" : "Network coach"),
                  kind: "network",
                  styleTagline: card?.styleTagline,
                  specialty: card?.specialty || card?.styleTagline,
                  achievements: card?.achievements,
                  typicalReplyWindow:
                    card?.typicalReplyWindow ||
                    (zh ? "一般 24 小时内回复" : "Usually replies within 24h"),
                };
                try {
                  window.dispatchEvent(
                    new CustomEvent(COACH_SELECTED_EVENT, { detail: card || { coachId: id, displayName: persona.name } }),
                  );
                } catch {
                  /* ignore */
                }
                pickPersona(id, persona);
              }}
            />
          </div>
        ) : null}
      </section>

      {coachNotesPanel}

      <div
        className="flex gap-2"
        data-coach-main-tabs="true"
        role="tablist"
        aria-label={t("coach.mainTabsAria") || (zh ? "教练分区" : "Coach sections")}
      >
        {mainTabs.map((item) => (
          <button
            key={item.id}
            type="button"
            role="tab"
            aria-selected={mainTab === item.id}
            data-coach-main-tab-btn={item.id}
            data-coach-main-tab-selected={mainTab === item.id ? "true" : undefined}
            onClick={() => selectMainTab(item.id)}
            className={cn(
              "flex-1 rounded-lg px-3 py-2 text-sm font-semibold",
              mainTab === item.id ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground",
            )}
          >
            {item.label}
          </button>
        ))}
      </div>

      {/* Keep upload mounted across dialog/video switches so mid-poll leave does not
          abort fetch into a poisoned error job (ZQ-87). Hide with CSS instead. */}
      <section
        className={cn("space-y-3", mainTab === "video" ? undefined : "hidden")}
        data-coach-panel="video-guidance"
        data-coach-main-panel="video"
        data-coach-video-keep-mounted="true"
        hidden={mainTab !== "video"}
        aria-hidden={mainTab !== "video"}
      >
        {/* ZQ-179: 视频指导 → 动作指导 | 全场视频指导 */}
        <div
          className="flex gap-2"
          data-coach-video-subtabs="true"
          role="tablist"
          aria-label={zh ? "视频指导分类" : "Video coaching sections"}
        >
          {(
            [
              { id: "stroke" as const, label: zh ? "动作指导" : "Stroke guidance" },
              { id: "fullmatch" as const, label: zh ? "全场视频指导" : "Full-match guidance" },
            ] as const
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={videoSubTab === item.id}
              data-coach-video-subtab-btn={item.id}
              data-coach-video-subtab-selected={videoSubTab === item.id ? "true" : undefined}
              onClick={() => selectVideoSubTab(item.id)}
              className={cn(
                "flex-1 rounded-lg px-3 py-2 text-sm font-semibold",
                videoSubTab === item.id
                  ? "bg-primary text-primary-foreground"
                  : "bg-muted text-muted-foreground",
              )}
            >
              {item.label}
            </button>
          ))}
        </div>

        <div
          className={cn("space-y-3", videoSubTab === "stroke" ? undefined : "hidden")}
          data-coach-video-subpanel="stroke"
          hidden={videoSubTab !== "stroke"}
          aria-hidden={videoSubTab !== "stroke"}
        >
          <CoachVideoUpload locale={zh ? "zh" : "en"} disabled={pending} onGuidance={applyVideoGuidance} />

          {/* ZQ-88: no empty-state block when there is no guidance yet — show results only with real content. */}
          <div className="space-y-3" data-coach-video-results="true">
            {videoMessages.map((message) => (
              <div key={message.id} className={message.role === "user" ? "flex justify-end" : "flex justify-start"}>
                <div
                  className={
                    message.role === "user"
                      ? "max-w-[85%] rounded-lg bg-primary px-3 py-2 text-sm leading-6 text-primary-foreground"
                      : "max-w-[85%] space-y-2 rounded-lg border border-border bg-card px-3 py-2 text-sm leading-6 text-foreground"
                  }
                  data-message-kind="video-guidance"
                >
                  <p className="whitespace-pre-wrap">{message.text}</p>
                  {message.role === "coach" ? (
                    <p className="text-[11px] font-semibold text-primary">
                      {zh ? "AI 教练 · 动作指导" : "AI Coach · stroke guidance"}
                    </p>
                  ) : null}
                  {message.drill ? <DrillCard drill={message.drill} zh={zh} compact /> : null}
                </div>
              </div>
            ))}

            {hasNetworkCoach && videoBoard.length > 0 ? (
              <div className="space-y-2" data-coach-panel="human-board" data-board-scope="video-guidance">
                <p className="text-xs font-semibold text-muted-foreground">
                  {zh ? "网络教练留言" : "Network coach notes"}
                </p>
                {videoBoard.map((item) => (
                  <div
                    key={item.id}
                    className="rounded-lg border border-border bg-card px-3 py-2"
                    data-message-id={item.id}
                    data-message-from={item.from}
                    data-message-kind={item.kind || "note"}
                    data-has-video={item.videoUrl ? "true" : undefined}
                  >
                    <p className="text-[11px] font-semibold text-muted-foreground">{formatTime(item.at)}</p>
                    <p className="mt-1 whitespace-pre-wrap text-sm leading-6 text-foreground">{item.text}</p>
                    {renderBoardVideo(item)}
                    <p className="mt-1 text-[11px] font-semibold text-primary">
                      {item.from === "coach"
                        ? zh
                          ? `教练回复${activePersona?.kind === "network" && activePersona.name ? ` · ${activePersona.name}` : ""}`
                          : `Coach reply${activePersona?.kind === "network" && activePersona.name ? ` · ${activePersona.name}` : ""}`
                        : item.kind === "video-guidance"
                          ? zh
                            ? "视频求指导已留言，等待教练回复"
                            : "Video coaching request sent — waiting for coach"
                          : zh
                            ? "已留言，等待教练回复"
                            : "Sent — waiting for coach"}
                    </p>
                  </div>
                ))}
              </div>
            ) : null}

            {hasNetworkCoach ? (
              <form
                className="space-y-2"
                data-coach-composer="network"
                data-network-video-attach="true"
                data-offline-video-ask="true"
                data-coach-dual-send="true"
                onSubmit={(event) => {
                  event.preventDefault();
                  if (!sendBoth && !sendToNetwork) {
                    setSendToNetwork(true);
                    setSendToAi(false);
                  }
                  send(draft);
                }}
              >
                <p className="text-xs text-muted-foreground" data-offline-video-copy="true">
                  {zh
                    ? "上传视频请教练离线指导（非实时）。上方动作为 AI 分析；勾选双发时同一说明也会留言给真实教练。"
                    : "Upload for offline coach notes. Stroke upload = AI; dual-send also leaves the same note for your coach."}{" "}
                  <span data-coach-reply-window="true">
                    {(activePersona?.typicalReplyWindow || "").trim() ||
                      (zh ? "一般 24 小时内回复" : "Usually replies within 24h")}
                  </span>
                </p>
                <p className="text-[10px] text-amber-800 dark:text-amber-200" data-coach-price-draft="true">
                  {zh
                    ? `AI 视频 ${formatDraftPriceZh(aiPriceTier.videoPerReplyCny)} · 真人 ${formatDraftPriceZh(networkPriceTier.videoPerReplyCny)} · 10条包 ${formatDraftPriceZh(networkPriceTier.videoPack10Cny)}（草案·不扣款）`
                    : `AI video ¥${aiPriceTier.videoPerReplyCny} · human ¥${networkPriceTier.videoPerReplyCny} · 10-pack ¥${networkPriceTier.videoPack10Cny} (draft)`}
                </p>
                <p className="text-[10px] font-semibold text-emerald-700 dark:text-emerald-300" data-coach-free-remaining="true">
                  {zh
                    ? `${freeLabelZh("aiVideo", aiVideoFreeLeft)} · ${freeLabelZh("network", networkFreeLeft)}`
                    : `${freeLabelEn("aiVideo", aiVideoFreeLeft)} · ${freeLabelEn("network", networkFreeLeft)}`}
                </p>
                <label className="flex items-start gap-2 text-xs font-medium" data-coach-send-both="true">
                  <input
                    type="checkbox"
                    className="mt-0.5"
                    checked={sendBoth}
                    onChange={(e) => onToggleSendBoth(e.target.checked)}
                  />
                  <span>
                    {zh
                      ? "同一视频说明同时发给双方（草案价分别计，暂不扣款）"
                      : "Send the same video note to both (draft prices; no charge)"}
                  </span>
                </label>
                <div className="flex flex-wrap gap-2">
                  <Button
                    type="button"
                    variant="secondary"
                    className="h-10"
                    data-network-message-modal-entry="video"
                    disabled={pending || attachBusy || !hasNetworkCoach}
                    onClick={() => openMessageModal()}
                  >
                    {zh ? "留言 / 发视频" : "Message / video"}
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    className="h-10 shrink-0 px-3"
                    data-network-attach="true"
                    disabled={pending || attachBusy}
                    onClick={() => studentVideoInputRef.current?.click()}
                  >
                    {zh ? "附视频" : "Video"}
                  </Button>
                  <Button
                    type="submit"
                    className="h-10 px-4"
                    disabled={pending || attachBusy || (!draft.trim() && !attachFile)}
                  >
                    {attachBusy
                      ? uploadPercent != null
                        ? zh
                          ? `上传中 ${uploadPercent}%`
                          : `Uploading ${uploadPercent}%`
                        : zh
                          ? "上传中…"
                          : "Uploading…"
                      : t("common.send")}
                  </Button>
                </div>
                <Input
                  value={draft}
                  onChange={(event) => {
                    setDraft(event.target.value);
                    if (error) setError("");
                  }}
                  placeholder={zh ? "自由说明想练什么…" : "Write freely what you want to work on…"}
                  aria-label={zh ? "给网络教练留言" : "Message network coach"}
                  className="h-10 bg-background"
                  disabled={pending || attachBusy}
                />
                {uploadPercent != null ? (
                  <div className="space-y-1" data-network-upload-progress="video">
                    <div className="h-2 overflow-hidden rounded bg-muted">
                      <div className="h-full bg-primary transition-[width]" style={{ width: `${uploadPercent}%` }} />
                    </div>
                    <p className="text-[10px] text-muted-foreground">
                      {zh
                        ? `上传进度 ${uploadPercent}% · ${formatBytes(uploadLoaded)} / ${formatBytes(uploadTotal || attachFile?.size || 0)}`
                        : `Upload ${uploadPercent}% · ${formatBytes(uploadLoaded)} / ${formatBytes(uploadTotal || attachFile?.size || 0)}`}
                    </p>
                  </div>
                ) : null}
                {sendFeedback ? (
                  <p className="text-xs font-semibold text-emerald-700 dark:text-emerald-300" data-network-send-success="video">
                    {sendFeedback}
                  </p>
                ) : null}
                {attachName ? (
                  <p className="truncate text-xs text-muted-foreground" data-network-attach-name="true">
                    {zh ? "已选视频：" : "Video: "}
                    {attachName}
                    <button
                      type="button"
                      className="ml-2 text-primary"
                      onClick={() => {
                        setAttachFile(null);
                        setAttachName("");
                      }}
                    >
                      {zh ? "清除" : "Clear"}
                    </button>
                  </p>
                ) : null}
              </form>
            ) : null}
          </div>
        </div>

        <div
          className={cn("space-y-3", videoSubTab === "fullmatch" ? undefined : "hidden")}
          data-coach-video-subpanel="fullmatch"
          hidden={videoSubTab !== "fullmatch"}
          aria-hidden={videoSubTab !== "fullmatch"}
        >
          <Link
            href="/analysis/match"
            data-coach-fullmatch-entry="true"
            data-zq="179"
            className="block rounded-xl border border-border bg-card px-4 py-4 no-underline transition hover:bg-muted/40"
          >
            <p className="text-base font-extrabold text-foreground">
              {zh ? "全场视频指导" : "Full-match video guidance"}
            </p>
            <p className="mt-1.5 text-sm leading-6 text-muted-foreground">
              {zh
                ? "比赛录制与全场分析：剪空镜、球速落点、轨迹、比分条、Ground Mode。"
                : "Match recording & full-match analysis: dead-time trim, ball speed/depth, trails, score bar, Ground Mode."}
            </p>
            <p className="mt-3 text-sm font-semibold text-primary">
              {zh ? "打开全场分析 →" : "Open full-match analysis →"}
            </p>
          </Link>
        </div>
      </section>

      {mainTab === "dialog" ? (
        <section
          className="space-y-3"
          data-coach-panel="dialog-guidance"
          data-coach-main-panel="dialog"
          data-plan-zh-only={zh ? "true" : undefined}
          data-coach-dual-dialog="true"
        >
          {/* AI thread — always available (not stacked exclusive-only). */}
          <div className="space-y-2" data-coach-panel="ai-chat">
            <p className="text-xs font-semibold text-muted-foreground">
              {zh ? "AI 教练 · 即时" : "AI Coach · instant"}
              <span className="ml-2 font-medium text-amber-800 dark:text-amber-200" data-coach-price-draft="true">
                {zh
                  ? `${formatDraftPriceZh(aiPriceTier.chatPerQuestionCny)}/题`
                  : `[Draft] ¥${aiPriceTier.chatPerQuestionCny}/Q`}
              </span>
              <span
                className="ml-2 font-semibold text-emerald-700 dark:text-emerald-300"
                data-coach-free-remaining="true"
                data-coach-free-kind="ai"
              >
                {zh ? freeLabelZh("aiChat", aiChatFreeLeft) : freeLabelEn("aiChat", aiChatFreeLeft)}
              </span>
            </p>
            {dialogMessages.length === 0 && pending ? <LoadingState label={t("coach.reviewing")} /> : null}
            {dialogMessages.length === 0 && error ? (
              <EmptyState title={t("coach.empty")} description={error}>
                <Button type="button" onClick={() => setMessages([welcomeMessage(zh)])}>
                  {t("common.retry")}
                </Button>
              </EmptyState>
            ) : null}
            {dialogMessages.map((message) => (
              <div key={message.id} className={message.role === "user" ? "flex justify-end" : "flex justify-start"}>
                <div
                  className={
                    message.role === "user"
                      ? "max-w-[85%] rounded-lg bg-primary px-3 py-2 text-sm leading-6 text-primary-foreground"
                      : "max-w-[85%] space-y-2 rounded-lg border border-border bg-card px-3 py-2 text-sm leading-6 text-foreground"
                  }
                  data-message-kind={message.kind || "dialog"}
                >
                  <p className="whitespace-pre-wrap">{message.text}</p>
                  {message.drill ? <DrillCard drill={message.drill} zh={zh} compact /> : null}
                  <TipVideoStack
                    videos={
                      message.videoSuggestions?.length
                        ? message.videoSuggestions
                        : message.videoSuggestion
                          ? [message.videoSuggestion]
                          : []
                    }
                    zh={zh}
                    t={t}
                  />
                </div>
              </div>
            ))}
            {pending && dialogMessages.length > 0 ? <LoadingState label={t("coach.reviewing")} /> : null}
          </div>

          {/* Real coach offline thread — compose-first; focus a coach only to read replies. */}
          {hasPublishedNetworkCoaches ? (
            <div
              className="space-y-2 rounded-lg border border-border bg-card px-3 py-3"
              data-dialog-network-notes="true"
              data-network-video-attach="true"
              data-offline-qa="true"
            >
              <p className="text-sm font-semibold">
                {zh ? "真实教练 · 离线" : "Network coach · offline"}
                <span className="ml-2 text-xs font-medium text-amber-800 dark:text-amber-200" data-coach-price-draft="true">
                  {zh
                    ? `${formatDraftPriceZh(networkPriceTier.chatPerQuestionCny)}/题 · 会话包 ${formatDraftPriceZh(networkPriceTier.chatSessionPackCny)}`
                    : `[Draft] ¥${networkPriceTier.chatPerQuestionCny}/Q · pack ¥${networkPriceTier.chatSessionPackCny}`}
                </span>
                <span
                  className="ml-2 text-xs font-semibold text-emerald-700 dark:text-emerald-300"
                  data-coach-free-remaining="true"
                  data-coach-free-kind="network"
                >
                  {zh ? freeLabelZh("network", networkFreeLeft) : freeLabelEn("network", networkFreeLeft)}
                </span>
              </p>
              <p className="text-xs text-muted-foreground" data-offline-qa-copy="true">
                {zh
                  ? "随时提问或留言；教练离线回复（非实时、非 AI）。"
                  : "Ask anytime; coach replies offline (not realtime, not AI)."}
              </p>
              <p className="text-xs text-muted-foreground" data-coach-reply-window="true">
                {zh ? "一般回复时间：" : "Typical reply: "}
                {(activePersona?.typicalReplyWindow || "").trim() ||
                  (zh ? "一般 24 小时内回复" : "Usually replies within 24h")}
              </p>
              {board.filter((m) => m.from === "coach" || m.kind === "guidance" || m.kind === "note" || m.from === "student")
                .length === 0 ? (
                <EmptyState
                  title={zh ? "还没有教练留言" : "No coach notes yet"}
                  description={
                    zh ? "网络教练登录后可离线给你留言指导。" : "Your network coach can leave offline guidance after login."
                  }
                />
              ) : (
                board
                  .filter(
                    (m) => m.from === "coach" || m.kind === "guidance" || m.kind === "note" || m.from === "student",
                  )
                  .map((item) => (
                    <div
                      key={item.id}
                      className="rounded-md border border-border bg-background px-3 py-2"
                      data-message-from={item.from}
                      data-has-video={item.videoUrl ? "true" : undefined}
                    >
                      <p className="text-[11px] font-semibold text-muted-foreground">{formatTime(item.at)}</p>
                      <p className="mt-1 whitespace-pre-wrap text-sm">{item.text}</p>
                      {renderBoardVideo(item)}
                    </div>
                  ))
              )}
            </div>
          ) : (
            <p className="text-xs text-muted-foreground" data-network-compose-first-hint="true">
              {zh
                ? "先写留言或上传视频，再多选/全选收件真实教练（无需先「选定教练」）。城市筛选见教练列表。"
                : "Write or attach a video first, then multi-select recipients (no coach pre-bind). City filter is on the coach list."}
            </p>
          )}

          {chips.length ? (
            <div className="flex flex-wrap gap-2" data-coach-chips="true">
              {chips.map((chip) => (
                <Button
                  key={chip}
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={pending}
                  data-coach-chip={chip}
                  onClick={() => {
                    setDraft(chip);
                    if (error) setError("");
                    window.requestAnimationFrame(() => {
                      const el = document.querySelector<HTMLInputElement>(
                        '[data-coach-composer="dual"] input',
                      );
                      el?.focus();
                      el?.scrollIntoView({ block: "nearest", behavior: "smooth" });
                    });
                  }}
                >
                  {chip}
                </Button>
              ))}
            </div>
          ) : null}

          {/* Shared composer: AI and/or real coach + dual-send checkbox. No payment. */}
          <form
            className="space-y-2 rounded-lg border border-border bg-card px-3 py-3"
            data-coach-composer="dual"
            data-coach-chip-near-input="true"
            data-coach-no-tip-chips="true"
            data-coach-dual-send="true"
            onSubmit={(event) => {
              event.preventDefault();
              send(draft);
            }}
          >
            <div className="flex flex-wrap gap-3 text-xs" data-coach-send-targets="true">
              <label className="inline-flex items-center gap-1.5">
                <input
                  type="checkbox"
                  checked={effectiveSendAi}
                  disabled={sendBoth}
                  data-send-target="ai"
                  onChange={(e) => {
                    setSendBoth(false);
                    setSendToAi(e.target.checked);
                  }}
                />
                <span>
                  {zh ? "发给 AI 教练" : "Send to AI"}
                  <span className="ml-1 text-amber-800 dark:text-amber-200">
                    {zh ? formatDraftPriceZh(aiPriceTier.chatPerQuestionCny) : `¥${aiPriceTier.chatPerQuestionCny}`}
                  </span>
                  <span className="ml-1 text-emerald-700 dark:text-emerald-300" data-coach-free-remaining="true">
                    {zh ? freeLabelZh("aiChat", aiChatFreeLeft) : freeLabelEn("aiChat", aiChatFreeLeft)}
                  </span>
                </span>
              </label>
              <label
                className={cn(
                  "inline-flex items-center gap-1.5",
                  !hasNetworkCoach ? "opacity-50" : undefined,
                )}
              >
                <input
                  type="checkbox"
                  checked={effectiveSendNetwork}
                  disabled={sendBoth || !hasNetworkCoach}
                  data-send-target="network"
                  onChange={(e) => {
                    setSendBoth(false);
                    setSendToNetwork(e.target.checked);
                  }}
                />
                <span>
                  {zh
                    ? `发给${activePersona?.kind === "network" ? activePersona.name : "真实教练"}`
                    : `Send to ${activePersona?.kind === "network" ? activePersona.name : "coach"}`}
                  {hasNetworkCoach ? (
                    <>
                      <span className="ml-1 text-amber-800 dark:text-amber-200">
                        {zh
                          ? formatDraftPriceZh(networkPriceTier.chatPerQuestionCny)
                          : `¥${networkPriceTier.chatPerQuestionCny}`}
                      </span>
                      <span className="ml-1 text-emerald-700 dark:text-emerald-300" data-coach-free-remaining="true">
                        {zh ? freeLabelZh("network", networkFreeLeft) : freeLabelEn("network", networkFreeLeft)}
                      </span>
                    </>
                  ) : null}
                </span>
              </label>
            </div>
            {effectiveSendNetwork && publishedCoaches.length > 0 ? (
              <div
                className="flex flex-wrap gap-2 rounded-md border border-dashed border-border px-2 py-2"
                data-multi-network-coach-targets="true"
              >
                <p className="w-full text-[10px] text-muted-foreground">
                  {zh
                    ? "先写留言/传视频，再多选或全选本城认证教练（不必先选定）；发 N 位扣 N 条真人免费额度。AI 教练不按城市过滤。"
                    : "Write/attach first, then multi-select or select-all certified coaches in this city (no pre-bind). N coaches = N free credits. AI Coach is not city-filtered."}
                </p>
                <label className="flex w-full flex-wrap items-center gap-2 text-[11px]" data-coach-city-filter="dual">
                  <span className="font-semibold text-muted-foreground">{zh ? "城市" : "City"}</span>
                  <select
                    className="min-w-[8rem] flex-1 rounded border border-border bg-background px-2 py-1 text-xs"
                    value={coachCityId}
                    data-coach-city-select="dual"
                    onChange={(e) => onCoachCityPick(e.target.value)}
                  >
                    {cityOptionsForLocale(zh ? "zh" : "en").map((c) => (
                      <option key={c.id} value={c.id}>
                        {zh ? c.zh : c.en}
                      </option>
                    ))}
                  </select>
                  <span className="text-muted-foreground">{labelForCityId(coachCityId, zh ? "zh" : "en")}</span>
                </label>
                <div className="flex w-full flex-wrap gap-2">
                  <Button type="button" variant="outline" size="sm" onClick={() => selectAllModalCoaches()}>
                    {zh ? "全选" : "Select all"}
                  </Button>
                  <Button type="button" variant="ghost" size="sm" onClick={() => clearModalCoaches()}>
                    {zh ? "清空" : "Clear"}
                  </Button>
                </div>
                {publishedCoaches.map((c) => {
                  const checked = modalCoachIds.includes(c.coachId);
                  return (
                    <label key={c.coachId} className="inline-flex items-center gap-1.5 text-xs">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => {
                          const next = checked
                            ? modalCoachIds.filter((id) => id !== c.coachId)
                            : [...modalCoachIds, c.coachId];
                          setModalCoachIds(next);
                          if (next.length && !sendToNetwork && !sendBoth) setSendToNetwork(true);
                        }}
                      />
                      <span>{c.displayName}</span>
                    </label>
                  );
                })}
              </div>
            ) : null}
            <label className="flex items-start gap-2 text-xs font-medium" data-coach-send-both="true">
              <input
                type="checkbox"
                className="mt-0.5"
                checked={sendBoth}
                disabled={!hasNetworkCoach}
                onChange={(e) => onToggleSendBoth(e.target.checked)}
              />
              <span>
                {zh
                  ? "同一问题同时发给双方（按两侧草案价分别计，暂不扣款）"
                  : "Send the same question to both (draft prices each; no charge yet)"}
              </span>
            </label>
            <div className="flex flex-wrap gap-2">
              <Input
                value={draft}
                onChange={(event) => {
                  setDraft(event.target.value);
                  if (error) setError("");
                }}
                placeholder={
                  zh
                    ? effectiveSendNetwork && !effectiveSendAi
                      ? "自由留言给真实教练（可附视频）…"
                      : "说说你想学什么…"
                    : effectiveSendNetwork && !effectiveSendAi
                      ? "Write freely to your coach…"
                      : "What do you want to learn?"
                }
                aria-label={t("coach.askAria")}
                className="h-10 min-w-[12rem] flex-1 bg-background"
                disabled={pending || attachBusy}
                data-coach-chip-draft-input="true"
              />
              {hasNetworkCoach ? (
                <Button
                  type="button"
                  variant="secondary"
                  className="h-10 shrink-0"
                  data-network-message-modal-entry="dual"
                  disabled={pending || attachBusy}
                  onClick={() => openMessageModal()}
                >
                  {zh ? "留言弹窗" : "Message"}
                </Button>
              ) : null}
              {hasNetworkCoach ? (
                <Button
                  type="button"
                  variant="outline"
                  className="h-10 shrink-0 px-3"
                  data-network-attach="true"
                  disabled={pending || attachBusy || !effectiveSendNetwork}
                  onClick={() => studentVideoInputRef.current?.click()}
                >
                  {zh ? "附视频" : "Video"}
                </Button>
              ) : null}
              <Button
                type="submit"
                className="h-10 px-4"
                disabled={pending || attachBusy || (!draft.trim() && !attachFile)}
              >
                {attachBusy
                  ? uploadPercent != null
                    ? zh
                      ? `上传中 ${uploadPercent}%`
                      : `Uploading ${uploadPercent}%`
                    : zh
                      ? "上传中…"
                      : "Uploading…"
                  : t("common.send")}
              </Button>
            </div>
            {uploadPercent != null ? (
              <div className="space-y-1" data-network-upload-progress="dual">
                <div className="h-2 overflow-hidden rounded bg-muted">
                  <div className="h-full bg-primary transition-[width]" style={{ width: `${uploadPercent}%` }} />
                </div>
                <p className="text-[10px] text-muted-foreground">
                  {zh
                    ? `上传进度 ${uploadPercent}% · ${formatBytes(uploadLoaded)} / ${formatBytes(uploadTotal || attachFile?.size || 0)}`
                    : `Upload ${uploadPercent}% · ${formatBytes(uploadLoaded)} / ${formatBytes(uploadTotal || attachFile?.size || 0)}`}
                </p>
              </div>
            ) : null}
            {sendFeedback ? (
              <p className="text-xs font-semibold text-emerald-700 dark:text-emerald-300" data-network-send-success="dual">
                {sendFeedback}
              </p>
            ) : null}
            {attachName ? (
              <p className="truncate text-xs text-muted-foreground" data-network-attach-name="true">
                {zh ? "已选视频：" : "Video: "}
                {attachName}
                <button
                  type="button"
                  className="ml-2 text-primary"
                  onClick={() => {
                    setAttachFile(null);
                    setAttachName("");
                  }}
                >
                  {zh ? "清除" : "Clear"}
                </button>
              </p>
            ) : null}
            {error ? <p className="text-xs font-medium text-destructive">{error}</p> : null}
            <p className="text-[10px] text-muted-foreground" data-pricing-draft-note="true">
              {zh
                ? `首次免费：AI 对话 ${AI_CHAT_FREE_TOTAL} 次 · AI 视频 ${AI_VIDEO_FREE_TOTAL} 次 · 真人 ${NETWORK_FREE_TOTAL} 次（按教练计，发 N 个扣 N）。用尽后显示草案价；本页仍不扣款、不接收银台。`
                : `Free: AI chat ×${AI_CHAT_FREE_TOTAL} · AI video ×${AI_VIDEO_FREE_TOTAL} · human ×${NETWORK_FREE_TOTAL} (per coach). Then draft prices; still no charge.`}
            </p>
          </form>
        </section>
      ) : null}

      {messageModalOpen ? (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/45 p-3 sm:items-center"
          data-network-message-modal="true"
          role="dialog"
          aria-modal="true"
          aria-label={zh ? "给真实教练留言" : "Message network coaches"}
          onClick={() => closeMessageModal()}
        >
          <div
            className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-xl border border-border bg-background p-4 shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-3 flex items-start justify-between gap-2">
              <div>
                <p className="text-base font-semibold">{zh ? "给真实教练留言" : "Message coaches"}</p>
                <p className="text-xs text-muted-foreground">
                  {zh
                    ? "先写留言/传视频，再多选或全选本城认证教练（无需先选定）。AI 教练不按城市过滤。"
                    : "Write/attach first, then multi-select or select-all certified coaches in this city (no pre-bind). AI Coach is not city-filtered."}
                </p>
              </div>
              <Button type="button" variant="ghost" size="sm" disabled={attachBusy} onClick={() => closeMessageModal()}>
                {zh ? "关闭" : "Close"}
              </Button>
            </div>
            <Textarea
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              placeholder={zh ? "先自由写下你的问题或想练的内容…" : "Write your question freely first…"}
              className="min-h-[96px]"
              disabled={attachBusy}
              data-compose-first="true"
            />
            {attachPreviewUrl ? (
              <video src={attachPreviewUrl} controls className="mt-3 max-h-48 w-full rounded-md bg-black" />
            ) : null}
            <div className="mt-3 flex flex-wrap gap-2">
              <Button type="button" variant="outline" disabled={attachBusy} onClick={() => modalVideoInputRef.current?.click()}>
                {zh ? "选择视频" : "Pick video"}
              </Button>
              <input
                ref={modalVideoInputRef}
                type="file"
                accept="video/*"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0] || null;
                  setAttachFile(f);
                  setAttachName(f?.name || "");
                  e.target.value = "";
                }}
              />
              {attachName ? (
                <button
                  type="button"
                  className="text-xs text-primary"
                  disabled={attachBusy}
                  onClick={() => {
                    setAttachFile(null);
                    setAttachName("");
                  }}
                >
                  {zh ? `清除 ${attachName}` : `Clear ${attachName}`}
                </button>
              ) : null}
            </div>
            <div className="mt-3 space-y-2 rounded-md border border-dashed border-border px-2 py-2" data-modal-coach-targets="true">
              <label className="flex flex-wrap items-center gap-2 text-[11px]" data-coach-city-filter="modal">
                <span className="font-semibold text-muted-foreground">{zh ? "城市" : "City"}</span>
                <select
                  className="min-w-[8rem] flex-1 rounded border border-border bg-background px-2 py-1 text-xs"
                  value={coachCityId}
                  data-coach-city-select="modal"
                  disabled={attachBusy}
                  onChange={(e) => onCoachCityPick(e.target.value)}
                >
                  {cityOptionsForLocale(zh ? "zh" : "en").map((c) => (
                    <option key={c.id} value={c.id}>
                      {zh ? c.zh : c.en}
                    </option>
                  ))}
                </select>
              </label>
              <div className="flex flex-wrap items-center gap-2">
                <p className="text-xs font-medium">{zh ? "选择收件真实教练" : "Choose recipient coaches"}</p>
                <Button type="button" variant="outline" size="sm" disabled={attachBusy || !publishedCoaches.length} onClick={() => selectAllModalCoaches()}>
                  {zh ? "全选" : "Select all"}
                </Button>
                <Button type="button" variant="ghost" size="sm" disabled={attachBusy} onClick={() => clearModalCoaches()}>
                  {zh ? "清空" : "Clear"}
                </Button>
              </div>
              <div className="flex flex-wrap gap-2">
                {publishedCoaches.map((c) => (
                  <label key={c.coachId} className="inline-flex items-center gap-1.5 rounded-md border border-border px-2 py-1 text-xs">
                    <input
                      type="checkbox"
                      checked={modalCoachIds.includes(c.coachId)}
                      onChange={() => toggleModalCoach(c.coachId)}
                      disabled={attachBusy}
                    />
                    <span>{c.displayName}</span>
                  </label>
                ))}
                {!publishedCoaches.length ? (
                  <p className="text-xs text-muted-foreground" data-empty-city={coachCityId}>
                    {zh ? "该城市暂无认证教练" : "No certified coaches in this city"}
                  </p>
                ) : null}
              </div>
            </div>
            {uploadPercent != null ? (
              <div className="mt-3 space-y-1" data-network-upload-progress="modal">
                <div className="h-2 overflow-hidden rounded bg-muted">
                  <div className="h-full bg-primary transition-[width]" style={{ width: `${uploadPercent}%` }} />
                </div>
                <p className="text-[10px] text-muted-foreground">
                  {zh
                    ? `上传进度 ${uploadPercent}% · ${formatBytes(uploadLoaded)} / ${formatBytes(uploadTotal || attachFile?.size || 0)}`
                    : `Upload ${uploadPercent}% · ${formatBytes(uploadLoaded)} / ${formatBytes(uploadTotal || attachFile?.size || 0)}`}
                </p>
              </div>
            ) : null}
            {sendFeedback ? (
              <p className="mt-2 text-xs font-semibold text-emerald-700" data-network-send-success="modal">
                {sendFeedback}
              </p>
            ) : null}
            {error ? <p className="mt-2 text-xs text-destructive">{error}</p> : null}
            <div className="mt-4 flex justify-end gap-2">
              <Button type="button" variant="ghost" disabled={attachBusy} onClick={() => closeMessageModal()}>
                {zh ? "取消" : "Cancel"}
              </Button>
              <Button
                type="button"
                disabled={attachBusy || (!draft.trim() && !attachFile) || modalCoachIds.length === 0}
                onClick={() => {
                  if (!modalCoachIds.length) {
                    setError(zh ? "请至少选择一位真实教练" : "Pick at least one coach");
                    return;
                  }
                  noteBillableSend({ networkCount: modalCoachIds.length });
                  void leaveStudentMessage(draft, {
                    targetCoachIds: modalCoachIds,
                    file: attachFile,
                    closeModal: true,
                  });
                }}
              >
                {attachBusy
                  ? uploadPercent != null
                    ? zh
                      ? `上传中 ${uploadPercent}%`
                      : `Uploading ${uploadPercent}%`
                    : zh
                      ? "上传中…"
                      : "Uploading…"
                  : zh
                    ? "发送留言"
                    : "Send"}
              </Button>
            </div>
          </div>
        </div>
      ) : null}

      {/* ZQ-179: AI-generated notice at page bottom — compact, not in header */}
      <p
        className="pt-4 text-center text-[10px] leading-4 text-muted-foreground"
        data-ai-generated-notice="true"
        data-ai-notice-placement="footer"
        role="note"
      >
        {zh
          ? "AI生成 · 本页 AI 教练回复由人工智能生成，仅供训练参考，不构成专业意见。"
          : "AI-generated · Coach replies are machine-generated for training reference only."}
      </p>
    </div>
  );
}

function PlanCard({
  plan,
  t,
}: {
  plan: CoachPlan;
  t: (key: string, vars?: Record<string, string | number>) => string;
}) {
  return (
    <div className="rounded-md border border-border bg-background px-3 py-2" data-plan="improve">
      <p className="text-xs font-semibold text-primary">{t("coach.improve")}</p>
      <p className="mt-1 font-semibold">{plan.title}</p>
      {plan.summary ? <p className="mt-1 text-xs text-muted-foreground">{plan.summary}</p> : null}
      {plan.items.length ? (
        <ul className="mt-2 list-disc space-y-1 pl-4 text-xs">
          {plan.items.map((item) => (
            <li key={item}>{item}</li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

function DrillCard({ drill, zh, compact }: { drill: CoachDrill; zh: boolean; compact?: boolean }) {
  const [open, setOpen] = useState(false);
  const preview = drill.steps.slice(0, 1);
  const rest = drill.steps.slice(1);
  return (
    <div
      className={cn(
        "rounded border border-border/80 bg-background/80",
        compact ? "px-2 py-1.5" : "px-3 py-2",
      )}
      data-coach-drill={drill.strokeId}
      data-drill-title={drill.title}
      data-drill-compact={compact ? "true" : undefined}
    >
      <p className={cn("font-semibold text-primary", compact ? "text-[10px]" : "text-xs")}>
        {zh ? "要点速览" : "Cue sheet"}
      </p>
      <p className={cn("mt-0.5 font-medium text-foreground", compact ? "text-xs" : "text-sm")}>{drill.title}</p>
      <ol className={cn("mt-1 space-y-1 text-muted-foreground", compact ? "text-[10px] leading-4" : "text-xs")} data-drill-steps="true">
        {(open ? drill.steps : preview).map((step) => (
          <li key={step.phase} data-drill-phase={step.phase}>
            <span className="font-semibold text-foreground">{step.phase}</span>
            <span className="text-muted-foreground"> · {(open ? step.cues : step.cues.slice(0, 2)).join("；")}</span>
          </li>
        ))}
      </ol>
      {rest.length ? (
        <button
          type="button"
          className="mt-1 text-[10px] font-semibold text-primary"
          data-drill-toggle="true"
          onClick={() => setOpen((v) => !v)}
        >
          {open ? (zh ? "收起" : "Hide") : zh ? `展开全部 ${drill.steps.length} 步` : `Show all ${drill.steps.length} steps`}
        </button>
      ) : null}
    </div>
  );
}

