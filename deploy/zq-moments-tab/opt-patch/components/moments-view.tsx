"use client";

/**
 * ZQ-203 「动态」信息流（底栏第3个 Tab）：全部比赛综述 + 比赛视频混排。
 * 可按城市筛选；每条带双方名字与比分。游客可看。
 */
import { useCallback, useEffect, useMemo, useState } from "react";
import { useI18n } from "@/components/i18n-provider";
import {
  DEFAULT_CITY_ID,
  citiesForLocale,
  cityLabel,
  persistCityId,
  loadStoredCityId,
  type City,
} from "@/lib/cities";
import { cn } from "@/lib/utils";

type MomentKind = "summary" | "highlight";

type MomentItem = {
  id: string;
  kind: MomentKind;
  scoreId: string;
  playerA: string;
  playerB: string;
  sets: [number, number][];
  winner: "A" | "B";
  confirmedAt: string | null;
  createdAt: string;
  description: string;
  highlightUrl: string;
  highlightName: string;
};

function formatSets(sets: [number, number][]): string {
  return sets.map(([a, b]) => `${a}-${b}`).join(" · ");
}

function isHighlightVideoUrl(url: string) {
  return (
    /\.(mp4|webm|mov)(\?|$)/i.test(url) ||
    url.includes("/match-highlights/") ||
    url.includes("/coach-demos/")
  );
}

function MomentMedia({ url, name }: { url: string; name?: string }) {
  const { t } = useI18n();
  if (!url) return null;
  if (isHighlightVideoUrl(url)) {
    return (
      <video
        className="mt-2 max-h-56 w-full rounded-md bg-black"
        src={url}
        controls
        playsInline
        preload="metadata"
        data-moment-video="true"
      />
    );
  }
  return (
    <a
      href={url}
      target="_blank"
      rel="noreferrer"
      className="mt-2 inline-block text-xs font-medium text-primary underline-offset-2 hover:underline"
      data-moment-link="true"
    >
      {name || t("moments.openClip")}
    </a>
  );
}

