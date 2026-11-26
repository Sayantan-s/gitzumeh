import { HttpStatus, Injectable } from '@nestjs/common';
import { AppException, ErrorCode } from '../common/error-codes.js';
import { AppConfig } from '../config/app-config.service.js';
import { PrismaService, type Tx } from '../database/prisma.service.js';
import type { UsageKind } from '../generated/prisma/enums.js';

/** AI usage accounting and per-workspace monthly limits. */
@Injectable()
export class UsageService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly config: AppConfig,
  ) {}

  private monthStart(now = new Date()) {
    return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
  }

  async monthToDate(workspaceId: string) {
    const agg = await this.prisma.usageRecord.aggregate({
      where: { workspaceId, createdAt: { gte: this.monthStart() } },
      _sum: { inputTokens: true, outputTokens: true, estimatedCostUsd: true },
      _count: true,
    });
    const tokens = (agg._sum.inputTokens ?? 0) + (agg._sum.outputTokens ?? 0);
    return {
      periodStart: this.monthStart().toISOString(),
      requests: agg._count,
      inputTokens: agg._sum.inputTokens ?? 0,
      outputTokens: agg._sum.outputTokens ?? 0,
      totalTokens: tokens,
      estimatedCostUsd: Number(agg._sum.estimatedCostUsd ?? 0),
      monthlyTokenLimit: this.config.get('AI_MONTHLY_TOKEN_LIMIT'),
    };
  }

  async withinLimit(workspaceId: string) {
    const u = await this.monthToDate(workspaceId);
    return u.totalTokens < u.monthlyTokenLimit;
  }

  async assertWithinLimit(workspaceId: string) {
    if (!(await this.withinLimit(workspaceId))) {
      throw new AppException(
        ErrorCode.USAGE_LIMIT_EXCEEDED,
        'This workspace has reached its monthly AI usage limit.',
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
  }

  async record(
    entry: {
      workspaceId: string;
      userId?: string | null;
      kind: UsageKind;
      provider: string;
      model: string;
      inputTokens: number;
      outputTokens: number;
      estimatedCostUsd: number;
      entityId?: string | null;
    },
    tx?: Tx,
  ) {
    await (tx ?? this.prisma).usageRecord.create({
      data: {
        ...entry,
        userId: entry.userId ?? null,
        entityId: entry.entityId ?? null,
        estimatedCostUsd: entry.estimatedCostUsd.toFixed(6),
      },
    });
  }
}
