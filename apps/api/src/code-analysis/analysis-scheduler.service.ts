import { InjectQueue } from '@nestjs/bullmq';
import { Injectable, Logger } from '@nestjs/common';
import type { Queue } from 'bullmq';
import { ConsentCoreService } from '../consent/consent-core.service.js';
import { PrismaService } from '../database/prisma.service.js';
import type { AnalysisMode } from '../generated/prisma/enums.js';
import {
  JobName,
  QueueName,
  type AnalyzePullRequestJob,
} from '../queue/queues.js';

export interface AnalysisOwner {
  /** The DevTrack user whose consent governs this PR: the one who connected the PR author's identity. */
  userId: string;
}

/**
 * Decides whether a PR may be analyzed, creates the versioned CodeAnalysis row, and
 * enqueues it. The worker re-checks everything right before calling the provider.
 */
@Injectable()
export class AnalysisScheduler {
  private readonly logger = new Logger(AnalysisScheduler.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly consent: ConsentCoreService,
    @InjectQueue(QueueName.CODE_ANALYSIS)
    private readonly queue: Queue<AnalyzePullRequestJob>,
  ) {}

  /** The user whose work this PR is, if its author is a connected identity in the workspace. */
  async ownerOf(
    workspaceId: string,
    pullRequestId: string,
  ): Promise<AnalysisOwner | null> {
    const pr = await this.prisma.pullRequest.findFirst({
      where: { id: pullRequestId, workspaceId },
      select: { authorGithubUserId: true },
    });
    if (!pr?.authorGithubUserId) return null;
    const account = await this.prisma.gitHubAccount.findFirst({
      where: {
        workspaceId,
        githubUserId: pr.authorGithubUserId,
        status: { not: 'DISCONNECTED' },
      },
      select: { connectedByUserId: true },
    });
    return account ? { userId: account.connectedByUserId } : null;
  }

  /** After sync: analyze merged PRs automatically when the repo opted in and the author consented. */
  async maybeAutoEnqueue(workspaceId: string, pullRequestId: string) {
    const pr = await this.prisma.pullRequest.findFirst({
      where: { id: pullRequestId, workspaceId },
      select: {
        isMerged: true,
        repository: { select: { aiAnalysisEnabled: true } },
        _count: { select: { analyses: true } },
      },
    });
    if (
      !pr?.isMerged ||
      !pr.repository.aiAnalysisEnabled ||
      pr._count.analyses > 0
    )
      return null;
    const owner = await this.ownerOf(workspaceId, pullRequestId);
    if (!owner) return null;
    const settings = await this.prisma.privacySettings.findUnique({
      where: { workspaceId },
    });
    const mode: AnalysisMode = settings?.metadataOnlyMode
      ? 'METADATA_ONLY'
      : 'DIFF_AND_METADATA';
    const consent = await this.consent.active(
      workspaceId,
      owner.userId,
      mode === 'METADATA_ONLY' ? 'PR_METADATA_ANALYSIS' : 'PR_DIFF_ANALYSIS',
    );
    if (!consent) return null;
    return this.enqueue(
      workspaceId,
      pullRequestId,
      mode,
      owner.userId,
      consent.id,
      null,
    );
  }

  /** Creates the next analysis version and queues it. */
  async enqueue(
    workspaceId: string,
    pullRequestId: string,
    mode: AnalysisMode,
    ownerUserId: string,
    consentId: string | null,
    requestedByUserId: string | null,
    requestId?: string | null,
  ) {
    const analysis = await this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${pullRequestId}))`;
      const last = await tx.codeAnalysis.findFirst({
        where: { pullRequestId },
        orderBy: { analysisVersion: 'desc' },
        select: { analysisVersion: true },
      });
      return tx.codeAnalysis.create({
        data: {
          workspaceId,
          pullRequestId,
          analysisVersion: (last?.analysisVersion ?? 0) + 1,
          mode,
          status: 'PENDING',
          consentId,
          requestedByUserId: requestedByUserId ?? ownerUserId,
          technologies: [],
          limitations: [],
        },
      });
    });
    await this.queue.add(
      JobName.ANALYZE_PULL_REQUEST,
      {
        v: 1,
        workspaceId,
        codeAnalysisId: analysis.id,
        requestedByUserId,
        requestId: requestId ?? null,
      },
      { jobId: `analysis.${analysis.id}`, attempts: 3 },
    );
    return analysis;
  }
}
