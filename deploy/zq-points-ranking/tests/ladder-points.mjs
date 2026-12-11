/** JS twin of opt-patch/lib/ladder-points.ts for node:test (keep in sync). */
export const POINTS_K = 32;
export const POINTS_DIFF_SCALE = 0.8;

const INITIAL_POINTS_TABLE = [
  [2.0, 1000],
  [2.5, 1200],
  [3.0, 1400],
  [3.5, 1650],
  [4.0, 1950],
  [4.5, 2300],
  [5.0, 2700],
];

const DEFAULT_SELF_LEVEL = 3.0;

export function expectedScore(ratingA, ratingB) {
  return 1 / (1 + 10 ** ((ratingB - ratingA) / POINTS_DIFF_SCALE));
}

export function pointsDelta(ratingA, ratingB, actual, k = POINTS_K) {
  const ea = expectedScore(ratingA, ratingB);
  return k * (actual - ea);
}

export function roundPoints(x) {
  return Math.round(x * 10) / 10;
}

export function initialPointsFromSelfLevel(selfLevel) {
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

export function provisionalMatchThreshold(selfLevel) {
  const level =
    typeof selfLevel === "number" && Number.isFinite(selfLevel) ? selfLevel : DEFAULT_SELF_LEVEL;
  if (level <= 3.0) return 5;
  if (level < 4.0) return 10;
  return 15;
}

export function isPointsProvisional(confirmedMatchCount, selfLevel) {
  return confirmedMatchCount < provisionalMatchThreshold(selfLevel);
}

export function actualForSideA(winner) {
  if (winner === "A") return 1;
  if (winner === "B") return 0;
  return 0.5;
}
