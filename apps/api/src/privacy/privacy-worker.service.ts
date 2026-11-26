import { Injectable, Logger } from '@nestjs/common';
import { AuditAction, AuditService } from '../audit/audit.service.js';
import { bigintToString } from '../common/json.js';
import { PrismaService } from '../database/prisma.service.js';
import type { Prisma } from '../generated/prisma/client.js';
import { GitHubCredentialsService } from '../github/github-credentials.service.js';
import { GitHubOAuthService } from '../github/github-oauth.service.js';
import type { DeletionRequest } from './privacy.schemas.js';

const EXPORT_LIMIT = 20_000;

/** Export bundles and deletion workflows (privacy-and-security.md §11). */
@Injectable()
export class PrivacyWorker {
  private readonly logger = new Logger(PrivacyWorker.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly credentials: GitHubCredentialsService,
    private readonly oauth: GitHubOAuthService,
  ) {}

  async export(workspaceId: string, requestId: string) {
    const r = await this.prisma.privacyRequest.findFirst({
      where: { id: requestId, workspaceId, kind: 'EXPORT' },
    });
    if (!r || r.status === 'COMPLETED') return;
    await this.prisma.privacyRequest.update({
      where: { id: r.id },
      data: { status: 'PROCESSING' },
    });
    const userId = r.requestedByUserId;
    const [
      workspace,
      profile,
      companies,
      accounts,
      repositories,
      pullRequests,
      analyses,
      achievements,
      summaries,
      resumes,
      consents,
    ] = await Promise.all([
      this.prisma.workspace.findUnique({
        where: { id: workspaceId },
        select: { id: true, name: true, type: true, createdAt: true },
      }),
      this.prisma.userProfile.findUnique({ where: { id: userId } }),
      this.prisma.company.findMany({
        where: { workspaceId },
        include: { accountMappings: true, repositoryMappings: true },
      }),
      this.prisma.gitHubAccount.findMany({
        where: { workspaceId },
        select: {
          id: true,
          githubUserId: true,
          login: true,
          name: true,
          status: true,
          connectedAt: true,
          disconnectedAt: true,
        },
      }),
      this.prisma.repository.findMany({
        where: { workspaceId },
        select: {
          id: true,
          fullName: true,
          isPrivate: true,
          isSelected: true,
          aiAnalysisEnabled: true,
          htmlUrl: true,
        },
      }),
      this.prisma.pullRequest.findMany({
        where: { workspaceId },
        take: EXPORT_LIMIT,
        select: {
          id: true,
          repositoryId: true,
          number: true,
          title: true,
          state: true,
          isMerged: true,
          authorLogin: true,
          createdAtGithub: true,
          mergedAtGithub: true,
          htmlUrl: true,
        },
      }),
      this.prisma.codeAnalysis.findMany({
        where: { workspaceId, status: 'COMPLETED' },
        take: EXPORT_LIMIT,
        include: { evidence: true },
      }),
      this.prisma.achievement.findMany({
        where: { workspaceId },
        include: { evidence: { select: { pullRequestId: true } } },
      }),
      this.prisma.workSummary.findMany({ where: { workspaceId } }),
      this.prisma.resumeDocument.findMany({
        where: { workspaceId, userId },
        include: { bullets: true },
      }),
      this.prisma.aIConsent.findMany({ where: { workspaceId, userId } }),
    ]);
    const bundle = {
      exportedAt: new Date().toISOString(),
      format: 'devtrack-export/v1',
      note: 'GitHub credentials are never exported. Source code and diffs are not stored by DevTrack and therefore not included.',
      truncated: pullRequests.length >= EXPORT_LIMIT,
      workspace,
      profile,
      companies,
      githubAccounts: accounts.map((a) => ({
        ...a,
        githubUserId: bigintToString(a.githubUserId),
      })),
      repositories,
      pullRequests,
      analyses,
      achievements,
      summaries,
      resumes,
      consents,
    };
    await this.prisma.privacyRequest.update({
      where: { id: r.id },
      data: {
        status: 'COMPLETED',
        completedAt: new Date(),
        result: JSON.parse(JSON.stringify(bundle)) as Prisma.InputJsonValue,
      },
    });
    await this.audit.record({
      workspaceId,
      actorUserId: userId,
      action: AuditAction.DATA_EXPORT_COMPLETED,
      entityType: 'privacy_request',
      entityId: r.id,
    });
  }

