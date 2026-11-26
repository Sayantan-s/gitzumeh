import { Injectable } from '@nestjs/common';
import type { WorkspaceMembership } from '../auth/auth.types.js';
import { conflict, notFound } from '../common/error-codes.js';
import { fromDbDate, toDbDate } from '../common/schemas.js';
import { PrismaService } from '../database/prisma.service.js';
import { isUniqueViolation } from '../database/prisma-errors.js';
import type { Company } from '../generated/prisma/client.js';
import type {
  CreateCompany,
  MapAccount,
  MapRepository,
  UpdateCompany,
} from './companies.schemas.js';

const toCompany = (c: Company) => ({
  id: c.id,
  name: c.name,
  description: c.description,
  startDate: fromDbDate(c.startDate),
  endDate: fromDbDate(c.endDate),
  isCurrent: c.isCurrent,
  createdAt: c.createdAt,
  updatedAt: c.updatedAt,
});

const toMapping = (
  m: {
    id: string;
    validFrom: Date | null;
    validTo: Date | null;
    createdAt: Date;
  },
  extra: Record<string, unknown>,
) => ({
  id: m.id,
  ...extra,
  validFrom: fromDbDate(m.validFrom),
  validTo: fromDbDate(m.validTo),
  createdAt: m.createdAt,
});

/**
 * Employment records and their mappings. A company/account mapping does not imply
 * that every repository the account reaches belongs to that company: repository
 * mappings are configured separately (api-contracts.md §4).
 */
@Injectable()
export class CompaniesService {
  constructor(private readonly prisma: PrismaService) {}

  async list(m: WorkspaceMembership) {
    const rows = await this.prisma.company.findMany({
      where: { workspaceId: m.workspaceId, archivedAt: null },
      orderBy: [{ startDate: 'desc' }, { name: 'asc' }],
    });
    return rows.map(toCompany);
  }

  async create(m: WorkspaceMembership, body: CreateCompany) {
    const c = await this.prisma.company.create({
      data: {
        workspaceId: m.workspaceId,
        name: body.name,
        description: body.description ?? null,
        startDate: toDbDate(body.startDate) ?? null,
        endDate: toDbDate(body.endDate) ?? null,
        isCurrent: body.isCurrent ?? (body.endDate ? false : true),
      },
    });
    return toCompany(c);
  }

  async get(m: WorkspaceMembership, companyId: string) {
    return toCompany(await this.find(m.workspaceId, companyId));
  }

  async update(m: WorkspaceMembership, companyId: string, body: UpdateCompany) {
    const existing = await this.find(m.workspaceId, companyId);
    const start =
      body.startDate !== undefined
        ? body.startDate
        : fromDbDate(existing.startDate);
    const end =
      body.endDate !== undefined ? body.endDate : fromDbDate(existing.endDate);
    if (start && end && start > end)
      throw conflict('startDate must not be after endDate.');
    const c = await this.prisma.company.update({
      where: { id: existing.id },
      data: {
        name: body.name,
        description: body.description,
        startDate: toDbDate(body.startDate),
        endDate: toDbDate(body.endDate),
        isCurrent: body.isCurrent,
      },
    });
    return toCompany(c);
  }

  /** Archive rather than delete: achievements and resumes may reference it. */
  async remove(m: WorkspaceMembership, companyId: string) {
    const c = await this.find(m.workspaceId, companyId);
    await this.prisma.company.update({
      where: { id: c.id },
      data: { archivedAt: new Date() },
    });
  }

  async listAccounts(m: WorkspaceMembership, companyId: string) {
    await this.find(m.workspaceId, companyId);
    const rows = await this.prisma.companyGitHubAccount.findMany({
      where: { workspaceId: m.workspaceId, companyId },
      include: { githubAccount: { select: { login: true, status: true } } },
      orderBy: { createdAt: 'asc' },
    });
    return rows.map((r) =>
      toMapping(r, {
        githubAccountId: r.githubAccountId,
        login: r.githubAccount.login,
        status: r.githubAccount.status,
      }),
    );
  }

  async mapAccount(
    m: WorkspaceMembership,
    companyId: string,
    body: MapAccount,
  ) {
    await this.find(m.workspaceId, companyId);
    const account = await this.prisma.gitHubAccount.findFirst({
      where: { id: body.githubAccountId, workspaceId: m.workspaceId },
    });
    if (!account) throw notFound('GitHub account not found.');
    try {
      const r = await this.prisma.companyGitHubAccount.create({
        data: {
          workspaceId: m.workspaceId,
          companyId,
          githubAccountId: account.id,
          validFrom: toDbDate(body.validFrom) ?? null,
          validTo: toDbDate(body.validTo) ?? null,
        },
      });
      return toMapping(r, {
        githubAccountId: r.githubAccountId,
        login: account.login,
      });
    } catch (e) {
      if (isUniqueViolation(e))
        throw conflict('This GitHub account is already mapped to the company.');
      throw e;
    }
  }

  async unmapAccount(
    m: WorkspaceMembership,
    companyId: string,
    mappingId: string,
  ) {
    const r = await this.prisma.companyGitHubAccount.deleteMany({
      where: { id: mappingId, companyId, workspaceId: m.workspaceId },
    });
    if (r.count === 0) throw notFound('Mapping not found.');
  }

  async listRepositories(m: WorkspaceMembership, companyId: string) {
    await this.find(m.workspaceId, companyId);
    const rows = await this.prisma.companyRepository.findMany({
      where: { workspaceId: m.workspaceId, companyId },
      include: { repository: { select: { fullName: true } } },
      orderBy: { createdAt: 'asc' },
    });
    return rows.map((r) =>
      toMapping(r, {
        repositoryId: r.repositoryId,
        fullName: r.repository.fullName,
      }),
    );
  }

  async mapRepository(
    m: WorkspaceMembership,
    companyId: string,
    body: MapRepository,
  ) {
    await this.find(m.workspaceId, companyId);
    const repo = await this.prisma.repository.findFirst({
      where: { id: body.repositoryId, workspaceId: m.workspaceId },
    });
    if (!repo) throw notFound('Repository not found.');
    try {
      const r = await this.prisma.companyRepository.create({
        data: {
          workspaceId: m.workspaceId,
          companyId,
          repositoryId: repo.id,
          validFrom: toDbDate(body.validFrom) ?? null,
          validTo: toDbDate(body.validTo) ?? null,
        },
      });
      return toMapping(r, {
        repositoryId: r.repositoryId,
        fullName: repo.fullName,
      });
    } catch (e) {
      if (isUniqueViolation(e))
        throw conflict('This repository is already mapped to the company.');
      throw e;
    }
  }

  async unmapRepository(
    m: WorkspaceMembership,
    companyId: string,
    mappingId: string,
  ) {
    const r = await this.prisma.companyRepository.deleteMany({
      where: { id: mappingId, companyId, workspaceId: m.workspaceId },
    });
    if (r.count === 0) throw notFound('Mapping not found.');
  }

  private async find(workspaceId: string, companyId: string) {
    const c = await this.prisma.company.findFirst({
      where: { id: companyId, workspaceId, archivedAt: null },
    });
    if (!c) throw notFound('Company not found.');
    return c;
  }
}
