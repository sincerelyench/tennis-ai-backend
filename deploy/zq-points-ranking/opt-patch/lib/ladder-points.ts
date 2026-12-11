/**
 * ZQ-200 · 排行榜「积分」维度（MVP）
 *
 * Elo-like single-match points. Separate from UTR/等级分 — does not change rating.
 *
 * E_A = 1 / (1 + 10^((R_B - R_A) / 0.8))
 * P_A = K * (E_actual - E_A), K = 32
 * E_actual = 1 win / 0.5 draw / 0 loss
 *
 * R = current ladder rating (UTR-style); if missing, self-level seed.
 * Initial points from self-level table; missing self-level → 3.0 → 1400.
 *
 * Not in this MVP: placement weighting, rematch decay, newbie protection,
 * walkover, 90-day decay, format coefficients, performance bonus.
 */

export const POINTS_K = 32;
/** Logistic scale for expected score (spec: 0.8). */
export const POINTS_DIFF_SCALE = 0.8;

/** Self-level → initial points (spec table). Intermediate values linear-interpolated. */
const INITIAL_POINTS_TABLE: ReadonlyArray<readonly [number, number]> = [
  [2.0, 1000],
  [2.5, 1200],
  [3.0, 1400],
  [3.5, 1650],
  [4.0, 1950],
  [4.5, 2300],
  [5.0, 2700],
];

const DEFAULT_SELF_LEVEL = 3.0;

export type MatchActual = 0 | 0.5 | 1;

/** Expected score for A given ratings R_A, R_B. */
export function expectedScore(ratingA: number, ratingB: number): number {
  return 1 / (1 + 10 ** ((ratingB - ratingA) / POINTS_DIFF_SCALE));
}

/**
 * Point delta for player A in one match.
 * P_A = K * (E_actual - E_A)
 */
export function pointsDelta(
  ratingA: number,
  ratingB: number,
  actual: MatchActual,
  k: number = POINTS_K,
): number {
  const ea = expectedScore(ratingA, ratingB);
  return k * (actual - ea);
}

/** Round for storage / display (1 decimal keeps Elo-like fractions readable). */
export function roundPoints(x: number): number {
  return Math.round(x * 10) / 10;
}

/** Initial points from self-level; missing / invalid → 1400 (level 3.0). */
export function initialPointsFromSelfLevel(selfLevel: number | null | undefined): number {
  const level =
    typeof selfLevel === "number" && Number.isFinite(selfLevel) ? selfLevel : DEFAULT_SELF_LEVEL;
  const table = INITIAL_POINTS_TABLE;
  if (level <= table[0][0]) return table[0][1];
  if (level >= table[table.length - 1][0]) return table[table.length - 1][1];
  for (let i = 0; i < table.length - 1; i++) {
    const [l0, p0] = table[i];
    const [l1, p1] = table[i + 1];
    if (level >= l0 && level <= l1) {
      if (l1 === l0) return p0;
      const t = (level - l0) / (l1 - l0);
      return Math.round(p0 + t * (p1 - p0));
    }
  }
  return 1400;
}

/**
 * Min confirmed ladder matches before dropping「暂定」label (display only).
 * 2.0–3.0 → 5; 3.5 → 10; 4.0+ → 15.
 */
export function provisionalMatchThreshold(selfLevel: number | null | undefined): number {
  const level =
    typeof selfLevel === "number" && Number.isFinite(selfLevel) ? selfLevel : DEFAULT_SELF_LEVEL;
  if (level <= 3.0) return 5;
  if (level < 4.0) return 10;
  return 15;
}

export function isPointsProvisional(
  confirmedMatchCount: number,
  selfLevel: number | null | undefined,
): boolean {
  return confirmedMatchCount < provisionalMatchThreshold(selfLevel);
}

/** Map set winner to E_actual for side A. Draw → 0.5 (MVP scores rarely draw). */
export function actualForSideA(winner: "A" | "B" | "draw" | null | undefined): MatchActual {
  if (winner === "A") return 1;
  if (winner === "B") return 0;
  return 0.5;
}
