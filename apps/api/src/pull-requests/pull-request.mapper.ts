import { bigintToString } from '../common/json.js';
import type {
  AnalysisEvidence,
  CodeAnalysis,
  PullRequest,
} from '../generated/prisma/client.js';

export function toPullRequestResponse(
  pr: PullRequest & {
    repository?: { id: string; fullName: string };
    analyses?: Pick<
      CodeAnalysis,
      'id' | 'status' | 'category' | 'analysisVersion'
    >[];
  },
) {
  return {
    id: pr.id,
    repository: pr.repository
      ? { id: pr.repository.id, fullName: pr.repository.fullName }
      : { id: pr.repositoryId },
    number: pr.number,
    title: pr.title,
    state: pr.state,
    isDraft: pr.isDraft,
    isMerged: pr.isMerged,
    author: {
      githubUserId: bigintToString(pr.authorGithubUserId),
      login: pr.authorLogin,
    },
    baseBranch: pr.baseBranch,
    headBranch: pr.headBranch,
    createdAt: pr.createdAtGithub,
    updatedAt: pr.updatedAtGithub,
    closedAt: pr.closedAtGithub,
    mergedAt: pr.mergedAtGithub,
    additions: pr.additions,
    deletions: pr.deletions,
    changedFiles: pr.changedFiles,
    commitsCount: pr.commitsCount,
    htmlUrl: pr.htmlUrl,
    lastFetchedAt: pr.lastFetchedAt,
    latestAnalysis: pr.analyses?.[0]
      ? {
          id: pr.analyses[0].id,
          status: pr.analyses[0].status,
          category: pr.analyses[0].category,
          version: pr.analyses[0].analysisVersion,
        }
      : null,
  };
}

export function toAnalysisResponse(
  a: CodeAnalysis & { evidence?: AnalysisEvidence[] },
) {
  return {
    id: a.id,
    pullRequestId: a.pullRequestId,
    version: a.analysisVersion,
    mode: a.mode,
    status: a.status,
    outcome: a.outcome,
    problem: a.problem,
    summary: a.summary,
    implementation: a.implementation ?? [],
    technologies: a.technologies,
    category: a.category,
    impact:
      a.status === 'COMPLETED'
        ? {
            description: a.impactDescription,
            verified: a.impactVerified,
            metric: a.impactMetric,
          }
        : null,
    resumeBullet: a.resumeBullet,
    confidence: a.confidence,
    limitations: a.limitations,
    evidence: a.evidence?.map((e) => ({
      fileId: e.pullRequestFileId,
      filePath: e.filePath,
      changeType: e.changeType,
      startLine: e.startLine,
      endLine: e.endLine,
      explanation: e.explanation,
    })),
    provenance: {
      provider: a.provider,
      model: a.model,
      promptVersion: a.promptVersion,
      schemaVersion: a.schemaVersion,
      consentId: a.consentId,
    },
    errorCode:
      a.status === 'FAILED' || a.status === 'SKIPPED' ? a.errorCode : null,
    analyzedAt: a.analyzedAt,
    createdAt: a.createdAt,
  };
}
