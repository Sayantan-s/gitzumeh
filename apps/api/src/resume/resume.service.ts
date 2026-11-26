import { InjectQueue } from '@nestjs/bullmq';
import { HttpStatus, Injectable } from '@nestjs/common';
import type { Queue } from 'bullmq';
import type { AuthUser, WorkspaceMembership } from '../auth/auth.types.js';
import {
  AppException,
  badRequest,
  ErrorCode,
  invalidState,
  notFound,
} from '../common/error-codes.js';
import { idCursorArgs, toPage, type Pagination } from '../common/pagination.js';
import { ConsentCoreService } from '../consent/consent-core.service.js';
import { PrismaService } from '../database/prisma.service.js';
import type {
  ResumeBullet,
  ResumeDocument,
} from '../generated/prisma/client.js';
import { JobName, QueueName, type ResumeJob } from '../queue/queues.js';
import { UsageService } from '../usage/usage.service.js';
import type { GenerateResume, UpdateResume } from './resume.schemas.js';

interface ResumeContent {
  targetRole?: string | null;
  companies?: {
    id: string | null;
    name: string;
    start: string | null;
    end: string | null;
    isCurrent: boolean;
  }[];
}

const toResume = (r: ResumeDocument & { bullets: ResumeBullet[] }) => ({
  id: r.id,
  title: r.title,
  targetRole: r.targetRole,
  companyIds: r.companyIds,
  status: r.status,
  content: r.content ?? {},
  bullets: [...r.bullets]
    .sort((a, b) => a.sortOrder - b.sortOrder)
    .map((b) => ({
      id: b.id,
      text: b.text,
      companyId: b.companyId,
      achievementId: b.achievementId,
      evidencePullRequestIds: b.evidencePullRequestIds,
      userEdited: b.userEdited,
      sortOrder: b.sortOrder,
    })),
  provenance: { model: r.model, promptVersion: r.promptVersion },
  errorCode: r.status === 'FAILED' ? r.errorCode : null,
  createdAt: r.createdAt,
  updatedAt: r.updatedAt,
});

