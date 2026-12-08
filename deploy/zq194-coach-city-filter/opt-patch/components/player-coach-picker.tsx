"use client";

/**
 * ZQ-194 · Browse published real coaches by city (no 「选定教练」bind).
 * Send targets are chosen later in the compose → multi-select flow.
 */

import { useCallback, useEffect, useMemo, useState } from "react";
import { DEFAULT_COACH_NAME_ZH } from "@/lib/coach-publish";
import {
  isRealNetworkCoachCard,
  type PublishedCoachCard,
} from "@/lib/coach-selection";
import {
  DEFAULT_CITY_ID,
  cityOptionsForLocale,
  labelForCityId,
  pickCoachCity,
  resolveDefaultCityId,
} from "@/lib/coach-city";

type Locale = "zh" | "en";

type Props = {
  locale?: Locale;
  /** Optional: notify parent when city list reloads (for compose multi-select). */
  onCityChange?: (cityId: string, coaches: PublishedCoachCard[]) => void;
  /** @deprecated selection bind removed — kept for typecompat. */
  onSelect?: (coachId: string, card: PublishedCoachCard) => void;
};

function splitBioLines(raw: string | undefined | null): string[] {
  return String(raw || "")
    .split(/\n+| · /)
    .map((s) => s.trim())
    .filter(Boolean);
}

function copy(locale: Locale) {
  if (locale === "zh") {
    return {
      title: "本城认证教练",
      lead: "仅浏览资料；发留言时再多选发给谁。",
      brand: "涨球乐",
      empty: "该城市暂无认证教练。",
      loading: "加载教练…",
      error: "加载失败，请重试。",
      retry: "重试",
      specialtyPending: "特长待补充",
      achievementsPending: "过往成绩待补充",
      certLabel: "认证",
      achLabel: "成绩",
      replyLabel: "一般回复时间",
      replyFallback: "一般 24 小时内回复",
      cityLabel: "城市",
      cityHint: "默认与排行榜相同；可改选其他城市。AI 教练不按城市过滤。",
      expand: "展开履历",
      collapse: "收起",
      viewThread: "查看留言",
      citySourceStored: "自选城市",
      citySourceProfile: "资料城市",
      citySourceIp: "当前定位",
      citySourceDefault: "默认城市",
    };
  }
  return {
    title: "Certified coaches here",
    lead: "Browse only — pick recipients when you send.",
    brand: "涨球乐",
    empty: "No certified coaches in this city yet.",
    loading: "Loading coaches…",
    error: "Could not load. Try again.",
    retry: "Retry",
    specialtyPending: "Specialty pending",
    achievementsPending: "Achievements pending",
    certLabel: "Credentials",
    achLabel: "Results",
    replyLabel: "Typical reply window",
    replyFallback: "Usually replies within 24h",
    cityLabel: "City",
    cityHint: "Defaults match the ladder city. AI Coach is not city-filtered.",
    expand: "Expand bio",
    collapse: "Collapse",
    viewThread: "View notes",
    citySourceStored: "Your pick",
    citySourceProfile: "Profile city",
    citySourceIp: "Detected location",
    citySourceDefault: "Default city",
  };
}

