/**
 * A generated bullet may not introduce numbers (metrics, team sizes, percentages)
 * that don't appear in its source achievement; and it may not claim sole
 * leadership/ownership words unless the source already does.
 */
const NUMBER = /\d+(?:[.,]\d+)?\s*(?:%|x|k|m|ms|s|percent)?/gi;
const OWNERSHIP =
  /\b(single-handedly|solely|led|spearheaded|owned|headed|managed a team)\b/gi;

export function bulletIsGrounded(bullet: string, source: string): boolean {
  const src = source.toLowerCase();
  for (const m of bullet.matchAll(NUMBER)) {
    if (!src.includes(m[0].trim().toLowerCase())) return false;
  }
  for (const m of bullet.matchAll(OWNERSHIP)) {
    if (!src.includes(m[0].toLowerCase())) return false;
  }
  return true;
}
