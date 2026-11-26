import { InjectQueue } from '@nestjs/bullmq';
import { Inject, Injectable, Logger } from '@nestjs/common';
import type { Queue } from 'bullmq';
import {
  AI_PROVIDER,
  AiProviderError,
  type AiProvider,
  type TokenUsage,
} from '../ai/ai-provider.js';
import { ConsentCoreService } from '../consent/consent-core.service.js';
import { PrismaService } from '../database/prisma.service.js';
import type { AnalysisOutcome, Prisma } from '../generated/prisma/client.js';
import { GitHubClientFactory } from '../github/github-client.factory.js';
import { GitHubError } from '../github/github-errors.js';
import {
  JobName,
  QueueName,
  type AchievementRefreshJob,
  type AnalyzePullRequestJob,
} from '../queue/queues.js';
import { UsageService } from '../usage/usage.service.js';
import { SummaryStaleMarker } from '../journal/stale-marker.service.js';
import {
  ChunkFindingsSchema,
  PRAnalysisSchema,
  SCHEMA_VERSION,
  type ChunkFindings,
} from './analysis.schema.js';
import { buildContext, type PrFileInput } from './context-builder.js';
import { validateAnalysis } from './evidence-validator.js';
import {
  CHUNK_TASK,
  METADATA_TASK,
  PROMPT_VERSION,
  SYNTHESIS_TASK,
  SYSTEM_PROMPT,
} from './prompts/v1.js';

class SkipAnalysis extends Error {
  constructor(readonly outcome: AnalysisOutcome) {
    super(outcome);
  }
}

/**
 * Worker-side PR analysis (ai-code-analysis.md §3). Patch text is fetched from GitHub
 * just in time, held only in memory, redacted and bounded before submission, and
 * never persisted. The privacy guard runs again before EVERY provider call.
 */
@Injectable()
export class PrAnalyzer {
  private readonly logger = new Logger(PrAnalyzer.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly consent: ConsentCoreService,
    private readonly clients: GitHubClientFactory,
    private readonly usage: UsageService,
    private readonly stale: SummaryStaleMarker,
    @Inject(AI_PROVIDER) private readonly ai: AiProvider,
    @InjectQueue(QueueName.ACHIEVEMENT)
    private readonly achievementQueue: Queue<AchievementRefreshJob>,
  ) {}

