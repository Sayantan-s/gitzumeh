import type { PRAnalysis } from './analysis.schema.js';
import { rangeIsPlausible } from './patch.js';

export interface KnownFile {
  id: string;
  filename: string;
  status: string;
}

export interface ValidatedAnalysis {
  analysis: PRAnalysis;
  evidence: {
    pullRequestFileId: string;
    filePath: string;
    changeType: string;
    startLine: number | null;
    endLine: number | null;
    explanation: string;
  }[];
  removedClaims: number;
  removedEvidence: number;
  notes: string[];
}

const changeTypeFor = (status: string): 'added' | 'modified' | 'removed' =>
  status === 'added' ? 'added' : status === 'removed' ? 'removed' : 'modified';

/**
 * ai-code-analysis.md §8 post-validation. AI output is untrusted until it passes:
 *  - evidence paths must be files of this PR; change types come from GitHub, not the model
 *  - line ranges must fall inside the diff hunks the model was shown, else they're dropped
 *  - implementation claims left without evidence are removed
 *  - a metric survives only if it appears verbatim in the submitted evidence;
 *    otherwise it's null and impact is unverified
 */
export function validateAnalysis(
  raw: PRAnalysis,
  files: KnownFile[],
  ranges: Map<string, [number, number][]>,
  submittedText: string,
): ValidatedAnalysis {
  const byPath = new Map(files.map((f) => [f.filename, f]));
  const notes: string[] = [];
  let removedClaims = 0;
  let removedEvidence = 0;
  const evidence: ValidatedAnalysis['evidence'] = [];

  const implementation = raw.implementation
    .map((item) => {
      const kept = item.evidence.flatMap((ev) => {
        const file = byPath.get(ev.filePath);
        if (!file) {
          removedEvidence++;
          return [];
        }
        const fileRanges = ranges.get(file.filename);
        const plausible = fileRanges
          ? rangeIsPlausible(ev.startLine, ev.endLine, fileRanges)
          : ev.startLine == null && ev.endLine == null;
        const startLine = plausible ? (ev.startLine ?? null) : null;
        const endLine = plausible ? (ev.endLine ?? null) : null;
        if (!plausible)
          notes.push(`Dropped implausible line range for ${file.filename}.`);
        const changeType = changeTypeFor(file.status);
        evidence.push({
          pullRequestFileId: file.id,
          filePath: file.filename,
          changeType,
          startLine,
          endLine,
          explanation: item.description.slice(0, 500),
        });
        return [{ filePath: file.filename, changeType, startLine, endLine }];
      });
      return { description: item.description, evidence: kept };
    })
    .filter((item) => {
      if (item.evidence.length === 0) {
        removedClaims++;
        return false;
      }
      return true;
    });

  let { metric, verified } = raw.impact;
  if (metric !== null && !submittedText.includes(metric.trim())) {
    metric = null;
    notes.push('Removed a metric that does not appear in the evidence.');
  }
  if (metric === null) verified = false;

  let confidence = raw.confidence;
  if (removedClaims > 0) confidence = Math.min(confidence, 0.6);
  if (implementation.length === 0) confidence = Math.min(confidence, 0.3);
  if (removedClaims > 0)
    notes.push(`Removed ${removedClaims} claim(s) without valid evidence.`);
  if (removedEvidence > 0)
    notes.push(
      `Removed ${removedEvidence} evidence reference(s) to files outside this PR.`,
    );

  const technologies = [
    ...new Set(raw.technologies.map((t) => t.trim()).filter(Boolean)),
  ].slice(0, 20);
  return {
    analysis: {
      ...raw,
      implementation,
      technologies,
      impact: { ...raw.impact, metric, verified },
      confidence: Math.round(confidence * 100) / 100,
    },
    evidence,
    removedClaims,
    removedEvidence,
    notes,
  };
}
