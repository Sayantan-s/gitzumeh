import { createHash } from 'node:crypto';
import { Injectable, Logger } from '@nestjs/common';
import { ActivityRecorder } from '../activity/activity-recorder.service.js';
import { AnalysisScheduler } from '../code-analysis/analysis-scheduler.service.js';
import { SummaryStaleMarker } from '../journal/stale-marker.service.js';
import { PrismaService } from '../database/prisma.service.js';
import type { PatchStatus } from '../generated/prisma/client.js';
import type { GitHubClient } from '../github/github-client.factory.js';
import { classifyGitHubError } from '../github/github-errors.js';

export interface PullRequestSummary {
  number: number;
  updated_at: string;
}

export interface PrSyncResult {
  pullRequestId: string;
  commits: number;
  files: number;
  reviews: number;
  skipped: boolean;
  warnings: string[];
}

/** GitHub's PR files endpoint returns at most this many files. */
const MAX_PR_FILES = 3000;

/**
 * Imports one PR and its commits, changed-file metadata and reviews (github-integration.md §7).
 * Upserts on stable GitHub identifiers so reruns never duplicate. Patch text is
 * hashed and classified but never stored: analysis refetches it just in time.
 */
@Injectable()
export class PullRequestSyncService {
  private readonly logger = new Logger(PullRequestSyncService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly activity: ActivityRecorder,
    private readonly analysis: AnalysisScheduler,
    private readonly stale: SummaryStaleMarker,
  ) {}

