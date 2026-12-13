/**
 * ZQ-203 「动态」: mixed feed of ALL match summaries + match videos
 * (highlight / post-match clips via highlightUrl) from confirmed public
 * city scores. No new content invented.
 */
import type { LadderFormat } from "@/lib/local-ladder";
import { listConfirmedScoresForCity, publicScore, type MatchScore } from "@/lib/match-scores";

export type MomentKind = "summary" | "highlight";

export type MomentItem = {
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

function hasText(v: unknown): boolean {
  return Boolean(String(v || "").trim());
}

/** One match may yield 0–2 feed rows (综述 / 精彩片段). Newest first. */
export function buildMomentsFeed(opts: {
  cityId?: string | null;
  format?: LadderFormat | null;
  limit?: number;
}): MomentItem[] {
  const limit = Math.max(1, Math.min(200, Number(opts.limit) || 80));
  const scores = listConfirmedScoresForCity({
    cityId: opts.cityId || null,
    format: opts.format || null,
  });
  const items: MomentItem[] = [];

  for (const raw of scores) {
    const pub = publicScore(raw) as ReturnType<typeof publicScore> & {
      description?: string;
      highlightUrl?: string;
      highlightName?: string;
    };
    const base = {
      scoreId: String(pub.id),
      playerA: String(pub.playerA || ""),
      playerB: String(pub.playerB || ""),
      sets: (Array.isArray(pub.sets) ? pub.sets : []) as [number, number][],
      winner: (pub.winner === "B" ? "B" : "A") as "A" | "B",
      confirmedAt: pub.confirmedAt ? String(pub.confirmedAt) : null,
      createdAt: String(pub.createdAt || ""),
    };
    const description = String(pub.description || "").trim();
    const highlightUrl = String(pub.highlightUrl || "").trim();
    const highlightName = String(pub.highlightName || "").trim();

    // Mixed feed: emit separate cards so each row is clearly 综述 or 精彩片段.
    if (hasText(description)) {
      items.push({
        id: `${base.scoreId}:summary`,
        kind: "summary",
        ...base,
        description,
        highlightUrl: "",
        highlightName: "",
      });
    }
    if (hasText(highlightUrl)) {
      items.push({
        id: `${base.scoreId}:highlight`,
        kind: "highlight",
        ...base,
        description: "",
        highlightUrl,
        highlightName,
      });
    }
  }

  items.sort((a, b) => {
    const ta = String(a.confirmedAt || a.createdAt || "");
    const tb = String(b.confirmedAt || b.createdAt || "");
    if (ta !== tb) return tb.localeCompare(ta);
    // Same match: summary before highlight for stable reading order.
    if (a.scoreId === b.scoreId && a.kind !== b.kind) {
      return a.kind === "summary" ? -1 : 1;
    }
    return a.id.localeCompare(b.id);
  });

  return items.slice(0, limit);
}

/** Keep MatchScore import used for type clarity in callers. */
export type { MatchScore };