  async run(
    job: AnalyzePullRequestJob,
    attempt: number,
    isFinalAttempt: boolean,
  ) {
    const analysis = await this.prisma.codeAnalysis.findFirst({
      where: { id: job.codeAnalysisId, workspaceId: job.workspaceId },
    });
    if (
      !analysis ||
      analysis.status === 'COMPLETED' ||
      analysis.status === 'SKIPPED' ||
      analysis.status === 'FAILED'
    )
      return;
    await this.prisma.codeAnalysis.update({
      where: { id: analysis.id },
      data: {
        status: 'PROCESSING',
        provider: this.ai.name,
        model: this.ai.model,
        promptVersion: PROMPT_VERSION,
        schemaVersion: SCHEMA_VERSION,
      },
    });

    const started = Date.now();
    const usage: TokenUsage = { inputTokens: 0, outputTokens: 0 };
    const stats = {
      chunks: 0,
      filesSubmitted: 0,
      filesSkipped: 0,
      redactions: 0,
    };
    const run = async (errorCode: string | null) => {
      await this.prisma.analysisRun.create({
        data: {
          workspaceId: analysis.workspaceId,
          codeAnalysisId: analysis.id,
          attempt,
          provider: this.ai.name,
          model: this.ai.model,
          promptVersion: PROMPT_VERSION,
          schemaVersion: SCHEMA_VERSION,
          inputTokens: usage.inputTokens,
          outputTokens: usage.outputTokens,
          estimatedCostUsd: this.ai.estimateCostUsd(usage).toFixed(6),
          durationMs: Date.now() - started,
          consentId: analysis.consentId,
          errorCode,
          ...stats,
        },
      });
      if (usage.inputTokens + usage.outputTokens > 0) {
        await this.usage.record({
          workspaceId: analysis.workspaceId,
          userId: analysis.requestedByUserId,
          kind: 'PR_ANALYSIS',
          provider: this.ai.name,
          model: this.ai.model,
          ...usage,
          estimatedCostUsd: this.ai.estimateCostUsd(usage),
          entityId: analysis.id,
        });
      }
    };

    try {
      const ctx = await this.guard(analysis.id);
      const { pr, repo } = ctx;
      const files = await this.prisma.pullRequestFile.findMany({
        where: { pullRequestId: pr.id },
        select: {
          id: true,
          filename: true,
          status: true,
          additions: true,
          deletions: true,
        },
      });
      const commits = await this.prisma.pullRequestCommit.findMany({
        where: { pullRequestId: pr.id },
        select: { message: true, authorGithubUserId: true },
      });

      // Just-in-time patch retrieval, in memory only.
      let inputs: PrFileInput[] = files.map((f) => ({ ...f, patch: null }));
      if (analysis.mode === 'DIFF_AND_METADATA') {
        const octokit = await this.clients.forAccount(
          analysis.workspaceId,
          ctx.githubAccountId,
        );
        const live = await octokit.paginate(octokit.rest.pulls.listFiles, {
          owner: repo.ownerLogin,
          repo: repo.name,
          pull_number: pr.number,
          per_page: 100,
        });
        const patches = new Map(live.map((f) => [f.filename, f.patch ?? null]));
        inputs = files.map((f) => ({
          ...f,
          patch: patches.get(f.filename) ?? null,
        }));
        if (!inputs.some((f) => f.patch))
          throw new SkipAnalysis('SKIPPED_NO_PATCH');
      }

      const built = buildContext(
        {
          title: pr.title,
          body: pr.body,
          baseBranch: pr.baseBranch,
          headBranch: pr.headBranch,
          commitMessages: commits.map((c) => c.message),
          coAuthored: commits.some((c) => /co-authored-by:/i.test(c.message)),
          authorIsSoleCommitter: commits.every(
            (c) =>
              c.authorGithubUserId !== null &&
              c.authorGithubUserId === pr.authorGithubUserId,
          ),
        },
        inputs,
        analysis.mode,
      );
      inputs = []; // release patch text
      stats.filesSubmitted = built.stats.filesSubmitted;
      stats.filesSkipped = built.stats.filesSkipped;
      stats.redactions = built.stats.redactions;
      if (analysis.mode === 'DIFF_AND_METADATA' && built.chunks.length === 0)
        throw new SkipAnalysis('SKIPPED_UNSUPPORTED_CONTENT');

      const common = [built.metadataSection, built.fileListSection];
      let synthesisSections = common;
      let task = METADATA_TASK;

      if (built.chunks.length === 1) {
        synthesisSections = [...common, ...built.chunks[0]];
        task = SYNTHESIS_TASK;
      } else if (built.chunks.length > 1) {
        const findings: ChunkFindings[] = [];
        for (const chunk of built.chunks) {
          await this.guard(analysis.id);
          const r = await this.ai.generateStructured({
            system: SYSTEM_PROMPT,
            task: CHUNK_TASK,
            sections: [built.fileListSection, ...chunk],
            schema: ChunkFindingsSchema,
            maxOutputTokens: 4096,
          });
          add(usage, r.usage);
          stats.chunks++;
          findings.push(r.data);
        }
        // Findings derive from untrusted content, so they stay in an untrusted section.
        synthesisSections = [
          ...common,
          { label: 'CHUNK_FINDINGS', content: JSON.stringify(findings) },
        ];
        task = SYNTHESIS_TASK;
      }

      await this.guard(analysis.id);
      const final = await this.ai.generateStructured({
        system: SYSTEM_PROMPT,
        task,
        sections: synthesisSections,
        schema: PRAnalysisSchema,
        maxOutputTokens: 8192,
      });
      add(usage, final.usage);
      stats.chunks++;

      const validated = validateAnalysis(
        final.data,
        files,
        built.ranges,
        built.submittedText,
      );
      const limitations = [
        ...built.limitations,
        ...(validated.analysis.limitations ?? []),
        ...validated.notes,
      ].slice(0, 15);
      const a = validated.analysis;

      await this.prisma.$transaction(async (tx) => {
        await tx.analysisEvidence.deleteMany({
          where: { codeAnalysisId: analysis.id },
        });
        await tx.analysisEvidence.createMany({
          data: validated.evidence.map((e) => ({
            ...e,
            workspaceId: analysis.workspaceId,
            codeAnalysisId: analysis.id,
          })),
        });
        await tx.codeAnalysis.update({
          where: { id: analysis.id },
          data: {
            status: 'COMPLETED',
            outcome: 'COMPLETED',
            problem: a.problem,
            summary: a.summary,
            implementation: a.implementation as Prisma.InputJsonValue,
            technologies: a.technologies,
            category: a.category,
            impactDescription: a.impact.description,
            impactVerified: a.impact.verified,
            impactMetric: a.impact.metric,
            resumeBullet: a.resumeBullet,
            confidence: a.confidence,
            limitations,
            analyzedAt: new Date(),
            errorCode: null,
          },
        });
      });
      await run(null);
      await this.stale.markForDate(
        analysis.workspaceId,
        pr.mergedAtGithub ?? pr.updatedAtGithub,
      );
      await this.achievementQueue.add(
        JobName.REFRESH_ACHIEVEMENTS,
        { v: 1, workspaceId: analysis.workspaceId },
        {
          jobId: `achievements.${analysis.workspaceId}.${Math.floor(Date.now() / 600_000)}`,
          delay: 120_000,
        },
      );
      this.logger.log('PR analyzed', {
        codeAnalysisId: analysis.id,
        pullRequestId: pr.id,
        chunks: stats.chunks,
        removedClaims: validated.removedClaims,
      });
    } catch (error) {
      if (error instanceof SkipAnalysis) {
        await this.finish(analysis.id, 'SKIPPED', error.outcome);
        await run(error.outcome);
        return;
      }
      if (error instanceof AiProviderError) {
        if (error.usage) add(usage, error.usage);
        await run(`AI_${error.kind}`);
        if (error.retryable && !isFinalAttempt) throw error; // BullMQ backs off and retries
        if (error.kind === 'INVALID_OUTPUT' && !isFinalAttempt) throw error;
        await this.finish(
          analysis.id,
          'FAILED',
          error.kind === 'INVALID_OUTPUT'
            ? 'FAILED_VALIDATION'
            : 'FAILED_PROVIDER',
          `AI_${error.kind}`,
        );
        return;
      }
      if (error instanceof GitHubError) {
        await run(error.code);
        if (error.retryable && !isFinalAttempt) throw error;
        await this.finish(analysis.id, 'FAILED', 'FAILED_PROVIDER', error.code);
        return;
      }
      await run('INTERNAL_ERROR');
      if (!isFinalAttempt) throw error;
      await this.finish(
        analysis.id,
        'FAILED',
        'FAILED_PROVIDER',
        'INTERNAL_ERROR',
      );
    }
  }