  async sync(
    octokit: GitHubClient,
    ctx: {
      workspaceId: string;
      repositoryId: string;
      owner: string;
      repo: string;
    },
    number: number,
    opts: { force?: boolean; knownUpdatedAt?: string } = {},
  ): Promise<PrSyncResult> {
    const { workspaceId, repositoryId, owner, repo } = ctx;

    if (!opts.force && opts.knownUpdatedAt) {
      const existing = await this.prisma.pullRequest.findUnique({
        where: { repositoryId_number: { repositoryId, number } },
        select: { id: true, updatedAtGithub: true, detailsFetchedAt: true },
      });
      if (
        existing?.detailsFetchedAt &&
        existing.updatedAtGithub.getTime() ===
          new Date(opts.knownUpdatedAt).getTime()
      ) {
        return {
          pullRequestId: existing.id,
          commits: 0,
          files: 0,
          reviews: 0,
          skipped: true,
          warnings: [],
        };
      }
    }

    const { data: pr } = await octokit.rest.pulls.get({
      owner,
      repo,
      pull_number: number,
    });
    const fields = {
      githubPullRequestId: BigInt(pr.id),
      nodeId: pr.node_id,
      title: pr.title,
      body: pr.body ?? null,
      state: pr.state === 'open' ? ('OPEN' as const) : ('CLOSED' as const),
      isDraft: pr.draft ?? false,
      isMerged: Boolean(pr.merged_at),
      authorGithubUserId: pr.user ? BigInt(pr.user.id) : null,
      authorLogin: pr.user?.login ?? null,
      baseBranch: pr.base?.ref ?? null,
      headBranch: pr.head?.ref ?? null,
      createdAtGithub: new Date(pr.created_at),
      updatedAtGithub: new Date(pr.updated_at),
      closedAtGithub: pr.closed_at ? new Date(pr.closed_at) : null,
      mergedAtGithub: pr.merged_at ? new Date(pr.merged_at) : null,
      additions: pr.additions ?? null,
      deletions: pr.deletions ?? null,
      changedFiles: pr.changed_files ?? null,
      commitsCount: pr.commits ?? null,
      htmlUrl: pr.html_url,
      lastFetchedAt: new Date(),
    };
    const record = await this.prisma.pullRequest.upsert({
      where: { repositoryId_number: { repositoryId, number } },
      create: { workspaceId, repositoryId, number, ...fields },
      update: fields,
    });
    const warnings: string[] = [];

    // Commits (GitHub lists at most 250 per PR on this endpoint).
    const commits = await octokit.paginate(octokit.rest.pulls.listCommits, {
      owner,
      repo,
      pull_number: number,
      per_page: 100,
    });
    for (const c of commits) {
      const data = {
        message: c.commit.message.slice(0, 10_000),
        authorName: c.commit.author?.name ?? null,
        authorEmail: c.commit.author?.email ?? null,
        authorGithubUserId: c.author?.id ? BigInt(c.author.id) : null,
        authorLogin: c.author?.login ?? null,
        committerGithubUserId: c.committer?.id ? BigInt(c.committer.id) : null,
        authoredAt: c.commit.author?.date
          ? new Date(c.commit.author.date)
          : null,
        committedAt: c.commit.committer?.date
          ? new Date(c.commit.committer.date)
          : null,
        htmlUrl: c.html_url,
      };
      await this.prisma.pullRequestCommit.upsert({
        where: {
          pullRequestId_githubSha: {
            pullRequestId: record.id,
            githubSha: c.sha,
          },
        },
        create: {
          workspaceId,
          pullRequestId: record.id,
          githubSha: c.sha,
          ...data,
        },
        update: data,
      });
    }
    if ((pr.commits ?? 0) > commits.length) warnings.push('COMMITS_TRUNCATED');

    // Changed files. Missing patch text is an explicit state, never "empty change".
    let files = 0;
    const seen = new Set<string>();
    try {
      for await (const { data } of octokit.paginate.iterator(
        octokit.rest.pulls.listFiles,
        { owner, repo, pull_number: number, per_page: 100 },
      )) {
        for (const f of data) {
          seen.add(f.filename);
          const patchStatus: PatchStatus = f.patch
            ? 'AVAILABLE'
            : f.changes === 0
              ? 'METADATA_ONLY'
              : 'TRUNCATED';
          const fileData = {
            previousFilename: f.previous_filename ?? null,
            status: f.status,
            additions: f.additions,
            deletions: f.deletions,
            changes: f.changes,
            patchStatus,
            patchHash: f.patch
              ? createHash('sha256').update(f.patch).digest('hex')
              : null,
          };
          await this.prisma.pullRequestFile.upsert({
            where: {
              pullRequestId_filename: {
                pullRequestId: record.id,
                filename: f.filename,
              },
            },
            create: {
              workspaceId,
              pullRequestId: record.id,
              filename: f.filename,
              ...fileData,
            },
            update: fileData,
          });
          files++;
        }
      }
      if ((pr.changed_files ?? 0) > files && files >= MAX_PR_FILES)
        warnings.push('FILES_TRUNCATED');
      // Files dropped by a force-push. Keep rows that analysis evidence points at.
      if (seen.size > 0) {
        await this.prisma.pullRequestFile.deleteMany({
          where: {
            pullRequestId: record.id,
            filename: { notIn: [...seen] },
            evidence: { none: {} },
          },
        });
      }
    } catch (error) {
      const e = classifyGitHubError(error);
      if (e.retryable || e.kind === 'AUTH') throw e;
      warnings.push(`FILES_${e.kind}`);
      await this.prisma.pullRequestFile.updateMany({
        where: { pullRequestId: record.id },
        data: { patchStatus: 'FAILED' },
      });
    }

    // Reviews.
    const reviews = await octokit.paginate(octokit.rest.pulls.listReviews, {
      owner,
      repo,
      pull_number: number,
      per_page: 100,
    });
    for (const r of reviews) {
      const data = {
        reviewerGithubUserId: r.user?.id ? BigInt(r.user.id) : null,
        reviewerLogin: r.user?.login ?? null,
        state: r.state,
        body: r.body ? r.body.slice(0, 10_000) : null,
        submittedAt: r.submitted_at ? new Date(r.submitted_at) : null,
        htmlUrl: r.html_url,
      };
      await this.prisma.pullRequestReview.upsert({
        where: {
          pullRequestId_githubReviewId: {
            pullRequestId: record.id,
            githubReviewId: BigInt(r.id),
          },
        },
        create: {
          workspaceId,
          pullRequestId: record.id,
          githubReviewId: BigInt(r.id),
          ...data,
        },
        update: data,
      });
    }

    await this.prisma.pullRequest.update({
      where: { id: record.id },
      data: { detailsFetchedAt: new Date() },
    });
    await this.activity.recordForPullRequest(workspaceId, record.id);
    await this.stale.markForDate(
      workspaceId,
      record.mergedAtGithub ?? record.updatedAtGithub,
    );
    // Enqueued only after source persistence, and only if consent and repository policy allow.
    await this.analysis.maybeAutoEnqueue(workspaceId, record.id);

    return {
      pullRequestId: record.id,
      commits: commits.length,
      files,
      reviews: reviews.length,
      skipped: false,
      warnings,
    };
  }
}
