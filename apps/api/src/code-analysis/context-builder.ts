import type { UntrustedSection } from '../ai/ai-provider.js';
import { classifyFile, type FileDecision } from './file-filter.js';
import { annotatePatch } from './patch.js';
import { redactSecrets } from './secret-redactor.js';

export const BUDGETS = {
  perFileChars: 8_000,
  perChunkChars: 28_000,
  perPrChars: 140_000,
  maxFilesWithDiff: 80,
  maxChunks: 6,
  bodyChars: 4_000,
  commitMessagesChars: 4_000,
};

export interface PrFileInput {
  filename: string;
  status: string;
  additions: number | null;
  deletions: number | null;
  patch?: string | null;
}

export interface PrMetadataInput {
  title: string;
  body: string | null;
  baseBranch: string | null;
  headBranch: string | null;
  commitMessages: string[];
  coAuthored: boolean;
  authorIsSoleCommitter: boolean;
}

export interface BuiltContext {
  metadataSection: UntrustedSection;
  fileListSection: UntrustedSection;
  chunks: UntrustedSection[][];
  /** Changed line ranges per submitted file, for evidence validation. */
  ranges: Map<string, [number, number][]>;
  stats: {
    filesSubmitted: number;
    filesSkipped: number;
    redactions: number;
    truncatedFiles: number;
    excluded: number;
  };
  limitations: string[];
  /** Concatenated submitted text, used to check that any metric appears verbatim. */
  submittedText: string;
}

const truncate = (s: string, n: number) =>
  s.length > n ? `${s.slice(0, n)}… [truncated]` : s;

/**
 * Builds the minimized, redacted, bounded context for one PR (ai-code-analysis.md §3–§5).
 * Files are prioritized (source, tests, config, docs), redacted before rendering, and
 * packed into chunks under per-file, per-chunk and per-PR budgets.
 */
export function buildContext(
  meta: PrMetadataInput,
  files: PrFileInput[],
  mode: 'DIFF_AND_METADATA' | 'METADATA_ONLY',
): BuiltContext {
  const limitations: string[] = [];
  let redactions = 0;

  const redact = (s: string) => {
    const r = redactSecrets(s);
    redactions += r.redactions;
    return r.text;
  };

  const metadataText = [
    `Title: ${redact(meta.title)}`,
    `Base branch: ${meta.baseBranch ?? 'unknown'}; head branch: ${meta.headBranch ?? 'unknown'}`,
    `Authorship: ${meta.authorIsSoleCommitter ? 'all commits by the PR author' : 'commits by more than one person'}${meta.coAuthored ? '; co-authored commits present' : ''}`,
    `Description:\n${redact(truncate(meta.body ?? '(none)', BUDGETS.bodyChars))}`,
    `Commit messages:\n${redact(truncate(meta.commitMessages.map((m) => `- ${m.split('\n')[0]}`).join('\n'), BUDGETS.commitMessagesChars))}`,
  ].join('\n');

  const classified = files.map((f) => ({ f, c: classifyFile(f.filename) }));
  const excluded = classified.filter((x) => x.c.decision === 'exclude').length;
  const listed = classified.filter((x) => x.c.decision !== 'exclude');
  const fileListText = listed
    .map(
      ({ f, c }) =>
        `${f.status.padEnd(9)} +${f.additions ?? 0}/-${f.deletions ?? 0}  ${f.filename}${c.decision === 'metadata' ? `  (${c.reason}, content not provided)` : ''}`,
    )
    .join('\n');
  if (excluded > 0)
    limitations.push(
      `${excluded} generated, vendored or credential files were excluded from analysis.`,
    );

  const chunks: UntrustedSection[][] = [];
  const ranges = new Map<string, [number, number][]>();
  let filesSubmitted = 0;
  let filesSkipped = 0;
  let truncatedFiles = 0;
  let total = 0;
  const submitted: string[] = [metadataText];

  if (mode === 'DIFF_AND_METADATA') {
    const order: FileDecision[] = ['analyze', 'context'];
    const candidates = classified
      .filter((x) => order.includes(x.c.decision))
      .sort(
        (a, b) =>
          a.c.priority - b.c.priority ||
          (b.f.additions ?? 0) +
            (b.f.deletions ?? 0) -
            ((a.f.additions ?? 0) + (a.f.deletions ?? 0)),
      );

    let current: UntrustedSection[] = [];
    let currentSize = 0;
    for (const { f, c } of candidates) {
      if (!f.patch) {
        filesSkipped++;
        continue;
      }
      if (
        filesSubmitted >= BUDGETS.maxFilesWithDiff ||
        total >= BUDGETS.perPrChars ||
        (c.decision === 'context' && total > BUDGETS.perPrChars * 0.8)
      ) {
        filesSkipped++;
        continue;
      }
      // Redact first, then annotate: line numbers survive redaction.
      const annotated = annotatePatch(
        redact(f.patch),
        Math.min(BUDGETS.perFileChars, BUDGETS.perPrChars - total),
      );
      if (annotated.truncated) truncatedFiles++;
      ranges.set(f.filename, annotated.ranges);
      const section: UntrustedSection = {
        label: `DIFF ${f.filename}`,
        content: annotated.text,
      };
      if (
        currentSize + annotated.text.length > BUDGETS.perChunkChars &&
        current.length > 0
      ) {
        chunks.push(current);
        current = [];
        currentSize = 0;
      }
      if (chunks.length >= BUDGETS.maxChunks) {
        filesSkipped++;
        continue;
      }
      current.push(section);
      currentSize += annotated.text.length;
      total += annotated.text.length;
      filesSubmitted++;
      submitted.push(annotated.text);
    }
    if (current.length > 0 && chunks.length < BUDGETS.maxChunks)
      chunks.push(current);
    if (filesSkipped > 0)
      limitations.push(
        `${filesSkipped} changed files were not analyzed (no patch available from GitHub or outside the analysis budget).`,
      );
    if (truncatedFiles > 0)
      limitations.push(
        `${truncatedFiles} file diffs were truncated to fit the analysis budget.`,
      );
  } else {
    limitations.push('Metadata-only analysis: no code was analyzed.');
  }

  return {
    metadataSection: { label: 'PR_METADATA', content: metadataText },
    fileListSection: {
      label: 'CHANGED_FILES',
      content: fileListText || '(no files)',
    },
    chunks,
    ranges,
    stats: {
      filesSubmitted,
      filesSkipped,
      redactions,
      truncatedFiles,
      excluded,
    },
    limitations,
    submittedText: submitted.join('\n'),
  };
}
