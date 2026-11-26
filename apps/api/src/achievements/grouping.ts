/**
 * Candidate achievement grouping (development-roadmap.md Phase 6). Pure and
 * deterministic: pairwise similarity from files, modules, technologies, issue
 * references, titles and timing, then union-find clustering above a threshold.
 * Groups are proposals; users approve, edit, merge or split them.
 */
export interface GroupablePr {
  id: string;
  repositoryId: string;
  title: string;
  body: string | null;
  mergedAt: Date | null;
  files: string[];
  technologies: string[];
  category: string | null;
  confidence: number | null;
}

export const GROUPING_VERSION = 'grouping/v1';
const THRESHOLD = 0.45;
const MAX_GROUP = 12;
const SUBSTANTIAL = new Set([
  'feature',
  'architecture',
  'performance',
  'security',
  'integration',
  'infrastructure',
]);
const STOP = new Set([
  'the',
  'a',
  'an',
  'and',
  'or',
  'to',
  'of',
  'in',
  'for',
  'on',
  'with',
  'fix',
  'add',
  'update',
  'feat',
  'chore',
  'refactor',
  'wip',
  'pr',
  'from',
  'into',
  'by',
  'is',
]);

const jaccard = <T>(a: Set<T>, b: Set<T>) => {
  if (a.size === 0 || b.size === 0) return 0;
  let inter = 0;
  for (const x of a) if (b.has(x)) inter++;
  return inter / (a.size + b.size - inter);
};

const tokens = (s: string) =>
  new Set(
    s
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .filter((t) => t.length > 2 && !STOP.has(t)),
  );

const modules = (files: string[]) =>
  new Set(
    files
      .map((f) =>
        f
          .split('/')
          .slice(0, Math.min(2, f.split('/').length - 1))
          .join('/'),
      )
      .filter(Boolean),
  );

export function issueRefs(text: string): Set<string> {
  const refs = new Set<string>();
  for (const m of text.matchAll(/(?:^|[\s(])#(\d{1,7})\b/g))
    refs.add(`#${m[1]}`);
  for (const m of text.matchAll(/\b([A-Z][A-Z0-9]{1,9}-\d{1,6})\b/g))
    refs.add(m[1]); // JIRA-style keys
  return refs;
}

interface Features {
  files: Set<string>;
  modules: Set<string>;
  tech: Set<string>;
  title: Set<string>;
  issues: Set<string>;
}

export function similarity(
  a: GroupablePr,
  b: GroupablePr,
  fa: Features,
  fb: Features,
): number {
  const sharedIssue = [...fa.issues].some((i) => fb.issues.has(i));
  // Across repositories, only a shared issue reference is strong enough evidence.
  if (a.repositoryId !== b.repositoryId && !sharedIssue) return 0;
  let score =
    0.35 * jaccard(fa.files, fb.files) +
    0.15 * jaccard(fa.modules, fb.modules) +
    0.15 * jaccard(fa.tech, fb.tech) +
    0.15 * jaccard(fa.title, fb.title);
  if (sharedIssue) score += 0.3;
  if (a.category && a.category === b.category) score += 0.05;
  if (a.mergedAt && b.mergedAt) {
    const days =
      Math.abs(a.mergedAt.getTime() - b.mergedAt.getTime()) / 86_400_000;
    if (days <= 14) score += 0.1;
    else if (days > 60) score *= 0.5;
  }
  return Math.min(1, score);
}

export interface CandidateGroup {
  prIds: string[];
  confidence: number;
}

export function groupPullRequests(prs: GroupablePr[]): CandidateGroup[] {
  const features = new Map<string, Features>(
    prs.map((p) => [
      p.id,
      {
        files: new Set(p.files),
        modules: modules(p.files),
        tech: new Set(p.technologies.map((t) => t.toLowerCase())),
        title: tokens(p.title),
        issues: issueRefs(`${p.title}\n${p.body ?? ''}`),
      },
    ]),
  );

  const parent = new Map(prs.map((p) => [p.id, p.id]));
  const size = new Map(prs.map((p) => [p.id, 1]));
  const find = (x: string): string => {
    while (parent.get(x) !== x) {
      parent.set(x, parent.get(parent.get(x)!)!);
      x = parent.get(x)!;
    }
    return x;
  };

  const edges: { a: string; b: string; s: number }[] = [];
  for (let i = 0; i < prs.length; i++) {
    for (let j = i + 1; j < prs.length; j++) {
      const s = similarity(
        prs[i],
        prs[j],
        features.get(prs[i].id)!,
        features.get(prs[j].id)!,
      );
      if (s >= THRESHOLD) edges.push({ a: prs[i].id, b: prs[j].id, s });
    }
  }
  // Strongest links first, so size caps keep the most related PRs together.
  edges.sort(
    (x, y) => y.s - x.s || x.a.localeCompare(y.a) || x.b.localeCompare(y.b),
  );
  const strength = new Map<string, number[]>();
  for (const e of edges) {
    const ra = find(e.a);
    const rb = find(e.b);
    if (ra === rb) continue;
    if (size.get(ra)! + size.get(rb)! > MAX_GROUP) continue;
    parent.set(rb, ra);
    size.set(ra, size.get(ra)! + size.get(rb)!);
    strength.set(ra, [
      ...(strength.get(ra) ?? []),
      ...(strength.get(rb) ?? []),
      e.s,
    ]);
  }

  const groups = new Map<string, string[]>();
  for (const p of prs)
    groups.set(find(p.id), [...(groups.get(find(p.id)) ?? []), p.id]);

  const byId = new Map(prs.map((p) => [p.id, p]));
  const out: CandidateGroup[] = [];
  for (const [root, ids] of groups) {
    if (ids.length === 1) {
      // A single PR stands alone only if it's substantial and well understood.
      const p = byId.get(ids[0])!;
      if (
        p.category &&
        SUBSTANTIAL.has(p.category) &&
        (p.confidence ?? 0) >= 0.6
      )
        out.push({
          prIds: ids,
          confidence: Math.round((p.confidence ?? 0.6) * 100) / 100,
        });
      continue;
    }
    const links = strength.get(root) ?? [];
    const avg = links.reduce((a, b) => a + b, 0) / Math.max(1, links.length);
    out.push({
      prIds: [...ids].sort(),
      confidence: Math.round(Math.min(0.95, 0.4 + avg) * 100) / 100,
    });
  }
  return out.sort((a, b) => a.prIds[0].localeCompare(b.prIds[0]));
}
