import { HttpStatus, Injectable } from '@nestjs/common';
import type { AuthUser, WorkspaceMembership } from '../auth/auth.types.js';
import { AnalysisScheduler } from '../code-analysis/analysis-scheduler.service.js';
import {
  AppException,
  conflict,
  ErrorCode,
  notFound,
} from '../common/error-codes.js';
import { addDays } from '../common/dates.js';
import { idCursorArgs, toPage, type Pagination } from '../common/pagination.js';
import { bigintToString } from '../common/json.js';
import { ConsentCoreService } from '../consent/consent-core.service.js';
import { PrismaService } from '../database/prisma.service.js';
import type { Prisma } from '../generated/prisma/client.js';
import { UsageService } from '../usage/usage.service.js';
import {
  toAnalysisResponse,
  toPullRequestResponse,
} from './pull-request.mapper.js';
import type {
  Analyze,
  ListAnalyses,
  ListPullRequests,
} from './pull-requests.schemas.js';

const latestAnalysis = {
  orderBy: { analysisVersion: 'desc' as const },
  take: 1,
  select: { id: true, status: true, category: true, analysisVersion: true },
};

@Injectable()
export class PullRequestsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly scheduler: AnalysisScheduler,
    private readonly consent: ConsentCoreService,
    private readonly usage: UsageService,
  ) {}

  async list(m: WorkspaceMembership, q: ListPullRequests) {
    const where: Prisma.PullRequestWhereInput = { workspaceId: m.workspaceId };
    if (q.repositoryId) where.repositoryId = q.repositoryId;
    if (q.state) where.state = q.state;
    if (q.isMerged !== undefined) where.isMerged = q.isMerged;
    if (q.author) where.authorLogin = { equals: q.author, mode: 'insensitive' };
    if (q.search) where.title = { contains: q.search, mode: 'insensitive' };
    if (q.from || q.to)
      where.createdAtGithub = {
        ...(q.from ? { gte: new Date(`${q.from}T00:00:00Z`) } : {}),
        ...(q.to ? { lt: new Date(`${addDays(q.to, 1)}T00:00:00Z`) } : {}),
      };
    if (q.category)
      where.analyses = { some: { status: 'COMPLETED', category: q.category } };
    if (q.githubAccountId) {
      const account = await this.prisma.gitHubAccount.findFirst({
        where: { id: q.githubAccountId, workspaceId: m.workspaceId },
        select: { githubUserId: true },
      });
      if (!account) throw notFound('GitHub account not found.');
      where.authorGithubUserId = account.githubUserId;
    }
    if (q.companyId)
      where.repository = {
        companyMappings: { some: { companyId: q.companyId } },
      };

    const rows = await this.prisma.pullRequest.findMany({
      where,
      orderBy: [
        // Prisma accepts `nulls` only on nullable columns; of the sort keys, only
        // mergedAtGithub is nullable (open PRs), and those sort after merged ones.
        q.sortBy === 'mergedAtGithub'
          ? { mergedAtGithub: { sort: q.sortOrder, nulls: 'last' } }
          : { [q.sortBy]: q.sortOrder },
        { id: q.sortOrder },
      ],
      include: {
        repository: { select: { id: true, fullName: true } },
        analyses: latestAnalysis,
      },
      ...idCursorArgs(q),
    });
    return toPage(rows, q.limit).map(toPullRequestResponse);
  }

  async listForRepository(
    m: WorkspaceMembership,
    repositoryId: string,
    q: ListPullRequests,
  ) {
    const repo = await this.prisma.repository.findFirst({
      where: { id: repositoryId, workspaceId: m.workspaceId },
    });
    if (!repo) throw notFound('Repository not found.');
    return this.list(m, { ...q, repositoryId });
  }

  async get(m: WorkspaceMembership, id: string) {
    const pr = await this.prisma.pullRequest.findFirst({
      where: { id, workspaceId: m.workspaceId },
      include: {
        repository: { select: { id: true, fullName: true } },
        analyses: latestAnalysis,
        _count: { select: { commits: true, files: true, reviews: true } },
      },
    });
    if (!pr) throw notFound('Pull request not found.');
    const authors = await this.prisma.pullRequestCommit.groupBy({
      by: ['authorGithubUserId', 'authorLogin'],
      where: { pullRequestId: pr.id },
      _count: true,
    });
    return {
      ...toPullRequestResponse(pr),
      body: pr.body,
      counts: pr._count,
      // Attribution signal (github-integration.md §8): who authored the commits, not just who opened the PR.
      commitAuthors: authors.map((a) => ({
        githubUserId: bigintToString(a.authorGithubUserId),
        login: a.authorLogin,
        commits: a._count,
      })),
      soleAuthor:
        authors.length === 1 &&
        authors[0].authorGithubUserId === pr.authorGithubUserId,
    };
  }

  async commits(m: WorkspaceMembership, id: string, page: Pagination) {
    await this.find(m.workspaceId, id);
    const rows = await this.prisma.pullRequestCommit.findMany({
      where: { pullRequestId: id, workspaceId: m.workspaceId },
      orderBy: { id: 'asc' },
      ...idCursorArgs(page),
    });
    return toPage(rows, page.limit).map((c) => ({
      id: c.id,
      sha: c.githubSha,
      message: c.message,
      author: {
        name: c.authorName,
        githubUserId: bigintToString(c.authorGithubUserId),
        login: c.authorLogin,
      },
      authoredAt: c.authoredAt,
      committedAt: c.committedAt,
      htmlUrl: c.htmlUrl,
    }));
  }

  async files(m: WorkspaceMembership, id: string, page: Pagination) {
    await this.find(m.workspaceId, id);
    const rows = await this.prisma.pullRequestFile.findMany({
      where: { pullRequestId: id, workspaceId: m.workspaceId },
      orderBy: { id: 'asc' },
      ...idCursorArgs(page),
    });
    return toPage(rows, page.limit).map((f) => ({
      id: f.id,
      filename: f.filename,
      previousFilename: f.previousFilename,
      status: f.status,
      additions: f.additions,
      deletions: f.deletions,
      changes: f.changes,
      patchStatus: f.patchStatus,
    }));
  }

  async reviews(m: WorkspaceMembership, id: string, page: Pagination) {
    await this.find(m.workspaceId, id);
    const rows = await this.prisma.pullRequestReview.findMany({
      where: { pullRequestId: id, workspaceId: m.workspaceId },
      orderBy: { id: 'asc' },
      ...idCursorArgs(page),
    });
    return toPage(rows, page.limit).map((r) => ({
      id: r.id,
      reviewer: {
        githubUserId: bigintToString(r.reviewerGithubUserId),
        login: r.reviewerLogin,
      },
      state: r.state,
      body: r.body,
      submittedAt: r.submittedAt,
      htmlUrl: r.htmlUrl,
    }));
  }

  /** Review comments are not ingested in V1 (not enabled or justified yet). */
  async comments(m: WorkspaceMembership, id: string) {
    await this.find(m.workspaceId, id);
    return { enabled: false, comments: [] };
  }

  async latestAnalysis(m: WorkspaceMembership, id: string) {
    await this.find(m.workspaceId, id);
    const a = await this.prisma.codeAnalysis.findFirst({
      where: { pullRequestId: id, workspaceId: m.workspaceId },
      orderBy: { analysisVersion: 'desc' },
      include: { evidence: true },
    });
    if (!a) throw notFound('This pull request has not been analyzed.');
    return toAnalysisResponse(a);
  }

  /**
   * Queues analysis after checking repository AI settings, consent of the person
   * whose work this is, and usage limits. `reanalyze` always creates a new version;
   * historical versions are never overwritten.
   */
  async analyze(
    user: AuthUser,
    m: WorkspaceMembership,
    id: string,
    body: Analyze,
    reanalyze: boolean,
    requestId?: string,
  ) {
    const pr = await this.prisma.pullRequest.findFirst({
      where: { id, workspaceId: m.workspaceId },
      include: { repository: true },
    });
    if (!pr) throw notFound('Pull request not found.');
    if (!pr.repository.aiAnalysisEnabled)
      throw new AppException(
        ErrorCode.REPOSITORY_AI_DISABLED,
        'AI analysis is disabled for this repository.',
        HttpStatus.CONFLICT,
      );

    const latest = await this.prisma.codeAnalysis.findFirst({
      where: { pullRequestId: pr.id },
      orderBy: { analysisVersion: 'desc' },
    });
    if (
      latest &&
      (latest.status === 'PENDING' || latest.status === 'PROCESSING')
    ) {
      throw conflict(
        'An analysis is already in progress for this pull request.',
        ErrorCode.ANALYSIS_IN_PROGRESS,
        { analysisId: latest.id },
      );
    }
    if (!reanalyze && !body.force && latest?.status === 'COMPLETED')
      return {
        analysisId: latest.id,
        status: latest.status,
        version: latest.analysisVersion,
      };

    const settings = await this.prisma.privacySettings.findUnique({
      where: { workspaceId: m.workspaceId },
    });
    const mode = settings?.metadataOnlyMode
      ? 'METADATA_ONLY'
      : body.analysisMode;
    const owner = await this.scheduler.ownerOf(m.workspaceId, pr.id);
    const consentUserId = owner?.userId ?? user.id;
    const scope =
      mode === 'METADATA_ONLY' ? 'PR_METADATA_ANALYSIS' : 'PR_DIFF_ANALYSIS';
    const consent = await this.consent.active(
      m.workspaceId,
      consentUserId,
      scope,
    );
    if (!consent) {
      throw new AppException(
        ErrorCode.CONSENT_REQUIRED,
        consentUserId === user.id
          ? 'Grant AI analysis consent first.'
          : 'The author of this pull request has not granted AI analysis consent.',
        HttpStatus.FORBIDDEN,
        { scope },
      );
    }
    await this.usage.assertWithinLimit(m.workspaceId);
    const a = await this.scheduler.enqueue(
      m.workspaceId,
      pr.id,
      mode,
      consentUserId,
      consent.id,
      user.id,
      requestId,
    );
    return { analysisId: a.id, status: a.status, version: a.analysisVersion };
  }

  async listAnalyses(m: WorkspaceMembership, q: ListAnalyses) {
    const rows = await this.prisma.codeAnalysis.findMany({
      where: {
        workspaceId: m.workspaceId,
        ...(q.status ? { status: q.status } : {}),
        ...(q.category ? { category: q.category } : {}),
        ...(q.pullRequestId ? { pullRequestId: q.pullRequestId } : {}),
      },
      orderBy: { id: 'desc' },
      ...idCursorArgs(q),
    });
    return toPage(rows, q.limit).map((a) => toAnalysisResponse(a));
  }

  async getAnalysis(m: WorkspaceMembership, analysisId: string) {
    const a = await this.prisma.codeAnalysis.findFirst({
      where: { id: analysisId, workspaceId: m.workspaceId },
      include: { evidence: true },
    });
    if (!a) throw notFound('Analysis not found.');
    return toAnalysisResponse(a);
  }

  async analysisStatus(m: WorkspaceMembership, analysisId: string) {
    const a = await this.prisma.codeAnalysis.findFirst({
      where: { id: analysisId, workspaceId: m.workspaceId },
      select: {
        id: true,
        status: true,
        outcome: true,
        errorCode: true,
        analyzedAt: true,
        updatedAt: true,
        runs: {
          orderBy: { createdAt: 'desc' },
          take: 1,
          select: { attempt: true, errorCode: true, createdAt: true },
        },
      },
    });
    if (!a) throw notFound('Analysis not found.');
    return {
      id: a.id,
      status: a.status,
      outcome: a.outcome,
      errorCode: a.errorCode,
      analyzedAt: a.analyzedAt,
      updatedAt: a.updatedAt,
      lastAttempt: a.runs[0] ?? null,
    };
  }

  private async find(workspaceId: string, id: string) {
    const pr = await this.prisma.pullRequest.findFirst({
      where: { id, workspaceId },
      select: { id: true },
    });
    if (!pr) throw notFound('Pull request not found.');
    return pr;
  }
}