export function MomentsView({ initialCityId }: { initialCityId?: string }) {
  const { t, locale } = useI18n();
  const cityOptions = useMemo(() => citiesForLocale(locale), [locale]);
  const [cityId, setCityId] = useState<string>(() => initialCityId || DEFAULT_CITY_ID);
  const [cityReady, setCityReady] = useState(Boolean(initialCityId));
  const [items, setItems] = useState<MomentItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);

  useEffect(() => {
    const stored = loadStoredCityId();
    if (stored && cityOptions.some((c) => c.id === stored)) {
      setCityId(stored);
    }
    setCityReady(true);
  }, [cityOptions]);

  useEffect(() => {
    if (!cityOptions.some((c) => c.id === cityId)) {
      const next = cityOptions.some((c) => c.id === DEFAULT_CITY_ID)
        ? DEFAULT_CITY_ID
        : cityOptions[0]?.id || DEFAULT_CITY_ID;
      setCityId(next);
    }
  }, [cityOptions, cityId]);

  const refresh = useCallback(async () => {
    if (!cityReady || !cityId) {
      setItems([]);
      setLoading(false);
      return;
    }
    setLoading(true);
    setLoadError(false);
    try {
      const q = new URLSearchParams({ cityId, limit: "80" });
      const res = await fetch(`/tennis/api/guest/moments?${q}`, { credentials: "include" });
      if (!res.ok) {
        setItems([]);
        setLoadError(true);
        return;
      }
      const data = (await res.json()) as { items?: MomentItem[]; ok?: boolean };
      setItems(Array.isArray(data.items) ? data.items : []);
    } catch {
      setItems([]);
      setLoadError(true);
    } finally {
      setLoading(false);
    }
  }, [cityId, cityReady]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  function onPickCity(next: string) {
    setCityId(next);
    persistCityId(next);
  }

  const cityMeta = cityOptions.find((c) => c.id === cityId);
  const cityName = cityMeta
    ? cityLabel(cityMeta, locale)
    : cityId;

  return (
    <div className="mx-auto w-full max-w-md space-y-4 px-4 py-4" data-page="moments" data-moments-city={cityId}>
      <div>
        <h1 className="text-base font-bold text-foreground">{t("moments.title")}</h1>
      </div>

      <section className="space-y-2" data-city-scope="true">
        <label className="block space-y-1">
          <span className="text-[11px] font-medium text-muted-foreground">{t("moments.cityLabel")}</span>
          <select
            data-city-select="true"
            value={cityId}
            onChange={(e) => onPickCity(e.target.value)}
            className="h-9 w-full rounded-lg border border-input bg-background px-2.5 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50"
            aria-label={t("moments.cityLabel")}
          >
            {cityOptions.map((c: City) => (
              <option key={c.id} value={c.id}>
                {cityLabel(c, locale)}
              </option>
            ))}
          </select>
        </label>
      </section>

      <section className="space-y-3" data-moments-feed="true" data-moments-count={items.length}>
        {loading ? (
          <p className="py-8 text-center text-sm text-muted-foreground" data-moments-loading="true">
            {t("moments.loading")}
          </p>
        ) : loadError ? (
          <div className="rounded-lg border border-dashed border-border bg-card px-4 py-8 text-center" data-moments-error="true">
            <p className="text-sm font-semibold text-foreground">{t("moments.loadError")}</p>
            <button
              type="button"
              className="mt-3 h-9 rounded-lg bg-primary px-4 text-sm font-semibold text-primary-foreground"
              onClick={() => void refresh()}
              data-moments-retry="true"
            >
              {t("moments.retry")}
            </button>
          </div>
        ) : items.length === 0 ? (
          <p className="py-10 text-center text-sm text-muted-foreground" data-moments-empty="true">
            {t("moments.empty", { city: cityName })}
          </p>
        ) : (
          items.map((item) => {
            const winnerName = item.winner === "B" ? item.playerB : item.playerA;
            const scoreLine = formatSets(item.sets);
            return (
              <article
                key={item.id}
                className="rounded-lg border border-border bg-card px-3 py-3"
                data-moment-item={item.kind}
                data-moment-score-id={item.scoreId}
              >
                <div className="flex items-center justify-between gap-2">
                  <span
                    className={cn(
                      "rounded px-1.5 py-0.5 text-[10px] font-semibold",
                      item.kind === "summary"
                        ? "bg-muted text-muted-foreground"
                        : "bg-primary/10 text-primary",
                    )}
                    data-moment-kind={item.kind}
                  >
                    {item.kind === "summary" ? t("moments.kindSummary") : t("moments.kindHighlight")}
                  </span>
                  {item.confirmedAt ? (
                    <time className="text-[10px] text-muted-foreground" dateTime={item.confirmedAt}>
                      {item.confirmedAt.slice(0, 10)}
                    </time>
                  ) : null}
                </div>
                <p className="mt-2 text-sm font-semibold text-foreground" data-moment-vs="true">
                  {t("moments.vs", { a: item.playerA, b: item.playerB })}
                </p>
                <p className="mt-0.5 text-xs text-muted-foreground" data-moment-score="true">
                  {scoreLine}
                  {winnerName ? ` · ${t("moments.winner", { name: winnerName })}` : ""}
                </p>
                {item.kind === "summary" && item.description ? (
                  <p className="mt-2 text-sm leading-6 text-foreground whitespace-pre-wrap" data-moment-summary="true">
                    {item.description}
                  </p>
                ) : null}
                {item.kind === "highlight" && item.highlightUrl ? (
                  <MomentMedia url={item.highlightUrl} name={item.highlightName} />
                ) : null}
              </article>
            );
          })
        )}
      </section>
    </div>
  );
}