export function PlayerCoachPicker({ locale = "zh", onCityChange, onSelect }: Props) {
  const t = copy(locale);
  const cityOptions = useMemo(() => cityOptionsForLocale(locale), [locale]);
  const [phase, setPhase] = useState<"loading" | "ready" | "error">("loading");
  const [coaches, setCoaches] = useState<PublishedCoachCard[]>([]);
  const [errMsg, setErrMsg] = useState("");
  const [cityId, setCityId] = useState(DEFAULT_CITY_ID);
  const [cityReady, setCityReady] = useState(false);
  const [citySource, setCitySource] = useState<"stored" | "profile" | "ip" | "default">(
    "default",
  );
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});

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
      const resolved = await resolveDefaultCityId({ locale, profileCityId });
      if (!cancelled) {
        setCityId(resolved.cityId);
        setCitySource(resolved.source);
        setCityReady(true);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [locale]);

  const load = useCallback(async () => {
    if (!cityReady) return;
    setPhase("loading");
    setErrMsg("");
    try {
      const q = new URLSearchParams({ published: "1", cityId });
      const listRes = await fetch(`/tennis/api/coaches?${q.toString()}`, {
        credentials: "include",
      });
      let list: PublishedCoachCard[] = [];
      if (listRes.ok) {
        const data = await listRes.json();
        list = ((data.coaches || []) as PublishedCoachCard[])
          .map((c) => ({
            ...c,
            specialty: String(c.specialty || c.styleTagline || "").trim(),
            achievements: String(c.achievements || "").trim(),
            typicalReplyWindow: String(c.typicalReplyWindow || "").trim(),
            city: String(c.city || "").trim(),
            cityId: c.cityId ?? null,
          }))
          .filter(isRealNetworkCoachCard);
      }
      setCoaches(list);
      onCityChange?.(cityId, list);
      setPhase("ready");
    } catch (e) {
      setErrMsg(String(e));
      setPhase("error");
    }
  }, [cityId, cityReady, onCityChange]);

  useEffect(() => {
    void load();
  }, [load]);

  function onPickCity(next: string) {
    const id = pickCoachCity(next, locale);
    setCityId(id);
    setCitySource("stored");
    void fetch("/tennis/api/auth/profile", {
      method: "PATCH",
      credentials: "include",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ cityId: id }),
    }).catch(() => {
      /* guest */
    });
  }

  const citySourceLabel =
    citySource === "stored"
      ? t.citySourceStored
      : citySource === "profile"
        ? t.citySourceProfile
        : citySource === "ip"
          ? t.citySourceIp
          : t.citySourceDefault;

  if (!cityReady || phase === "loading") {
    return (
      <div className="mx-auto w-full max-w-md px-4 py-2" data-coach-picker="loading">
        <p className="text-sm text-muted-foreground">{t.loading}</p>
      </div>
    );
  }

  if (phase === "error") {
    return (
      <div className="mx-auto w-full max-w-md space-y-2 px-4 py-2" data-coach-picker="error">
        <p className="text-sm text-destructive">{t.error}</p>
        {errMsg ? <p className="text-xs text-muted-foreground">{errMsg}</p> : null}
        <button
          type="button"
          className="rounded-lg bg-primary px-3 py-2 text-sm font-medium text-primary-foreground"
          onClick={() => void load()}
        >
          {t.retry}
        </button>
      </div>
    );
  }

  return (
    <div
      className="mx-auto w-full max-w-md space-y-3 px-1 py-1"
      data-coach-picker="true"
      data-coach-browse-only="true"
      data-zq="194"
      data-coach-city={cityId}
    >
      <header className="space-y-1 px-1">
        <p className="text-xs font-semibold text-primary">{t.brand}</p>
        <h2 className="text-base font-bold">{t.title}</h2>
        <p className="text-xs leading-5 text-muted-foreground">{t.lead}</p>
      </header>

      <div className="space-y-1.5 px-1" data-coach-city-filter="true">
        <label className="flex items-center justify-between gap-2 text-xs font-semibold text-muted-foreground">
          <span>{t.cityLabel}</span>
          <span className="font-normal" data-city-source={citySource}>
            {citySourceLabel} · {labelForCityId(cityId, locale)}
          </span>
        </label>
        <select
          className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm"
          value={cityId}
          aria-label={t.cityLabel}
          data-coach-city-select="true"
          onChange={(e) => onPickCity(e.target.value)}
        >
          {cityOptions.map((c) => (
            <option key={c.id} value={c.id}>
              {locale === "zh" ? c.zh : c.en}
            </option>
          ))}
        </select>
        <p className="text-[11px] leading-4 text-muted-foreground">{t.cityHint}</p>
      </div>

      {coaches.length === 0 ? (
        <p
          className="rounded-lg border border-dashed border-border p-4 text-sm text-muted-foreground"
          data-empty="true"
          data-empty-city={cityId}
        >
          {t.empty}
        </p>
      ) : (
        <ul className="space-y-2" role="list" data-real-network-coach-list="true">
          {coaches.map((c) => {
            const open = Boolean(expanded[c.coachId]);
            const certTags = splitBioLines(c.specialty);
            const achievementLines = splitBioLines(c.achievements);
            return (
              <li
                key={c.coachId}
                data-coach-id={c.coachId}
                data-coach-city-id={c.cityId || ""}
                data-expanded={open ? "1" : "0"}
                className="rounded-lg border border-border bg-card p-3"
              >
                <div className="flex items-start justify-between gap-3">
                  <p className="truncate text-base font-bold" data-coach-name="true">
                    {c.displayName || DEFAULT_COACH_NAME_ZH}
                  </p>
                  <div className="flex shrink-0 flex-col items-end gap-1">
                    <button
                      type="button"
                      className="text-xs font-semibold text-primary"
                      data-action="toggle-coach-bio"
                      onClick={() =>
                        setExpanded((prev) => ({ ...prev, [c.coachId]: !prev[c.coachId] }))
                      }
                    >
                      {open ? t.collapse : t.expand}
                    </button>
                    {onSelect ? (
                      <button
                        type="button"
                        className="text-[11px] font-medium text-muted-foreground"
                        data-action="view-coach-thread"
                        onClick={() => onSelect(c.coachId, c)}
                      >
                        {t.viewThread}
                      </button>
                    ) : null}
                  </div>
                </div>
                {open ? (
                  <div className="mt-2 space-y-2">
                    <div data-coach-specialty="true" data-coach-cert-tags="true">
                      <p className="text-[11px] font-semibold text-muted-foreground">{t.certLabel}</p>
                      {certTags.length ? (
                        <div className="mt-1 flex flex-wrap gap-1">
                          {certTags.map((tag) => (
                            <span
                              key={tag}
                              className="rounded border border-border/80 bg-muted/50 px-1.5 py-0.5 text-[11px] leading-4 text-foreground"
                              data-coach-cert-tag="true"
                            >
                              {tag}
                            </span>
                          ))}
                        </div>
                      ) : (
                        <p className="mt-1 text-sm text-muted-foreground" data-placeholder="true">
                          {t.specialtyPending}
                        </p>
                      )}
                    </div>
                    <div data-coach-achievements="true">
                      <p className="text-[11px] font-semibold text-muted-foreground">{t.achLabel}</p>
                      {achievementLines.length ? (
                        <ul className="mt-1 space-y-1">
                          {achievementLines.map((line) => (
                            <li
                              key={line}
                              className="text-xs leading-5 text-muted-foreground"
                              data-coach-achievement-line="true"
                            >
                              {line}
                            </li>
                          ))}
                        </ul>
                      ) : (
                        <p className="mt-1 text-xs text-muted-foreground" data-placeholder="true">
                          {t.achievementsPending}
                        </p>
                      )}
                    </div>
                    <p
                      className="text-[11px] leading-4 text-muted-foreground"
                      data-coach-reply-window="true"
                    >
                      <span className="font-semibold text-muted-foreground">{t.replyLabel}：</span>
                      {(c.typicalReplyWindow || "").trim() || t.replyFallback}
                    </p>
                  </div>
                ) : null}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

export default PlayerCoachPicker;