@Injectable()
export class ResumeService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly consent: ConsentCoreService,
    private readonly usage: UsageService,
    @InjectQueue(QueueName.RESUME)
    private readonly queue: Queue<ResumeJob & { achievementIds?: string[] }>,
  ) {}

  async generate(
    user: AuthUser,
    m: WorkspaceMembership,
    body: GenerateResume,
    requestId?: string,
  ) {
    await this.assertAllowed(user, m);
    const companyIds = [...new Set(body.companyIds ?? [])];
    if (companyIds.length) {
      const n = await this.prisma.company.count({
        where: { id: { in: companyIds }, workspaceId: m.workspaceId },
      });
      if (n !== companyIds.length) throw notFound('Company not found.');
    }
    const achievementIds = [...new Set(body.achievementIds ?? [])];
    if (achievementIds.length) {
      const approved = await this.prisma.achievement.count({
        where: {
          id: { in: achievementIds },
          workspaceId: m.workspaceId,
          status: 'APPROVED',
        },
      });
      if (approved !== achievementIds.length)
        throw badRequest('Resumes can only use approved achievements.');
    } else if (
      (await this.prisma.achievement.count({
        where: {
          workspaceId: m.workspaceId,
          status: 'APPROVED',
          ...(companyIds.length ? { companyId: { in: companyIds } } : {}),
        },
      })) === 0
    ) {
      throw invalidState(
        'Approve at least one achievement before generating a resume.',
      );
    }
    const resume = await this.prisma.resumeDocument.create({
      data: {
        workspaceId: m.workspaceId,
        userId: user.id,
        title:
          body.title ??
          (body.targetRole ? `Resume — ${body.targetRole}` : 'Resume'),
        targetRole: body.targetRole ?? null,
        companyIds,
        status: 'GENERATING',
      },
      include: { bullets: true },
    });
    await this.enqueue(
      resume.id,
      m.workspaceId,
      user.id,
      achievementIds,
      requestId,
    );
    return { resumeId: resume.id, status: resume.status };
  }

  async list(m: WorkspaceMembership, user: AuthUser, page: Pagination) {
    const rows = await this.prisma.resumeDocument.findMany({
      where: { workspaceId: m.workspaceId, userId: user.id },
      orderBy: { id: 'desc' },
      include: { bullets: true },
      ...idCursorArgs(page),
    });
    return toPage(rows, page.limit).map(toResume);
  }

  async get(m: WorkspaceMembership, user: AuthUser, id: string) {
    return toResume(await this.find(m.workspaceId, user.id, id));
  }

  async update(
    m: WorkspaceMembership,
    user: AuthUser,
    id: string,
    body: UpdateResume,
  ) {
    const r = await this.find(m.workspaceId, user.id, id);
    if (r.status === 'GENERATING')
      throw invalidState('Wait for generation to finish before editing.');
    const ids = new Set(r.bullets.map((b) => b.id));
    if (body.bullets?.some((b) => !ids.has(b.id)))
      throw notFound('Bullet not found.');
    await this.prisma.$transaction(async (tx) => {
      await tx.resumeDocument.update({
        where: { id: r.id },
        data: { title: body.title, targetRole: body.targetRole },
      });
      for (const b of body.bullets ?? []) {
        if (b.remove) await tx.resumeBullet.delete({ where: { id: b.id } });
        // An edited bullet is the user's: regeneration keeps it as is.
        else
          await tx.resumeBullet.update({
            where: { id: b.id },
            data: {
              text: b.text,
              sortOrder: b.sortOrder,
              ...(b.text ? { userEdited: true } : {}),
            },
          });
      }
    });
    return this.get(m, user, id);
  }

  async remove(m: WorkspaceMembership, user: AuthUser, id: string) {
    const r = await this.find(m.workspaceId, user.id, id);
    await this.prisma.resumeDocument.delete({ where: { id: r.id } });
  }

  async regenerate(
    user: AuthUser,
    m: WorkspaceMembership,
    id: string,
    requestId?: string,
  ) {
    const r = await this.find(m.workspaceId, user.id, id);
    if (r.status === 'GENERATING')
      throw invalidState('Generation is already in progress.');
    await this.assertAllowed(user, m);
    await this.prisma.resumeDocument.update({
      where: { id: r.id },
      data: { status: 'GENERATING' },
    });
    await this.enqueue(
      r.id,
      m.workspaceId,
      user.id,
      [],
      requestId,
      `:${Date.now()}`,
    );
    return { resumeId: r.id, status: 'GENERATING' };
  }

  async export(
    m: WorkspaceMembership,
    user: AuthUser,
    id: string,
    format: 'MARKDOWN' | 'PDF',
  ) {
    if (format === 'PDF')
      throw badRequest('PDF export is not available yet. Use MARKDOWN.');
    const r = await this.find(m.workspaceId, user.id, id);
    if (r.status !== 'READY')
      throw invalidState('The resume is not ready yet.');
    const content = (r.content ?? {}) as ResumeContent;
    const lines = [`# ${r.title}`, ''];
    if (r.targetRole) lines.push(`_Target role: ${r.targetRole}_`, '');
    const bullets = [...r.bullets].sort((a, b) => a.sortOrder - b.sortOrder);
    const sections = content.companies?.length
      ? content.companies
      : [
          {
            id: null,
            name: 'Experience',
            start: null,
            end: null,
            isCurrent: false,
          },
        ];
    for (const c of sections) {
      const own = bullets.filter((b) => (b.companyId ?? null) === c.id);
      if (own.length === 0) continue;
      const period = c.start
        ? ` (${c.start.slice(0, 7)} – ${c.isCurrent ? 'present' : (c.end?.slice(0, 7) ?? '')})`
        : '';
      lines.push(
        `## ${c.name}${period}`,
        '',
        ...own.map((b) => `- ${b.text}`),
        '',
      );
    }
    const filename = `${r.title.replace(/[^\w-]+/g, '-').toLowerCase()}.md`;
    return { format: 'MARKDOWN', filename, content: lines.join('\n') };
  }

  private async assertAllowed(user: AuthUser, m: WorkspaceMembership) {
    if (
      !(await this.consent.active(m.workspaceId, user.id, 'RESUME_GENERATION'))
    ) {
      throw new AppException(
        ErrorCode.CONSENT_REQUIRED,
        'Grant resume generation consent first.',
        HttpStatus.FORBIDDEN,
        { scope: 'RESUME_GENERATION' },
      );
    }
    await this.usage.assertWithinLimit(m.workspaceId);
  }

  private async enqueue(
    resumeId: string,
    workspaceId: string,
    userId: string,
    achievementIds: string[],
    requestId?: string,
    suffix = '',
  ) {
    await this.queue.add(
      JobName.GENERATE_RESUME,
      {
        v: 1,
        workspaceId,
        resumeId,
        requestedByUserId: userId,
        requestId: requestId ?? null,
        achievementIds,
      },
      { jobId: `resume.${resumeId}${suffix}`, attempts: 3 },
    );
  }

  /** Resumes are personal: scoped to the workspace AND the user. */
  private async find(workspaceId: string, userId: string, id: string) {
    const r = await this.prisma.resumeDocument.findFirst({
      where: { id, workspaceId, userId },
      include: { bullets: true },
    });
    if (!r) throw notFound('Resume not found.');
    return r;
  }
}