  /**
   * ai-code-analysis.md §5 privacy guard, re-run before each provider submission:
   * workspace and PR still exist, consent still active, repository AI still enabled,
   * an active identity can still reach the repo, and usage is within limits.
   */
  private async guard(codeAnalysisId: string) {
    const analysis = await this.prisma.codeAnalysis.findUnique({
      where: { id: codeAnalysisId },
      include: {
        pullRequest: {
          include: {
            repository: {
              include: {
                access: {
                  where: {
                    revokedAt: null,
                    githubAccount: { status: 'ACTIVE' },
                  },
                  take: 1,
                },
              },
            },
          },
        },
        workspace: true,
      },
    });
    if (!analysis || analysis.workspace.archivedAt)
      throw new SkipAnalysis('SKIPPED_REPOSITORY_EXCLUDED');
    const pr = analysis.pullRequest;
    const repo = pr.repository;
    if (!repo.aiAnalysisEnabled || !repo.isSelected)
      throw new SkipAnalysis('SKIPPED_REPOSITORY_EXCLUDED');
    if (
      !analysis.consentId ||
      !(await this.consent.stillActive(
        analysis.workspaceId,
        analysis.consentId,
      ))
    )
      throw new SkipAnalysis('SKIPPED_NO_CONSENT');
    const settings = await this.prisma.privacySettings.findUnique({
      where: { workspaceId: analysis.workspaceId },
    });
    if (settings?.metadataOnlyMode && analysis.mode === 'DIFF_AND_METADATA')
      throw new SkipAnalysis('SKIPPED_NO_CONSENT');
    const githubAccountId = repo.access[0]?.githubAccountId;
    if (!githubAccountId) throw new SkipAnalysis('SKIPPED_NO_PATCH');
    if (!(await this.usage.withinLimit(analysis.workspaceId)))
      throw new SkipAnalysis('SKIPPED_USAGE_LIMIT');
    return { pr, repo, githubAccountId };
  }

  private async finish(
    id: string,
    status: 'SKIPPED' | 'FAILED',
    outcome: AnalysisOutcome,
    errorCode?: string,
  ) {
    await this.prisma.codeAnalysis.update({
      where: { id },
      data: {
        status,
        outcome,
        errorCode: errorCode ?? outcome,
        analyzedAt: new Date(),
      },
    });
  }
}

function add(total: TokenUsage, u: TokenUsage) {
  total.inputTokens += u.inputTokens;
  total.outputTokens += u.outputTokens;
}
