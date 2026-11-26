/**
 * Heatmap intensity. A visualization metric, NOT a productivity score.
 *
 * v1: weighted = commits + 2·prsOpened + 3·prsMerged + 1.5·reviews, then
 * level = ceil(4 · weighted / max(weighted over the range)), so levels 0–4 are
 * relative to the user's own busiest day in the requested range.
 */
export const ACTIVITY_SCORE_VERSION = 'v1';

export interface DayCounts {
  commits: number;
  prsOpened: number;
  prsMerged: number;
  prsClosed: number;
  reviews: number;
}

export const weighted = (d: DayCounts) =>
  d.commits + 2 * d.prsOpened + 3 * d.prsMerged + 1.5 * d.reviews;

export function activityLevel(value: number, max: number): number {
  if (value <= 0 || max <= 0) return 0;
  return Math.min(4, Math.max(1, Math.ceil((4 * value) / max)));
}
