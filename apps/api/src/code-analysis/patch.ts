/** Unified-diff helpers: annotate lines with new-file numbers and collect changed ranges. */

export interface AnnotatedPatch {
  text: string;
  /** New-file line ranges touched by the hunks, for validating evidence. */
  ranges: [number, number][];
  truncated: boolean;
}

const HUNK = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/;

/**
 * Prefixes each added/context line with its new-file line number (`+ 42| code`)
 * so the model can cite real line ranges, and truncates to `maxChars`.
 */
export function annotatePatch(patch: string, maxChars: number): AnnotatedPatch {
  const out: string[] = [];
  const ranges: [number, number][] = [];
  let newLine = 0;
  let size = 0;
  let truncated = false;
  for (const line of patch.split('\n')) {
    const h = HUNK.exec(line);
    let rendered: string;
    if (h) {
      newLine = Number(h[3]);
      const count = h[4] === undefined ? 1 : Number(h[4]);
      if (count > 0) ranges.push([newLine, newLine + count - 1]);
      rendered = line;
    } else if (line.startsWith('+')) {
      rendered = `+${String(newLine).padStart(5)}| ${line.slice(1)}`;
      newLine++;
    } else if (line.startsWith('-')) {
      rendered = `-     | ${line.slice(1)}`;
    } else if (line.startsWith('\\')) {
      rendered = line;
    } else {
      rendered = ` ${String(newLine).padStart(5)}| ${line.slice(1)}`;
      newLine++;
    }
    if (size + rendered.length + 1 > maxChars) {
      truncated = true;
      break;
    }
    out.push(rendered);
    size += rendered.length + 1;
  }
  if (truncated) out.push('… [diff truncated to fit the analysis budget]');
  return { text: out.join('\n'), ranges, truncated };
}

export function rangeIsPlausible(
  start: number | null | undefined,
  end: number | null | undefined,
  ranges: [number, number][],
  slack = 3,
): boolean {
  if (start == null && end == null) return true;
  const s = start ?? end!;
  const e = end ?? start!;
  if (s <= 0 || e < s) return false;
  return ranges.some(([a, b]) => s >= a - slack && e <= b + slack);
}
