/**
 * ZQ-194 · Real network coaches are city-scoped; AI coach is not.
 * City catalog / storage keys match 排行榜（@/lib/cities）.
 */

import {
  ALL_CITIES,
  CITY_STORAGE_KEY,
  DEFAULT_CITY_ID,
  citiesForLocale,
  getCity,
  loadStoredCityId,
  matchCityFromGeo,
  persistCityId,
  type City,
} from "@/lib/cities";

/** Known published coaches whose catalog city is missing / empty on prod. */
export const SEED_COACH_CITY_ID: Record<string, string> = {
  xu_shudong: "wuxi",
  nan_ge: "wuxi",
};

export type CoachCityFields = {
  coachId?: string;
  cityId?: string | null;
  city?: string | null;
  area?: string | null;
  nearestCourt?: string | null;
  styleTagline?: string | null;
  specialty?: string | null;
  achievements?: string | null;
};

function haystack(fields: CoachCityFields): string {
  return [
    fields.city,
    fields.area,
    fields.nearestCourt,
    fields.styleTagline,
    fields.specialty,
    fields.achievements,
  ]
    .map((s) => String(s || "").trim())
    .filter(Boolean)
    .join(" · ");
}

/** Resolve catalog cityId for a published coach profile / card. */
export function resolveCoachCityId(fields: CoachCityFields | null | undefined): string | null {
  if (!fields) return null;
  const explicit = String(fields.cityId || "").trim();
  if (explicit && getCity(explicit)) return explicit;

  const cityRaw = String(fields.city || "").trim();
  if (cityRaw) {
    const byId = getCity(cityRaw.toLowerCase());
    if (byId) return byId.id;
    const matched = matchCityFromGeo({ city: cityRaw, region: fields.area || "" });
    if (matched) return matched.id;
    const lower = cityRaw.toLowerCase();
    for (const c of ALL_CITIES) {
      if (c.zh === cityRaw || c.en.toLowerCase() === lower) return c.id;
      if (c.aliases.some((a) => a === lower || cityRaw.includes(a) || a.includes(lower))) {
        return c.id;
      }
    }
  }

  const blob = haystack(fields);
  if (blob) {
    const matched = matchCityFromGeo({ city: blob, region: "" });
    if (matched) return matched.id;
    const lowerBlob = blob.toLowerCase();
    for (const c of ALL_CITIES) {
      for (const a of c.aliases) {
        if (lowerBlob.includes(a) || blob.includes(c.zh)) return c.id;
      }
    }
  }

  const seed = SEED_COACH_CITY_ID[String(fields.coachId || "").trim()];
  if (seed && getCity(seed)) return seed;
  return null;
}

export function coachMatchesCity(
  fields: CoachCityFields | null | undefined,
  cityId: string | null | undefined,
): boolean {
  if (!cityId) return true;
  const resolved = resolveCoachCityId(fields);
  if (!resolved) return false;
  return resolved === cityId;
}

export function filterCoachesByCity<T extends CoachCityFields>(
  coaches: T[],
  cityId: string | null | undefined,
): T[] {
  if (!cityId) return coaches;
  return coaches.filter((c) => coachMatchesCity(c, cityId));
}

export type DefaultCitySource = "stored" | "profile" | "ip" | "default";

/**
 * Same priority as 排行榜 default city: 自选(localStorage) → 资料 → IP → 无锡.
 * AI coach never uses this filter.
 */
export async function resolveDefaultCityId(opts?: {
  locale?: string;
  profileCityId?: string | null;
}): Promise<{ cityId: string; source: DefaultCitySource }> {
  const locale = opts?.locale || "zh";
  const pool = citiesForLocale(locale);

  const stored = loadStoredCityId();
  if (stored && pool.some((c) => c.id === stored)) {
    return { cityId: stored, source: "stored" };
  }

  const profile = String(opts?.profileCityId || "").trim();
  if (profile && pool.some((c) => c.id === profile)) {
    return { cityId: profile, source: "profile" };
  }

  try {
    const res = await fetch("/tennis/api/geo/city", { credentials: "include" });
    if (res.ok) {
      const data = (await res.json()) as {
        cityId?: string;
        city?: string;
        region?: string;
        countryCode?: string;
      };
      if (data.cityId && pool.some((c) => c.id === data.cityId)) {
        return { cityId: data.cityId, source: "ip" };
      }
      const matched = matchCityFromGeo(data);
      if (matched && pool.some((c) => c.id === matched.id)) {
        return { cityId: matched.id, source: "ip" };
      }
    }
  } catch {
    /* fall through */
  }

  if (pool.some((c) => c.id === DEFAULT_CITY_ID)) {
    return { cityId: DEFAULT_CITY_ID, source: "default" };
  }
  return { cityId: pool[0]?.id || DEFAULT_CITY_ID, source: "default" };
}

/** Same-tab + cross-tab signal when coach/ladder city pick changes. */
export const COACH_CITY_EVENT = "tennis-coach-city-changed";

export function pickCoachCity(nextCityId: string, locale = "zh"): string {
  const pool = citiesForLocale(locale);
  const id =
    pool.some((c) => c.id === nextCityId) ? nextCityId : DEFAULT_CITY_ID;
  persistCityId(id);
  if (typeof window !== "undefined") {
    try {
      window.dispatchEvent(
        new CustomEvent(COACH_CITY_EVENT, { detail: { cityId: id } }),
      );
    } catch {
      /* ignore */
    }
  }
  return id;
}

export function cityOptionsForLocale(locale: string): City[] {
  return citiesForLocale(locale);
}

export function labelForCityId(cityId: string, locale: string): string {
  const c = getCity(cityId);
  if (!c) return cityId;
  return locale.toLowerCase().startsWith("zh") ? c.zh : c.en;
}

export { CITY_STORAGE_KEY, DEFAULT_CITY_ID, persistCityId, loadStoredCityId };