  async delete(workspaceId: string, requestId: string) {
    const r = await this.prisma.privacyRequest.findFirst({
      where: { id: requestId, workspaceId, kind: 'DELETION' },
    });
    if (!r || r.status === 'COMPLETED') return;
    await this.prisma.privacyRequest.update({
      where: { id: r.id },
      data: { status: 'PROCESSING' },
    });
    const scope = r.scope as DeletionRequest;
    let summary: Record<string, number> = {};

    if (scope.scope === 'ANALYSES') {
      const res = await this.prisma.codeAnalysis.deleteMany({
        where: { workspaceId },
      });
      summary = { analyses: res.count };
    } else if (scope.scope === 'GITHUB_ACCOUNT') {
      summary = await this.deleteAccountData(
        workspaceId,
        scope.githubAccountId,
      );
    } else {
      const accounts = await this.prisma.gitHubAccount.findMany({
        where: { workspaceId },
        select: { id: true },
      });
      for (const a of accounts) await this.revokeCredential(workspaceId, a.id);
      // Children cascade from these roots: PRs, commits, files, reviews, analyses, evidence, events.
      const [
        summaries,
        resumes,
        achievements,
        repos,
        accountsDeleted,
        companies,
        consents,
        syncJobs,
        usage,
      ] = await this.prisma.$transaction([
        this.prisma.workSummary.deleteMany({ where: { workspaceId } }),
        this.prisma.resumeDocument.deleteMany({ where: { workspaceId } }),
        this.prisma.achievement.deleteMany({ where: { workspaceId } }),
        this.prisma.repository.deleteMany({ where: { workspaceId } }),
        this.prisma.gitHubAccount.deleteMany({ where: { workspaceId } }),
        this.prisma.company.deleteMany({ where: { workspaceId } }),
        this.prisma.aIConsent.deleteMany({ where: { workspaceId } }),
        this.prisma.syncJob.deleteMany({ where: { workspaceId } }),
        this.prisma.usageRecord.deleteMany({ where: { workspaceId } }),
      ]);
      await this.prisma.gitHubInstallation.deleteMany({
        where: { workspaceId },
      });
      await this.prisma.privacyRequest.deleteMany({
        where: { workspaceId, kind: 'EXPORT' },
      });
      summary = {
        summaries: summaries.count,
        resumes: resumes.count,
        achievements: achievements.count,
        repositories: repos.count,
        githubAccounts: accountsDeleted.count,
        companies: companies.count,
        consents: consents.count,
        syncJobs: syncJobs.count,
        usageRecords: usage.count,
      };
    }

    await this.prisma.privacyRequest.update({
      where: { id: r.id },
      data: {
        status: 'COMPLETED',
        completedAt: new Date(),
        result: {
          deleted: summary,
          note: 'Database backups expire on their own retention schedule; deleted data disappears from them when they expire.',
        },
      },
    });
    // The audit trail keeps a minimal record (no content) of the deletion itself.
    await this.audit.record({
      workspaceId,
      actorUserId: r.requestedByUserId,
      action: AuditAction.DELETION_COMPLETED,
      entityType: 'privacy_request',
      entityId: r.id,
      metadata: { scope: scope.scope, deleted: summary },
    });
    this.logger.log('Deletion request completed', {
      workspaceId,
      privacyRequestId: r.id,
      scope: scope.scope,
    });
  }

  private async deleteAccountData(
    workspaceId: string,
    githubAccountId: string,
  ) {
    await this.revokeCredential(workspaceId, githubAccountId);
    const events = await this.prisma.activityEvent.deleteMany({
      where: { workspaceId, githubAccountId },
    });
    await this.prisma.repositoryAccess.deleteMany({
      where: { workspaceId, githubAccountId },
    });
    // Repositories no other identity can reach go too, with their PRs and analyses.
    const orphaned = await this.prisma.repository.deleteMany({
      where: { workspaceId, access: { none: {} } },
    });
    await this.prisma.gitHubAccount.delete({ where: { id: githubAccountId } });
    return {
      activityEvents: events.count,
      repositories: orphaned.count,
      githubAccounts: 1,
    };
  }

  private async revokeCredential(workspaceId: string, githubAccountId: string) {
    const token = await this.credentials.storedAccessToken(
      workspaceId,
      githubAccountId,
    );
    if (token) await this.oauth.revoke(token).catch(() => undefined);
    await this.prisma.gitHubAccount.updateMany({
      where: { id: githubAccountId, workspaceId },
      data: {
        status: 'DISCONNECTED',
        disconnectedAt: new Date(),
        encryptedAccessToken: null,
        encryptedRefreshToken: null,
        encryptionKeyVersion: null,
      },
    });
  }
}
