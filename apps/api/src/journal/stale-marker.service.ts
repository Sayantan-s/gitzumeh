import { Injectable } from '@nestjs/common';
import { PrismaService } from '../database/prisma.service.js';

/**
 * Marks completed summaries stale when their source data changes. Regeneration is
 * the user's call (or a later batch), never one LLM call per PR update.
 */
@Injectable()
export class SummaryStaleMarker {
  constructor(private readonly prisma: PrismaService) {}

  async markForDate(workspaceId: string, at: Date) {
    // Summaries store local dates; a ±1 day window covers every timezone.
    const lo = new Date(at.getTime() - 86_400_000);
    const hi = new Date(at.getTime() + 86_400_000);
    await this.prisma.workSummary.updateMany({
      where: {
        workspaceId,
        status: 'COMPLETED',
        stale: false,
        periodStart: { lte: hi },
        periodEnd: { gte: lo },
      },
      data: { stale: true },
    });
  }
}
