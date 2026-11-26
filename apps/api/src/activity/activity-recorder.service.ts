import { Injectable } from '@nestjs/common';
import { PrismaService } from '../database/prisma.service.js';
import type { ActivityEventType, Prisma } from '../generated/prisma/client.js';

/**
 * Normalizes PR source records into ActivityEvents (database-schema.md §5).
 * An event is attributed to a connected identity only when that identity's numeric
 * GitHub id is the actor: seeing or opening a PR is not authorship of its commits.
 * Idempotent: the unique (workspace, account, type, sourceId) key absorbs reruns.
 */
@Injectable()
export class ActivityRecorder {
  constructor(private readonly prisma: PrismaService) {}

  async recordForPullRequest(workspaceId: string, pullRequestId: string) {
    const pr = await this.prisma.pullRequest.findFirst({
      where: { id: pullRequestId, workspaceId },
      include: {
        commits: {
          select: {
            githubSha: true,
            authorGithubUserId: true,
            authoredAt: true,
            htmlUrl: true,
          },
        },
        reviews: {
          select: {
            githubReviewId: true,
            reviewerGithubUserId: true,
            submittedAt: true,
            htmlUrl: true,
            state: true,
          },
        },
      },
    });
    if (!pr) return 0;
    const accounts = await this.prisma.gitHubAccount.findMany({
      where: { workspaceId },
      select: { id: true, githubUserId: true },
    });
    const byGithubId = new Map(
      accounts.map((a) => [a.githubUserId.toString(), a.id]),
    );
    const accountFor = (actor: bigint | null | undefined) =>
      actor === null || actor === undefined
        ? undefined
        : byGithubId.get(actor.toString());

    const events: Prisma.ActivityEventCreateManyInput[] = [];
    const push = (
      eventType: ActivityEventType,
      actor: bigint | null | undefined,
      eventAt: Date | null | undefined,
      sourceId: string,
      sourceUrl: string | null,
      metadata?: Prisma.InputJsonValue,
    ) => {
      const githubAccountId = accountFor(actor);
      if (!githubAccountId || !eventAt) return;
      events.push({
        workspaceId,
        githubAccountId,
        repositoryId: pr.repositoryId,
        pullRequestId: pr.id,
        eventType,
        eventAt,
        actorGithubUserId: actor,
        sourceId,
        sourceUrl,
        metadata,
      });
    };

    const prMeta = { number: pr.number, title: pr.title.slice(0, 300) };
    push(
      'PR_OPENED',
      pr.authorGithubUserId,
      pr.createdAtGithub,
      `pr:${pr.githubPullRequestId}`,
      pr.htmlUrl,
      prMeta,
    );
    if (pr.isMerged)
      push(
        'PR_MERGED',
        pr.authorGithubUserId,
        pr.mergedAtGithub,
        `pr:${pr.githubPullRequestId}`,
        pr.htmlUrl,
        prMeta,
      );
    else if (pr.state === 'CLOSED')
      push(
        'PR_CLOSED',
        pr.authorGithubUserId,
        pr.closedAtGithub,
        `pr:${pr.githubPullRequestId}`,
        pr.htmlUrl,
        prMeta,
      );
    for (const c of pr.commits) {
      // A commit sha is the same object in every PR that contains it: count it once.
      push(
        'COMMIT_AUTHORED',
        c.authorGithubUserId,
        c.authoredAt,
        `commit:${c.githubSha}`,
        c.htmlUrl,
        { pullRequestNumber: pr.number },
      );
    }
    for (const r of pr.reviews) {
      if (r.state === 'PENDING') continue;
      push(
        'REVIEW_SUBMITTED',
        r.reviewerGithubUserId,
        r.submittedAt,
        `review:${r.githubReviewId}`,
        r.htmlUrl,
        { pullRequestNumber: pr.number, state: r.state },
      );
    }

    // A PR reopened after closing no longer has a valid CLOSED event.
    if (pr.state === 'OPEN' || pr.isMerged) {
      await this.prisma.activityEvent.deleteMany({
        where: { workspaceId, pullRequestId: pr.id, eventType: 'PR_CLOSED' },
      });
    }
    if (events.length === 0) return 0;
    const result = await this.prisma.activityEvent.createMany({
      data: events,
      skipDuplicates: true,
    });
    return result.count;
  }
}
