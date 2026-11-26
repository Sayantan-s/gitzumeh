import { Injectable, OnModuleDestroy } from '@nestjs/common';
import { PrismaPg } from '@prisma/adapter-pg';
import { AppConfig } from '../config/app-config.service.js';
import { PrismaClient } from '../generated/prisma/client.js';

/** The app's single Prisma client (one connection pool per process). */
@Injectable()
export class PrismaService extends PrismaClient implements OnModuleDestroy {
  constructor(config: AppConfig) {
    const url = new URL(config.get('DATABASE_URL'));
    const schema = url.searchParams.get('schema') ?? undefined;
    // Raw SQL ($queryRaw) is unqualified, so the pool's search_path must match the schema.
    const options =
      schema && schema !== 'public'
        ? `-c search_path="${schema.replace(/"/g, '')}"`
        : undefined;
    super({
      adapter: new PrismaPg(
        { connectionString: url.toString(), options },
        { schema },
      ),
    });
  }

  async onModuleDestroy() {
    await this.$disconnect();
  }
}

export type Tx = Parameters<Parameters<PrismaService['$transaction']>[0]>[0];
