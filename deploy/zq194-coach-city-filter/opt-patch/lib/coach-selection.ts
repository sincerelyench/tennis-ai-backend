/**
 * Player-side coach selection. Only published coaches appear in the picker.
 * Selected coachId drives analysis / coach-tab demos + prompts.
 */

import {
  DEFAULT_COACH_ID,
  DEFAULT_COACH_NAME_ZH,
  normalizeDisplayName,
  type CoachPublishProfile,
  readSelectedCoachClient,
  writeSelectedCoachClient,
} from "@/lib/coach-publish";

export type PublishedCoachCard = {
  coachId: string;
  displayName: string;
  styleTagline: string;
  /** ZQ-182 short specialty under name. */
  specialty: string;
  /** ZQ-182 past achievements under name. */
  achievements: string;
  /** Offline reply window, e.g. 一般 24 小时内回复. */
  typicalReplyWindow: string;
  publishedAt: string | null;
  libraryStrokeCount: number;
  /** ZQ-194: free-text city + catalog cityId for 城市筛选. */
  city?: string;
  area?: string;
  nearestCourt?: string;
  cityId?: string | null;
};

/** Browser event after player picks a network coach — personas must reload. */
export const COACH_SELECTED_EVENT = "tennis-coach-selected";

const FAKE_NETWORK_COACH_IDS = new Set(["lin_kai", "linkai", "chen_xiao"]);
const FAKE_NETWORK_NAMES = /^(林凯教练|林凯|Coach Lin Kai|陈晓)$/i;

/** Real human network coaches only — hide seed fakes like 林凯. */
export function isRealNetworkCoachCard(
  card: { coachId?: string; displayName?: string } | null | undefined,
): boolean {
  if (!card) return false;
  const id = String(card.coachId || "").trim().toLowerCase();
  if (!id || id === "poppy" || id === "zhangqiu") return false;
  if (FAKE_NETWORK_COACH_IDS.has(id)) return false;
  const name = String(card.displayName || "").trim();
  if (!name || FAKE_NETWORK_NAMES.test(name)) return false;
  return true;
}

export function toPublishedCard(p: CoachPublishProfile): PublishedCoachCard {
  const specialty = String(p.specialty || "").trim() || String(p.styleTagline || "").trim();
  return {
    coachId: p.coachId,
    displayName: normalizeDisplayName(p.displayName) || DEFAULT_COACH_NAME_ZH,
    styleTagline: p.styleTagline || "",
    specialty,
    achievements: String(p.achievements || "").trim(),
    typicalReplyWindow: String(p.typicalReplyWindow || "").trim(),
    publishedAt: p.publishedAt,
    libraryStrokeCount: p.libraryStrokeCount,
    city: String(p.city || "").trim(),
    area: String(p.area || "").trim(),
    nearestCourt: String(p.nearestCourt || "").trim(),
    cityId: p.cityId ?? null,
  };
}

/** Resolve which coach materials analysis should use. */
export function resolveActiveCoachId(preferred?: string | null): string {
  if (preferred && preferred.trim()) return preferred.trim();
  return readSelectedCoachClient() || DEFAULT_COACH_ID;
}

export function selectCoach(coachId: string): string {
  return writeSelectedCoachClient(coachId);
}

export async function fetchPublishedCoaches(opts?: {
  cityId?: string | null;
}): Promise<PublishedCoachCard[]> {
  const cityId = String(opts?.cityId || "").trim();
  try {
    const q = new URLSearchParams({ published: "1" });
    if (cityId) q.set("cityId", cityId);
    const res = await fetch(`/tennis/api/coaches?${q.toString()}`, {
      credentials: "include",
    });
    if (res.ok) {
      const data = await res.json();
      const list = (data.coaches || []) as PublishedCoachCard[];
      return list
        .map((c) => ({
          ...c,
          displayName: normalizeDisplayName(c.displayName),
          specialty: String(c.specialty || c.styleTagline || "").trim(),
          achievements: String(c.achievements || "").trim(),
          typicalReplyWindow: String(c.typicalReplyWindow || "").trim(),
          city: String(c.city || "").trim(),
          area: String(c.area || "").trim(),
          nearestCourt: String(c.nearestCourt || "").trim(),
          cityId: c.cityId ?? null,
        }))
        .filter(isRealNetworkCoachCard);
    }
  } catch {
    /* local fallback */
  }
  try {
    const { listPublishedClient } = await import("@/lib/coach-publish");
    const { filterCoachesByCity, resolveCoachCityId } = await import("@/lib/coach-city");
    const all = listPublishedClient()
      .map(toPublishedCard)
      .map((c) => ({ ...c, cityId: c.cityId || resolveCoachCityId(c) }))
      .filter(isRealNetworkCoachCard);
    return cityId ? filterCoachesByCity(all, cityId) : all;
  } catch {
    return [];
  }
}

export async function fetchSelectedCoach(): Promise<{
  coachId: string;
  coach: PublishedCoachCard | null;
}> {
  try {
    const res = await fetch("/tennis/api/player/coach", { credentials: "include" });
    if (res.ok) {
      const data = await res.json();
      const coach = data.coach
        ? {
            ...data.coach,
            displayName: normalizeDisplayName(data.coach.displayName),
            specialty: String(data.coach.specialty || data.coach.styleTagline || "").trim(),
            achievements: String(data.coach.achievements || "").trim(),
            typicalReplyWindow: String(data.coach.typicalReplyWindow || "").trim(),
          }
        : null;
      return {
        coachId: data.coachId || DEFAULT_COACH_ID,
        coach: coach && isRealNetworkCoachCard(coach) ? coach : null,
      };
    }
  } catch {
    /* fall through */
  }
  const coachId = readSelectedCoachClient();
  return { coachId, coach: null };
}

export async function putSelectedCoach(coachId: string): Promise<string> {
  const id = selectCoach(coachId);
  try {
    await fetch("/tennis/api/player/coach", {
      method: "PUT",
      credentials: "include",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ coachId: id }),
    });
  } catch {
    /* local already written */
  }
  return id;
}
